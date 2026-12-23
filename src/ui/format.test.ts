import { describe, expect, it } from 'vitest';

import { decimalsFor, formatDuration, formatRate, formatTimecode, formatValue, parseNumber } from './format';

describe('formatTimecode', () => {
  it('counts frames at the project rate', () => {
    expect(formatTimecode(0, 30)).toBe('00:00:00');
    expect(formatTimecode(3.4, 30)).toBe('00:03:12');
    expect(formatTimecode(61 + 59 / 60, 60)).toBe('01:01:59');
  });
  it('rounds to the nearest frame instead of losing one to floating point', () => {
    expect(formatTimecode(0.1 * 3, 10)).toBe('00:00:03');
    expect(formatTimecode(29 / 30, 30)).toBe('00:00:29');
    expect(formatTimecode(0.9999, 30)).toBe('00:01:00');
  });
  it('shows hours only when needed, and survives bad input', () => {
    expect(formatTimecode(3600, 30)).toBe('1:00:00:00');
    expect(formatTimecode(-2, 30)).toBe('00:00:00');
    expect(formatTimecode(Number.NaN, 30)).toBe('00:00:00');
  });
});

describe('durations and rates', () => {
  it('switches style at a minute without showing 60.0s', () => {
    expect(formatDuration(3.24)).toBe('3.2s');
    expect(formatDuration(59.97)).toBe('1:00');
    expect(formatDuration(65)).toBe('1:05');
    expect(formatDuration(3725)).toBe('1:02:05');
  });
  it('trims rates', () => {
    expect(formatRate(1)).toBe('1x');
    expect(formatRate(10)).toBe('10x');
    expect(formatRate(0.25)).toBe('0.25x');
    expect(formatRate(0.5)).toBe('0.5x');
    expect(formatRate(2.5)).toBe('2.5x');
  });
});

describe('formatValue', () => {
  it('scales, rounds and adds the unit', () => {
    expect(formatValue(0.456, { displayScale: 100, unit: '%' })).toBe('46%');
    expect(formatValue(-12.34, { decimals: 1, unit: 'px' })).toBe('-12.3px');
  });
  it('never shows minus zero', () => {
    expect(formatValue(-0.2)).toBe('0');
    expect(formatValue(-0.04, { decimals: 1 })).toBe('0.0');
  });
});

describe('decimalsFor', () => {
  it('follows the step as it is displayed', () => {
    expect(decimalsFor(1)).toBe(0);
    expect(decimalsFor(0.5)).toBe(1);
    expect(decimalsFor(0.01)).toBe(2);
    expect(decimalsFor(0.01, 100)).toBe(0);
    expect(decimalsFor(0.001, 100)).toBe(1);
    expect(decimalsFor(0)).toBe(0);
  });
});

describe('parseNumber', () => {
  it('reads units, commas and signs', () => {
    expect(parseNumber(' 50 %')).toBe(50);
    expect(parseNumber('-1,5')).toBe(-1.5);
    expect(parseNumber('.5')).toBe(0.5);
    expect(parseNumber('+3px')).toBe(3);
    expect(parseNumber('\u22124')).toBe(-4);
  });
  it('refuses everything else', () => {
    for (const text of ['', '-', 'abc', '.', '%5']) expect(parseNumber(text)).toBeNull();
  });
});
