/**
 * The native side of an export: one encoder, one surface and the open video
 * decoders, all living on a background JS runtime with its own GPU context.
 *
 * Functions marked 'worklet' run there. The state stays on that runtime's
 * `globalThis` between calls, so that each call only carries what is new.
 */
import {
  AlphaType,
  ColorType,
  FilterMode,
  ImageFormat,
  MipmapMode,
  Skia,
  type ImageInfo,
  type SkCanvas,
  type SkImage,
  type SkSurface,
} from '@shopify/react-native-skia';
import { createWorkletRuntime, runOnRuntimeAsync, type WorkletRuntime } from 'react-native-worklets';

import { drawScene } from '@/canvas/drawScene';
import type { FontMap } from '@/canvas/fonts';
import type { ID, Scene } from '@/engine/types';
import { toPath } from '../../native/paths';
import {
  copyToGpu,
  createEncoder,
  createSyncExtractor,
  decodeSize,
  frameToImage,
  makeSkiaContextCurrent,
  skiaVideo,
  type ExportOptions,
  type VideoComposition,
  type VideoCompositionFramesExtractorSync,
  type VideoEncoder,
  type VideoFrame,
} from '../../native/skiaVideo';
import { clipInRun, clipSourceTime } from '../../playback/clips';
import type { FrameEntry, FrameMap, ImageMap } from '../../types';
import { FatalRenderError, type RenderBackend } from './loop';
import { openRange, type FrameTiming, type RenderRun } from './plan';
import { watch } from './watch';

type OpenVideo = {
  run: RenderRun;
  extractor: VideoCompositionFramesExtractorSync;
  /** Reused for every frame, so that thousands of frames don't leave thousands of objects behind. */
  image: SkImage | null;
};

/** What the phone needed, for the log. Milliseconds are totals. */
export type RenderStats = {
  frames: number;
  decodeMs: number;
  drawMs: number;
  encodeMs: number;
  slowestMs: number;
  slowestFrame: number;
  /** Decoded pictures that changed after the decoder had said they were ready. */
  late: number;
  /** Frames for which waiting for the GPU didn't work. */
  unread: number;
};

type Session = {
  scene: Scene;
  compId: ID;
  fps: number;
  width: number;
  height: number;
  fonts: FontMap;
  images: ImageMap;
  surface: SkSurface;
  canvas: SkCanvas;
  onePixel: ImageInfo;
  encoder: VideoEncoder | null;
  videos: Record<string, OpenVideo>;
  /** Decoded frames of videos that had to give up their decoder, by run id. */
  buffers: Record<string, { run: RenderRun; from: number; frames: FrameEntry[] }>;
  next: number;
  /** What was going on when something threw. */
  stage: 'decode' | 'draw' | 'encode';
  calls: Calls;
  stats: RenderStats;
  probe: { surface: SkSurface; canvas: SkCanvas } | null;
  /** Decoded pictures still to be looked at twice, see checkArrival(). */
  checks: number;
  /** Time to give every decoded picture, once one was seen to arrive late. */
  settleMs: number;
};

/**
 * The functions of this file, as they exist on the export runtime. Sending a
 * worklet there copies everything it refers to, and for drawing that is the whole
 * compositor; so they are sent once, with the session, and then found here.
 */
type Calls = {
  open: (run: RenderRun, extractor: VideoCompositionFramesExtractorSync) => void;
  close: (id: string) => void;
  buffer: (id: string, from: number, to: number) => void;
  dropBuffers: () => void;
  render: (from: number, to: number) => number;
};

type SurfaceCache = { surface: SkSurface; width: number; height: number };
/** Shape of `globalThis` on the export runtime. */
type ExportGlobal = { __motionCutExport?: Session | null; __motionCutExportSurface?: SurfaceCache | null };

/** Id of the only item in an extractor's composition. */
const ITEM = 'v';
/** Give the JS thread a chance to cancel and to show progress about this often. */
const BATCH_MS = 90;
/** Files are opened this long before the first frame we need; more after a failure. */
const LOOKBACK_S = [0.35, 2, 15];
/** Without any sign of life for this long, a decoder is considered stuck. */
const STUCK_MS = 20000;
/** Mixing the sound of a long project may take longer than the picture did. */
const FINISH_MS = 60000;
/** Side of the tiny copy that tells two pictures apart. */
const PROBE = 8;
const CHECKS = 3;
const ARRIVAL_MS = 12;

