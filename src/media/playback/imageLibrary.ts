/**
 * Keeps the project's still images decoded, once each, within a memory budget:
 * the more images there are, the smaller they are kept. No native imports.
 */
import type { SkImage } from '@shopify/react-native-skia';

import type { ID, Project } from '@/engine/types';

import type { ImageMap } from '../types';

const BUDGET_BYTES = 260e6;
const SIDES = [2160, 1440, 1080, 720, 512];

/** Longest side to keep each of `count` images at, assuming 4:3 pictures of 4 bytes per pixel. */
export function stillSide(count: number): number {
  return SIDES.find((side) => count * side * side * 3 <= BUDGET_BYTES) ?? SIDES[SIDES.length - 1]!;
}

type Entry = {
  uri: string;
  image: SkImage | null;
  /** Side `image` was loaded at; 0 before that. */
  side: number;
  /** Side being loaded, or 0. */
  loading: number;
  failed: boolean;
};

export type ImageLibraryDeps = {
  load: (uri: string, maxSide: number) => Promise<SkImage>;
  publish: (images: ImageMap) => void;
  /** Called with an image that is no longer published. */
  release: (image: SkImage) => void;
  onError: (assetId: ID, error: unknown) => void;
};

/** Assets of image layers in every composition, so that opening a group shows them at once. */
export function imageAssetIds(project: Project): Set<ID> {
  const ids = new Set<ID>();
  for (const comp of Object.values(project.comps)) {
    for (const layer of Object.values(comp.layers)) if (layer.type === 'image') ids.add(layer.assetId);
  }
  return ids;
}

export function createImageLibrary(deps: ImageLibraryDeps) {
  const entries = new Map<ID, Entry>();
  let side = SIDES[0]!;

  const publish = () => {
    const map: ImageMap = {};
    for (const [id, entry] of entries) if (entry.image) map[id] = entry.image;
    deps.publish(map);
  };

  const load = (id: ID, entry: Entry) => {
    const wanted = side;
    entry.loading = wanted;
    deps.load(entry.uri, wanted).then(
      (image) => {
        const old = entry.image;
        if (entries.get(id) !== entry || entry.loading !== wanted) {
          deps.release(image);
          return;
        }
        entry.image = image;
        entry.side = wanted;
        entry.loading = 0;
        publish();
        if (old) deps.release(old);
      },
      (error: unknown) => {
        if (entries.get(id) !== entry || entry.loading !== wanted) return;
        entry.loading = 0;
        if (entry.image) {
          // The larger copy we already have will do.
          entry.side = wanted;
          return;
        }
        entry.failed = true;
        deps.onError(id, error);
      },
    );
  };

  return {
    sync(project: Project | null): void {
      const wanted = project ? imageAssetIds(project) : new Set<ID>();
      const dropped: SkImage[] = [];
      let changed = false;
      for (const [id, entry] of entries) {
        if (wanted.has(id) && project?.assets[id]?.uri === entry.uri) continue;
        entries.delete(id);
        changed = true;
        if (entry.image) dropped.push(entry.image);
      }
      for (const id of wanted) {
        const uri = project?.assets[id]?.uri;
        if (uri && !entries.has(id)) entries.set(id, { uri, image: null, side: 0, loading: 0, failed: false });
      }
      side = stillSide(entries.size);
      if (changed) publish();
      for (const image of dropped) deps.release(image);
      for (const [id, entry] of entries) {
        if (entry.failed || (entry.loading || entry.side) === side) continue;
        // Images that are there already only get smaller, never reloaded to be sharper.
        if (entry.image && entry.side < side) continue;
        load(id, entry);
      }
    },
    dispose(): void {
      for (const entry of entries.values()) if (entry.image) deps.release(entry.image);
      entries.clear();
    },
  };
}
