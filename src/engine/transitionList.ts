/**
 * Every transition by name, for the pickers of both skins and for reading files.
 * What they look like is in src/canvas/effects/transitions.ts (one clip at a
 * time) and transitionShaders.ts (both pictures in one shader).
 */
import type { TransitionType } from './types';

export type TransitionGroup = 'basic' | 'slide' | 'zoom' | 'spin' | 'blur' | 'light' | 'glitch' | 'shape' | 'distort';

export const TRANSITION_GROUPS: { id: TransitionGroup; label: string }[] = [
  { id: 'basic', label: 'Basic' },
  { id: 'slide', label: 'Slide' },
  { id: 'zoom', label: 'Zoom' },
  { id: 'spin', label: 'Spin' },
  { id: 'blur', label: 'Blur' },
  { id: 'light', label: 'Light' },
  { id: 'glitch', label: 'Glitch' },
  { id: 'shape', label: 'Shape' },
  { id: 'distort', label: 'Distort' },
];

export type TransitionInfo = {
  id: TransitionType;
  label: string;
  group: TransitionGroup;
  icon: string;
  /** Good length to begin with, seconds. */
  seconds: number;
  /** How far it is when a still picture shows best what it does, 0..1. */
  moment: number;
};

type Entry = [label: string, group: TransitionGroup, icon: string, seconds: number, moment?: number];

