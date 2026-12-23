/**
 * THE draw function: preview, thumbnails and export all call it.
 *
 * It evaluates the scene and paints it with Skia's imperative API. Spaces used:
 * - layer px: a layer's own, origin at its centre
 * - composition px: origin top-left
 * - raster px: composition (or layer) px times a scale that makes one unit about
 *   one output pixel. Filters run here, so they stay sharp in a 4K export and
 *   cheap in a small preview, and look the same in both.
 *
 * Order for one layer: content → masks → effects → clip-animation wipe →
 * matte → opacity and blend mode. Masks come before effects, so a shadow or
 * outline follows the masked shape.
 *
 * Adjustment layers: everything below one is drawn into a layer whose filter is
 * the adjustment's effects. Those layers are opened first, topmost adjustment
 * outermost, and closed when the adjustment's turn comes.
 *
 * Worklets see only what is declared ABOVE them, and two worklets can't refer to
 * each other. So helpers come first, and the functions that need to draw a
 * whole composition get `renderComp`, near the end, as an argument (`drawComp`).
 */
import { Skia } from '@shopify/react-native-skia';
import type { BlendMode as SkBlendMode, SkCanvas, SkImage, SkPaint, SkPicture, SkRect } from '@shopify/react-native-skia';
import { evaluateLayer, evaluateScene } from '@/engine/evaluate';
import type { Crop, DrawLayer, EffectType, ID, LiveOverrides, Matrix4, ResolvedEffect, Scene, SceneComp } from '@/engine/types';
import type { FrameEntry, FrameMap, ImageMap } from '@/media/types';
import { skBlendMode } from './blend';
import { closeRaster, isCanvasKit, makeImageFilter, openRaster, toShader } from './effects/backends';
import type { RasterLayer } from './effects/backends';
import { buildEffects, sameGraph, shaderNode } from './effects/graph';
import type { EffectGraph, FilterInput, FilterNode } from './effects/graph';
import { PACK_HEAVY, PACK_KEEPS_RECT, PACK_MOVING } from './effects/packs';
import { boxRect, boxesMeet, flatten, growBox, invert3, mapBox, mul3, rasterScale, scale3, scaleBox, translate3 } from './effects/space';
import type { Box, Mat3 } from './effects/space';
import { needsBoth, pairMode, transitionSide } from './effects/transitions';
import type { TransitionSide } from './effects/transitions';
import { mixPair } from './effects/transitionShaders';
import type { FontMap } from './fonts';
import { dropPicture, keptPaint, layerCache, pixelsOf, setFlat, setPlacement, sharedRecorder, sweepCaches, tickCaches } from './layerCache';
import type { FrameSplit, LayerCache, Underlay } from './layerCache';
import { canClip, clipToMasks, drawMaskCoverage, maskCache, maskPixels } from './masks';
import { beginFrame, endFrame, hexColor, parseColor, release, runtimeCache, takePaint, track } from './shaders/runtime';
import {
  ALPHA_OPAQUE,
  BLUR_NORMAL,
  BM_DST_IN,
  BM_DST_OUT,
  BM_PLUS,
  BM_SRC_OVER,
  CLIP_INTERSECT,
  FILTER_LINEAR,
  MIPMAP_LINEAR,
  MIPMAP_NONE,
  TILE_CLAMP,
  TILE_DECAL,
} from './shaders/skConst';
import { drawShape, shapeBox, shapeContent } from './shapes';
import type { ShapeContent } from './shapes';
import { drawText, layerText, textBleed } from './text';
import type { ResolvedTextStyle, TextLayout } from './text';

export type DrawSceneArgs = {
  /**
   * Must map 1:1 to physical pixels: effects are computed per canvas unit. On
   * screen, record at width x height physical px and scale the picture down by
   * the pixel ratio when showing it.
   */
  canvas: SkCanvas;
  scene: Scene;
  /** The composition to draw: the root, or a group that is being edited. */
  compId: ID;
  /** Composition time, seconds. */
  time: number;
  /** Output size in physical px, with the composition's aspect ratio. */
  width: number;
  height: number;
  frames: FrameMap;
  images: ImageMap;
  fonts: FontMap;
  overrides: LiveOverrides | null;
  /**
   * For a preview that can't keep up: effects that need passes of their own are
   * computed at this fraction of the output size, 0..1. Default 1. Everything
   * else stays sharp.
   */
  quality?: number;
  /**
   * The picture is changing right now, in a preview. A layer that is being scaled
   * may then have its effects computed at the nearest of a few fixed scales: new
   * filters in every frame would cost more than everything else together.
   */
  moving?: boolean;
  /**
   * Let the GPU keep the finished pixels of resting layers with such effects.
   * The value is the scale at which the canvas is shown. Leave it out (or pass 0)
   * while that scale changes: every new one rasters them again.
   */
  keepPixels?: number;
};

/** Groups inside groups deeper than this are not drawn. */
const MAX_DEPTH = 12;
/** Longest side of a layer rastered for an effect. */
const MAX_RASTER = 8192;
/** Skia rasters a picture as pixels at up to 2048 x 2048 px; larger ones would lose sharpness. */
const MAX_PIXELS = 4e6;
/** Kept pixels of all layers together: 64 MB. */
const PIXEL_BUDGET = 16e6;

/** Fixed scales for effects on a layer whose size is changing: at most 6% from the right one. */
const SCALES_PER_OCTAVE = 6;

/** Effects that are computed on a picture of the layer, in passes of their own. The others are one look-up each. */
const HEAVY: Partial<Record<EffectType, true>> = {
  gaussianBlur: true, directionalBlur: true, zoomBlur: true, glow: true, dropShadow: true, border: true, mosaicTile: true,
  ...PACK_HEAVY,
};
/** Effects after which a solid rectangle is still one. */
const KEEPS_RECT: Partial<Record<EffectType, true>> = {
  gaussianBlur: true, directionalBlur: true, zoomBlur: true, chromaticAberration: true, vignette: true, colorAdjust: true,
  filter: true, grain: true, pixelate: true, wave: true, glitch: true, ...PACK_KEEPS_RECT,
};
/** Effects that change with time alone. */
const MOVING: Partial<Record<EffectType, true>> = { grain: true, wave: true, glitch: true, ...PACK_MOVING };

type Context = {
  scene: Scene;
  comp: SceneComp;
  compId: ID;
  time: number;
  frames: FrameMap;
  images: ImageMap;
  fonts: FontMap;
  overrides: LiveOverrides | null;
  /** Raster px per composition px. */
  s: number;
  /** Key prefix of this composition's video frames: '' or 'group/' or 'group/group/'. */
  prefix: string;
  depth: number;
  quality: number;
  moving: boolean;
  /** A video shown smaller than this gets mipmaps: in a running preview only a tiny one, and none on a phone that is behind. */
  mipsBelow: number;
  /** Kept pixels: canvas px per raster px squared (0 = keep none), and how many more may be kept; shared by the whole frame. */
  budget: { zoom: number; px: number };
};

type RenderComp = (canvas: SkCanvas, ctx: Context, isolate: boolean) => void;

type MediaContent = {
  image: SkImage;
  still: boolean;
  /** Texture px → layer px: display rotation, crop and fit in one. */
  matrix: Mat3;
  /** The part of the texture that shows. */
  src: SkRect | { x: number; y: number; width: number; height: number };
  cropped: boolean;
};

