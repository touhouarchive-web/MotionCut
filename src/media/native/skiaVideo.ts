import type {
  ExportOptions,
  RNSkiaVideoModule,
  VideoComposition,
  VideoCompositionFramesExtractor,
  VideoCompositionFramesExtractorSync,
  VideoCompositionItem,
  VideoEncoder,
  VideoFrame,
} from '@azzapp/react-native-skia-video';
import { ImageFormat, Skia, type SkImage, type SkSurface } from '@shopify/react-native-skia';
import { File } from 'expo-file-system';
import { runOnRuntimeAsync } from 'react-native-worklets';

import { fileIndex } from '../export/files/videoIndex';
import { openRange } from '../export/render/plan';
import { errorText, mediaLog } from '../playback/log';
import { readEncoderConfigs, type EncoderConfig } from './encoderConfigs';
import { toPath } from './paths';
import { mediaRuntime } from './runtimes';

/**
 * Thin typed wrapper over @azzapp/react-native-skia-video 0.10.1 as changed by
 * patches/@azzapp+react-native-skia-video+0.10.1.patch. The patch opens preview
 * decoders on their own thread instead of the UI thread, says when a seek has
 * arrived (`frameTime`), stamps frames with their time (`timestamp`), waits for
 * the GPU before handing over a frame, and fixes crashes and leaks.
 *
 * What its sources say, and callers must respect:
 * - Every VIDEO item of a composition gets its own MediaCodec as soon as the
 *   extractor is prepared/started, however far from the playhead it is.
 * - `path` must be a plain absolute path. Use `toPath(uri)`.
 * - Frames come out already rotated for display (`rotation` is always 0).
 *   `item.resolution` is in the CODED orientation, before that rotation.
 * - A frame's texture is owned by the extractor and overwritten by the next
 *   frame of the same item. Copy it (draw it) before asking for another.
 * - The sync extractor only moves forward, and blocks FOREVER when an item's
 *   range [startTime, startTime + duration] holds no frame at all. Guard it
 *   with `withDecodeTimeout`.
 */
export type {
  ExportOptions,
  VideoComposition,
  VideoCompositionFramesExtractor,
  VideoCompositionFramesExtractorSync,
  VideoCompositionItem,
  VideoEncoder,
  VideoFrame,
};

/** What our patch adds. Seconds in the file for a composition that starts at 0 with the file. */
export type PreviewExtractor = Omit<VideoCompositionFramesExtractor, 'decodeCompositionFrames'> & {
  /** Each frame with its time. Only draws when there is a new one, otherwise repeats the last. */
  decodeCompositionFrames(): Record<string, VideoFrame & { timestamp: number }>;
  /** Time of the frame that belongs to the current position; -1 while it is still on its way. */
  readonly frameTime: number;
};

type SkiaVideoPackage = { __RNSkiaVideoPrivateAPI: RNSkiaVideoModule };

let loadError: string | null = null;

function load(): RNSkiaVideoModule | null {
  try {
    // Required lazily so that a build without the native library shows an
    // error in the editor instead of failing to start.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return (require('@azzapp/react-native-skia-video') as SkiaVideoPackage).__RNSkiaVideoPrivateAPI;
  } catch (e) {
    loadError = e instanceof Error ? e.message : String(e);
    return null;
  }
}

/** The JSI module itself. Usable inside worklets on any runtime; null if it failed to load. */
export const skiaVideo: RNSkiaVideoModule | null = load();

export function skiaVideoLoadError(): string | null {
  return loadError;
}

function requireModule(): RNSkiaVideoModule {
  if (!skiaVideo) throw new Error(`Video engine unavailable: ${loadError ?? 'unknown reason'}`);
  return skiaVideo;
}

/** Real-time extractor. Create it on the JS thread; prepare/decode/dispose on the UI thread. */
export function createFramesExtractor(composition: VideoComposition): PreviewExtractor {
  const extractor = requireModule().createVideoCompositionFramesExtractor(composition) as unknown as PreviewExtractor;
  if (typeof extractor.frameTime !== 'number') {
    extractor.dispose();
    throw new Error('This build lacks the patch of the video library (patches/).');
  }
  return extractor;
}

/**
 * Blocking, forward-only extractor for offline work. Create it on the JS thread
 * (so a watchdog can dispose it) and call start/decode on a worklet runtime.
 */
