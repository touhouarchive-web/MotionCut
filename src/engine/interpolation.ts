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
