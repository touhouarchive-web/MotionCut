/**
 * Retimed copies of clips that a decoder can't play as they are: changed speed,
 * reversed, and sound with fades or volume keyframes.
 *
 * Preview and export ask `resolveVideo` / `resolveSound` which file to open.
 * The preview starts missing bakes with `syncBakes` and shows the original in
 * the meantime; the export waits for `ensureBaked` first.
 */
import { useMemo } from 'react';
import { create } from 'zustand';

import { needsBake } from '@/engine/timeMap';
import type { AudioLayer, ID, Layer, MediaAsset, Project, VideoLayer } from '@/engine/types';
import { useProjectStore } from '@/engine/useProjectStore';

import { bakeAudio } from './bake/audioBake';
import {
  EMPTY_INDEX,
  evict,
  findBake,
  putEntry,
  touchEntry,
  type CacheHit,
  type CacheIndex,
} from './bake/cacheIndex';
import { bakeFile, deleteBake, freeSpace, loadIndex, saveIndex } from './bake/files';
import { BakeError, createBakeQueue, type JobState } from './bake/queue';
import { audioSpec, constantVolume, videoSpec, type BakeSpec } from './bake/spec';
import { bakeVideo, canBakeVideo } from './bake/videoBake';
import type { AudioSource, VideoSource } from './playback/clips';
import { errorText, mediaLog } from './playback/log';
import type { BakeStatus } from './types';

const MAX_CACHE_BYTES = 1.5e9;
const MIN_FREE_BYTES = 250e6;
/** Below this, a failed bake has most likely filled the phone. */
const FULL_BYTES = 40e6;
const STORAGE_FULL = 'There is not enough free storage to process this clip.';

type BakeState = {
  jobs: Record<string, JobState>;
  /** Goes up when a baked file appears or disappears, so that players look again. */
  filesVersion: number;
};

export const useBakeJobs = create<BakeState>(() => ({ jobs: {}, filesVersion: 0 }));

let index: CacheIndex | null = null;
/** Sound files the player could not handle; they are converted to WAV. */
const convertUris = new Set<string>();
let neededKeys: ReadonlySet<string> = new Set();

function cache(): CacheIndex {
  index ??= canBakeVideo() ? loadIndex() : EMPTY_INDEX;
  return index;
}

function lookup(spec: BakeSpec): CacheHit | null {
  return findBake(cache(), spec);
}

function setIndex(next: CacheIndex): void {
  index = next;
  saveIndex(next);
}

function trimCache(maxBytes: number, needed: ReadonlySet<string>, from: CacheIndex): void {
  const cleaned = evict(from, maxBytes, needed);
  for (const entry of cleaned.removed) deleteBake(entry.file);
  setIndex(cleaned.index);
}

async function runBake(spec: BakeSpec, onProgress: (p: number) => void, signal: AbortSignal): Promise<void> {
  if (freeSpace() < MIN_FREE_BYTES) {
    // Copies made for other projects can be made again.
    trimCache(0, neededKeys, cache());
    if (freeSpace() < MIN_FREE_BYTES) throw new BakeError(STORAGE_FULL);
  }
  const started = Date.now();
  const fileName = `${spec.key}.${spec.kind === 'video' ? 'mp4' : 'wav'}`;
  const result =
    spec.kind === 'video'
      ? await bakeVideo(spec, fileName, onProgress, signal)
      : await bakeAudio(spec, fileName, onProgress, signal);
  mediaLog('i', 'bake', `${spec.kind} done in ${((Date.now() - started) / 1000).toFixed(1)}s, ${(result.bytes / 1e6).toFixed(1)} MB`);
  const next = putEntry(cache(), {
    key: spec.key,
    file: fileName,
    bytes: result.bytes,
    used: Date.now(),
    kind: spec.kind,
    family: spec.family,
    from: spec.sourceIn,
    to: spec.sourceOut,
    duration: result.duration,
    rate: spec.speed.mode === 'constant' ? spec.speed.rate : 1,
    reversed: spec.reversed,
  });
  trimCache(MAX_CACHE_BYTES, new Set([...neededKeys, spec.key]), next);
  useBakeJobs.setState((s) => ({ filesVersion: s.filesVersion + 1 }));
}

const queue = createBakeQueue<BakeSpec>({
  isReady: (spec) => lookup(spec) !== null,
  run: async (spec, onProgress, signal) => {
    try {
      await runBake(spec, onProgress, signal);
    } catch (e) {
      if (signal.aborted) throw e;
      mediaLog('e', 'bake', `${spec.kind} failed: ${errorText(e)}`);
      throw freeSpace() < FULL_BYTES ? new BakeError(STORAGE_FULL) : e;
    }
  },
  onState: (key, state) =>
    useBakeJobs.setState((s) => {
      const before = s.jobs[key];
      if (!state) {
        if (!before) return s;
        const jobs = { ...s.jobs };
        delete jobs[key];
        return { jobs };
      }
      const same =
        before?.state === state.state &&
        (state.state !== 'pending' || (before.state === 'pending' && Math.abs(before.progress - state.progress) < 0.01));
      return same ? s : { jobs: { ...s.jobs, [key]: state } };
    }),
});

