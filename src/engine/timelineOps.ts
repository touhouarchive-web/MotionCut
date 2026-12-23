/**
 * Every structural edit, as plain functions that change a `Project` in place.
 * The store calls them on an immer draft; tests call them on a plain object.
 *
 * What always holds after an operation (checked by timelineOps.test.ts):
 * - clips on one track never overlap;
 * - a magnetic storyline runs from 0 without gaps;
 * - keyframes are sorted, no two on one frame of the same property;
 * - `duration` of a video or audio clip is the retimed length of its source range;
 * - no reference points at something that is gone;
 * - each nested composition is shown by exactly one group layer.
 *
 * ATTACHED LAYERS. When the storyline ripples (a clip is inserted, removed,
 * trimmed, reordered, or changes speed), everything laid over it has to stay on
 * the same picture. Rule: a layer on any other track is attached to the primary
 * clip that contained the layer's START before the edit. If that clip moved by
 * d seconds, the layer moves by d too. Hence
 * - layers over the edited clip itself stay put when it is trimmed or retimed,
 *   because the clip keeps its place;
 * - layers over a removed clip stay where they are;
 * - layers that start after the end of the storyline are attached to nothing.
 * If a layer then collides with one that stayed, it changes track, not time.
 * Dragging a clip while magnetic is off moves only that clip.
 */
import { applyEasing, splitBezier, splitEasing, stepCount, stepsEasing } from './bezierMath';
import { scaleContents, scaleEffect, scaleLayer, scaleMask } from './canvasScale';
import { effectiveTransition, isVisual } from './compileScene';
import { effectFrom, type EffectStep } from './effects/looks';
import {
  DEFAULT_SHORT_SIDE,
  aspectSize,
  cloneJson,
  cloneLayer,
  createAudioLayer,
  createComposition,
  createEffect,
  createGroupLayer,
  createImageLayer,
  createMask,
  createSpecialLayer,
  createTrack,
  createVideoLayer,
  pathBounds,
} from './factories';
import { mediaSize, pathSize } from './evaluate';
import { createId } from './ids';
import { sampleAny, sampleNumber } from './interpolation';
import { composeTransform, focalLengthFor, identity4, invert4, multiply4, neutralTransform } from './matrix';
import {
  findKeyframeAt,
  forEachAnimatable,
  getAnimatable,
  sanitizeValue,
  segmentIndexAt,
} from './propertyPath';
import type { AnyAnimatable, AnyKeyframe } from './propertyPath';
import {
  TIME_EPS,
  groupOf,
  isLayerLocked,
  isMagneticTrack,
  layerEnd,
  layersOnTrack,
  layerStack,
  nextClip,
  primaryTrack,
  snapToFrame,
  trackOf,
} from './selectors';
import type { AddLayerOptions, StylePart } from './storeTypes';
import { MAX_RATE, MIN_RATE, retimedDuration, sliceSpeed, sourceToTimeline, speedAt, timelineToSource } from './timeMap';
import type {
  AspectRatioId,
  AudioLayer,
  ClipAnimation,
  ClipAnimationSlot,
  Composition,
  Crop,
  Easing,
  Effect,
  EffectType,
  GroupLayer,
  ID,
  Layer,
  Mask,
  MaskKind,
  Matrix4,
  Matte,
  MediaAsset,
  Project,
  PropertyPath,
  Speed,
  SpeedPoint,
  TextStyle,
  Track,
  TrackKind,
  Transform,
  TransformKey,
  Transition,
  VectorPath,
  VideoLayer,
} from './types';

type TimedClip = VideoLayer | AudioLayer;

