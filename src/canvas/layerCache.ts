/**
 * What the compositor keeps per layer from one frame to the next: paths, paints
 * and filters whose numbers haven't changed, and for a layer at rest its whole
 * drawing. Every call to Skia crosses from JS to C++, and building the objects
 * again costs far more than drawing with them.
 *
 * Keyed by the layer OBJECT: scenes are immutable, so an edited layer is a new
 * one. Everything native in here is released as soon as it is replaced, or when
 * the layer hasn't been drawn for a while.
 */
import { Skia } from '@shopify/react-native-skia';
import type { BlendMode, SkImage, SkImageFilter, SkPaint, SkPath, SkPicture, SkPictureRecorder, SkRect } from '@shopify/react-native-skia';
import type { DrawLayer, Layer, Matrix4, ResolvedEffect, ResolvedMask } from '@/engine/types';
import type { EffectGraph, FilterNode } from './effects/graph';
import type { Box, Mat3 } from './effects/space';
import type { FontMap } from './fonts';
import type { ResolvedTextStyle, TextLayout } from './text';
import { hexColor, release } from './shaders/runtime';
import { BM_SRC_OVER, FILTER_LINEAR, TILE_DECAL } from './shaders/skConst';

/** A paint and what is set on it, so that only changes cross over to C++. */
export type KeptPaint = {
  paint: SkPaint;
  color: string;
  alpha: number;
  blend: number;
  /** Stroke width, or how far a shape is blurred. */
  size: number;
  /** What a gradient was made from, and the values that was last checked against. */
  look: string;
  values: DrawLayer['values'] | null;
};

/** Mask outlines, and for soft ones their finished coverage. */
export type MaskCache = {
  masks: ResolvedMask[];
  width: number;
  height: number;
  paths: SkPath[];
  /** Output px per layer px in the last frame that needed the coverage. */
  k: number;
  coverage: Pixels | null;
};

/** The effects of a layer as a graph, with what it was built from. */
export type GraphCache = {
  effects: ResolvedEffect[];
  k: number;
  box: Box;
  ink: Box;
  opaque: boolean;
  fills: boolean;
  /** Changes with time alone. */
  moving: boolean;
  graph: EffectGraph;
};

/** A rounded rectangle under a picture, layer px: `grow` larger all around, moved, and blurred by `sigma`. */
export type Underlay = { grow: number; dx: number; dy: number; sigma: number; color: string; alpha: number };
/** Effects taken apart into those of the picture itself and shapes beneath it. */
export type FrameSplit = { rest: ResolvedEffect[]; shapes: Underlay[] };

/** A photo or video as the layer shows it. */
export type MediaCache = {
  /** Stands for the texture: a new object when its size changes. */
  holder: object;
  width: number;
  height: number;
  matrix: Mat3;
  src: { x: number; y: number; width: number; height: number } | null;
  opaque: boolean;
};

/** A picture as pixels. Skia rasters it on first use and keeps the texture, within its budget, while the picture lives. */
export type Pixels = { picture: SkPicture; paint: SkPaint; rect: SkRect };

export type LayerCache = {
  usedAt: number;
  /** A text without any letters. */
  blank: boolean;
  /** What the layer was last drawn from, and the parts of it. */
  drawn: DrawLayer | null;
  matrix: Matrix4 | null;
  values: DrawLayer['values'] | null;
  effects: ResolvedEffect[] | null;
  masks: ResolvedMask[] | null;
  image: SkImage | null;
  fonts: FontMap | null;
  opacity: number;
  scale: number;
  blend: number;
  /** An effect moves by itself, so the layer never rests. */
  alive: boolean;
  /** The whole layer at rest, or the coverage of an adjustment. */
  picture: SkPicture | null;
  /** Share of the full resolution its effects were recorded at. */
  quality: number;
  /** The same as pixels, for one with costly effects. */
  pixels: Pixels | null;
  /** Area of the composition's raster space that the layer's filters worked on; null when it had none. */
  filtered: Box | null;

  media: MediaCache | null;
  text: { values: DrawLayer['values']; fonts: FontMap; style: ResolvedTextStyle; layout: TextLayout } | null;
  path: SkPath | null;
  /** The values `path` was last checked against, and the numbers it was made of. */
  pathValues: DrawLayer['values'] | null;
  pathKey: number[];
  masking: MaskCache | null;

  frame: { effects: ResolvedEffect[]; split: FrameSplit | null } | null;
  underlays: KeptPaint[];
  fill: KeptPaint | null;
  stroke: KeptPaint | null;
  picturePaint: KeptPaint | null;
  shaderPaint: KeptPaint | null;
  layerPaint: KeptPaint | null;
  filterPaint: KeptPaint | null;
  bounds: SkRect | null;
  boundsBox: Box;

  /** Scale at which effects were wanted in the last frame. */
  k: number;
  graph: GraphCache | null;
  filter: { node: FilterNode; native: SkImageFilter } | null;
};

export function keptPaint(): KeptPaint {
  'worklet';
  const paint = Skia.Paint();
  paint.setAntiAlias(true);
  return { paint, color: '', alpha: 1, blend: BM_SRC_OVER, size: 0, look: '', values: null };
}

/** Sets how a kept paint without a colour of its own goes onto the canvas. */
export function setPlacement(kept: KeptPaint, alpha: number, blend: BlendMode): SkPaint {
  'worklet';
  if (kept.alpha !== alpha) {
    kept.alpha = alpha;
    kept.paint.setAlphaf(alpha);
  }
  if (kept.blend !== blend) {
    kept.blend = blend;
    kept.paint.setBlendMode(blend);
  }
  return kept.paint;
}