export function createSyncExtractor(composition: VideoComposition): VideoCompositionFramesExtractorSync {
  return requireModule().createVideoCompositionFramesExtractorSync(composition);
}

/**
 * Worklet. H.264/AAC in MP4. Needs a current Skia context: make an offscreen
 * surface first. `encoderName` must be set although the library calls it
 * optional: without it 0.10.1 builds a C++ string from a null pointer.
 */
export function createEncoder(
  api: RNSkiaVideoModule,
  options: ExportOptions,
  composition: VideoComposition | null,
): VideoEncoder {
  'worklet';
  if (!options.encoderName) throw new Error('An encoder name is required.');
  return api.createVideoEncoder(options, composition);
}

export type { EncoderConfig } from './encoderConfigs';

/** Closest configurations this phone's encoders accept, best first. */
export function encoderConfigs(
  width: number,
  height: number,
  frameRate: number,
  bitRate: number,
): EncoderConfig[] {
  const asked = `encoders for ${width}x${height}@${frameRate}`;
  try {
    const configs = readEncoderConfigs(skiaVideo?.getValidEncoderConfigurations(width, height, frameRate, bitRate));
    const answer = configs.map((c) => `${c.encoderName} ${c.hardwareAccelerated ? 'hw' : 'sw'} ${c.width}x${c.height}@${c.frameRate}`);
    mediaLog('i', 'encoder', `${asked}: ${answer.join(', ') || 'none'}`);
    return configs;
  } catch (e) {
    mediaLog('e', 'encoder', `${asked}: ${errorText(e)}`);
    return [];
  }
}

/**
 * How many videos may be decoded at once, 2..`cap`. The phone's own number is
 * for small videos and an idle phone, so it can only lower the cap.
 */
export function videoDecoderLimit(cap: number): number {
  try {
    const reported = skiaVideo?.getDecodingCapabilitiesFor('video/avc')?.maxInstances;
    if (typeof reported === 'number' && reported > 0) return Math.max(2, Math.min(cap, reported));
  } catch {
    // Fall through to the cap.
  }
  return cap;
}

/**
 * Worklet. Wraps a decoded frame's texture as an SkImage without copying.
 * Passing the previous image recycles its JS object (new contents, same identity).
 */
export function frameToImage(frame: VideoFrame, recycle?: SkImage): SkImage {
  'worklet';
  return Skia.Image.MakeImageFromNativeTextureUnstable(
    frame.texture,
    frame.width,
    frame.height,
    false,
    recycle,
  );
}

/**
 * Worklet. The picture of a one-item sync extractor at `time`, or undefined. It
 * is complete: the patched extractor waits for the GPU. The extractor draws the
 * next one over it, so finish reading it first.
 */
export function decodeSyncFrame(
  extractor: VideoCompositionFramesExtractorSync,
  itemId: string,
  time: number,
): VideoFrame | undefined {
  'worklet';
  return extractor.decodeCompositionFrames(time)[itemId];
}

/**
 * Worklet. Makes this thread's Skia GPU context exist and be current. The
 * library's prepare() leaves its own context current, and its exceptions can
 * too, after which Skia would draw into nothing.
 */
export function makeSkiaContextCurrent(): boolean {
  'worklet';
  const probe = Skia.Surface.MakeOffscreen(1, 1);
  if (!probe) return false;
  probe.dispose();
  return true;
}

/** Worklet. A GPU copy of an image that outlives the texture it came from. */
export function copyToGpu(image: SkImage, width: number, height: number): SkImage | null {
  'worklet';
  const surface: SkSurface | null = Skia.Surface.MakeOffscreen(width, height);
  if (!surface) return null;
  surface.getCanvas().drawImage(image, 0, 0);
  surface.flush();
  const copy = surface.makeImageSnapshot();
  surface.dispose();
  return copy;
}

/**
 * Runs `work`, and if it hasn't settled after `ms`, disposes the extractor from
 * this thread. That makes the blocked decode call throw, so the worklet ends.
 */
export async function withDecodeTimeout<T>(
  extractor: { dispose: () => void },
  ms: number,
  work: () => Promise<T>,
): Promise<T> {
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    extractor.dispose();
  }, ms);
  try {
    return await work();
  } catch (e) {
    if (timedOut) throw new Error('The video took too long to decode.');
    throw e;
  } finally {
    clearTimeout(timer);
    if (!timedOut) extractor.dispose();
  }
}

