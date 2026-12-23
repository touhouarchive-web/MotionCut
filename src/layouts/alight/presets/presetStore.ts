import { create } from 'zustand';

import { createId } from '@/engine/ids';
import type { Layer, Project } from '@/engine/types';
import { loadSettings, saveSettings } from '@/media/persistence';
import { toast } from '@/ui';

import { presetOf, readPresets, type StylePreset } from './stylePresets';

type PresetStore = {
  /** The user's own presets, newest first; null until they have been read. */
  presets: StylePreset[] | null;
  load: () => Promise<void>;
  add: (project: Project, layer: Layer, name: string) => Promise<void>;
  remove: (id: string) => Promise<void>;
};

/** Saved looks belong to the app, not to a project, so they live in its settings file. */
export const usePresetStore = create<PresetStore>()((set, get) => {
  const write = async (presets: StylePreset[]) => {
    const before = get().presets;
    set({ presets });
    try {
      await saveSettings({ stylePresets: presets });
    } catch {
      set({ presets: before });
      toast('The preset could not be saved. Is the phone out of storage?', { kind: 'error' });
    }
  };
  const load = async () => {
    if (get().presets !== null) return;
    set({ presets: readPresets((await loadSettings()).stylePresets) });
  };
  return {
    presets: null,
    load,
    add: async (project, layer, name) => {
      await load();
      await write([presetOf(project, layer, createId('preset'), name), ...(get().presets ?? [])]);
    },
    remove: async (id) => {
      await load();
      await write((get().presets ?? []).filter((p) => p.id !== id));
    },
  };
});
