/** Shared by the engine's tests. Not imported by the app. */
import { compileScene, isVisual } from './compileScene';
import { evaluateScene } from './evaluate';
import { cloneJson, createProject } from './factories';
import { forEachAnimatable } from './propertyPath';
import { TIME_EPS, layerEnd, layersOnTrack, nextClip, primaryTrack } from './selectors';
import * as ops from './timelineOps';
import { retimedDuration } from './timeMap';
import type { Composition, ID, Layer, LayerOf, LayerType, MediaAsset, Project } from './types';

export const FPS = 30;
export const F = 1 / FPS;

export function asset(kind: MediaAsset['kind'], duration = 10, extra: Partial<MediaAsset> = {}): MediaAsset {
  const id = extra.id ?? `${kind}-${duration}`;
  return {
    id, kind, name: `${kind}.file`, uri: `file:///${id}`, width: kind === 'audio' ? 0 : 1920,
    height: kind === 'audio' ? 0 : 1080, duration: kind === 'image' ? 0 : duration, hasAudio: kind !== 'image',
    rotation: 0, beats: null, ...extra,
  };
}

/** A project with some media: v10, v4 (video), a20 (audio), img. */
export function project(): Project {
  const p = createProject({ name: 'Test', fps: FPS });
  for (const a of [
    asset('video', 10, { id: 'v10', beats: [0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4] }),
    asset('video', 4, { id: 'v4' }),
    asset('audio', 20, { id: 'a20', beats: [1, 2, 3, 4, 5, 6] }),
    asset('image', 0, { id: 'img' }),
  ]) {
    p.assets[a.id] = a;
  }
  return p;
}

export const rootOf = (p: Project): Composition => p.comps[p.rootCompId] as Composition;
export const primaryOf = (p: Project) => layersOnTrack(rootOf(p), primaryTrack(rootOf(p))?.id ?? '');

export function get(p: Project, id: ID, compId = p.rootCompId): Layer {
  const layer = p.comps[compId]?.layers[id];
  if (!layer) throw new Error(`no layer ${id}`);
  return layer;
}
export function getAs<T extends LayerType>(p: Project, id: ID, type: T): LayerOf<T> {
  const layer = get(p, id);
  if (layer.type !== type) throw new Error(`${id} is ${layer.type}`);
  return layer as LayerOf<T>;
}

/** Adds media to the storyline (or elsewhere) and returns the layer's id. */
export function addMedia(p: Project, assetId: ID, opts: Parameters<typeof ops.addLayer>[3] = { target: 'primary' }): ID {
  const layer = ops.createMediaLayer(p, assetId, opts.target);
  if (!layer) throw new Error(`no asset ${assetId}`);
  return ops.addLayer(p, p.rootCompId, layer, opts);
}

/** [start, end] of layers, rounded for comparing. */
export function spans(layers: Layer[]): [number, number][] {
  const r = (v: number) => Math.round(v * 1e4) / 1e4;
  return layers.map((l) => [r(l.start), r(layerEnd(l))]);
}

