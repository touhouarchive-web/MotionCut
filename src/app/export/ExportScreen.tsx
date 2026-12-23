import { useCallback, useEffect, useRef, useState } from 'react';

import { useProjectStore } from '@/engine/useProjectStore';
import { startExport } from '@/media/exporter';
import { usePlayback } from '@/media/PlaybackProvider';
import type { ExportJob, ExportProgress, ExportSettings } from '@/media/types';
import { confirm, haptics, toast, useBackHandler } from '@/ui';

import { recordError } from '../lib/errorLog';
import { closeExport, useNavigation } from '../navigation';
import { ExportFailed, ExportFinished } from './ExportOutcome';
import { ExportProgressView } from './ExportProgressView';
import { ExportSheet } from './ExportSheet';
import { rememberExportSettings } from './lastSettings';
import { usePreviewImage } from './usePreviewImage';

type Stage =
  | { name: 'settings' }
  | { name: 'running'; settings: ExportSettings; startedAt: number }
  | { name: 'done'; settings: ExportSettings; uri: string; message: string | null }
  | { name: 'failed'; message: string };

/** Settings, progress and result of one export. Stays mounted above both layouts. */
export function ExportScreen() {
  const open = useNavigation((s) => s.exportOpen);
  const { pause } = usePlayback();
  const image = usePreviewImage(open);
  const [stage, setStage] = useState<Stage>({ name: 'settings' });
  const [progress, setProgress] = useState<ExportProgress>({ phase: 'preparing', progress: 0 });
  const job = useRef<ExportJob | null>(null);
  const mounted = useRef(true);

  useEffect(() => {
    if (!open) return;
    pause();
    setStage({ name: 'settings' });
  }, [open, pause]);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      job.current?.cancel();
    };
  }, []);

  const start = useCallback(
    (settings: ExportSettings) => {
      const { project } = useProjectStore.getState();
      if (!project || job.current) return;
      pause();
      rememberExportSettings(settings);
      setProgress({ phase: 'preparing', progress: 0 });
      setStage({ name: 'running', settings, startedAt: Date.now() });

      let cancelled = false;
      // Anything that turned out differently: other settings, photos left out, no room in the gallery.
      let message: string | null = null;
      const running = startExport(project, settings, (p) => {
        if (!mounted.current) return;
        if (p.phase === 'cancelled') cancelled = true;
        if (p.phase === 'done') message = p.message ?? null;
        // One render per percent is enough: the export itself needs the CPU.
        setProgress((old) =>
          old.phase === p.phase && Math.floor(old.progress * 100) === Math.floor(p.progress * 100) ? old : p,
        );
      });
      job.current = {
        done: running.done,
        cancel: () => {
          cancelled = true;
          running.cancel();
        },
      };
      running.done
        .then(
          (uri) => {
            if (!mounted.current) return;
            haptics.success();
            setStage({ name: 'done', settings, uri, message });
          },
          (error: unknown) => {
            if (!cancelled) recordError(error, 'export');
            if (!mounted.current) return;
            if (cancelled) {
              setStage({ name: 'settings' });
              toast('Export cancelled');
            } else {
              haptics.warning();
              setStage({ name: 'failed', message: error instanceof Error ? error.message : String(error) });
            }
          },
        )
        .finally(() => {
          job.current = null;
        });
    },
    [pause],
  );

  const askToCancel = useCallback(async () => {
    const stop = await confirm({
      title: 'Stop exporting?',
      message: 'The unfinished video will be deleted.',
      confirmLabel: 'Stop',
      cancelLabel: 'Keep going',
      destructive: true,
    });
    if (stop) job.current?.cancel();
  }, []);

  // The settings sheet handles its own back press. While rendering, back asks first.
  useBackHandler(open && stage.name !== 'settings', () => {
    if (stage.name === 'running') void askToCancel();
    else closeExport();
  });

  return (
    <>
      <ExportSheet visible={open && stage.name === 'settings'} onClose={closeExport} onStart={start} />
      {open && stage.name === 'running' ? (
        <ExportProgressView
          settings={stage.settings}
          startedAt={stage.startedAt}
          progress={progress}
          image={image}
          onCancel={() => void askToCancel()}
        />
      ) : null}
      {open && stage.name === 'done' ? (
        <ExportFinished
          uri={stage.uri}
          settings={stage.settings}
          message={stage.message}
          image={image}
          onClose={closeExport}
        />
      ) : null}
      {open && stage.name === 'failed' ? (
        <ExportFailed
          message={stage.message}
          onRetry={() => setStage({ name: 'settings' })}
          onClose={closeExport}
        />
      ) : null}
    </>
  );
}
