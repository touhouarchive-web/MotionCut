import { describe, expect, it } from 'vitest';

import { retimedDuration } from '@/engine/timeMap';

import {
  canAddPoint, flatPoints, innerPointNear, insertPoint, MIN_POINT_GAP, movePoint, RATE_LINES, rateToY, roundRate, yToRate,
} from './speedGeometry';

const plot = { x: 34, y: 14, width: 300, height: 160 };
const points = [{ x: 0, rate: 1 }, { x: 0.4, rate: 3 }, { x: 0.6, rate: 0.5 }, { x: 1, rate: 1 }];

describe('log scale', () => {
  it('puts 10x on top, 1x in the middle and 0.1x at the bottom', () => {
    expect(rateToY(plot, 10)).toBeCloseTo(plot.y);
    expect(rateToY(plot, 1)).toBeCloseTo(plot.y + plot.height / 2);
    expect(rateToY(plot, 0.1)).toBeCloseTo(plot.y + plot.height);
  });
  it('round-trips and clamps', () => {
    for (const r of RATE_LINES) expect(yToRate(plot, rateToY(plot, r))).toBeCloseTo(r, 9);
    expect(yToRate(plot, -500)).toBe(10);
    expect(yToRate(plot, 5000)).toBeCloseTo(0.1);
  });
  it('rounds to readable rates inside the range', () => {
    expect(roundRate(0.333)).toBe(0.33);
    expect(roundRate(2.97)).toBe(2.95);
    expect(roundRate(9.99)).toBe(10);
    expect(roundRate(0.1)).toBe(0.1);
  });
});

describe('editing points', () => {
  it('keeps the ends in place and points in order', () => {
    expect(movePoint(points, 0, 0.3, 2)[0]).toEqual({ x: 0, rate: 2 });
    expect(movePoint(points, 3, 0.3, 2)[3]).toEqual({ x: 1, rate: 2 });
    expect(movePoint(points, 1, 0.9, 3)[1]?.x).toBeCloseTo(0.6 - MIN_POINT_GAP);
    expect(movePoint(points, 2, 0, 3)[2]?.x).toBeCloseTo(0.4 + MIN_POINT_GAP);
  });
  it('does not touch the array it was given', () => {
    const before = JSON.stringify(points);
    movePoint(points, 1, 0.5, 9);
    insertPoint(points, { x: 0.5, rate: 1 });
    expect(JSON.stringify(points)).toBe(before);
  });
  it('adds in order, only where there is room', () => {
    expect(insertPoint(points, { x: 0.5, rate: 1 }).map((p) => p.x)).toEqual([0, 0.4, 0.5, 0.6, 1]);
    expect(canAddPoint(points, 0.5)).toBe(true);
    expect(canAddPoint(points, 0.41)).toBe(false);
    expect(canAddPoint(points, 0)).toBe(false);
    expect(canAddPoint(points, -1)).toBe(false);
  });
  it('never offers the ends for removal', () => {
    expect(innerPointNear(points, 0.01)).toBe(-1);
    expect(innerPointNear(points, 1)).toBe(-1);
    expect(innerPointNear(points, 0.41)).toBe(1);
    expect(innerPointNear(points, -1)).toBe(-1);
  });
  it('starts a ramp from the current constant speed without changing the length', () => {
    expect(retimedDuration(8, { mode: 'curve', preset: null, points: flatPoints(2) })).toBeCloseTo(4, 9);
  });
});
