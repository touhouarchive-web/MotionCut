/**
 * Frames of video files as small JPEGs: made when they are first looked at, kept
 * in the cache folder, and shared by everything that shows the same moment at
 * about the same size.
 *
 * expo-video can make thumbnails as well, but only as native objects that
 * neither React Native's <Image> nor Skia can show, so frames are decoded here.
 */
import { FilterMode, ImageFormat, MipmapMode, Skia } from '@shopify/react-native-skia';
import { Directory, File, Paths } from 'expo-file-system';
import { useCallback, useEffect, useMemo, useSyncExternalStore } from 'react';
import { PixelRatio } from 'react-native';
import { runOnRuntimeAsync } from 'react-native-worklets';

import type { ID, MediaAsset } from '@/engine/types';
import { useProjectStore } from '@/engine/useProjectStore';
import { isExporting, whenNotExporting } from './export/exportState';
import { baseName } from './export/files/paths';
import { fileIndex } from './export/files/videoIndex';
import { openRange } from './export/render/plan';
import { nearestTime, planGrabs, thumbHeight, type Grab, type VideoTimes } from './export/render/thumbPlan';
import { toPath } from './native/paths';
import { mediaRuntime } from './native/runtimes';
import {
  createSyncExtractor,
  decodeSize,
  frameToImage,
  grabFrame,
  makeSkiaContextCurrent,
  skiaVideo,
  withDecodeTimeout,
  type VideoCompositionFramesExtractorSync,
} from './native/skiaVideo';
import { errorText, mediaLog } from './playback/log';

const FOLDER = 'thumbnails';
const MAX_CACHE_BYTES = 200e6;
const JPEG_QUALITY = 78;
/** Few at a time, so that what is on screen now comes first. */
const PER_RUN = 6;
const LOOKBACK_S = 0.35;
const TIMEOUT_MS = 9000;

/** All thumbnails of one file at one height. */
type Strip = {
  key: string;
  asset: MediaAsset;
  height: number;
  folder: Directory;
  /** Milliseconds → file. */
  known: Map<number, string>;
  /** Milliseconds → how many viewers want it. */
  wanted: Map<number, number>;
  failed: Set<number>;
  /** Strips asked for last are served first. */
  askedAt: number;
  version: number;
  listeners: Set<() => void>;
};

const strips = new Map<string, Strip>();
let clock = 0;
let running = false;

const toMs = (time: number): number => Math.max(0, Math.round(time * 1000));

function openStrip(asset: MediaAsset, height: number): Strip {
  const file = baseName(asset.uri).replace(/[^\w.-]/g, '_');
  const key = `${file}@${height}`;
  let strip = strips.get(key);
  if (strip) return strip;
  const folder = new Directory(Paths.cache, FOLDER, key);
  const known = new Map<number, string>();
  try {
    if (!folder.exists) folder.create({ intermediates: true, idempotent: true });
    for (const item of folder.list()) {
      const ms = Number(item.name.replace(/\.jpg$/, ''));
      if (item instanceof File && Number.isInteger(ms) && item.size > 0) known.set(ms, item.uri);
    }
  } catch (e) {
    mediaLog('w', 'thumbs', errorText(e));
  }
  strip = { key, asset, height, folder, known, wanted: new Map(), failed: new Set(), askedAt: 0, version: 0, listeners: new Set() };
  strips.set(key, strip);
  return strip;
}

function videoTimes(asset: MediaAsset): VideoTimes {
  const video = fileIndex(asset.uri)?.video;
  if (!video) return { syncTimes: [], allSync: false, lastTime: Math.max(0, asset.duration - 0.05) };
  return { syncTimes: video.syncTimes, allSync: video.syncTimes.length === 0, lastTime: video.lastTime };
}

