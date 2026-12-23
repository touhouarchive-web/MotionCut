import type { SkImage } from '@shopify/react-native-skia';

import { loadFontMap } from '@/canvas/fonts';
import { compileScene } from '@/engine/compileScene';
import type { ID, Project } from '@/engine/types';
import { resolveVideo } from '../../bakeStore';
import { errorText, mediaLog } from '../../playback/log';
import { loadStill } from '../../playback/stills';
import { isExporting } from '../exportState';
import { fileIndex } from '../files/videoIndex';
import { planRender } from './plan';
import { renderStill } from './session';

/** Decoders are scarce while the editor is open; a cover makes do with the clips on top. */
const MAX_VIDEOS = 3;

/**
 * One frame of the finished picture as a JPEG, for the project list. null while
 * an export runs, or for an empty project.
 */
export async function renderCover(project: Project, time: number, maxSide = 480): Promise<Uint8Array | null> {
  const root = project.comps[project.rootCompId];
  if (!root || Object.keys(root.layers).length === 0 || isExporting()) return null;
  const scene = compileScene(project);
  const comp = scene.comps[root.id]!;
  const plan = planRender(scene, root.id, project.fps, (layer, asset) => resolveVideo(layer, asset, project.fps));
  const frame = Math.min(plan.frameCount - 1, Math.max(0, Math.round(time * project.fps)));
  const shown = (use: { firstFrame: number; endFrame: number }) => use.firstFrame <= frame && frame < use.endFrame;
  const videos = plan.runs.filter(shown).sort((a, b) => b.z - a.z).slice(0, MAX_VIDEOS);
  const k = maxSide / Math.max(comp.width, comp.height);

  const fonts = await loadFontMap();
  const images: Record<ID, SkImage> = {};
  try {
    for (const use of plan.images.filter(shown)) {
      const asset = project.assets[use.assetId];
      if (!asset) continue;
      try {
        images[use.assetId] = await loadStill(asset.uri, 1080);
      } catch (e) {
        mediaLog('w', 'cover', `${asset.name}: ${errorText(e)}`);
      }
    }
    if (isExporting()) return null;
    return await renderStill(
      { scene, compId: root.id, width: Math.max(2, Math.round(comp.width * k)), height: Math.max(2, Math.round(comp.height * k)), fonts },
      frame / project.fps,
      videos,
      images,
      82,
      (uri) => fileIndex(uri)?.video ?? null,
    );
  } finally {
    for (const image of Object.values(images)) image.dispose();
  }
}