/** The same for a paint that draws one flat colour. */
export function setFlat(kept: KeptPaint, color: string, alpha: number, blend: BlendMode): SkPaint {
  'worklet';
  if (kept.color !== color || kept.alpha !== alpha) {
    kept.color = color;
    kept.alpha = alpha;
    kept.paint.setColor(hexColor(color, alpha));
  }
  if (kept.blend !== blend) {
    kept.blend = blend;
    kept.paint.setBlendMode(blend);
  }
  return kept.paint;
}

/** Layers not drawn for this long let go of their native objects. */
const KEEP_MS = 2500;
const SWEEP_MS = 1000;

type Store = { layers: Map<Layer, LayerCache>; now: number; sweptAt: number; recorder: SkPictureRecorder | null };

function cacheStore(): Store {
  'worklet';
  const g = globalThis as unknown as { __motionCutLayers?: Store };
  let store = g.__motionCutLayers;
  if (!store) {
    store = { layers: new Map(), now: Date.now(), sweptAt: 0, recorder: null };
    g.__motionCutLayers = store;
  }
  return store;
}

export function layerCache(layer: Layer): LayerCache {
  'worklet';
  const store = cacheStore();
  let cache = store.layers.get(layer);
  if (!cache) {
    cache = {
      usedAt: 0,
      blank: layer.type === 'text' && layer.text.content.trim() === '',
      drawn: null, matrix: null, values: null, effects: null, masks: null, image: null, fonts: null, opacity: 0, scale: 0, blend: 0, alive: false,
      picture: null, quality: 1, pixels: null, filtered: null,
      media: null, text: null, path: null, pathValues: null, pathKey: [], masking: null,
      frame: null, underlays: [], fill: null, stroke: null, picturePaint: null, shaderPaint: null, layerPaint: null, filterPaint: null,
      bounds: null, boundsBox: [0, 0, 0, 0],
      k: 0, graph: null, filter: null,
    };
    store.layers.set(layer, cache);
  }
  cache.usedAt = store.now;
  return cache;
}

/** For one recording at a time. */
export function sharedRecorder(): SkPictureRecorder {
  'worklet';
  const store = cacheStore();
  store.recorder = store.recorder ?? Skia.PictureRecorder();
  return store.recorder;
}

/** Lets go of pixels and of the picture they come from. */
export function dropPixels(p: Pixels | null): void {
  'worklet';
  if (!p) return;
  release(p.paint);
  release(p.rect);
  release(p.picture);
}

/** Lets go of the finished drawing: the layer has changed. */
export function dropPicture(c: LayerCache): void {
  'worklet';
  if (c.pixels) dropPixels(c.pixels);
  else if (c.picture) release(c.picture);
  c.pixels = null;
  c.picture = null;
}

export function dropMasks(c: LayerCache): void {
  'worklet';
  const m = c.masking;
  if (!m) return;
  dropPixels(m.coverage);
  for (let i = 0; i < m.paths.length; i++) release(m.paths[i]);
  c.masking = null;
}

function dropAll(c: LayerCache): void {
  'worklet';
  dropPicture(c);
  dropMasks(c);
  release(c.path);
  release(c.bounds);
  release(c.filter?.native);
  for (let i = 0; i < c.underlays.length; i++) release(c.underlays[i]!.paint);
  release(c.fill?.paint);
  release(c.stroke?.paint);
  release(c.picturePaint?.paint);
  release(c.shaderPaint?.paint);
  release(c.layerPaint?.paint);
  release(c.filterPaint?.paint);
}

/** Pixels of a picture's `box`, to be drawn as a rectangle. Takes over the picture. */
export function pixelsOf(picture: SkPicture, box: Box, blend: BlendMode): Pixels {
  'worklet';
  // Must be native: for plain ones react-native-skia 2.6 keeps pointers to temporaries (JsiSkPicture.h).
  const rect = Skia.XYWHRect(box[0], box[1], box[2] - box[0], box[3] - box[1]);
  // The tile's corner becomes the shader's origin.
  const matrix = Skia.Matrix([1, 0, box[0], 0, 1, box[1], 0, 0, 1]);
  const paint = Skia.Paint();
  const shader = picture.makeShader(TILE_DECAL, TILE_DECAL, FILTER_LINEAR, matrix, rect);
  paint.setShader(shader);
  paint.setBlendMode(blend);
  release(shader);
  release(matrix);
  return { picture, paint, rect };
}

/** At the start of a frame. */
export function tickCaches(): void {
  'worklet';
  cacheStore().now = Date.now();
}

/** At the end of a frame: whatever it has used stays. */
export function sweepCaches(): void {
  'worklet';
  const store = cacheStore();
  if (store.now - store.sweptAt < SWEEP_MS && store.now >= store.sweptAt) return;
  store.sweptAt = store.now;
  store.layers.forEach((cache, layer) => {
    if (cache.usedAt <= store.now && store.now - cache.usedAt < KEEP_MS) return;
    dropAll(cache);
    store.layers.delete(layer);
  });
}

/** Lets go of everything, when the last canvas goes away. */
export function clearCaches(): void {
  'worklet';
  const store = cacheStore();
  store.layers.forEach((cache) => dropAll(cache));
  store.layers.clear();
}
