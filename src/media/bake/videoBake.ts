import type { RNSkiaVideoModule } from '@azzapp/react-native-skia-video';
import {
  AlphaType,
  ColorType,
  FilterMode,
  MipmapMode,
  Skia,
  type SkCanvas,
  type SkSurface,
} from '@shopify/react-native-skia';
import { runOnRuntimeAsync } from 'react-native-worklets';

import { chooseEncoder } from '../export/config';
import { fileIndex } from '../export/files/videoIndex';
import { DeadThreadError, watch } from '../export/render/watch';
import {
  createEncoder,
  createSyncExtractor,
  decodeSize,
  decodeSyncFrame,
  encoderConfigs,
  frameToImage,
  makeSkiaContextCurrent,
  skiaVideo,
  skiaVideoLoadError,
  type ExportOptions,
  type VideoCompositionFramesExtractorSync,
  type VideoEncoder,
} from '../native/skiaVideo';
import { toPath } from '../native/paths';
import { abandonRuntime, mediaRuntime } from '../native/runtimes';
import { errorText, mediaLog } from '../playback/log';
import { isPreviewPlaying } from '../playback/suspend';
import { bakeFile } from './files';
import { BakeError, abortError } from './queue';
import type { VideoBakeSpec } from './spec';
import { planVideoBake, reverseChunkFrames, type BakeJob } from './videoPlan';

const ITEM = 'v';
const JOB_TIMEOUT_MS = 25000;
const FIRST_JOB_TIMEOUT_MS = 12000;
/** Longest rest between two jobs while the preview plays. */
const MAX_REST_MS = 400;
/** Second try for recordings with long pauses between frames. */
const WIDE_LOOKBACK_S = 12;

type Slot = { surface: SkSurface; canvas: SkCanvas };
type SlotCache = { width: number; height: number; slots: Slot[] };
type Session = {
  encoder: VideoEncoder;
  slots: Slot[];
  width: number;
  height: number;
  fps: number;
  frame: number;
};
type SessionHost = { __mcBakeSession?: Session | null; __mcBakeSlots?: SlotCache | null; gc?: () => void };

// ───────────── Worklets, on the 'bake' runtime. The session lives there between jobs. ─────────────

/**
 * `count` surfaces of one size. Disposing a surface frees its texture only once
 * its canvas has been garbage collected, so surfaces are reused where possible.
 */
function takeSlots(width: number, height: number, count: number): Slot[] {
  'worklet';
  const host = globalThis as unknown as SessionHost;
  let cache = host.__mcBakeSlots;
  if (!cache || cache.width !== width || cache.height !== height) {
    if (cache) for (let i = 0; i < cache.slots.length; i++) cache.slots[i]!.surface.dispose();
    host.gc?.();
    cache = { width, height, slots: [] };
    host.__mcBakeSlots = cache;
  }
  while (cache.slots.length < count) {
    const surface = Skia.Surface.MakeOffscreen(width, height);
    if (!surface) throw new Error('Not enough graphics memory.');
    cache.slots.push({ surface, canvas: surface.getCanvas() });
  }
  return cache.slots;
}

function closeSession(finish: boolean): void {
  'worklet';
  const host = globalThis as unknown as SessionHost;
  const session = host.__mcBakeSession;
  host.__mcBakeSession = null;
  if (!session) return;
  try {
    if (finish) session.encoder.finishWriting();
  } finally {
    session.encoder.dispose();
    makeSkiaContextCurrent();
    // One is kept for the next clip; the rest of a reversed clip's would tie up 100 MB.
    const extra = host.__mcBakeSlots ? host.__mcBakeSlots.slots.splice(1) : [];
    for (let i = 0; i < extra.length; i++) extra[i]!.surface.dispose();
    if (extra.length > 0) host.gc?.();
  }
}