type Content = {
  /** Logical rectangle in layer px; effects are laid out in it. */
  frame: Box;
  /** Everything that may get painted, layer px. */
  ink: Box;
  /** A solid rectangle. */
  opaque: boolean;
  /** One drawing call, so opacity and blend mode need no extra layer. */
  single: boolean;
  media: MediaContent | null;
  shape: ShapeContent | null;
  text: { style: ResolvedTextStyle; layout: TextLayout } | null;
  group: SceneComp | null;
};

/** How a layer goes onto what is below it; `side` holds a running transition's changes. */
type Placement = { side: TransitionSide | null; blend: SkBlendMode };

const PLAIN: Placement = { side: null, blend: BM_SRC_OVER };

// ───────────────────────────── Content ─────────────────────────────

/** 'transparent' and see-through colours leave holes. */
function isSolid(background: string): boolean {
  'worklet';
  return parseColor(background)[3] >= 0.999;
}

/** Nested frames are keyed by the full path of groups, or by the last group only. */
function findFrame(ctx: Context, id: ID): FrameEntry | undefined {
  'worklet';
  const full = ctx.frames[ctx.prefix + id];
  if (full || ctx.prefix === '') return full;
  const parts = ctx.prefix.split('/');
  return ctx.frames[`${parts[parts.length - 2]}/${id}`];
}

/** Texture px → layer px. */
function mediaMatrix(tw: number, th: number, rotation: number, c: Crop, width: number, height: number): Mat3 {
  'worklet';
  const turn = ((Math.round(rotation / 90) % 4) + 4) % 4;
  const uw = turn % 2 === 1 ? th : tw;
  const uh = turn % 2 === 1 ? tw : th;
  const sx = width / (uw * Math.max(0.001, 1 - c.left - c.right));
  const sy = height / (uh * Math.max(0.001, 1 - c.top - c.bottom));
  const placed: Mat3 = [sx, 0, -width / 2 - c.left * uw * sx, 0, sy, -height / 2 - c.top * uh * sy, 0, 0, 1];
  if (turn === 0) return placed;
  if (turn === 1) return mul3(placed, [0, -1, th, 1, 0, 0, 0, 0, 1]);
  if (turn === 2) return mul3(placed, [-1, 0, tw, 0, -1, th, 0, 0, 1]);
  return mul3(placed, [0, 1, 0, -1, 0, tw, 0, 0, 1]);
}

/**
 * A photo or a video frame. `holder` stands for the texture's size and turn: as
 * long as it is the same object, nothing has to be asked or worked out again.
 */
function mediaContent(cache: LayerCache, holder: object, image: SkImage, rotation: number, crop: Crop, still: boolean, frame: Box): MediaContent | null {
  'worklet';
  const width = frame[2] - frame[0];
  const height = frame[3] - frame[1];
  let m = cache.media;
  if (!m || m.holder !== holder || m.width !== width || m.height !== height) {
    const matrix = mediaMatrix(image.width(), image.height(), rotation, crop, width, height);
    const back = invert3(matrix);
    const src = back ? mapBox(back, frame) : null;
    // All of an uncropped picture, to the last bit: anything less is a crop to Skia, and slower.
    if (src) for (let i = 0; i < 4; i++) if (Math.abs(src[i]! - Math.round(src[i]!)) < 1e-3) src[i] = Math.round(src[i]!);
    m = {
      holder, width, height, matrix,
      src: src ? boxRect(src) : null,
      opaque: !still || image.getImageInfo().alphaType === ALPHA_OPAQUE,
    };
    cache.media = m;
  }
  if (!m.src) return null;
  const cropped = crop.left > 0 || crop.top > 0 || crop.right > 0 || crop.bottom > 0;
  return { image, still, matrix: m.matrix, src: m.src, cropped };
}

function contentOf(ctx: Context, d: DrawLayer, cache: LayerCache): Content | null {
  'worklet';
  const layer = d.layer;
  const frame: Box = [-d.width / 2, -d.height / 2, d.width / 2, d.height / 2];
  const base: Content = {
    frame, ink: frame, opaque: false, single: true, media: null, shape: null, text: null, group: null,
  };
  switch (layer.type) {
    case 'video': {
      const entry = findFrame(ctx, d.id);
      if (!entry || !entry.image || !(d.width > 0) || !(d.height > 0)) return null;
      base.media = mediaContent(cache, entry, entry.image, entry.rotation, layer.crop, false, frame);
      base.opaque = true;
      return base.media ? base : null;
    }
    case 'image': {
      const image = ctx.images[layer.assetId];
      if (!image || !(d.width > 0) || !(d.height > 0)) return null;
      base.media = mediaContent(cache, image, image, 0, layer.crop, true, frame);
      base.opaque = cache.media !== null && cache.media.opaque;
      return base.media ? base : null;
    }
    case 'shape': {
      const shape = shapeContent(d, layer);
      if (!shape) return null;
      base.shape = shape;
      base.ink = shapeBox(shape);
      base.single = !(shape.hasFill && shape.hasStroke);
      return base;
    }
    case 'text': {
      if (cache.blank) return null;
      const text = layerText(layer.text, d.values, ctx.fonts, cache);
      if (!text) return null;
      const { layout } = text;
      base.text = text;
      base.frame = [-layout.width / 2, -layout.height / 2, layout.width / 2, layout.height / 2];
      base.ink = growBox(base.frame, textBleed(text.style));
      base.single = false;
      return base;
    }
    case 'group': {
      const group = ctx.scene.comps[layer.compId];
      if (!group || ctx.depth >= MAX_DEPTH) return null;
      base.group = group;
      base.single = false;
      base.opaque = isSolid(group.background);
      return base;
    }
    default:
      return null;
  }
}

/** Making mipmaps costs a copy: always worth it for stills (made once), for video only when shrinking it a lot. */
function mipmapFor(m: MediaContent, k: number, below: number) {
  'worklet';
  // Output px per texture px.
  const scale = k * Math.hypot(m.matrix[0], m.matrix[3]);
  return scale < (m.still ? 0.7 : below) ? MIPMAP_LINEAR : MIPMAP_NONE;
}

/** The canvas is in layer px here, `k` output px each. */
function drawMedia(canvas: SkCanvas, m: MediaContent, frame: Box, k: number, below: number, paint: SkPaint): void {
  'worklet';
  const mip = mipmapFor(m, k, below);
  const { matrix } = m;
  if (mip === MIPMAP_NONE && matrix[1] === 0 && matrix[3] === 0 && matrix[0] > 0 && matrix[4] > 0) {
    canvas.drawImageRectOptions(m.image, m.src, boxRect(frame), FILTER_LINEAR, mip, paint);
    return;
  }
  canvas.save();
  if (mip === MIPMAP_NONE) {
    canvas.concat(matrix);
    canvas.drawImageRectOptions(m.image, m.src, m.src, FILTER_LINEAR, mip, paint);
  } else {
    // drawImageRect insists on the exact source rectangle, and Skia then ignores mipmaps.
    if (m.cropped) canvas.clipRect(boxRect(frame), CLIP_INTERSECT, true);
    canvas.concat(matrix);
    canvas.drawImageOptions(m.image, 0, 0, FILTER_LINEAR, mip, paint);
  }
  canvas.restore();
}

// ───────────────────────────── One layer ─────────────────────────────

