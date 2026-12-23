import { create } from 'zustand';

import { useProjectStore } from '@/engine/useProjectStore';

import { EFFECT_CHOICES, type EffectChoice } from './samples';

/** Effects added since the app was opened, newest first. */
const useUsed = create<{ ids: string[] }>()(() => ({ ids: [] }));

export const rememberEffect = (id: string) => useUsed.setState((s) => ({ ids: [id, ...s.ids.filter((other) => other !== id)] }));

/** The last effects that were added, then others that this project uses. */
export function recentEffects(limit: number): EffectChoice[] {
  const { project } = useProjectStore.getState();
  const inProject = Object.values(project?.comps ?? {})
    .flatMap((comp) => Object.values(comp.layers))
    .flatMap((layer) => layer.effects.map((e) => (e.type === 'filter' ? `filter:${e.preset}` : e.type)));
  const ids = [...new Set([...useUsed.getState().ids, ...inProject])];
  return ids.flatMap((id) => EFFECT_CHOICES.find((c) => c.id === id) ?? []).slice(0, limit);
}
