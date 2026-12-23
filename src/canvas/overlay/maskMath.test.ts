import { describe, expect, it } from 'vitest';

import { invert3, project, unproject, type Mat3 } from './homography';
import { dragMaskHandle, insideMask, maskBox, maskHandles, maskPlane, toMaskSpace, type MaskHandleId, type MaskValues } from './maskMath';

const view = { width: 400, height: 400 };
const layer: Mat3 = [0.4, 0, 200, 0, 0.4, 200, 0, 0, 1];
const base: MaskValues = { x: 40, y: -20, width: 400, height: 300, rotation: 30, cornerRadius: 20, feather: 0 };
const plane = maskPlane(layer, base);
const handles = maskHandles('rectangle', base, maskBox('rectangle', base, null), (x, y) => project(plane, x, y), view);
const at = (id: MaskHandleId) => handles.find((h) => h.id === id)!;

/** Finger on the screen → mask space of `base`, as the gesture code does it. */
const local = (x: number, y: number) => toMaskSpace(base, unproject(invert3(layer), { x, y })!);

describe('mask handles', () => {
  it('goes to mask space and back', () => {
    const p = project(plane, 37, -81);
    const back = local(p.x, p.y);
    expect(back.x).toBeCloseTo(37);
    expect(back.y).toBeCloseTo(-81);
  });

  it.each(['t', 'r', 'b', 'l', 'tl', 'br'] as const)('the %s handle follows the finger outwards', (id) => {
    const h = at(id);
    const centre = project(plane, 0, 0);
    // 25% further from the centre, straight out.
    const finger = { x: centre.x + (h.x - centre.x) * 1.25, y: centre.y + (h.y - centre.y) * 1.25 };
    const next = dragMaskHandle(id, base, local(h.x, h.y), local(finger.x, finger.y));
    const map = maskPlane(layer, next);
    const moved = maskHandles('rectangle', next, maskBox('rectangle', next, null), (x, y) => project(map, x, y), view).find((k) => k.id === id)!;
    expect(moved.x).toBeCloseTo(finger.x, 3);
    expect(moved.y).toBeCloseTo(finger.y, 3);
    expect(next.x).toBe(base.x);
  });

  it('feathers outwards and never below zero', () => {
    expect(dragMaskHandle('feather', base, { x: 0, y: 0 }, { x: 5, y: -60 }).feather).toBe(60);
    expect(dragMaskHandle('feather', base, { x: 0, y: 0 }, { x: 0, y: 60 }).feather).toBe(0);
  });

  it('limits the corner radius to half the short side', () => {
    expect(dragMaskHandle('radius', base, { x: 0, y: 0 }, { x: 900, y: 900 }).cornerRadius).toBe(150);
    expect(dragMaskHandle('radius', base, { x: 0, y: 0 }, { x: -90, y: -90 }).cornerRadius).toBe(0);
  });

  it('never collapses', () => {
    expect(dragMaskHandle('r', base, { x: 0, y: 0 }, { x: -9000, y: 0 }).width).toBeGreaterThan(0);
    expect(dragMaskHandle('tl', base, { x: 0, y: 0 }, { x: 9000, y: 9000 }).height).toBeGreaterThan(0);
  });

  it('offers only the handles a kind has', () => {
    const ids = (kind: 'linear' | 'mirror' | 'ellipse') =>
      maskHandles(kind, base, maskBox(kind, base, null), (x, y) => project(plane, x, y), view).map((h) => h.id).sort();
    expect(ids('linear')).toEqual(['feather', 'rotate']);
    expect(ids('mirror')).toEqual(['b', 'feather', 'rotate', 't']);
    expect(ids('ellipse')).not.toContain('radius');
  });

  it('keeps every outer handle inside the view, apart from each other', () => {
    const huge = { ...base, width: 5000, height: 5000, feather: 900 };
    const map = maskPlane(layer, huge);
    const hs = maskHandles('rectangle', huge, maskBox('rectangle', huge, null), (x, y) => project(map, x, y), view);
    const r = hs.find((h) => h.id === 'rotate')!;
    const f = hs.find((h) => h.id === 'feather')!;
    for (const h of [r, f]) {
      expect(h.x).toBeGreaterThanOrEqual(20);
      expect(h.y).toBeLessThanOrEqual(380);
    }
    expect(Math.hypot(r.x - f.x, r.y - f.y)).toBeGreaterThanOrEqual(44);
  });

  it('knows its inside', () => {
    expect(insideMask('rectangle', base, maskBox('rectangle', base, null), { x: 40, y: -20 })).toBe(true);
    expect(insideMask('rectangle', base, maskBox('rectangle', base, null), { x: 400, y: -20 })).toBe(false);
    expect(insideMask('mirror', { ...base, rotation: 0 }, maskBox('mirror', base, null), { x: 4000, y: 0 })).toBe(true);
  });
});
