/** Finds the frames of an MP3 file, so that a part of it can be decoded on its own. */
import { fourCC, u24, u32, type ByteSource } from './bytes';

export type Mp3Index = {
  sampleRate: number;
  samplesPerFrame: number;
  frameCount: number;
  /** File offset of each frame; one extra entry marks the end of the last. */
  offsets: Float64Array;
  /** Samples to skip at the start (encoder and decoder delay). */
  delay: number;
};

const BITRATES_V1 = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320];
const BITRATES_V2 = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160];
const RATES = [44100, 48000, 32000];

type Header = { size: number; sampleRate: number; samples: number; mono: boolean; v1: boolean };

/** Parses a Layer III frame header; null if it isn't one. */
export function parseHeader(b: Uint8Array, at: number): Header | null {
  if (b[at] !== 0xff || (b[at + 1]! & 0xe0) !== 0xe0) return null;
  const version = (b[at + 1]! >> 3) & 3;
  const layer = (b[at + 1]! >> 1) & 3;
  const bitrateIndex = b[at + 2]! >> 4;
  const rateIndex = (b[at + 2]! >> 2) & 3;
  if (version === 1 || layer !== 1 || bitrateIndex === 0 || bitrateIndex === 15 || rateIndex === 3) return null;
  const v1 = version === 3;
  const sampleRate = RATES[rateIndex]! / (v1 ? 1 : version === 2 ? 2 : 4);
  const bitrate = (v1 ? BITRATES_V1 : BITRATES_V2)[bitrateIndex]! * 1000;
  const padding = (b[at + 2]! >> 1) & 1;
  const samples = v1 ? 1152 : 576;
  return { size: Math.floor((samples / 8) * (bitrate / sampleRate)) + padding, sampleRate, samples, mono: b[at + 3]! >> 6 === 3, v1 };
}

function id3Size(source: ByteSource): number {
  const h = source.read(0, 10);
  if (h.length < 10 || h[0] !== 0x49 || h[1] !== 0x44 || h[2] !== 0x33) return 0;
  const size = ((h[6]! & 0x7f) << 21) | ((h[7]! & 0x7f) << 14) | ((h[8]! & 0x7f) << 7) | (h[9]! & 0x7f);
  return 10 + size + (h[5]! & 0x10 ? 10 : 0);
}

/** Encoder delay from a Xing/Info header frame, or null if the frame holds audio. */
function infoFrame(b: Uint8Array, at: number, h: Header): { delay: number } | null {
  const tag = at + 4 + (h.v1 ? (h.mono ? 17 : 32) : h.mono ? 9 : 17);
  if (tag + 8 > b.length) return null;
  const name = fourCC(b, tag);
  if (name !== 'Xing' && name !== 'Info') return fourCC(b, at + 36) === 'VBRI' ? { delay: 0 } : null;
  const flags = u32(b, tag + 4);
  const lame = tag + 8 + (flags & 1 ? 4 : 0) + (flags & 2 ? 4 : 0) + (flags & 4 ? 100 : 0) + (flags & 8 ? 4 : 0);
  if (lame + 24 > b.length) return { delay: 0 };
  const delay = u24(b, lame + 21) >> 12;
  return { delay: delay > 0 ? delay + 529 : 0 };
}

const BLOCK = 256 * 1024;

/**
 * Walks through all frame headers. `pause` is awaited between blocks so that a
 * long file doesn't hold up the thread.
 */
export async function indexMp3(source: ByteSource, pause: () => Promise<void> = async () => {}): Promise<Mp3Index | null> {
  let offset = id3Size(source);
  let offsets = new Float64Array(8192);
  let count = 0;
  let first: Header | null = null;
  let delay = 0;
  let lost = 0;
  let checkedInfo = false;
  while (offset + 4 < source.size) {
    const block = source.read(offset, BLOCK);
    let at = 0;
    while (at + 4 <= block.length) {
      const h = parseHeader(block, at);
      // Two in a row, or it was a coincidence.
      if (h && !first) {
        if (at + h.size + 4 > block.length && offset + at + h.size + 4 < source.size && at > 0) break;
        const next = parseHeader(block, at + h.size);
        if (!next || next.sampleRate !== h.sampleRate) {
          at++;
          if (++lost > 1 << 20) return null;
          continue;
        }
      }
      if (!h || (first && h.sampleRate !== first.sampleRate)) {
        at++;
        if (!first && ++lost > 1 << 20) return null;
        continue;
      }
      if (offset + at + h.size > source.size) {
        at = block.length;
        offset = source.size;
        break;
      }
      first ??= h;
      if (!checkedInfo) {
        // The header frame needs to be in this block as a whole; blocks are far bigger.
        checkedInfo = true;
        const info = infoFrame(block, at, h);
        if (info) {
          delay = info.delay;
          at += h.size;
          continue;
        }
      }
      if (count + 1 >= offsets.length) {
        const bigger = new Float64Array(offsets.length * 2);
        bigger.set(offsets);
        offsets = bigger;
      }
      offsets[count++] = offset + at;
      offsets[count] = offset + at + h.size;
      at += h.size;
    }
    if (offset >= source.size || block.length < BLOCK) break;
    offset += Math.max(1, at);
    await pause();
  }
  if (!first || count < 2) return null;
  return {
    sampleRate: first.sampleRate,
    samplesPerFrame: first.samples,
    frameCount: count,
    offsets: offsets.slice(0, count + 1),
    delay,
  };
}

/** The bytes of frames [from, to). */
export function mp3Frames(source: ByteSource, index: Mp3Index, from: number, to: number): Uint8Array {
  const start = index.offsets[from]!;
  return source.read(start, index.offsets[to]! - start);
}
