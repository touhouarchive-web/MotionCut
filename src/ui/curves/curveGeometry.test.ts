import { describe, expect, it } from 'vitest';

import { applyEasing, EASING_PRESETS, easingToSvgSamples } from '@/engine/bezierMath';

import type { Plot } from './curveGeometry';
import {
  dragHandle, fitSamples, handlesOf, LINEAR_HANDLES, MAX_Y, MIN_Y, nearestPoint, parseBezier, rangeForBezier,
  rangeForSamples, ROOMY, TIGHT, toPlotX, toPlotY,
} from './curveGeometry';

const plot: Plot = { x: 16, y: 8, width: 300, height: 160 };

describe('range', () => {
  it('shows every preset completely', () => {
    for (const rest of [ROOMY, TIGHT]) for (const { easing, id } of EASING_PRESETS) {
      const range = easing.type === 'bezier' ? rangeForBezier(easing.p, rest) : rangeForSamples(easingToSvgSamples(easing, 160), rest);
      for (let t = 0; t <= 1; t += 0.01) {
        const y = toPlotY(plot, range, applyEasing(easing, t));
        expect(y, id).toBeGreaterThanOrEqual(plot.y);
        expect(y, id).toBeLessThanOrEqual(plot.y + plot.height);
      }
    }
  });
  it('keeps the same frame for ordinary curves', () => {
    expect(rangeForBezier([0.42, 0, 0.58, 1], TIGHT)).toEqual(rangeForBezier([0, 0, 1, 1], TIGHT));
  });
});

it('draws linear as a bezier that really is linear', () => {
  const p = handlesOf({ type: 'linear' });
  expect(p).toEqual(LINEAR_HANDLES);
  for (const t of [0.1, 0.37, 0.8]) expect(applyEasing({ type: 'bezier', p: LINEAR_HANDLES }, t)).toBeCloseTo(t, 6);
  expect(handlesOf({ type: 'hold' })).toBeNull();
});

describe('dragHandle', () => {
  const range = rangeForBezier([0.42, 0, 0.58, 1], ROOMY);
  const drag = (handle: number, dx: number, dy: number) =>
    dragHandle({ from: [0.42, 0.2, 0.58, 0.8], handle, dx, dy, plot, range });

  it('follows the finger exactly in graph space', () => {
    const p = drag(0, 30, -16);
    expect(toPlotX(plot, p[0])).toBeCloseTo(toPlotX(plot, 0.42) + 30, 0);
    expect(toPlotY(plot, range, p[1])).toBeCloseTo(toPlotY(plot, range, 0.2) - 16, 0);
    expect(p.slice(2)).toEqual([0.58, 0.8]);
  });
  it('clamps x to 0..1 and leaves room for overshoot in y', () => {
    expect(drag(1, 9999, -9999).slice(2)).toEqual([1, MAX_Y]);
    expect(drag(1, -9999, 9999).slice(2)).toEqual([0, MIN_Y]);
  });
  it('sticks to 0 and 1', () => {
    const perPx = (range.hi - range.lo) / plot.height;
    expect(drag(0, 0, (0.2 - 0.02) / perPx)[1]).toBe(0);
    expect(drag(1, 0, (0.8 - 1.03) / perPx)[3]).toBe(1);
  });
});

it('grabs the nearest handle, and none when the touch is far away', () => {
  const points = [{ x: 0, y: 0 }, { x: 100, y: 0 }];
  expect(nearestPoint(points, 60, 10, 52)).toBe(1);
  expect(nearestPoint(points, 20, 10, 52)).toBe(0);
  expect(nearestPoint(points, 50, 90, 52)).toBe(-1);
});

it('fits icons into their box, overshoot included', () => {
  const overshoot = EASING_PRESETS.find((p) => p.id === 'overshootInOut')!.easing;
  for (const s of fitSamples(easingToSvgSamples(overshoot, 40), 40, 28, 3)) {
    expect(s.x).toBeGreaterThanOrEqual(3 - 1e-9);
    expect(s.x).toBeLessThanOrEqual(37 + 1e-9);
    expect(s.y).toBeGreaterThanOrEqual(3 - 1e-9);
    expect(s.y).toBeLessThanOrEqual(25 + 1e-9);
  }
});

it('reads typed curves, and refuses anything else', () => {
  expect(parseBezier('0.42, 0, 0.58, 1')).toEqual([0.42, 0, 0.58, 1]);
  expect(parseBezier('cubic-bezier(.68,-0.6,.32,1.6)')).toEqual([0.68, -0.6, 0.32, 1.6]);
  expect(parseBezier('2 -9 -1 9')).toEqual([1, MIN_Y, 0, MAX_Y]);
  for (const text of ['', '1, 2, 3', '1 2 3 4 5', 'ease in']) expect(parseBezier(text)).toBeNull();
});