function session(): Session {
  'worklet';
  const s = (globalThis as unknown as ExportGlobal).__motionCutExport;
  if (!s) throw new Error('No export is running.');
  return s;
}

/**
 * Surfaces are kept between exports. Disposing one doesn't free its texture until
 * the garbage collector has found its canvas, so a new one each time would pile up.
 */
function exportSurface(width: number, height: number): SkSurface {
  'worklet';
  const g = globalThis as unknown as ExportGlobal;
  const cached = g.__motionCutExportSurface;
  if (cached && cached.width === width && cached.height === height) return cached.surface;
  if (cached) cached.surface.dispose();
  g.__motionCutExportSurface = null;
  const surface = Skia.Surface.MakeOffscreen(width, height);
  if (!surface) throw new Error('Not enough graphics memory for this size.');
  g.__motionCutExportSurface = { surface, width, height };
  return surface;
}

function closeVideo(s: Session, id: string): void {
  'worklet';
  const video = s.videos[id];
  if (!video) return;
  delete s.videos[id];
  video.image?.dispose();
  video.extractor.dispose();
}

function dropBuffers(s: Session): void {
  'worklet';
  for (const id in s.buffers) {
    const frames = s.buffers[id]!.frames;
    for (let i = 0; i < frames.length; i++) frames[i]!.image.dispose();
  }
  s.buffers = {};
}

function endSession(): void {
  'worklet';
  const g = globalThis as unknown as ExportGlobal;
  const s = g.__motionCutExport;
  if (!s) return;
  g.__motionCutExport = null;
  // An encoder error can leave the encoder's GPU context current instead of Skia's.
  makeSkiaContextCurrent();
  for (const id in s.videos) closeVideo(s, id);
  dropBuffers(s);
  s.probe?.surface.dispose();
  if (s.encoder) {
    s.encoder.dispose();
    makeSkiaContextCurrent();
  }
}

function pauseThread(ms: number): void {
  'worklet';
  const until = Date.now() + ms;
  while (Date.now() < until) {
    // Nothing else runs on this thread, and there is no sleep in JavaScript.
  }
}

/** A few pixels from all over a picture; null if they can't be read. */
function samplePicture(s: Session, image: SkImage, width: number, height: number): ArrayLike<number> | null {
  'worklet';
  if (!s.probe) {
    const surface = Skia.Surface.MakeOffscreen(PROBE, PROBE);
    if (!surface) return null;
    s.probe = { surface, canvas: surface.getCanvas() };
  }
  s.probe.canvas.drawImageRectOptions(
    image,
    Skia.XYWHRect(0, 0, width, height),
    Skia.XYWHRect(0, 0, PROBE, PROBE),
    FilterMode.Linear,
    MipmapMode.None,
    null,
  );
  return s.probe.canvas.readPixels(0, 0, { ...s.onePixel, width: PROBE, height: PROBE });
}

/**
 * The decoder draws in a GPU context of its own, and nothing in the library waits
 * until that is done. If a picture still changes a moment after we were given it,
 * this phone needs that moment for every frame.
 */
function checkArrival(s: Session, video: OpenVideo, frame: VideoFrame): void {
  'worklet';
  s.checks--;
  const before = video.image ? samplePicture(s, video.image, frame.width, frame.height) : null;
  pauseThread(ARRIVAL_MS);
  video.image = frameToImage(frame, video.image ?? undefined);
  const after = samplePicture(s, video.image, frame.width, frame.height);
  if (!before || !after) return;
  for (let i = 0; i < after.length; i++) {
    if (Math.abs(after[i]! - before[i]!) <= 2) continue;
    s.stats.late++;
    s.settleMs = ARRIVAL_MS;
    return;
  }
}

