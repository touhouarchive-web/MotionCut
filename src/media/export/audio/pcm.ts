/**
 * Decoded audio in pieces.
 *
 * The decoder we have turns a whole file into 32-bit floats at once: an hour of
 * stereo at 44.1 kHz would need 1.3 GB. So short files are decoded whole, and
 * long AAC (MP4, MOV, M4A), MP3 and WAV files are decoded a few seconds at a
 * time by handing the decoder small self-contained streams.
 */
import type { ByteSource } from './bytes';
import { indexMp3, mp3Frames, type Mp3Index } from './mp3';
import { adtsPackets, isPlainAac, readMp4, type Mp4Audio } from './mp4';
import { readWav, wavFrames, type WavInfo } from './wav';

export type Pcm = { sampleRate: number; length: number; channels: Float32Array[] };

export type PcmDeps = {
  open: (uri: string) => Promise<ByteSource>;
  /** Whole file; `sampleRate` resamples while decoding. */
  decodeFile: (uri: string, sampleRate?: number) => Promise<Pcm>;
  decodeBytes: (bytes: Uint8Array, extension: string, sampleRate?: number) => Promise<Pcm>;
  /** Lets other work run. */
  pause: () => Promise<void>;
};

export type PcmReader = {
  /** Seconds. */
  duration: number;
  /**
   * Audio of [start, start + seconds). Shorter at the end of the file, empty
   * beyond it. The sample rate may differ from the one asked for.
   */
  read: (start: number, seconds: number) => Promise<Pcm>;
  close: () => void;
};

export type PcmOptions = {
  /** Wanted sample rate; the file's own if left out. */
  sampleRate?: number;
  /** Length of the file, used when its container doesn't tell. */
  duration?: number;
  /** Files that need more memory than this are decoded in pieces. */
  wholeBytes?: number;
};

const DEFAULT_WHOLE_BYTES = 64 * 1024 * 1024;
/** Never decode more than this at once, whatever the file is. */
const MAX_BYTES = 220 * 1024 * 1024;
const MIN_RATE = 4000;
/** Decoders need a few packets to get going; those are thrown away. */
const AAC_WARMUP = 3;
const MP3_WARMUP = 12;

const floatBytes = (duration: number, sampleRate: number): number => duration * sampleRate * 2 * 4;

/** Cuts [offset, offset + length) out of a block, with silence before its start. */
function cut(pcm: Pcm, offset: number, length: number): Pcm {
  const end = Math.max(0, Math.min(pcm.length, offset + length));
  const total = Math.max(0, end - offset);
  if (total === 0) return { sampleRate: pcm.sampleRate, length: 0, channels: pcm.channels.map(() => new Float32Array(0)) };
  if (offset >= 0) {
    return { sampleRate: pcm.sampleRate, length: total, channels: pcm.channels.map((c) => c.subarray(offset, end)) };
  }
  const channels = pcm.channels.map((c) => {
    const padded = new Float32Array(total);
    padded.set(c.subarray(0, end), -offset);
    return padded;
  });
  return { sampleRate: pcm.sampleRate, length: total, channels };
}

function wholeReader(uri: string, duration: number, wanted: number | undefined, deps: PcmDeps): PcmReader {
  let rate = wanted ?? 44100;
  if (floatBytes(duration, rate) > MAX_BYTES) rate = Math.floor(MAX_BYTES / (duration * 8));
  if (rate < MIN_RATE) throw new Error('This audio is too long to process on a phone.');
  let decoded: Promise<Pcm> | null = null;
  return {
    duration,
    read: async (start, seconds) => {
      decoded ??= deps.decodeFile(uri, wanted === undefined && rate === 44100 ? undefined : rate);
      const pcm = await decoded;
      const from = Math.round(start * pcm.sampleRate);
      return cut(pcm, from, Math.round((start + seconds) * pcm.sampleRate) - from);
    },
    close: () => {
      decoded = null;
    },
  };
}