/** True when a composition's layers must not blend with what is behind the group. */
function needsIsolation(comp: SceneComp): boolean {
  'worklet';
  for (let i = 0; i < comp.order.length; i++) {
    const layer = comp.layers[comp.order[i]!];
    if (layer && layer.blendMode !== 'normal') return true;
  }
  return false;
}

/**
 * Snaps a mapping that only moves (no turn, scale or tilt) to whole pixels and
 * hands back the fraction, so filtered layers aren't softened by resampling.
 */
function snapToPixels(t: Mat3): { move: Mat3; dx: number; dy: number } {
  'worklet';
  const plain =
    Math.abs(t[0] - 1) < 1e-4 && Math.abs(t[4] - 1) < 1e-4 && Math.abs(t[1]) < 1e-5 && Math.abs(t[3]) < 1e-5 &&
    t[6] === 0 && t[7] === 0 && Math.abs(t[8] - 1) < 1e-9;
  if (!plain) return { move: t, dx: 0, dy: 0 };
  const x = Math.round(t[2]);
  const y = Math.round(t[5]);
  return { move: translate3(x, y), dx: t[2] - x, dy: t[5] - y };
}

/** Layer px → raster px of the composition: `scale3(s) · flatten(m)`. */
function toRaster(m: Matrix4, s: number): Mat3 {
  'worklet';
  return [m[0]! * s, m[1]! * s, m[3]! * s, m[4]! * s, m[5]! * s, m[7]! * s, m[12]!, m[13]!, m[15]!];
}

/** False for a layer seen edge-on or squashed flat. */
function hasArea(m: Mat3): boolean {
  'worklet';
  const det =
    m[0] * (m[4] * m[8] - m[5] * m[7]) + m[1] * (m[5] * m[6] - m[3] * m[8]) + m[2] * (m[3] * m[7] - m[4] * m[6]);
  return Math.abs(det) > 1e-12;
}

function wipeOf(d: DrawLayer): number {
  'worklet';
  const w = d.values['anim.wipe'];
  return typeof w === 'number' ? Math.min(1, Math.max(0, w)) : 1;
}

/** The part of `box` that a clip-animation wipe has uncovered; ClipDelta says where each kind begins. */
function uncovered(d: DrawLayer, box: Box, wipe: number): Box {
  'worklet';
  const from = d.values['anim.wipeFrom'];
  const w = (box[2] - box[0]) * wipe;
  const h = (box[3] - box[1]) * wipe;
  const x = (box[0] + box[2]) / 2;
  const y = (box[1] + box[3]) / 2;
  switch (from) {
    case 1: return [box[2] - w, box[1], box[2], box[3]];
    case 2: return [box[0], box[1], box[2], box[1] + h];
    case 3: return [box[0], box[3] - h, box[2], box[3]];
    case 4: return [x - w / 2, box[1], x + w / 2, box[3]];
    case 5: return [box[0], y - h / 2, box[2], y + h / 2];
    default: return [box[0], box[1], box[0] + w, box[3]];
  }
}

/** The matte's source at this moment; null when it isn't there now, undefined when there is no matte to apply. */
function matteSource(ctx: Context, d: DrawLayer): DrawLayer | null | undefined {
  'worklet';
  const matte = d.matte;
  if (!matte || matte.layerId === d.id || ctx.depth >= MAX_DEPTH) return undefined;
  if (!ctx.comp.parents[matte.layerId] && !ctx.comp.layers[matte.layerId]) return undefined;
  return evaluateLayer(ctx.scene, ctx.compId, matte.layerId, ctx.time, ctx.overrides);
}

/** Paint for a layer that multiplies what is below with its own alpha or brightness. */
function mattePaint(inverted: boolean, luma: boolean) {
  'worklet';
  const paint = takePaint();
  paint.setBlendMode(inverted ? BM_DST_OUT : BM_DST_IN);
  if (luma) paint.setColorFilter(track(Skia.ColorFilter.MakeLumaColorFilter()));
  return paint;
}

/** Does any of the effects belong to `kinds`? */
function hasAny(effects: ResolvedEffect[], kinds: Partial<Record<EffectType, true>>): boolean {
  'worklet';
  for (let i = 0; i < effects.length; i++) if (kinds[effects[i]!.type]) return true;
  return false;
}

/** The effects of a layer, from the frame before if nothing they depend on has changed. `tint` is a transition's dip to a colour. */
function graphOf(
  cache: LayerCache,
  effects: ResolvedEffect[],
  tint: number[] | null,
  k: number,
  box: Box,
  ink: Box,
  opaque: boolean,
  fills: boolean,
  time: number,
): EffectGraph {
  'worklet';
  const old = cache.graph;
  if (
    old && tint === null && !old.moving && old.effects === effects && old.k === k && old.fills === fills && old.opaque === opaque &&
    old.box[0] === box[0] && old.box[1] === box[1] && old.box[2] === box[2] && old.box[3] === box[3] &&
    old.ink[0] === ink[0] && old.ink[1] === ink[1] && old.ink[2] === ink[2] && old.ink[3] === ink[3]
  ) {
    return old.graph;
  }
  const graph = buildEffects(effects, { k, box, ink, opaque, fills, time });
  if (tint) graph.node = shaderNode('tint', tint, 0, [graph.node]);
  const moving = tint !== null || hasAny(effects, MOVING);
  cache.graph = { effects, k, box, ink, opaque, fills, moving, graph };
  return graph;
}

/** The paint that sends a layer through `node`. The native filter stays as long as the graph gives the same picture. */
function filterPaint(cache: LayerCache, node: FilterNode, alpha: number, blend: SkBlendMode): SkPaint {
  'worklet';
  const kept = (cache.filterPaint = cache.filterPaint ?? keptPaint());
  // Skia has no such filters in the browser; there the steps are drawn one by one.
  if (!isCanvasKit() && !(cache.filter && sameGraph(cache.filter.node, node))) {
    const native = makeImageFilter(node);
    kept.paint.setImageFilter(native);
    if (cache.filter) release(cache.filter.native);
    cache.filter = { node, native };
  }
  return setPlacement(kept, alpha, blend);
}

/**
 * Bounds for `canvas.saveLayer`: a size hint. They must be a native rect: for a
 * plain object react-native-skia 2.6 keeps a pointer to a temporary that is
 * already gone (JsiSkCanvas.h, saveLayer). Other calls copy the rect.
 */
function layerBounds(cache: LayerCache, box: Box, by: number): SkRect {
  'worklet';
  const l = Math.floor(box[0] - by);
  const t = Math.floor(box[1] - by);
  const r = Math.ceil(box[2] + by);
  const b = Math.ceil(box[3] + by);
  const key = cache.boundsBox;
  if (cache.bounds && key[0] === l && key[1] === t && key[2] === r && key[3] === b) return cache.bounds;
  if (cache.bounds) release(cache.bounds);
  cache.bounds = Skia.XYWHRect(l, t, r - l, b - t);
  cache.boundsBox = [l, t, r, b];
  return cache.bounds;
}

/** Opens a layer that goes onto the canvas with one opacity and blend mode. */
function isolateLayer(canvas: SkCanvas, cache: LayerCache, ink: Box, k: number, alpha: number, blend: SkBlendMode): void {
  'worklet';
  cache.layerPaint = cache.layerPaint ?? keptPaint();
  canvas.saveLayer(setPlacement(cache.layerPaint, alpha, blend), layerBounds(cache, ink, 2 / k));
}

