import { create } from 'zustand';

export type LayoutMode = 'capcut' | 'alight_motion';

export type LayoutModeStore = {
  mode: LayoutMode;
  setMode: (mode: LayoutMode) => void;
  toggle: () => void;
};

/** Which skin is showing. The app shell loads and saves it; the engine never reads it. */
export const useLayoutModeStore = create<LayoutModeStore>()((set) => ({
  mode: 'capcut',
  setMode: (mode) => set({ mode }),
  toggle: () => set((s) => ({ mode: s.mode === 'capcut' ? 'alight_motion' : 'capcut' })),
}));