export type GrabOptions = {
  /** Longest side of the result in px. Default: the video's own size. */
  maxSide?: number;
  /** Display size of the video and its rotation; needed only with `maxSide`. */
  source?: { width: number; height: number; rotation: 0 | 90 | 180 | 270 };
  format?: 'jpeg' | 'png';
  /** 0..100, for jpeg. */
  quality?: number;
};

/** Decode size for `item.resolution`: coded orientation, even, never larger than the source. */
export function decodeSize(
  source: { width: number; height: number; rotation: 0 | 90 | 180 | 270 },
  maxSide: number,
): { width: number; height: number } | undefined {
  const long = Math.max(source.width, source.height);
  if (!(long > 0) || long <= maxSide) return undefined;
  const k = maxSide / long;
  const even = (n: number) => Math.max(2, Math.round((n * k) / 2) * 2);
  const w = even(source.width);
  const h = even(source.height);
  return source.rotation === 90 || source.rotation === 270 ? { width: h, height: w } : { width: w, height: h };
}

const GRAB_TIMEOUT_MS = 10000;
/** How far before the wanted time to start; more if that fails, for files whose index we can't read. */
const GRAB_LOOKBACK_S = [0.35, 12, Number.POSITIVE_INFINITY];

type EncodedFrame = { bytes: Uint8Array; width: number; height: number };

async function decodeOne(
  uri: string,
  time: number,
  lookback: number,
  opts: GrabOptions,
): Promise<EncodedFrame> {
  const timing = fileIndex(uri)?.video ?? null;
  const { start, end } = openRange(time, time, timing?.lastTime ?? 0, lookback, timing);
  const duration = end - start + 1;
  // A hair ahead, so that a frame stamped exactly at that time counts as reached.
  const target = time + 0.002 - start;
  const resolution = opts.maxSide && opts.source ? decodeSize(opts.source, opts.maxSide) : undefined;
  const extractor = createSyncExtractor({
    duration,
    items: [
      {
        id: 'frame',
        path: toPath(uri),
        compositionStartTime: 0,
        startTime: start,
        duration,
        ...(resolution ? { resolution } : null),
      },
    ],
  });
  const format = opts.format === 'png' ? ImageFormat.PNG : ImageFormat.JPEG;
  const quality = opts.quality ?? 92;
  return withDecodeTimeout(extractor, GRAB_TIMEOUT_MS, () =>
    runOnRuntimeAsync(mediaRuntime('grab'), () => {
      'worklet';
      if (!makeSkiaContextCurrent()) throw new Error('No GPU context for decoding.');
      extractor.start();
      const frame = decodeSyncFrame(extractor, 'frame', target);
      if (!frame) throw new Error('No frame at that time.');
      const image = frameToImage(frame);
      const bytes = image.encodeToBytes(format, quality);
      image.dispose();
      if (!bytes) throw new Error('The frame could not be encoded.');
      return { bytes, width: frame.width, height: frame.height };
    }),
  );
}

/** Decodes the frame shown at `time` (seconds) of a video and returns it encoded. */
export async function grabFrame(uri: string, time: number, opts: GrabOptions = {}): Promise<EncodedFrame> {
  const wanted = Math.max(0, time);
  let last: unknown = null;
  for (const lookback of GRAB_LOOKBACK_S) {
    try {
      return await decodeOne(uri, wanted, lookback, opts);
    } catch (e) {
      last = e;
      if (wanted <= lookback) break;
    }
  }
  throw last instanceof Error ? last : new Error('The video frame could not be read.');
}

/**
 * Freeze frames, covers and thumbnails: writes the frame shown at `time` to
 * `outPath` (path or file:// URI, overwritten) as JPEG or PNG. Sizes returned
 * are upright display pixels.
 */
export async function grabFrameToFile(
  uri: string,
  time: number,
  outPath: string,
  opts: GrabOptions = {},
): Promise<{ width: number; height: number }> {
  const frame = await grabFrame(uri, time, opts);
  const file = new File(outPath.startsWith('/') ? `file://${outPath}` : outPath);
  if (file.exists) file.delete();
  file.create({ intermediates: true });
  file.write(frame.bytes);
  return { width: frame.width, height: frame.height };
}
