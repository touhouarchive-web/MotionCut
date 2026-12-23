/**
 * Filter looks for the 'filter' effect: the numbers behind each preset id of
 * FILTER_PRESETS. They feed the `grade` shader, in the order of its uniforms.
 */

type Rgb = readonly [number, number, number];

export type FilterLook = {
  saturation: number;
  contrast: number;
  /** Lifts blacks and lowers whites, 0..1. */
  fade: number;
  /** Extra saturation for weak colours only. */
  vibrance: number;
  /** Per channel: brightest value, mid-tone exponent (below 1 = brighter), darkest value. */
  gain: Rgb;
  gamma: Rgb;
  lift: Rgb;
  shadowTint: Rgb;
  shadowAmount: number;
  highlightTint: Rgb;
  highlightAmount: number;
  /** An S-curve on top, 0..1. */
  curve: number;
};

const NEUTRAL: FilterLook = {
  saturation: 1,
  contrast: 1,
  fade: 0,
  vibrance: 0,
  gain: [1, 1, 1],
  gamma: [1, 1, 1],
  lift: [0, 0, 0],
  shadowTint: [0.5, 0.5, 0.5],
  shadowAmount: 0,
  highlightTint: [0.5, 0.5, 0.5],
  highlightAmount: 0,
  curve: 0,
};

export const FILTER_LOOKS: Record<string, FilterLook> = {
  vivid: { ...NEUTRAL, saturation: 1.3, vibrance: 0.35, contrast: 1.1, gamma: [0.95, 0.95, 0.94], curve: 0.18 },
  warmFilm: {
    ...NEUTRAL, saturation: 0.94, gain: [1.05, 0.985, 0.86], gamma: [0.9, 0.97, 1.08], lift: [0.05, 0.03, 0.02],
    shadowTint: [0.55, 0.4, 0.28], shadowAmount: 0.22, highlightTint: [1, 0.87, 0.62], highlightAmount: 0.24, curve: 0.2,
  },
  coolFilm: {
    ...NEUTRAL, saturation: 0.84, gain: [0.93, 0.99, 1.05], gamma: [1.06, 0.99, 0.9], lift: [0.015, 0.035, 0.065],
    shadowTint: [0.2, 0.36, 0.5], shadowAmount: 0.28, highlightTint: [0.86, 0.95, 1], highlightAmount: 0.2, curve: 0.15,
  },
  tealOrange: {
    ...NEUTRAL, saturation: 1.12, contrast: 1.07, vibrance: 0.1, shadowTint: [0.05, 0.42, 0.48], shadowAmount: 0.46,
    highlightTint: [1, 0.72, 0.44], highlightAmount: 0.34, curve: 0.2,
  },
  noir: { ...NEUTRAL, saturation: 0, contrast: 1.32, gamma: [1.12, 1.12, 1.12], curve: 0.55 },
  silver: {
    ...NEUTRAL, saturation: 0, contrast: 0.94, gamma: [0.84, 0.84, 0.84], lift: [0.045, 0.05, 0.06],
    shadowTint: [0.46, 0.5, 0.56], shadowAmount: 0.4, highlightTint: [1, 0.985, 0.955], highlightAmount: 0.45, curve: 0.12,
  },
  sepia: {
    ...NEUTRAL, saturation: 0.1, contrast: 0.97, gamma: [0.92, 0.96, 1], shadowTint: [0.45, 0.28, 0.14], shadowAmount: 0.75,
    highlightTint: [1, 0.84, 0.6], highlightAmount: 0.75, fade: 0.12,
  },
  faded: {
    ...NEUTRAL, saturation: 0.66, contrast: 0.86, gamma: [0.96, 0.96, 0.92], lift: [0.06, 0.06, 0.085],
    highlightTint: [1, 0.96, 0.88], highlightAmount: 0.2, fade: 0.55,
  },
  dream: {
    ...NEUTRAL, saturation: 0.96, contrast: 0.88, gain: [1.03, 0.985, 1.03], gamma: [0.78, 0.84, 0.77], lift: [0.07, 0.04, 0.09],
    shadowTint: [0.6, 0.4, 0.68], shadowAmount: 0.3, highlightTint: [1, 0.86, 0.92], highlightAmount: 0.32, fade: 0.12,
  },
  night: {
    ...NEUTRAL, saturation: 0.58, contrast: 1.08, gain: [0.62, 0.76, 0.98], gamma: [1.42, 1.26, 1.04], lift: [0, 0.01, 0.045],
    shadowTint: [0.08, 0.18, 0.42], shadowAmount: 0.55, highlightTint: [0.72, 0.86, 1], highlightAmount: 0.35,
  },
  cyber: {
    ...NEUTRAL, saturation: 1.28, contrast: 1.1, gamma: [0.95, 1.08, 0.88], lift: [0.03, 0, 0.08],
    shadowTint: [0.34, 0.06, 0.62], shadowAmount: 0.52, highlightTint: [0.42, 0.95, 1], highlightAmount: 0.34, curve: 0.2,
  },
};

/** Uniforms of the `grade` shader, or null when the preset changes nothing. */
export function gradeUniforms(preset: string | null, intensity: number): number[] | null {
  'worklet';
  const look = preset ? FILTER_LOOKS[preset] : undefined;
  if (!look || intensity <= 0) return null;
  return [
    Math.min(1, intensity), look.saturation, look.contrast, look.fade,
    look.gain[0], look.gain[1], look.gain[2], look.vibrance,
    look.gamma[0], look.gamma[1], look.gamma[2], look.curve,
    look.lift[0], look.lift[1], look.lift[2], 0,
    look.shadowTint[0], look.shadowTint[1], look.shadowTint[2], look.shadowAmount,
    look.highlightTint[0], look.highlightTint[1], look.highlightTint[2], look.highlightAmount,
  ];
}
