/** Draws one menu picture and packs it as a JPEG. Runs on a thread of its own. */
import { ClipOp, type ImageFormat, Skia, type SkCanvas, type SkSurface } from '@shopify/react-native-skia';

import { drawScene } from '@/canvas/drawScene';
import type { FontMap } from '@/canvas/fonts';
import { clearCaches } from '@/canvas/layerCache';
import type { ID, Scene } from '@/engine/types';
import type { ImageMap } from '@/media/types';

export type Painting = {
  scene: Scene;
  compId: ID;
  /** Seconds into the scene. */
  time: number;
  /** Physical px. */
  width: number;
  height: number;
  /** Behind the picture: a JPEG has no holes. */
  background: string;
  images: ImageMap;
};

/** One surface for all sizes. In a browser each would be a graphics context, and those are few. */
type Easel = { surface: SkSurface; canvas: SkCanvas; side: number };
type Studio = { __motionCutEasel?: Easel | null };
const SIDE = 640;

function easelFor(side: number): Easel {
  'worklet';
  const g = globalThis as unknown as Studio;
  const old = g.__motionCutEasel;
  if (old && old.side >= side) return old;
  const size = Math.max(side, SIDE);
  const surface = Skia.Surface.MakeOffscreen(size, size);
  if (!surface) throw new Error('No graphics memory for menu pictures.');
  if (old) old.surface.dispose();
  const easel = { surface, canvas: surface.getCanvas(), side: size };
  g.__motionCutEasel = easel;
  return easel;
}

export function clearStudio(): void {
  'worklet';
  const g = globalThis as unknown as Studio;
  if (g.__motionCutEasel) g.__motionCutEasel.surface.dispose();
  g.__motionCutEasel = null;
  clearCaches();
}

export function paint(p: Painting, fonts: FontMap, format: ImageFormat, quality: number): Uint8Array {
  'worklet';
  const { width, height } = p;
  const { surface, canvas } = easelFor(Math.max(width, height));
  const saved = canvas.save();
  try {
    canvas.clear(Skia.Color(p.background));
    canvas.clipRect(Skia.XYWHRect(0, 0, width, height), ClipOp.Intersect, false);
    drawScene({
      canvas, scene: p.scene, compId: p.compId, time: p.time, width, height, frames: {}, images: p.images, fonts, overrides: null,
    });
  } finally {
    // An effect that fails halfway leaves its own levels open.
    canvas.restoreToCount(saved);
  }
  surface.flush();
  // The scene was made for this one picture; its layers won't come back.
  clearCaches();
  const picture = surface.makeImageSnapshot(Skia.XYWHRect(0, 0, width, height));
  try {
    const bytes = picture.encodeToBytes(format, quality);
    if (!bytes) throw new Error('A menu picture could not be saved.');
    return bytes;
  } finally {
    picture.dispose();
  }
}