function aacReader(source: ByteSource, audio: Mp4Audio, wanted: number | undefined, deps: PcmDeps): PcmReader {
  const { packetDuration: step, packetCount: count, firstTime } = audio;
  return {
    duration: firstTime + count * step,
    read: async (start, seconds) => {
      const from = Math.max(0, Math.floor((start - firstTime) / step) - AAC_WARMUP);
      const to = Math.min(count, Math.ceil((start + seconds - firstTime) / step) + 1);
      if (to <= from) return { sampleRate: wanted ?? audio.sampleRate, length: 0, channels: [new Float32Array(0)] };
      const pcm = await deps.decodeBytes(adtsPackets(source, audio, from, to), 'aac', wanted);
      const offset = Math.round((start - (firstTime + from * step)) * pcm.sampleRate);
      return cut(pcm, offset, Math.round(seconds * pcm.sampleRate));
    },
    close: source.close,
  };
}

function mp3Reader(source: ByteSource, index: Mp3Index, wanted: number | undefined, deps: PcmDeps): PcmReader {
  const step = index.samplesPerFrame / index.sampleRate;
  const lead = index.delay / index.sampleRate;
  const count = index.frameCount;
  return {
    duration: Math.max(0, count * step - lead),
    read: async (start, seconds) => {
      const from = Math.max(0, Math.floor((start + lead) / step) - MP3_WARMUP);
      const to = Math.min(count, Math.ceil((start + seconds + lead) / step) + 1);
      if (to <= from) return { sampleRate: wanted ?? index.sampleRate, length: 0, channels: [new Float32Array(0)] };
      const pcm = await deps.decodeBytes(mp3Frames(source, index, from, to), 'mp3', wanted);
      // Frames that refer to data before the cut come out empty, so count from the end.
      const end = to * step - lead;
      const offset = pcm.length - Math.round((end - start) * pcm.sampleRate);
      return cut(pcm, offset, Math.round(seconds * pcm.sampleRate));
    },
    close: source.close,
  };
}

function wavReader(source: ByteSource, wav: WavInfo): PcmReader {
  return {
    duration: wav.length / wav.sampleRate,
    read: async (start, seconds) => {
      const from = Math.min(wav.length, Math.max(0, Math.round(start * wav.sampleRate)));
      const to = Math.min(wav.length, Math.max(from, Math.round((start + seconds) * wav.sampleRate)));
      const channels = wavFrames(source, wav, from, to);
      return { sampleRate: wav.sampleRate, length: channels[0]?.length ?? 0, channels };
    },
    close: source.close,
  };
}

/** Falls back to a whole-file decode if decoding in pieces doesn't work for this file. */
function withFallback(first: PcmReader, fallback: () => PcmReader): PcmReader {
  let reader = first;
  let proven = false;
  return {
    duration: first.duration,
    read: async (start, seconds) => {
      try {
        const pcm = await reader.read(start, seconds);
        if (pcm.length > 0) proven = true;
        return pcm;
      } catch (e) {
        if (proven || reader !== first) throw e;
        first.close();
        reader = fallback();
        return reader.read(start, seconds);
      }
    },
    close: () => reader.close(),
  };
}

/**
 * Surround sound as stereo. Channels come in the order front left, front right,
 * centre, low frequencies, then the ones behind. Taking just the first two would
 * lose the centre, which is where people speak.
 */
export function toStereo(pcm: Pcm): Pcm {
  const count = pcm.channels.length;
  if (count <= 2) return pcm;
  const [left, right] = pcm.channels as [Float32Array, Float32Array];
  const centre = count === 4 ? null : pcm.channels[2]!;
  const behind = pcm.channels.slice(count === 4 ? 2 : count === 5 ? 3 : 4);
  const side = Math.SQRT1_2;
  // So that the loudest possible sum still fits.
  const scale = 1 / (1 + (centre ? side : 0) + side * Math.ceil(behind.length / 2));
  const mix = (front: Float32Array, own: number): Float32Array => {
    const out = new Float32Array(pcm.length);
    const rear = behind.filter((_, i) => i % 2 === own || behind.length === 1);
    for (let i = 0; i < out.length; i++) {
      let v = front[i]! + (centre ? centre[i]! * side : 0);
      for (const c of rear) v += c[i]! * side;
      out[i] = v * scale;
    }
    return out;
  };
  return { sampleRate: pcm.sampleRate, length: pcm.length, channels: [mix(left, 0), mix(right, 1)] };
}