/** The picture of an open video at a time on the timeline. Valid until the next call. */
function decodeAt(s: Session, video: OpenVideo, time: number): FrameEntry | null {
  'worklet';
  // A hair ahead, so that a frame stamped exactly at this time counts as reached.
  const position = clipSourceTime(clipInRun(video.run, time), time) + 0.002;
  video.extractor.decodeCompositionFrames(position);
  // The extractor draws the frame into its texture in its own GPU context and
  // doesn't flush it. Asking again decodes nothing, but makes that context
  // current once more, which does flush; otherwise we could read the frame before.
  const frame = video.extractor.decodeCompositionFrames(position)[ITEM];
  if (!frame) return null;
  if (s.settleMs > 0) pauseThread(s.settleMs);
  video.image = frameToImage(frame, video.image ?? undefined);
  if (s.checks > 0) checkArrival(s, video, frame);
  return { image: video.image, width: frame.width, height: frame.height, rotation: frame.rotation };
}

function renderFrame(s: Session, index: number): void {
  'worklet';
  const time = index / s.fps;
  const started = Date.now();
  s.stage = 'decode';
  const frames: FrameMap = {};
  for (const id in s.videos) {
    const video = s.videos[id]!;
    if (index < video.run.firstFrame || index >= video.run.endFrame) continue;
    const entry = decodeAt(s, video, time);
    if (!entry) throw new Error('The decoder returned no picture.');
    const keys = clipInRun(video.run, time).keys;
    for (let k = 0; k < keys.length; k++) frames[keys[k]!] = entry;
  }
  for (const id in s.buffers) {
    const buffer = s.buffers[id]!;
    const entry = buffer.frames[index - buffer.from];
    if (!entry) continue;
    const keys = clipInRun(buffer.run, time).keys;
    for (let k = 0; k < keys.length; k++) frames[keys[k]!] = entry;
  }

  const decoded = Date.now();
  s.stats.decodeMs += decoded - started;
  s.stage = 'draw';
  const canvas = s.canvas;
  const saved = canvas.save();
  canvas.clear(Skia.Color('black'));
  drawScene({
    canvas,
    scene: s.scene,
    compId: s.compId,
    time,
    width: s.width,
    height: s.height,
    frames,
    images: s.images,
    fonts: s.fonts,
    overrides: null,
  });
  canvas.restoreToCount(saved);
  s.surface.flush();
  s.stats.drawMs += Date.now() - decoded;
}

function renderBatch(from: number, to: number): number {
  'worklet';
  const s = session();
  const until = Date.now() + BATCH_MS;
  if (from !== s.next) throw new Error('Frames out of order.');
  while (s.next < to) {
    const started = Date.now();
    renderFrame(s, s.next);
    const drawn = Date.now();
    s.stage = 'encode';
    // Skia's flush doesn't wait for the GPU (2.6.2 ignores the argument that asks for
    // it), but the encoder reads the texture in another context. Reading one pixel
    // back waits until the frame is really there.
    if (!s.canvas.readPixels(0, 0, s.onePixel)) s.stats.unread++;
    s.encoder!.encodeFrame(s.surface.getNativeTextureUnstable(), s.next / s.fps);
    const done = Date.now();
    s.stats.encodeMs += done - drawn;
    s.stats.frames++;
    if (done - started > s.stats.slowestMs) {
      s.stats.slowestMs = done - started;
      s.stats.slowestFrame = s.next;
    }
    s.next++;
    if (Date.now() >= until) break;
  }
  return s.next;
}

function openVideo(run: RenderRun, extractor: VideoCompositionFramesExtractorSync): void {
  'worklet';
  const s = session();
  s.stage = 'decode';
  // start() shares its GPU context with the one that is current on this thread.
  makeSkiaContextCurrent();
  extractor.start();
  s.videos[run.id] = { run, extractor, image: null };
}

