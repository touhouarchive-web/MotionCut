/**
 * Reads the index ('moov') of MP4, MOV, M4A and 3GP files: real sizes, rotation,
 * durations, and where every audio packet lives. The audio decoder we have can
 * only decode whole files, so long ones are cut into packets with this.
 */
import { fourCC, i32, u16, u32, u64, type ByteSource } from './bytes';

export type Rotation = 0 | 90 | 180 | 270;

export type Mp4Video = {
  codec: string;
  /** As stored, before rotation. */
  codedWidth: number;
  codedHeight: number;
  /** As displayed. */
  width: number;
  height: number;
  rotation: Rotation;
  frameCount: number;
  fps: number;
  /** Presentation time of the first and last frame, seconds. */
  firstTime: number;
  lastTime: number;
  /** Times of the frames a decoder can start from; empty when every frame is one. */
  syncTimes: number[];
  /** Frames that stay on screen for long, as screen recordings have them: shown in [from, to). */
  pauses: { from: number; to: number }[];
  /** Brighter than a normal picture; the decoder hands it over without converting its colours. */
  hdr: 'hlg' | 'pq' | null;
  /**
   * Where the file says "Dolby Vision", if its picture is a plain one without that
   * remark: the file position of the box's four-letter type. Else null.
   */
  dolbyVisionAt: number | null;
};

export type Mp4Audio = {
  /** Sample entry: 'mp4a', 'alac', 'Opus', 'samr'... */
  codec: string;
  /** From the decoder configuration: 2 = AAC-LC, 5 = HE-AAC, 29 = HE-AACv2; 0 if unknown. */
  objectType: number;
  /** ADTS sampling frequency index and channel configuration of the AAC core. */
  frequencyIndex: number;
  channelConfig: number;
  sampleRate: number;
  channels: number;
  /** Seconds of one packet. */
  packetDuration: number;
  packetCount: number;
  packetOffsets: Float64Array;
  packetSizes: Uint32Array;
  /** Presentation time of packet 0; negative when encoder priming is to be skipped. */
  firstTime: number;
};

export type Mp4Info = { duration: number; video: Mp4Video | null; audio: Mp4Audio | null };

type Box = { type: string; start: number; end: number };

const MAX_INDEX_BYTES = 96 * 1024 * 1024;
/** Frames shown for longer than this are listed in `pauses`. */
const PAUSE_S = 0.25;
const MAX_PAUSES = 20000;

function* boxes(b: Uint8Array, from: number, to: number): Generator<Box> {
  let at = from;
  while (at + 8 <= to) {
    let size = u32(b, at);
    let header = 8;
    if (size === 1 && at + 16 <= to) {
      size = u64(b, at + 8);
      header = 16;
    } else if (size === 0) {
      size = to - at;
    }
    if (size < header || at + size > to) return;
    yield { type: fourCC(b, at + 4), start: at + header, end: at + size };
    at += size;
  }
}

function child(b: Uint8Array, box: Box, type: string): Box | null {
  for (const c of boxes(b, box.start, box.end)) if (c.type === type) return c;
  return null;
}

function path(b: Uint8Array, box: Box, ...types: string[]): Box | null {
  let at: Box | null = box;
  for (const t of types) {
    if (!at) return null;
    at = child(b, at, t);
  }
  return at;
}

/** Finds a top-level box without reading the rest of the file. */
function readTopLevel(source: ByteSource, type: string): { bytes: Uint8Array; offset: number } | null {
  let at = 0;
  for (let guard = 0; guard < 4096 && at + 8 <= source.size; guard++) {
    const head = source.read(at, 16);
    if (head.length < 8) return null;
    let size = u32(head, 0);
    let header = 8;
    if (size === 1 && head.length >= 16) {
      size = u64(head, 8);
      header = 16;
    } else if (size === 0) {
      size = source.size - at;
    }
    if (size < header) return null;
    if (fourCC(head, 4) === type) {
      if (size > MAX_INDEX_BYTES) return null;
      const box = source.read(at + header, size - header);
      return box.length === size - header ? { bytes: box, offset: at + header } : null;
    }
    at += size;
  }
  return null;
}

export function isMp4(source: ByteSource): boolean {
  const head = source.read(0, 12);
  if (head.length < 12) return false;
  return ['ftyp', 'moov', 'mdat', 'wide', 'free', 'skip'].includes(fourCC(head, 4));
}

