/**
 * Speed: source time <-> timeline time.
 *
 * A speed curve gives the playback rate at each position x (0..1) of the used
 * source range. Playing a slice dx of a span S at rate r takes S·dx / r
 * seconds, so the timeline length up to x is S · ∫ 1/rate. x always means the
 * position in the SOURCE: a reversed clip runs through the same curve from
 * x = 1 down to 0.
 *
 * Between points log(rate) follows a monotone cubic, so the rate never leaves
 * the range of its two neighbours, and 0.5x and 2x are equally far from 1x.
 *
 * All worklets; helpers come before callers.
 */
import type { Speed, SpeedPoint, TimedSource } from './types';

export const MIN_RATE = 0.01;
export const MAX_RATE = 100;

export type TimedLayer = Pick<TimedSource, 'sourceIn' | 'sourceOut' | 'speed' | 'reversed'> & { duration: number };

/** 16-point Gauss-Legendre rule (positive half; the rule is symmetric). */
const GL_X = [
  0.09501250983763744, 0.2816035507792589, 0.45801677765722737, 0.6178762444026438, 0.755404408355003,
  0.8656312023878318, 0.9445750230732326, 0.9894009349916499,
];
const GL_W = [
  0.1894506104550685, 0.18260341504492358, 0.16915651939500254, 0.14959598881657674, 0.12462897125553388,
  0.09515851168249279, 0.062253523938647894, 0.027152459411754096,
];

function clampRate(rate: number): number {
  'worklet';
  if (!(rate > 0)) return rate === rate ? MIN_RATE : 1;
  return rate < MIN_RATE ? MIN_RATE : rate > MAX_RATE ? MAX_RATE : rate;
}

/** Slope of the secant from point i to i + 1, in log(rate) per x. */
function secant(points: SpeedPoint[], i: number): number {
  'worklet';
  const a = points[i]!;
  const b = points[i + 1]!;
  const h = b.x - a.x;
  return h > 0 ? Math.log(clampRate(b.rate) / clampRate(a.rate)) / h : 0;
}

/** Fritsch-Carlson tangent between two segments: no overshoot, flat at local peaks and dips. */
function innerTangent(points: SpeedPoint[], i: number): number {
  'worklet';
  const d0 = secant(points, i - 1);
  const d1 = secant(points, i);
  if (d0 * d1 <= 0) return 0;
  const h0 = points[i]!.x - points[i - 1]!.x;
  const h1 = points[i + 1]!.x - points[i]!.x;
  const w0 = 2 * h1 + h0;
  const w1 = h1 + 2 * h0;
  return (w0 + w1) / (w0 / d0 + w1 / d1);
}

function tangent(points: SpeedPoint[], i: number): number {
  'worklet';
  const last = points.length - 1;
  if (i > 0 && i < last) return innerTangent(points, i);
  if (last < 2) return last === 1 ? secant(points, 0) : 0;
  // Ends run out straight (no curvature). An inner tangent is at most 3 times
  // the secant next to it, so this never changes sign and stays monotone.
  return i === 0
    ? (3 * secant(points, 0) - innerTangent(points, 1)) / 2
    : (3 * secant(points, last - 1) - innerTangent(points, last - 1)) / 2;
}

/** log(rate) relative to y0, at u = 0..1 along one segment (cubic Hermite). */
function hermite(u: number, dy: number, m0: number, m1: number): number {
  'worklet';
  const c = 3 * dy - 2 * m0 - m1;
  const d = m0 + m1 - 2 * dy;
  return ((d * u + c) * u + m0) * u;
}

/** ∫ 1/rate over the part [u0, u1] of a segment, per unit of u. */
function slowness(r0: number, dy: number, m0: number, m1: number, u0: number, u1: number): number {
  'worklet';
  const mid = (u0 + u1) / 2;
  const half = (u1 - u0) / 2;
  let sum = 0;
  for (let k = 0; k < 8; k++) {
    const off = half * GL_X[k]!;
    sum +=
      GL_W[k]! * (Math.exp(-hermite(mid - off, dy, m0, m1)) + Math.exp(-hermite(mid + off, dy, m0, m1)));
  }
  return (sum * half) / r0;
}

