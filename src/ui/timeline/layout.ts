/**
 * Timeline geometry. Plain functions on plain data: they run on the UI thread,
 * on the JS thread and under vitest.
 */
import type { LayerType } from '@/engine/types';

import type { RowLayout, TimelineRowSpec } from './types';

// ───────────────────────────── Zoom ─────────────────────────────

export const MIN_PPS = 4;
export const MAX_PPS = 600;

export function clamp(v: number, min: number, max: number): number {
  'worklet';
  return v < min ? min : v > max ? max : v;
}

export function clampPps(pps: number): number {
  'worklet';
  return pps > 0 ? clamp(pps, MIN_PPS, MAX_PPS) : MIN_PPS;
}

/**
 * The React layout is rebuilt in steps during a pinch. 1.5 keeps stretched
 * thumbnails presentable and stays inside the one-screen margin that is mounted.
 */
export const RELAYOUT_RATIO = 1.5;

export function needsRelayout(livePps: number, layoutPps: number): boolean {
  'worklet';
  const r = livePps / layoutPps;
  return r >= RELAYOUT_RATIO || r <= 1 / RELAYOUT_RATIO;
}

// ───────────────────────────── Frames ─────────────────────────────

export function snapToFrame(time: number, fps: number): number {
  'worklet';
  return Math.round(time * fps) / fps;
}

// ───────────────────────────── Horizontal window ─────────────────────────────

/** Scroll positions are grouped into half-screen steps; React hears about a step, never about a frame. */
export function windowIndex(time: number, pps: number, viewport: number): number {
  'worklet';
  return viewport > 0 ? Math.round((time * pps) / (viewport / 2)) : 0;
}

/** Composition times to keep mounted for a step: everything visible within it, plus one screen each side. */
export function windowRange(index: number, pps: number, viewport: number): { from: number; to: number } {
  const centre = (index * viewport) / 2;
  const reach = viewport * 1.75;
  return { from: (centre - reach) / pps, to: (centre + reach) / pps };
}

export function overlaps(aStart: number, aEnd: number, bStart: number, bEnd: number): boolean {
  'worklet';
  return aStart <= bEnd && aEnd >= bStart;
}

// ───────────────────────────── Rows ─────────────────────────────

export function layoutRows(
  specs: readonly TimelineRowSpec[],
  paddingTop = 0,
  paddingBottom = 0,
): { rows: RowLayout[]; height: number } {
  const rows: RowLayout[] = [];
  let y = paddingTop;
  specs.forEach((spec, index) => {
    y += spec.gap ?? 0;
    rows.push({ ...spec, index, top: y });
    y += spec.height;
  });
  return { rows, height: y + paddingBottom };
}

/** Row under `y`. A gap belongs to the nearer row; -1 above the first row, rows.length below the last. */
export function rowAt(rows: readonly { top: number; height: number }[], y: number): number {
  'worklet';
  const first = rows[0];
  if (!first || y < first.top) return -1;
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i]!;
    const bottom = row.top + row.height;
    if (y <= bottom) return i;
    const next = rows[i + 1];
    if (next && y < next.top) return y - bottom <= next.top - y ? i : i + 1;
  }
  return rows.length;
}

/** 0 at the top of the row, 1 at its bottom; 0 above the first and 1 below the last row. */
export function rowFraction(
  rows: readonly { top: number; height: number }[],
  index: number,
  y: number,
): number {
  'worklet';
  const row = rows[index];
  if (!row) return index < 0 ? 0 : 1;
  return row.height > 0 ? clamp((y - row.top) / row.height, 0, 1) : 0;
}

/** The nearest row to `index` that takes this type of layer; `fallback` if there is none. */
export function nearestAcceptingRow(
  rows: readonly { accepts?: readonly LayerType[] }[],
  index: number,
  type: LayerType,
  fallback: number,
): number {
  'worklet';
  if (rows.length === 0) return fallback;
  const from = clamp(index, 0, rows.length - 1);
  for (let d = 0; d < rows.length; d++) {
    // At equal distance the row on the side the clip came from wins: less surprising.
    const towards = fallback >= from ? 1 : -1;
    for (const i of d === 0 ? [from] : [from + d * towards, from - d * towards]) {
      const row = rows[i];
      if (row && (!row.accepts || row.accepts.indexOf(type) >= 0)) return i;
    }
  }
  return fallback;
}