function rotationOf(b: Uint8Array, tkhd: Box): Rotation {
  const matrix = tkhd.start + (b[tkhd.start] === 1 ? 52 : 40);
  const a = i32(b, matrix);
  const bb = i32(b, matrix + 4);
  const degrees = Math.round((Math.atan2(bb, a) * 180) / Math.PI / 90) * 90;
  return (((degrees % 360) + 360) % 360) as Rotation;
}

type Stts = { count: number; delta: number }[];

function readStts(b: Uint8Array, box: Box | null): Stts {
  if (!box) return [];
  const n = Math.min(u32(b, box.start + 4), Math.floor((box.end - box.start - 8) / 8));
  const out: Stts = [];
  for (let i = 0; i < n; i++) out.push({ count: u32(b, box.start + 8 + i * 8), delta: u32(b, box.start + 12 + i * 8) });
  return out;
}

/** Decode time of ascending sample indices, walking the run-length table once. */
function sampleClock(runs: Stts): (index: number) => number {
  let run = 0;
  let firstOfRun = 0;
  let ticksAtRun = 0;
  return (index) => {
    while (run < runs.length - 1 && index >= firstOfRun + runs[run]!.count) {
      ticksAtRun += runs[run]!.count * runs[run]!.delta;
      firstOfRun += runs[run]!.count;
      run++;
    }
    return ticksAtRun + (index - firstOfRun) * (runs[run]?.delta ?? 0);
  };
}

/** Composition offset of ascending sample indices. */
function compositionOffsets(b: Uint8Array, box: Box | null): (index: number) => number {
  if (!box) return () => 0;
  const n = Math.min(u32(b, box.start + 4), Math.floor((box.end - box.start - 8) / 8));
  let run = 0;
  let firstOfRun = 0;
  return (index) => {
    while (run < n - 1 && index >= firstOfRun + u32(b, box.start + 8 + run * 8)) {
      firstOfRun += u32(b, box.start + 8 + run * 8);
      run++;
    }
    return n > 0 ? i32(b, box.start + 12 + run * 8) : 0;
  };
}

/** Where the edit list puts media time 0 on the movie's clock, seconds. */
function editOffset(b: Uint8Array, trak: Box, timescale: number, movieTimescale: number): number {
  const elst = path(b, trak, 'edts', 'elst');
  if (!elst) return 0;
  const wide = b[elst.start] === 1;
  const n = u32(b, elst.start + 4);
  let offset = 0;
  let at = elst.start + 8;
  for (let i = 0; i < n && at + (wide ? 20 : 12) <= elst.end; i++) {
    const duration = wide ? u64(b, at) : u32(b, at);
    const mediaTime = wide ? i32(b, at + 8) * 0x100000000 + u32(b, at + 12) : i32(b, at + 4);
    at += wide ? 20 : 12;
    if (mediaTime < 0) {
      offset += duration / movieTimescale;
    } else {
      return offset - mediaTime / timescale;
    }
  }
  return offset;
}

const FREQUENCIES = [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350];

type AacConfig = { objectType: number; frequencyIndex: number; channelConfig: number };

/** AudioSpecificConfig (ISO 14496-3). */
export function parseAacConfig(c: Uint8Array): AacConfig | null {
  let bit = 0;
  const take = (n: number): number => {
    let v = 0;
    for (let i = 0; i < n; i++, bit++) v = (v << 1) | (((c[bit >> 3] ?? 0) >> (7 - (bit & 7))) & 1);
    return v;
  };
  const objectTypeField = (): number => {
    const t = take(5);
    return t === 31 ? 32 + take(6) : t;
  };
  const frequency = (): number => {
    const index = take(4);
    if (index !== 15) return index;
    return FREQUENCIES.indexOf(take(24));
  };
  if (c.length < 2) return null;
  const objectType = objectTypeField();
  const frequencyIndex = frequency();
  const channelConfig = take(4);
  if (frequencyIndex < 0 || frequencyIndex > 12) return null;
  return { objectType, frequencyIndex, channelConfig };
}

