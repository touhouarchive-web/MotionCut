import { describe, expect, it } from 'vitest';

import { coarseStep, fractionToValue, linkedValue, snapToStep, valueToFraction } from './sliderMath';

describe('track mapping', () => {
  it('round-trips on both scales', () => {
    for (const log of [false, true]) {
      for (const v of [0.1, 0.5, 1, 3, 10]) {
        expect(fractionToValue(valueToFraction(v, 0.1, 10, log), 0.1, 10, log)).toBeCloseTo(v, 9);
      }
    }
  });
  it('puts 1x in the middle of a 0.1x..10x log track', () => {
    expect(valueToFraction(1, 0.1, 10, true)).toBeCloseTo(0.5, 9);
  });
  it('clamps values outside the range and survives an empty range', () => {
    expect(valueToFraction(900, 0, 100, false)).toBe(1);
    expect(valueToFraction(-5, 0, 100, false)).toBe(0);
    expect(valueToFraction(-5, 0.1, 10, true)).toBe(0);
    expect(valueToFraction(3, 3, 3, false)).toBe(0);
  });
});

describe('snapToStep', () => {
  it('counts steps from min and leaves no floating-point dust', () => {
    expect(snapToStep(0.30000001, 0, 1, 0.1)).toBe(0.3);
    expect(snapToStep(7.4, 1, 10, 2)).toBe(7);
    expect(snapToStep(99.9, 0, 100, 7)).toBe(98);
    expect(snapToStep(150, 0, 100, 1)).toBe(100);
  });
  it('only clamps without a step', () => {
    expect(snapToStep(0.123, 0, 1, 0)).toBe(0.123);
  });
});

it('moves by at least a fiftieth of the range for screen readers', () => {
  expect(coarseStep(0, 1, 0.01)).toBeCloseTo(0.02);
  expect(coarseStep(1, 8, 1)).toBe(1);
  expect(coarseStep(-360, 360, 1)).toBe(15);
});

describe('linkedValue', () => {
  it('keeps the proportion of a stretched layer', () => {
    expect(linkedValue(2, 1, 4)).toBe(2);
    expect(linkedValue(1, 1, 0.5)).toBe(0.5);
    expect(linkedValue(-1, 2, -2)).toBe(4);
  });
  it('makes them equal when there is no proportion to keep', () => {
    expect(linkedValue(0, 0, 1.5)).toBe(1.5);
  });
});