function openSession(api: RNSkiaVideoModule, options: ExportOptions, slotCount: number): void {
  'worklet';
  closeSession(false);
  if (!makeSkiaContextCurrent()) throw new Error('No GPU context for the clip.');
  const slots = takeSlots(options.width, options.height, slotCount);
  const encoder = createEncoder(api, options, null);
  (globalThis as unknown as SessionHost).__mcBakeSession = {
    encoder,
    slots,
    width: options.width,
    height: options.height,
    fps: options.frameRate,
    frame: 0,
  };
  encoder.prepare();
}

/** Decodes the frame at `time` into a slot's surface. */
function decodeInto(session: Session, extractor: VideoCompositionFramesExtractorSync, time: number, slot: number): void {
  'worklet';
  const frame = decodeSyncFrame(extractor, ITEM, time);
  if (!frame) throw new Error('A frame could not be decoded.');
  const image = frameToImage(frame);
  const target = session.slots[slot]!;
  target.canvas.clear(Skia.Color('#000000'));
  target.canvas.drawImageRectOptions(
    image,
    Skia.XYWHRect(0, 0, frame.width, frame.height),
    Skia.XYWHRect(0, 0, session.width, session.height),
    FilterMode.Linear,
    MipmapMode.None,
    null,
  );
  target.surface.flush();
  // Two others use these textures in GPU contexts of their own: the decoder draws the
  // next frame over the one we read here, and the encoder reads the one we draw. Skia's
  // flush doesn't wait for the GPU; reading one pixel back does.
  target.canvas.readPixels(0, 0, { width: 1, height: 1, colorType: ColorType.RGBA_8888, alphaType: AlphaType.Premul });
  image.dispose();
}

function encodeSlot(session: Session, slot: number): void {
  'worklet';
  session.encoder.encodeFrame(session.slots[slot]!.surface.getNativeTextureUnstable(), session.frame / session.fps);
  session.frame++;
}

function runJob(extractor: VideoCompositionFramesExtractorSync, times: number[], start: boolean, reversed: boolean): void {
  'worklet';
  const session = (globalThis as unknown as SessionHost).__mcBakeSession;
  if (!session) throw new Error('The bake was closed.');
  makeSkiaContextCurrent();
  if (start) extractor.start();
  if (!reversed) {
    for (let i = 0; i < times.length; i++) {
      decodeInto(session, extractor, times[i]!, 0);
      encodeSlot(session, 0);
    }
    return;
  }
  for (let i = 0; i < times.length; i++) decodeInto(session, extractor, times[i]!, i);
  for (let i = times.length - 1; i >= 0; i--) encodeSlot(session, i);
}

// ───────────── JS thread ─────────────

export function canBakeVideo(): boolean {
  return skiaVideo !== null;
}

type Size = { width: number; height: number };

function encoderOptions(spec: VideoBakeSpec, outPath: string): ExportOptions {
  const upright = { width: spec.width, height: spec.height, rotation: 0 as const };
  const size: Size = decodeSize(upright, spec.maxSide) ?? upright;
  const choice = chooseEncoder(
    size,
    { resolution: Math.min(size.width, size.height), fps: spec.fps, quality: 'high' },
    encoderConfigs,
  );
  if (!choice) throw new BakeError("This phone's video encoder can't write a clip of this shape.");
  return {
    outPath,
    width: choice.width,
    height: choice.height,
    // Only a hint for the encoder: the time of each frame is always given.
    frameRate: spec.fps,
    bitRate: choice.bitRate,
    // Required in practice: without a name, version 0.10.1 crashes in native code.
    encoderName: choice.encoderName,
  };
}

function openJob(spec: VideoBakeSpec, job: BakeJob, resolution: Size | undefined): VideoCompositionFramesExtractorSync {
  return createSyncExtractor({
    duration: job.to - job.from,
    items: [
      {
        id: ITEM,
        path: toPath(spec.uri),
        compositionStartTime: 0,
        startTime: job.from,
        duration: job.to - job.from,
        ...(resolution ? { resolution } : null),
      },
    ],
  });
}