/** Decoder configuration inside an 'esds' box: object type byte and specific info. */
function readEsds(b: Uint8Array, box: Box): { type: number; config: Uint8Array | null } | null {
  let at = box.start + 4;
  const descriptor = (): { tag: number; start: number; end: number } | null => {
    if (at + 2 > box.end) return null;
    const tag = b[at++]!;
    let size = 0;
    for (let i = 0; i < 4 && at < box.end; i++) {
      const v = b[at++]!;
      size = (size << 7) | (v & 0x7f);
      if (!(v & 0x80)) break;
    }
    return { tag, start: at, end: Math.min(box.end, at + size) };
  };
  const es = descriptor();
  if (!es || es.tag !== 3) return null;
  const flags = b[es.start + 2]!;
  at = es.start + 3 + (flags & 0x80 ? 2 : 0) + (flags & 0x20 ? 2 : 0);
  if (flags & 0x40) at += 1 + b[at]!;
  const config = descriptor();
  if (!config || config.tag !== 4) return null;
  const type = b[config.start]!;
  at = config.start + 13;
  const specific = descriptor();
  return { type, config: specific && specific.tag === 5 ? b.slice(specific.start, specific.end) : null };
}

function packetTable(b: Uint8Array, stbl: Box): { offsets: Float64Array; sizes: Uint32Array } | null {
  const stsz = child(b, stbl, 'stsz');
  const stsc = child(b, stbl, 'stsc');
  const stco = child(b, stbl, 'stco');
  const co64 = child(b, stbl, 'co64');
  const chunkBox = stco ?? co64;
  if (!stsz || !stsc || !chunkBox) return null;
  const fixed = u32(b, stsz.start + 4);
  const count = u32(b, stsz.start + 8);
  if (fixed === 0 && stsz.start + 12 + count * 4 > stsz.end) return null;
  const sizes = new Uint32Array(count);
  for (let i = 0; i < count; i++) sizes[i] = fixed || u32(b, stsz.start + 12 + i * 4);
  const chunks = u32(b, chunkBox.start + 4);
  const runs = u32(b, stsc.start + 4);
  const offsets = new Float64Array(count);
  let packet = 0;
  let run = 0;
  for (let chunk = 0; chunk < chunks && packet < count; chunk++) {
    while (run < runs - 1 && chunk + 1 >= u32(b, stsc.start + 8 + (run + 1) * 12)) run++;
    const perChunk = u32(b, stsc.start + 12 + run * 12);
    let at = stco ? u32(b, chunkBox.start + 8 + chunk * 4) : u64(b, chunkBox.start + 8 + chunk * 8);
    for (let k = 0; k < perChunk && packet < count; k++) {
      offsets[packet] = at;
      at += sizes[packet]!;
      packet++;
    }
  }
  return packet === count ? { offsets, sizes } : null;
}

/** What the boxes behind a video sample entry's fixed fields say about its colours. */
function readColours(b: Uint8Array, entry: number, end: number, codec: string, fileOffset: number): Pick<Mp4Video, 'hdr' | 'dolbyVisionAt'> {
  let hdr: Mp4Video['hdr'] = null;
  let dolbyVisionAt: number | null = null;
  for (const box of boxes(b, entry + 86, end)) {
    if (box.type === 'colr' && box.end - box.start >= 10 && fourCC(b, box.start) === 'nclx') {
      const transfer = u16(b, box.start + 6);
      hdr = transfer === 18 ? 'hlg' : transfer === 16 ? 'pq' : hdr;
    } else if ((box.type === 'dvcC' || box.type === 'dvvC') && box.end - box.start >= 5) {
      // Without a compatibility id, or under a name of its own, the picture can't be shown any other way.
      const compatible = b[box.start + 4]! >> 4 !== 0;
      if (compatible && ['hvc1', 'hev1', 'avc1', 'avc3'].includes(codec)) dolbyVisionAt = fileOffset + box.start - 4;
    }
  }
  return { hdr, dolbyVisionAt };
}

function readPauses(b: Uint8Array, runs: Stts, ctts: Box | null, timescale: number, shift: number): Mp4Video['pauses'] {
  const out: Mp4Video['pauses'] = [];
  const clock = sampleClock(runs);
  const offset = compositionOffsets(b, ctts);
  let index = 0;
  for (const run of runs) {
    const length = run.delta / timescale;
    for (let i = 0; length > PAUSE_S && i < run.count && out.length < MAX_PAUSES; i++) {
      const from = (clock(index + i) + offset(index + i)) / timescale + shift;
      out.push({ from, to: from + length });
    }
    index += run.count;
  }
  return out;
}

