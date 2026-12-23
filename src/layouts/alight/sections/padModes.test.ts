import { describe, expect, it } from 'vitest';

import { composeTransform, type TransformValues } from '@/engine/matrix';

import { CAMERA_MODES, dialTurn, fromShown, modePaths, PAD_MODES, shownText, swipe, toShown } from './padModes';

const base: TransformValues = {
  x: 0, y: 0, z: 0, scaleX: 1, scaleY: 2, rotation: 30, rotationX: 0, rotationY: 0, anchorX: 0, anchorY: 0, skewX: 0, skewY: 0, opacity: 1,
};
const canvas = { width: 1080, height: 1920 };

describe('move & transform', () => {
  it('counts positions from the top-left corner, like the readouts of the original', () => {
    expect(shownText(toShown('x', 0, canvas))).toBe('540.00');
    expect(shownText(toShown('y', 0, canvas))).toBe('960.00');
    expect(fromShown('x', 540, canvas)).toBe(0);
    expect(shownText(toShown('scaleX', 1, canvas))).toBe('100.00');
    for (const key of ['x', 'y', 'z', 'scaleX', 'rotation', 'skewY', 'anchorX'] as const) {
      expect(fromShown(key, toShown(key, 3.25, canvas), canvas)).toBeCloseTo(3.25);
    }
    expect(shownText(-0.001)).toBe('0.00');
    expect(fromShown('skewX', 120, canvas)).toBe(85);
  });

  it('moves slower than the finger', () => {
    const moved = swipe('move', 0, base, 100, -40, 4, true);
    expect(moved.x).toBeGreaterThan(0);
    expect(moved.x).toBeLessThan(400);
    expect(moved.y).toBeLessThan(0);
    expect(swipe('move', 1, base, 0, -50, 4, true).z).toBeGreaterThan(0);
  });

  it('keeps proportions while linked, and mirrored layers mirrored', () => {
    const linked = swipe('scale', 0, base, 130, 0, 4, true);
    expect(linked.scaleX).toBeCloseTo(2);
    expect(linked.scaleY).toBeCloseTo(4);
    const free = swipe('scale', 0, { ...base, scaleX: -1 }, 130, 0, 4, false);
    expect(free.scaleX).toBeCloseTo(-2);
    expect(free.scaleY).toBeCloseTo(2);
  });

  it('shrinks a layer to nothing and grows it back from there', () => {
    const gone = swipe('scale', 0, { ...base, scaleX: 1, scaleY: 1 }, -240, 0, 4, true);
    expect(gone).toEqual({ scaleX: 0, scaleY: 0 });
    const back = swipe('scale', 0, { ...base, scaleX: 0, scaleY: 0 }, 130 / Math.LN2, 0, 4, true);
    expect(back.scaleX).toBeCloseTo(1);
    expect(back.scaleY).toBeCloseTo(1);
    const there = swipe('scale', 0, { ...base, scaleX: 0.4, scaleY: 0.4 }, 200, 0, 4, true);
    expect(swipe('scale', 0, { ...base, ...there }, -200, 0, 4, true).scaleX).toBeCloseTo(0.4);
  });

  it('moves the pivot without moving the picture', () => {
    const turned = { ...base, x: 40, y: -20, skewX: 10 };
    const change = swipe('pivot', 0, turned, 60, 25, 4, true);
    expect(change.anchorX).toBeGreaterThan(0);
    const before = composeTransform(turned);
    const after = composeTransform({ ...turned, ...change });
    after.forEach((v, i) => expect(v).toBeCloseTo(before[i]!, 6));
  });

  it('turns across the seam of the dial without a jump', () => {
    const rad = (d: number) => (d * Math.PI) / 180;
    expect(dialTurn(350, rad(170), rad(-170))).toBeCloseTo(370);
    expect(dialTurn(0, rad(-170), rad(170))).toBeCloseTo(-20);
  });

  it('gives the rail every property of a mode, and a camera only what it has', () => {
    expect(modePaths(PAD_MODES[0]!)).toEqual(['transform.x', 'transform.y', 'transform.z']);
    expect(PAD_MODES.map((m) => m.id)).toEqual(['move', 'rotate', 'scale', 'skew', 'pivot']);
    expect(CAMERA_MODES.map((m) => m.id)).toEqual(['move', 'rotate']);
    for (const mode of PAD_MODES) {
      expect(mode.hints).toHaveLength(mode.groups.length);
      expect(Object.keys(mode.rest).sort()).toEqual(mode.groups.flat().map((b) => b.key).sort());
    }
  });
});
