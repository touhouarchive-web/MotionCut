import { describe, expect, it } from 'vitest';

import { hexToHsva, hsvaToHex, normalizeHex, pushRecent, readableOn } from './colorMath';
import { BAR, GAP, INSET, pickerLayout, within, zoneAt } from './pickerLayout';

describe('hsv conversion', () => {
  it('round-trips every kind of colour', () => {
    const colours = ['#FF0000', '#00FF00', '#0000FF', '#FFFFFF', '#000000', '#808080', '#22E1E6', '#3DDC84', '#A2845E', '#FF8800CC'];
    for (const hex of colours) {
      const { h, s, v, a } = hexToHsva(hex);
      expect(hsvaToHex(h, s, v, a)).toBe(hex);
    }
  });
  it('wraps the hue, so the end of the bar is red again', () => {
    expect(hsvaToHex(360, 1, 1, 1)).toBe('#FF0000');
    expect(hsvaToHex(-120, 1, 1, 1)).toBe('#0000FF');
  });
});

describe('normalizeHex', () => {
  it('accepts what people type', () => {
    expect(normalizeHex('f80', false)).toBe('#FF8800');
    expect(normalizeHex(' #ff8800 ', false)).toBe('#FF8800');
    expect(normalizeHex('#FF8800CC', true)).toBe('#FF8800CC');
    expect(normalizeHex('#FF8800FF', true)).toBe('#FF8800');
    expect(normalizeHex('#FF8800CC', false)).toBe('#FF8800');
  });
  it('refuses the rest', () => {
    for (const text of ['', '#', 'red', '#12345', 'GG0000', '#1234567890']) expect(normalizeHex(text, true)).toBeNull();
  });
});

it('picks a readable tick colour', () => {
  expect(readableOn('#FFFFFF')).toBe('#000000');
  expect(readableOn('#000000')).toBe('#FFFFFF');
  expect(readableOn('#FFFFFF20')).toBe('#FFFFFF');
});

it('keeps recent colours unique, newest first, ten at most', () => {
  expect(pushRecent(['#A', '#B'], '#B')).toEqual(['#B', '#A']);
  const many = Array.from({ length: 10 }, (_, i) => `#${i}`);
  expect(pushRecent(many, '#new')).toHaveLength(10);
});

describe('picker layout', () => {
  it('fills the height exactly, with and without alpha', () => {
    for (const alpha of [false, true]) {
      const { square, hue, alpha: bar } = pickerLayout(320, 240, alpha);
      const last = bar ?? hue;
      expect(square.y).toBe(INSET);
      expect(last.y + BAR + INSET).toBe(240);
      expect(hue.y - (square.y + square.height)).toBe(GAP);
    }
  });
  it('sends each touch to the right control', () => {
    const layout = pickerLayout(320, 240, true);
    expect(zoneAt(layout, 0)).toBe('square');
    expect(zoneAt(layout, layout.hue.y + 2)).toBe('hue');
    expect(zoneAt(layout, 239)).toBe('alpha');
    expect(zoneAt(pickerLayout(320, 240, false), 239)).toBe('hue');
  });
  it('clamps positions', () => {
    expect(within(5, 10, 100)).toBe(0);
    expect(within(60, 10, 100)).toBe(0.5);
    expect(within(500, 10, 100)).toBe(1);
    expect(within(5, 0, 0)).toBe(0);
  });
});
