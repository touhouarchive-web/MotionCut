/** Loudness peaks for drawing waveforms. */
import type { Pcm } from './pcm';

export const BUCKETS_PER_SECOND = 50;

/**
 * Writes the peaks of a block that starts at `start` seconds into `out`, keeping
 * larger values that are already there. Looks at no more than ~256 samples per
 * bucket and channel.
 */
export function addPeaks(out: Float32Array, pcm: Pcm, start: number, bucketsPerSecond = BUCKETS_PER_SECOND): void {
  const perBucket = pcm.sampleRate / bucketsPerSecond;
  const stride = Math.max(1, Math.floor(perBucket / 256));
  const offset = start * bucketsPerSecond;
  for (const data of pcm.channels.slice(0, 2)) {
    let i = 0;
    let bucket = Math.floor(offset + 1e-6);
    while (i < pcm.length && bucket < out.length) {
      const end = Math.min(pcm.length, Math.max(i + 1, Math.ceil((bucket + 1 - offset) * perBucket)));
      let peak = out[bucket]!;
      for (; i < end; i += stride) {
        const v = data[i]!;
        const a = v < 0 ? -v : v;
        if (a > peak) peak = a;
      }
      i = end;
      out[bucket] = peak > 1 ? 1 : peak;
      bucket++;
    }
  }
}

/** One byte per bucket, for the disk cache. Quiet parts keep more precision. */
export function packPeaks(peaks: ArrayLike<number>): Uint8Array {
  const out = new Uint8Array(peaks.length);
  for (let i = 0; i < out.length; i++) out[i] = Math.round(Math.sqrt(Math.min(1, Math.max(0, peaks[i]!))) * 255);
  return out;
}

export function unpackPeaks(bytes: Uint8Array): number[] {
  const out = new Array<number>(bytes.length);
  for (let i = 0; i < bytes.length; i++) {
    const v = bytes[i]! / 255;
    out[i] = v * v;
  }
  return out;
}