/** First and last row to mount for a scroll position, with an overscan in px. [0, -1] if none. */
export function visibleRows(
  rows: readonly { top: number; height: number }[],
  scrollY: number,
  viewport: number,
  overscan: number,
): { first: number; last: number } {
  'worklet';
  let first = -1;
  let last = -1;
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i]!;
    if (row.top + row.height < scrollY - overscan) continue;
    if (row.top > scrollY + viewport + overscan) break;
    if (first < 0) first = i;
    last = i;
  }
  return first < 0 ? { first: 0, last: -1 } : { first, last };
}

/** Smallest scroll change that shows [top, top + height] completely. */
export function scrollIntoView(
  scrollY: number,
  viewport: number,
  top: number,
  height: number,
  maxScroll: number,
  margin = 8,
): number {
  'worklet';
  let y = scrollY;
  if (top - margin < scrollY) y = top - margin;
  else if (top + height + margin > scrollY + viewport) y = Math.min(top + height + margin - viewport, top - margin);
  return clamp(y, 0, Math.max(0, maxScroll));
}

// ───────────────────────────── Fling ─────────────────────────────

/** Velocity kept per millisecond; the feel of a platform scroll view. */
export const DECELERATION = 0.9965;
export const FLING_MIN_VELOCITY = 60;
/** px/s below which a fling ends. */
export const FLING_STOP_VELOCITY = 24;

/** Distance (px) covered in `dt` ms from velocity `v` (px/s), and the velocity left after it. */
export function decayStep(v: number, dt: number): { distance: number; velocity: number } {
  'worklet';
  const kept = Math.pow(DECELERATION, dt);
  const k = -Math.log(DECELERATION) * 1000;
  return { distance: (v * (1 - kept)) / k, velocity: v * kept };
}

// ───────────────────────────── Auto-scroll ─────────────────────────────

export const AUTO_SCROLL_EDGE = 52;
export const AUTO_SCROLL_MAX = 900;

/**
 * px/s for a finger at `pos` in a viewport of `size`: negative near the start,
 * positive near the end, growing with the square of the depth into the edge.
 */
export function autoScrollSpeed(pos: number, size: number): number {
  'worklet';
  const e = Math.min(AUTO_SCROLL_EDGE, size / 4);
  if (e <= 0) return 0;
  const before = clamp((e - pos) / e, 0, 1);
  const after = clamp((pos - (size - e)) / e, 0, 1);
  return AUTO_SCROLL_MAX * (after * after - before * before);
}

// ───────────────────────────── Snapping ─────────────────────────────

export const SNAP_DISTANCE = 8;

/** Index of the entry of `sorted` nearest to `value`, or -1 if it is empty. */
export function nearestIndex(sorted: readonly number[], value: number): number {
  'worklet';
  if (sorted.length === 0) return -1;
  let lo = 0;
  let hi = sorted.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (sorted[mid]! < value) lo = mid + 1;
    else hi = mid;
  }
  return lo > 0 && value - sorted[lo - 1]! <= sorted[lo]! - value ? lo - 1 : lo;
}

// ───────────────────────────── Magnetic track ─────────────────────────────

/** Width of a lifted clip and of the hole it would drop into, px. */
export const MAGNETIC_GAP = 56;

export type MagneticTrack = {
  row: number;
  trackId: string;
  ids: readonly string[];
  starts: readonly number[];
  durations: readonly number[];
};

/** Start of clip `slot` once clip `lifted` (-1 = none) is gone and the rest has closed up, seconds. */
export function closedStart(track: MagneticTrack, lifted: number, slot: number): number {
  'worklet';
  let t = track.starts[0] ?? 0;
  let s = 0;
  for (let i = 0; i < track.durations.length && s < slot; i++) {
    if (i === lifted) continue;
    t += track.durations[i]!;
    s += 1;
  }
  return t;
}