function readVideo(b: Uint8Array, trak: Box, stbl: Box, timescale: number, shift: number, fileOffset: number): Mp4Video | null {
  const tkhd = child(b, trak, 'tkhd');
  const stsd = child(b, stbl, 'stsd');
  if (!tkhd || !stsd) return null;
  const entry = stsd.start + 8;
  const codec = fourCC(b, entry + 4);
  const codedWidth = u16(b, entry + 32);
  const codedHeight = u16(b, entry + 34);
  const rotation = rotationOf(b, tkhd);
  const turned = rotation === 90 || rotation === 270;
  const runs = readStts(b, child(b, stbl, 'stts'));
  const frameCount = runs.reduce((n, r) => n + r.count, 0);
  const ticks = runs.reduce((n, r) => n + r.count * r.delta, 0);
  const ctts = child(b, stbl, 'ctts');

  let firstTime = Infinity;
  let lastTime = 0;
  const near = (from: number, to: number) => {
    const clock = sampleClock(runs);
    const offset = compositionOffsets(b, ctts);
    for (let i = Math.max(0, from); i < Math.min(frameCount, to); i++) {
      const t = (clock(i) + offset(i)) / timescale + shift;
      firstTime = Math.min(firstTime, t);
      lastTime = Math.max(lastTime, t);
    }
  };
  // Frames are stored in decoding order, so look at a few around each end.
  near(0, 32);
  near(frameCount - 32, frameCount);

  const syncTimes: number[] = [];
  const stss = child(b, stbl, 'stss');
  if (stss) {
    const n = Math.min(u32(b, stss.start + 4), Math.floor((stss.end - stss.start - 8) / 4));
    const clock = sampleClock(runs);
    const offset = compositionOffsets(b, ctts);
    for (let i = 0; i < n; i++) {
      const index = u32(b, stss.start + 8 + i * 4) - 1;
      syncTimes.push((clock(index) + offset(index)) / timescale + shift);
    }
  }
  return {
    codec,
    codedWidth,
    codedHeight,
    width: turned ? codedHeight : codedWidth,
    height: turned ? codedWidth : codedHeight,
    rotation,
    frameCount,
    fps: ticks > 0 ? (frameCount * timescale) / ticks : 0,
    firstTime: Number.isFinite(firstTime) ? firstTime : 0,
    lastTime,
    syncTimes,
    pauses: readPauses(b, runs, ctts, timescale, shift),
    ...readColours(b, entry, Math.min(stsd.end, entry + u32(b, entry)), codec, fileOffset),
  };
}

function readAudio(b: Uint8Array, stbl: Box, timescale: number, shift: number): Mp4Audio | null {
  const stsd = child(b, stbl, 'stsd');
  if (!stsd || stsd.end - stsd.start < 44) return null;
  const entry = stsd.start + 8;
  const entryEnd = Math.min(stsd.end, entry + u32(b, entry));
  const codec = fourCC(b, entry + 4);
  const version = u16(b, entry + 16);
  const channels = u16(b, entry + 24);
  const sampleRate = u16(b, entry + 32);
  const extra = version === 1 ? 16 : version === 2 ? 36 : 0;

  let objectType = 0;
  let frequencyIndex = -1;
  let channelConfig = 0;
  let esds: Box | null = null;
  for (const box of boxes(b, entry + 36 + extra, entryEnd)) {
    if (box.type === 'esds') esds = box;
    // QuickTime wraps it once more.
    else if (box.type === 'wave') esds = child(b, box, 'esds') ?? esds;
  }
  if (esds) {
    const info = readEsds(b, esds);
    const aac = info?.config && (info.type === 0x40 || (info.type >= 0x66 && info.type <= 0x68)) ? parseAacConfig(info.config) : null;
    if (aac) ({ objectType, frequencyIndex, channelConfig } = aac);
  }

  const table = packetTable(b, stbl);
  const runs = readStts(b, child(b, stbl, 'stts'));
  const count = table?.sizes.length ?? runs.reduce((n, r) => n + r.count, 0);
  return {
    codec,
    objectType,
    frequencyIndex,
    channelConfig,
    sampleRate: sampleRate || FREQUENCIES[frequencyIndex] || timescale,
    channels,
    packetDuration: (runs[0]?.delta ?? 0) / timescale,
    packetCount: count,
    packetOffsets: table?.offsets ?? new Float64Array(0),
    packetSizes: table?.sizes ?? new Uint32Array(0),
    firstTime: shift,
  };
}