/** The whole pixels of `box` that are on screen. */
function pixelBox(box: Box, screen: Box): Box {
  'worklet';
  const l = Math.max(0, Math.floor(box[0]) - 1);
  const t = Math.max(0, Math.floor(box[1]) - 1);
  const r = Math.min(Math.ceil(screen[2]), Math.ceil(box[2]) + 1);
  const b = Math.min(Math.ceil(screen[3]), Math.ceil(box[3]) + 1);
  return [l, t, Math.max(l, r), Math.max(t, b)];
}

/** The content itself. The canvas is in layer px, `k` output px each. */
function drawContent(
  canvas: SkCanvas,
  ctx: Context,
  d: DrawLayer,
  c: Content,
  cache: LayerCache,
  k: number,
  alpha: number,
  blend: SkBlendMode,
  drawComp: RenderComp,
): void {
  'worklet';
  if (c.media) {
    cache.picturePaint = cache.picturePaint ?? keptPaint();
    drawMedia(canvas, c.media, c.frame, k, ctx.mipsBelow, setPlacement(cache.picturePaint, alpha, blend));
  } else if (c.shape) {
    drawShape(canvas, c.shape, cache, alpha, blend);
  } else if (c.text) {
    drawText(canvas, c.text.style, c.text.layout, cache);
  } else if (c.group) {
    const inner = c.group;
    canvas.save();
    canvas.concat([1 / k, 0, -inner.width / 2, 0, 1 / k, -inner.height / 2, 0, 0, 1]);
    const nested: Context = {
      ...ctx,
      comp: inner,
      compId: inner.id,
      time: d.sourceTime,
      s: k,
      prefix: `${ctx.prefix}${d.id}/`,
      depth: ctx.depth + 1,
    };
    drawComp(canvas, nested, false);
    canvas.restore();
  }
}

/** A layer without effects, masks, wipe, matte or transition: no spaces in between, and mostly one call. */
function paintPlain(
  canvas: SkCanvas,
  ctx: Context,
  d: DrawLayer,
  c: Content,
  cache: LayerCache,
  toScreen: Mat3,
  k: number,
  blend: SkBlendMode,
  drawComp: RenderComp,
): void {
  'worklet';
  const m = c.media;
  const upright = toScreen[1] === 0 && toScreen[3] === 0 && toScreen[6] === 0 && toScreen[7] === 0 && toScreen[8] === 1;
  if (
    m && upright && toScreen[0] > 0 && toScreen[4] > 0 && mipmapFor(m, k, ctx.mipsBelow) === MIPMAP_NONE &&
    m.matrix[1] === 0 && m.matrix[3] === 0 && m.matrix[0] > 0 && m.matrix[4] > 0
  ) {
    const f = c.frame;
    const x = f[0] * toScreen[0] + toScreen[2];
    const y = f[1] * toScreen[4] + toScreen[5];
    const dst = { x, y, width: (f[2] - f[0]) * toScreen[0], height: (f[3] - f[1]) * toScreen[4] };
    cache.picturePaint = cache.picturePaint ?? keptPaint();
    canvas.drawImageRectOptions(
      m.image, m.src, dst, FILTER_LINEAR, MIPMAP_NONE, setPlacement(cache.picturePaint, d.opacity, blend),
    );
    return;
  }
  canvas.save();
  canvas.concat(toScreen);
  const isolate =
    (!c.single && (d.opacity < 1 || blend !== BM_SRC_OVER)) || (c.group !== null && needsIsolation(c.group));
  if (isolate) {
    isolateLayer(canvas, cache, c.ink, k, d.opacity, blend);
    drawContent(canvas, ctx, d, c, cache, k, 1, BM_SRC_OVER, drawComp);
    canvas.restore();
  } else {
    drawContent(canvas, ctx, d, c, cache, k, d.opacity, blend, drawComp);
  }
  canvas.restore();
}

/**
 * Borders and a shadow around a plain rectangle (a video, a photo) are shapes
 * that can be drawn: rounded rectangles underneath, the last one blurred. As
 * filters they take half a dozen passes, and more samples than anything else.
 * Returns them outermost first, with the effects that are left for the picture
 * itself; null if anything else is involved.
 */
function splitFrame(cache: LayerCache, effects: ResolvedEffect[]): FrameSplit | null {
  'worklet';
  const last = cache.frame;
  if (last && last.effects === effects) return last.split;
  let at = 0;
  // Before them only effects that leave the picture a solid rectangle.
  while (at < effects.length && KEEPS_RECT[effects[at]!.type]) at++;
  let grow = 0;
  let clear = false;
  let shapes: Underlay[] | null = at < effects.length ? [] : null;
  for (let i = at; shapes && i < effects.length; i++) {
    const { type, params } = effects[i]!;
    const value = (key: string) => {
      const v = params[key];
      return typeof v === 'number' && v === v ? v : 0;
    };
    const color = typeof params.color === 'string' ? params.color : '#000000';
    if (type === 'border') {
      const width = value('width');
      if (width < 0.05) continue;
      // Through a see-through border the shapes below it would show.
      if (clear) shapes = null;
      else {
        grow += width;
        clear = parseColor(color)[3] < 1;
        shapes.unshift({ grow, dx: 0, dy: 0, sigma: 0, color, alpha: 1 });
      }
    } else if (type === 'dropShadow' && i === effects.length - 1 && !clear) {
      const alpha = Math.min(1, value('opacity') / 100);
      if (alpha <= 0) continue;
      const a = (value('angle') * Math.PI) / 180;
      const d = value('distance');
      shapes.unshift({ grow, dx: Math.cos(a) * d, dy: Math.sin(a) * d, sigma: value('blur') / 2, color, alpha });
    } else {
      shapes = null;
    }
  }
  const split = shapes ? { rest: effects.slice(0, at), shapes } : null;
  cache.frame = { effects, split };
  return split;
}

/** The canvas is in layer px. */
function drawUnderlays(canvas: SkCanvas, cache: LayerCache, shapes: Underlay[], frame: Box): void {
  'worklet';
  for (let i = 0; i < shapes.length; i++) {
    const u = shapes[i]!;
    const kept = (cache.underlays[i] = cache.underlays[i] ?? keptPaint());
    const paint = setFlat(kept, u.color, u.alpha, BM_SRC_OVER);
    if (kept.size !== u.sigma) {
      kept.size = u.sigma;
      paint.setMaskFilter(u.sigma > 0 ? track(Skia.MaskFilter.MakeBlur(BLUR_NORMAL, u.sigma, true)) : null);
    }
    const rect = boxRect([frame[0] - u.grow + u.dx, frame[1] - u.grow + u.dy, frame[2] + u.grow + u.dx, frame[3] + u.grow + u.dy]);
    if (u.grow > 0) canvas.drawRRect({ rect, rx: u.grow, ry: u.grow }, paint);
    else canvas.drawRect(rect, paint);
  }
}

/** Moves or turns the layer, or scales it evenly: blurs keep their shape. */
function isEven(m: Mat3): boolean {
  'worklet';
  const e = 1e-3 * (Math.abs(m[0]) + Math.abs(m[1]));
  const same = Math.abs(m[0] - m[4]) < e && Math.abs(m[1] + m[3]) < e;
  const flipped = Math.abs(m[0] + m[4]) < e && Math.abs(m[1] - m[3]) < e;
  return m[6] === 0 && m[7] === 0 && (same || flipped);
}

