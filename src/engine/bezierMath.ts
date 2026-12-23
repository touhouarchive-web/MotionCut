/**
 * Cubic-bezier solving and splitting, and evaluation of every `Easing`.
 *
 * Everything here is a worklet. The worklets Babel plugin captures what a
 * function calls at the moment that function is DEFINED, so in this file (and
 * in every other worklet file) helpers must come before their callers.
 */
import type { BezierTuple, EaseMode, Easing, Vec2 } from './types';

export const LINEAR: Easing = { type: 'linear' };

function clamp01(v: number): number {
  'worklet';
  // The negated comparison also turns NaN into 0.
  return !(v > 0) ? 0 : v > 1 ? 1 : v;
}

function bezierAxis(p1: number, p2: number, t: number): number {
  'worklet';
  const c = 3 * p1;
  const b = 3 * (p2 - p1) - c;
  return (((1 - c - b) * t + b) * t + c) * t;
}

/**
 * Curve parameter t for a given x. Newton steps, kept inside a shrinking
 * bracket: x(t) is monotone but its slope can be 0 (x1 = 1, x2 = 0), where
 * plain Newton diverges.
 */
export function bezierParameter(x1: number, x2: number, x: number): number {
  'worklet';
  if (!(x > 0)) return 0;
  if (x >= 1) return 1;
  const c = 3 * x1;
  const b = 3 * (x2 - x1) - c;
  const a = 1 - c - b;
  let lo = 0;
  let hi = 1;
  let t = x;
  for (let i = 0; i < 60; i++) {
    const err = ((a * t + b) * t + c) * t - x;
    if (err === 0) return t;
    if (err > 0) hi = t;
    else lo = t;
    const slope = (3 * a * t + 2 * b) * t + c;
    if (slope > 0.02) {
      const next = t - err / slope;
      if (next >= lo && next <= hi) {
        // Newton squares its error, so after a step this small it is done.
        if (next - t < 1e-7 && t - next < 1e-7) return next;
        t = next;
        continue;
      }
    }
    if (hi - lo < 1e-13) return t;
    t = (lo + hi) / 2;
  }
  return t;
}

/** y of the curve (0,0) (x1,y1) (x2,y2) (1,1) at `x`. Exact at both ends; y may leave 0..1. */
export function cubicBezier(p: BezierTuple, x: number): number {
  'worklet';
  if (!(x > 0)) return 0;
  if (x >= 1) return 1;
  const x1 = clamp01(p[0]);
  const x2 = clamp01(p[2]);
  if (x1 === p[1] && x2 === p[3]) return x;
  return bezierAxis(p[1], p[3], bezierParameter(x1, x2, x));
}

/** Damped cosine reaching exactly 0 at t = 0 and 1 at t = 1. */
function elasticOut(t: number, amplitude: number, period: number): number {
  'worklet';
  const p = period > 0.05 ? period : 0.05;
  const a = amplitude > 0 ? amplitude : 0;
  // 2^(-10t), shifted and rescaled so that it ends at exactly 0.
  const decay = (Math.pow(2, -10 * t) - 0.0009765625) / 0.9990234375;
  if (a <= 1) {
    // Below 1 the oscillation fades into a plain exponential ease.
    return 1 - decay * (1 - a + a * Math.cos((2 * Math.PI * t) / p));
  }
  const shift = (p / (2 * Math.PI)) * Math.asin(1 / a);
  return 1 + a * decay * Math.sin(((t - shift) * 2 * Math.PI) / p);
}

/**
 * A ball dropped onto 1. Each of the `bounces` rises to `decay` times the
 * height of the one before, and gravity fixes how long it takes.
 */
