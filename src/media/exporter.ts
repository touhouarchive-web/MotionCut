/**
 * Renders a project to an MP4 file and saves it to the gallery.
 *
 * Preparing (retimed copies of clips) → rendering (render/loop.ts drives
 * render/session.ts) → saving. The preview gives up its decoders meanwhile,
 * see export/exportState.ts.
 */
import { Directory, File, Paths } from 'expo-file-system';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';

import { loadFontMap } from '@/canvas/fonts';
import { compileScene } from '@/engine/compileScene';
import type { MediaAsset, Project } from '@/engine/types';
import { convertSound, ensureBaked, resolveSound, resolveVideo } from './bakeStore';
import {
  AUDIO_CHANNELS,
  AUDIO_SAMPLE_RATE,
  audioBitRate,
  chooseEncoder,
  estimateBytes,
  type EncoderChoice,
} from './export/config';
import { isExporting, setExporting } from './export/exportState';
import { exportFileName } from './export/files/paths';
import { fileIndex, readIndex } from './export/files/videoIndex';
import { saveToGallery } from './export/gallery';
import { clipFailure, clockText, errorMessage, isAbort, isAudioFailure, readableError } from './export/messages';
import { CancelledError, runRenderLoop } from './export/render/loop';
import { decoderLimit, planRender, stillSide, usedAssets } from './export/render/plan';
import { bufferCapacity, decodeLimit, openSession, type RenderSession, type RenderStats } from './export/render/session';
import { toPath } from './native/paths';
import { encoderConfigs, skiaVideo, skiaVideoLoadError, type VideoComposition } from './native/skiaVideo';
import { collectAudioClips, type AudioClip } from './playback/clips';
import { mediaLog } from './playback/log';
import { loadStill } from './playback/stills';
import { releasePreviewDecoders } from './playback/suspend';
import type { ExportProgress, ExportSettings, StartExport } from './types';

export { isExporting, useExportState } from './export/exportState';

const KEEP_AWAKE = 'motioncut-render';
const FOLDER = 'exports';
/** The preview closes its decoders on its own thread; give it a moment. */
const PREVIEW_RELEASE_MS = 350;
const PROGRESS_MS = 100;

/** Share of the progress bar for each phase. */
const PREPARED = 0.12;
const RENDERED = 0.98;

type Report = (phase: ExportProgress['phase'], progress: number) => void;
/** Tells the user something about the result. Shown while rendering and at the end. */
type Notes = { clear: () => void; add: (note: string) => void };

const log = (level: 'i' | 'w' | 'e', text: string): void => mediaLog(level, 'export', text);
const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** An empty folder for the new file. The last export stays there until now, for sharing. */
function exportFolder(): Directory {
  const folder = new Directory(Paths.cache, FOLDER);
  if (!folder.exists) folder.create({ intermediates: true, idempotent: true });
  for (const item of folder.list()) {
    try {
      item.delete();
    } catch (e) {
      log('w', `old export not deleted: ${errorMessage(e)}`);
    }
  }
  return folder;
}

function remove(file: File): void {
  try {
    if (file.exists) file.delete();
  } catch (e) {
    log('w', `partial file not deleted: ${errorMessage(e)}`);
  }
}

/** Looks before any work starts: a missing file would otherwise turn up as some decoder's error. */
function assertMediaExists(project: Project): void {
  const missing: string[] = [];
  for (const id of usedAssets(project)) {
    const asset = project.assets[id];
    if (!asset) {
      missing.push('A clip');
      continue;
    }
    if (!asset.uri.startsWith('file://')) continue;
    const file = new File(asset.uri);
    if (!file.exists || file.size === 0) missing.push(`“${asset.name}”`);
  }
  if (missing.length === 0) return;
  log('e', `missing: ${missing.join(', ')}`);
  throw new Error(
    missing.length === 1
      ? `${missing[0]} is missing from this project. Replace or delete it, then export again.`
      : `Files are missing from this project: ${missing.slice(0, 4).join(', ')}${missing.length > 4 ? ` and ${missing.length - 4} more` : ''}. Replace or delete them, then export again.`,
  );
}

