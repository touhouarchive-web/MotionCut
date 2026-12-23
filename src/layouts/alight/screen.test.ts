import { describe, expect, it } from 'vitest';

import { screenState, zones } from './screen';

describe('zones', () => {
  it.each([600, 640, 720, 754, 796, 850, 915])('fill a height of %i exactly', (height) => {
    const z = zones(height);
    expect(z.top + z.canvas + z.transport + z.timeline).toBe(height);
    expect(z.solo + z.panel).toBe(z.timeline);
    expect(z.panel).toBeGreaterThanOrEqual(160);
  });

  it('match the measured proportions on the reference phone', () => {
    // 1080x2388 px at 2.755 px per dp, 2228 px of it between the system bars.
    const height = 2228 / 2.755;
    const z = zones(height);
    const share = (v: number) => v / height;
    expect(share(z.top)).toBeCloseTo(116 / 2228, 2);
    expect(share(z.canvas)).toBeCloseTo(1215 / 2228, 2);
    expect(share(z.transport)).toBeCloseTo(127 / 2228, 2);
    expect(share(z.timeline)).toBeCloseTo(770 / 2228, 2);
    expect(Math.abs(z.solo - 220 / 2.755)).toBeLessThan(4);
  });
});

describe('screen states', () => {
  const base = { selected: 1, picking: false, section: false, curve: false, drawing: false };

  it('follow the selection', () => {
    expect(screenState({ ...base, selected: 0 })).toBe('all');
    expect(screenState(base)).toBe('layer');
    expect(screenState({ ...base, section: true })).toBe('section');
    expect(screenState({ ...base, section: true, curve: true })).toBe('curve');
    expect(screenState({ ...base, selected: 3 })).toBe('pick');
    expect(screenState({ ...base, picking: true })).toBe('pick');
  });

  it('never show a panel without a layer, or over a drawing in progress', () => {
    expect(screenState({ ...base, selected: 0, section: true, curve: true })).toBe('all');
    expect(screenState({ ...base, drawing: true })).toBe('all');
    expect(screenState({ ...base, drawing: true, section: true })).toBe('section');
  });
});
