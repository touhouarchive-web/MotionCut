/** Finds the pack an effect belongs to. */
import { PACKS } from '@/engine/effects';
import type { EffectType, ResolvedEffect } from '@/engine/types';
import type { EffectTraits, PackEnv, PackStep } from '../nodes';
import { buildLight, LIGHT_TRAITS } from './light';
import { buildColor, COLOR_TRAITS } from './color';
import { buildFocus, FOCUS_TRAITS } from './focus';
import { buildDistort, DISTORT_TRAITS } from './distort';
import { buildRetro, RETRO_TRAITS } from './retro';
import { buildArt, ART_TRAITS } from './art';
import { buildParticles, PARTICLES_TRAITS } from './particles';
import { buildMotion, MOTION_TRAITS } from './motion';
import { buildReveal, REVEAL_TRAITS } from './reveal';

type Pack = keyof typeof PACKS;

/** Pack of each effect. */
const PACK_OF = Object.fromEntries(
  (Object.keys(PACKS) as Pack[]).flatMap((pack) => Object.keys(PACKS[pack]).map((type) => [type, pack])),
) as Record<string, Pack | undefined>;

const TRAITS: Record<string, EffectTraits> = {
  ...LIGHT_TRAITS,
  ...COLOR_TRAITS,
  ...FOCUS_TRAITS,
  ...DISTORT_TRAITS,
  ...RETRO_TRAITS,
  ...ART_TRAITS,
  ...PARTICLES_TRAITS,
  ...MOTION_TRAITS,
  ...REVEAL_TRAITS,
};

const having = (trait: keyof EffectTraits) =>
  Object.fromEntries(Object.entries(TRAITS).flatMap(([type, t]) => (t[trait] ? [[type, true]] : []))) as Partial<Record<EffectType, true>>;

export const PACK_HEAVY = having('heavy');
export const PACK_KEEPS_RECT = having('keepsRect');
export const PACK_MOVING = having('moving');
export const PACK_JUMPS = having('jumps');

export function buildPackEffect(effect: ResolvedEffect, env: PackEnv): PackStep | null {
  'worklet';
  switch (PACK_OF[effect.type]) {
    case 'light':
      return buildLight(effect, env);
    case 'color':
      return buildColor(effect, env);
    case 'focus':
      return buildFocus(effect, env);
    case 'distort':
      return buildDistort(effect, env);
    case 'retro':
      return buildRetro(effect, env);
    case 'art':
      return buildArt(effect, env);
    case 'particles':
      return buildParticles(effect, env);
    case 'motion':
      return buildMotion(effect, env);
    case 'reveal':
      return buildReveal(effect, env);
    default:
      return null;
  }
}
