/** Beat positions of a sound or video file. The analysis itself is in export/audio/beatAnalysis.ts. */
import type { ID } from '@/engine/types';
import { useProjectStore } from '@/engine/useProjectStore';
import { ANALYSIS_RATE, analyseBeats } from './export/audio/beatAnalysis';
import { pcmDevice } from './export/audio/device';
import { openPcm, pcmBlocks, toMono, type PcmReader } from './export/audio/pcm';
import { errorText, mediaLog } from './playback/log';

const BLOCK_S = 8;

const jobs = new Map<string, Promise<number[]>>();

async function* monoBlocks(reader: PcmReader): AsyncGenerator<Float32Array> {
  for await (const block of pcmBlocks(reader, BLOCK_S)) yield toMono(block, ANALYSIS_RATE);
}

async function analyse(uri: string, name: string, duration: number): Promise<number[]> {
  const started = Date.now();
  try {
    const reader = await openPcm(uri, { sampleRate: ANALYSIS_RATE, duration }, pcmDevice);
    try {
      const { beats, bpm } = await analyseBeats(monoBlocks(reader));
      mediaLog('i', 'beats', `${name}: ${beats.length} beats, ${bpm > 0 ? `${bpm.toFixed(1)} BPM` : 'no steady tempo'}, ${((Date.now() - started) / 1000).toFixed(1)}s`);
      return beats;
    } finally {
      reader.close();
    }
  } catch (e) {
    mediaLog('w', 'beats', `${name}: ${errorText(e)}`);
    throw new Error('The sound of this clip could not be read.');
  }
}

/**
 * Beats in source seconds, sorted. Empty for silence. Sound without a steady
 * tempo, such as speech, gives its strongest onsets instead.
 */
export function detectBeats(assetId: ID): Promise<number[]> {
  const asset = useProjectStore.getState().project?.assets[assetId];
  if (!asset) return Promise.reject(new Error('This clip is no longer in the project.'));
  if (!asset.hasAudio) return Promise.reject(new Error('This clip has no sound.'));
  let job = jobs.get(asset.uri);
  if (!job) {
    job = analyse(asset.uri, asset.name, asset.duration);
    jobs.set(asset.uri, job);
    // A failed or finished job may run again; the result is stored in the asset by the caller.
    const forget = () => void jobs.delete(asset.uri);
    job.then(forget, forget);
  }
  return job;
}