/** Draws one layer from scratch. The canvas is in the composition's raster space. */
function paintLayer(canvas: SkCanvas, ctx: Context, d: DrawLayer, place: Placement, cache: LayerCache, drawComp: RenderComp): void {
  'worklet';
  const side = place.side;
  let alpha = d.opacity * (side ? side.alpha : 1);
  const wipe = wipeOf(d);
  cache.filtered = null;
  if (!(alpha > 0.001) || wipe <= 0.0005) return;
  const content = contentOf(ctx, d, cache);
  if (!content) return;

  // Layer px → raster px of the composition.
  const toScreen =
    side && side.move ? mul3(scale3(ctx.s), mul3(side.move, flatten(d.matrix))) : toRaster(d.matrix, ctx.s);
  let k = rasterScale(toScreen, content.frame);
  // Edge-on or squashed flat: nothing to see.
  if (!(k > 1e-3) || !hasArea(toScreen)) return;
  const n = content.ink;
  const screen: Box = [0, 0, ctx.comp.width * ctx.s, ctx.comp.height * ctx.s];

  const matte = matteSource(ctx, d);
  if (matte === undefined && side === null && wipe >= 1 && d.effects.length === 0 && d.masks.length === 0) {
    const seen = mapBox(toScreen, growBox(n, 1 / k));
    if (!seen || boxesMeet(seen, screen)) paintPlain(canvas, ctx, d, content, cache, toScreen, k, place.blend, drawComp);
    return;
  }

  if (
    matte === undefined && side === null && wipe >= 1 && d.effects.length > 0 && d.masks.length === 0 &&
    content.opaque && content.media && isEven(toScreen)
  ) {
    const split = splitFrame(cache, d.effects);
    if (split) {
      let spread = 0;
      for (let i = 0; i < split.shapes.length; i++) {
        const u = split.shapes[i]!;
        spread = Math.max(spread, u.grow + Math.max(Math.abs(u.dx), Math.abs(u.dy)) + u.sigma * 3);
      }
      const seen = mapBox(toScreen, growBox(n, spread + 1 / k)) ?? screen;
      if (!boxesMeet(seen, screen)) return;
      const inside = mapBox(toScreen, n);
      const hidden =
        toScreen[1] === 0 && inside !== null && inside[0] <= 0.5 && inside[1] <= 0.5 &&
        inside[2] >= screen[2] - 0.5 && inside[3] >= screen[3] - 0.5;
      const isolate = alpha < 1 || place.blend !== BM_SRC_OVER;
      if (isolate) isolateLayer(canvas, cache, seen, 1, alpha, place.blend);
      if (!hidden) {
        canvas.save();
        canvas.concat(toScreen);
        drawUnderlays(canvas, cache, split.shapes, content.frame);
        canvas.restore();
      }
      paintLayer(canvas, ctx, { ...d, opacity: 1, effects: split.rest }, PLAIN, cache, drawComp);
      if (isolate) canvas.restore();
      return;
    }
  }

  // That mapping split into a scale `k`, where effects are computed, and the rest.
  k = Math.min(k, MAX_RASTER / Math.max(n[2] - n[0], n[3] - n[1], 1));
  const heavy = (side !== null && side.blur > 0) || hasAny(d.effects, HEAVY);
  if (heavy || (d.effects.length > 0 && !content.media)) {
    const scaled = ctx.moving && cache.k !== k;
    cache.k = k;
    k *= ctx.quality;
    if (scaled || (ctx.moving && ctx.quality < 1)) k = Math.pow(2, Math.round(Math.log2(k) * SCALES_PER_OCTAVE) / SCALES_PER_OCTAVE);
  }
  const snapped = snapToPixels(mul3(toScreen, scale3(1 / k)));
  const world = snapped.move;
  const dx = snapped.dx;
  const dy = snapped.dy;
  const f = content.frame;
  const frame: Box = [f[0] * k + dx, f[1] * k + dy, f[2] * k + dx, f[3] * k + dy];
  const ink: Box = [n[0] * k + dx, n[1] * k + dy, n[2] * k + dx, n[3] * k + dy];

  let effects: ResolvedEffect[] = d.effects;
  if (side && side.blur > 0) {
    const radius = (side.blur * ctx.s) / k;
    effects = effects.concat([{ id: 'transition', type: 'gaussianBlur', preset: null, params: { radius } }]);
  }
  const solid = content.opaque && d.masks.length === 0;
  const onScreen = mapBox(world, frame);
  const fills =
    solid && onScreen !== null && world[1] === 0 && world[3] === 0 &&
    onScreen[0] <= 0.5 && onScreen[1] <= 0.5 && onScreen[2] >= screen[2] - 0.5 && onScreen[3] >= screen[3] - 0.5;
  const tint = side && side.tint && side.tint[3] > 0.001 ? side.tint : null;
  const graph = effects.length > 0 || tint ? graphOf(cache, effects, tint, k, frame, ink, solid, fills, d.localTime) : null;
  const node = graph ? graph.node : null;
  const output = growBox(ink, (graph ? graph.spread : 0) + 1);
  const seen = mapBox(world, output);
  if (seen && !boxesMeet(seen, screen)) return;

  const inverted = d.matte ? d.matte.mode === 'alphaInverted' || d.matte.mode === 'lumaInverted' : false;
  if (matte === null && !inverted) return;

  const base = canvas.save();
  if (side && side.clip) {
    // Whole pixels, so the two halves of a wipe meet without a seam.
    const x0 = Math.round(side.clip[0] * ctx.s);
    const x1 = side.clip[2] >= ctx.comp.width ? Math.ceil(screen[2]) : Math.round(side.clip[2] * ctx.s);
    const y0 = Math.round(side.clip[1] * ctx.s);
    const y1 = side.clip[3] >= ctx.comp.height ? Math.ceil(screen[3]) : Math.round(side.clip[3] * ctx.s);
    canvas.clipRect({ x: x0, y: y0, width: Math.max(0, x1 - x0), height: Math.max(0, y1 - y0) }, CLIP_INTERSECT, false);
  }
  let blend = place.blend;
  if (matte) {
    const paint = takePaint();
    if (alpha < 1) paint.setAlphaf(alpha);
    paint.setBlendMode(blend);
    canvas.saveLayer(paint);
    canvas.save();
    alpha = 1;
    blend = BM_SRC_OVER;
  }

  canvas.concat(world);
  if (wipe < 1) {
    canvas.clipRect(boxRect(uncovered(d, output, wipe)), CLIP_INTERSECT, true);
  }

  const masks = d.masks.length > 0 ? maskCache(cache, d.masks, f[2] - f[0], f[3] - f[1]) : null;
  const clipMasks = masks !== null && canClip(d.masks, k);
  const softMasks = masks !== null && !clipMasks;

  // A picture whose effects only look up colours or a few pixels is one draw, without any layer.
  const media = content.media;
  const mip = media ? mipmapFor(media, k, ctx.mipsBelow) : MIPMAP_NONE;
  const oneDraw =
    media !== null && graph !== null && node !== null && graph.taps <= 9 && !softMasks && !(graph.jumps && mip !== MIPMAP_NONE) &&
    (graph.pointwise || (d.masks.length === 0 && (content.opaque || !media.cropped)));
  if (oneDraw) {
    // Shader coordinates are raster px.
    const toFrame = mul3([k, 0, dx, 0, k, dy, 0, 0, 1], media.matrix);
    if (clipMasks) {
      canvas.save();
      canvas.concat([k, 0, dx, 0, k, dy, 0, 0, 1]);
      clipToMasks(canvas, masks);
      canvas.concat([1 / k, 0, -dx / k, 0, 1 / k, -dy / k, 0, 0, 1]);
    }
    const tile = content.opaque ? TILE_CLAMP : TILE_DECAL;
    const m = track(Skia.Matrix(toFrame));
    const source = track(media.image.makeShaderOptions(tile, tile, FILTER_LINEAR, mip, m));
    cache.shaderPaint = cache.shaderPaint ?? keptPaint();
    const paint = setPlacement(cache.shaderPaint, alpha, blend);
    paint.setShader(toShader(node, source));
    canvas.drawRect(boxRect(graph.pointwise || content.opaque ? frame : output), paint);
    // The paint stays, the video frame in it must not.
    paint.setShader(null);
    if (clipMasks) canvas.restore();
  } else {
    let target = canvas;
    let raster: RasterLayer | null = null;
    if (node) {
      canvas.clipRect(boxRect(growBox(output, 1)), CLIP_INTERSECT, true);
      const paint = filterPaint(cache, node, alpha, blend);
      cache.filtered = pixelBox(seen ?? screen, screen);
      if (isCanvasKit()) {
        const inverse = invert3(world);
        raster = openRaster(canvas, node, output, inverse ? mapBox(inverse, screen) : null, paint);
        target = raster.canvas;
      } else {
        canvas.saveLayer(paint, layerBounds(cache, ink, 2));
      }
      alpha = 1;
      blend = BM_SRC_OVER;
    }
    target.save();
    target.concat([k, 0, dx, 0, k, dy, 0, 0, 1]);
    if (clipMasks) clipToMasks(target, masks);
    const isolate =
      softMasks || (!content.single && (alpha < 1 || blend !== BM_SRC_OVER)) ||
      (content.group !== null && needsIsolation(content.group));
    if (isolate) {
      const paint = takePaint();
      if (alpha < 1) paint.setAlphaf(alpha);
      paint.setBlendMode(blend);
      const by = 2 / k;
      target.saveLayer(paint, track(Skia.XYWHRect(n[0] - by, n[1] - by, n[2] - n[0] + 2 * by, n[3] - n[1] + 2 * by)));
      alpha = 1;
      blend = BM_SRC_OVER;
    }
    drawContent(target, ctx, d, content, cache, k, alpha, blend, drawComp);
    if (softMasks) {
      const holds = growBox(n, 2 / k);
      const area = (holds[2] - holds[0]) * (holds[3] - holds[1]) * k * k * ctx.budget.zoom;
      const kept = area > 0 && area <= MAX_PIXELS && area <= ctx.budget.px ? maskPixels(masks, holds, k) : null;
      if (kept) {
        ctx.budget.px -= area;
        target.drawRect(kept.rect, kept.paint);
      } else {
        const paint = takePaint();
        paint.setBlendMode(BM_DST_IN);
        target.saveLayer(paint);
        drawMaskCoverage(target, masks);
        target.restore();
      }
    }
    if (isolate) target.restore();
    target.restore();
    if (raster) closeRaster(raster);
    else if (node) canvas.restore();
  }

  if (matte && d.matte) {
    canvas.restore();
    canvas.saveLayer(mattePaint(inverted, d.matte.mode === 'luma' || d.matte.mode === 'lumaInverted'));
    paintLayer(canvas, { ...ctx, depth: ctx.depth + 1 }, matte, PLAIN, layerCache(matte.layer), drawComp);
    canvas.restore();
  }
  canvas.restoreToCount(base);
}