function bounceOut(t: number, bounces: number, decay: number): number {
  'worklet';
  const n = bounces > 0 ? Math.min(12, Math.round(bounces)) : 0;
  const d = decay > 0 ? Math.min(0.95, decay) : 0;
  const root = Math.sqrt(d);
  let total = 1;
  let half = 1;
  for (let i = 0; i < n; i++) {
    half *= root;
    total += 2 * half;
  }
  // Time in units of the first fall.
  let time = t * total;
  if (time < 1) return time * time;
  time -= 1;
  half = 1;
  for (let i = 0; i < n; i++) {
    half *= root;
    if (time < 2 * half) {
      const off = time - half;
      return 1 - (half * half - off * off);
    }
    time -= 2 * half;
  }
  return 1;
}

function springCurve(e: Easing, t: number): number {
  'worklet';
  if (e.type === 'elastic') return elasticOut(t, e.amplitude, e.period);
  if (e.type === 'bounce') return bounceOut(t, e.bounces, e.decay);
  return t;
}

function withMode(e: Easing, mode: EaseMode, t: number): number {
  'worklet';
  if (mode === 'out') return springCurve(e, t);
  if (mode === 'in') return 1 - springCurve(e, 1 - t);
  return t < 0.5 ? (1 - springCurve(e, 1 - 2 * t)) / 2 : (1 + springCurve(e, 2 * t - 1)) / 2;
}

/** Whole number of steps inside the allowed range; NaN counts as the fewest. */
export function stepCount(count: number): number {
  'worklet';
  return count > 2 ? Math.min(60, Math.round(count)) : 2;
}

/**
 * Holds, then jumps by 1/count at the END of every step, so the last jump falls
 * on the next keyframe and chained segments keep an even beat. The nudge makes a
 * frame that lands on a jump (up to rounding of its time) show the new value.
 */
function stepsAt(count: number, t: number): number {
  'worklet';
  const n = stepCount(count);
  return Math.min(n - 1, Math.floor(t * n + 1e-6)) / n;
}

/** Progress 0..1 → eased progress. Always 0 at 0 and 1 at 1; may overshoot between. */
export function applyEasing(e: Easing, t: number): number {
  'worklet';
  if (!(t > 0)) return 0;
  if (t >= 1) return 1;
  switch (e.type) {
    case 'linear':
      return t;
    case 'hold':
      return 0;
    case 'bezier':
      return cubicBezier(e.p, t);
    case 'elastic':
    case 'bounce':
      return withMode(e, e.mode, t);
    case 'steps':
      return stepsAt(e.count, t);
    default:
      return t;
  }
}

/**
 * Closest allowed curve (x1, x2 within 0..1) through `ys`, the wanted heights
 * at evenly spaced x. For given x1 and x2 the best y1 and y2 follow from a 2x2
 * least-squares solve, so only x1 and x2 need searching: a grid, then
 * ever-smaller steps around the best point.
 */
function fitBezier(ys: number[], x1Start: number, x2Start: number): BezierTuple {
  'worklet';
  const n = ys.length - 1;
  let best: BezierTuple = [x1Start, x1Start, x2Start, x2Start];
  let bestError = Infinity;
  let step = 0.125;
  let cx = 0.5;
  let cy = 0.5;
  let reach = 4;
  for (let round = 0; round < 14; round++) {
    for (let i = -reach; i <= reach; i++) {
      for (let j = -reach; j <= reach; j++) {
        const x1 = clamp01(cx + i * step);
        const x2 = clamp01(cy + j * step);
        let aa = 0;
        let ab = 0;
        let bb = 0;
        let ar = 0;
        let br = 0;
        let rr = 0;
        for (let k = 1; k < n; k++) {
          const t = bezierParameter(x1, x2, k / n);
          const a = 3 * (1 - t) * (1 - t) * t;
          const b = 3 * (1 - t) * t * t;
          const r = ys[k]! - t * t * t;
          aa += a * a;
          ab += a * b;
          bb += b * b;
          ar += a * r;
          br += b * r;
          rr += r * r;
        }
        const det = aa * bb - ab * ab;
        if (!(det > 1e-14)) continue;
        const y1 = (ar * bb - br * ab) / det;
        const y2 = (br * aa - ar * ab) / det;
        const error = rr - y1 * ar - y2 * br;
        if (error < bestError) {
          bestError = error;
          best = [x1, y1, x2, y2];
        }
      }
    }
    cx = best[0];
    cy = best[2];
    if (round > 0) step /= 2;
    else step = 0.0625;
    reach = 2;
  }
  return best;
}

