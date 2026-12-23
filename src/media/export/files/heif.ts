/**
 * HEIC and AVIF photos, for a drawing engine that can't read them.
 *
 * Such a photo is one or many small video frames (tiles, usually 512 x 512) plus
 * instructions for putting them together. The phone's video decoder can decode
 * the tiles once they are wrapped as a video, which is what this file does.
 * Pure; `heic.ts` does the decoding.
 */
import { fourCC, u16, u32, u64 } from '../audio/bytes';

export type TiledPhoto = {
  /** An MP4 with one frame per tile, `TILE_SECONDS` apart, in reading order. */
  mp4: Uint8Array;
  tiles: number;
  columns: number;
  rows: number;
  tileWidth: number;
  tileHeight: number;
  /** Picture size before `rotation`; the last tiles may stick out. */
  width: number;
  height: number;
  /** Clockwise degrees. */
  rotation: 0 | 90 | 180 | 270;
  /** Mirrored left to right, before the rotation. */
  mirrored: boolean;
};

export const TILE_SECONDS = 0.1;

type Box = { type: string; start: number; end: number };
type Extent = { offset: number; length: number };
type Item = { type: string; extents: Extent[]; inIdat: boolean; properties: Box[]; tiles: number[] };

function boxesIn(b: Uint8Array, from: number, to: number): Box[] {
  const out: Box[] = [];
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
    if (size < header || at + size > to) break;
    out.push({ type: fourCC(b, at + 4), start: at + header, end: at + size });
    at += size;
  }
  return out;
}

const BRANDS = ['heic', 'heix', 'heim', 'heis', 'mif1', 'msf1', 'avif', 'avis'];

export function isHeif(b: Uint8Array): boolean {
  if (b.length < 16 || fourCC(b, 4) !== 'ftyp') return false;
  const end = Math.min(b.length, u32(b, 0));
  for (let at = 8; at + 4 <= end; at += 4) if (at !== 12 && BRANDS.includes(fourCC(b, at))) return true;
  return false;
}

function readItems(b: Uint8Array): { items: Map<number, Item>; primary: number; idat: Box | null } | null {
  const meta = boxesIn(b, 0, b.length).find((x) => x.type === 'meta');
  if (!meta) return null;
  const inside = boxesIn(b, meta.start + 4, meta.end);
  const find = (type: string) => inside.find((x) => x.type === type);
  const [pitm, iinf, iloc, iprp, iref] = ['pitm', 'iinf', 'iloc', 'iprp', 'iref'].map(find);
  if (!pitm || !iinf || !iloc || !iprp) return null;

  const items = new Map<number, Item>();
  const primary = b[pitm.start] === 0 ? u16(b, pitm.start + 4) : u32(b, pitm.start + 4);
  for (const infe of boxesIn(b, iinf.start + (b[iinf.start] === 0 ? 6 : 8), iinf.end)) {
    const version = b[infe.start]!;
    if (infe.type !== 'infe' || version < 2) continue;
    const id = version === 2 ? u16(b, infe.start + 4) : u32(b, infe.start + 4);
    const type = fourCC(b, infe.start + (version === 2 ? 8 : 10));
    items.set(id, { type, extents: [], inIdat: false, properties: [], tiles: [] });
  }

  // Where each item's bytes are.
  {
    const version = b[iloc.start]!;
    const sizes = u16(b, iloc.start + 4);
    const [offsetSize, lengthSize, baseSize, indexSize] = [sizes >> 12, (sizes >> 8) & 15, (sizes >> 4) & 15, sizes & 15];
    let at = iloc.start + 6;
    const take = (size: number): number => {
      const v = size === 8 ? u64(b, at) : size === 4 ? u32(b, at) : size === 2 ? u16(b, at) : 0;
      at += size;
      return v;
    };
    const count = take(version < 2 ? 2 : 4);
    for (let i = 0; i < count && at < iloc.end; i++) {
      const id = take(version < 2 ? 2 : 4);
      const method = version > 0 ? take(2) & 15 : 0;
      take(2);
      const base = take(baseSize);
      const extents = take(2);
      const item = items.get(id);
      for (let k = 0; k < extents; k++) {
        if (version > 0) take(indexSize);
        const offset = base + take(offsetSize);
        const length = take(lengthSize);
        if (item && method < 2) item.extents.push({ offset, length });
      }
      if (item) item.inIdat = method === 1;
    }
  }

  // Which properties (size, decoder setup, rotation...) belong to which item.
  const parts = boxesIn(b, iprp.start, iprp.end);
  const ipco = parts.find((x) => x.type === 'ipco');
  if (!ipco) return null;
  const properties = boxesIn(b, ipco.start, ipco.end);
  for (const ipma of parts.filter((x) => x.type === 'ipma')) {
    const version = b[ipma.start]!;
    const wide = (b[ipma.start + 3]! & 1) === 1;
    let at = ipma.start + 8;
    for (let i = u32(b, ipma.start + 4); i > 0 && at < ipma.end; i--) {
      const id = version < 1 ? u16(b, at) : u32(b, at);
      at += version < 1 ? 2 : 4;
      for (let n = b[at++]!; n > 0; n--) {
        const index = wide ? u16(b, at) & 0x7fff : b[at]! & 0x7f;
        at += wide ? 2 : 1;
        const property = properties[index - 1];
        if (property) items.get(id)?.properties.push(property);
      }
    }
  }

  if (iref) {
    const wide = b[iref.start] !== 0;
    for (const ref of boxesIn(b, iref.start + 4, iref.end)) {
      if (ref.type !== 'dimg') continue;
      const read = (at: number) => (wide ? u32(b, at) : u16(b, at));
      const step = wide ? 4 : 2;
      const from = items.get(read(ref.start));
      const count = u16(b, ref.start + step);
      for (let i = 0; i < count; i++) from?.tiles.push(read(ref.start + step + 2 + i * step));
    }
  }
  return { items, primary, idat: find('idat') ?? null };
}