/** Opens a file's sound for reading a piece at a time, as mono or stereo. */
export async function openPcm(uri: string, opts: PcmOptions, deps: PcmDeps): Promise<PcmReader> {
  const reader = await openAny(uri, opts, deps);
  return { duration: reader.duration, read: async (start, seconds) => toStereo(await reader.read(start, seconds)), close: () => reader.close() };
}

async function openAny(uri: string, opts: PcmOptions, deps: PcmDeps): Promise<PcmReader> {
  const wholeBytes = opts.wholeBytes ?? DEFAULT_WHOLE_BYTES;
  const source = await deps.open(uri);
  try {
    const wav = readWav(source);
    if (wav) return wavReader(source, wav);

    const mp4 = readMp4(source);
    if (mp4 && !mp4.audio) throw new Error('This file has no sound.');
    const audio = mp4?.audio ?? null;
    let duration = audio ? audio.firstTime + audio.packetCount * audio.packetDuration : (opts.duration ?? 0);
    const whole = () => wholeReader(uri, duration, opts.sampleRate, deps);
    const small = () => duration > 0 && floatBytes(duration, opts.sampleRate ?? audio?.sampleRate ?? 44100) <= wholeBytes;
    if (small()) {
      source.close();
      return whole();
    }
    if (audio && isPlainAac(audio)) return withFallback(aacReader(source, audio, opts.sampleRate, deps), whole);
    if (!mp4) {
      const index = await indexMp3(source, deps.pause);
      if (index) {
        const reader = mp3Reader(source, index, opts.sampleRate, deps);
        duration = reader.duration;
        if (!small()) return withFallback(reader, whole);
        source.close();
        return whole();
      }
    }
    source.close();
    if (!(duration > 0)) duration = opts.duration ?? 600;
    return whole();
  } catch (e) {
    source.close();
    throw e;
  }
}

/** Reads a whole file as consecutive blocks of about `blockSeconds`. */
export async function* pcmBlocks(reader: PcmReader, blockSeconds: number): AsyncGenerator<Pcm & { start: number }> {
  for (let start = 0; start < reader.duration - 1e-3; start += blockSeconds) {
    const seconds = Math.min(blockSeconds, reader.duration - start);
    const pcm = await reader.read(start, seconds);
    if (pcm.length > 0) yield { ...pcm, start };
  }
}

/**
 * Mono at `targetRate`. Each output sample is the average of the input samples
 * it covers, which is enough of a low-pass for analysis.
 */
export function toMono(pcm: Pcm, targetRate: number): Float32Array {
  const a = pcm.channels[0] ?? new Float32Array(0);
  const b = pcm.channels[1] ?? a;
  const ratio = pcm.sampleRate / targetRate;
  if (Math.abs(ratio - 1) < 1e-3) {
    if (b === a) return a;
    const out = new Float32Array(pcm.length);
    for (let i = 0; i < out.length; i++) out[i] = (a[i]! + b[i]!) * 0.5;
    return out;
  }
  const n = Math.floor(pcm.length / ratio);
  const out = new Float32Array(n);
  let from = 0;
  for (let i = 0; i < n; i++) {
    const to = Math.max(from + 1, Math.min(pcm.length, Math.round((i + 1) * ratio)));
    let sum = 0;
    for (let k = from; k < to; k++) sum += a[k]! + b[k]!;
    out[i] = sum / (2 * (to - from));
    from = to < pcm.length ? to : pcm.length - 1;
  }
  return out;
}