/** One half of a cut curve from its scaled control points; `x0`, `span` say which part of `p` it covers. */
function halfCurve(
  p: BezierTuple,
  x0: number,
  span: number,
  y0: number,
  rise: number,
  half: BezierTuple,
): BezierTuple {
  'worklet';
  const slack = 1e-9;
  if (half[0] >= -slack && half[0] <= 1 + slack && half[2] >= -slack && half[2] <= 1 + slack) {
    return [clamp01(half[0]), half[1], clamp01(half[2]), half[3]];
  }
  const ys: number[] = [];
  for (let k = 0; k <= 32; k++) ys.push((cubicBezier(p, x0 + (span * k) / 32) - y0) / rise);
  return fitBezier(ys, clamp01(half[0]), clamp01(half[2]));
}

/**
 * Cuts a curve at `x` into two curves that together retrace it, each rescaled
 * to its own 0..1 box. Use it when a keyframe is added inside a segment: give
 * the new keyframe the value sampled at `x`, the left half to the old keyframe
 * and the right half to the new one.
 *
 * Exact, except for very steep S-curves (such as Expo In Out): cutting those
 * can need a handle outside 0..1 in x, which our easings don't allow. Then the
 * half is the closest curve that is allowed.
 */
export function splitBezier(p: BezierTuple, x: number): [BezierTuple, BezierTuple] {
  'worklet';
  const x1 = clamp01(p[0]);
  const x2 = clamp01(p[2]);
  const y1 = p[1];
  const y2 = p[3];
  if (!(x > 1e-9)) return [[0, 0, 1, 1], [x1, y1, x2, y2]];
  if (x >= 1 - 1e-9) return [[x1, y1, x2, y2], [0, 0, 1, 1]];

  const t = bezierParameter(x1, x2, x);
  const u = 1 - t;
  const ax = x1 * t;
  const ay = y1 * t;
  const bx = x1 * u + x2 * t;
  const by = y1 * u + y2 * t;
  const cx = x2 * u + t;
  const cy = y2 * u + t;
  const dx = ax * u + bx * t;
  const dy = ay * u + by * t;
  const ex = bx * u + cx * t;
  const ey = by * u + cy * t;
  const fx = dx * u + ex * t;
  const fy = dy * u + ey * t;
  const rx = 1 - fx;
  const ry = 1 - fy;
  // With no height between its ends a half can't be described by a 0..1 curve:
  // both its keyframes hold the same value, so any easing gives a flat line.
  const left: BezierTuple =
    Math.abs(fy) < 1e-6 ? [0, 0, 1, 1] : halfCurve(p, 0, fx, 0, fy, [ax / fx, ay / fy, dx / fx, dy / fy]);
  const right: BezierTuple =
    Math.abs(ry) < 1e-6
      ? [0, 0, 1, 1]
      : halfCurve(p, fx, rx, fy, ry, [(ex - fx) / rx, (ey - fy) / ry, (cx - fx) / rx, (cy - fy) / ry]);
  return [left, right];
}

/** `jumps` equal steps. A single one is a hold: it waits, then jumps at the end. */
export function stepsEasing(jumps: number): Easing {
  'worklet';
  return jumps >= 2 ? { type: 'steps', count: jumps } : { type: 'hold' };
}

/**
 * `splitBezier` for any easing. Linear, hold and bezier are exact, and so are
 * steps cut on a jump; cut inside a step, a jump moves by less than one step.
 * An elastic or bounce can't be cut into two easings of our types, so each half
 * becomes a smooth curve with the original's slope at both ends.
 */
