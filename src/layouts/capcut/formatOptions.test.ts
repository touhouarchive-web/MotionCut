import { describe, expect, it } from 'vitest';

import { formatLabel, resized, resolutionLabel } from './formatOptions';

describe('canvas format', () => {
  it('names a format by its short side and frame rate', () => {
    expect(formatLabel(1080, 1920, 60)).toBe('1080p · 60');
    expect(formatLabel(3840, 2160, 23.976)).toBe('4K · 23.98');
    expect(resolutionLabel(864, 1080)).toBe('864p');
  });
  it('changes resolution without changing the shape', () => {
    expect(resized(1080, 1920, 2160)).toEqual({ width: 2160, height: 3840 });
    expect(resized(2520, 1080, 720)).toEqual({ width: 1680, height: 720 });
    const odd = resized(1350, 1080, 720);
    expect(odd.width % 2).toBe(0);
    expect(odd.width / odd.height).toBeCloseTo(1.25, 2);
  });
});