/** The library mixes only the first two channels of a sound: of surround sound, that is everything but the voices. */
function convertSurround(project: Project): void {
  for (const id of usedAssets(project)) {
    const asset = project.assets[id];
    if (!asset?.hasAudio || !fileIndex(asset.uri)?.surround) continue;
    if (convertSound(asset.uri)) log('i', `${asset.name}: surround sound, mixing it to stereo first`);
  }
}

function soundTrack(clips: AudioClip[], duration: number): VideoComposition {
  return {
    duration,
    items: clips.map((clip, i) => ({
      id: `a${i}`,
      // A video item with sound stays silent if its file turns out to have none; an audio item would fail.
      kind: 'video' as const,
      path: toPath(clip.uri),
      compositionStartTime: clip.start,
      startTime: clip.srcIn,
      duration: clip.srcOut - clip.srcIn,
      audio: { volume: clip.volume },
    })),
  };
}

function pickEncoder(project: Project, settings: ExportSettings): EncoderChoice {
  if (!skiaVideo) throw new Error(`Video export is not available: ${skiaVideoLoadError() ?? 'the video engine did not load'}.`);
  const root = project.comps[project.rootCompId]!;
  const choice = chooseEncoder(root, settings, encoderConfigs);
  if (!choice) throw new Error("No video encoder on this phone accepted this project. Copy the details below and send them to us, or try another resolution or aspect ratio.");
  return choice;
}

function assertSpace(project: Project, choice: EncoderChoice, settings: ExportSettings, duration: number): void {
  const root = project.comps[project.rootCompId]!;
  const size = Math.min(choice.width, choice.height);
  // Our copy and the one in the gallery, for a moment at the same time.
  const needed = estimateBytes(root, { ...settings, resolution: size, fps: choice.fps }, duration) * 2 + 60e6;
  let free = Infinity;
  try {
    free = Paths.availableDiskSpace;
  } catch {
    // Unknown; the encoder will tell.
  }
  if (free > 0 && free < needed) {
    throw new Error(`This export needs about ${Math.ceil(needed / 1e6)} MB of free storage, and only ${Math.floor(free / 1e6)} MB is left.`);
  }
}

/**
 * The library doesn't report it when the end of the file can't be written, on a full
 * disk for example. So read the result: without its index it can't be played.
 */
function checkResult(file: File, frames: number, fps: number): void {
  if (!file.exists || file.size === 0) throw new Error('The phone wrote an empty video. Pick a lower resolution and try again.');
  const video = readIndex(file.uri)?.video;
  if (!video) {
    throw new Error('The end of the video could not be written. Free some storage on this phone, then try again.');
  }
  log('i', `file ${(file.size / 1e6).toFixed(1)} MB, ${video.width}x${video.height}, ${video.frameCount} of ${frames} frames, ${video.fps.toFixed(2)} fps`);
  // Encoders may drop a frame, but not a second of them.
  if (video.frameCount < frames - fps) throw new Error("The phone's video encoder left out part of the video. Pick a lower resolution and try again.");
}

function logStats(stats: RenderStats, started: number): void {
  const each = (ms: number) => (ms / Math.max(1, stats.frames)).toFixed(1);
  log(
    'i',
    `${stats.frames} frames in ${((Date.now() - started) / 1000).toFixed(1)}s; per frame: decode ${each(stats.decodeMs)}, draw ${each(stats.drawMs)}, ` +
      `encode ${each(stats.encodeMs)} ms; slowest ${stats.slowestMs} ms at frame ${stats.slowestFrame}`,
  );
  if (stats.late > 0) log('w', 'decoded pictures arrive late on this phone; waited for each of them');
  if (stats.unread > 0) log('w', `waiting for the GPU failed for ${stats.unread} frames`);
}

function nameList(names: string[]): string {
  const quoted = [...new Set(names)].map((n) => `“${n}”`);
  return quoted.length <= 3 ? quoted.join(', ') : `${quoted.slice(0, 2).join(', ')} and ${quoted.length - 2} more photos`;
}