/** Draws a layer at rest: recorded once, then a single call. If its effects are costly, the GPU may keep the result. */
function drawResting(canvas: SkCanvas, ctx: Context, d: DrawLayer, place: Placement, cache: LayerCache, drawComp: RenderComp): void {
  'worklet';
  const box = cache.filtered;
  const area = box ? (box[2] - box[0]) * (box[3] - box[1]) * ctx.budget.zoom : 0;
  const asPixels = area > 0 && area <= MAX_PIXELS && area <= ctx.budget.px;
  // Pixels are worked out once, so at full quality. A recorded effect runs again every frame.
  const quality = asPixels || !box ? 1 : ctx.quality;
  if (cache.picture && ((cache.pixels !== null) !== asPixels || cache.quality !== quality)) dropPicture(cache);
  if (!cache.picture) {
    const recorder = sharedRecorder();
    const target = recorder.beginRecording();
    try {
      // Nothing in it is kept as pixels: that takes the recorder that is in use here.
      paintLayer(target, { ...ctx, quality, moving: false, mipsBelow: 0.36, budget: { zoom: 0, px: 0 } }, d, asPixels ? PLAIN : place, cache, drawComp);
    } finally {
      cache.picture = recorder.finishRecordingAsPicture();
      cache.quality = quality;
      cache.filtered = box;
    }
    if (asPixels && box) cache.pixels = pixelsOf(cache.picture, box, place.blend);
  }
  if (cache.pixels) {
    ctx.budget.px -= area;
    canvas.drawRect(cache.pixels.rect, cache.pixels.paint);
  } else {
    canvas.drawPicture(cache.picture);
  }
}

/** Draws one layer: from scratch if anything about it has changed since the last frame. */
function drawLayer(canvas: SkCanvas, ctx: Context, d: DrawLayer, place: Placement, drawComp: RenderComp): void {
  'worklet';
  const { layer } = d;
  const cache = layerCache(layer);
  if (place.side === null && layer.matte === null && layer.type !== 'video' && layer.type !== 'group') {
    const image = layer.type === 'image' ? (ctx.images[layer.assetId] ?? null) : null;
    if (
      cache.scale === ctx.s && cache.image === image && cache.fonts === ctx.fonts &&
      (cache.drawn === d ||
        (cache.matrix === d.matrix && cache.values === d.values && cache.effects === d.effects && cache.masks === d.masks &&
          cache.opacity === d.opacity && cache.blend === place.blend))
    ) {
      cache.drawn = d;
      if (!cache.alive) {
        drawResting(canvas, ctx, d, place, cache, drawComp);
        return;
      }
    } else {
      if (cache.effects !== d.effects) cache.alive = hasAny(d.effects, MOVING);
      cache.drawn = d;
      cache.matrix = d.matrix;
      cache.values = d.values;
      cache.effects = d.effects;
      cache.masks = d.masks;
      cache.opacity = d.opacity;
      cache.scale = ctx.s;
      cache.blend = place.blend;
      cache.image = image;
      cache.fonts = ctx.fonts;
      if (cache.picture) dropPicture(cache);
    }
  }
  paintLayer(canvas, ctx, d, place, cache, drawComp);
}

// ───────────────────────────── Adjustment layers ─────────────────────────────

