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
import type { BlendMode as SkBlendMode, SkCanvas, SkImage } from '@shopify/react-native-skia';
import { evaluateLayer, evaluateScene } from '@/engine/evaluate';
import type { Crop, DrawLayer, ID, LiveOverrides, ResolvedEffect, Scene, SceneComp } from '@/engine/types';
import type { FrameEntry, FrameMap, ImageMap } from '@/media/types';
import { skBlendMode } from './blend';
import { closeFilter, openFilter, toShader } from './effects/backends';
import type { FilterLayer } from './effects/backends';
import { buildEffects, shaderNode } from './effects/graph';
import type { FilterInput, FilterNode } from './effects/graph';
import {
  boxRect,
  boxesMeet,
  flatten,
  growBox,
  invert3,
  mapBox,
  mul3,
  rasterScale,
  scale3,
  scaleBox,
  translate3,
} from './effects/space';
import type { Box, Mat3 } from './effects/space';
import { pairMode, transitionSide } from './effects/transitions';
import type { TransitionSide } from './effects/transitions';
import type { FontMap } from './fonts';
import { canClip, clipToMasks, drawMaskCoverage } from './masks';
import { beginFrame, endFrame, hexColor, layerBounds, parseColor, takePaint, track } from './shaders/runtime';
import {
  ALPHA_OPAQUE,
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
import { drawText, layoutText, resolvedTextStyle, textBleed } from './text';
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
};

/** Groups inside groups deeper than this are not drawn. */
const MAX_DEPTH = 12;
/** Longest side of a layer rastered for an effect. */
const MAX_RASTER = 8192;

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
};

type RenderComp = (canvas: SkCanvas, ctx: Context, isolate: boolean) => void;

type MediaContent = { image: SkImage; rotation: number; crop: Crop; still: boolean };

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

