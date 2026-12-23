import { expect, it } from 'vitest';

import { neighbourKeyframes } from './keyframeTimes';

const track = (...times: number[]) => ({
  keyframes: times.map((time, i) => ({ id: String(i), time, value: 0, easing: { type: 'linear' as const } })),
});

it('finds the nearest keyframes on every track, in composition time', () => {
  const tracks = [track(0, 2), track(0.5, 1.4)];
  expect(neighbourKeyframes(tracks, 10, 11, 30)).toEqual({ previous: 10.5, next: 11.4 });
});

it('ignores the one under the playhead, and reports the ends', () => {
  expect(neighbourKeyframes([track(0, 1)], 0, 1.005, 30)).toEqual({ previous: 0, next: null });
  expect(neighbourKeyframes([track(0, 1)], 0, 0, 30)).toEqual({ previous: null, next: 1 });
  expect(neighbourKeyframes([], 0, 0, 30)).toEqual({ previous: null, next: null });
});