async function render(
  project: Project,
  settings: ExportSettings,
  file: File,
  report: Report,
  notes: Notes,
  isCancelled: () => boolean,
): Promise<void> {
  const scene = compileScene(project);
  const compId = project.rootCompId;
  const choice = pickEncoder(project, settings);
  notes.clear();
  if (choice.message) notes.add(choice.message);

  const plan = planRender(scene, compId, choice.fps, (layer, asset) => resolveVideo(layer, asset, project.fps));
  const unprepared = plan.runs.flatMap((r) => r.clips).find((c) => c.retime);
  if (unprepared) {
    throw new Error(`“${project.assets[unprepared.assetId]?.name ?? 'A clip'}” is not ready yet. Wait for its speed change to finish, then try again.`);
  }
  const duration = plan.frameCount / choice.fps;
  assertSpace(project, choice, settings, duration);
  const sound = collectAudioClips(project, compId, resolveSound);
  const fonts = await loadFontMap();
  if (isCancelled()) throw new CancelledError();

  log(
    'i',
    `${choice.width}x${choice.height}@${choice.fps} ${(choice.bitRate / 1e6).toFixed(1)} Mbit/s ${choice.encoderName}, ` +
      `${plan.frameCount} frames, ${plan.runs.length} videos (up to ${decoderLimit(plan.runs)} at once), ${plan.images.length} images, ${sound.length} sounds`,
  );

  const photoSide = stillSide(plan.images, Math.min(4096, Math.max(2160, 2 * Math.max(choice.width, choice.height))));
  const leftOut: string[] = [];
  const started = Date.now();
  let session: RenderSession | null = null;
  try {
    session = await openSession(
      { scene, compId, fps: choice.fps, width: choice.width, height: choice.height, fonts },
      {
        outPath: toPath(file.uri),
        width: choice.width,
        height: choice.height,
        frameRate: choice.fps,
        bitRate: choice.bitRate,
        // Never leave this out: without a name, 0.10.1 builds a string from a null pointer and crashes.
        encoderName: choice.encoderName,
        audioBitRate: audioBitRate(settings.quality),
        audioSampleRate: AUDIO_SAMPLE_RATE,
        audioChannelCount: AUDIO_CHANNELS,
      },
      soundTrack(sound, duration),
      {
        isCancelled,
        timing: (uri) => fileIndex(uri)?.video ?? null,
        loadImage: async (assetId) => {
          const asset: MediaAsset | undefined = scene.assets[assetId];
          if (!asset) return null;
          try {
            return await loadStill(asset.uri, photoSide);
          } catch (e) {
            // The preview has no picture of it either, so go on without; but say so.
            log('e', `photo ${asset.name} left out: ${errorMessage(e)}`);
            leftOut.push(asset.name);
            return null;
          }
        },
      },
    );
    await runRenderLoop(plan, session.backend, {
      onProgress: (done) => report('rendering', PREPARED + (RENDERED - PREPARED) * (done / plan.frameCount)),
      isCancelled,
      maxOpen: decoderLimit(plan.runs),
      bufferFrames: bufferCapacity(plan.runs, decodeLimit(choice.width, choice.height)),
      onTrouble: (what) => log('w', what),
      describeFailure: (run, frame, cause) => {
        const asset = run ? scene.assets[run.clips[0]!.assetId] : undefined;
        log('e', `${asset?.name ?? '?'} at ${clockText(frame / choice.fps)}: ${errorMessage(cause)}`);
        return clipFailure(asset?.name ?? 'A video', frame / choice.fps, cause);
      },
    });
    if (isCancelled()) throw new CancelledError();
    logStats(await session.finish(), started);
  } finally {
    await session?.close().catch((e: unknown) => log('w', `closing: ${errorMessage(e)}`));
  }
  checkResult(file, plan.frameCount, choice.fps);
  if (leftOut.length > 0) notes.add(`${nameList(leftOut)} could not be read and ${new Set(leftOut).size === 1 ? 'is' : 'are'} not in the video.`);
  report('rendering', RENDERED);
}

