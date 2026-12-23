/**
 * Rescaling a project to another resolution. Everything measured in pixels is
 * multiplied, static values and keyframes alike; scale, angles, opacity,
 * percentages, easing handles and times stay as they are.
 */
import { effectParam } from './effectRegistry';
import { sampleNumber } from './interpolation';
import type { AnyAnimatable } from './propertyPath';
import type { Composition, Effect, Layer, Mask, VectorPath } from './types';

function scaleValue(a: AnyAnimatable | undefined, factor: number): void {
  if (!a || typeof a.value !== 'number') return;
  a.value *= factor;
  for (const k of a.keyframes) k.value *= factor;
}

function scalePath(path: VectorPath | null, x: number, y = x): void {
  for (const node of path?.nodes ?? []) {
    node.x *= x;
    node.y *= y;
    node.inX *= x;
    node.inY *= y;
    node.outX *= x;
    node.outY *= y;
  }
}

/**
 * Fits a mask to a layer that is `x` times as wide and `y` times as high, so
 * that it covers the same part of the picture. A turned mask can't be stretched
 * along the layer's axes exactly; its own sides then grow by the share of each
 * axis they run along (exact at 0, 90, 180 and 270 degrees).
 */
export function scaleMask(mask: Mask, x: number, y: number): void {
  const angle = (sampleNumber(mask.rotation, 0) * Math.PI) / 180;
  const wide = Math.hypot(x * Math.cos(angle), y * Math.sin(angle));
  const high = Math.hypot(x * Math.sin(angle), y * Math.cos(angle));
  const even = Math.sqrt(x * y);
  scaleValue(mask.x, x);
  scaleValue(mask.y, y);
  scaleValue(mask.width, wide);
  scaleValue(mask.height, high);
  scaleValue(mask.cornerRadius, even);
  scaleValue(mask.feather, even);
  scalePath(mask.path, wide, high);
}

/** The registry's unit says which parameters are pixels. */
export function scaleEffect(effect: Effect, factor: number): void {
  if (factor === 1) return;
  for (const [key, a] of Object.entries(effect.params)) {
    const param = effectParam(effect.type, key);
    if (param && param.kind !== 'color' && param.unit === 'px') scaleValue(a, factor);
  }
}

/** Multiplies every pixel measure of one layer. A group's contents are not touched. */
export function scaleLayer(layer: Layer, factor: number): void {
  const each = (...list: AnyAnimatable[]) => list.forEach((a) => scaleValue(a, factor));
  const t = layer.transform;
  each(t.x, t.y, t.z, t.anchorX, t.anchorY);
  if (layer.type === 'camera') each(layer.focalLength);
  if (layer.type === 'text') {
    const { text } = layer;
    each(text.fontSize, text.letterSpacing, text.strokeWidth);
    text.background.radius *= factor;
    text.background.padding *= factor;
    if (text.boxWidth !== null) text.boxWidth *= factor;
  }
  if (layer.type === 'shape') {
    each(layer.shape.width, layer.shape.height, layer.shape.cornerRadius, layer.stroke.width);
    scalePath(layer.shape.path, factor);
  }
  for (const mask of layer.masks) scaleMask(mask, factor, factor);
  for (const effect of layer.effects) scaleEffect(effect, factor);
}

/** Scales the contents of one composition; its own size is set by the caller. */
export function scaleContents(comp: Composition, factor: number): void {
  for (const layer of Object.values(comp.layers)) scaleLayer(layer, factor);
}