/** A record, so that the compiler misses none. The pickers show them in this order. */
const ENTRIES: Record<TransitionType, Entry> = {
  dissolve: ['Dissolve', 'basic', 'blend', 0.5, 0.5],
  fadeBlack: ['Fade to black', 'basic', 'moon', 0.8, 0.3],
  fadeWhite: ['Fade to white', 'basic', 'sun', 0.8, 0.3],
  lumaFade: ['Luma fade', 'basic', 'contrast', 0.7, 0.48],
  ink: ['Ink', 'basic', 'droplets', 0.9, 0.42],
  wipeLeft: ['Wipe left', 'basic', 'arrow-left-to-line', 0.5, 0.5],
  wipeRight: ['Wipe right', 'basic', 'arrow-right-to-line', 0.5, 0.5],
  wipeUp: ['Wipe up', 'basic', 'arrow-up-to-line', 0.5, 0.5],
  wipeDown: ['Wipe down', 'basic', 'arrow-down-to-line', 0.5, 0.5],

  slideLeft: ['Slide left', 'slide', 'arrow-left', 0.5, 0.5],
  slideRight: ['Slide right', 'slide', 'arrow-right', 0.5, 0.5],
  slideUp: ['Slide up', 'slide', 'arrow-up', 0.5, 0.5],
  slideDown: ['Slide down', 'slide', 'arrow-down', 0.5, 0.5],
  whipLeft: ['Whip left', 'slide', 'chevrons-left', 0.5],
  whipRight: ['Whip right', 'slide', 'chevrons-right', 0.5],
  whipUp: ['Whip up', 'slide', 'chevrons-up', 0.5],
  whipDown: ['Whip down', 'slide', 'chevrons-down', 0.5],
  pushBounce: ['Bounce push', 'slide', 'activity', 0.8, 0.22],
  stackSlide: ['Stack', 'slide', 'square-stack', 0.6, 0.5],
  splitDoors: ['Split doors', 'slide', 'door-open', 0.7, 0.5],
  slices: ['Slices', 'slide', 'columns-4', 0.8, 0.5],
  jellySlide: ['Jelly slide', 'slide', 'waves', 0.7],
  frameRoll: ['Frame roll', 'slide', 'film', 0.7, 0.3],

  zoomIn: ['Zoom in', 'zoom', 'zoom-in', 0.5, 0.5],
  zoomOut: ['Zoom out', 'zoom', 'zoom-out', 0.5],
  pullIn: ['Pull in', 'zoom', 'maximize', 0.6],
  pullOut: ['Pull out', 'zoom', 'minimize', 0.6],
  zoomThrough: ['Zoom through', 'zoom', 'scan', 0.8, 0.64],
  punchZoom: ['Punch zoom', 'zoom', 'target', 0.6, 0.33],

  spin: ['Spin', 'spin', 'rotate-cw', 0.5],
  whirlRight: ['Whirl right', 'spin', 'refresh-cw', 0.6],
  whirlLeft: ['Whirl left', 'spin', 'refresh-ccw', 0.6],
  cubeTurn: ['Cube turn', 'spin', 'box', 0.8, 0.5],
  cardFlip: ['Card flip', 'spin', 'flip-horizontal-2', 0.8, 0.34],
  fold: ['Fold', 'spin', 'map', 0.8, 0.45],

  blur: ['Blur', 'blur', 'wind', 0.5],
  smear: ['Smear', 'blur', 'move-horizontal', 0.5, 0.34],
  radialBlur: ['Radial blur', 'blur', 'focus', 0.6],
  lensBlur: ['Lens blur', 'blur', 'aperture', 0.8],

  flash: ['Flash', 'light', 'zap', 0.5, 0.45],
  lightLeak: ['Light leak', 'light', 'sunrise', 1, 0.5],
  filmBurn: ['Film burn', 'light', 'flame', 0.9, 0.26],
  burnAway: ['Burn away', 'light', 'flame-kindling', 1.2, 0.6],
  lightSweep: ['Light sweep', 'light', 'flashlight', 0.8, 0.5],

  glitchCut: ['Glitch', 'glitch', 'triangle-alert', 0.5, 0.45],
  rgbSplit: ['RGB split', 'glitch', 'palette', 0.5],
  pixelate: ['Pixelate', 'glitch', 'grid-3x3', 0.7],
  shakeCut: ['Shake', 'glitch', 'vibrate', 0.6, 0.4],
  tvStatic: ['TV static', 'glitch', 'tv', 0.6, 0.2],

  iris: ['Iris', 'shape', 'circle-dot', 0.7, 0.46],
  diamond: ['Diamond', 'shape', 'diamond', 0.7, 0.46],
  heart: ['Heart', 'shape', 'heart', 0.9, 0.66],
  star: ['Star', 'shape', 'star', 0.8, 0.36],
  clock: ['Clock', 'shape', 'clock-3', 0.8],
  blinds: ['Blinds', 'shape', 'blinds', 0.7, 0.45],
  stripes: ['Stripes', 'shape', 'align-justify', 0.7, 0.3],
  checker: ['Checker', 'shape', 'grid-2x2', 0.9, 0.48],
  honeycomb: ['Honeycomb', 'shape', 'hexagon', 0.9, 0.45],

  ripple: ['Ripple', 'distort', 'torus', 1, 0.48],
  twirl: ['Twirl', 'distort', 'tornado', 0.8, 0.38],
  liquid: ['Liquid', 'distort', 'droplet', 0.9, 0.45],
  drip: ['Drips', 'distort', 'cloud-rain', 1, 0.45],
  pageTurn: ['Page turn', 'distort', 'book-open', 1, 0.45],
  stretch: ['Stretch', 'distort', 'unfold-horizontal', 0.6, 0.35],
  glassBars: ['Glass bars', 'distort', 'columns-3', 0.9, 0.36],
  shatter: ['Shatter', 'distort', 'gem', 0.9, 0.45],
};

export const TRANSITION_LIST: TransitionInfo[] = (Object.keys(ENTRIES) as TransitionType[]).map((id) => {
  const [label, group, icon, seconds, moment = 0.42] = ENTRIES[id];
  return { id, label, group, icon: `lucide:${icon}`, seconds, moment };
});

export function isTransition(id: unknown): id is TransitionType {
  return typeof id === 'string' && Object.hasOwn(ENTRIES, id);
}

export function transitionInfo(id: TransitionType): TransitionInfo {
  return TRANSITION_LIST.find((t) => t.id === id) ?? TRANSITION_LIST[0]!;
}