/** Playback rate at source position x (0..1). For graphs and for audio. */
export function speedAt(speed: Speed, x: number): number {
  'worklet';
  if (speed.mode === 'constant') return clampRate(speed.rate);
  const points = speed.points;
  const n = points.length;
  if (n === 0) return 1;
  const first = points[0]!;
  const last = points[n - 1]!;
  if (!(x > first.x)) return clampRate(first.rate);
  if (x >= last.x) return clampRate(last.rate);
  let i = 0;
  while (i < n - 2 && points[i + 1]!.x <= x) i++;
  const a = points[i]!;
  const b = points[i + 1]!;
  const h = b.x - a.x;
  if (!(h > 0)) return clampRate(b.rate);
  const r0 = clampRate(a.rate);
  const dy = Math.log(clampRate(b.rate) / r0);
  return r0 * Math.exp(hermite((x - a.x) / h, dy, tangent(points, i) * h, tangent(points, i + 1) * h));
}

/** ∫ 1/rate from 0 to x: timeline seconds per second of source span. */
function elapsedAt(points: SpeedPoint[], x: number): number {
  'worklet';
  const n = points.length;
  if (n === 0) return x;
  const first = points[0]!;
  const last = points[n - 1]!;
  if (x <= first.x || n === 1) return x / clampRate(first.rate);
  let total = first.x / clampRate(first.rate);
  for (let i = 0; i < n - 1; i++) {
    const a = points[i]!;
    const b = points[i + 1]!;
    const h = b.x - a.x;
    if (!(h > 0)) continue;
    if (x <= a.x) return total;
    const r0 = clampRate(a.rate);
    const dy = Math.log(clampRate(b.rate) / r0);
    const u = x >= b.x ? 1 : (x - a.x) / h;
    total += h * slowness(r0, dy, tangent(points, i) * h, tangent(points, i + 1) * h, 0, u);
    if (u < 1) return total;
  }
  return total + (x - last.x) / clampRate(last.rate);
}

/** Inverse of `elapsedAt`. */
function positionAt(points: SpeedPoint[], elapsed: number): number {
  'worklet';
  const n = points.length;
  if (n === 0) return elapsed;
  const first = points[0]!;
  const last = points[n - 1]!;
  const lead = first.x / clampRate(first.rate);
  if (elapsed <= lead || n === 1) return elapsed * clampRate(first.rate);
  let left = elapsed - lead;
  for (let i = 0; i < n - 1; i++) {
    const a = points[i]!;
    const b = points[i + 1]!;
    const h = b.x - a.x;
    if (!(h > 0)) continue;
    const r0 = clampRate(a.rate);
    const dy = Math.log(clampRate(b.rate) / r0);
    const m0 = tangent(points, i) * h;
    const m1 = tangent(points, i + 1) * h;
    const whole = h * slowness(r0, dy, m0, m1, 0, 1);
    if (left > whole) {
      left -= whole;
      continue;
    }
    // Newton on ∫ from 0 to u, kept inside a bracket. Integrating only the
    // step just taken keeps each pass cheap and exact.
    let lo = 0;
    let hi = 1;
    let u = whole > 0 ? left / whole : 0;
    let sum = h * slowness(r0, dy, m0, m1, 0, u);
    for (let k = 0; k < 40; k++) {
      const err = sum - left;
      if (err > 0) hi = u;
      else lo = u;
      let next = u - (err * r0 * Math.exp(hermite(u, dy, m0, m1))) / h;
      if (!(next >= lo && next <= hi)) next = (lo + hi) / 2;
      const step = next - u;
      if (step < 1e-13 && step > -1e-13) break;
      sum += h * slowness(r0, dy, m0, m1, u, next);
      u = next;
    }
    return a.x + h * u;
  }
  return last.x + left * clampRate(last.rate);
}

/** Timeline seconds that `sourceSpan` seconds of source take at this speed. */
export function retimedDuration(sourceSpan: number, speed: Speed): number {
  'worklet';
  if (!(sourceSpan > 0)) return 0;
  if (speed.mode === 'constant') return sourceSpan / clampRate(speed.rate);
  return sourceSpan * elapsedAt(speed.points, 1);
}

