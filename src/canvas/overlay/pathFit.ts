/**
 * Finger stroke → a few smooth bezier nodes.
 *
 * 1. Even out the samples and average away finger jitter.
 * 2. Ramer-Douglas-Peucker finds the overall shape; its sharp vertices are the
 *    real corners and split the stroke.
 * 3. Schneider's least-squares fit ("An Algorithm for Automatically Fitting
 *    Digitized Curves", Graphics Gems I) runs between corners, with a
 *    Catmull-Rom path as the fallback for strokes too short to fit.
 *
 * Everything is iterative: worklets can't rely on recursion.
 */
import type { PathNode, Vec2, VectorPath } from '@/engine/types';

export type Cubic = [Vec2, Vec2, Vec2, Vec2];

export type StrokeOptions = {
  /** Largest deviation from the finger, in the points' own units. */
  tolerance: number;
  /** Ends closer than this join into a closed shape. 0 = never. */
  closeDistance?: number;
  /** Always close, with a straight line when the ends are further apart. */
  close?: boolean;
};

const CORNER_DEGREES = 58;

function dist(a: Vec2, b: Vec2): number {
  'worklet';
  return Math.hypot(a.x - b.x, a.y - b.y);
}

export function strokeLength(points: Vec2[]): number {
  'worklet';
  let sum = 0;
  for (let i = 1; i < points.length; i++) sum += dist(points[i - 1]!, points[i]!);
  return sum;
}

/** Points at equal distances along the stroke; keeps both ends. */
export function resample(points: Vec2[], step: number): Vec2[] {
  'worklet';
  const first = points[0];
  if (first === undefined) return [];
  const out: Vec2[] = [{ x: first.x, y: first.y }];
  if (!(step > 0)) return points.slice();
  let need = step;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!;
    const b = points[i]!;
    const len = dist(a, b);
    let at = need;
    while (at <= len) {
      const t = at / len;
      out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
      at += step;
    }
    need = at - len;
  }
  const last = points[points.length - 1]!;
  const tail = out[out.length - 1]!;
  if (out.length > 1 && dist(tail, last) < step * 0.5) out[out.length - 1] = { x: last.x, y: last.y };
  else if (dist(tail, last) > 1e-9) out.push({ x: last.x, y: last.y });
  return out;
}

/** [1 2 1] averaging, `passes` times, with the ends pinned. */
export function smooth(points: Vec2[], passes: number): Vec2[] {
  'worklet';
  let cur = points;
  for (let k = 0; k < passes; k++) {
    if (cur.length < 3) return cur;
    const next: Vec2[] = [cur[0]!];
    for (let i = 1; i < cur.length - 1; i++) {
      const a = cur[i - 1]!;
      const b = cur[i]!;
      const c = cur[i + 1]!;
      next.push({ x: (a.x + b.x * 2 + c.x) / 4, y: (a.y + b.y * 2 + c.y) / 4 });
    }
    next.push(cur[cur.length - 1]!);
    cur = next;
  }
  return cur;
}

/** Ramer-Douglas-Peucker. Returns the indices of the points to keep. */
export function rdpIndices(points: Vec2[], tolerance: number): number[] {
  'worklet';
  const n = points.length;
  if (n < 3) return points.map((_, i) => i);
  const keep: boolean[] = new Array(n).fill(false);
  keep[0] = true;
  keep[n - 1] = true;
  const stack: number[] = [0, n - 1];
  while (stack.length > 0) {
    const hi = stack.pop()!;
    const lo = stack.pop()!;
    if (hi - lo < 2) continue;
    const a = points[lo]!;
    const b = points[hi]!;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = dx * dx + dy * dy;
    let worst = -1;
    let far = tolerance;
    for (let i = lo + 1; i < hi; i++) {
      const p = points[i]!;
      // Distance to the segment, not the line: a stroke may turn back on itself.
      const t = len === 0 ? 0 : Math.min(1, Math.max(0, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len));
      const d = Math.hypot(p.x - a.x - dx * t, p.y - a.y - dy * t);
      if (d > far) {
        far = d;
        worst = i;
      }
    }
    if (worst > 0) {
      keep[worst] = true;
      stack.push(lo, worst, worst, hi);
    }
  }
  const out: number[] = [];
  for (let i = 0; i < n; i++) if (keep[i]) out.push(i);
  return out;
}

export function rdp(points: Vec2[], tolerance: number): Vec2[] {
  'worklet';
  return rdpIndices(points, tolerance).map((i) => points[i]!);
}

