/** Browser twin, on Web Audio. */
export type DecodedAudio = {
  sampleRate: number;
  length: number;
  duration: number;
  channels: Float32Array[];
};

export function audioLoadError(): string | null {
  return null;
}

export async function decodeAudio(uri: string, sampleRate?: number): Promise<DecodedAudio> {
  return decodeAudioBytes(new Uint8Array(await (await fetch(uri)).arrayBuffer()), sampleRate);
}

export async function decodeAudioBytes(bytes: Uint8Array, sampleRate?: number): Promise<DecodedAudio> {
  const context = new OfflineAudioContext(1, 1, sampleRate ?? 44100);
  const buffer = await context.decodeAudioData(bytes.slice().buffer as ArrayBuffer);
  const channels: Float32Array[] = [];
  for (let c = 0; c < buffer.numberOfChannels; c++) channels.push(buffer.getChannelData(c));
  return { sampleRate: buffer.sampleRate, length: buffer.length, duration: buffer.duration, channels };
}

export async function probeAudioDuration(uri: string): Promise<number | null> {
  try {
    return (await decodeAudio(uri, 8000)).duration;
  } catch {
    return null;
  }
}
