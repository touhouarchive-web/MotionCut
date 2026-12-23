import { EASING_PRESETS, easingLabel, sameEasing } from '@/engine/bezierMath';
import type { Easing } from '@/engine/types';

/** The three kinds of curve offered beside the docked graph. */
export type Family = 'bezier' | 'spring' | 'steps';

type Preset = { id: string; label: string; easing: Easing };

const preset = (id: string): Preset[] => EASING_PRESETS.filter((p) => p.id === id);
const SPRINGS = ['bounceOut', 'elasticOut', 'bounceIn', 'elasticIn', 'bounceInOut', 'elasticInOut'];
const STEP_COUNTS = [4, 8, 12, 24, 2, 6, 16, 60];

/** In the order of use: the first four fit on the screen. */
export const FAMILY_PRESETS: Record<Family, Preset[]> = {
  bezier: EASING_PRESETS.filter((p) => familyOf(p.easing) === 'bezier'),
  spring: SPRINGS.flatMap(preset),
  steps: STEP_COUNTS.map((count) => ({
    id: `steps${count}`,
    label: `${count} steps`,
    easing: { type: 'steps', count },
  })),
};

export const FAMILY_DEFAULT: Record<Family, Easing> = {
  bezier: { type: 'bezier', p: [0.42, 0, 0.58, 1] },
  spring: { type: 'bounce', mode: 'out', bounces: 3, decay: 0.25 },
  steps: { type: 'steps', count: 8 },
};

export function familyOf(easing: Easing): Family {
  if (easing.type === 'steps') return 'steps';
  return easing.type === 'elastic' || easing.type === 'bounce' ? 'spring' : 'bezier';
}

/** Index in the family's list, or -1. Step counts have to match; tuned springs belong to their preset. */
export function presetIndex(easing: Easing): number {
  return FAMILY_PRESETS[familyOf(easing)].findIndex(({ easing: p }) =>
    p.type === 'steps' && easing.type === 'steps' ? p.count === easing.count : sameEasing(p, easing),
  );
}

/** The preset before or after the current one, going round at the ends. */
export function neighbourPreset(easing: Easing, by: 1 | -1): Easing {
  const list = FAMILY_PRESETS[familyOf(easing)];
  const at = presetIndex(easing);
  const next = at < 0 ? (by > 0 ? 0 : list.length - 1) : (at + by + list.length) % list.length;
  return list[next]?.easing ?? easing;
}

export function familyLabel(easing: Easing): string {
  return easing.type === 'steps' ? `${easing.count} steps` : easingLabel(easing);
}
