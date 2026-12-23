import { describe, expect, it } from 'vitest';

import { loopAround } from './loopAround';

describe('loopAround', () => {
  it('starts a little before the playhead', () => {
    expect(loopAround(5, { start: 0, duration: 20 }, 20)).toEqual({ from: 4.7, to: 6.7 });
  });
  it('stays inside the clip and the project', () => {
    expect(loopAround(3, { start: 3, duration: 3 }, 20)).toEqual({ from: 3, to: 5 });
    const { from, to } = loopAround(9.9, { start: 4, duration: 6 }, 10);
    expect(to).toBeCloseTo(9.92);
    expect(to - from).toBeCloseTo(2);
    expect(loopAround(1, { start: 0.5, duration: 0.8 }, 10)).toEqual({ from: 0.5, to: 1.3 });
  });
  it('goes to the clip when the playhead is elsewhere', () => {
    expect(loopAround(0, { start: 6, duration: 4 }, 20)).toEqual({ from: 6, to: 8 });
  });
});
