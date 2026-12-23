/**
 * Filter looks for the 'filter' effect: the numbers behind each preset id of
 * FILTER_PRESETS. They feed the `grade` shader, in the order of its uniforms.
 */

type Rgb = readonly [number, number, number];
/** One family of colours: turned by degrees, extra saturation, extra light (both -1..1). Greys stay as they are. */
type Band = readonly [turn: number, saturation: number, light: number];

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
  /** Bends the highlights instead of clipping them, 0..1. White gets a little darker. */
  rolloff: number;
  /** Colourful parts get darker, as on film, 0..1. */
  density: number;
  /** Skin, wood, sunsets. Turning up goes towards yellow, down towards pink. */
  skin: Band;
  /** How much of the skin's own colour is kept under the casts and tints, 0..1. */
  guard: number;
  /** Leaves and grass. Up goes towards teal, down towards yellow and orange. */
  greens: Band;
  /** Skies and water. Up goes towards violet, down towards turquoise. */
  blues: Band;
  /** What red, green and blue count for in greys. */
  grey: Rgb;
  /** Black and white: no colour of the picture is left at the default intensity. */
  mono: boolean;
  /** 0: tints colour shadows and highlights; 1: they meet in the mid-tones. */
  reach: number;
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
  rolloff: 0,
  density: 0,
  skin: [0, 0, 0],
  guard: 0,
  greens: [0, 0, 0],
  blues: [0, 0, 0],
  grey: [0.2126, 0.7152, 0.0722],
  mono: false,
  reach: 0,
};