export function splitEasing(e: Easing, x: number): [Easing, Easing] {
  'worklet';
  if (e.type === 'linear') return [{ type: 'linear' }, { type: 'linear' }];
  if (e.type === 'hold') return [{ type: 'hold' }, { type: 'hold' }];
  if (e.type === 'bezier') {
    const halves = splitBezier(e.p, x);
    return [
      { type: 'bezier', p: halves[0] },
      { type: 'bezier', p: halves[1] },
    ];
  }
  if (!(x > 1e-6)) return [{ type: 'linear' }, e];
  if (x >= 1 - 1e-6) return [e, { type: 'linear' }];
  if (e.type === 'steps') {
    const n = stepCount(e.count);
    const done = Math.round(stepsAt(n, x) * n);
    return [stepsEasing(done), stepsEasing(n - done)];
  }
  const h = Math.min(1e-4, x / 4, (1 - x) / 4);
  const y = applyEasing(e, x);
  const slope = (applyEasing(e, x + h) - applyEasing(e, x - h)) / (2 * h);
  const slope0 = applyEasing(e, h) / h;
  const slope1 = (1 - applyEasing(e, 1 - h)) / h;
  const third = 1 / 3;
  const ly = Math.abs(y) < 1e-6 ? 0 : x / y / 3;
  const ry = Math.abs(1 - y) < 1e-6 ? 0 : (1 - x) / (1 - y) / 3;
  return [
    { type: 'bezier', p: [third, slope0 * ly, 1 - third, 1 - slope * ly] },
    { type: 'bezier', p: [third, slope * ry, 1 - third, 1 - slope1 * ry] },
  ];
}

/**
 * Points of an easing's graph (x and y in progress units, y up) for icons and
 * curve previews: about `n` segments, denser where the curve is steep.
 */
export function easingToSvgSamples(e: Easing, n: number): Vec2[] {
  'worklet';
  const count = Math.max(1, Math.round(n));
  if (e.type === 'linear') return [{ x: 0, y: 0 }, { x: 1, y: 1 }];
  if (e.type === 'hold') return [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }];
  const out: Vec2[] = [{ x: 0, y: 0 }];
  if (e.type === 'steps') {
    const steps = stepCount(e.count);
    for (let i = 1; i <= steps; i++) {
      out.push({ x: i / steps, y: (i - 1) / steps }, { x: i / steps, y: i / steps });
    }
    return out;
  }
  for (let i = 1; i <= count; i++) {
    const t = i / count;
    if (e.type === 'bezier') {
      // Stepping along the curve rather than along x keeps vertical parts smooth.
      out.push({
        x: i === count ? 1 : bezierAxis(clamp01(e.p[0]), clamp01(e.p[2]), t),
        y: i === count ? 1 : bezierAxis(e.p[1], e.p[3], t),
      });
    } else {
      out.push({ x: t, y: applyEasing(e, t) });
    }
  }
  return out;
}

function ease(id: string, label: string, p: BezierTuple): { id: string; label: string; easing: Easing } {
  'worklet';
  return { id, label, easing: { type: 'bezier', p } };
}

