/** Pasting between projects: every project keeps its own copies of its media files. */
import type { ID, MediaAsset } from '@/engine/types';
import { assetsOf } from '@/engine/timelineOps';
import { useEditorStore } from '@/engine/useEditorStore';
import { copySource, useProjectStore } from '@/engine/useProjectStore';
import { adoptMedia } from './assets';

export type Pasted = {
  ids: ID[];
  /** Clips that stayed out because their media file no longer exists. */
  left: number;
};

/**
 * Pastes the clipboard at composition time `at`, as one undo step. Media that the
 * open project doesn't have yet is copied into it first, which takes a moment for
 * long videos. null = the project was closed meanwhile. Throws if there is no room.
 */
export async function pasteClipboard(at: number): Promise<Pasted | null> {
  const { clipboard } = useEditorStore.getState();
  const target = useProjectStore.getState().project;
  if (!target) return null;
  const source = copySource(clipboard[0]);

  const brought: MediaAsset[] = [];
  const assetIds: Record<ID, ID> = {};
  for (const asset of source ? assetsOf(clipboard, source) : []) {
    if (target.assets[asset.id]) continue;
    const here = await adoptMedia(asset, Object.values(target.assets));
    if (useProjectStore.getState().project?.id !== target.id) return null;
    if (!here) continue;
    if (here.id !== asset.id) assetIds[asset.id] = here.id;
    else brought.push(here);
  }

  const store = useProjectStore.getState();
  store.beginGesture();
  try {
    for (const asset of brought) store.addAsset(asset);
    const ids = store.pasteLayers(clipboard, at, assetIds);
    return { ids, left: clipboard.length - ids.length };
  } finally {
    store.endGesture();
  }
}