function bufferVideo(id: string, from: number, to: number): void {
  'worklet';
  const s = session();
  const video = s.videos[id];
  if (!video) throw new Error('This video is not open.');
  s.stage = 'decode';
  const frames: FrameEntry[] = [];
  s.buffers[id] = { run: video.run, from, frames };
  for (let i = from; i < to; i++) {
    const entry = decodeAt(s, video, i / s.fps);
    if (!entry) throw new Error('The decoder returned no picture.');
    const image = copyToGpu(entry.image, entry.width, entry.height);
    if (!image) throw new Error('Not enough graphics memory.');
    // Waits for the copy: the next frame goes into the texture it is made from.
    image.readPixels(0, 0, s.onePixel);
    frames.push({ image, width: entry.width, height: entry.height, rotation: entry.rotation });
  }
}

export type SessionConfig = Pick<Session, 'scene' | 'compId' | 'fps' | 'width' | 'height' | 'fonts' | 'onePixel'>;

function startSession(
  api: NonNullable<typeof skiaVideo> | null,
  config: SessionConfig,
  options: ExportOptions | null,
  audio: VideoComposition | null,
): void {
  'worklet';
  endSession();
  if (!makeSkiaContextCurrent()) throw new Error('The graphics chip is not available right now.');
  const surface = exportSurface(config.width, config.height);
  const s: Session = {
    scene: config.scene,
    compId: config.compId,
    fps: config.fps,
    width: config.width,
    height: config.height,
    fonts: config.fonts,
    onePixel: config.onePixel,
    images: {},
    surface,
    canvas: surface.getCanvas(),
    encoder: null,
    videos: {},
    buffers: {},
    next: 0,
    stage: 'encode',
    stats: { frames: 0, decodeMs: 0, drawMs: 0, encodeMs: 0, slowestMs: 0, slowestFrame: 0, late: 0, unread: 0 },
    probe: null,
    checks: options ? CHECKS : 0,
    settleMs: 0,
    calls: {
      open: openVideo,
      buffer: bufferVideo,
      render: renderBatch,
      close: (id) => {
        'worklet';
        closeVideo(session(), id);
      },
      dropBuffers: () => {
        'worklet';
        dropBuffers(session());
      },
    },
  };
  (globalThis as unknown as ExportGlobal).__motionCutExport = s;
  if (options && api) {
    s.encoder = createEncoder(api, options, audio);
    s.encoder.prepare();
    makeSkiaContextCurrent();
  }
}

let runtime: WorkletRuntime | null = null;

function exportRuntime(): WorkletRuntime {
  runtime ??= createWorkletRuntime({ name: 'motioncut-export' });
  return runtime;
}

/** Longest side a video is decoded at: enough for a 2x zoom, and for any phone's textures. */
export function decodeLimit(width: number, height: number): number {
  return Math.min(4096, 2 * Math.max(width, height));
}

function decodedBytes(run: RenderRun, limit: number): number {
  const clip = run.clips[0]!;
  const k = Math.min(1, limit / Math.max(clip.width, clip.height, 1));
  return clip.width * k * clip.height * k * 4;
}

/** How many decoded pictures of these videos fit in a fixed amount of graphics memory. */
export function bufferCapacity(runs: RenderRun[], limit: number): number {
  const largest = Math.max(1, ...runs.map((r) => decodedBytes(r, limit)));
  return Math.max(1, Math.floor((160 * 1024 * 1024) / largest));
}

/** A decoder for the part [from, to] of a run's file, see openRange(). */
function fileExtractor(
  run: RenderRun,
  from: number,
  to: number,
  lookback: number,
  limit: number,
  timing: FrameTiming | null,
): VideoCompositionFramesExtractorSync {
  const clip = run.clips[0]!;
  const { start, end } = openRange(from, to, clip.fileDuration, lookback, timing);
  const resolution = decodeSize(clip, limit);
  return createSyncExtractor({
    duration: end + 1,
    items: [
      {
        id: ITEM,
        path: toPath(run.uri),
        // Composition time = file time, so frames can be asked for by file time.
        compositionStartTime: start,
        startTime: start,
        duration: end - start,
        ...(resolution ? { resolution } : null),
      },
    ],
  });
}

const messageOf = (e: unknown): string => (e instanceof Error ? e.message : String(e));

