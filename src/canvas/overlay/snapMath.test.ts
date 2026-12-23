import { describe, expect, it } from 'vitest';

import { guideKey, snapBox, snapLines, snapRotation } from './snapMath';

const comp = { width: 1000, height: 500 };
const box = (left: number, top: number, w = 100, h = 50) => ({ left, top, right: left + w, bottom: top + h });

describe('snapping', () => {
  it('pulls the centre onto the composition centre', () => {
    const r = snapBox(box(455, 100), snapLines(comp, []), 10);
    expect(r.dx).toBeCloseTo(-5);
    expect(r.dy).toBe(0);
    expect(r.guides).toEqual([{ axis: 'x', pos: 500, from: 0, to: 500, kind: 'comp' }]);
  });

  it('pulls edges onto composition edges', () => {
    const r = snapBox(box(-6, 453), snapLines(comp, []), 10);
    expect(r.dx).toBeCloseTo(6);
    expect(r.dy).toBeCloseTo(-3);
  });

  it('aligns with another layer and draws the guide across both', () => {
    const r = snapBox(box(204, 300), snapLines(comp, [box(200, 40, 60, 60)]), 10);
    expect(r.dx).toBeCloseTo(-4);
    const g = r.guides[0]!;
    expect(g).toMatchObject({ axis: 'x', pos: 200, kind: 'layer', from: 40, to: 350 });
  });

  it('prefers the composition when both are equally close', () => {
    const r = snapBox(box(450, 100), snapLines(comp, [box(500, 0, 10, 10)]), 10);
    expect(r.guides[0]?.kind).toBe('comp');
  });

  it('leaves far layers alone', () => {
    const r = snapBox(box(300, 120), snapLines(comp, []), 10);
    expect(r).toEqual({ dx: 0, dy: 0, guides: [] });
    expect(guideKey(r.guides)).toBe('');
  });

  it('snaps to quarter turns, on any lap', () => {
    expect(snapRotation(2)).toEqual({ value: 0, snapped: true });
    expect(snapRotation(-91.5)).toEqual({ value: -90, snapped: true });
    expect(snapRotation(449)).toEqual({ value: 450, snapped: true });
    expect(snapRotation(45)).toEqual({ value: 45, snapped: false });
  });
});
