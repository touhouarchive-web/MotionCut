/** Builds tiny media files for tests. Not used by the app. */

const text = (s: string): number[] => [...s].map((c) => c.charCodeAt(0));
const n32 = (v: number): number[] => [(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255];
const n16 = (v: number): number[] => [(v >> 8) & 255, v & 255];
const box = (type: string, ...parts: number[][]): number[] => {
  const body = parts.flat();
  return [...n32(body.length + 8), ...text(type), ...body];
};
const zeros = (n: number): number[] => new Array<number>(n).fill(0);

const MATRICES: Record<number, number[]> = {
  0: [0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000],
  90: [0, 0x10000, 0, -0x10000, 0, 0, 0, 0, 0x40000000],
  180: [-0x10000, 0, 0, 0, -0x10000, 0, 0, 0, 0x40000000],
  270: [0, -0x10000, 0, 0x10000, 0, 0, 0, 0, 0x40000000],
};

function trak(opts: {
  kind: 'vide' | 'soun';
  timescale: number;
  rotation?: number;
  entry: number[];
  count: number;
  delta: number;
  /** Instead of `delta`: [frames, ticks each]. */
  runs?: [number, number][];
  sizes: number[];
  chunkOffsets: number[];
  perChunk: number;
  mediaTime?: number;
  sync?: number[];
}): number[] {
  const tkhd = box('tkhd', n32(7), zeros(36), MATRICES[opts.rotation ?? 0]!.flatMap(n32), zeros(8));
  const edts = opts.mediaTime ? [box('edts', box('elst', n32(0), n32(1), n32(1000), n32(opts.mediaTime), n32(0x10000)))] : [];
  const stbl = box(
    'stbl',
    box('stsd', n32(0), n32(1), opts.entry),
    box('stts', n32(0), n32(opts.runs?.length ?? 1), (opts.runs ?? [[opts.count, opts.delta]]).flat().flatMap(n32)),
    ...(opts.sync ? [box('stss', n32(0), n32(opts.sync.length), opts.sync.flatMap(n32))] : []),
    box('stsc', n32(0), n32(1), n32(1), n32(opts.perChunk), n32(1)),
    box('stsz', n32(0), n32(0), n32(opts.count), opts.sizes.flatMap(n32)),
    box('stco', n32(0), n32(opts.chunkOffsets.length), opts.chunkOffsets.flatMap(n32)),
  );
  return box(
    'trak',
    tkhd,
    ...edts,
    box(
      'mdia',
      box('mdhd', n32(0), zeros(8), n32(opts.timescale), n32(opts.count * opts.delta), zeros(4)),
      box('hdlr', n32(0), n32(0), text(opts.kind), zeros(13)),
      box('minf', stbl),
    ),
  );
}

/** Colour description; transfer 18 is HLG, 16 is PQ. */
export const colourBox = (transfer: number): number[] => box('colr', text('nclx'), n16(9), n16(transfer), n16(9), [0]);
/** Dolby Vision configuration. Compatibility 0 means that nothing else can show the picture. */
export const dolbyBox = (profile: number, compatibility: number): number[] =>
  box('dvvC', [1, 0, profile << 1, 0x35, compatibility << 4], zeros(19));

export type TestMp4 = { bytes: Uint8Array; packets: number[][] };

/**
 * An MP4 with an optional video track (one byte per frame) and an optional AAC
 * track whose packets hold their own index. The index sits at the end.
 */
export function makeMp4(opts: {
  video?: {
    width: number;
    height: number;
    rotation: number;
    fps: number;
    frames: number;
    codec?: string;
    /** Boxes behind the codec's own, such as `colourBox(18)`. */
    boxes?: number[][];
    /** Uneven frames: [frames, seconds each]. Has to add up to `frames`. */
    timing?: [number, number][];
  };
  audio?: { packets: number; priming?: boolean };
}): TestMp4 {
  const ftyp = box('ftyp', text('isom'), zeros(4));
  const packets = Array.from({ length: opts.audio?.packets ?? 0 }, (_, i) => [i & 255, i >> 8, ...zeros(i % 5)]);
  const frames = opts.video?.frames ?? 0;
  const audioStart = ftyp.length + 8;
  // Audio in chunks of 4 packets with a 3-byte gap in between.
  const chunkOffsets: number[] = [];
  const data: number[] = [];
  packets.forEach((p, i) => {
    if (i % 4 === 0) {
      if (i > 0) data.push(0xee, 0xee, 0xee);
      chunkOffsets.push(audioStart + data.length);
    }
    data.push(...p);
  });
  const videoStart = audioStart + data.length;
  data.push(...zeros(frames));
  const seconds = Math.max(frames / (opts.video?.fps ?? 1), (packets.length * 1024) / 48000);
  const traks: number[][] = [];
  if (opts.video) {
    const { width, height, rotation, fps, codec, boxes, timing } = opts.video;
    traks.push(
      trak({
        kind: 'vide',
        timescale: fps * 100,
        rotation,
        entry: box(codec ?? 'avc1', zeros(6), n16(1), zeros(16), n16(width), n16(height), zeros(50), ...(boxes ?? [])),
        count: frames,
        delta: 100,
        ...(timing ? { runs: timing.map(([n, s]): [number, number] => [n, Math.round(s * fps * 100)]) } : null),
        sizes: new Array<number>(frames).fill(1),
        chunkOffsets: [videoStart],
        perChunk: frames,
        sync: Array.from({ length: Math.ceil(frames / fps) }, (_, i) => i * fps + 1),
      }),
    );
  }
  if (opts.audio) {
    // AAC-LC, 48 kHz (index 3), stereo.
    const esds = box('esds', n32(0), [3, 25, 0, 1, 0, 4, 17, 0x40, 0x15, ...zeros(11), 5, 2, 0x11, 0x90, 6, 1, 2]);
    traks.push(
      trak({
        kind: 'soun',
        timescale: 48000,
        entry: box('mp4a', zeros(6), n16(1), zeros(8), n16(2), n16(16), zeros(4), n16(48000), n16(0), esds),
        count: packets.length,
        delta: 1024,
        sizes: packets.map((p) => p.length),
        chunkOffsets,
        perChunk: 4,
        ...(opts.audio.priming ? { mediaTime: 1024 } : null),
      }),
    );
  }
  const moov = box('moov', box('mvhd', n32(0), zeros(8), n32(1000), n32(Math.round(seconds * 1000)), zeros(80)), ...traks);
  return { bytes: Uint8Array.from([...ftyp, ...box('mdat', data), ...moov]), packets };
}

/** A constant bitrate MP3: 128 kbit/s, 44.1 kHz, stereo, 417-byte frames that hold their index. */
export function makeMp3(frames: number, opts: { id3?: number; info?: { delay: number } } = {}): Uint8Array {
  const out: number[] = [];
  if (opts.id3) out.push(0x49, 0x44, 0x33, 3, 0, 0, 0, 0, opts.id3 >> 7, opts.id3 & 127, ...zeros(opts.id3));
  const frame = (body: number[]) => out.push(0xff, 0xfb, 0x90, 0x00, ...body, ...zeros(413 - body.length));
  if (opts.info) {
    frame([...zeros(32), ...text('Info'), ...n32(0), ...text('LAME3.100'), ...zeros(12), (opts.info.delay >> 4) & 255, (opts.info.delay & 15) << 4, 0]);
  }
  for (let i = 0; i < frames; i++) frame([i & 255, i >> 8]);
  return Uint8Array.from(out);
}

/** A HEIC photo made of tiles, in the way phones write them. */
export function makeHeif(opts: {
  /** 'av01' makes an AVIF. */
  codec?: 'hvc1' | 'av01';
  config: ArrayLike<number>;
  tiles: ArrayLike<number>[];
  columns: number;
  rows: number;
  tileWidth: number;
  tileHeight: number;
  width: number;
  height: number;
  /** Quarter turns ANTICLOCKWISE, as stored. */
  irot?: number;
  /** 0 = top and bottom swapped, 1 = left and right swapped. */
  imir?: number;
  /** Order of the two transformations. */
  mirrorFirst?: boolean;
}): Uint8Array {
  const grid = opts.tiles.length > 1;
  const count = opts.tiles.length;
  const primary = grid ? count + 1 : 1;
  const codec = opts.codec ?? 'hvc1';
  const properties = [
    box(codec === 'hvc1' ? 'hvcC' : 'av1C', Array.from(opts.config)),
    box('ispe', n32(0), n32(opts.tileWidth), n32(opts.tileHeight)),
    box('ispe', n32(0), n32(opts.width), n32(opts.height)),
  ];
  const extra: number[] = [];
  const addMirror = () => {
    if (opts.imir === undefined) return;
    properties.push(box('imir', [opts.imir]));
    extra.push(0x80 | properties.length);
  };
  if (opts.mirrorFirst) addMirror();
  if (opts.irot !== undefined) {
    properties.push(box('irot', [opts.irot]));
    extra.push(0x80 | properties.length);
  }
  if (!opts.mirrorFirst) addMirror();
  const infe = (id: number, type: string) => box('infe', [2, 0, 0, 0], n16(id), n16(0), text(type), [0]);
  const associations: number[] = [];
  for (let id = 1; id <= count; id++) {
    const own = grid ? [] : extra;
    associations.push(...n16(id), 2 + own.length, 0x81, 2, ...own);
  }
  if (grid) associations.push(...n16(primary), 1 + extra.length, 3, ...extra);
  const gridItem = [0, 0, opts.rows - 1, opts.columns - 1, ...n16(opts.width), ...n16(opts.height)];
  const brand = codec === 'hvc1' ? 'heic' : 'avif';
  const ftyp = box('ftyp', text(brand), n32(0), text(`mif1${brand}`));
  const sizes = opts.tiles.map((t) => t.length);
  const meta = (dataStart: number) => {
    const locations: number[] = [];
    let at = dataStart;
    sizes.forEach((size, i) => {
      locations.push(...n16(i + 1), ...n16(0), ...n16(0), ...n16(1), ...n32(at), ...n32(size));
      at += size;
    });
    // The grid description sits inside 'idat' (construction method 1).
    if (grid) locations.push(...n16(primary), ...n16(1), ...n16(0), ...n16(1), ...n32(0), ...n32(gridItem.length));
    return box(
      'meta',
      n32(0),
      box('hdlr', n32(0), n32(0), text('pict'), zeros(13)),
      box('pitm', n32(0), n16(primary)),
      box('iloc', [1, 0, 0, 0], [0x44, 0x00], n16(count + (grid ? 1 : 0)), locations),
      box('iinf', n32(0), n16(count + (grid ? 1 : 0)), ...opts.tiles.map((_, i) => infe(i + 1, codec)), ...(grid ? [infe(primary, 'grid')] : [])),
      ...(grid ? [box('iref', n32(0), box('dimg', n16(primary), n16(count), ...opts.tiles.map((_, i) => n16(i + 1))))] : []),
      box('iprp', box('ipco', ...properties), box('ipma', n32(0), n32(count + (grid ? 1 : 0)), associations)),
      ...(grid ? [box('idat', gridItem)] : []),
    );
  };
  const dataStart = ftyp.length + meta(0).length + 8;
  const data = opts.tiles.flatMap((t) => Array.from(t));
  return Uint8Array.from([...ftyp, ...meta(dataStart), ...n32(data.length + 8), ...text('mdat'), ...data]);
}
