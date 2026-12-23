/**
 * Whether an export is running. The preview reads this and lets go of its video
 * decoders meanwhile: phones have only a few, and the export needs them.
 */
import { create } from 'zustand';

export type ExportState = { exporting: boolean };

export const useExportState = create<ExportState>()(() => ({ exporting: false }));

export function isExporting(): boolean {
  return useExportState.getState().exporting;
}

export function setExporting(exporting: boolean): void {
  if (isExporting() !== exporting) useExportState.setState({ exporting });
}

/** Calls back on every change; returns the unsubscribe function. */
export function onExportingChange(listener: (exporting: boolean) => void): () => void {
  return useExportState.subscribe((state, before) => {
    if (state.exporting !== before.exporting) listener(state.exporting);
  });
}

/** Resolves once no export is running. */
export function whenNotExporting(): Promise<void> {
  if (!isExporting()) return Promise.resolve();
  return new Promise((resolve) => {
    const off = onExportingChange((exporting) => {
      if (exporting) return;
      off();
      resolve();
    });
  });
}
