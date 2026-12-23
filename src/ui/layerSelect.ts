import { useShallow } from 'zustand/react/shallow';

import type { AnyAnimatable } from '@/engine/propertyPath';
import { getAnimatable } from '@/engine/propertyPath';
import type { ProjectState } from '@/engine/storeTypes';
import type { ID, Layer, PropertyPath } from '@/engine/types';
import { useProjectStore } from '@/engine/useProjectStore';

export function selectLayer(s: ProjectState, layerId: ID): Layer | null {
  if (!s.project || !s.activeCompId) return null;
  return s.project.comps[s.activeCompId]?.layers[layerId] ?? null;
}

/**
 * The live animatables of a layer. Immer keeps untouched ones identical, so a
 * control re-renders only when ITS property changes. Missing paths are left out.
 */
export function useAnimatables(layerId: ID, paths: readonly PropertyPath[]): AnyAnimatable[] {
  return useProjectStore(
    useShallow((s) => {
      const layer = selectLayer(s, layerId);
      if (!layer) return EMPTY;
      const found: AnyAnimatable[] = [];
      for (const path of paths) {
        const a = getAnimatable(layer, path);
        if (a) found.push(a);
      }
      return found;
    }),
  );
}

export function useAnimatable(layerId: ID, path: PropertyPath): AnyAnimatable | null {
  return useProjectStore((s) => {
    const layer = selectLayer(s, layerId);
    return layer ? getAnimatable(layer, path) : null;
  });
}

export function useLayerTiming(layerId: ID): { start: number; duration: number; locked: boolean; fps: number } {
  return useProjectStore(
    useShallow((s) => {
      const layer = selectLayer(s, layerId);
      return {
        start: layer?.start ?? 0,
        duration: layer?.duration ?? 0,
        locked: layer?.locked ?? false,
        fps: s.project?.fps ?? 30,
      };
    }),
  );
}

const EMPTY: AnyAnimatable[] = [];