export type RenderSession = {
  backend: RenderBackend;
  /** Writes the end of the file. The index that makes it playable follows in close(). */
  finish: () => Promise<RenderStats>;
  /** Releases everything; safe to call at any time and more than once. */
  close: () => Promise<void>;
};

export type SessionDeps = {
  loadImage: (assetId: ID) => Promise<SkImage | null>;
  timing: (uri: string) => FrameTiming | null;
  isCancelled: () => boolean;
};

export async function openSession(
  config: Omit<SessionConfig, 'onePixel'>,
  options: ExportOptions,
  audio: VideoComposition,
  deps: SessionDeps,
): Promise<RenderSession> {
  const on = exportRuntime();
  const api = skiaVideo;
  if (!api) throw new Error('The video engine could not be loaded.');
  const full: SessionConfig = {
    ...config,
    onePixel: { width: 1, height: 1, colorType: ColorType.RGBA_8888, alphaType: AlphaType.Premul },
  };
  const limit = decodeLimit(config.width, config.height);
  // Created and kept here, because a stuck decoder can only be stopped from another thread.
  const extractors = new Map<string, VideoCompositionFramesExtractorSync>();
  const loaded = new Map<ID, SkImage>();
  let dead = false;

  /** Waits for the export thread, but not for ever: disposing the decoders makes a blocked call throw. */
  const guarded = <T>(work: Promise<T>, stuckMs = STUCK_MS, cancellable = true): Promise<T> =>
    watch(work, {
      stuckMs,
      isCancelled: () => cancellable && deps.isCancelled(),
      interrupt: () => {
        for (const extractor of extractors.values()) extractor.dispose();
      },
      onDead: () => {
        dead = true;
        // The next export gets a thread that works.
        if (runtime === on) runtime = null;
      },
    });

  /** For work with frames: only a decoder's failure is worth another try. */
  const withFrames = async <T>(work: Promise<T>): Promise<T> => {
    try {
      return await guarded(work);
    } catch (e) {
      if (dead) throw e;
      const stage = await guarded(
        runOnRuntimeAsync(on, () => {
          'worklet';
          return (globalThis as unknown as ExportGlobal).__motionCutExport!.stage;
        }),
      ).catch(() => 'encode');
      if (stage !== 'decode') throw new FatalRenderError(messageOf(e));
      throw e;
    }
  };

  const backend: RenderBackend = {
    openRun: async (run, frame, attempt) => {
      const time = frame / config.fps;
      const from = clipSourceTime(clipInRun(run, time), time);
      const lookback = LOOKBACK_S[Math.min(attempt, LOOKBACK_S.length - 1)]!;
      const extractor = fileExtractor(run, from, run.fileTo, lookback, limit, deps.timing(run.uri));
      extractors.set(run.id, extractor);
      try {
        await withFrames(
          runOnRuntimeAsync(on, () => {
            'worklet';
            (globalThis as unknown as ExportGlobal).__motionCutExport!.calls.open(run, extractor);
          }),
        );
      } catch (e) {
        extractors.delete(run.id);
        extractor.dispose();
        throw e;
      }
    },
    closeRun: async (id) => {
      const extractor = extractors.get(id);
      extractors.delete(id);
      await guarded(
        runOnRuntimeAsync(on, () => {
          'worklet';
          (globalThis as unknown as ExportGlobal).__motionCutExport!.calls.close(id);
        }),
      );
      // In case it never got as far as the session.
      extractor?.dispose();
    },
    bufferRun: (id, from, to) =>
      withFrames(
        runOnRuntimeAsync(on, () => {
          'worklet';
          (globalThis as unknown as ExportGlobal).__motionCutExport!.calls.buffer(id, from, to);
        }),
      ),
    dropBuffers: () =>
      guarded(
        runOnRuntimeAsync(on, () => {
          'worklet';
          (globalThis as unknown as ExportGlobal).__motionCutExport!.calls.dropBuffers();
        }),
      ),
    loadImage: async (assetId) => {
      const image = await deps.loadImage(assetId);
      if (!image) return;
      loaded.set(assetId, image);
      await guarded(
        runOnRuntimeAsync(on, () => {
          'worklet';
          (globalThis as unknown as ExportGlobal).__motionCutExport!.images[assetId] = image;
        }),
      );
    },
    freeImage: async (assetId) => {
      const image = loaded.get(assetId);
      if (!image) return;
      loaded.delete(assetId);
      await guarded(
        runOnRuntimeAsync(on, () => {
          'worklet';
          delete (globalThis as unknown as ExportGlobal).__motionCutExport!.images[assetId];
        }),
      );
      image.dispose();
    },
    render: (from, to) =>
      withFrames(
        runOnRuntimeAsync(on, () => {
          'worklet';
          return (globalThis as unknown as ExportGlobal).__motionCutExport!.calls.render(from, to);
        }),
      ),
    position: () =>
      guarded(
        runOnRuntimeAsync(on, () => {
          'worklet';
          return (globalThis as unknown as ExportGlobal).__motionCutExport!.next;
        }),
      ),
    wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  };

  await guarded(
    runOnRuntimeAsync(on, () => {
      'worklet';
      try {
        startSession(api, full, options, audio);
      } catch (e) {
        endSession();
        throw e;
      }
    }),
  );

  return {
    backend,
    finish: () =>
      guarded(
        runOnRuntimeAsync(on, () => {
          'worklet';
          const s = (globalThis as unknown as ExportGlobal).__motionCutExport!;
          s.encoder!.finishWriting();
          return s.stats;
        }),
        FINISH_MS + audio.duration * 1000,
        // Nothing can hurry the encoder, and giving up on it would never release it.
        false,
      ),
    close: async () => {
      // What a thread that hangs still holds can't be released from here.
      if (dead) return;
      await guarded(
        runOnRuntimeAsync(on, () => {
          'worklet';
          endSession();
        }),
        STUCK_MS,
        false,
      );
      extractors.clear();
      for (const image of loaded.values()) image.dispose();
      loaded.clear();
    },
  };
}

