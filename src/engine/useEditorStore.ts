import { create } from 'zustand';

import type { EditorStore } from './storeTypes';

export const MIN_PX_PER_SECOND = 4;
export const MAX_PX_PER_SECOND = 1200;
export const DEFAULT_PX_PER_SECOND = 48;

/** What a new project starts from. View preferences and the clipboards survive. */
const perProject = {
  selectedLayerIds: [],
  selectedKeyframe: null,
  activeMaskId: null,
  fullscreen: false,
  drawMode: null,
  unfinishedPath: null,
} satisfies Partial<EditorStore>;

export const useEditorStore = create<EditorStore>()((set) => ({
  ...perProject,
  pxPerSecond: DEFAULT_PX_PER_SECOND,
  snapping: true,
  showGrid: false,
  showSafeMargins: false,
  clipboard: [],
  easingClipboard: null,

  select: (id, additive = false) =>
    set((s) => {
      if (id === null) {
        if (s.selectedLayerIds.length === 0 && !s.selectedKeyframe && !s.activeMaskId) return s;
        return { selectedLayerIds: [], selectedKeyframe: null, activeMaskId: null };
      }
      let ids: string[];
      if (additive) {
        ids = s.selectedLayerIds.includes(id)
          ? s.selectedLayerIds.filter((x) => x !== id)
          : [...s.selectedLayerIds, id];
      } else {
        if (s.selectedLayerIds.length === 1 && s.selectedLayerIds[0] === id) return s;
        ids = [id];
      }
      return {
        selectedLayerIds: ids,
        selectedKeyframe:
          s.selectedKeyframe && ids.includes(s.selectedKeyframe.layerId) ? s.selectedKeyframe : null,
        activeMaskId: null,
      };
    }),
  selectMany: (ids) =>
    set({ selectedLayerIds: [...new Set(ids)], selectedKeyframe: null, activeMaskId: null }),
  selectKeyframe: (kf) => set({ selectedKeyframe: kf }),
  setActiveMask: (maskId) => set({ activeMaskId: maskId }),
  setPxPerSecond: (v) => {
    if (!Number.isFinite(v)) return;
    set({ pxPerSecond: Math.min(MAX_PX_PER_SECOND, Math.max(MIN_PX_PER_SECOND, v)) });
  },
  toggle: (key) => set((s) => ({ [key]: !s[key] })),
  setDrawMode: (mode) => set({ drawMode: mode }),
  keepUnfinishedPath: (drawing) => set({ unfinishedPath: drawing }),
  copyLayers: (layers) => set({ clipboard: JSON.parse(JSON.stringify(layers)) as typeof layers }),
  copyEasing: (easing) => set({ easingClipboard: JSON.parse(JSON.stringify(easing)) as typeof easing }),
  resetForProject: () => set({ ...perProject }),
}));

/** Two of the drawing tools work on the selected layer, so they end when it is let go of or deleted. */
useEditorStore.subscribe((s, before) => {
  if (s.drawMode !== 'editPath' && s.drawMode !== 'maskPath') return;
  if (s.selectedLayerIds[0] !== before.selectedLayerIds[0]) useEditorStore.setState({ drawMode: null });
});

/** Finished, cancelled or replaced by another tool: whichever way the pen is put down, its path goes. */
useEditorStore.subscribe((s, before) => {
  if (s.unfinishedPath && s.drawMode !== before.drawMode) useEditorStore.setState({ unfinishedPath: null });
});