export const EASING_PRESETS: { id: string; label: string; easing: Easing }[] = [
  { id: 'linear', label: 'Linear', easing: { type: 'linear' } },
  ease('easeIn', 'Ease In', [0.42, 0, 1, 1]),
  ease('easeOut', 'Ease Out', [0, 0, 0.58, 1]),
  ease('easeInOut', 'Ease In Out', [0.42, 0, 0.58, 1]),
  ease('sineIn', 'Sine In', [0.12, 0, 0.39, 0]),
  ease('sineOut', 'Sine Out', [0.61, 1, 0.88, 1]),
  ease('sineInOut', 'Sine In Out', [0.37, 0, 0.63, 1]),
  ease('quadIn', 'Quad In', [0.11, 0, 0.5, 0]),
  ease('quadOut', 'Quad Out', [0.5, 1, 0.89, 1]),
  ease('quadInOut', 'Quad In Out', [0.45, 0, 0.55, 1]),
  ease('cubicIn', 'Cubic In', [0.32, 0, 0.67, 0]),
  ease('cubicOut', 'Cubic Out', [0.33, 1, 0.68, 1]),
  ease('cubicInOut', 'Cubic In Out', [0.65, 0, 0.35, 1]),
  ease('expoIn', 'Expo In', [0.7, 0, 0.84, 0]),
  ease('expoOut', 'Expo Out', [0.16, 1, 0.3, 1]),
  ease('expoInOut', 'Expo In Out', [0.87, 0, 0.13, 1]),
  ease('overshootIn', 'Overshoot In', [0.36, 0, 0.66, -0.56]),
  ease('overshootOut', 'Overshoot Out', [0.34, 1.56, 0.64, 1]),
  ease('overshootInOut', 'Overshoot In Out', [0.68, -0.6, 0.32, 1.6]),
  { id: 'elasticIn', label: 'Elastic In', easing: { type: 'elastic', mode: 'in', amplitude: 1, period: 0.3 } },
  { id: 'elasticOut', label: 'Elastic Out', easing: { type: 'elastic', mode: 'out', amplitude: 1, period: 0.3 } },
  { id: 'elasticInOut', label: 'Elastic In Out', easing: { type: 'elastic', mode: 'inOut', amplitude: 1, period: 0.45 } },
  { id: 'bounceIn', label: 'Bounce In', easing: { type: 'bounce', mode: 'in', bounces: 3, decay: 0.25 } },
  { id: 'bounceOut', label: 'Bounce Out', easing: { type: 'bounce', mode: 'out', bounces: 3, decay: 0.25 } },
  { id: 'bounceInOut', label: 'Bounce In Out', easing: { type: 'bounce', mode: 'inOut', bounces: 3, decay: 0.25 } },
  { id: 'steps', label: 'Steps', easing: { type: 'steps', count: 8 } },
  { id: 'hold', label: 'Hold', easing: { type: 'hold' } },
];

/** True for curves of one family that share a preset's name: small differences and tuning don't count. */
export function sameEasing(a: Easing, b: Easing): boolean {
  'worklet';
  if (a.type === 'bezier' && b.type === 'bezier') {
    for (let i = 0; i < 4; i++) {
      if (Math.abs((a.p[i] ?? 0) - (b.p[i] ?? 0)) > 0.005) return false;
    }
    return true;
  }
  if (a.type === 'elastic' && b.type === 'elastic') return a.mode === b.mode;
  if (a.type === 'bounce' && b.type === 'bounce') return a.mode === b.mode;
  return a.type === b.type;
}

function flipped(v: number): number {
  'worklet';
  return Math.round((1 - v) * 1e6) / 1e6;
}

/**
 * The same motion played backwards: ease in <-> ease out. Curves that are the
 * same both ways come back equal; linear, hold and steps have no direction.
 */
export function mirrorEasing(e: Easing): Easing {
  'worklet';
  if (e.type === 'bezier') {
    return { type: 'bezier', p: [flipped(e.p[2]), flipped(e.p[3]), flipped(e.p[0]), flipped(e.p[1])] };
  }
  if (e.type === 'elastic' || e.type === 'bounce') {
    return { ...e, mode: e.mode === 'in' ? 'out' : e.mode === 'out' ? 'in' : 'inOut' };
  }
  return e;
}

/** The matching preset's name, or 'Custom'. Tuned elastic, bounce and step curves keep their family name. */
export function easingLabel(e: Easing): string {
  'worklet';
  for (let i = 0; i < EASING_PRESETS.length; i++) {
    const preset = EASING_PRESETS[i];
    if (preset && sameEasing(preset.easing, e)) return preset.label;
  }
  if (e.type === 'bezier' && e.p[0] === e.p[1] && e.p[2] === e.p[3]) return 'Linear';
  return 'Custom';
}
