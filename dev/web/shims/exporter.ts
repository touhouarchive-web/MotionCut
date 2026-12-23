import { setExporting } from '@/media/export/exportState';
import type { StartExport } from '@/media/types';

export { isExporting, useExportState } from '@/media/export/exportState';

/**
 * There is no encoder in a browser. For looking at the export screens, this
 * stand-in counts to 100% and ends the way `__mcExport` says:
 *   { seconds?: number, message?: string, error?: string }
 */
type Script = { seconds?: number; message?: string; error?: string };

export const startExport: StartExport = (_project, _settings, onProgress) => {
  const script = (globalThis as { __mcExport?: Script }).__mcExport ?? {};
  const steps = Math.max(1, Math.round((script.seconds ?? 2) * 10));
  let step = 0;
  let timer: ReturnType<typeof setInterval> | undefined;
  let stop: () => void = () => undefined;
  setExporting(true);
  const done = new Promise<string>((resolve, reject) => {
    const end = () => {
      clearInterval(timer);
      setExporting(false);
    };
    stop = () => {
      end();
      onProgress({ phase: 'cancelled', progress: step / steps });
      reject(new Error('Export cancelled'));
    };
    timer = setInterval(() => {
      step += 1;
      if (script.error && step > steps / 2) {
        end();
        onProgress({ phase: 'error', progress: step / steps, message: script.error });
        reject(new Error(script.error));
      } else if (step < steps) {
        onProgress({ phase: step < steps * 0.1 ? 'preparing' : 'rendering', progress: step / steps, message: script.message });
      } else {
        end();
        const uri = 'file:///exports/harness.mp4';
        onProgress({ phase: 'done', progress: 1, uri, message: script.message });
        resolve(uri);
      }
    }, 100);
  });
  return { done, cancel: () => stop() };
};
