import { create } from 'zustand';

import type { ID } from '@/engine/types';

import type { MenuId, PanelId } from '../Dock/dockConfig';

/**
 * Which menu or panel is open. Nothing here describes the project: closing the
 * layout loses only what is open on screen.
 */
type CapCutUi = {
  menu: MenuId | null;
  panel: PanelId | null;
  /** The tab the panel was asked to open on; panels change it as the user does. */
  tab: string | null;
  /** The outgoing clip whose transition is being edited. */
  transitionFor: ID | null;
  /** Tapping clips adds to the selection. */
  multi: boolean;
  /** A running job that blocks others: its caption. */
  busy: string | null;

  openMenu: (menu: MenuId | null) => void;
  openPanel: (panel: PanelId, tab?: string) => void;
  setTab: (tab: string) => void;
  openTransition: (leftClip: ID) => void;
  closePanel: () => void;
  setMulti: (on: boolean) => void;
  setBusy: (label: string | null) => void;
  reset: () => void;
};

/** What appears under the finger takes no touches for this long: they were meant for what was there before. */
export const DOUBLE_TAP_MS = 260;

const CLOSED = { menu: null, panel: null, tab: null, transitionFor: null, multi: false, busy: null };

export const useCapCutUi = create<CapCutUi>()((set) => ({
  ...CLOSED,
  openMenu: (menu) => set({ menu, panel: null, tab: null, transitionFor: null }),
  openPanel: (panel, tab) => set({ panel, tab: tab ?? null, transitionFor: null }),
  setTab: (tab) => set({ tab }),
  openTransition: (leftClip) => set({ panel: 'transition', tab: null, transitionFor: leftClip }),
  closePanel: () => set({ panel: null, tab: null, transitionFor: null }),
  setMulti: (multi) => set({ multi, panel: null, tab: null, transitionFor: null }),
  setBusy: (busy) => set({ busy }),
  reset: () => set(CLOSED),
}));

/**
 * Runs one job at a time. A second tap while something is importing or
 * decoding does nothing, so no button can be fired twice.
 */
export async function runExclusive(
  label: string,
  job: () => Promise<void> | void,
  onError: (message: string) => void,
): Promise<boolean> {
  if (useCapCutUi.getState().busy !== null) return false;
  useCapCutUi.setState({ busy: label });
  try {
    await job();
    return true;
  } catch (error) {
    onError(error instanceof Error && error.message ? error.message : 'Something went wrong');
    return false;
  } finally {
    useCapCutUi.setState({ busy: null });
  }
}
