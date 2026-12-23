/** Read helpers over a project. Pure; they never change what they are given. */
import type { LayerRow, ProjectState } from './storeTypes';
import type { Composition, ID, Layer, Project, Track } from './types';

/** Slack for comparing times that were computed along different routes. */
export const TIME_EPS = 1e-6;

export function snapToFrame(time: number, fps: number): number {
  'worklet';
  return Math.round(time * fps) / fps;
}

export function layerEnd(layer: Layer): number {
  return layer.start + layer.duration;
}

export function activeComp(s: ProjectState): Composition | null {
  if (!s.project || !s.activeCompId) return null;
  return s.project.comps[s.activeCompId] ?? null;
}

/** End of the last layer in a composition, seconds. */
export function compDuration(comp: Composition): number {
  let end = 0;
  for (const layer of Object.values(comp.layers)) end = Math.max(end, layerEnd(layer));
  return end;
}

function byStart(a: Layer, b: Layer): number {
  return a.start - b.start || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

/** Clips of one track, sorted by start. */
export function layersOnTrack(comp: Composition, trackId: ID): Layer[] {
  return Object.values(comp.layers)
    .filter((l) => l.trackId === trackId)
    .sort(byStart);
}

/**
 * One row per layer, TOP row first. Layers that share a track can't overlap in
 * time, so their order is only a matter of taste: later clips are listed higher,
 * the way a split or a new layer ends up above the one before it.
 */
export function layerStack(comp: Composition): LayerRow[] {
  const index = new Map(comp.tracks.map((t, i) => [t.id, i]));
  return Object.values(comp.layers)
    .map((layer) => ({ layer, trackIndex: index.get(layer.trackId) ?? -1 }))
    .sort((a, b) => b.trackIndex - a.trackIndex || byStart(b.layer, a.layer));
}

/** The clip of a track that is playing at `time`. A cut belongs to the clip that starts there. */
export function layerAt(comp: Composition, trackId: ID, time: number): Layer | null {
  for (const layer of Object.values(comp.layers)) {
    if (layer.trackId === trackId && time >= layer.start - TIME_EPS && time < layerEnd(layer) - TIME_EPS) return layer;
  }
  return null;
}

export function trackOf(comp: Composition, layer: Layer): Track | null {
  return comp.tracks.find((t) => t.id === layer.trackId) ?? null;
}

/** The main storyline. Only the root composition has one. */
export function primaryTrack(comp: Composition): Track | null {
  return comp.tracks.find((t) => t.kind === 'primary') ?? null;
}

/** True for the track whose clips close up by themselves. */
export function isMagneticTrack(project: Project, track: Track | null | undefined): boolean {
  return project.magnetic && track?.kind === 'primary';
}

/** Locked through its own lock or its track's. */
export function isLayerLocked(comp: Composition, layer: Layer): boolean {
  return layer.locked || (trackOf(comp, layer)?.locked ?? false);
}

/** The clip a transition on `layer` leads into: the next one on its track, if the two touch. */
export function nextClip(comp: Composition, layer: Layer, fps: number): Layer | null {
  const clips = layersOnTrack(comp, layer.trackId);
  const next = clips[clips.findIndex((l) => l.id === layer.id) + 1];
  return next && Math.abs(next.start - layerEnd(layer)) < 0.75 / fps ? next : null;
}

/** The group layer that shows `compId`, and the composition it sits in. */
export function groupOf(project: Project, compId: ID): { comp: Composition; layer: Layer } | null {
  for (const comp of Object.values(project.comps)) {
    for (const layer of Object.values(comp.layers)) {
      if (layer.type === 'group' && layer.compId === compId) return { comp, layer };
    }
  }
  return null;
}
