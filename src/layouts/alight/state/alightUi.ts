import { create } from 'zustand';

import type { ID, PropertyPath } from '@/engine/types';

import type { SectionId } from '../Dock/sections';

export type AddTab = 'shape' | 'media' | 'audio' | 'object';
export type MenuId = 'layer' | 'copy' | 'view' | 'rail';
/** What the keyframe, curve and "..." buttons of the left rail act on. Set by the open section. */
export type RailTarget = {
  paths: PropertyPath[];
  title: string;
  /** Values that "Reset" goes back to. Without them there is nothing to reset. */
  reset: Record<PropertyPath, number | string> | null;
};

/**
 * What is open in this skin. Only view state lives here; anything about the
 * project belongs to the engine stores.
 */
type AlightUi = {
  addOpen: boolean;
  addTab: AddTab;
  section: SectionId | null;
  /** The curve editor, in place of the open section's controls. */
  curve: boolean;
  rail: RailTarget | null;
  /** The section's own target, kept while the curve of one of its properties is open. */
  homeRail: RailTarget | null;
  /** The stretch between two keyframes that the curve editor shows, layer-local seconds. */
  segment: { from: number; to: number } | null;
  menu: MenuId | null;
  /** The full-screen effect browser. */
  browser: boolean;
  /** The effect whose controls are unfolded in the Effects section. */
  effectId: ID | null;
  settingsOpen: boolean;
  /** Tapping rows adds to the selection instead of replacing it. */
  picking: boolean;

  openAdd: (tab?: AddTab) => void;
  setAddTab: (tab: AddTab) => void;
  closeAdd: () => void;
  openSection: (section: SectionId) => void;
  closeSection: () => void;
  setCurve: (open: boolean) => void;
  /** Opens the curve editor for other properties than the section's own. */
  editCurve: (target: RailTarget) => void;
  setRail: (rail: RailTarget | null) => void;
  setSegment: (segment: { from: number; to: number } | null) => void;
  setMenu: (menu: MenuId | null) => void;
  setBrowser: (open: boolean) => void;
  setEffect: (id: ID | null) => void;
  setSettingsOpen: (open: boolean) => void;
  setPicking: (on: boolean) => void;
  /** Closes every surface. */
  closeAll: () => void;
};

const closed = {
  addOpen: false,
  section: null,
  curve: false,
  rail: null,
  homeRail: null,
  segment: null,
  menu: null,
  browser: false,
  effectId: null,
  settingsOpen: false,
  picking: false,
};

export const useAlightUi = create<AlightUi>()((set) => ({
  ...closed,
  addTab: 'shape',

  openAdd: (tab) => set((s) => ({ ...closed, addOpen: true, addTab: tab ?? s.addTab })),
  setAddTab: (addTab) => set({ addTab }),
  closeAdd: () => set({ addOpen: false }),
  openSection: (section) => set({ ...closed, section }),
  closeSection: () => set({ section: null, curve: false, rail: null, homeRail: null, menu: null, browser: false, effectId: null }),
  setCurve: (curve) =>
    set((s) => (curve ? { curve, homeRail: s.rail, menu: null } : { curve, rail: s.homeRail ?? s.rail, homeRail: null, menu: null })),
  editCurve: (rail) => set((s) => ({ curve: true, homeRail: s.homeRail ?? s.rail, rail, menu: null })),
  setRail: (rail) => set((s) => ({ rail, homeRail: s.curve ? rail : null })),
  setSegment: (segment) => set({ segment }),
  setMenu: (menu) => set({ menu }),
  setBrowser: (browser) => set({ browser }),
  setEffect: (effectId) => set({ effectId }),
  setSettingsOpen: (settingsOpen) => set(settingsOpen ? { settingsOpen, addOpen: false, menu: null } : { settingsOpen }),
  setPicking: (picking) => set(picking ? { ...closed, picking } : { picking }),
  closeAll: () => set(closed),
}));
