/**
 * The only place that knows how a dotted property path maps onto a layer.
 */
import { EFFECTS, effectParam } from './effectRegistry';
import { sampleAny } from './interpolation';
import type { Animatable, ID, Keyframe, Layer, MaskKind, PropertyPath, TransformKey } from './types';

/** A number or colour property; which one is only known from the path. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type AnyAnimatable = Animatable<any>;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type AnyKeyframe = Keyframe<any>;

export type PropertyInfo = { path: PropertyPath; label: string; group: string };

type Entry = { key: string; label: string };

const TRANSFORM_ENTRIES: { key: TransformKey; label: string }[] = [
  { key: 'x', label: 'Position X' },
  { key: 'y', label: 'Position Y' },
  { key: 'z', label: 'Depth' },
  { key: 'scaleX', label: 'Scale X' },
  { key: 'scaleY', label: 'Scale Y' },
  { key: 'rotation', label: 'Rotation' },
  { key: 'rotationX', label: 'Tilt X' },
  { key: 'rotationY', label: 'Tilt Y' },
  { key: 'anchorX', label: 'Anchor X' },
  { key: 'anchorY', label: 'Anchor Y' },
  { key: 'skewX', label: 'Skew X' },
  { key: 'skewY', label: 'Skew Y' },
  { key: 'opacity', label: 'Opacity' },
];

const TEXT_ENTRIES: Entry[] = [
  { key: 'fontSize', label: 'Size' },
  { key: 'color', label: 'Text colour' },
  { key: 'letterSpacing', label: 'Letter spacing' },
  { key: 'strokeColor', label: 'Outline colour' },
  { key: 'strokeWidth', label: 'Outline width' },
];
const SHAPE_ENTRIES: Entry[] = [
  { key: 'width', label: 'Width' },
  { key: 'height', label: 'Height' },
  { key: 'cornerRadius', label: 'Corner radius' },
  { key: 'points', label: 'Points' },
  { key: 'innerRadius', label: 'Inner radius' },
];
const FILL_ENTRIES: Entry[] = [
  { key: 'color', label: 'Fill colour' },
  { key: 'color2', label: 'Second colour' },
  { key: 'angle', label: 'Gradient angle' },
];
const STROKE_ENTRIES: Entry[] = [
  { key: 'color', label: 'Stroke colour' },
  { key: 'width', label: 'Stroke width' },
  { key: 'trimStart', label: 'Trim start' },
  { key: 'trimEnd', label: 'Trim end' },
];
const MASK_ENTRIES: Entry[] = [
  { key: 'x', label: 'Mask X' },
  { key: 'y', label: 'Mask Y' },
  { key: 'width', label: 'Mask width' },
  { key: 'height', label: 'Mask height' },
  { key: 'rotation', label: 'Mask rotation' },
  { key: 'cornerRadius', label: 'Mask corners' },
  { key: 'feather', label: 'Feather' },
  { key: 'opacity', label: 'Mask opacity' },
];
const MASK_LABELS: Record<MaskKind, string> = {
  rectangle: 'Rectangle mask',
  ellipse: 'Ellipse mask',
  linear: 'Linear mask',
  mirror: 'Mirror mask',
  star: 'Star mask',
  heart: 'Heart mask',
  path: 'Path mask',
};

export const TRANSFORM_PATHS: PropertyPath[] = TRANSFORM_ENTRIES.map((e) => `transform.${e.key}`);

export function transformPath(key: TransformKey): PropertyPath {
  'worklet';
  return `transform.${key}`;
}
export function effectPath(effectId: ID, key: string): PropertyPath {
  'worklet';
  return `effects.${effectId}.${key}`;
}
export function maskPath(maskId: ID, key: string): PropertyPath {
  'worklet';
  return `masks.${maskId}.${key}`;
}

function asAnimatable(v: unknown): AnyAnimatable | null {
  'worklet';
  if (typeof v !== 'object' || v === null || !('keyframes' in v) || !('value' in v)) return null;
  return v as AnyAnimatable;
}

/** The property's live object (a draft when `layer` is one), or null if the layer doesn't have it. */
export function getAnimatable(layer: Layer, path: PropertyPath): AnyAnimatable | null {
  'worklet';
  const parts = path.split('.');
  const root = parts[0] ?? '';
  const second = parts[1];
  const third = parts[2];
  if (root === 'effects') {
    for (const effect of layer.effects) {
      if (effect.id === second) return third === undefined ? null : asAnimatable(effect.params[third]);
    }
    return null;
  }
  if (root === 'masks') {
    for (const mask of layer.masks) {
      if (mask.id === second) {
        return third === undefined ? null : asAnimatable((mask as unknown as Record<string, unknown>)[third]);
      }
    }
    return null;
  }
  const holder = (layer as unknown as Record<string, unknown>)[root];
  if (second === undefined) return asAnimatable(holder);
  if (typeof holder !== 'object' || holder === null) return null;
  return asAnimatable((holder as Record<string, unknown>)[second]);
}

