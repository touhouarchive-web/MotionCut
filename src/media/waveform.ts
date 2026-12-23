/**
 * Loudness of sound files, for drawing. Worked out once per file, a piece at a
 * time, and kept in the cache folder. Long files show up bit by bit.
 */
import { useCallback, useSyncExternalStore } from 'react';

import type { ID, MediaAsset } from '@/engine/types';
import { useProjectStore } from '@/engine/useProjectStore';
import { pcmDevice } from './export/audio/device';
import { openPcm, pcmBlocks } from './export/audio/pcm';
import { addPeaks, BUCKETS_PER_SECOND, packPeaks, unpackPeaks } from './export/audio/peaks';
import { isExporting, whenNotExporting } from './export/exportState';
import { readPeaks, writePeaks } from './export/files/peakCache';
import { errorText, mediaLog } from './playback/log';
import type { Waveform } from './types';

/** Enough for the peaks of anything audible, at a quarter of the memory. */
const SAMPLE_RATE = 11025;
const BLOCK_S = 8;
const SHOW_EVERY_MS = 500;

type Entry = { wave: Waveform | null; listeners: Set<() => void>; started: boolean };

const entries = new Map<string, Entry>();
let queue: Promise<void> = Promise.resolve();

function entryOf(uri: string): Entry {
  let entry = entries.get(uri);
  if (!entry) entries.set(uri, (entry = { wave: null, listeners: new Set(), started: false }));
  return entry;
}

function show(entry: Entry, peaks: number[]): void {
  entry.wave = { peaks, bucketsPerSecond: BUCKETS_PER_SECOND };
  for (const listener of entry.listeners) listener();
}

async function measure(asset: MediaAsset, entry: Entry): Promise<void> {
  const cached = await readPeaks(asset.uri);
  if (cached) {
    show(entry, unpackPeaks(cached));
    return;
  }
  const started = Date.now();
  const reader = await openPcm(asset.uri, { sampleRate: SAMPLE_RATE, duration: asset.duration }, pcmDevice);
  try {
    const length = reader.duration > 0 ? reader.duration : asset.duration;
    const peaks = new Float32Array(Math.max(1, Math.ceil(length * BUCKETS_PER_SECOND)));
    let shownAt = Date.now();
    for await (const block of pcmBlocks({ ...reader, duration: length }, BLOCK_S)) {
      if (isExporting()) await whenNotExporting();
      addPeaks(peaks, block, block.start);
      const done = Math.ceil((block.start + block.length / block.sampleRate) * BUCKETS_PER_SECOND);
      if (Date.now() - shownAt > SHOW_EVERY_MS && done < peaks.length) {
        show(entry, Array.from(peaks.subarray(0, done)));
        shownAt = Date.now();
      }
      await pcmDevice.pause();
    }
    const packed = packPeaks(peaks);
    writePeaks(asset.uri, packed);
    show(entry, unpackPeaks(packed));
    mediaLog('i', 'waveform', `${asset.name}: ${length.toFixed(0)}s in ${((Date.now() - started) / 1000).toFixed(1)}s`);
  } finally {
    reader.close();
  }
}

/** Starts measuring a file unless that has happened already. One file at a time. */
function start(asset: MediaAsset): void {
  const entry = entryOf(asset.uri);
  if (entry.started) return;
  entry.started = true;
  queue = queue.then(async () => {
    try {
      if (isExporting()) await whenNotExporting();
      await measure(asset, entry);
    } catch (e) {
      // An empty waveform, so that nobody waits for it.
      show(entry, entry.wave?.peaks ?? []);
      mediaLog('w', 'waveform', `${asset.name}: ${errorText(e)}`);
    }
  });
}

/** null until the first part is known. `peaks` is empty for files without readable sound. */
export function useWaveform(assetId: ID): Waveform | null {
  const asset = useProjectStore((s) => s.project?.assets[assetId]);
  const uri = asset?.hasAudio ? asset.uri : null;
  const subscribe = useCallback(
    (listener: () => void) => {
      if (uri === null) return () => undefined;
      const entry = entryOf(uri);
      entry.listeners.add(listener);
      const current = useProjectStore.getState().project?.assets[assetId];
      if (current) start(current);
      return () => void entry.listeners.delete(listener);
    },
    [uri, assetId],
  );
  return useSyncExternalStore(subscribe, () => (uri === null ? null : entryOf(uri).wave));
}
