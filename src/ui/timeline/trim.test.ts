import { describe, expect, it } from 'vitest';

import type { Layer, Speed } from '@/engine/types';

import { trimLimits } from './trim';

const clip = (more: object) =>
  ({
    type: 'video', start: 10, duration: 4, sourceIn: 2, sourceOut: 6, reversed: false,
    speed: { mode: 'constant', rate: 1 } satisfies Speed, ...more,
  }) as unknown as Layer;
const around = { assetDuration: 9, fps: 30, magnetic: false, previousEnd: 0, nextStart: Infinity };

describe('trimLimits', () => {
  it('stops at the ends of the media', () => {
    const l = trimLimits(clip({}), around);
    expect(l.start.min).toBeCloseTo(8);
    expect(l.end.max).toBeCloseTo(17);
    expect(l.start.max).toBeCloseTo(14 - 1 / 30);
    expect(l.end.min).toBeCloseTo(10 + 1 / 30);
  });

  it('counts in timeline time when the speed is not 1x', () => {
    const l = trimLimits(clip({ speed: { mode: 'constant', rate: 2 }, duration: 2 }), around);
    expect(l.start.min).toBeCloseTo(9);
    expect(l.end.max).toBeCloseTo(12 + 1.5);
  });

  it('swaps the spare ends of a reversed clip', () => {
    const l = trimLimits(clip({ reversed: true }), around);
    expect(l.start.min).toBeCloseTo(10 - 3);
    expect(l.end.max).toBeCloseTo(14 + 2);
  });

  it('works with speed curves', () => {
    const speed: Speed = { mode: 'curve', preset: null, points: [{ x: 0, rate: 1 }, { x: 1, rate: 1 }] };
    const l = trimLimits(clip({ speed }), around);
    expect(l.start.min).toBeCloseTo(8);
    expect(l.end.max).toBeCloseTo(17);
  });

  it('stops at neighbours, except on a magnetic track', () => {
    const between = { ...around, previousEnd: 9.5, nextStart: 15 };
    expect(trimLimits(clip({}), between).start.min).toBe(9.5);
    expect(trimLimits(clip({}), between).end.max).toBe(15);
    const magnetic = trimLimits(clip({ start: 0 }), { ...between, magnetic: true });
    expect(magnetic.start.min).toBeCloseTo(-2);
    expect(magnetic.end.max).toBeCloseTo(7);
  });

  it('never starts a free clip before 0', () => {
    expect(trimLimits(clip({ type: 'image', start: 1 }), around).start.min).toBe(0);
    expect(trimLimits(clip({ type: 'image' }), around).end.max).toBe(Infinity);
  });

  it('ends on a whole frame when the media does not', () => {
    const l = trimLimits(clip({}), { ...around, assetDuration: 9.02 });
    expect(l.end.max * 30).toBeCloseTo(Math.round(l.end.max * 30));
    expect(l.end.max).toBeLessThanOrEqual(17.02);
  });

  it('never forces an edge to move', () => {
    // A clip that already ends between two frames, at the very end of its media.
    const l = trimLimits(clip({ sourceOut: 6.015, duration: 4.015 }), { ...around, assetDuration: 6.015 });
    expect(l.end.max).toBeCloseTo(14.015);
  });

  it('lets a group start later in its contents, not earlier than their beginning', () => {
    expect(trimLimits(clip({ type: 'group', compOffset: 1.5 }), around).start.min).toBeCloseTo(8.5);
  });
});