// ───────────── What a layer needs ─────────────

type Timed = VideoLayer | AudioLayer;
const isTimed = (layer: Layer): layer is Timed => layer.type === 'video' || layer.type === 'audio';

function layerSpecs(layer: Timed, asset: MediaAsset, fps: number): BakeSpec[] {
  const out: BakeSpec[] = [];
  if (layer.type === 'video') {
    const video = videoSpec(layer, asset, fps);
    if (video) out.push(video);
  }
  if (!layer.muted && asset.hasAudio) {
    const audio = audioSpec(layer, asset, convertUris.has(asset.uri));
    if (audio) out.push(audio);
  }
  return out;
}

function projectSpecs(project: Project): BakeSpec[] {
  const out = new Map<string, { spec: BakeSpec; start: number }>();
  for (const comp of Object.values(project.comps)) {
    for (const layer of Object.values(comp.layers)) {
      if (!isTimed(layer)) continue;
      const asset = project.assets[layer.assetId];
      if (!asset) continue;
      for (const spec of layerSpecs(layer, asset, project.fps)) {
        if (!out.has(spec.key)) out.set(spec.key, { spec, start: layer.start });
      }
    }
  }
  // Sound is quick and is missed first; then in the order it is played.
  return [...out.values()]
    .sort((a, b) => (a.spec.kind === b.spec.kind ? a.start - b.start : a.spec.kind === 'audio' ? -1 : 1))
    .map((x) => x.spec);
}

/** Starts, reorders and cancels bakes to match the project. Call it when edits have settled. */
export function syncBakes(project: Project | null): void {
  if (!canBakeVideo()) return;
  const specs = project ? projectSpecs(project) : [];
  neededKeys = new Set(specs.flatMap((s) => [s.key, lookup(s)?.entry.key ?? s.key]));
  let next = cache();
  const now = Date.now();
  for (const entry of next.entries) {
    if (neededKeys.has(entry.key) && now - entry.used > 60000) next = touchEntry(next, entry.key, now);
  }
  if (next !== cache()) setIndex(next);
  queue.setWanted(specs);
}

/**
 * Stops bakes that an edit has made useless. Cheap enough for every change of a
 * drag; new ones are only started by `syncBakes`.
 */
export function dropStaleBakes(project: Project): void {
  if (!queue.isIdle()) queue.keepOnly(new Set(projectSpecs(project).map((s) => s.key)));
}

/**
 * Resolves when every clip of the project has the files it needs; rejects with
 * a readable message if one can't be processed, or with an AbortError.
 */
export async function ensureBaked(
  project: Project,
  onProgress?: (progress: number) => void,
  signal?: AbortSignal,
): Promise<void> {
  const specs = canBakeVideo() ? projectSpecs(project) : [];
  if (specs.length === 0) {
    onProgress?.(1);
    return;
  }
  neededKeys = new Set([...neededKeys, ...specs.map((s) => s.key)]);
  await queue.require(specs, onProgress, signal);
}

export function retryFailedBakes(): void {
  queue.retryFailed();
}

/** Plays a sound file from a WAV copy from now on. false if that was already being done. */
export function convertSound(uri: string): boolean {
  if (convertUris.has(uri) || uri.endsWith('.wav')) return false;
  convertUris.add(uri);
  useBakeJobs.setState((s) => ({ filesVersion: s.filesVersion + 1 }));
  return true;
}

/** Drops a baked file that turned out to be unreadable. false if `uri` isn't one. */
export function forgetBake(uri: string): boolean {
  const entry = cache().entries.find((e) => uri.endsWith(`/${e.file}`));
  if (!entry) return false;
  setIndex({ version: 2, entries: cache().entries.filter((e) => e !== entry) });
  deleteBake(entry.file);
  useBakeJobs.setState((s) => ({ filesVersion: s.filesVersion + 1 }));
  return true;
}

// ───────────── Which file to open ─────────────

/**
 * The file and range that show a video layer. With `retime` null it plays at
 * 1x from `srcIn`. Otherwise there is no baked copy yet: `uri` is the original,
 * and `clampedSourceTime(retime, localTime)` gives its file time.
 */
