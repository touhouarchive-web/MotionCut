import { toUri } from './paths';

/**
 * Thin typed wrapper over react-native-audio-api 1.0.
 *
 * `decodeAudio` always decodes the WHOLE file into 32-bit float memory:
 * minutes x 60 x sampleRate x channels x 4 bytes. Ask for a low sample rate
 * when precision doesn't matter (waveforms), and never decode an hour-long
 * file at full rate.
 */
type AudioApi = typeof import('react-native-audio-api');

let api: AudioApi | null = null;
let loadError: string | null = null;

function requireApi(): AudioApi {
  if (api) return api;
  try {
    // Lazy: loading it installs native bindings, which plain editing doesn't need.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    api = require('react-native-audio-api') as AudioApi;
    return api;
  } catch (e) {
    loadError = e instanceof Error ? e.message : String(e);
    throw new Error(`Audio engine unavailable: ${loadError}`);
  }
}

export function audioLoadError(): string | null {
  return loadError;
}

export type DecodedAudio = {
  sampleRate: number;
  /** Frames per channel. */
  length: number;
  /** Seconds. */
  duration: number;
  /** One array per channel, views onto native memory: read, don't write. */
  channels: Float32Array[];
};

function unpack(buffer: InstanceType<AudioApi['AudioBuffer']>): DecodedAudio {
  const channels: Float32Array[] = [];
  for (let c = 0; c < buffer.numberOfChannels; c++) channels.push(buffer.getChannelData(c));
  return { sampleRate: buffer.sampleRate, length: buffer.length, duration: buffer.duration, channels };
}

/**
 * Decodes the audio track of a local audio or video file.
 * `sampleRate` resamples while decoding; omit it for the file's own rate.
 */
export async function decodeAudio(uri: string, sampleRate?: number): Promise<DecodedAudio> {
  return unpack(await requireApi().decodeAudioData(toUri(uri), sampleRate));
}

/** Same for an encoded file held in memory (ADTS AAC, MP3, WAV...). */
export async function decodeAudioBytes(bytes: Uint8Array, sampleRate?: number): Promise<DecodedAudio> {
  const exact = bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength ? bytes : bytes.slice();
  return unpack(await requireApi().decodeAudioData(exact.buffer as ArrayBuffer, sampleRate));
}

/** Seconds, or null when the file has no readable audio. */
export async function probeAudioDuration(uri: string): Promise<number | null> {
  try {
    return await requireApi().getAudioDuration(toUri(uri));
  } catch {
    return null;
  }
}
