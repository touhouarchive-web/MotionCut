import { create } from 'zustand';

import type { HistoryStore } from './storeTypes';
import { finishGesture, isGestureActive, joinSteps, useProjectStore } from './useProjectStore';

const history = useProjectStore.temporal;

/** Undo and redo of the project. A gesture that is still open is closed first. */
export const useHistoryStore = create<HistoryStore>()(() => ({
  canUndo: history.getState().pastStates.length > 0,
  canRedo: history.getState().futureStates.length > 0,
  undo: () => {
    if (isGestureActive()) finishGesture();
    history.getState().undo();
  },
  redo: () => {
    if (isGestureActive()) finishGesture();
    history.getState().redo();
  },
  join: joinSteps,
  clear: () => history.getState().clear(),
}));

history.subscribe((h) => {
  const canUndo = h.pastStates.length > 0;
  const canRedo = h.futureStates.length > 0;
  const now = useHistoryStore.getState();
  if (now.canUndo !== canUndo || now.canRedo !== canRedo) useHistoryStore.setState({ canUndo, canRedo });
});