function isTimed(layer: Layer): layer is TimedClip {
  return layer.type === 'video' || layer.type === 'audio';
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const kindFor = (layer: Layer): 'audio' | 'visual' => (layer.type === 'audio' ? 'audio' : 'visual');
const trackAccepts = (track: Track, layer: Layer) => (track.kind === 'audio') === (layer.type === 'audio');
/** Helpers without a picture make no sense as a clip of the storyline. */
const fitsStoryline = (layer: Layer) => isVisual(layer);

function compOf(p: Project, compId: ID): Composition | null {
  return p.comps[compId] ?? null;
}

/** The layer, unless it is missing or locked. */
function editable(comp: Composition | null, id: ID): Layer | null {
  const layer = comp?.layers[id];
  return comp && layer && !isLayerLocked(comp, layer) ? layer : null;
}

// ───────────────────────────── Tracks & placement ─────────────────────────────

function insertTrack(comp: Composition, kind: 'visual' | 'audio', index: number): Track {
  const track = createTrack(kind);
  comp.tracks.splice(index, 0, track);
  return comp.tracks[index] ?? track;
}

function trackIndex(comp: Composition, trackId: ID): number {
  return comp.tracks.findIndex((t) => t.id === trackId);
}

/** Visual tracks go on top. Audio has no depth, so its lanes collect right above the storyline. */
function addTrackOnTop(comp: Composition, kind: 'visual' | 'audio'): Track {
  if (kind === 'visual') return insertTrack(comp, kind, comp.tracks.length);
  let i = comp.tracks[0]?.kind === 'primary' ? 1 : 0;
  while (comp.tracks[i]?.kind === 'audio') i++;
  return insertTrack(comp, kind, i);
}

function isFree(comp: Composition, trackId: ID, start: number, duration: number, ignore?: ID): boolean {
  for (const l of Object.values(comp.layers)) {
    if (l.trackId !== trackId || l.id === ignore) continue;
    if (l.start < start + duration - TIME_EPS && layerEnd(l) > start + TIME_EPS) return false;
  }
  return true;
}

/**
 * Where a clip dropped at `start` can go on a track: right there if it is free,
 * else moved into the nearest free gap that the dropped clip touches and that
 * is long enough. null = there is none, so the clip needs a track of its own.
 */
export function findSlot(clips: { start: number; duration: number }[], start: number, duration: number): number | null {
  let best: number | null = null;
  let gapStart = 0;
  const consider = (from: number, to: number) => {
    if (to - from < duration - TIME_EPS) return;
    const touches = start < to - TIME_EPS && start + duration > from + TIME_EPS;
    if (!touches) return;
    const at = Math.max(from, Math.min(start, to - duration));
    if (best === null || Math.abs(at - start) < Math.abs(best - start)) best = at;
  };
  for (const clip of clips) {
    if (clip.start - gapStart > TIME_EPS) consider(gapStart, clip.start);
    gapStart = Math.max(gapStart, clip.start + clip.duration);
  }
  consider(gapStart, Infinity);
  return best;
}

/** Puts a layer on a (non-magnetic) track at `start`, or as near as possible, or on a new track above. */
function settle(comp: Composition, layer: Layer, track: Track, start: number): void {
  const others = layersOnTrack(comp, track.id).filter((l) => l.id !== layer.id);
  const slot = track.locked ? null : findSlot(others, start, layer.duration);
  if (slot !== null) {
    layer.trackId = track.id;
    layer.start = slot;
    return;
  }
  layer.trackId = insertTrack(comp, kindFor(layer), trackIndex(comp, track.id) + 1).id;
  layer.start = start;
}

/** Puts clips one after another from 0, in the given order. */
function arrange(clips: Layer[], trackId: ID): void {
  let t = 0;
  for (const clip of clips) {
    clip.trackId = trackId;
    if (clip.start !== t) clip.start = t;
    t += clip.duration;
  }
}

/** Index among `clips`, closed up without gaps, whose cut is nearest: past the middle of a clip = after it. */
export function insertionIndex(clips: { duration: number }[], time: number): number {
  let t = 0;
  let index = 0;
  for (const clip of clips) {
    if (time < t + clip.duration / 2) return index;
    t += clip.duration;
    index += 1;
  }
  return index;
}

/** After `changed` moved or grew: later clips on the track give way, no further than needed. */
function pushLater(comp: Composition, trackId: ID, changed: Layer): void {
  let end = layerEnd(changed);
  for (const clip of layersOnTrack(comp, trackId)) {
    if (clip.id === changed.id || clip.start < changed.start - TIME_EPS) continue;
    if (clip.start < end - TIME_EPS) clip.start = end;
    end = layerEnd(clip);
  }
}

/**
 * Runs an edit of the storyline, closes it up when it is magnetic, and moves
 * the attached layers (see the top of this file). `except`: layers that the
 * edit places itself.
 */
function withStoryline<T>(p: Project, comp: Composition, except: ID[], change: () => T, follow = true): T {
  const primary = primaryTrack(comp);
  if (!primary) return change();
  const hosts = layersOnTrack(comp, primary.id).map((l) => ({ id: l.id, start: l.start, end: layerEnd(l) }));
  const attached: { id: ID; hostId: ID; hostStart: number }[] = [];
  if (follow) {
    for (const layer of Object.values(comp.layers)) {
      if (layer.trackId === primary.id || except.includes(layer.id)) continue;
      const host = hosts.find((h) => layer.start >= h.start - TIME_EPS && layer.start < h.end - TIME_EPS);
      if (host) attached.push({ id: layer.id, hostId: host.id, hostStart: host.start });
    }
  }

  const result = change();
  if (p.magnetic) arrange(layersOnTrack(comp, primary.id), primary.id);

  const moved: ID[] = [];
  for (const { id, hostId, hostStart } of attached) {
    const layer = comp.layers[id];
    const host = comp.layers[hostId];
    if (!layer || !host || host.trackId !== primary.id || layer.trackId === primary.id) continue;
    const delta = host.start - hostStart;
    if (Math.abs(delta) < TIME_EPS) continue;
    layer.start = Math.max(0, layer.start + delta);
    moved.push(id);
  }
  separate(comp, moved);
  return result;
}

/** Gives layers that ran into another clip on their track a place at the same time on a track above. */
function separate(comp: Composition, moved: ID[]): void {
  if (moved.length === 0) return;
  // Read once: with hundreds of clips, asking the draft again for every pair is slow.
  const lanes = new Map<ID, { id: ID; start: number; end: number }[]>();
  for (const l of Object.values(comp.layers)) {
    const span = { id: l.id, start: l.start, end: layerEnd(l) };
    const lane = lanes.get(l.trackId);
    if (lane) lane.push(span);
    else lanes.set(l.trackId, [span]);
  }
  for (const id of moved) {
    const layer = comp.layers[id];
    if (!layer) continue;
    const own = lanes.get(layer.trackId) ?? [];
    const span = own.find((s) => s.id === id);
    if (!span) continue;
    const hits = (lane: typeof own) =>
      lane.some((s) => s.id !== id && s.start < span.end - TIME_EPS && s.end > span.start + TIME_EPS);
    if (!hits(own)) continue;
    const index = trackIndex(comp, layer.trackId);
    const above = comp.tracks[index + 1];
    const reuse = above && above.kind === kindFor(layer) && !above.locked && !hits(lanes.get(above.id) ?? []);
    const to = reuse ? above.id : insertTrack(comp, kindFor(layer), index + 1).id;
    lanes.set(layer.trackId, own.filter((s) => s !== span));
    lanes.set(to, [...(lanes.get(to) ?? []), span]);
    layer.trackId = to;
  }
}

/** Puts a layer into the storyline: at the nearest cut when magnetic, else at `start` with later clips giving way. */
function insertIntoStoryline(p: Project, comp: Composition, primary: Track, layer: Layer, start?: number): void {
  withStoryline(p, comp, [layer.id], () => {
    const others = layersOnTrack(comp, primary.id).filter((l) => l.id !== layer.id);
    if (p.magnetic) {
      others.splice(start === undefined ? others.length : insertionIndex(others, start), 0, layer);
      arrange(others, primary.id);
      return;
    }
    let at = start ?? others.reduce((end, l) => Math.max(end, layerEnd(l)), 0);
    const under = others.find((l) => at > l.start + TIME_EPS && at < layerEnd(l) - TIME_EPS);
    if (under) at = at < under.start + under.duration / 2 ? under.start : layerEnd(under);
    layer.trackId = primary.id;
    layer.start = at;
    pushLater(comp, primary.id, layer);
  });
}

// ───────────────────────────── Clean-up ─────────────────────────────

/** Deletes compositions that no group shows any more. */
function collectComps(p: Project): void {
  const used = new Set<ID>();
  const visit = (id: ID) => {
    const comp = p.comps[id];
    if (!comp || used.has(id)) return;
    used.add(id);
    for (const layer of Object.values(comp.layers)) if (layer.type === 'group') visit(layer.compId);
  };
  visit(p.rootCompId);
  for (const id of Object.keys(p.comps)) if (!used.has(id)) delete p.comps[id];
}

/** Shortest transition worth keeping, frames. */
const MIN_TRANSITION_FRAMES = 2;

function fixTransitions(comp: Composition, fps: number): void {
  for (const layer of Object.values(comp.layers)) {
    if (!layer.transition) continue;
    const next = nextClip(comp, layer, fps);
    const length = next ? effectiveTransition(layer, next, fps) : 0;
    if (length < MIN_TRANSITION_FRAMES / fps - TIME_EPS) layer.transition = null;
    else if (length < layer.transition.duration - TIME_EPS) layer.transition.duration = length;
  }
}

/** Fades and in/out animations can't be longer than the clip. */
function fixLengths(layer: Layer): void {
  const { animations, duration } = layer;
  for (const a of [animations.in, animations.out]) if (a && a.duration > duration + TIME_EPS) a.duration = duration;
  if (animations.in && animations.out && animations.in.duration + animations.out.duration > duration + TIME_EPS) {
    const fit = duration / (animations.in.duration + animations.out.duration);
    animations.in.duration *= fit;
    animations.out.duration *= fit;
  }
  if (isTimed(layer)) {
    if (layer.fadeIn > duration + TIME_EPS) layer.fadeIn = duration;
    if (layer.fadeOut > duration + TIME_EPS) layer.fadeOut = duration;
  }
}

/** Drops what became empty or invalid in a composition. */
function tidyComp(p: Project, comp: Composition): void {
  const used = new Set(Object.values(comp.layers).map((l) => l.trackId));
  if (comp.tracks.some((t) => t.kind !== 'primary' && !used.has(t.id))) {
    comp.tracks = comp.tracks.filter((t) => t.kind === 'primary' || used.has(t.id));
  }
  for (const layer of Object.values(comp.layers)) {
    if (layer.parentId && !comp.layers[layer.parentId]) layer.parentId = null;
    if (layer.matte && !comp.layers[layer.matte.layerId]) layer.matte = null;
    fixLengths(layer);
  }
  fixTransitions(comp, p.fps);
}

/** The last step of every structural edit. */
function finish(p: Project, comp: Composition): void {
  tidyComp(p, comp);
  collectComps(p);
}

// ───────────────────────────── Source range & retiming ─────────────────────────────

/** Scales a curve's rates so that `span` seconds of source take `duration` seconds. */
function fitSpeed(speed: Speed, span: number, duration: number): Speed {
  if (speed.mode === 'constant') return speed;
  const factor = retimedDuration(span, speed) / duration;
  if (!(factor > 0) || !Number.isFinite(factor) || Math.abs(factor - 1) < 1e-12) return speed;
  return { ...speed, points: speed.points.map((pt) => ({ x: pt.x, rate: pt.rate * factor })) };
}

/** `sliceSpeed` for a range that may also reach beyond the curve, where the edge's rate goes on. */
function speedOfRange(speed: Speed, x0: number, x1: number): Speed {
  if (speed.mode === 'constant') return speed;
  const lo = Math.max(0, x0);
  const hi = Math.min(1, x1);
  const inner = sliceSpeed(speed, lo, hi);
  if (inner.mode === 'constant' || (x0 >= -1e-9 && x1 <= 1 + 1e-9)) return inner;
  const total = x1 - x0;
  const points: SpeedPoint[] = inner.points.map((pt) => ({ x: (lo + pt.x * (hi - lo) - x0) / total, rate: pt.rate }));
  if (x0 < -1e-9) points.unshift({ x: 0, rate: speedAt(speed, 0) });
  if (x1 > 1 + 1e-9) points.push({ x: 1, rate: speedAt(speed, 1) });
  const first = points[0];
  const last = points[points.length - 1];
  if (first) first.x = 0;
  if (last) last.x = 1;
  return { mode: 'curve', preset: null, points };
}

/** Makes the layer play only [from, to] of its own time line; beyond 0..duration it reveals more source. */
function recut(layer: Layer, from: number, to: number): void {
  const duration = to - from;
  if (layer.type === 'group') layer.compOffset = Math.max(0, layer.compOffset + from);
  if (!isTimed(layer)) {
    layer.duration = duration;
    return;
  }
  const a = timelineToSource(layer, from);
  const b = timelineToSource(layer, to);
  const sourceIn = Math.max(0, Math.min(a, b));
  const sourceOut = Math.max(a, b);
  const span = layer.sourceOut - layer.sourceIn;
  const speed = speedOfRange(layer.speed, (sourceIn - layer.sourceIn) / span, (sourceOut - layer.sourceIn) / span);
  layer.speed = fitSpeed(speed, sourceOut - sourceIn, duration);
  layer.sourceIn = sourceIn;
  layer.sourceOut = sourceOut;
  const exact = retimedDuration(sourceOut - sourceIn, layer.speed);
  layer.duration = Math.abs(exact - duration) < TIME_EPS ? duration : exact;
}

/** How much longer the clip could get at each end before its media runs out, timeline seconds. */
function spareLength(p: Project, layer: Layer): { head: number; tail: number } {
  if (layer.type === 'group') return { head: layer.compOffset, tail: Infinity };
  if (!isTimed(layer)) return { head: Infinity, tail: Infinity };
  const length = Math.max(p.assets[layer.assetId]?.duration ?? 0, layer.sourceOut);
  const first = layer.reversed ? length : 0;
  const last = layer.reversed ? 0 : length;
  return {
    head: Math.max(0, -sourceToTimeline(layer, first)),
    tail: Math.max(0, sourceToTimeline(layer, last) - layer.duration),
  };
}

function shiftKeyframes(layer: Layer, delta: number): void {
  if (delta === 0) return;
  forEachAnimatable(layer, (a) => {
    for (const k of a.keyframes) k.time += delta;
  });
}

function setMarkers(layer: Layer, times: number[], fps: number): void {
  const sorted = times.filter((t) => t >= -TIME_EPS && t <= layer.duration + TIME_EPS).sort((a, b) => a - b);
  const out: number[] = [];
  for (const t of sorted) {
    const last = out[out.length - 1];
    if (last === undefined || t - last > 0.5 / fps) out.push(clamp(t, 0, layer.duration));
  }
  if (out.length !== layer.markers.length || out.some((t, i) => t !== layer.markers[i])) layer.markers = out;
}

/**
 * Keeps keyframes in order with at most one per frame. `keep` survives a clash;
 * else the later one does. A longer run, as when a clip with a keyframe on every
 * frame is sped up, is thinned out evenly instead of shrinking to its last one.
 */
function tidyKeyframes(a: AnyAnimatable, fps: number, keep?: ID): void {
  const near = 0.5 / fps;
  const sorted = [...a.keyframes].sort((x, y) => x.time - y.time);
  const out: AnyKeyframe[] = [];
  /** Where the clash that the newest entry of `out` won began. */
  let since = 0;
  sorted.forEach((k, i) => {
    const last = out[out.length - 1];
    if (!last || k.time - last.time >= near) {
      since = k.time;
    } else {
      const runsOn = k.time - since >= near && k.id !== keep && i < sorted.length - 1;
      if (last.id === keep || runsOn) return;
      out.pop();
    }
    out.push(k);
  });
  if (out.length !== a.keyframes.length || out.some((k, n) => k.id !== a.keyframes[n]?.id)) a.keyframes = out;
}

function cleanSpeed(speed: Speed): Speed {
  const rate = (r: number) => (Number.isFinite(r) ? clamp(r, MIN_RATE, MAX_RATE) : 1);
  if (speed.mode === 'constant') return { mode: 'constant', rate: rate(speed.rate) };
  const points = speed.points
    .filter((pt) => Number.isFinite(pt.x))
    .map((pt) => ({ x: clamp(pt.x, 0, 1), rate: rate(pt.rate) }))
    .sort((a, b) => a.x - b.x)
    .filter((pt, i, all) => i === 0 || pt.x > (all[i - 1]?.x ?? 0) + 1e-6);
  const first = points[0];
  const last = points[points.length - 1];
  if (!first || !last) return { mode: 'constant', rate: 1 };
  if (first.x > 0) points.unshift({ x: 0, rate: first.rate });
  if (last.x < 1) points.push({ x: 1, rate: last.rate });
  return { mode: 'curve', preset: speed.preset, points };
}

/** Changes how the source range plays, keeping keyframes in proportion and markers on the same sound. */
function retime(p: Project, layer: TimedClip, speed: Speed, reversed: boolean): void {
  const span = layer.sourceOut - layer.sourceIn;
  const frame = 1 / p.fps;
  let next = cleanSpeed(speed);
  if (retimedDuration(span, next) < frame) {
    next = next.mode === 'constant' ? { mode: 'constant', rate: span / frame } : fitSpeed(next, span, frame);
  }
  const before = { ...cloneJson({ speed: layer.speed }), sourceIn: layer.sourceIn, sourceOut: layer.sourceOut, reversed: layer.reversed, duration: layer.duration };
  const sources = layer.markers.map((m) => timelineToSource(before, m));
  const ratio = retimedDuration(span, next) / layer.duration;
  layer.speed = next;
  layer.reversed = reversed;
  layer.duration = retimedDuration(span, next);
  if (Math.abs(ratio - 1) > 1e-9) {
    forEachAnimatable(layer, (a) => {
      for (const k of a.keyframes) k.time *= ratio;
      tidyKeyframes(a, p.fps);
    });
  }
  setMarkers(layer, sources.map((s) => sourceToTimeline(layer, s)), p.fps);
}

/** After a clip's length changed in place: closes up, pushes, or changes track, whichever the track calls for. */
function resized(p: Project, comp: Composition, id: ID, change: (layer: Layer) => void): void {
  const track = trackOf(comp, comp.layers[id] as Layer);
  if (track?.kind === 'primary') {
    withStoryline(p, comp, [], () => {
      change(comp.layers[id] as Layer);
      if (!p.magnetic) pushLater(comp, track.id, comp.layers[id] as Layer);
    });
    return;
  }
  change(comp.layers[id] as Layer);
  // Elsewhere other layers keep their time, so a clip that grew too long moves up a track.
  separate(comp, [id]);
}

// ───────────────────────────── Project settings ─────────────────────────────

const shortSide = (comp: { width: number; height: number }) => Math.min(comp.width, comp.height);

/** Size of the canvas relative to 1080p, which pixel defaults are meant for. */
function canvasFactor(p: Project): number {
  const root = p.comps[p.rootCompId];
  return root ? shortSide(root) / DEFAULT_SHORT_SIDE : 1;
}

/**
 * Resizes the canvas. This is a setting of the whole project, so it starts from
 * the ROOT composition even while a group is open.
 *
 * Same ratio (within 0.5%) = another resolution: every composition is scaled by
 * the same factor, once, with everything in it that is measured in pixels, so
 * the picture stays the same. Another ratio: contents keep their size and stay
 * centred; groups as big as the old canvas are reshaped with it, otherwise they
 * would crop to the old shape.
 */
export function setCanvasSize(p: Project, width: number, height: number): void {
  const root = p.comps[p.rootCompId];
  if (!root || !(width > 0) || !(height > 0) || !Number.isFinite(width + height)) return;
  const side = (v: number) => clamp(Math.round(v / 2) * 2, 16, 8192);
  const size = { width: side(width), height: side(height) };
  const old = { width: root.width, height: root.height };
  if (size.width === old.width && size.height === old.height) return;
  const sameRatio = Math.abs((size.width * old.height) / (size.height * old.width) - 1) <= 0.005;
  const factor = shortSide(size) / shortSide(old);
  for (const comp of Object.values(p.comps)) {
    const full = comp.width === old.width && comp.height === old.height;
    if (full) {
      comp.width = size.width;
      comp.height = size.height;
    } else if (sameRatio) {
      comp.width = Math.max(1, Math.round(comp.width * factor));
      comp.height = Math.max(1, Math.round(comp.height * factor));
    }
    if (sameRatio && factor !== 1) scaleContents(comp, factor);
  }
}

/** Keeps the short side: 1080x1920 becomes 1920x1080 or 1080x1080. */
export function setAspectRatio(p: Project, aspect: AspectRatioId): void {
  const root = p.comps[p.rootCompId];
  if (!root) return;
  const size = aspectSize(aspect, Math.min(root.width, root.height));
  setCanvasSize(p, size.width, size.height);
}

export function setMagnetic(p: Project, on: boolean): void {
  if (p.magnetic === on) return;
  p.magnetic = on;
  const root = p.comps[p.rootCompId];
  if (!on || !root) return;
  withStoryline(p, root, [], () => undefined);
  finish(p, root);
}

// ───────────────────────────── Adding layers ─────────────────────────────

/** "Star", then "Star 2", "Star 3"... A copy of "Star 2" is "Star 3" too. */
function uniqueName(comp: Composition, name: string): string {
  const taken = new Set(Object.values(comp.layers).map((l) => l.name));
  if (!taken.has(name)) return name;
  const counted = /^(.+) \d+$/.exec(name)?.[1];
  const base = counted && taken.has(counted) ? counted : name;
  for (let i = 2; ; i++) if (!taken.has(`${base} ${i}`)) return `${base} ${i}`;
}

function validStart(p: Project, time: number | undefined): number | undefined {
  return time === undefined || !Number.isFinite(time) ? undefined : Math.max(0, snapToFrame(time, p.fps));
}

export function addLayer(p: Project, compId: ID, created: Layer, opts: AddLayerOptions = {}): ID {
  const comp = compOf(p, compId);
  if (!comp) return '';
  const start = validStart(p, opts.start);
  if (opts.duration !== undefined && opts.duration > 0) {
    const longest = isTimed(created) ? created.duration + spareLength(p, created).tail : Infinity;
    recut(created, 0, clamp(Math.max(1 / p.fps, snapToFrame(opts.duration, p.fps)), 0, longest));
  }
  created.name = opts.name ?? ('assetId' in created ? created.name : uniqueName(comp, created.name));
  comp.layers[created.id] = created;
  const layer = comp.layers[created.id] as Layer;

  const primary = primaryTrack(comp);
  const asked = comp.tracks.find((t) => t.id === opts.trackId && trackAccepts(t, layer));
  if (primary && fitsStoryline(layer) && (asked ? asked.id === primary.id : opts.target === 'primary')) {
    insertIntoStoryline(p, comp, primary, layer, start);
  } else {
    layer.start = start ?? 0;
    const free = (t: Track) => !t.locked && isFree(comp, t.id, layer.start, layer.duration, layer.id);
    // Audio has no z-order, so an existing lane with room is as good as a new one.
    const lane =
      asked && asked.kind !== 'primary' && free(asked)
        ? asked
        : layer.type === 'audio'
          ? comp.tracks.find((t) => t.kind === 'audio' && free(t))
          : undefined;
    layer.trackId = (lane ?? addTrackOnTop(comp, kindFor(layer))).id;
  }
  finish(p, comp);
  return layer.id;
}

export function createMediaLayer(p: Project, assetId: ID, target?: TrackKind): Layer | null {
  const asset = p.assets[assetId];
  if (!asset) return null;
  if (asset.kind === 'image') return createImageLayer(asset);
  // "Use only the sound" of a video: ask for the audio target.
  if (asset.kind === 'audio' || (target === 'audio' && asset.hasAudio)) return createAudioLayer(asset, p.fps);
  return createVideoLayer(asset, p.fps);
}

/** Cameras and nulls act on other layers, so without a length they cover the whole composition. */
export function createHelperLayer(p: Project, compId: ID, type: 'adjustment' | 'null' | 'camera'): Layer {
  const layer = createSpecialLayer(type);
  const comp = compOf(p, compId);
  if (comp && layer.type === 'camera') layer.focalLength.value = focalLengthFor(comp.width, comp.height);
  if (comp && type !== 'adjustment') {
    for (const l of Object.values(comp.layers)) layer.duration = Math.max(layer.duration, layerEnd(l));
  }
  return layer;
}

// ───────────────────────────── Copies ─────────────────────────────

/** Where copied layers come from: usually this project, for a paste the project as it was when copying. */
type CopySource = {
  comps: Project['comps'];
  factor: number;
  /** Assets of another project that this one knows under an id of its own. */
  assetIds?: Record<ID, ID>;
};

/** Deep copy of a nested composition and everything nested in it. Returns the new composition's id. */
function copyComp(p: Project, compId: ID, from: CopySource = { comps: p.comps, factor: 1 }): ID | null {
  const source = from.comps[compId];
  if (!source) return null;
  const comp = createComposition({
    name: source.name,
    width: Math.round(source.width * from.factor),
    height: Math.round(source.height * from.factor),
    background: source.background,
  });
  const tracks = new Map<ID, ID>();
  for (const t of source.tracks) {
    const track = { ...cloneJson(t), id: createId('track') };
    tracks.set(t.id, track.id);
    comp.tracks.push(track);
  }
  for (const copy of copyLayers(p, Object.values(source.layers), from).values()) {
    copy.trackId = tracks.get(copy.trackId) ?? copy.trackId;
    comp.layers[copy.id] = copy;
  }
  // Layers whose media is missing were left out.
  tidyComp(p, comp);
  p.comps[comp.id] = comp;
  return comp.id;
}

/**
 * Copies layers with new ids. Links between them (parent, matte) lead to the
 * copies; groups get a composition of their own. Layers whose media or group
 * contents aren't in this project are left out.
 */
function copyLayers(p: Project, layers: Layer[], from?: CopySource): Map<ID, Layer> {
  const copies = new Map<ID, Layer>();
  for (const layer of layers) {
    const copy = cloneLayer(layer);
    if ('assetId' in copy) {
      copy.assetId = from?.assetIds?.[copy.assetId] ?? copy.assetId;
      if (!p.assets[copy.assetId]) continue;
    }
    if (copy.type === 'group') {
      const compId = copyComp(p, copy.compId, from);
      if (!compId) continue;
      copy.compId = compId;
    }
    if (from && from.factor !== 1) scaleLayer(copy, from.factor);
    copies.set(layer.id, copy);
  }
  for (const copy of copies.values()) {
    if (copy.parentId) copy.parentId = copies.get(copy.parentId)?.id ?? copy.parentId;
    if (copy.matte) copy.matte.layerId = copies.get(copy.matte.layerId)?.id ?? copy.matte.layerId;
  }
  return copies;
}

/** In a storyline: right after the original. Elsewhere: at the same time, on a new track above it. */
export function duplicateLayers(p: Project, compId: ID, ids: ID[]): ID[] {
  const comp = compOf(p, compId);
  if (!comp) return [];
  const sources = layerStack(comp)
    .map((row) => row.layer)
    .filter((l) => ids.includes(l.id));
  const copies = copyLayers(p, sources);
  const primary = primaryTrack(comp);
  for (const source of sources) {
    const copy = copies.get(source.id);
    if (!copy) continue;
    copy.name = uniqueName(comp, source.name);
    comp.layers[copy.id] = copy;
    const placed = comp.layers[copy.id] as Layer;
    if (primary && source.trackId === primary.id) {
      withStoryline(p, comp, [copy.id], () => {
        // The cut into the next clip now belongs to the copy.
        source.transition = null;
        placed.trackId = '';
        const clips = layersOnTrack(comp, primary.id);
        const at = clips.findIndex((l) => l.id === source.id) + 1;
        if (p.magnetic) {
          clips.splice(at, 0, placed);
          arrange(clips, primary.id);
        } else {
          placed.trackId = primary.id;
          placed.start = layerEnd(source);
          pushLater(comp, primary.id, placed);
        }
      });
    } else {
      placed.transition = null;
      placed.trackId = insertTrack(comp, kindFor(placed), trackIndex(comp, source.trackId) + 1).id;
    }
  }
  finish(p, comp);
  return sources.flatMap((s) => copies.get(s.id)?.id ?? []);
}

/** The media that layers use, those inside groups included. `from` is the project they were copied from. */
export function assetsOf(layers: Layer[], from: Project): MediaAsset[] {
  const found = new Map<ID, MediaAsset>();
  const visit = (list: Layer[], open: ID[]) => {
    for (const layer of list) {
      const asset = 'assetId' in layer ? from.assets[layer.assetId] : undefined;
      if (asset) found.set(asset.id, asset);
      if (layer.type === 'group' && !open.includes(layer.compId)) {
        visit(Object.values(from.comps[layer.compId]?.layers ?? {}), [...open, layer.compId]);
      }
    }
  };
  visit(layers, []);
  return [...found.values()];
}

/**
 * Pastes copies so that the earliest one starts at `at`. Clips taken from the
 * storyline go back into it; the others keep their arrangement on new tracks on
 * top.
 *
 * `source` is the project at the moment of copying, maybe another one. It
 * supplies the contents of groups that were deleted since (cut and paste), and
 * its resolution tells how much to scale layers copied from a canvas of another
 * size. Layers whose media isn't in this project are left out: add what
 * `assetsOf` lists first. `assetIds` renames those that are here under another id.
 */
export function pasteLayers(
  p: Project,
  compId: ID,
  layers: Layer[],
  at: number,
  source?: Project | null,
  assetIds?: Record<ID, ID>,
): ID[] {
  const comp = compOf(p, compId);
  if (!comp || layers.length === 0) return [];
  const time = validStart(p, at) ?? 0;
  const root = p.comps[p.rootCompId];
  const oldRoot = source?.comps[source.rootCompId];
  const copies = copyLayers(p, layers, {
    comps: source?.comps ?? p.comps,
    factor: root && oldRoot ? shortSide(root) / shortSide(oldRoot) : 1,
    assetIds,
  });
  const sources = layers.filter((l) => copies.has(l.id)).sort((a, b) => a.start - b.start);
  const first = sources[0];
  if (!first) return [];
  const primary = primaryTrack(comp);
  const lanes = new Map<ID, ID>();
  const inserted: Layer[] = [];
  // New tracks go on top one after the other, so what was behind comes first. Layers that lie in no
  // composition were made for this and are listed from back to front.
  const homes = Object.values(source?.comps ?? p.comps);
  const homeOf = (l: Layer) => homes.find((c) => c.layers[l.id]);
  const depth = (l: Layer) => {
    const home = homeOf(l);
    return home ? trackIndex(home, l.trackId) : layers.indexOf(l);
  };
  // Asked of its own project: the storyline of another one has another id.
  const inStoryline = (l: Layer) =>
    l.trackId === primary?.id || homeOf(l)?.tracks.find((t) => t.id === l.trackId)?.kind === 'primary';
  for (const source of [...sources].sort((a, b) => depth(a) - depth(b))) {
    const copy = copies.get(source.id) as Layer;
    copy.start = time + (source.start - first.start);
    copy.locked = false;
    // Two keyframes of a 60 fps project can fall on one frame here.
    forEachAnimatable(copy, (a) => tidyKeyframes(a, p.fps));
    if (copy.parentId && !comp.layers[copy.parentId] && ![...copies.values()].some((c) => c.id === copy.parentId)) {
      copy.parentId = null;
    }
    comp.layers[copy.id] = copy;
    const placed = comp.layers[copy.id] as Layer;
    if (primary && inStoryline(source) && fitsStoryline(placed)) {
      placed.trackId = '';
      inserted.push(placed);
      continue;
    }
    const key = `${kindFor(placed)}:${source.trackId}`;
    let trackId = lanes.get(key);
    // Clips copied from different projects may share a track id and overlap.
    if (!trackId || !isFree(comp, trackId, placed.start, placed.duration, placed.id)) {
      trackId = addTrackOnTop(comp, kindFor(placed)).id;
      lanes.set(key, trackId);
    }
    placed.trackId = trackId;
  }
  inserted.sort((a, b) => a.start - b.start);
  if (primary && inserted.length > 0 && p.magnetic) {
    withStoryline(p, comp, [...copies.values()].map((c) => c.id), () => {
      const clips = layersOnTrack(comp, primary.id);
      clips.splice(insertionIndex(clips, time), 0, ...inserted);
      arrange(clips, primary.id);
    });
  } else if (primary) {
    let start = time;
    for (const clip of inserted) {
      insertIntoStoryline(p, comp, primary, clip, start);
      start = layerEnd(clip);
    }
  }
  finish(p, comp);
  return sources.map((s) => (copies.get(s.id) as Layer).id);
}

// ───────────────────────────── Removing, moving, trimming ─────────────────────────────

/** A matte source is hidden while something uses it; show it again when nothing does. */
function releaseMatte(comp: Composition, sourceId: ID): void {
  const source = comp.layers[sourceId];
  if (!source || source.visible) return;
  if (!Object.values(comp.layers).some((l) => l.matte?.layerId === sourceId)) source.visible = true;
}

export function removeLayers(p: Project, compId: ID, ids: ID[], ripple = false): void {
  const comp = compOf(p, compId);
  if (!comp) return;
  const gone = new Map<ID, Layer>();
  for (const id of ids) {
    const layer = editable(comp, id);
    if (layer) gone.set(id, layer);
  }
  if (gone.size === 0) return;
  const mattes: ID[] = [];
  for (const layer of Object.values(comp.layers)) {
    if (gone.has(layer.id)) {
      if (layer.matte) mattes.push(layer.matte.layerId);
    } else if (layer.parentId && gone.has(layer.parentId)) {
      relink(comp, layer, null);
    }
  }
  withStoryline(
    p,
    comp,
    [],
    () => {
      const shifts = new Map<ID, number>();
      for (const removed of gone.values()) {
        if (!ripple || isMagneticTrack(p, trackOf(comp, removed))) continue;
        for (const l of layersOnTrack(comp, removed.trackId)) {
          if (!gone.has(l.id) && l.start > removed.start) shifts.set(l.id, (shifts.get(l.id) ?? 0) + removed.duration);
        }
      }
      for (const [id, shift] of shifts) {
        const layer = comp.layers[id];
        if (layer) layer.start = Math.max(0, layer.start - shift);
      }
      for (const id of gone.keys()) delete comp.layers[id];
    },
    p.magnetic || ripple,
  );
  for (const id of mattes) releaseMatte(comp, id);
  finish(p, comp);
}

/**
 * Moves a clip in time and/or to another track. An unknown `trackId` means "a
 * new track on top". On a magnetic storyline `start` picks the nearest cut of
 * the other clips, closed up.
 */
export function moveLayer(p: Project, compId: ID, id: ID, start: number, trackId?: ID): void {
  const comp = compOf(p, compId);
  const layer = editable(comp, id);
  if (!comp || !layer || !Number.isFinite(start)) return;
  const at = Math.max(0, snapToFrame(start, p.fps));
  const from = trackOf(comp, layer);
  let to = trackId === undefined ? from : (comp.tracks.find((t) => t.id === trackId) ?? null);
  if (to && !trackAccepts(to, layer)) to = from;
  if (from?.kind !== 'primary' && to?.kind === 'primary' && (!fitsStoryline(layer) || to.locked)) {
    to = insertTrack(comp, 'visual', trackIndex(comp, to.id) + 1);
  }

  if (to?.kind === 'primary') {
    if (p.magnetic || from?.kind !== 'primary') insertIntoStoryline(p, comp, to, layer, at);
    else settle(comp, layer, to, at);
  } else {
    withStoryline(
      p,
      comp,
      [id],
      () => {
        if (to) {
          settle(comp, layer, to, at);
          return;
        }
        layer.start = at;
        layer.trackId = addTrackOnTop(comp, kindFor(layer)).id;
      },
      p.magnetic,
    );
  }
  finish(p, comp);
}

/**
 * Moves one edge of a clip to `time`. The picture under the other parts of the
 * clip stays where it is, except on a magnetic storyline, where the clip keeps
 * its place and everything after it closes up.
 *
 * Keyframes that end up outside the clip are kept: the motion inside doesn't
 * change, and it is all there again when the clip is made longer.
 */
export function trimLayer(p: Project, compId: ID, id: ID, edge: 'start' | 'end', time: number): void {
  const comp = compOf(p, compId);
  const layer = editable(comp, id);
  if (!comp || !layer || !Number.isFinite(time)) return;
  const track = trackOf(comp, layer);
  const magnetic = isMagneticTrack(p, track);
  const frame = 1 / p.fps;
  const spare = spareLength(p, layer);
  const others = magnetic ? [] : layersOnTrack(comp, layer.trackId).filter((l) => l.id !== id);
  const end = layerEnd(layer);
  const shortest = Math.min(frame, layer.duration);
  let from = 0;
  let to = layer.duration;

  // At the end of the media stop on a whole frame, but never give up what already shows.
  if (edge === 'end') {
    const next = others.find((l) => l.start >= end - TIME_EPS);
    const room = next ? next.start : Infinity;
    const limit = Math.min(end + spare.tail, room);
    let wanted = Math.max(snapToFrame(time, p.fps), layer.start + shortest);
    if (wanted > limit) {
      const whole = Math.floor(limit * p.fps + TIME_EPS) / p.fps;
      wanted = room <= limit ? limit : Math.max(whole, Math.min(end, limit));
    }
    to = wanted - layer.start;
  } else {
    const room = magnetic
      ? -Infinity
      : others.reduce((t, l) => (l.start < layer.start ? Math.max(t, layerEnd(l)) : t), 0);
    const limit = Math.max(layer.start - spare.head, room);
    let wanted = Math.min(snapToFrame(time, p.fps), end - shortest);
    if (wanted < limit) {
      const whole = Math.ceil(limit * p.fps - TIME_EPS) / p.fps;
      wanted = room >= limit ? limit : Math.min(whole, Math.max(layer.start, limit));
    }
    from = wanted - layer.start;
  }
  if (Math.abs(from) < TIME_EPS && Math.abs(to - layer.duration) < TIME_EPS) return;

  const cut = () => {
    recut(layer, from, to);
    if (from !== 0) {
      shiftKeyframes(layer, -from);
      if (!magnetic) layer.start += from;
    }
    setMarkers(layer, layer.markers.map((m) => m - from), p.fps);
  };
  if (track?.kind === 'primary') withStoryline(p, comp, [], cut, magnetic);
  else cut();
  finish(p, comp);
}

// ───────────────────────────── Splitting ─────────────────────────────

/** The part [a, b] of an easing as an easing of its own. Exact for linear, hold and most beziers. */
function easingPart(e: Easing, a: number, b: number): Easing {
  if (e.type === 'linear' || e.type === 'hold') return cloneJson(e);
  if (e.type === 'bezier') {
    const head = b >= 1 ? cloneJson(e.p) : splitBezier(e.p, b)[0];
    return { type: 'bezier', p: a <= 0 ? head : splitBezier(head, a / b)[1] };
  }
  // Elastic and bounce: a smooth curve with the same ends and end slopes.
  const y0 = applyEasing(e, a);
  const y1 = applyEasing(e, b);
  if (Math.abs(y1 - y0) < 1e-6) return { type: 'linear' };
  const width = b - a;
  const h = width * 1e-3;
  const s0 = (applyEasing(e, a + h) - y0) / h;
  const s1 = (y1 - applyEasing(e, b - h)) / h;
  const scale = width / (y1 - y0) / 3;
  return { type: 'bezier', p: [1 / 3, s0 * scale, 2 / 3, 1 - s1 * scale] };
}

/** Largest difference between an easing and its replacement on [a, b], as a fraction of the whole move. */
function easingError(e: Easing, part: Easing, a: number, b: number): number {
  const y0 = applyEasing(e, a);
  const y1 = applyEasing(e, b);
  let worst = 0;
  for (let i = 1; i < 12; i++) {
    const u = i / 12;
    worst = Math.max(worst, Math.abs(applyEasing(e, a + (b - a) * u) - (y0 + (y1 - y0) * applyEasing(part, u))));
  }
  return worst;
}

/** Where a piece of a divided segment starts. Its keyframe takes the value at `valueAt`, or else at `at`. */
type EasingPiece = { at: number; easing: Easing; valueAt?: number };

/**
 * [a, b] of a stepped segment, exactly: a wait until the first jump, the whole
 * steps, and a wait after the last jump. Waits shorter than a frame are left
 * out, which moves that one jump by less than a frame.
 */
function stepParts(count: number, a: number, b: number, minWidth: number): EasingPiece[] {
  const n = stepCount(count);
  const first = Math.ceil(a * n - 1e-6);
  const last = Math.floor(b * n + 1e-6);
  if (first > last) return [{ at: a, easing: { type: 'hold' } }];

  const pieces: EasingPiece[] = [];
  let start: EasingPiece = { at: first / n, easing: { type: 'hold' } };
  if (first / n - a >= minWidth) pieces.push({ at: a, easing: { type: 'hold' } });
  else start = { ...start, at: a, valueAt: first / n };
  const rest = b - last / n >= minWidth;
  if (last > first) pieces.push({ ...start, easing: stepsEasing(last - first) });
  else if (rest || pieces.length === 0) pieces.push(start);
  if (last > first && rest) pieces.push({ at: last / n, easing: { type: 'hold' } });
  return pieces;
}

/**
 * Easings that together retrace [a, b] of `e`. One is enough for most; a cut
 * elastic or bounce needs a few more keyframes to keep its wobble.
 */
function easingParts(e: Easing, a: number, b: number, minWidth: number): EasingPiece[] {
  if (e.type === 'steps') return stepParts(e.count, a, b, minWidth);
  const part = easingPart(e, a, b);
  if (e.type === 'linear' || e.type === 'hold' || b - a < 2 * minWidth || easingError(e, part, a, b) < 0.015) {
    return [{ at: a, easing: part }];
  }
  const mid = (a + b) / 2;
  return [...easingParts(e, a, mid, minWidth), ...easingParts(e, mid, b, minWidth)];
}

function newKeyframe(time: number, value: number | string, easing: Easing): AnyKeyframe {
  return { id: createId('kf'), time, value, easing };
}

/** Divides one property's animation at `t` between two halves of a clip. Both arrive holding all of it. */
function splitAnimatable(left: AnyAnimatable, right: AnyAnimatable, t: number, fps: number): void {
  const keys = cloneJson(left.keyframes);
  const mirror = cloneJson(right.keyframes);
  const first = keys[0];
  const last = keys[keys.length - 1];
  if (!first || !last) return;
  const later = (list: AnyKeyframe[]) => list.map((k) => ({ ...k, time: k.time - t }));
  const whole: AnyAnimatable = { value: left.value, keyframes: keys };
  const at = findKeyframeAt(whole, t, fps);
  if (at >= 0) {
    left.keyframes = keys.slice(0, at + 1).map((k, i) => (i === at ? { ...k, time: t } : k));
    right.keyframes = later(mirror.slice(at)).map((k, i) => (i === 0 ? { ...k, time: 0 } : k));
    return;
  }
  if (t < first.time) {
    left.keyframes = [];
    left.value = first.value;
    right.keyframes = later(mirror);
    return;
  }
  if (t > last.time) {
    right.keyframes = [];
    right.value = last.value;
    return;
  }
  const i = segmentIndexAt(whole, t);
  const from = keys[i];
  const to = keys[i + 1];
  if (!from || !to) return;
  const length = to.time - from.time;
  const cut = (t - from.time) / length;
  const pieces = (a: number, b: number) =>
    easingParts(from.easing, a, b, 1 / fps / length).map((piece) => {
      const time = from.time + piece.at * length;
      if (piece.valueAt !== undefined) {
        return newKeyframe(time, sampleAny(whole, from.time + piece.valueAt * length), piece.easing);
      }
      return newKeyframe(time, piece.at === a && a > 0 ? sampleAny(whole, t) : sampleAny(whole, time), piece.easing);
    });
  const [head, ...restBefore] = pieces(0, cut);
  if (head) {
    left.keyframes = [
      ...keys.slice(0, i),
      { ...from, easing: head.easing },
      ...restBefore,
      newKeyframe(t, sampleAny(whole, t), cloneJson(from.easing)),
    ];
  }
  right.keyframes = later([...pieces(cut, 1), ...mirror.slice(i + 1)]).map((k, n) => (n === 0 ? { ...k, time: 0 } : k));
}

function animatablesOf(layer: Layer): AnyAnimatable[] {
  const out: AnyAnimatable[] = [];
  forEachAnimatable(layer, (a) => out.push(a));
  return out;
}

/** Divides a layer at a local time that lies inside it. Returns the new right part, already in place. */
function splitAt(p: Project, comp: Composition, layer: Layer, local: number): Layer {
  const copy = cloneLayer(layer);
  if (copy.type === 'group') copy.compId = copyComp(p, copy.compId) ?? copy.compId;
  comp.layers[copy.id] = copy;
  const right = comp.layers[copy.id] as Layer;
  const total = layer.duration;

  const rightParts = animatablesOf(right);
  animatablesOf(layer).forEach((a, i) => splitAnimatable(a, rightParts[i] as AnyAnimatable, local, p.fps));
  const marks = [...layer.markers];
  recut(layer, 0, local);
  recut(right, local, total);
  right.start = layerEnd(layer);
  setMarkers(layer, marks.filter((m) => m < local - TIME_EPS), p.fps);
  setMarkers(right, marks.filter((m) => m >= local - TIME_EPS).map((m) => m - local), p.fps);

  layer.animations.out = null;
  right.animations.in = null;
  layer.transition = null;
  if (isTimed(layer)) layer.fadeOut = 0;
  if (isTimed(right)) right.fadeIn = 0;

  // Layers hanging on this one follow the part they are seen with.
  for (const other of Object.values(comp.layers)) {
    if (other.id === layer.id || other.id === right.id) continue;
    if (other.start + other.duration / 2 < right.start) continue;
    if (other.parentId === layer.id) other.parentId = right.id;
    if (other.matte?.layerId === layer.id) other.matte.layerId = right.id;
  }
  return right;
}

export function splitLayer(p: Project, compId: ID, id: ID, time: number): ID | null {
  const comp = compOf(p, compId);
  const layer = editable(comp, id);
  if (!comp || !layer || !Number.isFinite(time)) return null;
  const frame = 1 / p.fps;
  const local = snapToFrame(time, p.fps) - layer.start;
  if (local < frame - TIME_EPS || local > layer.duration - frame + TIME_EPS) return null;
  const right = splitAt(p, comp, layer, local);
  finish(p, comp);
  return right.id;
}

// ───────────────────────────── Z-order ─────────────────────────────

/** Gives a layer its own track so that it ends up at `index` among the tracks. */
function putOnOwnTrack(p: Project, comp: Composition, layer: Layer, index: number): void {
  const current = trackIndex(comp, layer.trackId);
  const track = comp.tracks[current];
  if (track && track.kind !== 'primary' && layersOnTrack(comp, track.id).length === 1) {
    const to = index > current ? index - 1 : index;
    if (to === current) return;
    const order = cloneJson(comp.tracks);
    const [moved] = order.splice(current, 1);
    if (moved) order.splice(to, 0, moved);
    comp.tracks = order;
    return;
  }
  withStoryline(
    p,
    comp,
    [layer.id],
    () => {
      layer.trackId = insertTrack(comp, kindFor(layer), index).id;
    },
    p.magnetic,
  );
}

/**
 * Puts a layer directly above or below another one in the stack.
 *
 * A row between two clips of one track divides that track. The storyline can't
 * be divided and must stay the bottom track: a layer dropped among its clips
 * goes above all of them, and one dropped below the very last row becomes the
 * new background, for which the storyline's clips move up to an ordinary track.
 */
export function reorderLayer(p: Project, compId: ID, id: ID, targetId: ID, side: 'above' | 'below'): void {
  const comp = compOf(p, compId);
  const layer = editable(comp, id);
  const target = comp?.layers[targetId];
  const track = comp && target ? trackOf(comp, target) : null;
  if (!comp || !layer || !target || !track || id === targetId) return;
  const index = trackIndex(comp, track.id);
  const mates = layersOnTrack(comp, track.id).filter((l) => l.id !== id);
  const cut = mates.findIndex((l) => l.id === targetId) + (side === 'above' ? 1 : 0);
  const upper = mates.slice(cut);

  if (track.kind === 'primary') {
    // Clips of the storyline follow each other in time; there is no order to change.
    if (layer.trackId === track.id) return;
    if (cut === 0) {
      const lifted = insertTrack(comp, 'visual', index + 1);
      lifted.muted = track.muted || p.primaryMuted;
      lifted.hidden = track.hidden;
      lifted.locked = track.locked;
      for (const clip of mates) clip.trackId = lifted.id;
    }
    putOnOwnTrack(p, comp, layer, index + 1);
    finish(p, comp);
    return;
  }

  if (cut > 0 && upper.length > 0) {
    const divided = insertTrack(comp, kindFor(target), index + 1);
    divided.muted = track.muted;
    divided.hidden = track.hidden;
    divided.locked = track.locked;
    for (const clip of upper) clip.trackId = divided.id;
  }
  putOnOwnTrack(p, comp, layer, cut > 0 ? index + 1 : index);
  finish(p, comp);
}

/**
 * One step up or down in the stack: past the clips it shares a track with, if
 * they are listed on that side, else past the next track that has something on
 * it. Never below the storyline.
 */
export function nudgeLayer(p: Project, compId: ID, id: ID, direction: 'up' | 'down'): void {
  const comp = compOf(p, compId);
  const layer = editable(comp, id);
  if (!comp || !layer) return;
  const current = trackIndex(comp, layer.trackId);
  const passesMates =
    comp.tracks[current]?.kind !== 'primary' &&
    layersOnTrack(comp, layer.trackId).some((l) => (direction === 'up' ? l.start > layer.start : l.start < layer.start));
  if (passesMates) {
    putOnOwnTrack(p, comp, layer, direction === 'up' ? current + 1 : current);
    finish(p, comp);
    return;
  }
  const counts = (t: Track | undefined) =>
    t !== undefined &&
    (layer.type === 'audio' || t.kind !== 'audio') &&
    Object.values(comp.layers).some((l) => l.trackId === t.id && l.id !== id);
  const step = direction === 'up' ? 1 : -1;
  let i = current + step;
  while (i >= 0 && i < comp.tracks.length && !counts(comp.tracks[i])) i += step;
  const passed = comp.tracks[i];
  if (!passed || (direction === 'down' && passed.kind === 'primary')) return;
  putOnOwnTrack(p, comp, layer, direction === 'up' ? i + 1 : i);
  finish(p, comp);
}

// ───────────────────────────── Media edits ─────────────────────────────

export function setSpeed(p: Project, compId: ID, id: ID, speed: Speed): void {
  const comp = compOf(p, compId);
  const layer = editable(comp, id);
  if (!comp || !layer || !isTimed(layer)) return;
  resized(p, comp, id, (l) => {
    if (isTimed(l)) retime(p, l, speed, l.reversed);
  });
  finish(p, comp);
}

export function setReversed(p: Project, compId: ID, id: ID, reversed: boolean): void {
  const comp = compOf(p, compId);
  const layer = editable(comp, id);
  if (!comp || !layer || !isTimed(layer) || layer.reversed === reversed) return;
  resized(p, comp, id, (l) => {
    if (isTimed(l)) retime(p, l, cloneJson(l.speed), reversed);
  });
  finish(p, comp);
}

/** Every animatable directly inside a mask or an effect's parameters. */
function partsOf(item: Effect | Mask): AnyAnimatable[] {
  const holder: object = 'params' in item ? item.params : item;
  return Object.values(holder).filter(
    (v): v is AnyAnimatable => typeof v === 'object' && v !== null && 'keyframes' in v,
  );
}

/** A copy of an effect or mask with every animated value fixed at what it is at `time`. */
function stillOf<T extends Effect | Mask>(item: T, time: number, prefix: string): T {
  const copy = { ...cloneJson(item), id: createId(prefix) };
  for (const a of partsOf(copy)) {
    a.value = sampleAny(a, time);
    a.keyframes = [];
  }
  return copy;
}

export function insertFreezeFrame(
  p: Project,
  compId: ID,
  id: ID,
  time: number,
  assetId: ID,
  duration: number,
): ID | null {
  const comp = compOf(p, compId);
  const layer = editable(comp, id);
  const asset = p.assets[assetId];
  const track = comp && layer ? trackOf(comp, layer) : null;
  if (!comp || layer?.type !== 'video' || !asset || !track || !Number.isFinite(time)) return null;
  const frame = 1 / p.fps;
  const at = snapToFrame(time, p.fps);
  if (at < layer.start - frame || at > layerEnd(layer) + frame) return null;
  const local = clamp(at - layer.start, 0, layer.duration);

  const still = createImageLayer(asset, Math.max(frame, snapToFrame(duration > 0 ? duration : 3, p.fps)));
  still.name = `${layer.name} still`;
  still.fit = layer.fit;
  still.crop = cloneJson(layer.crop);
  still.blendMode = layer.blendMode;
  still.parentId = layer.parentId;
  still.matte = cloneJson(layer.matte);
  for (const key of Object.keys(still.transform) as TransformKey[]) {
    still.transform[key].value = sampleNumber(layer.transform[key], local);
  }
  still.effects = layer.effects.map((e) => stillOf(e, local, 'fx'));
  still.masks = layer.masks.map((m) => stillOf(m, local, 'mask'));

  // At an edge there is nothing to divide: the still goes before or after the clip.
  const before = local < frame - TIME_EPS;
  if (!before && local <= layer.duration - frame + TIME_EPS) splitAt(p, comp, layer, local);
  const place = before ? layer.start : layerEnd(layer);
  comp.layers[still.id] = still;
  const placed = comp.layers[still.id] as Layer;
  const insert = () => {
    if (isMagneticTrack(p, track)) {
      const clips = layersOnTrack(comp, track.id);
      clips.splice(clips.findIndex((l) => l.id === id) + (before ? 0 : 1), 0, placed);
      arrange(clips, track.id);
      return;
    }
    placed.trackId = track.id;
    placed.start = place;
    pushLater(comp, track.id, placed);
  };
  if (track.kind === 'primary') withStoryline(p, comp, [placed.id], insert);
  else insert();
  finish(p, comp);
  return placed.id;
}

/** Copies a clip's sound to a layer of its own, in sync, and mutes the clip. */
export function extractAudio(p: Project, compId: ID, id: ID): ID | null {
  const comp = compOf(p, compId);
  const layer = editable(comp, id);
  const asset = layer?.type === 'video' ? p.assets[layer.assetId] : undefined;
  if (!comp || layer?.type !== 'video' || !asset?.hasAudio) return null;
  const audio = createAudioLayer(asset, p.fps);
  audio.name = `${layer.name} audio`;
  audio.start = layer.start;
  audio.duration = layer.duration;
  audio.sourceIn = layer.sourceIn;
  audio.sourceOut = layer.sourceOut;
  audio.speed = cloneJson(layer.speed);
  audio.reversed = layer.reversed;
  audio.preservePitch = layer.preservePitch;
  audio.volume = cloneJson(layer.volume);
  for (const k of audio.volume.keyframes) k.id = createId('kf');
  audio.fadeIn = layer.fadeIn;
  audio.fadeOut = layer.fadeOut;
  audio.markers = [...layer.markers];
  layer.muted = true;
  const lane = comp.tracks.find(
    (t) => t.kind === 'audio' && !t.locked && isFree(comp, t.id, audio.start, audio.duration),
  );
  audio.trackId = (lane ?? addTrackOnTop(comp, 'audio')).id;
  comp.layers[audio.id] = audio;
  finish(p, comp);
  return audio.id;
}

/** What a layer keeps when replacing its media changes its type. */
function sharedFields(layer: Layer) {
  const {
    id, name, trackId, start, visible, locked, transform, parentId, blendMode, masks, matte, effects, animations,
    transition, markers,
  } = cloneJson(layer);
  return {
    id, name, trackId, start, visible, locked, transform, parentId, blendMode, masks, matte, effects, animations,
    transition, markers,
  };
}

/**
 * Swaps the media and keeps everything else. The clip keeps its length if the
 * new source is long enough. A video clip may become a still and vice versa.
 */
export function replaceMedia(p: Project, compId: ID, id: ID, assetId: ID): void {
  const comp = compOf(p, compId);
  const layer = editable(comp, id);
  const asset = p.assets[assetId];
  if (!comp || !layer || !asset || !('assetId' in layer)) return;
  if (layer.type === 'audio' ? asset.kind === 'image' || !asset.hasAudio : asset.kind === 'audio') return;
  // Named after its file, also as "Beach 2"; a name the user chose stays.
  const file = p.assets[layer.assetId]?.name;
  const named = file !== undefined && layer.name.startsWith(file) && /^( \d+)?$/.test(layer.name.slice(file.length));

  resized(p, comp, id, (old) => {
    if (old.type === 'image' && asset.kind === 'image') {
      old.assetId = assetId;
    } else if (old.type === 'video' && asset.kind === 'image') {
      comp.layers[id] = {
        ...createImageLayer(asset, old.duration),
        ...sharedFields(old),
        fit: old.fit,
        crop: cloneJson(old.crop),
      };
    } else if (old.type === 'image') {
      const fresh = createVideoLayer(asset, p.fps);
      const duration = Math.min(old.duration, fresh.sourceOut);
      comp.layers[id] = {
        ...fresh,
        ...sharedFields(old),
        duration,
        sourceOut: duration,
        fit: old.fit,
        crop: cloneJson(old.crop),
      };
    } else if (isTimed(old)) {
      const available = createAudioLayer(asset, p.fps).sourceOut;
      const span = Math.min(old.sourceOut - old.sourceIn, available);
      old.assetId = assetId;
      old.sourceIn = 0;
      old.sourceOut = span;
      old.duration = retimedDuration(span, old.speed);
      setMarkers(old, [...old.markers], p.fps);
    }
  });
  const replaced = comp.layers[id];
  if (named && replaced) replaced.name = asset.name;
  finish(p, comp);
}

export function setTransition(p: Project, compId: ID, id: ID, transition: Transition | null): void {
  const comp = compOf(p, compId);
  const layer = editable(comp, id);
  if (!comp || !layer) return;
  if (transition && !(transition.duration > 0)) return;
  layer.transition = transition ? { type: transition.type, duration: transition.duration } : null;
  // Drops it without a next clip and limits it to the shorter of the two.
  fixTransitions(comp, p.fps);
}

export function setClipAnimation(
  p: Project,
  compId: ID,
  id: ID,
  slot: ClipAnimationSlot,
  animation: ClipAnimation | null,
): void {
  const layer = editable(compOf(p, compId), id);
  if (!layer || layer.type === 'audio') return;
  if (!animation) {
    layer.animations[slot] = null;
    return;
  }
  const frame = 1 / p.fps;
  const other = slot === 'in' ? layer.animations.out : slot === 'out' ? layer.animations.in : null;
  const longest = slot === 'combo' ? 60 : Math.max(frame, layer.duration - (other ? frame : 0));
  const duration = clamp(Number.isFinite(animation.duration) ? animation.duration : 0.5, frame, longest);
  layer.animations[slot] = { preset: animation.preset, duration };
  // The one being set wins; the one at the other end makes room.
  if (other && other.duration + duration > layer.duration) other.duration = Math.max(frame, layer.duration - duration);
}

// ───────────────────────────── Markers ─────────────────────────────

export function toggleMarker(p: Project, compId: ID, id: ID, time: number): void {
  const layer = editable(compOf(p, compId), id);
  if (!layer || !Number.isFinite(time)) return;
  const local = localFrame(p, layer, time);
  const near = 0.5 / p.fps + TIME_EPS;
  const rest = layer.markers.filter((m) => Math.abs(m - local) > near);
  setMarkers(layer, rest.length < layer.markers.length ? rest : [...rest, local], p.fps);
}

/** Replaces the layer's markers by its media's beats, all of them or every second one. */
export function applyBeatMarkers(p: Project, compId: ID, id: ID, density: 'all' | 'half'): void {
  const layer = editable(compOf(p, compId), id);
  if (!layer || !isTimed(layer)) return;
  const beats = p.assets[layer.assetId]?.beats;
  if (!beats) return;
  const used = beats
    .filter((_, i) => density === 'all' || i % 2 === 0)
    .filter((b) => b >= layer.sourceIn - TIME_EPS && b <= layer.sourceOut + TIME_EPS);
  setMarkers(layer, used.map((b) => sourceToTimeline(layer, b)), p.fps);
}

export function clearMarkers(p: Project, compId: ID, id: ID): void {
  const layer = editable(compOf(p, compId), id);
  if (layer && layer.markers.length > 0) layer.markers = [];
}

// ───────────────────────────── Properties & keyframes ─────────────────────────────

/** Layer-local time of the frame at composition time `time`, kept inside the clip. */
function localFrame(p: Project, layer: Layer, time: number): number {
  return clamp(snapToFrame(time, p.fps) - layer.start, 0, layer.duration);
}

/** Values that are one control on screen. Their keyframes stay together, or one diamond would mean X here and Y there. */
const TOGETHER: TransformKey[][] = [
  ['x', 'y', 'z'],
  ['rotation', 'rotationX', 'rotationY'],
  ['scaleX', 'scaleY'],
  ['skewX', 'skewY'],
  ['anchorX', 'anchorY'],
];
/** The same for a mask, whose handles on the canvas write these two at a time. */
const MASK_TOGETHER = [
  ['x', 'y'],
  ['width', 'height'],
];
/** The other properties of the control that `path` belongs to. */
function partnersOf(path: PropertyPath): PropertyPath[] {
  const cut = path.lastIndexOf('.') + 1;
  const owner = path.slice(0, cut);
  const groups: string[][] = owner === 'transform.' ? TOGETHER : owner.startsWith('masks.') ? MASK_TOGETHER : [];
  return (groups.find((keys) => keys.includes(path.slice(cut))) ?? []).map((key) => owner + key).filter((other) => other !== path);
}
const PIVOT_MOVE = /^transform\.(anchor[XY]|[xyz])$/;

/** Adds a keyframe that changes nothing: it holds the value that is there and divides the curve around it. */
function holdKeyframe(p: Project, a: AnyAnimatable, t: number): void {
  if (findKeyframeAt(a, t, p.fps) >= 0) return;
  const value = sampleAny(a, t);
  const i = segmentIndexAt(a, t);
  const from = a.keyframes[i];
  const to = a.keyframes[i + 1];
  let easing: Easing = { type: 'linear' };
  if (from && to) {
    const halves = splitEasing(cloneJson(from.easing), (t - from.time) / (to.time - from.time));
    from.easing = halves[0];
    easing = halves[1];
  }
  a.keyframes.push(newKeyframe(t, value, easing));
  tidyKeyframes(a, p.fps);
}

/**
 * A pivot that moves takes its position along, so that the picture stays where it is. That has to hold
 * at every time, not only at the playhead: without keyframes on the pivot the whole path shifts,
 * and with them the position gets keyframes at the same times.
 */
function preparePivotMove(p: Project, layer: Layer, values: Record<PropertyPath, number | string>, t: number): void {
  const paths = Object.keys(values);
  const { transform } = layer;
  const pivot = [transform.anchorX, transform.anchorY].find((a) => a.keyframes.length > 0);
  if (!paths.every((path) => PIVOT_MOVE.test(path)) || !paths.some((path) => path.startsWith('transform.anchor'))) return;
  for (const key of ['x', 'y', 'z'] as const) {
    const wanted = values[`transform.${key}`];
    const a = transform[key];
    if (typeof wanted !== 'number' || !Number.isFinite(wanted)) continue;
    if (pivot && a.keyframes.length === 0) {
      a.keyframes = pivot.keyframes.map((k) => newKeyframe(k.time, a.value, cloneJson(k.easing)));
    } else if (!pivot && a.keyframes.length > 0) {
      const by = wanted - sampleNumber(a, t);
      for (const k of a.keyframes) k.value += by;
      delete values[`transform.${key}`];
    }
  }
}

export function setProperties(
  p: Project,
  compId: ID,
  id: ID,
  wanted: Record<PropertyPath, number | string>,
  time: number,
): void {
  const layer = editable(compOf(p, compId), id);
  if (!layer) return;
  const values = { ...wanted };
  if (Number.isFinite(time)) preparePivotMove(p, layer, values, localFrame(p, layer, time));
  for (const [path, raw] of Object.entries(values)) {
    const a = getAnimatable(layer, path);
    const value = sanitizeValue(layer, path, raw);
    if (!a || value === null) continue;
    if (a.keyframes.length === 0) {
      a.value = value;
      continue;
    }
    if (!Number.isFinite(time)) continue;
    const t = localFrame(p, layer, time);
    const existing = a.keyframes[findKeyframeAt(a, t, p.fps)];
    if (existing) {
      existing.value = value;
      continue;
    }
    // Inside a segment the new keyframe carries its easing on.
    const segment = a.keyframes[segmentIndexAt(a, t)];
    a.keyframes.push(newKeyframe(t, value, segment ? cloneJson(segment.easing) : { type: 'linear' }));
    tidyKeyframes(a, p.fps);
    for (const other of partnersOf(path)) {
      const partner = getAnimatable(layer, other);
      if (partner && !(other in values) && partner.keyframes.length > 0) holdKeyframe(p, partner, t);
    }
  }
}

/** The last keyframe leaves its value behind, so nothing jumps. */
function dropKeyframe(a: AnyAnimatable, index: number): void {
  const k = a.keyframes[index];
  if (!k) return;
  if (a.keyframes.length === 1) a.value = k.value;
  a.keyframes.splice(index, 1);
}

/** Removes the keyframes at `time` if every path has one there; else adds the missing ones. */
export function toggleKeyframe(p: Project, compId: ID, id: ID, paths: PropertyPath[], time: number): void {
  const layer = editable(compOf(p, compId), id);
  if (!layer || !Number.isFinite(time)) return;
  const t = localFrame(p, layer, time);
  const found = paths.flatMap((path) => getAnimatable(layer, path) ?? []);
  const remove = found.every((a) => findKeyframeAt(a, t, p.fps) >= 0);
  for (const a of found) {
    if (remove) dropKeyframe(a, findKeyframeAt(a, t, p.fps));
    else holdKeyframe(p, a, t);
  }
}

export function removeKeyframe(p: Project, compId: ID, id: ID, path: PropertyPath, keyframeId: ID): void {
  const layer = editable(compOf(p, compId), id);
  const a = layer && getAnimatable(layer, path);
  if (a) dropKeyframe(a, a.keyframes.findIndex((k) => k.id === keyframeId));
}

export function moveKeyframe(
  p: Project,
  compId: ID,
  id: ID,
  path: PropertyPath,
  keyframeId: ID,
  localTime: number,
): void {
  const layer = editable(compOf(p, compId), id);
  const a = layer && getAnimatable(layer, path);
  const k = a?.keyframes.find((x) => x.id === keyframeId);
  if (!layer || !a || !k || !Number.isFinite(localTime)) return;
  k.time = localFrame(p, layer, layer.start + localTime);
  tidyKeyframes(a, p.fps, k.id);
}

export function moveKeyframesAt(p: Project, compId: ID, id: ID, fromLocal: number, toLocal: number): void {
  const layer = editable(compOf(p, compId), id);
  if (!layer || !Number.isFinite(fromLocal + toLocal)) return;
  const to = localFrame(p, layer, layer.start + toLocal);
  forEachAnimatable(layer, (a) => {
    const k = a.keyframes[findKeyframeAt(a, fromLocal, p.fps)];
    if (!k) return;
    k.time = to;
    tidyKeyframes(a, p.fps, k.id);
  });
}

export function setKeyframeEasing(
  p: Project,
  compId: ID,
  id: ID,
  path: PropertyPath,
  keyframeId: ID,
  easing: Easing,
): void {
  const layer = editable(compOf(p, compId), id);
  const k = layer && getAnimatable(layer, path)?.keyframes.find((x) => x.id === keyframeId);
  if (k) k.easing = cloneJson(easing);
}

export function setSegmentEasing(
  p: Project,
  compId: ID,
  id: ID,
  paths: PropertyPath[],
  time: number,
  easing: Easing,
): void {
  const layer = editable(compOf(p, compId), id);
  if (!layer) return;
  for (const path of paths) {
    const a = getAnimatable(layer, path);
    const k = a?.keyframes[segmentIndexAt(a, time - layer.start)];
    if (k) k.easing = cloneJson(easing);
  }
}

/** Back to a fixed value: that of the first keyframe. */
export function clearKeyframes(p: Project, compId: ID, id: ID, paths: PropertyPath[]): void {
  const layer = editable(compOf(p, compId), id);
  if (!layer) return;
  for (const path of paths) {
    const a = getAnimatable(layer, path);
    const first = a?.keyframes[0];
    if (!a || !first) continue;
    a.value = first.value;
    a.keyframes = [];
  }
}

// ───────────────────────────── Layer fields ─────────────────────────────

/** Structural fields: they change only through the operations that keep the project consistent. */
const PROTECTED = new Set([
  'id', 'type', 'trackId', 'start', 'duration', 'assetId', 'sourceIn', 'sourceOut', 'compId', 'compOffset', 'markers',
]);

export function updateLayer(p: Project, compId: ID, id: ID, patch: Partial<Layer>): void {
  const comp = compOf(p, compId);
  const layer = comp?.layers[id];
  if (!comp || !layer) return;
  const locked = isLayerLocked(comp, layer);
  const fields = cloneJson(patch) as Record<string, unknown>;
  const target = layer as unknown as Record<string, unknown>;
  for (const [key, value] of Object.entries(fields)) {
    if (!(key in target)) continue;
    if (key === 'locked' || key === 'visible' || key === 'name' || key === 'colorTag') target[key] = value;
    else if (locked) continue;
    else if (key === 'reversed') setReversed(p, compId, id, value === true);
    else if (key === 'speed') setSpeed(p, compId, id, value as Speed);
    else if (key === 'parentId') setParent(p, compId, id, value as ID | null);
    else if (key === 'matte') setMatte(p, compId, id, value as Matte | null);
    else if (key === 'transition') setTransition(p, compId, id, value as Transition | null);
    else if (key === 'crop') setCrop(p, compId, id, value as Crop);
    else if (key === 'text') updateTextStyle(p, compId, id, value as Partial<TextStyle>);
    else if (!PROTECTED.has(key)) target[key] = value;
  }
  if ('fadeIn' in fields || 'fadeOut' in fields || 'animations' in fields) fixLengths(layer);
}

export function updateTextStyle(p: Project, compId: ID, id: ID, patch: Partial<TextStyle>): void {
  const layer = editable(compOf(p, compId), id);
  if (layer?.type !== 'text') return;
  const { background, ...rest } = cloneJson(patch);
  Object.assign(layer.text, rest);
  if (background) Object.assign(layer.text.background, background);
}

/** Replaces the drawing in place. Nodes are relative to the layer, which doesn't move. */
export function updateShapePath(p: Project, compId: ID, id: ID, path: VectorPath): void {
  const layer = editable(compOf(p, compId), id);
  if (layer?.type !== 'shape') return;
  const box = pathBounds(path);
  layer.shape.kind = 'path';
  layer.shape.path = cloneJson(path);
  if (layer.shape.width.keyframes.length === 0) layer.shape.width.value = Math.max(1, box.width);
  if (layer.shape.height.keyframes.length === 0) layer.shape.height.value = Math.max(1, box.height);
}

/** Insets, each 0..1, always leaving at least 1% of the picture. */
export function setCrop(p: Project, compId: ID, id: ID, crop: Crop): void {
  const layer = editable(compOf(p, compId), id);
  if (!layer || !('crop' in layer)) return;
  const inset = (v: number, opposite: number) => clamp(Number.isFinite(v) ? v : 0, 0, 0.99 - opposite);
  const left = inset(crop.left, 0);
  const top = inset(crop.top, 0);
  layer.crop = { left, top, right: inset(crop.right, left), bottom: inset(crop.bottom, top) };
}

// ───────────────────────────── Parenting & mattes ─────────────────────────────

const PLACEMENT_KEYS: TransformKey[] = [
  'x', 'y', 'z', 'scaleX', 'scaleY', 'rotation', 'rotationX', 'rotationY', 'anchorX', 'anchorY', 'skewX', 'skewY',
];

function isStill(t: Transform): boolean {
  return PLACEMENT_KEYS.every((key) => t[key].keyframes.length === 0);
}

function isNeutral(t: Transform): boolean {
  return isStill(t) && PLACEMENT_KEYS.every((key) => t[key].value === (key === 'scaleX' || key === 'scaleY' ? 1 : 0));
}

function stillMatrix(t: Transform): Matrix4 {
  const v = neutralTransform();
  for (const key of PLACEMENT_KEYS) v[key] = t[key].value;
  return composeTransform(v);
}

/** Combined transform of `parentId` and its ancestors, or null if any of them moves. */
function stillWorld(comp: Composition, parentId: ID | null): Matrix4 | null {
  let m = identity4();
  const seen = new Set<ID>();
  let id = parentId;
  while (id && !seen.has(id)) {
    seen.add(id);
    const layer: Layer | undefined = comp.layers[id];
    if (!layer) break;
    if (!isStill(layer.transform)) return null;
    m = multiply4(stillMatrix(layer.transform), m);
    id = layer.parentId;
  }
  return m;
}

/**
 * Changes a layer's parent. If neither the layer nor any old or new ancestor
 * has moving position, scale, rotation or anchor, and none is tilted or skewed
 * into a shape that position + rotation + scale can't express, the layer's own
 * values are rewritten so that it doesn't move on screen. Otherwise only the
 * link changes and the layer jumps to where its values now put it.
 */
function relink(comp: Composition, layer: Layer, parentId: ID | null): void {
  const before = stillWorld(comp, layer.parentId);
  const after = stillWorld(comp, parentId);
  layer.parentId = parentId;
  const t = layer.transform;
  if (!before || !after || !isStill(t)) return;
  if (t.rotationX.value !== 0 || t.rotationY.value !== 0 || t.skewX.value !== 0 || t.skewY.value !== 0) return;
  const undo = invert4(after);
  if (!undo) return;
  const m = multiply4(undo, multiply4(before, stillMatrix(t)));
  const at = (i: number) => m[i] ?? 0;
  const [a, c, x] = [at(0), at(1), at(3)];
  const [b, d, y] = [at(4), at(5), at(7)];
  // Out of the picture plane: a tilted ancestor.
  if (Math.abs(at(8)) > 1e-9 || Math.abs(at(9)) > 1e-9) return;
  let scaleX = Math.hypot(a, b);
  if (scaleX < 1e-9) return;
  let scaleY = (a * d - b * c) / scaleX;
  // Sheared: a turned layer in an unevenly scaled one.
  if (Math.abs(a * c + b * d) > 1e-6 * Math.max(1e-6, Math.abs(scaleX * scaleY))) return;
  let rotation = (Math.atan2(b, a) * 180) / Math.PI;
  if (t.scaleX.value < 0) {
    scaleX = -scaleX;
    scaleY = -scaleY;
    rotation += 180;
  }
  // The same angle, on the turn the layer was already on.
  rotation += 360 * Math.round((t.rotation.value - rotation) / 360);
  const tidy = (v: number) => Math.round(v * 1e6) / 1e6 + 0;
  const ax = t.anchorX.value;
  const ay = t.anchorY.value;
  t.x.value = tidy(a * ax + c * ay + x);
  t.y.value = tidy(b * ax + d * ay + y);
  t.z.value = tidy(at(11));
  t.scaleX.value = tidy(scaleX);
  t.scaleY.value = tidy(scaleY);
  t.rotation.value = tidy(rotation);
}

/** True if `id` is `ancestorId` or hangs from it. */
function descendsFrom(comp: Composition, id: ID, ancestorId: ID): boolean {
  const seen = new Set<ID>();
  let current: ID | null = id;
  while (current && !seen.has(current)) {
    if (current === ancestorId) return true;
    seen.add(current);
    current = comp.layers[current]?.parentId ?? null;
  }
  return false;
}

export function setParent(p: Project, compId: ID, id: ID, parentId: ID | null): void {
  const comp = compOf(p, compId);
  const layer = editable(comp, id);
  if (!comp || !layer || layer.type === 'audio' || layer.parentId === parentId) return;
  if (parentId !== null) {
    const parent = comp.layers[parentId];
    if (!parent || parent.type === 'audio' || descendsFrom(comp, parentId, id)) return;
  }
  relink(comp, layer, parentId);
}

/** True if using `sourceId` as the matte of `id` would make a layer cut out itself. */
function matteLoops(comp: Composition, id: ID, sourceId: ID): boolean {
  const seen = new Set<ID>();
  let current: ID | undefined = sourceId;
  while (current && !seen.has(current)) {
    if (current === id) return true;
    seen.add(current);
    current = comp.layers[current]?.matte?.layerId;
  }
  return false;
}

/** Things that act on a picture (effects, masks, a matte) need one to act on. */
const canBeDressed = (layer: Layer) => layer.type === 'adjustment' || isVisual(layer);

/** The source is hidden, since only its shape is wanted, and shown again when nothing uses it any more. */
export function setMatte(p: Project, compId: ID, id: ID, matte: Matte | null): void {
  const comp = compOf(p, compId);
  const layer = editable(comp, id);
  if (!comp || !layer || !canBeDressed(layer)) return;
  const old = layer.matte?.layerId;
  if (matte) {
    const source = comp.layers[matte.layerId];
    if (!source || !isVisual(source) || matteLoops(comp, id, matte.layerId)) return;
    if (old !== matte.layerId) source.visible = false;
    layer.matte = { layerId: matte.layerId, mode: matte.mode };
  } else {
    layer.matte = null;
  }
  if (old && old !== matte?.layerId) releaseMatte(comp, old);
}

// ───────────────────────────── Masks & effects ─────────────────────────────

/** A layer's own size in px at scale 1; an estimate for text, which only the compositor can measure. */
export function layerSize(p: Project, comp: Composition, layer: Layer): { width: number; height: number } {
  switch (layer.type) {
    case 'video':
    case 'image':
      return mediaSize(p.assets[layer.assetId], layer.fit, layer.crop, comp.width, comp.height);
    case 'shape':
      if (layer.shape.path && layer.shape.kind === 'path') return pathSize(layer.shape.path);
      return { width: sampleNumber(layer.shape.width, 0), height: sampleNumber(layer.shape.height, 0) };
    case 'text': {
      const size = sampleNumber(layer.text.fontSize, 0);
      const lines = layer.text.content.split('\n');
      const longest = Math.max(1, ...lines.map((l) => l.length));
      const width = Math.min(layer.text.boxWidth ?? Infinity, longest * size * 0.55);
      return { width, height: lines.length * size * layer.text.lineHeight };
    }
    case 'group': {
      const inner = p.comps[layer.compId];
      return { width: inner?.width ?? comp.width, height: inner?.height ?? comp.height };
    }
    default:
      return { width: comp.width, height: comp.height };
  }
}

export function addMask(p: Project, compId: ID, id: ID, kind: MaskKind, path: VectorPath | null = null): ID {
  const comp = compOf(p, compId);
  const layer = editable(comp, id);
  if (!comp || !layer || !canBeDressed(layer)) return '';
  const mask = createMask(kind, layerSize(p, comp, layer), path);
  layer.masks.push(mask);
  return mask.id;
}

export function updateMask(
  p: Project,
  compId: ID,
  id: ID,
  maskId: ID,
  patch: Partial<Pick<Mask, 'mode' | 'enabled' | 'inverted' | 'path' | 'kind'>>,
): void {
  const mask = editable(compOf(p, compId), id)?.masks.find((m) => m.id === maskId);
  if (!mask) return;
  const { mode, enabled, inverted, path, kind } = cloneJson(patch);
  if (mode !== undefined) mask.mode = mode;
  if (enabled !== undefined) mask.enabled = enabled;
  if (inverted !== undefined) mask.inverted = inverted;
  if (path !== undefined) mask.path = path;
  if (kind !== undefined) mask.kind = kind;
  if (mask.kind === 'path' && !mask.path) mask.path = { nodes: [], closed: true };
}

export function removeMask(p: Project, compId: ID, id: ID, maskId: ID): void {
  const layer = editable(compOf(p, compId), id);
  if (layer?.masks.some((m) => m.id === maskId)) layer.masks = layer.masks.filter((m) => m.id !== maskId);
}

export function addEffect(p: Project, compId: ID, id: ID, type: EffectType, preset: string | null = null): ID {
  const layer = editable(compOf(p, compId), id);
  if (!layer || !canBeDressed(layer)) return '';
  const effect = createEffect(type, preset);
  scaleEffect(effect, canvasFactor(p));
  layer.effects.push(effect);
  return effect.id;
}

/**
 * Puts effects onto a layer as one edit: in the place of the ones in `replace`,
 * or after those it has. Values in px are meant for 1080p. Returns the new ids.
 */
export function applyEffects(p: Project, compId: ID, id: ID, steps: readonly EffectStep[], replace: readonly ID[] = []): ID[] {
  const layer = editable(compOf(p, compId), id);
  if (!layer || !canBeDressed(layer)) return [];
  const made = steps.map(effectFrom);
  for (const effect of made) scaleEffect(effect, canvasFactor(p));
  const at = layer.effects.findIndex((e) => replace.includes(e.id));
  const kept = layer.effects.filter((e) => !replace.includes(e.id));
  kept.splice(at < 0 ? kept.length : at, 0, ...made);
  layer.effects = kept;
  return made.map((e) => e.id);
}

export function updateEffect(
  p: Project,
  compId: ID,
  id: ID,
  effectId: ID,
  patch: Partial<{ enabled: boolean; preset: string | null }>,
): void {
  const effect = editable(compOf(p, compId), id)?.effects.find((e) => e.id === effectId);
  if (!effect) return;
  if (patch.enabled !== undefined) effect.enabled = patch.enabled;
  if (patch.preset !== undefined) effect.preset = patch.preset;
}

export function removeEffect(p: Project, compId: ID, id: ID, effectId: ID): void {
  const layer = editable(compOf(p, compId), id);
  if (layer?.effects.some((e) => e.id === effectId)) layer.effects = layer.effects.filter((e) => e.id !== effectId);
}

export function moveEffect(p: Project, compId: ID, id: ID, effectId: ID, toIndex: number): void {
  const layer = editable(compOf(p, compId), id);
  const from = layer?.effects.findIndex((e) => e.id === effectId) ?? -1;
  if (!layer || from < 0 || !Number.isFinite(toIndex)) return;
  const order = [...layer.effects];
  const [moved] = order.splice(from, 1);
  if (!moved) return;
  order.splice(clamp(Math.round(toIndex), 0, order.length), 0, moved);
  layer.effects = order;
}

// ───────────────────────────── Copying a look ─────────────────────────────

/** Equal apart from ids, which are new in every copy. */
function sameLook(a: unknown, b: unknown): boolean {
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return Object.is(a, b);
  const x = a as Record<string, unknown>;
  const y = b as Record<string, unknown>;
  const keys = Object.keys(x);
  return keys.length === Object.keys(y).length && keys.every((k) => k in y && (k === 'id' || sameLook(x[k], y[k])));
}

/** Makes `target[key]` look like `wanted`. If it already does, nothing changes, not even ids. */
function wear<T extends object, K extends keyof T>(target: T, key: K, wanted: T[K]): void {
  if (!sameLook(target[key], wanted)) target[key] = wanted;
}

function canHavePart(layer: Layer, part: StylePart): boolean {
  switch (part) {
    case 'fill':
    case 'stroke':
      return layer.type === 'shape';
    case 'text':
      return layer.type === 'text';
    case 'transform':
      return layer.type !== 'audio';
    default:
      return canBeDressed(layer);
  }
}

/**
 * A look that isn't tied to a project: a copy of the layer as it would be at
 * 1080p, with an id of its own so that it is never taken for the original. Save
 * presets with this.
 */
export function presetFrom(p: Project, layer: Layer): Layer {
  const copy = cloneLayer(layer);
  scaleLayer(copy, 1 / canvasFactor(p));
  return copy;
}

/**
 * Gives layers parts of the look of `from`, keyframes included. A part that
 * `from` or a target can't have is skipped; one that `from` could have but
 * doesn't (no effects, no animation) is cleared on the target.
 *
 * `source` is the project `from` was taken from, whose resolution tells how
 * much to scale its pixels. null = a preset, which is meant for 1080p.
 */
export function pasteStyle(
  p: Project,
  compId: ID,
  ids: ID[],
  from: Layer,
  parts: StylePart[],
  source: Project | null = p,
): void {
  const comp = compOf(p, compId);
  const root = p.comps[p.rootCompId];
  if (!comp || !root) return;
  const sourceRoot = source?.comps[source.rootCompId];
  const factor = sourceRoot ? shortSide(root) / shortSide(sourceRoot) : canvasFactor(p);
  const home = source ? Object.values(source.comps).find((c) => c.layers[from.id]) : undefined;
  const look = cloneJson(from);
  const nominal = { ...comp, width: comp.width / factor, height: comp.height / factor };
  const size = layerSize(home && source ? source : p, home ?? nominal, look);
  scaleLayer(look, factor);

  for (const id of new Set(ids)) {
    const layer = editable(comp, id);
    if (!layer) continue;
    // Every target gets objects and ids of its own.
    const copy = cloneLayer(look);
    forEachAnimatable(copy, (a) => tidyKeyframes(a, p.fps));
    const has = (part: StylePart) => parts.includes(part) && canHavePart(copy, part) && canHavePart(layer, part);

    if (copy.type === 'shape' && layer.type === 'shape') {
      if (has('fill')) wear(layer, 'fill', copy.fill);
      if (has('stroke')) wear(layer, 'stroke', copy.stroke);
    }
    if (copy.type === 'text' && layer.type === 'text' && has('text')) {
      wear(layer, 'text', { ...copy.text, content: layer.text.content });
    }
    if (has('transform')) for (const key of PLACEMENT_KEYS) wear(layer.transform, key, copy.transform[key]);
    if (has('blending')) {
      wear(layer.transform, 'opacity', copy.transform.opacity);
      layer.blendMode = copy.blendMode;
    }
    if (has('effects')) wear(layer, 'effects', copy.effects);
    if (has('masks')) {
      // After the text part, because a new font size changes what the masks have to fit.
      const own = layerSize(p, comp, layer);
      const ratio = (to: number, old: number) => (to > 0 && old > 0 ? to / (old * factor) : 1);
      const [x, y] = [ratio(own.width, size.width), ratio(own.height, size.height)];
      if (x !== 1 || y !== 1) for (const mask of copy.masks) scaleMask(mask, x, y);
      wear(layer, 'masks', copy.masks);
    }
    if (has('animations')) {
      layer.animations = copy.animations;
      fixLengths(layer);
    }
  }
}

// ───────────────────────────── Groups ─────────────────────────────

/**
 * Pre-composes layers. A layer's matte source always comes along.
 *
 * The group goes on the topmost member's track, or on a new one right above if
 * something is in the way. Exception: when a member comes from the magnetic
 * storyline, the group takes that member's slot, because taking the clip out
 * would pull every later clip forward.
 *
 * Parents outside: if all members hang from the same one, the group hangs from
 * it instead, which looks the same. Else the members are unlinked in place.
 */
export function groupLayers(
  p: Project,
  compId: ID,
  ids: ID[],
  opts: { mask?: boolean; name?: string } = {},
): ID | null {
  const comp = compOf(p, compId);
  if (!comp) return null;
  const members = new Set<ID>();
  const include = (id: ID) => {
    const layer = comp.layers[id];
    if (!layer || members.has(id)) return;
    members.add(id);
    if (layer.matte) include(layer.matte.layerId);
  };
  for (const id of ids) if (editable(comp, id)) include(id);
  // Bottom to top.
  const list = layerStack(comp).map((row) => row.layer).filter((l) => members.has(l.id)).reverse();
  const visuals = list.filter((l) => l.type !== 'audio');
  const top = visuals[visuals.length - 1];
  if (!top) return null;

  const start = Math.min(...list.map((l) => l.start));
  const duration = Math.max(...list.map(layerEnd)) - start;
  const primary = primaryTrack(comp);
  const fromStoryline = primary !== null && list.some((l) => l.trackId === primary.id);

  const roots = visuals.filter((l) => l.parentId === null || !members.has(l.parentId));
  const shared = roots[0]?.parentId ?? null;
  const keepParent = shared !== null && roots.every((l) => l.parentId === shared);
  for (const l of roots) {
    if (keepParent) l.parentId = null;
    else if (l.parentId) relink(comp, l, null);
  }
  for (const l of Object.values(comp.layers)) {
    if (members.has(l.id)) continue;
    if (l.parentId && members.has(l.parentId)) relink(comp, l, null);
    if (l.matte && members.has(l.matte.layerId)) l.matte = null;
  }

  const name = opts.name ?? uniqueName(comp, opts.mask ? 'Mask group' : 'Group');
  const inner = createComposition({ name, width: comp.width, height: comp.height });
  const targetTrackId = top.trackId;
  for (const track of comp.tracks) {
    const own = list.filter((l) => l.trackId === track.id);
    if (own.length === 0) continue;
    const row = createTrack(track.kind === 'audio' ? 'audio' : 'visual');
    row.hidden = track.hidden;
    row.muted = track.muted || (track.kind === 'primary' && p.primaryMuted);
    inner.tracks.push(row);
    for (const l of own) inner.layers[l.id] = { ...cloneJson(l), trackId: row.id, start: l.start - start };
  }

  if (opts.mask) {
    const sourceId = [...visuals].reverse().find(isVisual)?.id;
    const source = sourceId ? inner.layers[sourceId] : undefined;
    for (const l of Object.values(inner.layers)) {
      if (!source || l.id === source.id || l.matte || !canBeDressed(l) || matteLoops(inner, l.id, source.id)) continue;
      l.matte = { layerId: source.id, mode: 'alpha' };
      source.visible = false;
    }
  }

  p.comps[inner.id] = inner;
  const created = createGroupLayer(inner.id, duration, name);
  created.start = start;
  created.parentId = keepParent ? shared : null;
  comp.layers[created.id] = created;
  const group = comp.layers[created.id] as Layer;

  withStoryline(
    p,
    comp,
    [group.id],
    () => {
      const slot = primary ? layersOnTrack(comp, primary.id).findIndex((l) => members.has(l.id)) : -1;
      for (const id of members) delete comp.layers[id];
      if (primary && p.magnetic && fromStoryline) {
        const clips = layersOnTrack(comp, primary.id);
        clips.splice(slot, 0, group);
        arrange(clips, primary.id);
      } else if (isFree(comp, targetTrackId, start, duration, group.id)) {
        group.trackId = targetTrackId;
      } else {
        group.trackId = insertTrack(comp, 'visual', trackIndex(comp, targetTrackId) + 1).id;
      }
    },
    p.magnetic,
  );
  const placedInner = p.comps[inner.id];
  if (placedInner) tidyComp(p, placedInner);
  finish(p, comp);
  return group.id;
}

/**
 * Puts a group's contents back. What is kept: times (cut to the part the group
 * showed), order, its transform (through a null layer, if it has one), opacity,
 * blend mode, effects and matte (each handed to every layer), parent. What
 * can't be: masks and clip animations of a group with several layers, since
 * those act on the combined picture. A camera inside stays, hidden, because out
 * here it would film everything else too.
 */
export function ungroupLayer(p: Project, compId: ID, id: ID): ID[] {
  const comp = compOf(p, compId);
  const group = editable(comp, id);
  const inner = group?.type === 'group' ? p.comps[group.compId] : undefined;
  const track = comp && group ? trackOf(comp, group) : null;
  if (!comp || group?.type !== 'group' || !inner || !track) return [];
  const from = group.compOffset;
  const to = from + group.duration;

  const rows: { track: Track; layers: Layer[] }[] = [];
  for (const row of inner.tracks) {
    const layers: Layer[] = [];
    for (const child of cloneJson(layersOnTrack(inner, row.id))) {
      const a = Math.max(0, from - child.start);
      const b = Math.min(child.duration, to - child.start);
      if (b - a < 0.5 / p.fps) continue;
      const childStart = group.start + child.start + a - from;
      if (a > TIME_EPS || b < child.duration - TIME_EPS) {
        recut(child, a, b);
        shiftKeyframes(child, -a);
        setMarkers(child, child.markers.map((m) => m - a), p.fps);
      }
      child.start = childStart;
      if (child.type === 'camera') child.visible = false;
      layers.push(child);
    }
    if (layers.length > 0) rows.push({ track: { ...row }, layers });
  }

  const children = rows.flatMap((r) => r.layers);
  const kept = new Set(children.map((c) => c.id));
  const visuals = children.filter(isVisual);
  const only = visuals.length === 1 ? visuals[0] : undefined;

  let parentId = group.parentId;
  let carrier: Layer | null = null;
  if (!isNeutral(group.transform) && children.some((c) => c.type !== 'audio')) {
    carrier = createSpecialLayer('null', group.duration);
    carrier.name = uniqueName(comp, `${group.name} controls`);
    carrier.start = group.start;
    carrier.transform = cloneJson(group.transform);
    carrier.transform.opacity = { value: 1, keyframes: [] };
    carrier.parentId = group.parentId;
    parentId = carrier.id;
  }
  for (const child of children) {
    if (child.type !== 'audio' && !(child.parentId && kept.has(child.parentId))) child.parentId = parentId;
    if (child.matte && !kept.has(child.matte.layerId)) child.matte = null;
    if (!group.visible) child.visible = false;
  }
  for (const child of visuals) dressLike(child, group, child === only);

  const index = trackIndex(comp, track.id);
  const transition = cloneJson(group.transition);
  for (const l of Object.values(comp.layers)) {
    if (l.parentId === id) l.parentId = parentId;
    if (l.matte?.layerId !== id) continue;
    if (only) l.matte.layerId = only.id;
    else l.matte = null;
  }
  delete comp.layers[id];

  // The group's own place goes to its bottom row. The storyline takes only real clips,
  // and only if no adjustment layer has to stay below them.
  const isRowOfClips = (r: (typeof rows)[number]) => r.track.kind !== 'audio' && r.layers.every(fitsStoryline);
  const bottom = rows.findIndex(track.kind === 'primary' ? isRowOfClips : (r) => r.track.kind !== 'audio');
  const buried = rows.slice(0, Math.max(0, bottom)).some((r) => r.layers.some((l) => l.type === 'adjustment'));
  let above = index + 1;
  rows.forEach((row, i) => {
    let destination: Track;
    if (i === bottom && !buried) {
      destination = track;
      for (const l of row.layers) {
        if (row.track.hidden) l.visible = false;
        if (row.track.muted && isTimed(l)) l.muted = true;
      }
      const last = row.layers[row.layers.length - 1];
      if (last && transition) last.transition = transition;
    } else {
      const audio = row.track.kind === 'audio';
      destination = audio ? addTrackOnTop(comp, 'audio') : insertTrack(comp, 'visual', above);
      if (!audio || trackIndex(comp, destination.id) <= above) above += 1;
      destination.hidden = row.track.hidden;
      destination.muted = row.track.muted;
    }
    for (const l of row.layers) {
      l.trackId = destination.id;
      comp.layers[l.id] = l;
    }
  });
  if (carrier) {
    carrier.trackId = insertTrack(comp, 'visual', above).id;
    comp.layers[carrier.id] = carrier;
  }
  // Holes among the contents close up now, taking what lies over them along.
  withStoryline(p, comp, [], () => undefined, p.magnetic);
  finish(p, comp);
  return children.map((c) => c.id);
}

/** Hands a group's own look down to one of its layers. */
function dressLike(child: Layer, group: GroupLayer, alone: boolean): void {
  const delta = group.start - child.start;
  const moved = <T extends Effect | Mask>(item: T, prefix: string): T => {
    const copy = { ...cloneJson(item), id: createId(prefix) };
    for (const a of partsOf(copy)) {
      for (const k of a.keyframes) {
        k.id = createId('kf');
        k.time += delta;
      }
    }
    return copy;
  };
  const own = child.transform.opacity;
  const theirs = group.transform.opacity;
  if (theirs.keyframes.length === 0) {
    own.value *= theirs.value;
    for (const k of own.keyframes) k.value *= theirs.value;
  } else if (own.keyframes.length === 0) {
    const factor = own.value;
    own.value = theirs.value * factor;
    own.keyframes = cloneJson(theirs.keyframes).map((k) => ({
      ...k,
      id: createId('kf'),
      time: k.time + delta,
      value: k.value * factor,
    }));
  }
  if (group.blendMode !== 'normal' && child.blendMode === 'normal') child.blendMode = group.blendMode;
  child.effects.push(...group.effects.map((e) => moved(e, 'fx')));
  if (group.matte && !child.matte) child.matte = cloneJson(group.matte);
  if (!alone) return;
  if (isNeutral(child.transform)) child.masks.push(...group.masks.map((m) => moved(m, 'mask')));
  if (!child.animations.in && !child.animations.out && !child.animations.combo) {
    child.animations = cloneJson(group.animations);
  }
}

/** The composition to go back to when leaving `compId`. */
export function parentCompId(p: Project, compId: ID): ID {
  return groupOf(p, compId)?.comp.id ?? p.rootCompId;
}

export function hasKeyframe(layer: Layer, path: PropertyPath, keyframeId: ID): boolean {
  return getAnimatable(layer, path)?.keyframes.some((k) => k.id === keyframeId) ?? false;
}

/**
 * Re-establishes the rules at the top of this file. For projects that come from
 * a file; `validateProject` has made sure that every field has the right type.
 */
export function repairProject(p: Project): void {
  // A composition may be shown by one group only, and never by one inside itself.
  const used = new Set<ID>();
  const visit = (compId: ID, open: ID[]) => {
    used.add(compId);
    for (const layer of Object.values(p.comps[compId]?.layers ?? {})) {
      if (layer.type !== 'group') continue;
      if (!p.comps[layer.compId] || open.includes(layer.compId)) {
        delete p.comps[compId]?.layers[layer.id];
        continue;
      }
      if (used.has(layer.compId)) layer.compId = copyComp(p, layer.compId) ?? layer.compId;
      visit(layer.compId, [...open, layer.compId]);
    }
  };
  visit(p.rootCompId, [p.rootCompId]);
  collectComps(p);

  for (const comp of Object.values(p.comps)) {
    const isRoot = comp.id === p.rootCompId;
    const main = isRoot ? (primaryTrack(comp) ?? createTrack('primary')) : null;
    const rest = comp.tracks.filter((t) => t !== main);
    for (const t of rest) if (t.kind === 'primary') t.kind = 'visual';
    comp.tracks = main ? [main, ...rest] : rest;

    for (const layer of Object.values(comp.layers)) {
      const track = trackOf(comp, layer);
      const misplaced =
        !track || !trackAccepts(track, layer) || (track.kind === 'primary' && !fitsStoryline(layer));
      if (misplaced) layer.trackId = addTrackOnTop(comp, kindFor(layer)).id;
      const parent = layer.parentId ? comp.layers[layer.parentId] : undefined;
      if (!parent || parent.type === 'audio' || descendsFrom(comp, parent.id, layer.id)) layer.parentId = null;
      const source = layer.matte ? comp.layers[layer.matte.layerId] : undefined;
      if (!source || !isVisual(source) || matteLoops(comp, layer.id, source.id)) layer.matte = null;
      setMarkers(layer, [...layer.markers], p.fps);
      forEachAnimatable(layer, (a) => tidyKeyframes(a, p.fps));
    }
    for (const track of [...comp.tracks]) {
      if (isMagneticTrack(p, track)) {
        arrange(layersOnTrack(comp, track.id), track.id);
        continue;
      }
      let end = 0;
      for (const layer of layersOnTrack(comp, track.id)) {
        if (layer.start >= end - TIME_EPS) end = layerEnd(layer);
        else separate(comp, [layer.id]);
      }
    }
    finish(p, comp);
  }
}
