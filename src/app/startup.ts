import { loadAsync } from 'expo-font';
import { useEffect, useState } from 'react';

import { loadFontMap } from '@/canvas/fonts';
import { useLayoutModeStore } from '@/engine/layoutModeStore';
import { loadSettings, saveSettings } from '@/media/persistence';
import { iconFont } from '@/ui';

import { restoreExportSettings } from './export/lastSettings';
import { recordError } from './lib/errorLog';
import { startSessionLog } from './lib/sessionLog';

/** A slow or broken font must never keep the app on its splash screen. */
const LONGEST_WAIT_MS = 5000;

async function restoreSettings(): Promise<void> {
  const settings = await loadSettings();
  restoreExportSettings(settings.exportSettings);
  if (settings.layoutMode) useLayoutModeStore.getState().setMode(settings.layoutMode);
  useLayoutModeStore.subscribe((state, before) => {
    if (state.mode === before.mode) return;
    saveSettings({ layoutMode: state.mode }).catch((e: unknown) => recordError(e, 'save settings'));
  });
}

let starting: Promise<void> | null = null;

function start(): Promise<void> {
  startSessionLog();
  const job = (where: string, work: Promise<unknown>) => work.catch((e: unknown) => recordError(e, where));
  const everything = Promise.all([
    job('settings', restoreSettings()),
    job('icon font', loadAsync(iconFont)),
    job('project fonts', loadFontMap()),
  ]);
  return Promise.race([
    everything.then(() => undefined),
    new Promise<void>((resolve) => setTimeout(resolve, LONGEST_WAIT_MS)),
  ]);
}

/** True once settings and fonts are in, so the first screen appears complete. */
export function useStartup(): boolean {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let active = true;
    starting ??= start();
    void starting.then(() => {
      if (active) setReady(true);
    });
    return () => {
      active = false;
    };
  }, []);
  return ready;
}