/**
 * Slot among the other clips for a lifted clip whose left edge is at `x` px,
 * measured in the closed-up row: past the middle of a clip = after it.
 */
export function magneticSlot(track: MagneticTrack, lifted: number, pps: number, x: number): number {
  'worklet';
  let left = (track.starts[0] ?? 0) * pps;
  let slot = 0;
  for (let i = 0; i < track.durations.length; i++) {
    if (i === lifted) continue;
    const width = track.durations[i]! * pps;
    if (x < left + width / 2) return slot;
    left += width;
    slot += 1;
  }
  return slot;
}

/**
 * How far clip `index` moves, px. `lifted` is the index of the clip taken out
 * of this track (-1 when the clip comes from elsewhere), `slot` where the hole
 * is (-1 = none), `anchor` a shift of the whole row that keeps the hole under
 * the finger when a clip wider than the screen is lifted.
 */
export function magneticOffset(
  index: number,
  lifted: number,
  slot: number,
  liftedWidth: number,
  gap: number,
  anchor: number,
): number {
  'worklet';
  const after = lifted >= 0 && index > lifted;
  const own = after ? index - 1 : index;
  return anchor + (after ? -liftedWidth : 0) + (slot >= 0 && own >= slot ? gap : 0);
}

/** On a magnetic track trimming moves the neighbours along: later clips with the end, earlier ones with the start. */
export function trimOffset(
  index: number,
  trimmed: number,
  edge: 'trimStart' | 'trimEnd',
  deltaStart: number,
  deltaEnd: number,
): number {
  'worklet';
  if (trimmed < 0 || index === trimmed) return 0;
  if (edge === 'trimEnd') return index > trimmed ? deltaEnd : 0;
  return index < trimmed ? deltaStart : 0;
}

// ───────────────────────────── Hit areas ─────────────────────────────

export const HANDLE_HIT = 44;
/** A clip keeps at least this much for tapping and lifting between its handles, px. */
const MIN_GRIP = 24;

/**
 * How far a trim handle's touch area reaches into the bar. It narrows on short
 * clips so that the middle stays tappable; the rest of HANDLE_HIT lies outside.
 */
export function handleInset(barWidth: number): number {
  'worklet';
  return clamp((barWidth - MIN_GRIP) / 2, 0, 14);
}

/**
 * The button on a cut, by the width of the shorter clip beside it: full size,
 * then a dot, then nothing, so that a clip between two cuts can still be seen
 * and tapped. `hit` lies half on each clip.
 */
export function cutButton(clipWidth: number): { face: number; hit: number } | null {
  if (clipWidth >= 80) return { face: 22, hit: 40 };
  return clipWidth >= 40 ? { face: 10, hit: 24 } : null;
}

/** Extra touch width on each side of a bar narrower than `min`. */
export function tapSlop(barWidth: number, min = 28): number {
  'worklet';
  return Math.max(0, (min - barWidth) / 2);
}

/** Touch width of a keyframe diamond: up to 32 px, less where neighbours are close. */
export function diamondHitWidth(gapBefore: number, gapAfter: number, size: number): number {
  'worklet';
  return clamp(Math.min(gapBefore, gapAfter), size, 32);
}

// ───────────────────────────── Ruler ─────────────────────────────

export type RulerStep = {
  /** Seconds between labels. */
  major: number;
  /** Ticks per label interval. */
  parts: number;
};

const SECOND_STEPS: readonly RulerStep[] = [
  { major: 1, parts: 5 },
  { major: 2, parts: 4 },
  { major: 5, parts: 5 },
  { major: 10, parts: 5 },
  { major: 15, parts: 3 },
  { major: 30, parts: 6 },
  { major: 60, parts: 6 },
  { major: 120, parts: 4 },
  { major: 300, parts: 5 },
  { major: 600, parts: 5 },
  { major: 1800, parts: 6 },
  { major: 3600, parts: 6 },
];

