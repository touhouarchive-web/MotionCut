import { expect, it } from 'vitest';

import { segmentIndexAt } from '@/engine/propertyPath';

import { gapReason, segmentOrGap, timeInSegment } from './segments';

const track = (...times: number[]) => ({
  value: 0,
  keyframes: times.map((time, i) => ({ id: String(i), time, value: i, easing: { type: 'linear' as const } })),
});

it('writes at the playhead when it is in the segment, else in its middle', () => {
  const t = track(0, 1, 3);
  expect(timeInSegment(t, 0, 10, 10.25)).toBe(10.25);
  expect(timeInSegment(t, 1, 10, 10.25)).toBe(12);
  for (const index of [0, 1]) expect(segmentIndexAt(t, timeInSegment(t, index, 10, 99) - 10)).toBe(index);
});

it('says why there is nothing to edit', () => {
  const reason = (t: ReturnType<typeof track> | null, time: number) => gapReason(t, segmentOrGap(t, time));
  expect(reason(null, 0)).toBe('noKeyframes');
  expect(reason(track(), 0)).toBe('noKeyframes');
  expect(reason(track(1), 0)).toBe('oneKeyframe');
  expect(reason(track(1, 2), 0.5)).toBe('before');
  expect(reason(track(1, 2), 2.5)).toBe('after');
  expect(segmentOrGap(track(1, 2, 3), 2)).toBe(1);
});
