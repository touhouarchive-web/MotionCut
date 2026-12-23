import { EFFECT_LIST, type EffectDefinition } from '@/engine/effectRegistry';
import type { EffectType } from '@/engine/types';

/** These have tools of their own in the dock. */
const OWN_TOOL: ReadonlySet<EffectType> = new Set<EffectType>(['filter', 'colorAdjust', 'chromaKey', 'directionalBlur']);

/**
 * What the effects panel offers. On "everything below" (an adjustment layer)
 * the edge effects are left out: they need the outline of one layer. Motion
 * blur is a dock tool only for single clips, so there it appears here.
 */
export function effectChoices(wholePicture: boolean): EffectDefinition[] {
  return EFFECT_LIST.filter((e) => {
    if (wholePicture) return e.category !== 'edge' && e.category !== 'key' && e.category !== 'color';
    return !OWN_TOOL.has(e.type);
  });
}