export function resolveVideo(layer: VideoLayer, asset: MediaAsset, fps?: number): VideoSource {
  const original = { width: asset.width, height: asset.height, rotation: asset.rotation };
  if (!needsBake(layer)) {
    return { uri: asset.uri, srcIn: layer.sourceIn, srcOut: layer.sourceOut, fileDuration: asset.duration, retime: null, ...original };
  }
  const spec = videoSpec(layer, asset, fps ?? projectFps());
  const hit = spec ? lookup(spec) : null;
  if (!hit) {
    return {
      uri: asset.uri,
      srcIn: layer.sourceIn,
      srcOut: layer.sourceOut,
      fileDuration: asset.duration,
      retime: {
        sourceIn: layer.sourceIn,
        sourceOut: layer.sourceOut,
        speed: layer.speed,
        reversed: layer.reversed,
        duration: layer.duration,
      },
      ...original,
    };
  }
  const long = Math.max(asset.width, asset.height);
  const scale = long > spec!.maxSide ? spec!.maxSide / long : 1;
  return {
    uri: bakeFile(hit.entry.file).uri,
    srcIn: hit.offset,
    srcOut: Math.min(hit.entry.duration, hit.offset + layer.duration),
    fileDuration: hit.entry.duration,
    retime: null,
    width: Math.round(asset.width * scale),
    height: Math.round(asset.height * scale),
    // Baked frames are stored upright.
    rotation: 0,
  };
}

/**
 * The file, range and constant volume (0..1) that sound like a layer, or null
 * for silence. While a bake is missing, a clip with fades plays without them,
 * and a retimed one is silent.
 */
export function resolveSound(layer: VideoLayer | AudioLayer, asset: MediaAsset): AudioSource | null {
  if (layer.muted || !asset.hasAudio) return null;
  const spec = audioSpec(layer, asset, convertUris.has(asset.uri));
  const constant = constantVolume(layer);
  if (!spec) {
    if (constant === 0) return null;
    return { uri: asset.uri, srcIn: layer.sourceIn, srcOut: layer.sourceOut, volume: constant ?? 0 };
  }
  const hit = lookup(spec);
  if (hit) {
    return {
      uri: bakeFile(hit.entry.file).uri,
      srcIn: hit.offset,
      srcOut: Math.min(hit.entry.duration, hit.offset + layer.duration),
      volume: constant ?? 1,
    };
  }
  if (needsBake(layer) || convertUris.has(asset.uri)) return null;
  const peak = layer.volume.keyframes.reduce((m, k) => Math.max(m, k.value), layer.volume.keyframes.length > 0 ? 0 : layer.volume.value);
  return { uri: asset.uri, srcIn: layer.sourceIn, srcOut: layer.sourceOut, volume: Math.min(1, peak) };
}

/** `resolveVideo` by asset table, for callers that hold a layer only. null if the media is missing. */
export function resolvePlayable(layer: VideoLayer, assets: Record<ID, MediaAsset>): VideoSource | null {
  const asset = assets[layer.assetId];
  return asset ? resolveVideo(layer, asset) : null;
}

function projectFps(): number {
  return useProjectStore.getState().project?.fps ?? 30;
}

// ───────────── Status for the UI ─────────────

function findLayer(project: Project | null, id: ID): Layer | null {
  if (!project) return null;
  for (const comp of Object.values(project.comps)) {
    const layer = comp.layers[id];
    if (layer) return layer;
  }
  return null;
}

const NONE: BakeStatus = { state: 'none' };

/** Progress of a layer's retimed copy, for a spinner or an error on its clip. */
export function useBakeStatus(layerId: ID): BakeStatus {
  const layer = useProjectStore((s) => findLayer(s.project, layerId));
  const asset = useProjectStore((s) => (layer && isTimed(layer) ? (s.project?.assets[layer.assetId] ?? null) : null));
  const fps = useProjectStore((s) => s.project?.fps ?? 30);
  const version = useBakeJobs((s) => s.filesVersion);
  const specs = useMemo(
    () => (canBakeVideo() && layer && isTimed(layer) && asset ? layerSpecs(layer, asset, fps) : []),
    // `version` also changes when a file has to be converted.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [layer, asset, fps, version],
  );
  const main = specs.find((s) => s.kind === 'video') ?? specs[0];
  const second = specs.find((s) => s !== main);
  const mainJob = useBakeJobs((s) => (main ? s.jobs[main.key] : undefined));
  const secondJob = useBakeJobs((s) => (second ? s.jobs[second.key] : undefined));
  return useMemo(() => {
    if (!main) return NONE;
    for (const job of [mainJob, secondJob]) if (job?.state === 'error') return { state: 'error', message: job.message };
    const left = [main, second].filter((s): s is BakeSpec => s !== undefined && !lookup(s));
    if (left.length === 0) {
      const hit = lookup(main);
      return hit ? { state: 'ready', uri: bakeFile(hit.entry.file).uri } : NONE;
    }
    const progress = left.map((s) => {
      const job = s === main ? mainJob : secondJob;
      return job?.state === 'pending' ? job.progress : 0;
    });
    return { state: 'pending', progress: Math.min(...progress) };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [main, second, mainJob, secondJob, version]);
}
