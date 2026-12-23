import { PACK_HEAVY, PACK_MOVING } from '@/canvas/effects/packs';
import type { EffectType } from '@/engine/types';

import type { MenuItem } from './catalog';

const CORE: Partial<Record<EffectType, true>> = { grain: true, wave: true, glitch: true };

/** Does it change with time alone? */
export const movesByItself = (item: MenuItem): boolean => item.steps.some((s) => PACK_MOVING[s.type] ?? CORE[s.type] ?? false);

const CORE_HEAVY: Partial<Record<EffectType, true>> = {
  gaussianBlur: true, directionalBlur: true, zoomBlur: true, glow: true, dropShadow: true, border: true, mosaicTile: true,
};

/** Takes several passes to draw. */
export const isHeavy = (item: MenuItem): boolean => item.steps.some((s) => PACK_HEAVY[s.type] ?? CORE_HEAVY[s.type] ?? false);
