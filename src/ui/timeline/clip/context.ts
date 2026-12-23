import { createContext, useContext } from 'react';
import type { SharedValue } from 'react-native-reanimated';

import type { ID } from '@/engine/types';

/** From a ClipBar to the strips and diamonds drawn on it. */
export type ClipContextValue = {
  layerId: ID;
  selected: boolean;
  locked: boolean;
  /** Seconds worth drawing beyond the clip's ends, because a trim handle could reveal them. */
  spare: number;
  /** px between the bar's live left edge and its laid-out one, while the start is being trimmed. */
  contentShift: SharedValue<number>;
  /** Highlighted stretch between two keyframes, clip-local seconds. */
  segment: { from: number; to: number } | null;
};

export const ClipContext = createContext<ClipContextValue | null>(null);
export const useClipContext = (): ClipContextValue | null => useContext(ClipContext);
