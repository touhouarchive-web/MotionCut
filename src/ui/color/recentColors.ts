import { create } from 'zustand';

import { pushRecent } from './colorMath';

/** Colours used in this session, shared by every picker. */
export const useRecentColors = create<{ colors: string[]; push: (hex: string) => void }>()((set) => ({
  colors: [],
  push: (hex) => set((s) => (s.colors[0] === hex ? s : { colors: pushRecent(s.colors, hex) })),
}));
