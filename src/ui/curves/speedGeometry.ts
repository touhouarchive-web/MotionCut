/** Speed graph: rate on a log scale, 0.1x at the bottom and 10x at the top. Worklets. */
import type { SpeedPoint } from '@/engine/types';

import type { Plot } from './curveGeometry';

export const MIN_GRAPH_RATE = 0.1;
export const MAX_GRAPH_RATE = 10;
export const RATE_LINES = [10, 5, 2, 1, 0.5, 0.2, 0.1] as const;
/** Points stay at least this far apart, as a fraction of the clip. */
export const MIN_POINT_GAP = 0.02;

export function rateToY(plot: Plot, rate: number): number {
  'worklet';
  const r = Math.min(MAX_GRAPH_RATE, Math.max(MIN_GRAPH_RATE, rate));
  return plot.y + (0.5 - Math.log10(r) / 2) * plot.height;
}

export function yToRate(plot: Plot, y: number): number {
  'worklet';
  const f = Math.min(1, Math.max(0, (y - plot.y) / Math.max(1, plot.height)));
  return Math.pow(10, 1 - 2 * f);
}

/** Two digits are enough to read, and keep the project file short. */
export function roundRate(rate: number): number {
  'worklet';
  const step = rate < 1 ? 0.01 : 0.05;
  return Math.round(Math.round(rate / step) * step * 1000) / 1000;
}

/** Moves one point. The ends keep their x, and points can't pass each other. */
export function movePoint(points: readonly SpeedPoint[], index: number, x: number, rate: number): SpeedPoint[] {
  'worklet';
  const last = points.length - 1;
  const next: SpeedPoint[] = [];
  for (let i = 0; i <= last; i++) {
    const p = points[i];
    if (!p) continue;
    if (i !== index) {
      next.push(p);
      continue;
    }
    const lo = (points[i - 1]?.x ?? 0) + MIN_POINT_GAP;
    const hi = (points[i + 1]?.x ?? 1) - MIN_POINT_GAP;
    const px = i === 0 ? 0 : i === last ? 1 : Math.min(hi, Math.max(lo, x));
    next.push({ x: Math.round(px * 1e4) / 1e4, rate: Math.min(MAX_GRAPH_RATE, Math.max(MIN_GRAPH_RATE, rate)) });
  }
  return next;
}

/** Index of an inner point close to x, or -1. The two ends can't be removed. */
export function innerPointNear(points: readonly SpeedPoint[], x: number, reach = 0.03): number {
  'worklet';
  let best = -1;
  let distance = reach;
  for (let i = 1; i < points.length - 1; i++) {
    const p = points[i];
    if (!p) continue;
    const d = Math.abs(p.x - x);
    if (d <= distance) {
      best = i;
      distance = d;
    }
  }
  return best;
}

/** True when there's room for a new point at x. */
export function canAddPoint(points: readonly SpeedPoint[], x: number): boolean {
  if (!(x > MIN_POINT_GAP && x < 1 - MIN_POINT_GAP)) return false;
  return points.every((p) => Math.abs(p.x - x) >= MIN_POINT_GAP);
}

export function insertPoint(points: readonly SpeedPoint[], point: SpeedPoint): SpeedPoint[] {
  return [...points, point].sort((a, b) => a.x - b.x);
}

/** A flat line at `rate`, to start a ramp from. */
export function flatPoints(rate: number): SpeedPoint[] {
  const r = Math.min(MAX_GRAPH_RATE, Math.max(MIN_GRAPH_RATE, rate));
  return [0, 0.25, 0.5, 0.75, 1].map((x) => ({ x, rate: r }));
}