/** Where an adjustment works: its masks, wipe and matte, as alpha over the composition. */
function drawAdjustmentCoverage(
  canvas: SkCanvas,
  ctx: Context,
  d: DrawLayer,
  matte: DrawLayer | null | undefined,
  drawComp: RenderComp,
): void {
  'worklet';
  canvas.save();
  canvas.concat(mul3(scale3(ctx.s), flatten(d.matrix)));
  const wipe = wipeOf(d);
  if (wipe < 1) {
    canvas.clipRect(boxRect(uncovered(d, [-d.width / 2, -d.height / 2, d.width / 2, d.height / 2], wipe)), CLIP_INTERSECT, true);
  }
  canvas.saveLayer();
  drawMaskCoverage(canvas, maskCache(layerCache(d.layer), d.masks, d.width, d.height));
  canvas.restore();
  canvas.restore();
  if (!d.matte || !matte) return;
  const mode = d.matte.mode;
  canvas.saveLayer(mattePaint(mode === 'alphaInverted' || mode === 'lumaInverted', mode === 'luma' || mode === 'lumaInverted'));
  paintLayer(canvas, { ...ctx, depth: ctx.depth + 1 }, matte, PLAIN, layerCache(matte.layer), drawComp);
  canvas.restore();
}

/**
 * The filter that turns "everything below" into the adjusted picture, or null
 * if the adjustment does nothing now. Strength, masks and blend mode are part of
 * the filter, so the stack below is drawn only once.
 */
function adjustmentNode(ctx: Context, d: DrawLayer, drawComp: RenderComp): FilterNode | null {
  'worklet';
  const opacity = Math.min(1, d.opacity);
  const wipe = wipeOf(d);
  if (!(opacity > 0.001) || wipe <= 0.0005) return null;
  const matte = matteSource(ctx, d);
  if (matte === null && d.matte && (d.matte.mode === 'alpha' || d.matte.mode === 'luma')) return null;

  const cache = layerCache(d.layer);
  const box: Box = [0, 0, ctx.comp.width * ctx.s, ctx.comp.height * ctx.s];
  let node: FilterInput = graphOf(cache, d.effects, null, ctx.s, box, box, true, isSolid(ctx.comp.background), d.localTime).node;
  if (d.layer.blendMode !== 'normal') {
    node = { op: 'blend', mode: skBlendMode(d.layer.blendMode), back: null, front: node };
  }
  if (!node) return null;

  if (d.masks.length > 0 || wipe < 1 || matte) {
    let picture: SkPicture;
    if (cache.picture && !matte && cache.matrix === d.matrix && cache.values === d.values && cache.masks === d.masks && cache.scale === ctx.s) {
      picture = cache.picture;
    } else {
      const recorder = track(Skia.PictureRecorder());
      drawAdjustmentCoverage(recorder.beginRecording(boxRect(box)), ctx, d, matte, drawComp);
      picture = recorder.finishRecordingAsPicture();
      dropPicture(cache);
      cache.picture = picture;
      cache.matrix = matte ? null : d.matrix;
      cache.values = d.values;
      cache.masks = d.masks;
      cache.scale = ctx.s;
    }
    return shaderNode('mixMask', [opacity, 0, 0, 0], 0, [null, node, { op: 'picture', picture, box }]);
  }
  return opacity < 0.999 ? shaderNode('mixAmount', [opacity, 0, 0, 0], 0, [null, node]) : node;
}

// ───────────────────────────── A composition ─────────────────────────────

/** The part of the frame a clip fills, raster px; all of it for anything that isn't an upright, solid picture. */
function windowOf(d: DrawLayer, content: Content, s: number, frame: Box): Box {
  'worklet';
  const seen = content.opaque ? mapBox(toRaster(d.matrix, s), content.frame) : null;
  if (!seen || !boxesMeet(seen, frame)) return frame;
  return [Math.max(seen[0], frame[0]), Math.max(seen[1], frame[1]), Math.min(seen[2], frame[2]), Math.min(seen[3], frame[3])];
}

/**
 * Two clips that a shader combines: the outgoing one is drawn into a layer, the
 * incoming one is recorded and goes into that layer's filter. That is one more
 * picture the size of the frame than two clips cost anyway, and only while the
 * transition runs.
 */
function drawMixed(canvas: SkCanvas, given: Context, from: DrawLayer, to: DrawLayer, a: Content, b: Content, drawComp: RenderComp): void {
  'worklet';
  const t = from.transition!;
  const base = canvas.save();
  let ctx = given;
  if (ctx.quality < 1) {
    // Its passes cover the whole frame: everything goes in at the lower resolution.
    canvas.scale(1 / ctx.quality, 1 / ctx.quality);
    ctx = { ...ctx, s: ctx.s * ctx.quality, quality: 1 };
  }
  const frame: Box = [0, 0, ctx.comp.width * ctx.s, ctx.comp.height * ctx.s];
  const one = windowOf(from, a, ctx.s, frame);
  const two = windowOf(to, b, ctx.s, frame);
  // Whole pixels that both pictures fill completely, so that their edges can be repeated.
  const l = Math.ceil(Math.min(one[0], two[0]) - 0.02);
  const top = Math.ceil(Math.min(one[1], two[1]) - 0.02);
  const window: Box = [
    l, top,
    Math.max(l + 1, Math.floor(Math.max(one[2], two[2]) + 0.02)), Math.max(top + 1, Math.floor(Math.max(one[3], two[3]) + 0.02)),
  ];
  const all: Box = [0, 0, Math.ceil(frame[2] - 0.02), Math.ceil(frame[3] - 0.02)];

  const recorder = track(Skia.PictureRecorder());
  drawLayer(recorder.beginRecording(boxRect(all)), ctx, to, PLAIN, drawComp);
  const picture = track(recorder.finishRecordingAsPicture());
  const node = mixPair(t.type, t.progress, { window, frame, solid: a.opaque && b.opaque }, { op: 'picture', picture, box: all });

  const paint = takePaint();
  paint.setBlendMode(skBlendMode(t.progress < 0.5 ? from.layer.blendMode : to.layer.blendMode));
  if (isCanvasKit()) {
    const raster = openRaster(canvas, node, all, null, paint);
    drawLayer(raster.canvas, ctx, from, PLAIN, drawComp);
    closeRaster(raster);
  } else {
    paint.setImageFilter(track(makeImageFilter(node)));
    canvas.saveLayer(paint, track(Skia.XYWHRect(0, 0, all[2], all[3])));
    drawLayer(canvas, ctx, from, PLAIN, drawComp);
    // The paint is used again and must not hold on to the video frames in the filter.
    paint.setImageFilter(null);
  }
  canvas.restoreToCount(base);
}