function contentOf(ctx: Context, d: DrawLayer): Content | null {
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
      base.media = { image: entry.image, rotation: entry.rotation, crop: layer.crop, still: false };
      base.opaque = true;
      return base;
    }
    case 'image': {
      const image = ctx.images[layer.assetId];
      if (!image || !(d.width > 0) || !(d.height > 0)) return null;
      base.media = { image, rotation: 0, crop: layer.crop, still: true };
      base.opaque = image.getImageInfo().alphaType === ALPHA_OPAQUE;
      return base;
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
      if (layer.text.content.trim() === '') return null;
      const style = resolvedTextStyle(layer.text, d.values);
      if (!(style.fontSize > 0.1)) return null;
      const layout = layoutText(style, ctx.fonts);
      base.text = { style, layout };
      base.frame = [-layout.width / 2, -layout.height / 2, layout.width / 2, layout.height / 2];
      base.ink = growBox(base.frame, textBleed(style));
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

/** Texture px → layer px: display rotation, crop and fit in one matrix. */
function mediaMatrix(m: MediaContent, frame: Box): Mat3 {
  'worklet';
  const tw = m.image.width();
  const th = m.image.height();
  const turn = ((Math.round(m.rotation / 90) % 4) + 4) % 4;
  const uw = turn % 2 === 1 ? th : tw;
  const uh = turn % 2 === 1 ? tw : th;
  let upright: Mat3 = [1, 0, 0, 0, 1, 0, 0, 0, 1];
  if (turn === 1) upright = [0, -1, th, 1, 0, 0, 0, 0, 1];
  else if (turn === 2) upright = [-1, 0, tw, 0, -1, th, 0, 0, 1];
  else if (turn === 3) upright = [0, 1, 0, -1, 0, tw, 0, 0, 1];
  const c = m.crop;
  const sx = (frame[2] - frame[0]) / (uw * Math.max(0.001, 1 - c.left - c.right));
  const sy = (frame[3] - frame[1]) / (uh * Math.max(0.001, 1 - c.top - c.bottom));
  return mul3([sx, 0, frame[0] - c.left * uw * sx, 0, sy, frame[1] - c.top * uh * sy, 0, 0, 1], upright);
}

/** Layer px per texture px. */
function mediaScale(m: MediaContent, frame: Box): number {
  'worklet';
  const matrix = mediaMatrix(m, frame);
  return Math.hypot(matrix[0], matrix[3]);
}

/** Making mipmaps costs a copy: always worth it for stills (made once), for video only when shrinking a lot. */
function mipmapFor(m: MediaContent, scale: number) {
  'worklet';
  return scale < (m.still ? 0.7 : 0.36) ? MIPMAP_LINEAR : MIPMAP_NONE;
}

/** The canvas is in layer px here, `k` output px each. */
function drawMedia(canvas: SkCanvas, m: MediaContent, frame: Box, k: number, alpha: number, blend: SkBlendMode): void {
  'worklet';
  const matrix = mediaMatrix(m, frame);
  const back = invert3(matrix);
  const src = back ? mapBox(back, frame) : null;
  if (!src) return;
  const paint = takePaint();
  if (alpha < 1) paint.setAlphaf(alpha);
  paint.setBlendMode(blend);
  const mip = mipmapFor(m, k * Math.hypot(matrix[0], matrix[3]));
  if (matrix[1] === 0 && matrix[3] === 0 && matrix[0] > 0 && matrix[4] > 0) {
    canvas.drawImageRectOptions(m.image, boxRect(src), boxRect(frame), FILTER_LINEAR, mip, paint);
    return;
  }
  canvas.save();
  canvas.concat(matrix);
  canvas.drawImageRectOptions(m.image, boxRect(src), boxRect(src), FILTER_LINEAR, mip, paint);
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

function wipeOf(d: DrawLayer): number {
  'worklet';
  const w = d.values['anim.wipe'];
  return typeof w === 'number' ? Math.min(1, Math.max(0, w)) : 1;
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

/** Draws one layer. The canvas is in the composition's raster space. */
function drawLayer(canvas: SkCanvas, ctx: Context, d: DrawLayer, place: Placement, drawComp: RenderComp): void {
  'worklet';
  const side = place.side;
  let alpha = d.opacity * (side ? side.alpha : 1);
  const wipe = wipeOf(d);
  if (!(alpha > 0.001) || wipe <= 0.0005) return;
  const content = contentOf(ctx, d);
  if (!content) return;

  // Layer px → raster px of the composition, split into a scale `k` and the rest.
  const placed = side && side.move ? mul3(side.move, flatten(d.matrix)) : flatten(d.matrix);
  let world = mul3(scale3(ctx.s), placed);
  let k = rasterScale(world, content.frame);
  if (!(k > 1e-3)) return;
  const longest = Math.max(content.ink[2] - content.ink[0], content.ink[3] - content.ink[1], 1);
  k = Math.min(k, MAX_RASTER / longest);
  world = mul3(world, scale3(1 / k));
  const snapped = snapToPixels(world);
  world = snapped.move;
  // Edge-on or squashed flat: nothing to see.
  const inverse = invert3(world);
  if (!inverse) return;
  const dx = snapped.dx;
  const dy = snapped.dy;
  const f = content.frame;
  const n = content.ink;
  const frame: Box = [f[0] * k + dx, f[1] * k + dy, f[2] * k + dx, f[3] * k + dy];
  const ink: Box = [n[0] * k + dx, n[1] * k + dy, n[2] * k + dx, n[3] * k + dy];
  const screen: Box = [0, 0, ctx.comp.width * ctx.s, ctx.comp.height * ctx.s];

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
  const graph = buildEffects(effects, { k, box: frame, opaque: solid, fills, time: d.localTime });
  let node: FilterInput = graph.node;
  if (side && side.tint && side.tint[3] > 0.001) node = shaderNode('tint', side.tint, 0, [node]);
  const output = growBox(ink, graph.spread + 1);
  const seen = mapBox(world, output);
  if (seen && !boxesMeet(seen, screen)) return;

  const matte = matteSource(ctx, d);
  const inverted = d.matte ? d.matte.mode === 'alphaInverted' || d.matte.mode === 'lumaInverted' : false;
  if (matte === null && !inverted) return;

  const base = canvas.save();
  if (side && side.clip) {
    // Whole pixels, so the two halves of a wipe meet without a seam.
    const x0 = Math.round(side.clip[0] * ctx.s);
    const x1 = Math.round(side.clip[2] * ctx.s);
    canvas.clipRect({ x: x0, y: 0, width: Math.max(0, x1 - x0), height: Math.ceil(screen[3]) }, CLIP_INTERSECT, false);
  }
  let blend = place.blend;
  if (matte) {
    const paint = takePaint();
    if (alpha < 1) paint.setAlphaf(alpha);
    paint.setBlendMode(blend);
    canvas.saveLayer(paint);
    alpha = 1;
    blend = BM_SRC_OVER;
  }

  canvas.save();
  canvas.concat(world);
  if (wipe < 1) {
    const reveal: Box = [output[0], output[1], output[0] + (output[2] - output[0]) * wipe, output[3]];
    canvas.clipRect(boxRect(reveal), CLIP_INTERSECT, true);
  }

  const width = f[2] - f[0];
  const height = f[3] - f[1];
  const clipMasks = d.masks.length > 0 && canClip(d.masks, k);
  const softMasks = d.masks.length > 0 && !clipMasks;

  // A picture whose effects only look up colours or a few pixels is one draw, without any layer.
  const media = content.media;
  const cropped =
    media !== null && (media.crop.left > 0 || media.crop.top > 0 || media.crop.right > 0 || media.crop.bottom > 0);
  const mip = media ? mipmapFor(media, k * mediaScale(media, f)) : MIPMAP_NONE;
  const oneDraw =
    media !== null && node !== null && graph.taps <= 9 && !softMasks && !(graph.jumps && mip !== MIPMAP_NONE) &&
    (graph.pointwise || (d.masks.length === 0 && (content.opaque || !cropped)));
  if (media && node && oneDraw) {
    if (clipMasks) {
      canvas.translate(dx, dy);
      canvas.scale(k, k);
      clipToMasks(canvas, d.masks, width, height);
      canvas.scale(1 / k, 1 / k);
      canvas.translate(-dx, -dy);
    }
    const toRaster = mul3([k, 0, dx, 0, k, dy, 0, 0, 1], mediaMatrix(media, f));
    const tile = content.opaque ? TILE_CLAMP : TILE_DECAL;
    const source = track(media.image.makeShaderOptions(tile, tile, FILTER_LINEAR, mip, track(Skia.Matrix(toRaster))));
    const paint = takePaint();
    paint.setShader(toShader(node, source));
    if (alpha < 1) paint.setAlphaf(alpha);
    paint.setBlendMode(blend);
    canvas.drawRect(boxRect(graph.pointwise || content.opaque ? frame : output), paint);
  } else {
    let target = canvas;
    let filter: FilterLayer | null = null;
    if (node) {
      canvas.clipRect(boxRect(growBox(output, 1)), CLIP_INTERSECT, true);
      filter = openFilter(canvas, node, ink, output, mapBox(inverse, screen), alpha, blend);
      target = filter.canvas;
      alpha = 1;
      blend = BM_SRC_OVER;
    }
    target.save();
    target.translate(dx, dy);
    target.scale(k, k);
    if (clipMasks) clipToMasks(target, d.masks, width, height);
    const isolate =
      softMasks || (!content.single && (alpha < 1 || blend !== BM_SRC_OVER)) ||
      (content.group !== null && needsIsolation(content.group));
    if (isolate) {
      const paint = takePaint();
      if (alpha < 1) paint.setAlphaf(alpha);
      paint.setBlendMode(blend);
      target.saveLayer(paint, layerBounds(n[0] - 2 / k, n[1] - 2 / k, n[2] + 2 / k, n[3] + 2 / k));
      alpha = 1;
      blend = BM_SRC_OVER;
    }
    if (media) {
      drawMedia(target, media, f, k, alpha, blend);
    } else if (content.shape) {
      drawShape(target, content.shape, alpha, blend);
    } else if (content.text) {
      drawText(target, content.text.style, content.text.layout);
    } else if (content.group) {
      const inner = content.group;
      target.save();
      target.scale(1 / k, 1 / k);
      target.translate((-inner.width / 2) * k, (-inner.height / 2) * k);
      const nested: Context = {
        ...ctx,
        comp: inner,
        compId: inner.id,
        time: d.sourceTime,
        s: k,
        prefix: `${ctx.prefix}${d.id}/`,
        depth: ctx.depth + 1,
      };
      drawComp(target, nested, false);
      target.restore();
    }
    if (softMasks) {
      const paint = takePaint();
      paint.setBlendMode(BM_DST_IN);
      target.saveLayer(paint);
      drawMaskCoverage(target, d.masks, width, height);
      target.restore();
    }
    if (isolate) target.restore();
    target.restore();
    if (filter) closeFilter(filter);
  }
  canvas.restore();

  if (matte && d.matte) {
    canvas.saveLayer(mattePaint(inverted, d.matte.mode === 'luma' || d.matte.mode === 'lumaInverted'));
    drawLayer(canvas, { ...ctx, depth: ctx.depth + 1 }, matte, PLAIN, drawComp);
    canvas.restore();
  }
  canvas.restoreToCount(base);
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
    const rect = { x: -d.width / 2, y: -d.height / 2, width: d.width * wipe, height: d.height };
    canvas.clipRect(rect, CLIP_INTERSECT, true);
  }
  canvas.saveLayer();
  drawMaskCoverage(canvas, d.masks, d.width, d.height);
  canvas.restore();
  canvas.restore();
  if (!d.matte || !matte) return;
  const mode = d.matte.mode;
  canvas.saveLayer(mattePaint(mode === 'alphaInverted' || mode === 'lumaInverted', mode === 'luma' || mode === 'lumaInverted'));
  drawLayer(canvas, { ...ctx, depth: ctx.depth + 1 }, matte, PLAIN, drawComp);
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

  const box: Box = [0, 0, ctx.comp.width * ctx.s, ctx.comp.height * ctx.s];
  const fills = isSolid(ctx.comp.background);
  let node: FilterInput = buildEffects(d.effects, { k: ctx.s, box, opaque: true, fills, time: d.localTime }).node;
  if (d.layer.blendMode !== 'normal') {
    node = { op: 'blend', mode: skBlendMode(d.layer.blendMode), back: null, front: node };
  }
  if (!node) return null;

  if (d.masks.length > 0 || wipe < 1 || matte) {
    const recorder = track(Skia.PictureRecorder());
    drawAdjustmentCoverage(recorder.beginRecording(boxRect(box)), ctx, d, matte, drawComp);
    const picture = track(recorder.finishRecordingAsPicture());
    return shaderNode('mixMask', [opacity, 0, 0, 0], 0, [null, node, { op: 'picture', picture, box }]);
  }
  return opacity < 0.999 ? shaderNode('mixAmount', [opacity, 0, 0, 0], 0, [null, node]) : node;
}

// ───────────────────────────── A composition ─────────────────────────────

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
  const hasFrom = contentOf(ctx, from) !== null;
  const hasTo = contentOf(ctx, to) !== null;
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

/** Draws a composition. The canvas is in its raster space: composition px times `ctx.s`. */
function renderComp(canvas: SkCanvas, ctx: Context, isolate: boolean): void {
  'worklet';
  const comp = ctx.comp;
  const box: Box = scaleBox([0, 0, comp.width, comp.height], ctx.s);
  const layers = evaluateScene(ctx.scene, ctx.compId, ctx.time, ctx.overrides);

  // A layer that is a matte right now only shapes the other one.
  const sources: Record<ID, true> = {};
  for (let i = 0; i < layers.length; i++) {
    const d = layers[i]!;
    if (d.matte && d.matte.layerId !== d.id) sources[d.matte.layerId] = true;
  }

  const base = canvas.save();
  canvas.clipRect(boxRect(box), CLIP_INTERSECT, true);
  if (isolate && !isSolid(comp.background) && needsIsolation(comp)) canvas.saveLayer();

  const nodes: (FilterNode | null)[] = [];
  const open: FilterLayer[] = [];
  let target = canvas;
  for (let i = layers.length - 1; i >= 0; i--) {
    const d = layers[i]!;
    const node = d.layer.type === 'adjustment' && !sources[d.id] ? adjustmentNode(ctx, d, renderComp) : null;
    nodes[i] = node;
    if (!node) continue;
    const layer = openFilter(target, node, box, box, null, 1, BM_SRC_OVER);
    open.push(layer);
    target = layer.canvas;
    if (target !== canvas) target.clipRect(boxRect(box), CLIP_INTERSECT, true);
  }

  if (parseColor(comp.background)[3] > 0) {
    const paint = takePaint();
    paint.setColor(hexColor(comp.background));
    target.drawPaint(paint);
  }

  for (let i = 0; i < layers.length; i++) {
    const d = layers[i]!;
    if (sources[d.id]) continue;
    if (d.layer.type === 'adjustment') {
      const layer = nodes[i] ? open.pop() : undefined;
      if (layer) {
        closeFilter(layer);
        target = layer.parent;
      }
      continue;
    }
    const next = layers[i + 1];
    if (
      d.transition && d.transition.role === 'out' &&
      next && next.transition && next.transition.role === 'in' &&
      next.layer.trackId === d.layer.trackId && !sources[next.id]
    ) {
      drawPair(target, ctx, d, next, renderComp);
      i++;
      continue;
    }
    // A lone half (its partner is hidden or a matte) still plays its own side.
    const side = d.transition
      ? transitionSide(d.transition.type, d.transition.role, d.transition.progress, comp.width, comp.height)
      : null;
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
    };
    renderComp(canvas, ctx, true);
  } finally {
    canvas.restoreToCount(base);
    endFrame();
  }
}
