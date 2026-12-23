import { useLayoutModeStore } from '@/engine/layoutModeStore';

export type Theme = {
  mode: 'capcut' | 'alight_motion';
  /** Behind everything. */
  bg: string;
  /** Timeline, transport and the root dock. */
  surface: string;
  /** Panels, sheets and cards on top of those. */
  surface2: string;
  /** Fields, buttons, chips and tiles on a panel. */
  raised: string;
  /** The selected or pressed part of something raised. */
  raisedHi: string;
  line: string;
  text: string;
  textDim: string;
  /** Disabled text and idle icons. */
  textFaint: string;
  accent: string;
  /** Text and icons on top of `accent`. */
  accentText: string;
  /** Accent at low opacity, for selected backgrounds. */
  accentSoft: string;
  danger: string;
  success: string;
  playhead: string;
  /** A keyframe that sits under the playhead. */
  keyframe: string;
  /** Unfilled part of sliders. */
  track: string;
  scrim: string;
  /** Background of the docked curve graph. */
  graph: string;
  /** Corner radius of controls. */
  radius: number;
  /** Corner radius of cards and sheets. */
  cardRadius: number;
  clip: { video: string; audio: string; text: string; shape: string; overlay: string; effect: string };
};

export const capcutTheme: Theme = {
  mode: 'capcut',
  bg: '#141414',
  surface: '#1C1C1C',
  surface2: '#262626',
  raised: '#393A3C',
  raisedHi: '#545558',
  line: '#2E2E2E',
  text: '#FFFFFF',
  textDim: '#A8A8AA',
  textFaint: '#6E6E70',
  accent: '#00CAE0',
  accentText: '#062126',
  accentSoft: 'rgba(0, 202, 224, 0.16)',
  danger: '#FF5A5F',
  success: '#3ED598',
  playhead: '#FFFFFF',
  keyframe: '#00CAE0',
  track: '#55565A',
  scrim: 'rgba(0, 0, 0, 0.6)',
  graph: '#2F3033',
  radius: 6,
  cardRadius: 12,
  clip: {
    video: '#3A4A5A',
    audio: '#1F6FB2',
    text: '#B8553A',
    shape: '#8A5CC2',
    overlay: '#2C7F78',
    effect: '#6C4BD1',
  },
};

export const alightTheme: Theme = {
  mode: 'alight_motion',
  bg: '#141720',
  surface: '#191B27',
  surface2: '#202332',
  raised: '#282D40',
  raisedHi: '#3F4567',
  line: '#333750',
  text: '#FFFFFF',
  textDim: '#A9ADBD',
  textFaint: '#6A6F84',
  accent: '#01FFA9',
  accentText: '#062A1E',
  accentSoft: 'rgba(1, 255, 169, 0.14)',
  danger: '#FF6B6B',
  success: '#01FFA9',
  playhead: '#FFFFFF',
  keyframe: '#FFFFFF',
  track: '#555C84',
  scrim: 'rgba(6, 8, 12, 0.6)',
  graph: '#474D71',
  radius: 8,
  cardRadius: 16,
  clip: {
    video: '#4C7FD6',
    audio: '#2FA39A',
    text: '#D98A3D',
    shape: '#C2557F',
    overlay: '#6F63D9',
    effect: '#8B6BD9',
  },
};

export function themeFor(mode: Theme['mode']): Theme {
  return mode === 'capcut' ? capcutTheme : alightTheme;
}

export function useTheme(): Theme {
  return themeFor(useLayoutModeStore((s) => s.mode));
}
