/** Value <-> track fraction. Worklets: they run in slider gestures. */

export function clampNumber(v: number, lo: number, hi: number): number {
  'worklet';
  return v < lo ? lo : v > hi ? hi : v;
}

export function valueToFraction(value: number, min: number, max: number, logarithmic: boolean): number {
  'worklet';
  if (max === min) return 0;
  const f =
    logarithmic && min > 0
      ? Math.log(Math.max(value, min) / min) / Math.log(max / min)
      : (value - min) / (max - min);
  return clampNumber(f, 0, 1);
}

export function fractionToValue(fraction: number, min: number, max: number, logarithmic: boolean): number {
  'worklet';
  const f = clampNumber(fraction, 0, 1);
  return logarithmic && min > 0 ? min * Math.pow(max / min, f) : min + (max - min) * f;
}

/** Nearest step counted from `min`, without floating-point dust. */
export function snapToStep(value: number, min: number, max: number, step: number): number {
  'worklet';
  if (!(step > 0)) return clampNumber(value, min, max);
  const snapped = min + Math.round((value - min) / step) * step;
  return clampNumber(Math.round(snapped * 1e6) / 1e6, min, max);
}

/** Step for keyboard and screen-reader changes: never finer than 1/50 of the range. */
export function coarseStep(min: number, max: number, step: number): number {
  const range = Math.abs(max - min);
  if (!(step > 0)) return range / 50;
  return Math.max(step, Math.ceil(range / 50 / step) * step);
}

/**
 * Other values that follow `next` in proportion: a uniform scale keeps a
 * stretched layer stretched. From 0 there is no proportion, so they are equal.
 */
export function linkedValue(startMain: number, startOther: number, next: number): number {
  'worklet';
  return Math.abs(startMain) < 1e-6 ? next : (startOther * next) / startMain;
}