function entries(prefix: string, group: string, list: Entry[]): PropertyInfo[] {
  return list.map((e) => ({ path: `${prefix}.${e.key}`, label: e.label, group }));
}

/** Every animatable property the layer has, in display order. */
export function listAnimatable(layer: Layer): PropertyInfo[] {
  const out: PropertyInfo[] = [];
  if (layer.type !== 'audio') out.push(...entries('transform', 'Transform', TRANSFORM_ENTRIES));
  if (layer.type === 'text') out.push(...entries('text', 'Text', TEXT_ENTRIES));
  if (layer.type === 'shape') {
    out.push(...entries('shape', 'Shape', SHAPE_ENTRIES));
    out.push(...entries('fill', 'Fill', FILL_ENTRIES));
    out.push(...entries('stroke', 'Stroke', STROKE_ENTRIES));
  }
  if (layer.type === 'camera') {
    out.push({ path: 'zoom', label: 'Zoom', group: 'Camera' });
    out.push({ path: 'focalLength', label: 'Perspective', group: 'Camera' });
  }
  if (layer.type === 'video' || layer.type === 'audio') {
    out.push({ path: 'volume', label: 'Volume', group: 'Audio' });
  }
  for (const effect of layer.effects) {
    const group = EFFECTS[effect.type].label;
    for (const key of Object.keys(effect.params)) {
      out.push({
        path: effectPath(effect.id, key),
        label: effectParam(effect.type, key)?.label ?? key,
        group,
      });
    }
  }
  for (const mask of layer.masks) {
    out.push(...entries(`masks.${mask.id}`, MASK_LABELS[mask.kind], MASK_ENTRIES));
  }
  return out;
}

/** Calls `fn` with every animatable of the layer, including the audio layer's unused transform. */
export function forEachAnimatable(layer: Layer, fn: (a: AnyAnimatable) => void): void {
  const visit = (holder: object) => {
    for (const v of Object.values(holder)) {
      const a = asAnimatable(v);
      if (a) fn(a);
    }
  };
  visit(layer);
  visit(layer.transform);
  if (layer.type === 'text') visit(layer.text);
  if (layer.type === 'shape') {
    visit(layer.shape);
    visit(layer.fill);
    visit(layer.stroke);
  }
  for (const effect of layer.effects) visit(effect.params);
  for (const mask of layer.masks) visit(mask);
}

/** Keyframes closer than this are drawn as one diamond when they belong to different properties. */
const SAME_TIME = 0.004;

/**
 * Distinct, sorted, layer-local. Trimming keeps keyframes that fall outside the
 * clip, so that the motion is unchanged and comes back when the clip is
 * extended; those are left out here.
 */
export function layerKeyframeTimes(layer: Layer): number[] {
  const times: number[] = [];
  forEachAnimatable(layer, (a) => {
    for (const k of a.keyframes) {
      if (k.time >= -SAME_TIME && k.time <= layer.duration + SAME_TIME) times.push(k.time);
    }
  });
  times.sort((x, y) => x - y);
  const out: number[] = [];
  for (const t of times) {
    const last = out[out.length - 1];
    if (last === undefined || t - last > SAME_TIME) out.push(t);
  }
  return out;
}