function shrinkFrames(
  extractor: VideoCompositionFramesExtractorSync,
  at: number[],
  width: number,
  height: number,
  format: ImageFormat,
  quality: number,
): Uint8Array[] {
  'worklet';
  if (!makeSkiaContextCurrent()) throw new Error('No GPU context for thumbnails.');
  extractor.start();
  const surface = Skia.Surface.MakeOffscreen(width, height);
  if (!surface) throw new Error('Not enough graphics memory for thumbnails.');
  try {
    const canvas = surface.getCanvas();
    const out: Uint8Array[] = [];
    for (let i = 0; i < at.length; i++) {
      // Twice: the second call makes the decoder's GPU context hand over what it has drawn.
      extractor.decodeCompositionFrames(at[i]!);
      const frame = extractor.decodeCompositionFrames(at[i]!).thumb;
      if (!frame) throw new Error('No frame at that time.');
      const image = frameToImage(frame);
      canvas.drawImageRectOptions(
        image,
        Skia.XYWHRect(0, 0, frame.width, frame.height),
        Skia.XYWHRect(0, 0, width, height),
        FilterMode.Linear,
        MipmapMode.Linear,
        null,
      );
      surface.flush();
      const picture = surface.makeImageSnapshot();
      const bytes = picture.encodeToBytes(format, quality);
      picture.dispose();
      image.dispose();
      if (!bytes) throw new Error('A thumbnail could not be encoded.');
      out.push(bytes);
    }
    return out;
  } finally {
    surface.dispose();
  }
}

function keep(strip: Strip, time: number, bytes: Uint8Array): void {
  const ms = toMs(time);
  const file = new File(strip.folder, `${ms}.jpg`);
  file.write(bytes);
  strip.known.set(ms, file.uri);
}

function changed(strip: Strip): void {
  strip.version++;
  for (const listener of strip.listeners) listener();
}

async function decodeRun(strip: Strip, run: Grab[]): Promise<void> {
  const { asset, height } = strip;
  const aspect = asset.width > 0 && asset.height > 0 ? asset.width / asset.height : 1;
  const width = Math.max(2, Math.round(height * Math.min(4, aspect)));
  // A few times larger than needed: shrinking in two steps gives a smoother picture.
  const resolution = decodeSize(asset, 3 * Math.max(width, height));
  const { start, end } = openRange(run[0]!.at, run[run.length - 1]!.at + 0.25, asset.duration, LOOKBACK_S, fileIndex(asset.uri)?.video ?? null);
  const extractor = createSyncExtractor({
    duration: end + 1,
    items: [
      {
        id: 'thumb',
        path: toPath(asset.uri),
        compositionStartTime: start,
        startTime: start,
        duration: end - start,
        ...(resolution ? { resolution } : null),
      },
    ],
  });
  const at = run.map((g) => g.at + 0.002);
  const pictures = await withDecodeTimeout(extractor, TIMEOUT_MS, () =>
    runOnRuntimeAsync(mediaRuntime('grab'), shrinkFrames, extractor, at, width, height, ImageFormat.JPEG, JPEG_QUALITY),
  );
  run.forEach((grab, i) => keep(strip, grab.time, pictures[i]!));
}

async function serve(strip: Strip, list: number[]): Promise<void> {
  // For a whole strip a frame nearby will do; a single picture should be the exact one.
  const spacing = list.length > 1 ? (list[list.length - 1]! - list[0]!) / (list.length - 1) : 0;
  const runs = planGrabs(list, videoTimes(strip.asset), { tolerance: spacing * 0.25, maxGap: 1, maxCount: PER_RUN });
  const run = runs[0]!;
  try {
    await decodeRun(strip, run);
  } catch (e) {
    mediaLog('w', 'thumbs', `${strip.asset.name}: ${errorText(e)}`);
    // Recordings with long pauses between frames need a wider search, one by one.
    for (const { time, at } of run) {
      if (strip.known.has(toMs(time))) continue;
      try {
        const frame = await grabFrame(strip.asset.uri, at, { maxSide: strip.height * 2, source: strip.asset, quality: JPEG_QUALITY });
        keep(strip, time, frame.bytes);
      } catch {
        strip.failed.add(toMs(time));
      }
    }
  }
  changed(strip);
}