/** Change of direction at b, degrees: 0 = straight on, 180 = back the way it came. */
function turnAt(a: Vec2, b: Vec2, c: Vec2): number {
  'worklet';
  const ux = b.x - a.x;
  const uy = b.y - a.y;
  const vx = c.x - b.x;
  const vy = c.y - b.y;
  return (Math.abs(Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy)) * 180) / Math.PI;
}

/**
 * Indices where the stroke really has a corner: an RDP vertex whose turn is
 * sharp and is also concentrated within `reach` points of it. (On a round
 * curve the coarse polygon has sharp vertices but the turn is spread out.)
 */
export function findCorners(points: Vec2[], tolerance: number, reach: number): number[] {
  'worklet';
  const n = points.length;
  const candidates = rdpIndices(points, tolerance);
  const out: number[] = [];
  for (let k = 1; k < candidates.length - 1; k++) {
    const guess = candidates[k]!;
    let best = -1;
    let bestTurn = CORNER_DEGREES;
    for (let i = Math.max(1, guess - 2); i <= Math.min(n - 2, guess + 2); i++) {
      const turn = turnAt(points[Math.max(0, i - reach)]!, points[i]!, points[Math.min(n - 1, i + reach)]!);
      if (turn > bestTurn) {
        bestTurn = turn;
        best = i;
      }
    }
    const last = out[out.length - 1];
    if (best > 0 && (last === undefined || best - last > reach)) out.push(best);
  }
  return out;
}

function unit(x: number, y: number): Vec2 {
  'worklet';
  const len = Math.hypot(x, y);
  return len < 1e-12 ? { x: 0, y: 0 } : { x: x / len, y: y / len };
}

export function cubicAt(c: Cubic, t: number): Vec2 {
  'worklet';
  const u = 1 - t;
  const a = u * u * u;
  const b = 3 * u * u * t;
  const d = 3 * u * t * t;
  const e = t * t * t;
  return {
    x: a * c[0].x + b * c[1].x + d * c[2].x + e * c[3].x,
    y: a * c[0].y + b * c[1].y + d * c[2].y + e * c[3].y,
  };
}

/** Least-squares cubic through points[lo..hi] with fixed end tangents. */
function generateCubic(points: Vec2[], lo: number, hi: number, u: number[], t1: Vec2, t2: Vec2): Cubic {
  'worklet';
  const p0 = points[lo]!;
  const p3 = points[hi]!;
  let c00 = 0;
  let c01 = 0;
  let c11 = 0;
  let x0 = 0;
  let x1 = 0;
  for (let i = lo; i <= hi; i++) {
    const t = u[i - lo]!;
    const s = 1 - t;
    const b0 = s * s * s;
    const b1 = 3 * s * s * t;
    const b2 = 3 * s * t * t;
    const b3 = t * t * t;
    const ax = t1.x * b1;
    const ay = t1.y * b1;
    const bx = t2.x * b2;
    const by = t2.y * b2;
    c00 += ax * ax + ay * ay;
    c01 += ax * bx + ay * by;
    c11 += bx * bx + by * by;
    const p = points[i]!;
    const rx = p.x - (p0.x * (b0 + b1) + p3.x * (b2 + b3));
    const ry = p.y - (p0.y * (b0 + b1) + p3.y * (b2 + b3));
    x0 += ax * rx + ay * ry;
    x1 += bx * rx + by * ry;
  }
  const det = c00 * c11 - c01 * c01;
  const chord = dist(p0, p3);
  let a1 = 0;
  let a2 = 0;
  if (Math.abs(det) > 1e-12) {
    a1 = (x0 * c11 - x1 * c01) / det;
    a2 = (c00 * x1 - c01 * x0) / det;
  }
  // Tiny or negative handles make loops; huge ones make spikes. Fall back to thirds.
  const eps = 1e-6 * chord;
  if (a1 < eps || a2 < eps || a1 > chord * 4 + 1 || a2 > chord * 4 + 1) {
    a1 = chord / 3;
    a2 = chord / 3;
  }
  return [
    p0,
    { x: p0.x + t1.x * a1, y: p0.y + t1.y * a1 },
    { x: p3.x + t2.x * a2, y: p3.y + t2.y * a2 },
    p3,
  ];
}