async function exportProject(
  project: Project,
  settings: ExportSettings,
  report: Report,
  notes: Notes,
  abort: AbortController,
): Promise<string> {
  const isCancelled = () => abort.signal.aborted;
  const root = project.comps[project.rootCompId];
  if (!root || Object.keys(root.layers).length === 0) throw new Error('There is nothing to export yet.');

  report('preparing', 0);
  assertMediaExists(project);
  convertSurround(project);
  await pause(PREVIEW_RELEASE_MS);
  const prepare = () => ensureBaked(project, (p) => report('preparing', PREPARED * p), abort.signal);
  await prepare();
  if (isCancelled()) throw new CancelledError();

  const file = new File(exportFolder(), exportFileName(project.name, new Date()));
  const run = () => render(project, settings, file, report, notes, isCancelled);
  try {
    try {
      await run();
    } catch (e) {
      if (isCancelled() || !isAudioFailure(e)) throw e;
      // A sound format that the mixer can't read: use plain copies of the sounds instead.
      log('w', `sound failed, converting: ${errorMessage(e)}`);
      remove(file);
      const uris = new Set(Object.values(project.assets).filter((a) => a.hasAudio).map((a) => a.uri));
      let converted = 0;
      for (const uri of uris) if (convertSound(uri)) converted++;
      if (converted === 0) throw e;
      await prepare();
      await run();
    }
    if (isCancelled()) throw new CancelledError();
  } catch (e) {
    remove(file);
    throw e;
  }
  report('saving', RENDERED);
  try {
    await saveToGallery(file.uri);
  } catch (e) {
    // The video is fine, and may have taken many minutes: keep it for sharing.
    log('e', `gallery: ${errorMessage(e)}`);
    notes.add('It could not be saved to your gallery. Use Share to save it somewhere else.');
    report('rendering', RENDERED);
  }
  return file.uri;
}

export const startExport: StartExport = (project, settings, onProgress) => {
  if (isExporting()) {
    return { cancel: () => {}, done: Promise.reject(new Error('Another export is still running.')) };
  }
  const abort = new AbortController();
  const noted: string[] = [];
  const notes: Notes = { clear: () => void (noted.length = 0), add: (note) => void noted.push(note) };
  let sentNotes = 0;
  let shown = 0;
  let lastPhase: ExportProgress['phase'] | null = null;
  let lastAt = 0;
  const send = (phase: ExportProgress['phase'], extra: Partial<ExportProgress> = {}): void => {
    lastPhase = phase;
    lastAt = Date.now();
    sentNotes = noted.length;
    const withNotes = noted.length > 0 && (phase === 'rendering' || phase === 'done');
    onProgress({ phase, progress: shown, ...(withNotes ? { message: noted.join(' ') } : null), ...extra });
  };
  const report: Report = (phase, progress) => {
    // The bar never runs backwards, even when a second attempt starts over.
    shown = Math.max(shown, Math.min(1, progress));
    if (phase === lastPhase && sentNotes === noted.length && Date.now() - lastAt < PROGRESS_MS) return;
    send(phase);
  };

  const done = (async () => {
    const started = Date.now();
    setExporting(true);
    const restorePreview = releasePreviewDecoders();
    activateKeepAwakeAsync(KEEP_AWAKE).catch(() => undefined);
    try {
      const uri = await exportProject(project, settings, report, notes, abort);
      shown = 1;
      send('done', { uri });
      log('i', `done in ${((Date.now() - started) / 1000).toFixed(0)}s`);
      return uri;
    } catch (e) {
      if (abort.signal.aborted || isAbort(e)) {
        log('i', 'cancelled');
        send('cancelled');
        throw new CancelledError();
      }
      const error = readableError(e);
      log('e', errorMessage(e));
      send('error', { message: error.message });
      throw error;
    } finally {
      setExporting(false);
      restorePreview();
      deactivateKeepAwake(KEEP_AWAKE).catch(() => undefined);
    }
  })();

  return {
    cancel: () => {
      if (abort.signal.aborted) return;
      abort.abort();
      send('cancelled');
    },
    done,
  };
};