/** Whole divisors of `n` in ascending order, without n itself. */
function divisors(n: number): number[] {
  const list: number[] = [];
  for (let d = 1; d < n; d++) if (n % d === 0) list.push(d);
  return list;
}

/** The smallest step whose labels are at least `minLabelPx` apart: frames, then seconds, then minutes. */
export function rulerStep(pps: number, fps: number, minLabelPx = 64): RulerStep {
  const rate = Math.max(1, Math.round(fps));
  for (const frames of divisors(rate)) {
    if ((frames / rate) * pps < minLabelPx) continue;
    // Ticks fall on whole frames and are at least 7 px apart.
    const parts = [...divisors(frames), frames]
      .reverse()
      .find((p) => ((frames / p) * p) === frames && (frames / rate / p) * pps >= 7 && p <= 10);
    return { major: frames / rate, parts: parts ?? 1 };
  }
  for (const step of SECOND_STEPS) {
    if (step.major * pps >= minLabelPx) return step;
  }
  let major = 7200;
  while (major * pps < minLabelPx) major *= 2;
  return { major, parts: 4 };
}

export type TickScale = {
  /** Seconds between the short ticks. */
  short: number;
  /** Every so many short ticks a medium or a long one. */
  medium: number;
  long: number;
};

const LONG_TIMES = [1, 2, 5, 10, 30, 60, 120, 300, 600, 1800, 3600, 7200, 14400];

/** Ticks without numbers: the finest three steps that stay apart, each a whole multiple of the one before. */
export function tickScale(pps: number, fps: number): TickScale {
  const rate = Math.max(1, Math.round(fps));
  const nice = [...divisors(rate).map((f) => f / rate), ...LONG_TIMES];
  const last = nice[nice.length - 1]!;
  const next = (from: number, px: number): { time: number; count: number } => {
    for (const time of nice) {
      const count = Math.round(time / from);
      if (time * pps >= px && count >= 2 && Math.abs(time / from - count) < 1e-6) return { time, count };
    }
    return { time: from * 5, count: 5 };
  };
  const short = nice.find((t) => t * pps >= 3.2) ?? last;
  const medium = next(short, 34);
  const long = next(medium.time, 0);
  return { short, medium: medium.count, long: medium.count * long.count };
}

/** Indices of the labels in [from, to], limited to [0, end]. */
export function rulerRange(from: number, to: number, end: number, major: number): { first: number; last: number } {
  return {
    first: Math.max(0, Math.floor(from / major)),
    last: Math.max(0, Math.floor(Math.min(to, end) / major + 1e-6)),
  };
}

const pad2 = (n: number) => (n < 10 ? `0${n}` : `${n}`);

/** "00:05", "1:00:00", and "12f" for labels between whole seconds. */
export function rulerLabel(time: number, fps: number): string {
  const rate = Math.max(1, Math.round(fps));
  const total = Math.round(time * rate);
  const frames = total % rate;
  if (frames !== 0) return `${frames}f`;
  const secs = total / rate;
  const h = Math.floor(secs / 3600);
  const base = `${pad2(Math.floor((secs % 3600) / 60))}:${pad2(secs % 60)}`;
  return h > 0 ? `${h}:${base}` : base;
}

/** mm:ss:ff (or mm:ss), hours only when needed. Matches `formatTimecode` in '@/ui', but runs in a worklet. */
export function timecode(seconds: number, fps: number, withFrames: boolean): string {
  'worklet';
  const rate = Math.max(1, Math.round(fps));
  const total = Math.max(0, Math.round((seconds > 0 ? seconds : 0) * rate));
  const two = (n: number) => {
    'worklet';
    return n < 10 ? `0${n}` : `${n}`;
  };
  const secs = Math.floor(total / rate);
  const h = Math.floor(secs / 3600);
  const base = `${two(Math.floor((secs % 3600) / 60))}:${two(secs % 60)}${withFrames ? `:${two(total % rate)}` : ''}`;
  return h > 0 ? `${h}:${base}` : base;
}