/** One Newton step towards the parameter whose curve point is nearest to p. */
function refine(c: Cubic, p: Vec2, t: number): number {
  'worklet';
  const s = 1 - t;
  const q = cubicAt(c, t);
  const d1x = 3 * (s * s * (c[1].x - c[0].x) + 2 * s * t * (c[2].x - c[1].x) + t * t * (c[3].x - c[2].x));
  const d1y = 3 * (s * s * (c[1].y - c[0].y) + 2 * s * t * (c[2].y - c[1].y) + t * t * (c[3].y - c[2].y));
  const d2x = 6 * (s * (c[2].x - 2 * c[1].x + c[0].x) + t * (c[3].x - 2 * c[2].x + c[1].x));
  const d2y = 6 * (s * (c[2].y - 2 * c[1].y + c[0].y) + t * (c[3].y - 2 * c[2].y + c[1].y));
  const num = (q.x - p.x) * d1x + (q.y - p.y) * d1y;
  const den = d1x * d1x + d1y * d1y + (q.x - p.x) * d2x + (q.y - p.y) * d2y;
  if (Math.abs(den) < 1e-12) return t;
  return Math.min(1, Math.max(0, t - num / den));
}

/**
 * Schneider fit of points[from..to]. `tangentIn` / `tangentOut` are the unit
 * directions leaving the first and the last point INTO the curve.
 */
export function fitCubics(
  points: Vec2[],
  from: number,
  to: number,
  tangentIn: Vec2,
  tangentOut: Vec2,
  maxError: number,
): Cubic[] {
  'worklet';
  const out: Cubic[] = [];
  const stack: { lo: number; hi: number; t1: Vec2; t2: Vec2 }[] = [{ lo: from, hi: to, t1: tangentIn, t2: tangentOut }];
  const limit = maxError * maxError;
  while (stack.length > 0) {
    const { lo, hi, t1, t2 } = stack.pop()!;
    const p0 = points[lo]!;
    const p3 = points[hi]!;
    if (hi - lo < 2) {
      const d = dist(p0, p3) / 3;
      out.push([p0, { x: p0.x + t1.x * d, y: p0.y + t1.y * d }, { x: p3.x + t2.x * d, y: p3.y + t2.y * d }, p3]);
      continue;
    }
    let u: number[] = [0];
    for (let i = lo + 1; i <= hi; i++) u.push(u[u.length - 1]! + dist(points[i - 1]!, points[i]!));
    const total = u[u.length - 1]! || 1;
    u = u.map((v) => v / total);

    let curve = generateCubic(points, lo, hi, u, t1, t2);
    let split = (lo + hi) >> 1;
    let worst = Infinity;
    for (let attempt = 0; attempt < 6; attempt++) {
      worst = 0;
      for (let i = lo + 1; i < hi; i++) {
        const q = cubicAt(curve, u[i - lo]!);
        const p = points[i]!;
        const d = (q.x - p.x) * (q.x - p.x) + (q.y - p.y) * (q.y - p.y);
        if (d >= worst) {
          worst = d;
          split = i;
        }
      }
      // Re-parameterising helps only when the fit is already close.
      if (worst <= limit || worst > limit * 16) break;
      const c = curve;
      u = u.map((t, k) => refine(c, points[lo + k]!, t));
      curve = generateCubic(points, lo, hi, u, t1, t2);
    }
    if (worst <= limit) {
      out.push(curve);
      continue;
    }
    const before = points[split - 1]!;
    const after = points[split + 1]!;
    let centre = unit(before.x - after.x, before.y - after.y);
    if (centre.x === 0 && centre.y === 0) centre = unit(before.x - points[split]!.x, before.y - points[split]!.y);
    // Right half first: the stack hands them back in order.
    stack.push({ lo: split, hi, t1: { x: -centre.x, y: -centre.y }, t2 }, { lo, hi: split, t1, t2: centre });
  }
  return out;
}

/** Direction leaving points[i] towards `step`: the mean of the next `reach` points, so jitter at the very end doesn't steer it. */
function tangentAt(points: Vec2[], i: number, step: 1 | -1, last: number, reach: number): Vec2 {
  'worklet';
  const p = points[i]!;
  let x = 0;
  let y = 0;
  for (let k = 1; k <= reach; k++) {
    const j = i + step * k;
    if (step === 1 ? j > last : j < last) break;
    x += points[j]!.x - p.x;
    y += points[j]!.y - p.y;
  }
  return unit(x, y);
}

function node(x: number, y: number): PathNode {
  'worklet';
  return { x, y, inX: 0, inY: 0, outX: 0, outY: 0 };
}

