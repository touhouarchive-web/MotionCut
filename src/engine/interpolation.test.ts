import { describe, expect, it } from 'vitest';
import { cubicBezier } from './bezierMath';
import { formatColor, keyframeIndexAt, lerpColor, parseColor, sampleAny, sampleColor, sampleNumber } from './interpolation';
import type { Animatable, Easing, Keyframe } from './types';

const kf = <T extends number | string>(time: number, value: T, easing: Easing = { type: 'linear' }): Keyframe<T> => ({
  id: `k${time}`,
  time,
  value,
  easing,
});

describe('sampleNumber', () => {
  it('uses the static value without keyframes, and holds outside them', () => {
    expect(sampleNumber({ value: 7, keyframes: [] }, 3)).toBe(7);
    expect(sampleNumber({ value: 7, keyframes: [kf(1, 5)] }, 3)).toBe(5);
    const a: Animatable = { value: 0, keyframes: [kf(1, 10), kf(2, 20)] };
    expect(sampleNumber(a, -5)).toBe(10);
    expect(sampleNumber(a, 1)).toBe(10);
    expect(sampleNumber(a, 1.5)).toBe(15);
    expect(sampleNumber(a, 2)).toBe(20);
    expect(sampleNumber(a, 99)).toBe(20);
  });

  it('finds the right segment among many and hits every keyframe exactly', () => {
    const keyframes = Array.from({ length: 101 }, (_, i) => kf(i * 0.1, i * i));
    const a: Animatable = { value: 0, keyframes };
    for (const k of keyframes) expect(sampleNumber(a, k.time)).toBe(k.value);
    for (let i = 0; i < 1000; i++) {
      const t = i / 100;
      const seg = keyframes.filter((k) => k.time <= t).length - 1;
      expect(keyframeIndexAt(keyframes, t)).toBe(seg);
    }
  });

  it('eases with the easing of the segment start, and keeps full turns', () => {
    const p: [number, number, number, number] = [0.42, 0, 0.58, 1];
    const a: Animatable = { value: 0, keyframes: [kf(0, 0, { type: 'bezier', p }), kf(2, 720)] };
    expect(sampleNumber(a, 0.5)).toBeCloseTo(720 * cubicBezier(p, 0.25), 9);
    const hold: Animatable = { value: 0, keyframes: [kf(0, 1, { type: 'hold' }), kf(1, 9)] };
    expect(sampleNumber(hold, 0.999)).toBe(1);
    expect(sampleNumber(hold, 1)).toBe(9);
  });

  it('copes with two keyframes at the same time', () => {
    const a: Animatable = { value: 0, keyframes: [kf(0, 0), kf(1, 1), kf(1, 5), kf(2, 6)] };
    expect(sampleNumber(a, 1)).toBe(5);
    expect(sampleNumber(a, 0.5)).toBe(0.5);
    expect(sampleNumber(a, 1.5)).toBe(5.5);
  });
});

const luma = (hex: string) => {
  const [r, g, b] = parseColor(hex);
  const lin = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
};

describe('colours', () => {
  it('parses and formats hex', () => {
    expect(parseColor('#FF0080')).toEqual([1, 0, 128 / 255, 1]);
    expect(parseColor('#ff008040')[3]).toBeCloseTo(64 / 255);
    expect(parseColor('#F08')).toEqual([1, 0, 8 / 15, 1]);
    expect(parseColor('transparent')).toEqual([0, 0, 0, 0]);
    expect(formatColor(1, 0, 128 / 255, 1)).toBe('#FF0080');
    expect(formatColor(1.4, -1, 0, 0.5)).toBe('#FF000080');
    for (const c of ['#000000', '#123456', '#ABCDEF', '#FFFFFF']) {
      const [r, g, b, a] = parseColor(c);
      expect(formatColor(r, g, b, a)).toBe(c);
    }
  });

  it('returns the exact ends and stays put between equal colours', () => {
    expect(lerpColor('#12AB34', '#FF0000', 0)).toBe('#12AB34');
    expect(lerpColor('#12AB34', '#FF0000', 1)).toBe('#FF0000');
    expect(lerpColor('#12AB34', '#12AB34', 0.4)).toBe('#12AB34');
    // The OKLab round trip itself must not shift colours.
    for (const c of ['#FF0000', '#00FF00', '#0000FF', '#808080', '#FFD400', '#123456']) {
      const near = parseColor(lerpColor(c, '#FFFFFF', 1e-7));
      parseColor(c).forEach((v, i) => expect(Math.abs(v - near[i]!)).toBeLessThan(1.01 / 255));
    }
  });

  it('the middle of two vivid colours is never darker than both', () => {
    const vivid = ['#FF0000', '#00FF00', '#0000FF', '#FFFF00', '#FF00FF', '#00FFFF', '#FF8000'];
    for (const a of vivid) {
      for (const b of vivid) {
        expect(luma(lerpColor(a, b, 0.5))).toBeGreaterThan(Math.min(luma(a), luma(b)) * 0.98);
      }
    }
    expect(luma(lerpColor('#FF0000', '#00FF00', 0.5))).toBeGreaterThan(luma('#808000'));
  });

  it('greys stay grey and changes are smooth', () => {
    const [r, g, b] = parseColor(lerpColor('#000000', '#FFFFFF', 0.5));
    expect(Math.max(r, g, b) - Math.min(r, g, b)).toBeLessThan(1.01 / 255);
    for (const [a, c] of [['#0000FF', '#FFFF00'], ['#FF0000', '#00FFFF']] as const) {
      let last = parseColor(a);
      for (let i = 1; i <= 200; i++) {
        const now = parseColor(lerpColor(a, c, i / 200));
        now.forEach((v, k) => expect(Math.abs(v - last[k]!)).toBeLessThan(0.08));
        last = now;
      }
    }
  });

  it('fades to a transparent colour without tinting', () => {
    expect(lerpColor('#FF0000', '#00000000', 0.5)).toBe('#FF000080');
    expect(lerpColor('#00000000', '#00FF00', 0.25)).toBe('#00FF0040');
  });

  it('stays valid when an easing overshoots', () => {
    for (const t of [-0.6, 1.4]) expect(lerpColor('#FF8800', '#0044FF80', t)).toMatch(/^#([0-9A-F]{6}|[0-9A-F]{8})$/);
  });

  it('samples keyframes', () => {
    const a: Animatable<string> = { value: '#FFFFFF', keyframes: [kf(0, '#FF0000'), kf(1, '#0000FF')] };
    expect(sampleColor(a, -1)).toBe('#FF0000');
    expect(sampleColor(a, 2)).toBe('#0000FF');
    expect(sampleColor(a, 0.5)).toBe(lerpColor('#FF0000', '#0000FF', 0.5));
    expect(sampleAny(a, 0.5)).toBe(sampleColor(a, 0.5));
    expect(sampleAny({ value: 4, keyframes: [] }, 0)).toBe(4);
  });
});