/** "3.2s" while trimming, "1:05.4" from a minute up. */
export function liveDuration(seconds: number): string {
  'worklet';
  const tenths = Math.max(0, Math.round(seconds * 10));
  const s = tenths / 10;
  if (s < 60) return `${s.toFixed(1)}s`;
  const m = Math.floor(s / 60);
  const rest = s - m * 60;
  return `${m}:${rest < 10 ? '0' : ''}${rest.toFixed(1)}`;
}

// ───────────────────────────── Film strip ─────────────────────────────

export type FilmTile = {
  key: string;
  /** px from the clip's start, at the layout zoom. */
  x: number;
  /** Clip-local time to picture. */
  localTime: number;
};

/**
 * Tiles of `tileWidth` px that cover [from, to] seconds (clip-local, may reach
 * outside 0..duration while an edge is dragged out). Tile 0 starts at the
 * clip's start, so scrolling never shifts them.
 */
export function filmTiles(from: number, to: number, pps: number, tileWidth: number): FilmTile[] {
  if (!(to > from) || !(tileWidth > 0) || !(pps > 0)) return [];
  const first = Math.floor((from * pps) / tileWidth);
  const last = Math.ceil((to * pps) / tileWidth) - 1;
  const tiles: FilmTile[] = [];
  for (let i = first; i <= last; i++) {
    tiles.push({ key: String(i), x: i * tileWidth, localTime: ((i + 0.5) * tileWidth) / pps });
  }
  return tiles;
}

/**
 * Rounds a source time down to a grid of 2^k seconds that is no coarser than
 * one tile. Zooming then asks for thumbnails that mostly exist already.
 */
export function thumbTime(sourceTime: number, secondsPerTile: number, assetDuration: number): number {
  const grid = Math.pow(2, clamp(Math.floor(Math.log2(Math.max(secondsPerTile, 1e-3))), -3, 6));
  const t = Math.floor(sourceTime / grid + 1e-6) * grid;
  return clamp(t, 0, Math.max(0, assetDuration - 0.05));
}

/** The entry of a sorted list of times closest to `time`, for showing a neighbour until the real one is ready. */
export function closestKnown(times: readonly number[], time: number): number | null {
  const i = nearestIndex(times, time);
  return i < 0 ? null : (times[i] ?? null);
}

// ───────────────────────────── Waveform ─────────────────────────────

export const WAVE_TILE = 480;
export const WAVE_BAR = 2;
export const WAVE_STEP = 3;

/** Loudest peak in [from, to) source seconds, 0..1. */
export function peakBetween(peaks: readonly number[], perSecond: number, from: number, to: number): number {
  const lo = Math.floor(Math.min(from, to) * perSecond);
  const hi = Math.max(lo, Math.ceil(Math.max(from, to) * perSecond) - 1);
  let max = 0;
  for (let i = Math.max(0, lo); i <= Math.min(hi, peaks.length - 1); i++) max = Math.max(max, peaks[i] ?? 0);
  return max;
}

/** Height of a bar, 0..1. The curve lifts quiet passages, which linear amplitude makes look silent. */
export function barLevel(
  peak: number,
  volume: number,
  local: number,
  duration: number,
  fadeIn: number,
  fadeOut: number,
): number {
  let gain = Math.max(0, volume);
  if (fadeIn > 0) gain *= clamp(local / fadeIn, 0, 1);
  if (fadeOut > 0) gain *= clamp((duration - local) / fadeOut, 0, 1);
  return Math.pow(clamp(peak * gain, 0, 1), 0.7);
}

/** Entries of a sorted list within [from, to], leaving out those closer than `minGap` to the one before. */
export function thinOut(times: readonly number[], from: number, to: number, minGap: number): number[] {
  const kept: number[] = [];
  for (const t of times) {
    if (t < from || t > to) continue;
    const last = kept[kept.length - 1];
    if (last === undefined || t - last >= minGap) kept.push(t);
  }
  return kept;
}
