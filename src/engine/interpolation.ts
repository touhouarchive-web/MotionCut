/** Keyframe sampling and colour interpolation. All worklets; helpers come before callers. */
import { applyEasing } from './bezierMath';
import type { Animatable, Keyframe } from './types';

/**
 * Index of the last keyframe at or before `t`; -1 when `t` is before the first.
 * `keyframes` must be sorted by time.
 */
export function keyframeIndexAt(keyframes: Keyframe<number | string>[], t: number): number {
  'worklet';
  let lo = 0;
  let hi = keyframes.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (keyframes[mid]!.time <= t) lo = mid + 1;
    else hi = mid;
  }
  return lo - 1;
}

/** Value at a layer-local time. Holds the first / last keyframe outside their range. */
export function sampleNumber(a: Animatable, localTime: number): number {
  'worklet';
  const kfs = a.keyframes;
  const n = kfs.length;
  if (n === 0) return a.value;
  const first = kfs[0]!;
  if (n === 1 || !(localTime > first.time)) return first.value;
  const last = kfs[n - 1]!;
  if (localTime >= last.time) return last.value;
  const i = keyframeIndexAt(kfs, localTime);
  const from = kfs[i]!;
  const to = kfs[i + 1]!;
  const span = to.time - from.time;
  if (!(span > 0)) return to.value;
  const progress = applyEasing(from.easing, (localTime - from.time) / span);
  return from.value + (to.value - from.value) * progress;
}

function hexDigit(code: number): number {
  'worklet';
  if (code >= 48 && code <= 57) return code - 48;
  if (code >= 97 && code <= 102) return code - 87;
  if (code >= 65 && code <= 70) return code - 55;
  return 0;
}

/** #RGB, #RGBA, #RRGGBB, #RRGGBBAA or 'transparent' → [r, g, b, a], each 0..1. */
export function parseColor(hex: string): [number, number, number, number] {
  'worklet';
  if (hex === 'transparent') return [0, 0, 0, 0];
  const s = hex.charCodeAt(0) === 35 ? 1 : 0;
  const len = hex.length - s;
  if (len < 6) {
    return [
      hexDigit(hex.charCodeAt(s)) / 15,
      hexDigit(hex.charCodeAt(s + 1)) / 15,
      hexDigit(hex.charCodeAt(s + 2)) / 15,
      len === 4 ? hexDigit(hex.charCodeAt(s + 3)) / 15 : 1,
    ];
  }
  return [
    (hexDigit(hex.charCodeAt(s)) * 16 + hexDigit(hex.charCodeAt(s + 1))) / 255,
    (hexDigit(hex.charCodeAt(s + 2)) * 16 + hexDigit(hex.charCodeAt(s + 3))) / 255,
    (hexDigit(hex.charCodeAt(s + 4)) * 16 + hexDigit(hex.charCodeAt(s + 5))) / 255,
    len >= 8 ? (hexDigit(hex.charCodeAt(s + 6)) * 16 + hexDigit(hex.charCodeAt(s + 7))) / 255 : 1,
  ];
}

const HEX = '0123456789ABCDEF';

function hexByte(v: number): string {
  'worklet';
  const n = !(v > 0) ? 0 : v >= 1 ? 255 : Math.round(v * 255);
  return HEX.charAt(n >> 4) + HEX.charAt(n & 15);
}

/** Channels 0..1 (clamped) → #RRGGBB, or #RRGGBBAA when not opaque. */
export function formatColor(r: number, g: number, b: number, a: number): string {
  'worklet';
  const alpha = hexByte(a);
  return '#' + hexByte(r) + hexByte(g) + hexByte(b) + (alpha === 'FF' ? '' : alpha);
}