/**
 * Source time shown at a layer-local time. Outside 0..duration the line goes
 * on at the edge's rate (also past sourceIn / sourceOut), which is what
 * extending a clip needs. To decide which frame to show, use
 * `clampedSourceTime`.
 */
export function timelineToSource(layer: TimedLayer, localTime: number): number {
  'worklet';
  const span = layer.sourceOut - layer.sourceIn;
  const speed = layer.speed;
  if (!(span > 0)) return layer.sourceIn;
  if (speed.mode === 'constant') {
    const travelled = localTime * clampRate(speed.rate);
    return layer.reversed ? layer.sourceOut - travelled : layer.sourceIn + travelled;
  }
  const elapsed = localTime / span;
  const x = layer.reversed
    ? positionAt(speed.points, elapsedAt(speed.points, 1) - elapsed)
    : positionAt(speed.points, elapsed);
  return layer.sourceIn + span * x;
}

/** Layer-local time at which a source time is shown. Inverse of `timelineToSource`. */
export function sourceToTimeline(layer: TimedLayer, sourceTime: number): number {
  'worklet';
  const span = layer.sourceOut - layer.sourceIn;
  const speed = layer.speed;
  if (!(span > 0)) return 0;
  if (speed.mode === 'constant') {
    const travelled = layer.reversed ? layer.sourceOut - sourceTime : sourceTime - layer.sourceIn;
    return travelled / clampRate(speed.rate);
  }
  const elapsed = elapsedAt(speed.points, (sourceTime - layer.sourceIn) / span);
  return span * (layer.reversed ? elapsedAt(speed.points, 1) - elapsed : elapsed);
}

/**
 * Source time of the frame to show, always inside the used range. `sourceOut`
 * itself belongs to the frame AFTER the clip, so the end stops just before it.
 */
export function clampedSourceTime(layer: TimedLayer, localTime: number): number {
  'worklet';
  const t = timelineToSource(layer, localTime);
  const end = layer.sourceOut - Math.min(1 / 120, (layer.sourceOut - layer.sourceIn) / 2);
  return t > end ? end : t > layer.sourceIn ? t : layer.sourceIn;
}

/** True when the clip can't be played straight from its file: speed isn't 1x, or it is reversed. */
export function needsBake(layer: Pick<TimedSource, 'speed' | 'reversed'>): boolean {
  'worklet';
  if (layer.reversed) return true;
  const speed = layer.speed;
  if (speed.mode === 'constant') return Math.abs(clampRate(speed.rate) - 1) > 1e-6;
  for (let i = 0; i < speed.points.length; i++) {
    if (Math.abs(clampRate(speed.points[i]!.rate) - 1) > 1e-6) return true;
  }
  return false;
}

/** Drops points in the middle of a flat stretch, which don't shape anything. Returns `points` itself if none. */
function withoutFlatPoints(points: SpeedPoint[]): SpeedPoint[] {
  'worklet';
  const out: SpeedPoint[] = [];
  for (let i = 0; i < points.length; i++) {
    const before = out[out.length - 1];
    const p = points[i]!;
    const after = points[i + 1];
    const flat =
      before !== undefined &&
      after !== undefined &&
      Math.abs(before.rate / p.rate - 1) < 1e-9 &&
      Math.abs(after.rate / p.rate - 1) < 1e-9;
    if (!flat) out.push(p);
  }
  return out.length === points.length ? points : out;
}

/**
 * The speed of the part [x0, x1] of a clip's used source range, for splitting
 * and trimming. A long segment that gets cut receives a few points along the
 * original curve, so the part keeps its shape; its length is exact. Slicing
 * again and again, as while a trim handle is dragged, does not pile up points.
 */