/** Draws one frame of a composition and returns it as a JPEG. For covers. */
export async function renderStill(
  config: Omit<SessionConfig, 'onePixel' | 'fps'>,
  time: number,
  videos: RenderRun[],
  images: ImageMap,
  quality: number,
  timing: SessionDeps['timing'],
): Promise<Uint8Array> {
  const on = exportRuntime();
  const limit = decodeLimit(config.width, config.height);
  const opened = videos.map((run) => {
    const at = clipSourceTime(clipInRun(run, time), time);
    return { run, extractor: fileExtractor(run, at, at, 1, limit, timing(run.uri)) };
  });
  const full: SessionConfig = {
    ...config,
    fps: 1,
    onePixel: { width: 1, height: 1, colorType: ColorType.RGBA_8888, alphaType: AlphaType.Premul },
  };
  const { width, height } = config;
  const closeAll = () => {
    for (const { extractor } of opened) extractor.dispose();
  };
  const work = runOnRuntimeAsync(on, () => {
    'worklet';
    try {
      startSession(null, full, null, null);
      const s = session();
      s.images = images;
      const frames: FrameMap = {};
      for (let i = 0; i < opened.length; i++) {
        const { run, extractor } = opened[i]!;
        openVideo(run, extractor);
        const entry = decodeAt(s, s.videos[run.id]!, time);
        const keys = clipInRun(run, time).keys;
        if (entry) for (let k = 0; k < keys.length; k++) frames[keys[k]!] = entry;
      }
      s.canvas.clear(Skia.Color('black'));
      drawScene({
        canvas: s.canvas,
        scene: s.scene,
        compId: s.compId,
        time,
        width,
        height,
        frames,
        images,
        fonts: s.fonts,
        overrides: null,
      });
      s.surface.flush();
      const picture = s.surface.makeImageSnapshot();
      const bytes = picture.encodeToBytes(ImageFormat.JPEG, quality);
      picture.dispose();
      return bytes;
    } finally {
      endSession();
    }
  });
  try {
    return await watch(work, {
      stuckMs: STUCK_MS,
      isCancelled: () => false,
      interrupt: closeAll,
      onDead: () => {
        if (runtime === on) runtime = null;
      },
    });
  } finally {
    closeAll();
  }
}
