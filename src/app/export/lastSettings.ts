import { saveSettings } from '@/media/persistence';
import type { ExportSettings } from '@/media/types';

import { recordError } from '../lib/errorLog';

let last: ExportSettings | null = null;

/** Called once at startup with what is on disk. */
export function restoreExportSettings(settings: ExportSettings | null): void {
  last = settings;
}

export function lastExportSettings(): ExportSettings | null {
  return last;
}

export function rememberExportSettings(settings: ExportSettings): void {
  last = settings;
  saveSettings({ exportSettings: settings }).catch((e: unknown) => recordError(e, 'save settings'));
}