async function attempt(
  spec: VideoBakeSpec,
  options: ExportOptions,
  lookback: number | undefined,
  onProgress: (p: number) => void,
  signal: AbortSignal,
): Promise<number> {
  const api = skiaVideo;
  if (!api) throw new Error(skiaVideoLoadError() ?? 'Video engine unavailable.');
  const runtime = mediaRuntime('bake');
  const chunk = reverseChunkFrames(options.width, options.height);
  const plan = planVideoBake(spec, chunk, fileIndex(spec.uri)?.video ?? null, lookback);
  const resolution = decodeSize(spec, Math.max(options.width, options.height));
  let extractor: VideoCompositionFramesExtractorSync | null = null;
  let finished = false;
  let dead = false;
  /** Waits for the bake thread, but not for ever. A cancel only takes effect between jobs. */
  const guarded = <T>(work: Promise<T>, stuckMs: number): Promise<T> =>
    watch(work, {
      stuckMs,
      isCancelled: () => false,
      // Makes a blocked decode call throw.
      interrupt: () => extractor?.dispose(),
      onDead: () => {
        dead = true;
        abandonRuntime('bake', runtime);
      },
    });
  try {
    await guarded(runOnRuntimeAsync(runtime, openSession, api, options, plan.reversed ? chunk : 1), JOB_TIMEOUT_MS);
    let done = 0;
    for (const [i, job] of plan.jobs.entries()) {
      if (signal.aborted) throw abortError();
      if (!job.continues || !extractor) {
        extractor?.dispose();
        extractor = openJob(spec, job, resolution);
      }
      const started = Date.now();
      await guarded(
        runOnRuntimeAsync(runtime, runJob, extractor, job.times, !job.continues, plan.reversed),
        i === 0 ? FIRST_JOB_TIMEOUT_MS : JOB_TIMEOUT_MS,
      );
      done += job.times.length;
      onProgress((done / plan.frames) * 0.99);
      if (isPreviewPlaying()) {
        // The graphics chip is shared: leave the preview every other moment.
        const rest = Math.min(MAX_REST_MS, Date.now() - started);
        await new Promise((resolve) => setTimeout(resolve, rest));
      }
    }
    await guarded(runOnRuntimeAsync(runtime, closeSession, true), JOB_TIMEOUT_MS);
    finished = true;
    return plan.frames / spec.fps;
  } finally {
    extractor?.dispose();
    if (!finished && !dead) await guarded(runOnRuntimeAsync(runtime, closeSession, false), JOB_TIMEOUT_MS).catch(() => undefined);
  }
}

/** Renders a retimed or reversed copy of a clip's used range, without sound. */
export async function bakeVideo(
  spec: VideoBakeSpec,
  fileName: string,
  onProgress: (p: number) => void,
  signal: AbortSignal,
): Promise<{ bytes: number; duration: number }> {
  const file = bakeFile(fileName);
  const discard = () => {
    if (file.exists) file.delete();
  };
  if (!skiaVideo) throw new BakeError('The video engine could not start.');
  const options = encoderOptions(spec, toPath(file.uri));
  mediaLog('i', 'bake', `video ${options.width}x${options.height}@${spec.fps} ${options.encoderName} ${spec.duration.toFixed(2)}s${spec.reversed ? ' reversed' : ''}`);
  try {
    discard();
    let duration: number;
    try {
      duration = await attempt(spec, options, undefined, onProgress, signal);
    } catch (e) {
      if (signal.aborted) throw abortError();
      if (e instanceof DeadThreadError) throw e;
      mediaLog('w', 'bake', `first try failed: ${errorText(e)}`);
      discard();
      duration = await attempt(spec, options, WIDE_LOOKBACK_S, onProgress, signal);
    }
    if (!file.exists || file.size === 0) throw new Error('The processed clip is empty.');
    return { bytes: file.size, duration };
  } catch (e) {
    discard();
    throw e;
  }
}
