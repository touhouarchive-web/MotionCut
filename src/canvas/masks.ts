/**
 * Layer masks. Drawn in layer space, either as canvas clips (hard edges) or as
 * a coverage picture that the content is multiplied with (soft ones).
 *
 * Masks combine in order: 'add' joins what is there, 'subtract' cuts out,
 * 'intersect' keeps the overlap. If the first one isn't 'add' it works on the
 * whole layer. A mask's own opacity scales its effect.
 */
import { Skia } from '@shopify/react-native-skia';
import type { SkCanvas, SkPaint, SkPath } from '@shopify/react-native-skia';
import type { ResolvedMask } from '@/engine/types';
import type { Box } from './effects/space';
import { dropMasks, dropPixels, pixelsOf, sharedRecorder } from './layerCache';
import type { LayerCache, MaskCache, Pixels } from './layerCache';
import { maskPath, maskTransform } from './pathUtils';
import { skColor, takePaint, track } from './shaders/runtime';
import {
  BM_DST_IN,
  BM_DST_OUT,
  BM_SRC_OVER,
  CLIP_DIFFERENCE,
  CLIP_INTERSECT,
  TILE_CLAMP,
  TILE_DECAL,
} from './shaders/skConst';

/** Far enough for the half planes of 'linear' and 'mirror' to cover the layer. */
function reachOf(mask: ResolvedMask, width: number, height: number): number {
  'worklet';
  return Math.hypot(width, height) + Math.hypot(mask.x, mask.y) + mask.height + mask.feather * 2 + 10;
}

/** True when the masks can be plain clips: hard edges, full strength, and no union beyond the first. */
export function canClip(masks: ResolvedMask[], k: number): boolean {
  'worklet';
  for (let i = 0; i < masks.length; i++) {
    const m = masks[i]!;
    if (m.feather * k > 0.5 || m.opacity < 0.999) return false;
    if (i > 0 && m.mode === 'add') return false;
  }
  return true;
}

/** The masks' outlines, kept while neither they nor the layer's size change. */
export function maskCache(cache: LayerCache, masks: ResolvedMask[], width: number, height: number): MaskCache {
  'worklet';
  const last = cache.masking;
  if (last && last.masks === masks && last.width === width && last.height === height) return last;
  dropMasks(cache);
  const paths: SkPath[] = [];
  for (let i = 0; i < masks.length; i++) paths.push(maskPath(masks[i]!, reachOf(masks[i]!, width, height)));
  cache.masking = { masks, width, height, paths, k: 0, coverage: null };
  return cache.masking;
}

export function clipToMasks(canvas: SkCanvas, m: MaskCache): void {
  'worklet';
  for (let i = 0; i < m.masks.length; i++) {
    const mask = m.masks[i]!;
    const keepInside = (mask.mode !== 'subtract') !== mask.inverted;
    canvas.clipPath(m.paths[i]!, keepInside ? CLIP_INTERSECT : CLIP_DIFFERENCE, true);
  }
}

/** Integral of the soft edge: 0 below -1, 1 above 1. */
function ramp(t: number): number {
  'worklet';
  const u = Math.min(1, Math.max(0, (t + 1) / 2));
  return u * u * (3 - 2 * u);
}

/** Paint for the feathered straight edges of 'linear' and 'mirror', in mask space. */
function stripePaint(mask: ResolvedMask, paint: SkPaint): void {
  'worklet';
  const f = Math.max(0.01, mask.feather);
  const half = mask.kind === 'mirror' ? mask.height / 2 : 0;
  const from = -half - f;
  const to = half + f;
  const colors: Float32Array[] = [];
  const stops: number[] = [];
  const n = 24;
  for (let i = 0; i <= n; i++) {
    const y = from + ((to - from) * i) / n;
    const a = mask.kind === 'mirror' ? ramp((y + half) / f) - ramp((y - half) / f) : 1 - ramp(y / f);
    colors.push(skColor(1, 1, 1, Math.max(0, a)));
    stops.push(i / n);
  }
  paint.setShader(track(Skia.Shader.MakeLinearGradient({ x: 0, y: from }, { x: 0, y: to }, colors, stops, TILE_CLAMP)));
}

/** White where the mask is, with its feather, over the current content. */
function drawMask(canvas: SkCanvas, mask: ResolvedMask, path: SkPath, reach: number, paint: SkPaint): void {
  'worklet';
  const striped = mask.kind === 'linear' || mask.kind === 'mirror';
  if (striped && mask.feather > 0.01) {
    canvas.save();
    canvas.concat(maskTransform(mask));
    stripePaint(mask, paint);
    canvas.drawRect({ x: -reach, y: -reach, width: reach * 2, height: reach * 2 }, paint);
    canvas.restore();
    return;
  }
  // The edge fades over about `feather` px on either side: two sigmas of a blur.
  if (mask.feather > 0.01) {
    paint.setImageFilter(track(Skia.ImageFilter.MakeBlur(mask.feather / 2, mask.feather / 2, TILE_DECAL, null)));
  }
  canvas.drawPath(path, paint);
}

/** Paints the combined coverage of all masks as alpha. Draw it into a layer of its own. */
export function drawMaskCoverage(canvas: SkCanvas, cache: MaskCache): void {
  'worklet';
  const { masks, width, height } = cache;
  const white = skColor(1, 1, 1, 1);
  if (masks.length === 0 || masks[0]!.mode !== 'add') {
    const full = takePaint();
    full.setColor(white);
    canvas.drawPaint(full);
  }
  for (let i = 0; i < masks.length; i++) {
    const m = masks[i]!;
    const path = cache.paths[i]!;
    const reach = reachOf(m, width, height);
    const blend = m.mode === 'subtract' ? BM_DST_OUT : m.mode === 'intersect' ? BM_DST_IN : BM_SRC_OVER;
    const paint = takePaint();
    paint.setColor(white);
    if (!m.inverted && m.mode !== 'intersect') {
      paint.setAlphaf(m.opacity);
      paint.setBlendMode(blend);
      drawMask(canvas, m, path, reach, paint);
      continue;
    }
    // These also change what lies outside the shape, so they need a full layer.
    const layer = takePaint();
    layer.setBlendMode(blend);
    if (m.opacity < 1) layer.setAlphaf(m.opacity);
    canvas.saveLayer(layer);
    if (m.inverted) {
      const full = takePaint();
      full.setColor(white);
      canvas.drawPaint(full);
      paint.setBlendMode(BM_DST_OUT);
    }
    drawMask(canvas, m, path, reach, paint);
    canvas.restore();
  }
}

/**
 * The same coverage as pixels, to be drawn into the content as one rectangle:
 * feathering takes blurs, and a mask that rests would need them every frame.
 * null while the masks or the scale change. `box` holds all of the content.
 */
export function maskPixels(m: MaskCache, box: Box, k: number): Pixels | null {
  'worklet';
  if (m.k !== k) {
    m.k = k;
    dropPixels(m.coverage);
    m.coverage = null;
    return null;
  }
  if (!m.coverage) {
    const recorder = sharedRecorder();
    drawMaskCoverage(recorder.beginRecording(), m);
    m.coverage = pixelsOf(recorder.finishRecordingAsPicture(), box, BM_DST_IN);
  }
  return m.coverage;
}