/** null when the file isn't an MP4 or has no readable index. */
export function readMp4(source: ByteSource): Mp4Info | null {
  if (!isMp4(source)) return null;
  const index = readTopLevel(source, 'moov');
  if (!index) return null;
  const b = index.bytes;
  const moov: Box = { type: 'moov', start: 0, end: b.length };
  const mvhd = child(b, moov, 'mvhd');
  if (!mvhd) return null;
  const wide = b[mvhd.start] === 1;
  const movieTimescale = u32(b, mvhd.start + (wide ? 20 : 12)) || 1000;
  const movieDuration = (wide ? u64(b, mvhd.start + 24) : u32(b, mvhd.start + 16)) / movieTimescale;

  let video: Mp4Video | null = null;
  let audio: Mp4Audio | null = null;
  let duration = 0;
  for (const trak of boxes(b, moov.start, moov.end)) {
    if (trak.type !== 'trak') continue;
    const mdia = child(b, trak, 'mdia');
    const mdhd = mdia && child(b, mdia, 'mdhd');
    const hdlr = mdia && child(b, mdia, 'hdlr');
    const stbl = mdia && path(b, mdia, 'minf', 'stbl');
    if (!mdhd || !hdlr || !stbl) continue;
    const timescale = u32(b, mdhd.start + (b[mdhd.start] === 1 ? 20 : 12)) || 1;
    const shift = editOffset(b, trak, timescale, movieTimescale);
    const kind = fourCC(b, hdlr.start + 8);
    if (kind === 'vide' && !video) {
      video = readVideo(b, trak, stbl, timescale, shift, index.offset);
      if (video) duration = Math.max(duration, video.lastTime + (video.fps > 0 ? 1 / video.fps : 0));
    } else if (kind === 'soun' && !audio) {
      audio = readAudio(b, stbl, timescale, shift);
      if (audio) duration = Math.max(duration, shift + audio.packetCount * audio.packetDuration);
    }
  }
  return { duration: movieDuration > 0 ? movieDuration : duration, video, audio };
}

/** More than two speakers. The channel count of the sample entry is often wrong; the AAC configuration isn't. */
export function isSurround(audio: Mp4Audio): boolean {
  return audio.channels > 2 || audio.channelConfig > 2;
}

/** True when `adtsPackets` can wrap this track. */
export function isPlainAac(audio: Mp4Audio): boolean {
  return (
    audio.codec === 'mp4a' &&
    [2, 5, 29].includes(audio.objectType) &&
    audio.frequencyIndex >= 0 &&
    audio.channelConfig >= 1 &&
    audio.channelConfig <= 7 &&
    audio.packetDuration > 0 &&
    audio.packetOffsets.length === audio.packetCount &&
    audio.packetCount > 0
  );
}

/** Packets [from, to) as an ADTS stream, a format decoders can open on its own. */
export function adtsPackets(source: ByteSource, audio: Mp4Audio, from: number, to: number): Uint8Array {
  let total = 0;
  for (let i = from; i < to; i++) total += audio.packetSizes[i]! + 7;
  const out = new Uint8Array(total);
  let at = 0;
  let i = from;
  while (i < to) {
    // Read packets that lie next to each other in one go.
    let end = i + 1;
    let bytes = audio.packetSizes[i]!;
    while (end < to && audio.packetOffsets[end] === audio.packetOffsets[i]! + bytes) bytes += audio.packetSizes[end++]!;
    const data = source.read(audio.packetOffsets[i]!, bytes);
    let read = 0;
    for (; i < end; i++) {
      const size = audio.packetSizes[i]!;
      const frame = size + 7;
      out[at] = 0xff;
      out[at + 1] = 0xf1;
      out[at + 2] = (1 << 6) | (audio.frequencyIndex << 2) | (audio.channelConfig >> 2);
      out[at + 3] = ((audio.channelConfig & 3) << 6) | (frame >> 11);
      out[at + 4] = (frame >> 3) & 0xff;
      out[at + 5] = ((frame & 7) << 5) | 0x1f;
      out[at + 6] = 0xfc;
      out.set(data.subarray(read, read + size), at + 7);
      read += size;
      at += frame;
    }
  }
  return out;
}