export function cubicsToPath(cubics: Cubic[], closed: boolean): VectorPath {
  'worklet';
  const first = cubics[0];
  if (first === undefined) return { nodes: [], closed };
  const nodes: PathNode[] = [node(first[0].x, first[0].y)];
  for (const c of cubics) {
    const prev = nodes[nodes.length - 1]!;
    prev.outX = c[1].x - c[0].x;
    prev.outY = c[1].y - c[0].y;
    const next = node(c[3].x, c[3].y);
    next.inX = c[2].x - c[3].x;
    next.inY = c[2].y - c[3].y;
    nodes.push(next);
  }
  if (closed && nodes.length > 1) {
    const end = nodes.pop()!;
    nodes[0]!.inX = end.inX;
    nodes[0]!.inY = end.inY;
  }
  return { nodes, closed };
}

/** Smooth path straight through the points. */
export function catmullRomPath(points: Vec2[], closed: boolean, tension = 1): VectorPath {
  'worklet';
  const n = points.length;
  const nodes: PathNode[] = [];
  for (let i = 0; i < n; i++) {
    const p = points[i]!;
    const prev = i > 0 ? points[i - 1]! : closed ? points[n - 1]! : p;
    const next = i < n - 1 ? points[i + 1]! : closed ? points[0]! : p;
    const out = node(p.x, p.y);
    if (n > 2) {
      const dir = unit(next.x - prev.x, next.y - prev.y);
      const back = (dist(prev, p) / 3) * tension;
      const ahead = (dist(p, next) / 3) * tension;
      out.inX = -dir.x * back;
      out.inY = -dir.y * back;
      out.outX = dir.x * ahead;
      out.outY = dir.y * ahead;
    }
    nodes.push(out);
  }
  return { nodes, closed };
}

/** The whole freehand pipeline. null when the stroke is too short to mean anything. */
export function strokeToPath(raw: Vec2[], options: StrokeOptions): VectorPath | null {
  'worklet';
  const tolerance = Math.max(1e-3, options.tolerance);
  const closeDistance = options.closeDistance ?? 0;
  const points = raw.filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y));
  const drawn = strokeLength(points);
  if (points.length < 2 || drawn < tolerance * 2) return null;
  const head = points[0]!;
  const gap = dist(head, points[points.length - 1]!);
  const meets = closeDistance > 0 && drawn > closeDistance * 4 && gap <= closeDistance;
  const closed = meets || options.close === true;
  if (closed && !meets) points.push(head);
  const total = closed && !meets ? drawn + gap : drawn;

  const step = Math.max(tolerance * 0.75, total / 1500);
  let line = smooth(resample(points, step), 3);
  const first = line[0]!;
  const end = line[line.length - 1]!;
  if (line.length < 4) return catmullRomPath(rdp(line, tolerance), false);
  if (meets) {
    // Slide the end onto the start over the last stretch instead of adding a kink.
    const blend = Math.min(line.length - 1, Math.max(3, Math.round(line.length * 0.1)));
    const dx = first.x - end.x;
    const dy = first.y - end.y;
    line = line.map((p, i) => {
      const k = Math.max(0, i - (line.length - 1 - blend)) / blend;
      return { x: p.x + dx * k * k, y: p.y + dy * k * k };
    });
  }

  const last = line.length - 1;
  const reach = Math.max(3, Math.round((tolerance * 4) / step));
  const splits = [0, ...findCorners(line, tolerance * 1.5, reach), last];
  // A closed stroke without a corner at its seam should pass smoothly through it.
  const seam = closed ? unit(line[Math.min(last, reach)]!.x - line[Math.max(0, last - reach)]!.x, line[Math.min(last, reach)]!.y - line[Math.max(0, last - reach)]!.y) : null;
  const smoothSeam =
    closed && seam !== null && (seam.x !== 0 || seam.y !== 0) &&
    turnAt(line[Math.max(0, last - reach)]!, line[0]!, line[Math.min(last, reach)]!) < CORNER_DEGREES;

  const cubics: Cubic[] = [];
  for (let k = 0; k < splits.length - 1; k++) {
    const lo = splits[k]!;
    const hi = splits[k + 1]!;
    if (hi <= lo) continue;
    const t1 = lo === 0 && smoothSeam ? seam! : tangentAt(line, lo, 1, hi, reach);
    const t2 = hi === last && smoothSeam ? { x: -seam!.x, y: -seam!.y } : tangentAt(line, hi, -1, lo, reach);
    for (const c of fitCubics(line, lo, hi, t1, t2, tolerance)) cubics.push(c);
  }
  return cubicsToPath(cubics, closed);
}
