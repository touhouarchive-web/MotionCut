/** WAV files: reading any range directly, and the header for writing 16-bit ones. */
import { fourCC, u16le, u32le, type ByteSource } from './bytes';

export type WavInfo = {
  sampleRate: number;
  channels: number;
  bits: number;
  float: boolean;
  dataOffset: number;
  /** Frames per channel. */
  length: number;
};

export function readWav(source: ByteSource): WavInfo | null {
  const head = source.read(0, 12);
  if (head.length < 12 || fourCC(head, 0) !== 'RIFF' || fourCC(head, 8) !== 'WAVE') return null;
  let at = 12;
  let format: Omit<WavInfo, 'dataOffset' | 'length'> | null = null;
  for (let guard = 0; guard < 256 && at + 8 <= source.size; guard++) {
    const chunk = source.read(at, 8);
    const type = fourCC(chunk, 0);
    const size = u32le(chunk, 4);
    if (type === 'fmt ') {
      const f = source.read(at + 8, Math.min(size, 40));
      if (f.length < 16) return null;
      let tag = u16le(f, 0);
      if (tag === 0xfffe && f.length >= 26) tag = u16le(f, 24);
      const bits = u16le(f, 14);
      if ((tag !== 1 || ![8, 16, 24, 32].includes(bits)) && (tag !== 3 || bits !== 32)) return null;
      format = { sampleRate: u32le(f, 4), channels: u16le(f, 2), bits, float: tag === 3 };
    } else if (type === 'data' && format) {
      if (format.channels < 1 || format.sampleRate < 1) return null;
      // Streaming encoders leave the size at 0 or at the maximum.
      const bytes = Math.min(size === 0 ? Infinity : size, source.size - at - 8);
      const frame = (format.bits / 8) * format.channels;
      return { ...format, dataOffset: at + 8, length: Math.floor(bytes / frame) };
    }
    at += 8 + size + (size & 1);
  }
  return null;
}

/** Frames [from, to) as one float array per channel. */
export function wavFrames(source: ByteSource, wav: WavInfo, from: number, to: number): Float32Array[] {
  const step = wav.bits / 8;
  const frame = step * wav.channels;
  const bytes = source.read(wav.dataOffset + from * frame, (to - from) * frame);
  const count = Math.floor(bytes.length / frame);
  if (wav.bits === 16) {
    // The usual case, and by far the quickest way. Phones are little-endian, like WAV.
    const aligned = bytes.byteOffset % 2 === 0 ? bytes : bytes.slice();
    const samples = new Int16Array(aligned.buffer, aligned.byteOffset, count * wav.channels);
    return Array.from({ length: wav.channels }, (_, c) => {
      const data = new Float32Array(count);
      for (let i = 0, at = c; i < count; i++, at += wav.channels) data[i] = samples[at]! / 32768;
      return data;
    });
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const out: Float32Array[] = [];
  for (let c = 0; c < wav.channels; c++) {
    const data = new Float32Array(count);
    let at = c * step;
    for (let i = 0; i < count; i++, at += frame) {
      if (wav.float) data[i] = view.getFloat32(at, true);
      else if (wav.bits === 24) data[i] = (view.getInt16(at + 1, true) * 256 + view.getUint8(at)) / 8388608;
      else if (wav.bits === 32) data[i] = view.getInt32(at, true) / 2147483648;
      else data[i] = (view.getUint8(at) - 128) / 128;
    }
    out.push(data);
  }
  return out;
}

/** 44-byte header of a 16-bit PCM file with `frames` frames. */
export function wavHeader(sampleRate: number, channels: number, frames: number): Uint8Array {
  const data = frames * channels * 2;
  const out = new Uint8Array(44);
  const view = new DataView(out.buffer);
  const text = (at: number, s: string) => {
    for (let i = 0; i < s.length; i++) out[at + i] = s.charCodeAt(i);
  };
  text(0, 'RIFF');
  view.setUint32(4, 36 + data, true);
  text(8, 'WAVEfmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, channels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * channels * 2, true);
  view.setUint16(32, channels * 2, true);
  view.setUint16(34, 16, true);
  text(36, 'data');
  view.setUint32(40, data, true);
  return out;
}