function missing(strip: Strip): number[] {
  return [...strip.wanted.keys()].filter((ms) => !strip.known.has(ms) && !strip.failed.has(ms)).sort((a, b) => a - b);
}

/** Works through what is wanted, one decoder at a time. */
async function work(): Promise<void> {
  if (running) return;
  running = true;
  try {
    for (;;) {
      if (isExporting()) await whenNotExporting();
      const next = [...strips.values()].filter((s) => missing(s).length > 0).sort((a, b) => b.askedAt - a.askedAt)[0];
      if (!next) break;
      await serve(next, missing(next).map((ms) => ms / 1000));
      // Playback and scrolling come first.
      await new Promise((resolve) => setTimeout(resolve, 16));
    }
  } catch (e) {
    mediaLog('e', 'thumbs', errorText(e));
  } finally {
    running = false;
  }
}

let trimmed = false;

/** Once per start: drops the thumbnails of files not seen for longest if there are too many. */
function trimCache(): void {
  if (trimmed) return;
  trimmed = true;
  setTimeout(() => {
    try {
      const root = new Directory(Paths.cache, FOLDER);
      if (!root.exists) return;
      const folders = root
        .list()
        .filter((d): d is Directory => d instanceof Directory && !strips.has(d.name))
        .map((dir) => ({ dir, size: dir.size ?? 0, at: dir.info().modificationTime ?? 0 }))
        .sort((a, b) => a.at - b.at);
      let total = root.size ?? 0;
      for (const { dir, size } of folders) {
        if (total <= MAX_CACHE_BYTES) break;
        dir.delete();
        total -= size;
      }
    } catch (e) {
      mediaLog('w', 'thumbs', `clean-up: ${errorText(e)}`);
    }
  }, 15000);
}

const NOTHING: (string | null)[] = [];

/**
 * File URIs of the frames at `at` (source seconds), in the same order. Until a
 * frame is ready its nearest neighbour stands in; null if there is none yet.
 */
export function useThumbnails(assetId: ID, at: number[], height: number): (string | null)[] {
  const asset = useProjectStore((s) => s.project?.assets[assetId]);
  const px = thumbHeight(height, PixelRatio.get());
  const usable = asset !== undefined && asset.kind === 'video' && skiaVideo !== null;
  const uri = usable ? asset.uri : null;
  const strip = useMemo(
    () => (usable ? openStrip(asset, px) : null),
    // The file decides, not the asset object, which changes when beats are stored in it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [uri, px],
  );
  const wantedKey = at.map(toMs).join(',');

  useEffect(() => {
    if (!strip || wantedKey === '') return;
    const list = wantedKey.split(',').map(Number);
    for (const ms of list) strip.wanted.set(ms, (strip.wanted.get(ms) ?? 0) + 1);
    strip.askedAt = ++clock;
    trimCache();
    // After this commit, so that all strips on screen have said what they want.
    const timer = setTimeout(() => void work(), 0);
    return () => {
      clearTimeout(timer);
      for (const ms of list) {
        const count = (strip.wanted.get(ms) ?? 1) - 1;
        if (count > 0) strip.wanted.set(ms, count);
        else strip.wanted.delete(ms);
      }
    };
  }, [strip, wantedKey]);

  const subscribe = useCallback(
    (listener: () => void) => {
      strip?.listeners.add(listener);
      return () => void strip?.listeners.delete(listener);
    },
    [strip],
  );
  const version = useSyncExternalStore(subscribe, () => strip?.version ?? 0);

  return useMemo(() => {
    if (wantedKey === '') return NOTHING;
    return wantedKey.split(',').map((text) => {
      if (!strip) return null;
      const ms = Number(text);
      const found = strip.known.get(ms);
      if (found) return found;
      const near = nearestTime(strip.known.keys(), ms);
      return near === null ? null : (strip.known.get(near) ?? null);
    });
    // `version` stands for the contents of `strip.known`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [strip, wantedKey, version]);
}
