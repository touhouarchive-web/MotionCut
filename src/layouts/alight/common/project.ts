import { useShallow } from 'zustand/react/shallow';

import { activeComp, layerStack } from '@/engine/selectors';
import type { Composition, ID, Layer, LayerOf, LayerType, MediaAsset, Project, Track } from '@/engine/types';
import { useEditorStore } from '@/engine/useEditorStore';
import { useProjectStore } from '@/engine/useProjectStore';

export const getProject = (): Project | null => useProjectStore.getState().project;
export const getComp = (): Composition | null => activeComp(useProjectStore.getState());
export const getLayer = (id: ID | null | undefined): Layer | null =>
  (id ? getComp()?.layers[id] : null) ?? null;
export const getTrackOf = (layer: Layer): Track | null =>
  getComp()?.tracks.find((t) => t.id === layer.trackId) ?? null;
/** Layer ids of the open composition, front (top row) first. */
export const getStackIds = (): ID[] => {
  const comp = getComp();
  return comp ? layerStack(comp).map((row) => row.layer.id) : [];
};

export function useActiveComp(): Composition | null {
  return useProjectStore(activeComp);
}

export function useLayer(id: ID | null): Layer | null {
  return useProjectStore((s) => (id ? activeComp(s)?.layers[id] : null) ?? null);
}

/** The layer, if it is of the given type. */
export function useLayerOf<T extends LayerType>(id: ID | null, type: T): LayerOf<T> | null {
  const layer = useLayer(id);
  return layer?.type === type ? (layer as LayerOf<T>) : null;
}

export function useCompSize(): { width: number; height: number } {
  return useProjectStore(
    useShallow((s) => {
      const comp = activeComp(s);
      return { width: comp?.width ?? 1080, height: comp?.height ?? 1920 };
    }),
  );
}

export function useFps(): number {
  return useProjectStore((s) => s.project?.fps ?? 30);
}

export function useAsset(id: ID | null): MediaAsset | null {
  return useProjectStore((s) => (id ? s.project?.assets[id] : null) ?? null);
}

/** Selected ids that exist in the open composition. */
export function useSelectedIds(): ID[] {
  const ids = useEditorStore((s) => s.selectedLayerIds);
  return useProjectStore(
    useShallow((s) => {
      const layers = activeComp(s)?.layers;
      return layers ? ids.filter((id) => layers[id]) : [];
    }),
  );
}

/** The one selected layer, or null for none or several. */
export function useSingleSelection(): ID | null {
  const ids = useSelectedIds();
  return ids.length === 1 ? ids[0]! : null;
}