export function valueAt(layer: Layer, path: PropertyPath, compTime: number): number | string {
  'worklet';
  const a = getAnimatable(layer, path);
  return a ? sampleAny(a, compTime - layer.start) : 0;
}

/** Index of the keyframe within half a frame of `localTime`, or -1. */
export function findKeyframeAt(a: AnyAnimatable, localTime: number, fps: number): number {
  'worklet';
  let best = -1;
  let bestDistance = 0.5 / fps + 1e-6;
  for (let i = 0; i < a.keyframes.length; i++) {
    const distance = Math.abs((a.keyframes[i] as AnyKeyframe).time - localTime);
    if (distance < bestDistance) {
      best = i;
      bestDistance = distance;
    }
  }
  return best;
}

/** True when EVERY path has a keyframe at `compTime`, which is when toggleKeyframe would remove them. */
export function hasKeyframeAt(layer: Layer, paths: PropertyPath[], compTime: number, fps: number): boolean {
  'worklet';
  let found = false;
  for (const path of paths) {
    const a = getAnimatable(layer, path);
    if (!a) continue;
    if (findKeyframeAt(a, compTime - layer.start, fps) < 0) return false;
    found = true;
  }
  return found;
}

/** Index of the keyframe that starts the segment around `localTime`, or -1 outside the first and last. */
export function segmentIndexAt(a: AnyAnimatable, localTime: number): number {
  'worklet';
  const { keyframes } = a;
  for (let i = 0; i + 1 < keyframes.length; i++) {
    const from = keyframes[i] as AnyKeyframe;
    const to = keyframes[i + 1] as AnyKeyframe;
    const isLast = i + 2 === keyframes.length;
    if (localTime >= from.time - 1e-6 && (localTime < to.time - 1e-6 || (isLast && localTime <= to.time + 1e-6))) {
      return i;
    }
  }
  return -1;
}

export function segmentAt(
  layer: Layer,
  path: PropertyPath,
  compTime: number,
): { from: AnyKeyframe; to: AnyKeyframe } | null {
  'worklet';
  const a = getAnimatable(layer, path);
  if (!a) return null;
  const i = segmentIndexAt(a, compTime - layer.start);
  const from = a.keyframes[i];
  const to = a.keyframes[i + 1];
  return i >= 0 && from && to ? { from, to } : null;
}

const UNIT_RANGE = /^(transform\.opacity|masks\.[^.]+\.opacity|stroke\.trim(Start|End)|shape\.innerRadius)$/;
const NOT_NEGATIVE =
  /^(volume|shape\.(width|height|cornerRadius)|stroke\.width|text\.strokeWidth|masks\.[^.]+\.(width|height|cornerRadius|feather))$/;
const COLOR = /^#([0-9a-f]{6}|[0-9a-f]{8})$/i;

/** Clamps a value to what the property can hold; null if it is the wrong type. */
export function sanitizeValue(layer: Layer, path: PropertyPath, value: unknown): number | string | null {
  const a = getAnimatable(layer, path);
  if (!a) return null;
  if (typeof a.value === 'string') return typeof value === 'string' && COLOR.test(value) ? value : null;
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  if (UNIT_RANGE.test(path)) return Math.min(1, Math.max(0, value));
  if (NOT_NEGATIVE.test(path)) return Math.max(0, value);
  if (path === 'text.fontSize' || path === 'focalLength') return Math.max(1, value);
  if (path === 'zoom') return Math.max(0.01, value);
  if (path === 'shape.points') return Math.min(64, Math.max(3, value));
  const [root, id, key] = path.split('.');
  if (root === 'effects' && key !== undefined) {
    const effect = layer.effects.find((e) => e.id === id);
    const param = effect && effectParam(effect.type, key);
    if (param?.kind === 'number') return Math.min(param.max, Math.max(param.min, value));
  }
  return value;
}
