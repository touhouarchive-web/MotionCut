import { describe, expect, it } from 'vitest';

import { FPS_OPTIONS } from '../home/newProjectOptions';
import { formatBytes, FRAME_RATES, nearest, timeLeft } from './exportMath';

describe('formatBytes', () => {
  it('picks a readable unit', () => {
    expect(formatBytes(0)).toBe('1 KB');
    expect(formatBytes(640_000)).toBe('640 KB');
    expect(formatBytes(4_240_000)).toBe('4.2 MB');
    expect(formatBytes(18_400_000)).toBe('18 MB');
    expect(formatBytes(1_240_000_000)).toBe('1.2 GB');
  });
});

describe('timeLeft', () => {
  it('stays quiet until the pace is known', () => {
    expect(timeLeft(0.01, 10_000)).toBeNull();
    expect(timeLeft(0.5, 1_000)).toBeNull();
    expect(timeLeft(1, 60_000)).toBeNull();
  });
  it('rounds to what is honest', () => {
    expect(timeLeft(0.9, 30_000)).toBe('A few seconds left');
    expect(timeLeft(0.5, 28_000)).toBe('About 30 s left');
    expect(timeLeft(0.5, 58_000)).toBe('About 1 min left');
    expect(timeLeft(0.25, 60_000)).toBe('About 3 min left');
  });
});

describe('frame rate', () => {
  it('starts on the project’s own rate, whichever a project can be made with', () => {
    for (const fps of FPS_OPTIONS) expect(nearest(FRAME_RATES, fps)).toBe(String(fps));
    expect(nearest(FRAME_RATES, 29.97)).toBe('30');
    expect(nearest(FRAME_RATES, 120)).toBe('60');
  });
});