function itemBytes(b: Uint8Array, item: Item, idat: Box | null): Uint8Array {
  const base = item.inIdat ? (idat?.start ?? 0) : 0;
  const parts = item.extents.map((e) => b.subarray(base + e.offset, e.length === 0 ? b.length : base + e.offset + e.length));
  if (parts.length === 1) return parts[0]!;
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

const bytes32 = (v: number): number[] => [(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255];
const bytes16 = (v: number): number[] => [(v >> 8) & 255, v & 255];
const zeros = (n: number): number[] => new Array<number>(n).fill(0);
function box(type: string, ...parts: ArrayLike<number>[]): number[] {
  const body = parts.flatMap((p) => Array.from(p));
  return [...bytes32(body.length + 8), ...Array.from(type, (c) => c.charCodeAt(0)), ...body];
}

const MATRIX = [0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000].flatMap(bytes32);

/** A silent MP4 in which every sample can be decoded on its own. */
function wrapAsVideo(codec: 'hvc1' | 'av01', config: Uint8Array, width: number, height: number, samples: Uint8Array[]): Uint8Array {
  const delta = 1000 * TILE_SECONDS;
  const duration = samples.length * delta;
  const entry = box(
    codec, zeros(6), bytes16(1), zeros(16), bytes16(width), bytes16(height),
    bytes32(0x480000), bytes32(0x480000), zeros(4), bytes16(1), zeros(32), bytes16(24), bytes16(0xffff),
    box(codec === 'hvc1' ? 'hvcC' : 'av1C', config),
  );
  const ftyp = box('ftyp', Array.from('isom', (c) => c.charCodeAt(0)), bytes32(512), Array.from('isomiso2mp41', (c) => c.charCodeAt(0)));
  const moov = (dataStart: number) =>
    box(
      'moov',
      box('mvhd', zeros(12), bytes32(1000), bytes32(duration), bytes32(0x10000), bytes16(0x100), zeros(10), MATRIX, zeros(24), bytes32(2)),
      box(
        'trak',
        box('tkhd', bytes32(3), zeros(8), bytes32(1), zeros(4), bytes32(duration), zeros(16), MATRIX, bytes16(width), zeros(2), bytes16(height), zeros(2)),
        box(
          'mdia',
          box('mdhd', zeros(12), bytes32(1000), bytes32(duration), bytes16(0x55c4), zeros(2)),
          box('hdlr', zeros(8), Array.from('vide', (c) => c.charCodeAt(0)), zeros(13)),
          box(
            'minf',
            box('vmhd', bytes32(1), zeros(8)),
            box('dinf', box('dref', zeros(4), bytes32(1), box('url ', bytes32(1)))),
            box(
              'stbl',
              box('stsd', zeros(4), bytes32(1), entry),
              box('stts', zeros(4), bytes32(1), bytes32(samples.length), bytes32(delta)),
              box('stsc', zeros(4), bytes32(1), bytes32(1), bytes32(samples.length), bytes32(1)),
              box('stsz', zeros(8), bytes32(samples.length), samples.flatMap((s) => bytes32(s.length))),
              box('stco', zeros(4), bytes32(1), bytes32(dataStart)),
            ),
          ),
        ),
      ),
    );
  const dataStart = ftyp.length + moov(0).length + 8;
  const dataLength = samples.reduce((n, s) => n + s.length, 0);
  const out = new Uint8Array(dataStart + dataLength);
  out.set(ftyp, 0);
  out.set(moov(dataStart), ftyp.length);
  out.set([...bytes32(dataLength + 8), ...Array.from('mdat', (c) => c.charCodeAt(0))], dataStart - 8);
  let at = dataStart;
  for (const s of samples) {
    out.set(s, at);
    at += s.length;
  }
  return out;
}

/** null when this isn't a HEIC / AVIF still, or one with features we don't know. */
export function unpackHeif(b: Uint8Array): TiledPhoto | null {
  if (!isHeif(b)) return null;
  const file = readItems(b);
  const photo = file?.items.get(file.primary);
  if (!file || !photo) return null;
  const property = (item: Item, type: string) => item.properties.find((p) => p.type === type);
  const sizeOf = (item: Item): [number, number] | null => {
    const ispe = property(item, 'ispe');
    return ispe ? [u32(b, ispe.start + 4), u32(b, ispe.start + 8)] : null;
  };

  let columns = 1;
  let rows = 1;
  let size = sizeOf(photo);
  let tiles = [photo];
  if (photo.type === 'grid') {
    const grid = itemBytes(b, photo, file.idat);
    if (grid.length < 8) return null;
    rows = grid[2]! + 1;
    columns = grid[3]! + 1;
    const wide = (grid[1]! & 1) === 1;
    if (wide && grid.length < 12) return null;
    size = wide ? [u32(grid, 4), u32(grid, 8)] : [u16(grid, 4), u16(grid, 6)];
    tiles = photo.tiles.flatMap((id) => file.items.get(id) ?? []);
  }
  const first = tiles[0];
  if (!first || !size || tiles.length < rows * columns) return null;
  const codec = first.type;
  if ((codec !== 'hvc1' && codec !== 'av01') || tiles.some((t) => t.type !== codec)) return null;
  const config = property(first, codec === 'hvc1' ? 'hvcC' : 'av1C');
  const tileSize = sizeOf(first);
  if (!config || !tileSize || !(tileSize[0] > 0) || !(tileSize[1] > 0)) return null;

  // Rotation and mirroring are applied in the order listed; collect them as "mirror, then rotate".
  let turns = 0;
  let mirrored = false;
  for (const p of photo.properties) {
    if (p.type === 'irot') turns += 4 - (b[p.start]! & 3);
    if (p.type === 'imir') {
      // Mirroring after a rotation equals mirroring first and rotating the other way.
      turns = (4 - (turns % 4)) % 4;
      mirrored = !mirrored;
      // Top to bottom is left to right plus half a turn.
      if ((b[p.start]! & 1) === 0) turns += 2;
    }
  }
  const used = tiles.slice(0, rows * columns);
  return {
    mp4: wrapAsVideo(codec, b.subarray(config.start, config.end), tileSize[0], tileSize[1], used.map((t) => itemBytes(b, t, file.idat))),
    tiles: used.length,
    columns,
    rows,
    tileWidth: tileSize[0],
    tileHeight: tileSize[1],
    width: Math.min(size[0], tileSize[0] * columns),
    height: Math.min(size[1], tileSize[1] * rows),
    rotation: ((turns % 4) * 90) as TiledPhoto['rotation'],
    mirrored,
  };
}
