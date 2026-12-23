/** Effect packs. Each is defined here, drawn by the file of the same name in src/canvas/effects/packs. */
import type { PackEffect } from './define';
import { LIGHT_EFFECTS, type LightEffect } from './light';
import { COLOR_EFFECTS, type ColorEffect } from './color';
import { FOCUS_EFFECTS, type FocusEffect } from './focus';
import { DISTORT_EFFECTS, type DistortEffect } from './distort';
import { RETRO_EFFECTS, type RetroEffect } from './retro';
import { ART_EFFECTS, type ArtEffect } from './art';
import { PARTICLES_EFFECTS, type ParticlesEffect } from './particles';
import { MOTION_EFFECTS, type MotionEffect } from './motion';
import { REVEAL_EFFECTS, type RevealEffect } from './reveal';

export type PackEffectType =
  | LightEffect
  | ColorEffect
  | FocusEffect
  | DistortEffect
  | RetroEffect
  | ArtEffect
  | ParticlesEffect
  | MotionEffect
  | RevealEffect;

export const PACKS = {
  light: LIGHT_EFFECTS,
  color: COLOR_EFFECTS,
  focus: FOCUS_EFFECTS,
  distort: DISTORT_EFFECTS,
  retro: RETRO_EFFECTS,
  art: ART_EFFECTS,
  particles: PARTICLES_EFFECTS,
  motion: MOTION_EFFECTS,
  reveal: REVEAL_EFFECTS,
};

export const PACK_EFFECTS: Record<PackEffectType, PackEffect> = {
  ...LIGHT_EFFECTS,
  ...COLOR_EFFECTS,
  ...FOCUS_EFFECTS,
  ...DISTORT_EFFECTS,
  ...RETRO_EFFECTS,
  ...ART_EFFECTS,
  ...PARTICLES_EFFECTS,
  ...MOTION_EFFECTS,
  ...REVEAL_EFFECTS,
};