export const FILTER_LOOKS: Record<string, FilterLook> = {
  // Cinema
  tealOrange: {
    ...NEUTRAL, saturation: 1.12, contrast: 1.07, vibrance: 0.1, shadowTint: [0.05, 0.42, 0.48], shadowAmount: 0.46,
    highlightTint: [1, 0.72, 0.44], highlightAmount: 0.34, curve: 0.2,
  },
  bigScreen: {
    ...NEUTRAL, saturation: 0.9, contrast: 1.04, gain: [0.98, 1, 1], gamma: [1.08, 1, 0.99], lift: [0.012, 0.018, 0.02],
    shadowTint: [0.04, 0.34, 0.42], shadowAmount: 0.6, highlightTint: [1, 0.86, 0.68], highlightAmount: 0.22, curve: 0.25, rolloff: 0.25,
    density: 0.15, skin: [0, 0.12, 0], guard: 0.75, greens: [18, -0.35, -0.15], blues: [-24, -0.1, -0.1],
  },
  lowTide: {
    ...NEUTRAL, saturation: 0.6, contrast: 0.92, gain: [0.94, 1, 0.98], gamma: [1.02, 0.94, 0.94], lift: [0.05, 0.085, 0.09],
    shadowTint: [0.24, 0.42, 0.42], shadowAmount: 0.4, highlightTint: [0.9, 1, 0.96], highlightAmount: 0.25, guard: 0.45,
    greens: [16, -0.3, 0], blues: [-22, -0.2, 0],
  },
  lastLight: {
    ...NEUTRAL, saturation: 1.02, contrast: 1.02, gain: [1.04, 0.95, 0.78], gamma: [0.98, 1.06, 1.22], lift: [0.03, 0.012, 0.01],
    shadowTint: [0.42, 0.24, 0.16], shadowAmount: 0.38, highlightTint: [1, 0.78, 0.42], highlightAmount: 0.42, curve: 0.2, rolloff: 0.35,
    density: 0.12, greens: [-16, -0.2, -0.05], blues: [0, -0.45, -0.05],
  },
  basement: {
    ...NEUTRAL, saturation: 0.72, contrast: 1.04, gain: [0.9, 1, 0.8], gamma: [1.12, 0.98, 1.18], lift: [0.005, 0.03, 0.015],
    shadowTint: [0.1, 0.36, 0.22], shadowAmount: 0.5, highlightTint: [0.9, 1, 0.66], highlightAmount: 0.35, curve: 0.22, rolloff: 0.2,
    guard: 0.35, blues: [-30, -0.35, 0],
  },
  lowKey: {
    ...NEUTRAL, saturation: 0.72, contrast: 1.06, gain: [0.94, 0.92, 0.9], gamma: [1.34, 1.36, 1.38], lift: [0.024, 0.026, 0.032],
    shadowTint: [0.16, 0.2, 0.28], shadowAmount: 0.35, highlightTint: [1, 0.9, 0.76], highlightAmount: 0.25, curve: 0.3, rolloff: 0.3,
    guard: 0.4, greens: [0, -0.3, -0.1], blues: [0, -0.3, -0.1],
  },
  desertRoad: {
    ...NEUTRAL, saturation: 0.66, contrast: 1.06, gain: [1.08, 1.01, 0.86], gamma: [0.84, 0.9, 1.02], lift: [0.03, 0.018, 0.005],
    shadowTint: [0.42, 0.28, 0.2], shadowAmount: 0.35, highlightTint: [1, 0.93, 0.74], highlightAmount: 0.4, curve: 0.28, rolloff: 0.2,
    skin: [-2, 0.2, 0], greens: [-34, -0.2, 0.05], blues: [-40, -0.3, 0.08],
  },
  bareMetal: {
    ...NEUTRAL, saturation: 0.36, contrast: 1.16, gain: [0.98, 1, 1.02], gamma: [1.02, 1, 0.98], lift: [0.015, 0.018, 0.022], curve: 0.36,
    rolloff: 0.3, shadowTint: [0.3, 0.36, 0.42], shadowAmount: 0.3, density: 0.15,
  },
  redCurtain: {
    ...NEUTRAL, saturation: 0.86, contrast: 1.04, gain: [1, 0.93, 0.92], gamma: [1.02, 1.2, 1.14], lift: [0.045, 0.005, 0.015],
    shadowTint: [0.46, 0.08, 0.14], shadowAmount: 0.52, highlightTint: [1, 0.84, 0.72], highlightAmount: 0.3, curve: 0.2, rolloff: 0.25,
    guard: 0.35, greens: [0, -0.55, -0.1], blues: [20, -0.45, -0.1],
  },
  // Film
  warmFilm: {
    ...NEUTRAL, saturation: 0.94, gain: [1.05, 0.985, 0.86], gamma: [0.9, 0.97, 1.08], lift: [0.05, 0.03, 0.02],
    shadowTint: [0.55, 0.4, 0.28], shadowAmount: 0.22, highlightTint: [1, 0.87, 0.62], highlightAmount: 0.24, curve: 0.2,
  },
  coolFilm: {
    ...NEUTRAL, saturation: 0.84, gain: [0.93, 0.99, 1.05], gamma: [1.06, 0.99, 0.9], lift: [0.015, 0.035, 0.065],
    shadowTint: [0.2, 0.36, 0.5], shadowAmount: 0.28, highlightTint: [0.86, 0.95, 1], highlightAmount: 0.2, curve: 0.15,
  },
  chalk: {
    ...NEUTRAL, saturation: 0.8, contrast: 0.94, gain: [1.07, 1.06, 1.03], gamma: [0.68, 0.68, 0.7], lift: [0.07, 0.095, 0.09],
    shadowTint: [0.44, 0.58, 0.53], shadowAmount: 0.32, highlightTint: [1, 0.97, 0.93], highlightAmount: 0.25, rolloff: 0.18,
    skin: [-3, 0.1, 0.03], guard: 0.4, greens: [14, -0.2, 0.12], blues: [-14, -0.05, 0.1],
  },
  slideShow: {
    ...NEUTRAL, saturation: 1.14, contrast: 1.06, gain: [1.02, 0.99, 0.98], gamma: [1, 1, 0.97], lift: [0.01, 0.01, 0.018],
    shadowTint: [0.26, 0.24, 0.42], shadowAmount: 0.25, highlightTint: [1, 0.95, 0.84], highlightAmount: 0.18, curve: 0.34, rolloff: 0.2,
    density: 0.26, guard: 0.3, greens: [6, 0.06, -0.08], blues: [8, 0.12, -0.14],
  },
  expired: {
    ...NEUTRAL, saturation: 0.86, contrast: 0.9, gain: [1, 1, 0.8], gamma: [0.88, 0.96, 0.92], lift: [0.1, 0.03, 0.1],
    shadowTint: [0.52, 0.26, 0.5], shadowAmount: 0.42, highlightTint: [0.98, 1, 0.68], highlightAmount: 0.42, rolloff: 0.3, fade: 0.12,
    guard: 0.15,
  },
  crossWash: {
    ...NEUTRAL, saturation: 1.06, contrast: 1.1, gain: [1, 1.03, 0.8], gamma: [1.08, 0.94, 0.94], lift: [0, 0.03, 0.1],
    shadowTint: [0.04, 0.32, 0.5], shadowAmount: 0.45, highlightTint: [1, 1, 0.56], highlightAmount: 0.42, curve: 0.3, rolloff: 0.15,
    guard: 0.45,
  },
  matinee: {
    ...NEUTRAL, saturation: 1.2, contrast: 1.02, gain: [1.03, 0.98, 0.9], gamma: [0.94, 0.98, 1], lift: [0.02, 0.015, 0.03],
    shadowTint: [0.34, 0.22, 0.24], shadowAmount: 0.22, highlightTint: [1, 0.9, 0.72], highlightAmount: 0.3, curve: 0.25, rolloff: 0.35,
    density: 0.22, skin: [-3, 0, 0.03], guard: 0.2, greens: [14, -0.1, -0.05], blues: [-30, 0.1, 0],
  },
  fieldNotes: {
    ...NEUTRAL, saturation: 0.62, contrast: 1, gain: [1.01, 1, 0.84], gamma: [0.96, 0.94, 1.1], lift: [0.04, 0.045, 0.02],
    shadowTint: [0.36, 0.34, 0.18], shadowAmount: 0.45, highlightTint: [1, 0.97, 0.78], highlightAmount: 0.35, curve: 0.24, rolloff: 0.3,
    density: 0.1, guard: 0.25, greens: [-26, -0.15, 0], blues: [-20, -0.45, 0],
  },
  // Portrait
  dream: {
    ...NEUTRAL, saturation: 0.96, contrast: 0.88, gain: [1.03, 0.985, 1.03], gamma: [0.78, 0.84, 0.77], lift: [0.07, 0.04, 0.09],
    shadowTint: [0.6, 0.4, 0.68], shadowAmount: 0.3, highlightTint: [1, 0.86, 0.92], highlightAmount: 0.32, fade: 0.12,
  },
  softSkin: {
    ...NEUTRAL, saturation: 0.9, contrast: 0.94, gain: [1.05, 1.035, 1.02], gamma: [0.8, 0.82, 0.83], lift: [0.02, 0.018, 0.02],
    highlightTint: [1, 0.95, 0.91], highlightAmount: 0.2, rolloff: 0.22, skin: [-3, -0.06, 0.08], guard: 0.3, greens: [0, -0.25, 0],
    blues: [0, -0.25, 0.05],
  },
  peach: {
    ...NEUTRAL, saturation: 0.96, contrast: 0.95, gain: [1.07, 1, 0.93], gamma: [0.8, 0.88, 0.9], lift: [0.05, 0.028, 0.03],
    shadowTint: [0.56, 0.34, 0.3], shadowAmount: 0.25, highlightTint: [1, 0.86, 0.76], highlightAmount: 0.38, rolloff: 0.25,
    skin: [-6, 0.06, 0.04], greens: [-12, -0.35, 0.05], blues: [0, -0.4, 0.05],
  },
  porcelain: {
    ...NEUTRAL, saturation: 0.74, contrast: 0.98, gain: [1.07, 1.03, 1.06], gamma: [0.68, 0.72, 0.7], lift: [0.02, 0.01, 0.02],
    shadowTint: [0.46, 0.38, 0.46], shadowAmount: 0.25, highlightTint: [1, 0.95, 0.97], highlightAmount: 0.4, curve: 0.14, rolloff: 0.18,
    skin: [-8, -0.16, 0.12], guard: 0.3, greens: [10, -0.4, 0], blues: [6, -0.25, 0.05],
  },
  bronze: {
    ...NEUTRAL, saturation: 0.86, contrast: 1.04, gain: [1.01, 0.97, 0.9], gamma: [0.98, 1.03, 1.06], lift: [0.022, 0.014, 0.01],
    shadowTint: [0.36, 0.26, 0.2], shadowAmount: 0.3, highlightTint: [1, 0.92, 0.8], highlightAmount: 0.24, curve: 0.25, rolloff: 0.3,
    density: 0.12, skin: [3, 0.34, -0.04], guard: 0.3, greens: [-10, -0.35, -0.1], blues: [-10, -0.35, -0.05],
  },
  rosewood: {
    ...NEUTRAL, saturation: 0.8, contrast: 0.95, gain: [1, 0.94, 0.94], gamma: [0.94, 1.06, 1.02], lift: [0.06, 0.03, 0.04],
    shadowTint: [0.44, 0.24, 0.28], shadowAmount: 0.45, highlightTint: [1, 0.9, 0.88], highlightAmount: 0.3, curve: 0.15, rolloff: 0.35,
    skin: [-10, 0.05, 0], greens: [-10, -0.55, -0.05], blues: [14, -0.45, 0],
  },
  linen: {
    ...NEUTRAL, saturation: 0.6, contrast: 0.9, gain: [1.06, 1.045, 0.985], gamma: [0.8, 0.82, 0.88], lift: [0.085, 0.08, 0.068],
    shadowTint: [0.5, 0.45, 0.38], shadowAmount: 0.4, highlightTint: [1, 0.965, 0.88], highlightAmount: 0.4, rolloff: 0.2,
    skin: [0, 0.14, 0], guard: 0.3, greens: [-8, -0.2, 0], blues: [0, -0.3, 0.05],
  },
  studio: {
    ...NEUTRAL, saturation: 0.9, contrast: 1.06, gain: [1, 1, 1.01], gamma: [0.92, 0.94, 0.92], shadowTint: [0.22, 0.28, 0.38],
    shadowAmount: 0.35, curve: 0.3, rolloff: 0.3, skin: [0, -0.02, 0.05], guard: 0.7, greens: [0, -0.3, -0.05], blues: [0, -0.15, -0.05],
  },
  // Nature
  vivid: { ...NEUTRAL, saturation: 1.3, vibrance: 0.35, contrast: 1.1, gamma: [0.95, 0.95, 0.94], curve: 0.18 },
  animeSky: {
    ...NEUTRAL, saturation: 1.18, vibrance: 0.2, contrast: 0.96, gain: [1, 1.01, 1.03], gamma: [0.84, 0.8, 0.78], lift: [0.015, 0.03, 0.06],
    shadowTint: [0.2, 0.38, 0.58], shadowAmount: 0.25, rolloff: 0.3, guard: 0.4, greens: [6, 0.35, 0.12], blues: [-6, 0.4, 0.04],
  },
  sakura: {
    ...NEUTRAL, saturation: 0.92, contrast: 0.94, gain: [1.12, 0.98, 1.04], gamma: [0.66, 0.8, 0.74], lift: [0.06, 0.035, 0.055],
    shadowTint: [0.56, 0.36, 0.5], shadowAmount: 0.28, highlightTint: [1, 0.84, 0.9], highlightAmount: 0.45, rolloff: 0.2,
    skin: [-8, 0, 0.04], guard: 0.15, greens: [30, 0, 0.1], blues: [10, -0.1, 0.1],
  },
  moss: {
    ...NEUTRAL, saturation: 0.76, contrast: 1, gain: [0.88, 0.95, 0.86], gamma: [1.3, 1.1, 1.22], lift: [0.02, 0.045, 0.038],
    shadowTint: [0.12, 0.3, 0.2], shadowAmount: 0.55, highlightTint: [0.9, 0.98, 0.84], highlightAmount: 0.35, curve: 0.15, rolloff: 0.3,
    guard: 0.4, greens: [8, 0.05, -0.22], blues: [-20, -0.5, -0.1],
  },
  fallenLeaves: {
    ...NEUTRAL, saturation: 1.02, contrast: 1, gain: [1.03, 0.97, 0.86], gamma: [0.92, 1, 1.1], lift: [0.03, 0.015, 0.01],
    shadowTint: [0.4, 0.24, 0.16], shadowAmount: 0.28, highlightTint: [1, 0.9, 0.7], highlightAmount: 0.22, curve: 0.2, rolloff: 0.3,
    density: 0.1, guard: 0.2, greens: [-62, 0.35, 0.06], blues: [-10, -0.35, 0],
  },
  goldenHour: {
    ...NEUTRAL, saturation: 1.08, vibrance: 0.1, contrast: 1, gain: [1.1, 1.02, 0.84], gamma: [0.74, 0.83, 0.99], lift: [0.05, 0.025, 0.01],
    shadowTint: [0.54, 0.35, 0.24], shadowAmount: 0.24, highlightTint: [1, 0.86, 0.52], highlightAmount: 0.45, curve: 0.08, rolloff: 0.25,
    greens: [-14, 0.05, 0.08], blues: [0, -0.2, 0.08],
  },
  lagoon: {
    ...NEUTRAL, saturation: 1.12, contrast: 1, gain: [0.98, 1.02, 1.01], gamma: [0.92, 0.84, 0.84], lift: [0, 0.03, 0.045],
    shadowTint: [0.08, 0.42, 0.46], shadowAmount: 0.3, highlightTint: [0.94, 1, 0.98], highlightAmount: 0.2, curve: 0.12, rolloff: 0.25,
    guard: 0.5, greens: [16, 0.05, 0.05], blues: [-46, 0.2, 0.08],
  },
  alpine: {
    ...NEUTRAL, saturation: 0.94, contrast: 1.08, gain: [0.95, 1.01, 1.08], gamma: [1.02, 0.96, 0.88], lift: [0, 0.006, 0.02],
    shadowTint: [0.12, 0.24, 0.46], shadowAmount: 0.42, highlightTint: [0.92, 0.98, 1], highlightAmount: 0.35, curve: 0.28, rolloff: 0.12,
    guard: 0.5, greens: [18, -0.2, -0.12], blues: [6, 0.2, -0.14],
  },
  nordic: {
    ...NEUTRAL, saturation: 0.46, contrast: 0.96, gain: [0.98, 1.03, 1.09], gamma: [0.88, 0.82, 0.76], lift: [0.03, 0.045, 0.065],
    shadowTint: [0.32, 0.44, 0.54], shadowAmount: 0.45, highlightTint: [0.92, 0.98, 1], highlightAmount: 0.45, rolloff: 0.12, guard: 0.35,
    greens: [16, -0.35, 0.04], blues: [-8, 0, 0],
  },
  // Food
  fresh: {
    ...NEUTRAL, saturation: 1.1, vibrance: 0.1, contrast: 1.02, gain: [1.01, 1.02, 1.01], gamma: [0.8, 0.79, 0.8], curve: 0.18,
    rolloff: 0.2, skin: [-4, 0.05, 0.02], greens: [4, 0.22, 0.1], blues: [0, -0.1, 0],
  },
  bakery: {
    ...NEUTRAL, saturation: 1, contrast: 1.02, gain: [1.05, 1.01, 0.93], gamma: [0.82, 0.9, 1], lift: [0.03, 0.015, 0.005],
    shadowTint: [0.46, 0.26, 0.15], shadowAmount: 0.42, highlightTint: [1, 0.96, 0.88], highlightAmount: 0.3, curve: 0.2, rolloff: 0.2,
    skin: [7, 0.28, 0.06], greens: [-20, -0.3, 0], blues: [0, -0.7, 0],
  },
  coffeeTable: {
    ...NEUTRAL, saturation: 0.74, contrast: 0.96, gain: [1, 0.94, 0.86], gamma: [0.96, 1.08, 1.14], lift: [0.07, 0.042, 0.03],
    shadowTint: [0.42, 0.25, 0.17], shadowAmount: 0.6, highlightTint: [1, 0.92, 0.82], highlightAmount: 0.4, curve: 0.2, rolloff: 0.35,
    skin: [0, 0.08, 0], greens: [-20, -0.5, -0.08], blues: [0, -0.8, 0],
  },
  citrus: {
    ...NEUTRAL, saturation: 1.22, contrast: 1.02, gain: [1.04, 1.02, 0.88], gamma: [0.82, 0.82, 0.98], highlightTint: [1, 0.98, 0.74],
    highlightAmount: 0.3, curve: 0.2, rolloff: 0.25, skin: [10, 0.1, 0.05], greens: [-16, 0.2, 0.1], blues: [-16, -0.1, 0],
  },
  berry: {
    ...NEUTRAL, saturation: 1.06, contrast: 1.04, gain: [1.02, 0.97, 1.02], gamma: [0.88, 0.98, 0.92], lift: [0.015, 0, 0.02],
    shadowTint: [0.4, 0.14, 0.32], shadowAmount: 0.3, highlightTint: [1, 0.95, 0.98], highlightAmount: 0.3, curve: 0.25, rolloff: 0.25,
    density: 0.15, skin: [-10, 0.02, 0], guard: 0.15, greens: [10, -0.2, -0.05], blues: [16, 0.1, 0],
  },
  darkPlate: {
    ...NEUTRAL, saturation: 1.04, contrast: 1.04, gain: [0.98, 0.95, 0.9], gamma: [1.3, 1.36, 1.42], lift: [0.015, 0.012, 0.012],
    shadowTint: [0.24, 0.2, 0.2], shadowAmount: 0.4, highlightTint: [1, 0.93, 0.82], highlightAmount: 0.25, curve: 0.32, rolloff: 0.3,
    density: 0.12, greens: [0, -0.05, 0], blues: [0, -0.4, 0],
  },
  matcha: {
    ...NEUTRAL, saturation: 0.8, contrast: 0.92, gain: [0.99, 1.02, 0.93], gamma: [0.84, 0.78, 0.88], lift: [0.045, 0.06, 0.045],
    shadowTint: [0.4, 0.48, 0.34], shadowAmount: 0.35, highlightTint: [0.97, 1, 0.87], highlightAmount: 0.4, rolloff: 0.35, guard: 0.25,
    greens: [4, 0.05, 0.12], blues: [-20, -0.4, 0],
  },
  // Night
  night: {
    ...NEUTRAL, saturation: 0.58, contrast: 1.08, gain: [0.62, 0.76, 0.98], gamma: [1.42, 1.26, 1.04], lift: [0, 0.01, 0.045],
    shadowTint: [0.08, 0.18, 0.42], shadowAmount: 0.55, highlightTint: [0.72, 0.86, 1], highlightAmount: 0.35,
  },
  cyber: {
    ...NEUTRAL, saturation: 1.28, contrast: 1.1, gamma: [0.95, 1.08, 0.88], lift: [0.03, 0, 0.08],
    shadowTint: [0.34, 0.06, 0.62], shadowAmount: 0.52, highlightTint: [0.42, 0.95, 1], highlightAmount: 0.34, curve: 0.2,
  },
  neonCity: {
    ...NEUTRAL, saturation: 1.22, vibrance: 0.1, contrast: 1.06, gain: [1.02, 0.94, 1.04], gamma: [1, 1.08, 0.94], lift: [0, 0.015, 0.05],
    shadowTint: [0.02, 0.28, 0.44], shadowAmount: 0.6, highlightTint: [1, 0.62, 0.86], highlightAmount: 0.4, curve: 0.28, rolloff: 0.2,
    guard: 0.2, greens: [34, 0, 0], blues: [-14, 0.15, 0],
  },
  nightBus: {
    ...NEUTRAL, saturation: 0.78, contrast: 1.02, gain: [0.86, 1.02, 0.95], gamma: [1.2, 0.98, 1.02], lift: [0.005, 0.04, 0.05],
    shadowTint: [0.04, 0.3, 0.38], shadowAmount: 0.55, highlightTint: [0.76, 1, 0.9], highlightAmount: 0.45, curve: 0.22, rolloff: 0.2,
    guard: 0.5, greens: [14, 0, 0], blues: [-24, -0.1, 0],
  },
  streetLamp: {
    ...NEUTRAL, saturation: 0.7, contrast: 1.04, gain: [1.04, 0.86, 0.6], gamma: [1.02, 1.22, 1.5], lift: [0.025, 0.01, 0.015],
    shadowTint: [0.34, 0.2, 0.14], shadowAmount: 0.45, highlightTint: [1, 0.7, 0.32], highlightAmount: 0.5, curve: 0.22, rolloff: 0.3,
    blues: [0, -0.6, 0],
  },
  moonlit: {
    ...NEUTRAL, saturation: 0.34, contrast: 0.98, gain: [0.84, 0.94, 1.02], gamma: [1.12, 1.02, 0.92], lift: [0.02, 0.04, 0.07],
    shadowTint: [0.18, 0.3, 0.44], shadowAmount: 0.6, highlightTint: [0.86, 0.96, 1], highlightAmount: 0.6, curve: 0.18, rolloff: 0.25,
    guard: 0.2,
  },
  ultraviolet: {
    ...NEUTRAL, saturation: 0.9, contrast: 1.02, gain: [0.94, 0.8, 1.06], gamma: [1.04, 1.26, 0.84], lift: [0.03, 0, 0.1],
    shadowTint: [0.26, 0.1, 0.62], shadowAmount: 0.6, highlightTint: [0.92, 0.74, 1], highlightAmount: 0.5, curve: 0.2, rolloff: 0.2,
    guard: 0.1, greens: [40, -0.4, 0], blues: [24, 0.1, 0],
  },
  // Retro
  sepia: {
    ...NEUTRAL, saturation: 0.1, contrast: 0.97, gamma: [0.92, 0.96, 1], shadowTint: [0.45, 0.28, 0.14], shadowAmount: 0.75,
    highlightTint: [1, 0.84, 0.6], highlightAmount: 0.75, fade: 0.12,
  },
  faded: {
    ...NEUTRAL, saturation: 0.66, contrast: 0.86, gamma: [0.96, 0.96, 0.92], lift: [0.06, 0.06, 0.085],
    highlightTint: [1, 0.96, 0.88], highlightAmount: 0.2, fade: 0.55,
  },
  dusty70s: {
    ...NEUTRAL, saturation: 0.82, contrast: 0.9, gain: [1.02, 0.94, 0.74], gamma: [0.84, 0.94, 1.08], lift: [0.09, 0.06, 0.035],
    shadowTint: [0.46, 0.3, 0.18], shadowAmount: 0.4, highlightTint: [1, 0.86, 0.58], highlightAmount: 0.4, rolloff: 0.35, fade: 0.15,
    greens: [-26, -0.15, 0], blues: [-34, -0.45, 0],
  },
  flash90s: {
    ...NEUTRAL, saturation: 1.04, contrast: 1.12, gain: [1.02, 1.03, 0.99], gamma: [0.86, 0.82, 0.86], lift: [0.005, 0.025, 0.02],
    shadowTint: [0.14, 0.3, 0.26], shadowAmount: 0.45, highlightTint: [1, 1, 0.94], highlightAmount: 0.25, curve: 0.28, rolloff: 0.1,
    skin: [-6, 0.02, 0.05], guard: 0.25,
  },
  camcorder: {
    ...NEUTRAL, saturation: 1.2, contrast: 0.82, gain: [1.04, 1, 1.04], gamma: [0.9, 0.88, 0.8], lift: [0.05, 0.085, 0.15],
    shadowTint: [0.16, 0.32, 0.56], shadowAmount: 0.45, highlightTint: [1, 0.93, 0.97], highlightAmount: 0.3, rolloff: 0.3, fade: 0.08,
    skin: [-8, 0.1, 0], greens: [10, -0.1, 0], blues: [6, 0.1, 0],
  },
  postcard: {
    ...NEUTRAL, saturation: 1.04, contrast: 0.94, gain: [1.03, 0.98, 0.8], gamma: [0.88, 0.88, 0.96], lift: [0.05, 0.05, 0.06],
    shadowTint: [0.24, 0.42, 0.44], shadowAmount: 0.3, highlightTint: [1, 0.92, 0.7], highlightAmount: 0.4, curve: 0.12, rolloff: 0.35,
    skin: [-8, 0.12, 0], greens: [12, -0.1, 0], blues: [-42, -0.05, 0.05],
  },
  instant: {
    ...NEUTRAL, saturation: 0.8, contrast: 0.92, gain: [1.08, 1.05, 0.95], gamma: [0.76, 0.78, 0.84], lift: [0.04, 0.085, 0.12],
    shadowTint: [0.2, 0.4, 0.54], shadowAmount: 0.55, highlightTint: [1, 0.94, 0.78], highlightAmount: 0.5, rolloff: 0.22,
    skin: [-4, 0.12, 0], guard: 0.25, blues: [-20, -0.15, 0],
  },
  mixtape: {
    ...NEUTRAL, saturation: 1, contrast: 0.94, gain: [1.03, 0.9, 0.96], gamma: [0.88, 1, 0.88], lift: [0.03, 0.045, 0.1],
    shadowTint: [0.12, 0.4, 0.52], shadowAmount: 0.5, highlightTint: [1, 0.72, 0.72], highlightAmount: 0.5, rolloff: 0.3,
    greens: [24, -0.25, 0], blues: [-16, 0, 0],
  },
  dialUp: {
    ...NEUTRAL, saturation: 1.1, contrast: 1.08, gain: [0.94, 1.03, 1.1], gamma: [0.94, 0.8, 0.72], shadowTint: [0.08, 0.32, 0.58],
    shadowAmount: 0.5, highlightTint: [0.84, 1, 1], highlightAmount: 0.5, curve: 0.24, rolloff: 0.08, skin: [-8, -0.1, 0], guard: 0.35,
    blues: [-14, 0.1, 0],
  },
  // Mono
  noir: { ...NEUTRAL, saturation: 0, mono: true, contrast: 1.32, gamma: [1.12, 1.12, 1.12], curve: 0.55 },
  silver: {
    ...NEUTRAL, saturation: 0, mono: true, contrast: 0.94, gamma: [0.84, 0.84, 0.84], lift: [0.045, 0.05, 0.06],
    shadowTint: [0.46, 0.5, 0.56], shadowAmount: 0.4, highlightTint: [1, 0.985, 0.955], highlightAmount: 0.45, curve: 0.12,
  },
  blackWhite: {
    ...NEUTRAL, saturation: 0, mono: true, contrast: 1.04, grey: [0.34, 0.56, 0.1], gamma: [0.92, 0.92, 0.92], curve: 0.25, rolloff: 0.12,
  },
  thunderhead: {
    ...NEUTRAL, saturation: 0, mono: true, contrast: 1.12, grey: [0.92, 0.28, -0.2], gamma: [1.12, 1.12, 1.12], lift: [0.02, 0.02, 0.02],
    curve: 0.36, rolloff: 0.2,
  },
  whiteRoom: {
    ...NEUTRAL, saturation: 0, mono: true, contrast: 1.04, grey: [0.45, 0.45, 0.1], gain: [1.08, 1.08, 1.08], gamma: [0.46, 0.46, 0.46],
    curve: 0.22, rolloff: 0.12,
  },
  charcoal: {
    ...NEUTRAL, saturation: 0, mono: true, contrast: 0.92, grey: [0.3, 0.6, 0.1], gamma: [1.5, 1.5, 1.48], lift: [0.1, 0.1, 0.106],
    curve: 0.12, rolloff: 0.5,
  },
  oldReel: {
    ...NEUTRAL, saturation: 0, mono: true, contrast: 1.1, grey: [0, 0.55, 0.45], gamma: [0.84, 0.86, 0.9], lift: [0.03, 0.026, 0.02],
    curve: 0.3, rolloff: 0.3, shadowTint: [0.36, 0.33, 0.28], shadowAmount: 0.4, highlightTint: [1, 0.97, 0.9], highlightAmount: 0.5,
    reach: 0.6,
  },
  paperMoon: {
    ...NEUTRAL, saturation: 0, mono: true, contrast: 0.92, grey: [0.35, 0.55, 0.1], gain: [1.06, 1.02, 0.95], gamma: [0.74, 0.8, 0.88],
    lift: [0.1, 0.075, 0.05], rolloff: 0.2, shadowTint: [0.46, 0.32, 0.22], shadowAmount: 0.6, highlightTint: [1, 0.91, 0.77],
    highlightAmount: 0.7, reach: 1,
  },
  walnut: {
    ...NEUTRAL, saturation: 0, mono: true, contrast: 1, grey: [0.36, 0.54, 0.1], gamma: [0.9, 1.06, 1.24], lift: [0.05, 0.025, 0.012],
    curve: 0.2, rolloff: 0.25, shadowTint: [0.4, 0.2, 0.1], shadowAmount: 0.85, highlightTint: [1, 0.86, 0.66], highlightAmount: 0.7,
    reach: 0.8,
  },
  cyanotype: {
    ...NEUTRAL, saturation: 0, mono: true, contrast: 1.02, grey: [0.3, 0.6, 0.1], gamma: [1.16, 0.96, 0.82], lift: [0, 0.05, 0.16],
    curve: 0.1, rolloff: 0.2, shadowTint: [0.02, 0.23, 0.42], shadowAmount: 0.95, highlightTint: [0.9, 0.96, 1], highlightAmount: 0.6,
    reach: 0.7,
  },
  plumInk: {
    ...NEUTRAL, saturation: 0, mono: true, contrast: 1, grey: [0.35, 0.55, 0.1], gamma: [0.94, 1.08, 0.94], lift: [0.05, 0.015, 0.07],
    curve: 0.15, rolloff: 0.25, shadowTint: [0.36, 0.14, 0.4], shadowAmount: 0.8, highlightTint: [1, 0.9, 0.82], highlightAmount: 0.7,
    reach: 0.6,
  },
  // Pop
  daily: {
    ...NEUTRAL, saturation: 1.02, vibrance: 0.15, contrast: 1, gain: [1.04, 1.045, 1.06], gamma: [0.7, 0.69, 0.67], curve: 0.14,
    rolloff: 0.14, skin: [-3, -0.08, 0.03], guard: 0.2, greens: [10, -0.15, 0.06], blues: [-10, 0.1, 0.1],
  },
  sorbet: {
    ...NEUTRAL, saturation: 1, vibrance: 0.25, contrast: 0.86, gain: [1.13, 1.1, 1.13], gamma: [0.6, 0.62, 0.6], lift: [0.2, 0.17, 0.21],
    highlightTint: [1, 0.95, 0.96], highlightAmount: 0.2, rolloff: 0.12, skin: [-6, 0, 0.05], greens: [22, -0.05, 0.18],
    blues: [2, 0.05, 0.16],
  },
  bubblegum: {
    ...NEUTRAL, saturation: 1.12, contrast: 0.98, gain: [1.04, 0.92, 1.01], gamma: [0.78, 0.94, 0.8], lift: [0.05, 0.015, 0.06],
    shadowTint: [0.56, 0.2, 0.52], shadowAmount: 0.35, highlightTint: [1, 0.76, 0.88], highlightAmount: 0.42, curve: 0.12, rolloff: 0.25,
    skin: [-14, 0.05, 0.03], greens: [30, -0.35, 0.05], blues: [22, 0, 0.05],
  },
  lemonade: {
    ...NEUTRAL, saturation: 1.14, contrast: 1, gain: [1.08, 1.06, 0.88], gamma: [0.7, 0.7, 0.86], lift: [0.01, 0.045, 0.08],
    shadowTint: [0.08, 0.44, 0.54], shadowAmount: 0.42, highlightTint: [1, 0.96, 0.56], highlightAmount: 0.4, curve: 0.1, rolloff: 0.14,
    skin: [0, 0.05, 0.05], guard: 0.5, blues: [-16, 0.15, 0.06],
  },
  poolParty: {
    ...NEUTRAL, saturation: 1.16, contrast: 1.02, gain: [1.03, 1, 1], gamma: [0.86, 0.84, 0.82], lift: [0, 0.03, 0.05],
    shadowTint: [0.02, 0.46, 0.54], shadowAmount: 0.45, highlightTint: [1, 0.88, 0.8], highlightAmount: 0.3, curve: 0.2, rolloff: 0.2,
    skin: [-12, 0.2, 0.04], greens: [36, 0.05, 0.05], blues: [-36, 0.25, 0.06],
  },
  tropic: {
    ...NEUTRAL, saturation: 1.24, contrast: 1.06, gain: [1.05, 1, 0.9], gamma: [0.88, 0.92, 0.98], shadowTint: [0.1, 0.32, 0.34],
    shadowAmount: 0.35, highlightTint: [1, 0.88, 0.62], highlightAmount: 0.35, curve: 0.26, rolloff: 0.25, density: 0.08,
    skin: [-2, 0.1, 0.02], greens: [20, 0.1, -0.02], blues: [-26, 0.1, 0],
  },
  mintChip: {
    ...NEUTRAL, saturation: 0.9, contrast: 0.98, gain: [0.97, 1.05, 0.99], gamma: [0.84, 0.82, 0.88], lift: [0.06, 0.03, 0.03],
    shadowTint: [0.44, 0.24, 0.2], shadowAmount: 0.5, highlightTint: [0.76, 1, 0.9], highlightAmount: 0.5, curve: 0.12, rolloff: 0.14,
    guard: 0.3, greens: [22, 0, 0.08], blues: [-26, 0, 0.08],
  },
};

/** Uniforms of the `grade` shader, or null when the preset changes nothing. */
export function gradeUniforms(preset: string | null, intensity: number): number[] | null {
  'worklet';
  const look = preset ? FILTER_LOOKS[preset] : undefined;
  if (!look || intensity <= 0) return null;
  const turn = Math.PI / 180;
  return [
    Math.min(1, intensity), look.saturation, look.contrast, look.fade,
    look.gain[0], look.gain[1], look.gain[2], look.vibrance,
    look.gamma[0], look.gamma[1], look.gamma[2], look.curve,
    look.lift[0], look.lift[1], look.lift[2], look.rolloff,
    look.shadowTint[0], look.shadowTint[1], look.shadowTint[2], look.shadowAmount,
    look.highlightTint[0], look.highlightTint[1], look.highlightTint[2], look.highlightAmount,
    look.skin[0] * turn, look.skin[1], look.skin[2], look.guard,
    look.greens[0] * turn, look.greens[1], look.greens[2], look.density,
    look.blues[0] * turn, look.blues[1], look.blues[2], look.mono ? Math.min(1, intensity / 0.8) : 0,
    look.grey[0], look.grey[1], look.grey[2], look.reach,
  ];
}
