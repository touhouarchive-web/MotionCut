/** Graph space <-> pixels for the curve editors. Worklets; helpers come before callers. */
import type { BezierTuple, Easing, Vec2 } from '@/engine/types';

export type Plot = { x: number; y: number; width: number; height: number };
export type YRange = { lo: number; hi: number };

/** Room above 1 and below 0 that is always visible, in graph units. */
export const ROOMY = 0.3;
export const TIGHT = 0.12;
const MARGIN = 0.12;
export const MIN_Y = -1;
export const MAX_Y = 2;

export function rangeFor(minY: number, maxY: number, rest: number): YRange {
  'worklet';
  return { lo: Math.min(-rest, minY - MARGIN), hi: Math.max(1 + rest, maxY + MARGIN) };
}

/** A curve never leaves the hull of its handles, so fitting the handles fits both. */
export function rangeForBezier(p: readonly number[], rest: number): YRange {
  'worklet';
  const y1 = p[1] ?? 0;
  const y2 = p[3] ?? 1;
  return rangeFor(Math.min(0, y1, y2), Math.max(1, y1, y2), rest);
}

export function rangeForSamples(samples: readonly Vec2[], rest: number): YRange {
  let lo = 0;
  let hi = 1;
  for (const s of samples) {
    if (s.y < lo) lo = s.y;
    if (s.y > hi) hi = s.y;
  }
  return rangeFor(lo, hi, rest);
}

export function toPlotX(plot: Plot, x: number): number {
  'worklet';
  return plot.x + x * plot.width;
}

export function toPlotY(plot: Plot, range: YRange, y: number): number {
  'worklet';
  return plot.y + ((range.hi - y) / (range.hi - range.lo)) * plot.height;
}

/** Linear drawn as a bezier whose handles can be grabbed: thirds of the diagonal. */
export const LINEAR_HANDLES: BezierTuple = [1 / 3, 1 / 3, 2 / 3, 2 / 3];

/** The bezier to show handles for, or null for shapes without handles. */
export function handlesOf(easing: Easing): BezierTuple | null {
  if (easing.type === 'bezier') return easing.p;
  return easing.type === 'linear' ? LINEAR_HANDLES : null;
}

function rounded(v: number): number {
  'worklet';
  return Math.round(v * 1000) / 1000;
}

export type HandleDrag = {
  /** Curve when the drag began. */
  from: readonly number[];
  /** 0 = the handle of the first keyframe, 1 = of the second. */
  handle: number;
  dx: number;
  dy: number;
  plot: Plot;
  /** Range when the drag began: a growing graph must not feed back into the value. */
  range: YRange;
};

/** The curve after dragging a handle by (dx, dy) px. Sticks to y = 0 and y = 1. */
export function dragHandle(drag: HandleDrag): BezierTuple {
  'worklet';
  const { from, handle, dx, dy, plot, range } = drag;
  const at = handle * 2;
  const perPx = (range.hi - range.lo) / Math.max(1, plot.height);
  const x = Math.min(1, Math.max(0, (from[at] ?? 0) + dx / Math.max(1, plot.width)));
  let y = Math.min(MAX_Y, Math.max(MIN_Y, (from[at + 1] ?? 0) - dy * perPx));
  const stick = 5 * perPx;
  if (Math.abs(y) < stick) y = 0;
  else if (Math.abs(y - 1) < stick) y = 1;
  const next: BezierTuple = [from[0] ?? 0, from[1] ?? 0, from[2] ?? 1, from[3] ?? 1];
  next[at] = rounded(x);
  next[at + 1] = rounded(y);
  return next;
}

/** Index of the nearest point, or -1 when none is within `reach`. */
export function nearestPoint(points: readonly Vec2[], x: number, y: number, reach: number): number {
  'worklet';
  let best = -1;
  let bestDistance = reach * reach;
  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    if (!p) continue;
    const d = (p.x - x) * (p.x - x) + (p.y - y) * (p.y - y);
    if (d < bestDistance) {
      best = i;
      bestDistance = d;
    }
  }
  return best;
}

/** Samples scaled into a w x h box, for icons. */
export function fitSamples(samples: readonly Vec2[], w: number, h: number, pad: number): Vec2[] {
  let lo = 0;
  let hi = 1;
  for (const s of samples) {
    if (s.y < lo) lo = s.y;
    if (s.y > hi) hi = s.y;
  }
  return samples.map((s) => ({
    x: pad + s.x * (w - pad * 2),
    y: pad + ((hi - s.y) / (hi - lo)) * (h - pad * 2),
  }));
}

/** Reads "0.42, 0, 0.58, 1", also inside cubic-bezier(...). Null unless there are exactly four numbers. */
export function parseBezier(text: string): BezierTuple | null {
  const numbers = (text.replace(/\u2212/g, '-').match(/[+-]?(?:\d+\.?\d*|\.\d+)/g) ?? []).map(Number);
  const [x1, y1, x2, y2] = numbers;
  if (numbers.length !== 4 || x1 === undefined || y1 === undefined || x2 === undefined || y2 === undefined) return null;
  const inX = (v: number) => Math.min(1, Math.max(0, v));
  const inY = (v: number) => Math.min(MAX_Y, Math.max(MIN_Y, v));
  return [inX(x1), inY(y1), inX(x2), inY(y2)];
}
