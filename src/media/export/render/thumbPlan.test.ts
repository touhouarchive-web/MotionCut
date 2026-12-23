import { describe, expect, it } from 'vitest';
import { nearestTime, planGrabs, thumbHeight } from './thumbPlan';

const phone = { syncTimes: Array.from({ length: 60 }, (_, i) => i), allSync: false, lastTime: 59.97 };
const opts = { tolerance: 0.25, maxGap: 1, maxCount: 8 };
const at = (runs: { at: number }[][]) => runs.map((r) => r.map((g) => g.at));

describe('planGrabs', () => {
  it('uses frames that are quick to decode when they are close enough', () => {
    expect(at(planGrabs([0, 4.1, 8.2, 12.9], phone, opts))).toEqual([[0], [4], [8], [13]]);
    expect(at(planGrabs([4.5], phone, opts))).toEqual([[4.5]]);
    expect(at(planGrabs([4.1], phone, { ...opts, tolerance: 0 }))).toEqual([[4.1]]);
  });

  it('plays on for thumbnails that are close together', () => {
    expect(at(planGrabs([1, 1.5, 2, 2.5], phone, { ...opts, tolerance: 0.05 }))).toEqual([[1, 1.5, 2, 2.5]]);
  });

  it('plays on when there is no start frame in between', () => {
    const sparse = { syncTimes: [0, 30], allSync: false, lastTime: 60 };
    expect(at(planGrabs([2, 10, 20, 31, 40], sparse, opts))).toEqual([[2, 10, 20], [31, 40]]);
  });

  it('keeps runs short and remembers what was asked for', () => {
    const times = Array.from({ length: 20 }, (_, i) => i * 0.5);
    const runs = planGrabs(times.slice().reverse(), phone, { ...opts, maxCount: 6 });
    expect(runs.map((r) => r.length)).toEqual([6, 6, 6, 2]);
    expect(runs.flat().map((g) => g.time)).toEqual(times);
  });

  it('never asks for a time outside the video', () => {
    expect(at(planGrabs([-1, 75], phone, { ...opts, tolerance: 0 }))).toEqual([[0], [59.97]]);
  });

  it('jumps freely when every frame can be decoded alone', () => {
    const intra = { syncTimes: [], allSync: true, lastTime: 100 };
    expect(at(planGrabs([0, 5, 5.5], intra, opts))).toEqual([[0], [5, 5.5]]);
  });
});

describe('sizes and neighbours', () => {
  it('rounds heights up to a few steps', () => {
    expect(thumbHeight(48, 2.625)).toBe(144);
    expect(thumbHeight(40, 2)).toBe(96);
    expect(thumbHeight(360, 3)).toBe(1080);
    expect(thumbHeight(5000, 3)).toBe(1080);
  });

  it('finds the closest known time', () => {
    expect(nearestTime([0, 1000, 5000], 2900)).toBe(1000);
    expect(nearestTime([], 5)).toBeNull();
  });
});