/** Two clips in a transition, drawn as one picture. */
function drawPair(canvas: SkCanvas, ctx: Context, from: DrawLayer, to: DrawLayer, drawComp: RenderComp): void {
  'worklet';
  const t = from.transition!;
  const width = ctx.comp.width;
  const height = ctx.comp.height;
  const mode = pairMode(t.type);
  const a = transitionSide(t.type, 'out', t.progress, width, height);
  const b = transitionSide(t.type, 'in', to.transition ? to.transition.progress : t.progress, width, height);
  const fromBlend = skBlendMode(from.layer.blendMode);
  const toBlend = skBlendMode(to.layer.blendMode);
  // If a decoder hasn't delivered one of the two yet, show the other one in full instead of a dip.
  const fromContent = contentOf(ctx, from, layerCache(from.layer));
  const toContent = contentOf(ctx, to, layerCache(to.layer));
  const hasFrom = fromContent !== null;
  const hasTo = toContent !== null;
  const all: Box = [0, 0, width, height];
  const one = fromContent ? windowOf(from, fromContent, 1, all) : all;
  const two = toContent ? windowOf(to, toContent, 1, all) : all;
  const full =
    Math.min(one[0], two[0]) < 1 && Math.min(one[1], two[1]) < 1 && Math.max(one[2], two[2]) > width - 1 && Math.max(one[3], two[3]) > height - 1;
  if (needsBoth(t.type, full)) {
    if (fromContent && toContent && t.progress > 1e-4 && t.progress < 1 - 1e-4) {
      drawMixed(canvas, ctx, from, to, fromContent, toContent, drawComp);
    } else if (hasTo && (!hasFrom || t.progress > 0.5)) {
      drawLayer(canvas, ctx, to, { side: null, blend: toBlend }, drawComp);
    } else {
      drawLayer(canvas, ctx, from, { side: null, blend: fromBlend }, drawComp);
    }
    return;
  }
  if (!hasTo) a.alpha = 1;
  if (!hasFrom) b.alpha = 1;
  if (mode === 'cross') {
    const paint = takePaint();
    paint.setBlendMode(t.progress < 0.5 ? fromBlend : toBlend);
    canvas.saveLayer(paint);
    drawLayer(canvas, ctx, from, { side: a, blend: BM_SRC_OVER }, drawComp);
    drawLayer(canvas, ctx, to, { side: b, blend: BM_PLUS }, drawComp);
    canvas.restore();
  } else if (mode === 'inOnTop') {
    drawLayer(canvas, ctx, from, { side: a, blend: fromBlend }, drawComp);
    drawLayer(canvas, ctx, to, { side: b, blend: toBlend }, drawComp);
  } else {
    drawLayer(canvas, ctx, to, { side: b, blend: toBlend }, drawComp);
    drawLayer(canvas, ctx, from, { side: a, blend: fromBlend }, drawComp);
  }
}

/** An adjustment that is open: what is below it is being drawn into its filter. */
type OpenStep = { canvas: SkCanvas; parent: SkCanvas; raster: RasterLayer | null };

/** Draws a composition. The canvas is in its raster space: composition px times `ctx.s`. */
function renderComp(canvas: SkCanvas, given: Context, isolate: boolean): void {
  'worklet';
  const { comp } = given;
  const layers = evaluateScene(given.scene, given.compId, given.time, given.overrides);
  runtimeCache().drawn += layers.length;

  // A layer that is a matte right now only shapes the other one.
  let sources: Record<ID, true> | null = null;
  let adjusted = false;
  for (let i = 0; i < layers.length; i++) {
    const d = layers[i]!;
    if (d.matte && d.matte.layerId !== d.id) {
      sources = sources ?? {};
      sources[d.matte.layerId] = true;
    }
    if (d.layer.type === 'adjustment' && (d.effects.length > 0 || d.layer.blendMode !== 'normal')) adjusted = true;
  }

  const base = canvas.save();
  canvas.clipRect({ x: 0, y: 0, width: comp.width * given.s, height: comp.height * given.s }, CLIP_INTERSECT, true);
  let ctx = given;
  if (adjusted && ctx.quality < 1) {
    // The passes of an adjustment cover the whole frame: everything goes in at the lower resolution.
    canvas.scale(1 / ctx.quality, 1 / ctx.quality);
    ctx = { ...ctx, s: ctx.s * ctx.quality, quality: 1 };
  }
  const box: Box = scaleBox([0, 0, comp.width, comp.height], ctx.s);
  if (isolate && !isSolid(comp.background) && needsIsolation(comp)) canvas.saveLayer();

  const nodes: (FilterNode | null)[] = [];
  const open: OpenStep[] = [];
  let target = canvas;
  for (let i = layers.length - 1; adjusted && i >= 0; i--) {
    const d = layers[i]!;
    const node = d.layer.type === 'adjustment' && !(sources && sources[d.id]) ? adjustmentNode(ctx, d, renderComp) : null;
    nodes[i] = node;
    if (!node) continue;
    const cache = layerCache(d.layer);
    const paint = filterPaint(cache, node, 1, BM_SRC_OVER);
    const parent = target;
    let raster: RasterLayer | null = null;
    if (isCanvasKit()) {
      raster = openRaster(parent, node, box, null, paint);
      target = raster.canvas;
      target.clipRect(boxRect(box), CLIP_INTERSECT, true);
    } else {
      parent.saveLayer(paint, layerBounds(cache, box, 2));
    }
    open.push({ canvas: target, parent, raster });
  }

  if (parseColor(comp.background)[3] > 0) target.drawColor(hexColor(comp.background));

  for (let i = 0; i < layers.length; i++) {
    const d = layers[i]!;
    if (sources && sources[d.id]) continue;
    if (d.layer.type === 'adjustment') {
      const step = nodes[i] ? open.pop() : undefined;
      if (step) {
        if (step.raster) closeRaster(step.raster);
        else step.canvas.restore();
        target = step.parent;
      }
      continue;
    }
    if (!d.transition) {
      drawLayer(target, ctx, d, d.layer.blendMode === 'normal' ? PLAIN : { side: null, blend: skBlendMode(d.layer.blendMode) }, renderComp);
      continue;
    }
    const next = layers[i + 1];
    if (
      d.transition.role === 'out' &&
      next && next.transition && next.transition.role === 'in' &&
      next.layer.trackId === d.layer.trackId && !(sources && sources[next.id])
    ) {
      drawPair(target, ctx, d, next, renderComp);
      i++;
      continue;
    }
    // A lone half (its partner is hidden or a matte) still plays its own side.
    const side = transitionSide(d.transition.type, d.transition.role, d.transition.progress, comp.width, comp.height);
    drawLayer(target, ctx, d, { side, blend: skBlendMode(d.layer.blendMode) }, renderComp);
  }
  canvas.restoreToCount(base);
}

export function drawScene(args: DrawSceneArgs): void {
  'worklet';
  const { canvas, scene, compId, width, height } = args;
  const comp = scene.comps[compId];
  if (!comp || !(width > 0) || !(height > 0)) return;
  beginFrame();
  tickCaches();
  const base = canvas.save();
  try {
    canvas.clipRect({ x: 0, y: 0, width, height }, CLIP_INTERSECT, false);
    // Rounding can make the output's shape differ by a pixel: then cover it. A really different shape is fitted.
    const sx = width / comp.width;
    const sy = height / comp.height;
    const s = Math.abs(sx / sy - 1) < 0.02 ? Math.max(sx, sy) : Math.min(sx, sy);
    const x = Math.round((width - comp.width * s) / 2);
    const y = Math.round((height - comp.height * s) / 2);
    if (x !== 0 || y !== 0) canvas.translate(x, y);
    const quality = args.quality ?? 1;
    const ctx: Context = {
      scene,
      comp,
      compId,
      time: args.time,
      frames: args.frames,
      images: args.images,
      fonts: args.fonts,
      overrides: args.overrides,
      s,
      prefix: '',
      depth: 0,
      quality: quality > 0 && quality < 1 ? quality : 1,
      moving: args.moving === true,
      mipsBelow: args.moving !== true ? 0.36 : quality < 1 ? 0 : 0.2,
      budget: { zoom: isCanvasKit() ? 0 : (args.keepPixels ?? 0) * (args.keepPixels ?? 0), px: PIXEL_BUDGET },
    };
    renderComp(canvas, ctx, true);
  } finally {
    canvas.restoreToCount(base);
    endFrame();
    sweepCaches();
  }
}