/** Repeatable random numbers 0..1. */
export function random(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * What a frame looks like, without ids: enough to tell two pictures apart. The
 * copy matters: compileScene caches by identity, and tests edit in place.
 */
export function look(p: Project, time: number, compId = p.rootCompId) {
  return evaluateScene(compileScene(cloneJson(p)), compId, time, null).map((d) => ({
    type: d.layer.type,
    matrix: d.matrix,
    size: [d.width, d.height],
    opacity: d.opacity,
    sourceTime: d.sourceTime,
    values: d.values,
    effects: d.effects.map((e) => ({ type: e.type, params: e.params })),
    masks: d.masks.map(({ id: _id, ...m }) => m),
  }));
}

/** Largest difference between any two numbers at the same place; Infinity if the shapes differ. */
export function difference(a: unknown, b: unknown): number {
  if (typeof a === 'number' && typeof b === 'number') return Math.abs(a - b);
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return a === b ? 0 : Infinity;
  const x = a as Record<string, unknown>;
  const y = b as Record<string, unknown>;
  if (Object.keys(x).length !== Object.keys(y).length) return Infinity;
  return Object.keys(x).reduce((worst, k) => Math.max(worst, k in y ? difference(x[k], y[k]) : Infinity), 0);
}

function loops(start: ID, next: (id: ID) => ID | null | undefined): boolean {
  const seen = new Set<ID>();
  let id: ID | null | undefined = start;
  while (id) {
    if (seen.has(id)) return true;
    seen.add(id);
    id = next(id);
  }
  return false;
}

/** Every rule that must hold after any edit. Returns what is broken. */
export function problems(p: Project): string[] {
  const bad: string[] = [];
  const near = (a: number, b: number, eps = 1e-5) => Math.abs(a - b) <= eps;
  if (difference(JSON.parse(JSON.stringify(p)), p) !== 0) bad.push('not plain JSON');
  const root = p.comps[p.rootCompId];
  if (!root) return ['no root'];
  if (root.tracks[0]?.kind !== 'primary') bad.push('no primary track at the bottom');

  const ids = new Set<ID>();
  const shown = new Map<ID, number>();
  const once = (id: ID, what: string) => {
    if (ids.has(id)) bad.push(`${what} id ${id} used twice`);
    ids.add(id);
  };
  for (const [compId, comp] of Object.entries(p.comps)) {
    if (comp.id !== compId) bad.push('comp key');
    once(comp.id, 'comp');
    if (comp.tracks.filter((t) => t.kind === 'primary').length !== (comp === root ? 1 : 0)) bad.push('primary count');
    for (const t of comp.tracks) {
      once(t.id, 'track');
      const clips = layersOnTrack(comp, t.id);
      if (clips.length === 0 && t.kind !== 'primary') bad.push(`empty track in ${comp.name}`);
      let end = 0;
      for (const l of clips) {
        if (l.start < end - 1e-5) bad.push(`overlap at ${l.start} (${end}) on a ${t.kind} track`);
        if (t.kind === 'primary' && p.magnetic && !near(l.start, end)) bad.push(`gap at ${end}..${l.start}`);
        end = layerEnd(l);
      }
    }
    for (const [key, l] of Object.entries(comp.layers)) {
      if (key !== l.id) bad.push('layer key');
      once(l.id, 'layer');
      const track = comp.tracks.find((t) => t.id === l.trackId);
      if (!track) bad.push(`${l.name} has no track`);
      else if ((track.kind === 'audio') !== (l.type === 'audio')) bad.push(`${l.type} on a ${track.kind} track`);
      if (!(l.duration > 0) || !Number.isFinite(l.duration)) bad.push(`${l.name} lasts ${l.duration}`);
      if (!(l.start >= 0)) bad.push(`${l.name} starts at ${l.start}`);
      if (l.parentId && !comp.layers[l.parentId]) bad.push('parent is gone');
      if (loops(l.id, (id) => comp.layers[id]?.parentId)) bad.push('parent loop');
      if (l.matte && !comp.layers[l.matte.layerId]) bad.push('matte is gone');
      if (loops(l.id, (id) => comp.layers[id]?.matte?.layerId)) bad.push('matte loop');
      if (l.type === 'group') {
        if (!p.comps[l.compId]) bad.push('group without a comp');
        shown.set(l.compId, (shown.get(l.compId) ?? 0) + 1);
        if (l.compOffset < 0) bad.push('compOffset');
      }
      if (l.type === 'video' || l.type === 'audio') {
        const length = p.assets[l.assetId]?.duration ?? 0;
        if (!near(l.duration, retimedDuration(l.sourceOut - l.sourceIn, l.speed))) {
          bad.push(`duration ${l.duration} is not ${retimedDuration(l.sourceOut - l.sourceIn, l.speed)}`);
        }
        if (l.sourceIn < -TIME_EPS || l.sourceOut > length + 1e-5) bad.push(`source ${l.sourceIn}..${l.sourceOut} of ${length}`);
        if (l.speed.mode === 'curve') {
          const pts = l.speed.points;
          if (pts[0]?.x !== 0 || pts.at(-1)?.x !== 1) bad.push('speed curve ends');
          if (pts.some((pt, i) => i > 0 && pt.x <= (pts[i - 1]?.x ?? 0))) bad.push('speed curve order');
        }
      }
      if (l.transition) {
        const next = nextClip(comp, l, p.fps);
        if (!next || !isVisual(next)) bad.push('transition into nothing');
        else if (l.transition.duration > Math.min(l.duration, next.duration) + 1e-5) bad.push('transition too long');
      }
      l.markers.forEach((m, i) => {
        if (m < 0 || m > l.duration + 1e-5 || (i > 0 && m <= (l.markers[i - 1] as number))) bad.push(`marker ${m}`);
      });
      const inner = new Set<ID>();
      for (const item of [...l.effects, ...l.masks]) {
        if (inner.has(item.id)) bad.push('effect or mask id');
        inner.add(item.id);
      }
      forEachAnimatable(l, (a) => {
        a.keyframes.forEach((k, i) => {
          const before = a.keyframes[i - 1];
          if (!Number.isFinite(k.time)) bad.push('keyframe time');
          if (typeof k.value === 'number' && !Number.isFinite(k.value)) bad.push('keyframe value');
          if (before && k.time - before.time < 0.49 / p.fps) bad.push(`keyframes at ${before.time} and ${k.time}`);
        });
      });
    }
  }
  for (const id of Object.keys(p.comps)) {
    const n = shown.get(id) ?? 0;
    if (id !== p.rootCompId && n !== 1) bad.push(`comp shown ${n} times`);
  }
  return bad;
}
