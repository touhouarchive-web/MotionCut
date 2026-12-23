import { useProjectStore } from '@/engine/useProjectStore';

import { type MenuItem, menuItems } from '../../effects/catalog';
import { useMenuStore } from '../../effects/menuStore';

/** What was added last, then other effects that this project uses. */
export function recentItems(limit: number): MenuItem[] {
  const { project } = useProjectStore.getState();
  const inProject = Object.values(project?.comps ?? {})
    .flatMap((comp) => Object.values(comp.layers))
    .flatMap((layer) => layer.effects.map((e) => (e.type === 'filter' ? `filter:${e.preset}` : e.type)));
  return menuItems([...new Set([...useMenuStore.getState().recent, ...inProject])]).slice(0, limit);
}
