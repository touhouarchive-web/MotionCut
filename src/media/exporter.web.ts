/** Browser twin: there is no video encoder, and it says so. */
import type { StartExport } from './types';

export { isExporting, useExportState } from './export/exportState';

export const startExport: StartExport = (_project, _settings, onProgress) => {
  const message = 'Exporting works in the Android app, not in the browser.';
  const done = Promise.resolve().then((): string => {
    onProgress({ phase: 'error', progress: 0, message });
    throw new Error(message);
  });
  return { cancel: () => {}, done };
};