export function sliceSpeed(speed: Speed, x0: number, x1: number): Speed {
  'worklet';
  if (speed.mode === 'constant') return speed;
  const lo = x0 > 0 ? x0 : 0;
  const hi = x1 < 1 ? x1 : 1;
  const span = hi - lo;
  const source = withoutFlatPoints(speed.points);
  if (!(span > 0) || (lo === 0 && hi === 1)) {
    return source === speed.points ? speed : { mode: 'curve', preset: speed.preset, points: source };
  }
  const stops: number[] = [lo];
  for (let i = 0; i < source.length; i++) {
    const x = source[i]!.x;
    if (x > lo + 1e-6 && x < hi - 1e-6) stops.push(x);
  }
  stops.push(hi);
  const points: SpeedPoint[] = [];
  for (let i = 0; i < stops.length; i++) {
    const x = stops[i]!;
    points.push({ x: i === 0 ? 0 : i === stops.length - 1 ? 1 : (x - lo) / span, rate: speedAt(speed, x) });
    const next = stops[i + 1];
    const wasCut = (i === 0 && lo > 0) || (i === stops.length - 2 && hi < 1);
    if (next === undefined || !wasCut || (next - x) / span < 0.1) continue;
    for (let k = 1; k < 4; k++) {
      const between = x + ((next - x) * k) / 4;
      points.push({ x: (between - lo) / span, rate: speedAt(speed, between) });
    }
  }
  // The new points bend the curve a hair differently. A tiny common factor makes
  // the length exact again, so the two halves of a split still meet.
  const wanted = (elapsedAt(speed.points, hi) - elapsedAt(speed.points, lo)) / span;
  const factor = elapsedAt(points, 1) / wanted;
  for (let i = 0; i < points.length; i++) points[i]!.rate *= factor;
  return { mode: 'curve', preset: null, points: withoutFlatPoints(points) };
}

export const SPEED_CURVE_PRESETS: { id: string; label: string; points: SpeedPoint[] }[] = [
  {
    id: 'montage',
    label: 'Montage',
    points: [
      { x: 0, rate: 4 }, { x: 0.18, rate: 4 }, { x: 0.36, rate: 0.5 },
      { x: 0.64, rate: 0.5 }, { x: 0.82, rate: 4 }, { x: 1, rate: 4 },
    ],
  },
  {
    id: 'hero',
    label: 'Hero',
    points: [
      { x: 0, rate: 1 }, { x: 0.25, rate: 3.5 }, { x: 0.42, rate: 0.35 },
      { x: 0.6, rate: 0.35 }, { x: 0.78, rate: 3.5 }, { x: 1, rate: 1 },
    ],
  },
  {
    id: 'bullet',
    label: 'Bullet',
    points: [
      { x: 0, rate: 5 }, { x: 0.4, rate: 5 }, { x: 0.47, rate: 0.25 },
      { x: 0.55, rate: 0.25 }, { x: 0.62, rate: 5 }, { x: 1, rate: 5 },
    ],
  },
  {
    id: 'jumpCut',
    label: 'Jump cut',
    points: [
      { x: 0, rate: 0.8 }, { x: 0.42, rate: 0.8 }, { x: 0.47, rate: 8 },
      { x: 0.53, rate: 8 }, { x: 0.58, rate: 0.8 }, { x: 1, rate: 0.8 },
    ],
  },
  {
    id: 'flashIn',
    label: 'Flash in',
    points: [{ x: 0, rate: 6 }, { x: 0.45, rate: 5 }, { x: 0.7, rate: 0.9 }, { x: 1, rate: 0.9 }],
  },
  {
    id: 'flashOut',
    label: 'Flash out',
    points: [{ x: 0, rate: 0.9 }, { x: 0.3, rate: 0.9 }, { x: 0.55, rate: 5 }, { x: 1, rate: 6 }],
  },
  {
    id: 'easeIntoSlow',
    label: 'Slow landing',
    points: [{ x: 0, rate: 2 }, { x: 0.5, rate: 1 }, { x: 1, rate: 0.3 }],
  },
  {
    id: 'pulse',
    label: 'Pulse',
    points: [
      { x: 0, rate: 1 }, { x: 0.17, rate: 3 }, { x: 0.34, rate: 0.6 }, { x: 0.5, rate: 3 },
      { x: 0.67, rate: 0.6 }, { x: 0.84, rate: 3 }, { x: 1, rate: 1 },
    ],
  },
];
