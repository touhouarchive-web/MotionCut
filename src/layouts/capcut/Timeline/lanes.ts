import { layersOnTrack } from '@/engine/selectors';
import type { Composition, ID, Layer, Track } from '@/engine/types';

/**
 * Turns a composition into the rows of the CapCut timeline.
 *
 * Order, top to bottom:
 *   1. the primary track (the storyline everything else is laid over)
 *   2. audio lanes, or "Add audio"
 *   3. visual lanes from the BACK to the FRONT, then "Add text" if there is none
 *
 * The primary track is the furthest from the viewer, so for pictures one rule
 * holds all the way down: a lower row covers the rows above it. A new overlay
 * or title lands on top of the picture, and so at the bottom of the list. Audio
 * has no depth; it sits next to the clips whose sound it accompanies and never
 * splits the visual lanes.
 */
export type LaneFamily = 'audio' | 'text' | 'overlay';

export type LaneRow =
  | { type: 'primary'; key: string; track: Track; layers: Layer[]; height: number }
  | { type: 'lane'; key: string; track: Track; layers: Layer[]; family: LaneFamily; height: number }
  | { type: 'add'; key: string; family: 'audio' | 'text'; height: number };

export const PRIMARY_HEIGHT = 46;
export const LANE_HEIGHT = 30;
export const ADD_HEIGHT = 28;
/** Between Cover and the first clip: room for the trim handle of that clip. */
export const BEFORE_START = 24;

/** Clips of one track, sorted by start. */
export const sortedClips = layersOnTrack;

export function laneFamily(track: Track, layers: Layer[]): LaneFamily {
  if (track.kind === 'audio') return 'audio';
  return layers.length > 0 && layers.every((l) => l.type === 'text') ? 'text' : 'overlay';
}

/** `offers`: whether empty kinds get their "Add" row. */
export function buildRows(comp: Composition, offers = true): LaneRow[] {
  const byTrack = new Map<ID, Layer[]>();
  for (const layer of Object.values(comp.layers)) {
    const list = byTrack.get(layer.trackId);
    if (list) list.push(layer);
    else byTrack.set(layer.trackId, [layer]);
  }
  for (const list of byTrack.values()) list.sort((a, b) => a.start - b.start || (a.id < b.id ? -1 : 1));
  const clips = (t: Track) => byTrack.get(t.id) ?? [];

  const rows: LaneRow[] = [];
  const primary = comp.tracks.find((t) => t.kind === 'primary');
  if (primary) {
    rows.push({ type: 'primary', key: primary.id, track: primary, layers: clips(primary), height: PRIMARY_HEIGHT });
  }

  const lane = (track: Track): LaneRow => ({
    type: 'lane',
    key: track.id,
    track,
    layers: clips(track),
    family: laneFamily(track, clips(track)),
    height: LANE_HEIGHT,
  });
  const add = (family: 'audio' | 'text'): LaneRow[] =>
    offers ? [{ type: 'add', key: `add-${family}`, family, height: ADD_HEIGHT }] : [];

  const audio = comp.tracks.filter((t) => t.kind === 'audio' && clips(t).length > 0);
  rows.push(...(audio.length > 0 ? audio.map(lane) : add('audio')));

  // `tracks` runs from back to front, which is the order wanted here.
  const visual = comp.tracks.filter((t) => t.kind === 'visual' && clips(t).length > 0);
  rows.push(...visual.map(lane));
  if (!visual.flatMap(clips).some((l) => l.type === 'text')) rows.push(...add('text'));
  return rows;
}

/** Edit points of a sorted track: its start, every cut, and its end. */
export function cutTimes(clips: Layer[]): number[] {
  const first = clips[0];
  if (!first) return [0];
  return [first.start, ...clips.map((c) => c.start + c.duration)];
}

export function nearestCut(clips: Layer[], time: number): number {
  return cutTimes(clips).reduce((best, t) => (Math.abs(t - time) < Math.abs(best - time) ? t : best));
}

/** Pairs of clips that touch, so that a transition can sit on the cut. */
export function touchingCuts(clips: Layer[], fps: number): { left: Layer; right: Layer; time: number }[] {
  const frame = 1 / Math.max(1, fps);
  const cuts: { left: Layer; right: Layer; time: number }[] = [];
  for (let i = 0; i + 1 < clips.length; i++) {
    const left = clips[i];
    const right = clips[i + 1];
    if (left && right && Math.abs(right.start - (left.start + left.duration)) < frame * 0.75) {
      cuts.push({ left, right, time: right.start });
    }
  }
  return cuts;
}

function isFree(comp: Composition, trackId: ID, start: number, end: number): boolean {
  return !Object.values(comp.layers).some(
    (l) => l.trackId === trackId && l.start < end - 1e-4 && l.start + l.duration > start + 1e-4,
  );
}

/**
 * An existing lane a new clip can join, so that titles and overlays that don't
 * overlap share one lane. Only the FRONT visual lane qualifies: joining a lower
 * one would put the new clip behind something the user already placed. (Audio has
 * no depth; the engine finds a free lane for it.)
 */
export function laneFor(
  comp: Composition,
  family: Exclude<LaneFamily, 'audio'>,
  start: number,
  duration: number,
): ID | undefined {
  const usable = (t: Track) => !t.locked && !t.hidden && isFree(comp, t.id, start, start + duration);
  const front = comp.tracks.filter((t) => t.kind === 'visual').at(-1);
  if (!front) return undefined;
  const clips = sortedClips(comp, front.id);
  return clips.length > 0 && laneFamily(front, clips) === family && usable(front) ? front.id : undefined;
}

/**
 * The clip an "Edit" tap means: on the primary track under the playhead, else
 * the frontmost visible clip there, else the primary clip nearest in time.
 */
export function clipForEdit(comp: Composition, time: number): Layer | null {
  const covers = (l: Layer) => time >= l.start - 1e-4 && time < l.start + l.duration;
  const primary = comp.tracks.find((t) => t.kind === 'primary');
  const main = primary ? sortedClips(comp, primary.id) : [];
  const under = main.find(covers);
  if (under) return under;
  for (const track of [...comp.tracks].reverse()) {
    if (track.kind !== 'visual') continue;
    const hit = sortedClips(comp, track.id).find(covers);
    if (hit) return hit;
  }
  const distance = (l: Layer) => Math.max(l.start - time, time - (l.start + l.duration), 0);
  const rest = main.length > 0 ? main : Object.values(comp.layers);
  return rest.reduce<Layer | null>((best, l) => (!best || distance(l) < distance(best) ? l : best), null);
}

export function overlapsTime(layer: Layer, time: number): boolean {
  return time > layer.start + 1e-4 && time < layer.start + layer.duration - 1e-4;
}