function toLinear(c: number): number {
  'worklet';
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

function toGamma(c: number): number {
  'worklet';
  if (!(c > 0)) return 0;
  return c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
}

function toOklab(c: [number, number, number, number]): [number, number, number] {
  'worklet';
  const r = toLinear(c[0]);
  const g = toLinear(c[1]);
  const b = toLinear(c[2]);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

/**
 * Colour mix in OKLab, so equal steps look equal and the middle isn't darker
 * than both ends (plain RGB turns red → green into olive). Mixing opposite hues
 * still crosses grey, so part of the lost colourfulness is given back. Alpha is
 * mixed premultiplied: fading to a transparent colour does not tint the fade.
 */
export function lerpColor(a: string, b: string, t: number): string {
  'worklet';
  if (t === 0 || a === b) return a;
  if (t === 1) return b;
  const ca = parseColor(a);
  const cb = parseColor(b);
  const alpha = ca[3] + (cb[3] - ca[3]) * t;
  let mix = t;
  if (ca[3] !== cb[3]) {
    const wa = ca[3] * (1 - t);
    const wb = cb[3] * t;
    const sum = wa + wb;
    mix = t < 0 ? 0 : t > 1 ? 1 : sum > 0 ? wb / sum : t;
  }
  if (mix === 0) return formatColor(ca[0], ca[1], ca[2], alpha);
  if (mix === 1) return formatColor(cb[0], cb[1], cb[2], alpha);

  const la = toOklab(ca);
  const lb = toOklab(cb);
  const L = la[0] + (lb[0] - la[0]) * mix;
  let A = la[1] + (lb[1] - la[1]) * mix;
  let B = la[2] + (lb[2] - la[2]) * mix;
  if (mix > 0 && mix < 1) {
    const ideal =
      Math.sqrt(la[1] * la[1] + la[2] * la[2]) * (1 - mix) + Math.sqrt(lb[1] * lb[1] + lb[2] * lb[2]) * mix;
    const actual = Math.sqrt(A * A + B * B);
    if (actual > 1e-6 && ideal > actual) {
      // At most 1.6x, so a mix passing through grey still passes smoothly.
      const gain = 1 + 0.6 * (1 - actual / ideal);
      A *= gain;
      B *= gain;
    }
  }
  const l = L + 0.3963377774 * A + 0.2158037573 * B;
  const m = L - 0.1055613458 * A - 0.0638541728 * B;
  const s = L - 0.0894841775 * A - 1.291485548 * B;
  const l3 = l * l * l;
  const m3 = m * m * m;
  const s3 = s * s * s;
  return formatColor(
    toGamma(4.0767416621 * l3 - 3.3077115913 * m3 + 0.2309699292 * s3),
    toGamma(-1.2684380046 * l3 + 2.6097574011 * m3 - 0.3413193965 * s3),
    toGamma(-0.0041960863 * l3 - 0.7034186147 * m3 + 1.707614701 * s3),
    alpha,
  );
}

export function sampleColor(a: Animatable<string>, localTime: number): string {
  'worklet';
  const kfs = a.keyframes;
  const n = kfs.length;
  if (n === 0) return a.value;
  const first = kfs[0]!;
  if (n === 1 || !(localTime > first.time)) return first.value;
  const last = kfs[n - 1]!;
  if (localTime >= last.time) return last.value;
  const i = keyframeIndexAt(kfs, localTime);
  const from = kfs[i]!;
  const to = kfs[i + 1]!;
  const span = to.time - from.time;
  if (!(span > 0)) return to.value;
  return lerpColor(from.value, to.value, applyEasing(from.easing, (localTime - from.time) / span));
}

/** Samples a number or a colour, whichever the property holds. */
export function sampleAny(a: Animatable<number> | Animatable<string>, localTime: number): number | string {
  'worklet';
  return typeof a.value === 'string'
    ? sampleColor(a as Animatable<string>, localTime)
    : sampleNumber(a as Animatable<number>, localTime);
}

/** Values at one instant, by property name. */
export type CurveValues = Record<string, number | string>;

/**
 * A set of animatable values, split once into those that never change and those
 * that do. `sampleCurves` then costs nothing at rest: before the first and after
 * the last keyframe it returns the SAME object every time, which also tells the
 * caller that nothing has changed. Nobody may write to the results.
 */
export type Curves = {
  fixed: CurveValues;
  keys: string[];
  moving: (Animatable<number> | Animatable<string>)[];
  /** Layer-local times: nothing moves before `from`, nor after `until`. */
  from: number;
  until: number;
  before: CurveValues | null;
  after: CurveValues | null;
};

function sampleMoving(c: Curves, localTime: number): CurveValues {
  'worklet';
  const out = { ...c.fixed };
  for (let i = 0; i < c.keys.length; i++) out[c.keys[i]!] = sampleAny(c.moving[i]!, localTime);
  return out;
}

export function makeCurves(source: Record<string, Animatable<number> | Animatable<string>>): Curves {
  'worklet';
  const c: Curves = { fixed: {}, keys: [], moving: [], from: Infinity, until: -Infinity, before: null, after: null };
  for (const key in source) {
    const a = source[key]!;
    const kfs = a.keyframes;
    const n = kfs.length;
    const first = n === 0 ? a.value : kfs[0]!.value;
    // Editors often key every property at once; most of those never move.
    let moves = false;
    for (let i = 1; i < n && !moves; i++) moves = kfs[i]!.value !== first;
    if (!moves) {
      c.fixed[key] = first;
      continue;
    }
    c.keys.push(key);
    c.moving.push(a);
    c.from = Math.min(c.from, kfs[0]!.time);
    c.until = Math.max(c.until, kfs[n - 1]!.time);
  }
  return c;
}

export function sampleCurves(c: Curves, localTime: number): CurveValues {
  'worklet';
  if (c.keys.length === 0) return c.fixed;
  if (localTime >= c.until) {
    if (c.after === null) c.after = sampleMoving(c, c.until);
    return c.after;
  }
  if (!(localTime > c.from)) {
    if (c.before === null) c.before = sampleMoving(c, c.from);
    return c.before;
  }
  return sampleMoving(c, localTime);
}

/**
 * Settings that say how fast something goes. Effects place things at time × speed,
 * so a speed that changes has to reach them as its AVERAGE since the layer began:
 * then time × speed is the way covered so far. With the value of the moment, every
 * change of speed would throw the whole movement forward or back.
 * -1: the setting is the time one round takes ('every 2 s'), so its inverse is averaged.
 */
export const RATES: Record<string, 1 | -1> = { speed: 1, speedX: 1, speedY: 1, rate: 1, rateX: 1, rateY: 1, bpm: 1, blink: 1, redraw: 1, every: -1 };

/** A speed with keyframes. */
export type Travel = {
  key: string;
  source: Animatable<number>;
  inverse: boolean;
  /** Way covered from the first keyframe to each keyframe. */
  marks: number[];
};

function paceAt(source: Animatable<number>, inverse: boolean, t: number): number {
  'worklet';
  const v = sampleNumber(source, t);
  return inverse ? 1 / Math.max(0.01, v) : v;
}

/** Way covered between two moments of one segment (Simpson's rule; exact for straight changes). */
function wayBetween(source: Animatable<number>, inverse: boolean, from: number, to: number): number {
  'worklet';
  const n = 24;
  const h = (to - from) / n;
  if (!(h > 0)) return 0;
  // Just inside the end: a keyframe that jumps belongs to the next segment.
  let sum = paceAt(source, inverse, from) + paceAt(source, inverse, to - h * 1e-6);
  for (let i = 1; i < n; i++) sum += paceAt(source, inverse, from + i * h) * (i % 2 === 1 ? 4 : 2);
  return (sum * h) / 3;
}

export function makeTravel(key: string, source: Animatable<number>, inverse: boolean): Travel {
  'worklet';
  const marks = [0];
  const kfs = source.keyframes;
  for (let i = 1; i < kfs.length; i++) marks.push(marks[i - 1]! + wayBetween(source, inverse, kfs[i - 1]!.time, kfs[i]!.time));
  return { key, source, inverse, marks };
}

/** Way covered from the first keyframe to `t`; negative before it. */
function wayTo(travel: Travel, t: number): number {
  'worklet';
  const { source, inverse, marks } = travel;
  const kfs = source.keyframes;
  const i = keyframeIndexAt(kfs, t);
  if (i < 0) return (t - kfs[0]!.time) * paceAt(source, inverse, kfs[0]!.time);
  if (i >= kfs.length - 1) return marks[i]! + (t - kfs[i]!.time) * paceAt(source, inverse, kfs[i]!.time);
  return marks[i]! + wayBetween(source, inverse, kfs[i]!.time, t);
}

/** The speed that covers in `t` seconds what the changing one has covered since the layer began. */
export function averageUntil(travel: Travel, t: number): number {
  'worklet';
  const mean = t > 1e-4 ? (wayTo(travel, t) - wayTo(travel, 0)) / t : paceAt(travel.source, travel.inverse, 0);
  return travel.inverse ? 1 / Math.max(1e-6, mean) : mean;
}
