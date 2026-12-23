/**
 * Project → Scene: the form the UI and export runtimes evaluate.
 *
 * Runs on the JS thread after every committed change, so it is NOT a worklet
 * and may keep caches. Unchanged compositions come back as the SAME object:
 * worklets clones by identity, so only what changed is copied to the UI thread.
 */
import type { Composition, ID, Layer, Project, Scene, SceneComp, Track } from './types';

type CompMemo = {
  id: ID;
  tracks: Track[];
  width: number;
  height: number;
  background: string;
  fps: number;
  cut: string;
  value: SceneComp;
};

/** Keyed on `Composition.layers`, which survives renames and other changes that don't matter here. */
const compMemo = new WeakMap<Record<ID, Layer>, CompMemo>();
/** Copies of layers that are locked through their track. */
const lockedMemo = new WeakMap<Layer, Layer>();
let previous: Scene | null = null;

function lockedCopy(layer: Layer): Layer {
  if (layer.locked) return layer;
  let copy = lockedMemo.get(layer);
  if (!copy) {
    copy = { ...layer, locked: true };
    lockedMemo.set(layer, copy);
  }
  return copy;
}

/** Layers that put pixels on screen themselves and can therefore cross over in a transition. */
export function isVisual(layer: Layer): boolean {
  return layer.type !== 'audio' && layer.type !== 'null' && layer.type !== 'camera' && layer.type !== 'adjustment';
}

/**
 * Length a transition really gets: never longer than either clip, so two
 * transitions on one clip can't overlap. 0 = the clips don't touch.
 */
export function effectiveTransition(from: Layer, to: Layer, fps: number): number {
  if (!from.transition || !isVisual(from) || !isVisual(to)) return 0;
  const gap = to.start - (from.start + from.duration);
  if (Math.abs(gap) > 1 / fps + 1e-6) return 0;
  return Math.max(0, Math.min(from.transition.duration, from.duration, to.duration));
}

function compileComp(comp: Composition, fps: number, cutGroups: ReadonlySet<ID> | undefined): SceneComp {
  const cut = cutGroups ? [...cutGroups].sort().join() : '';
  const memo = compMemo.get(comp.layers);
  if (
    memo &&
    memo.id === comp.id &&
    memo.tracks === comp.tracks &&
    memo.width === comp.width &&
    memo.height === comp.height &&
    memo.background === comp.background &&
    memo.fps === fps &&
    memo.cut === cut
  ) {
    return memo.value;
  }

  const rows = new Map<ID, Layer[]>();
  for (const track of comp.tracks) rows.set(track.id, []);
  const stray: Layer[] = [];
  const ranges: SceneComp['ranges'] = {};
  let end = 0;
  for (const layer of Object.values(comp.layers)) {
    (rows.get(layer.trackId) ?? stray).push(layer);
    ranges[layer.id] = { start: layer.start, end: layer.start + layer.duration };
    end = Math.max(end, layer.start + layer.duration);
  }

  const order: ID[] = [];
  const shown: Record<ID, Layer> = {};
  let sameAsInput = true;

  const addRow = (row: Layer[], hidden: boolean, locked: boolean) => {
    row.sort((a, b) => a.start - b.start || (a.id < b.id ? -1 : 1));
    let last: Layer | null = null;
    for (const layer of row) {
      if (hidden || !layer.visible || cutGroups?.has(layer.id)) {
        sameAsInput = false;
        continue;
      }
      const copy = locked ? lockedCopy(layer) : layer;
      if (copy !== layer) sameAsInput = false;
      shown[layer.id] = copy;
      if (layer.type === 'audio' || layer.type === 'null') continue;
      order.push(layer.id);
      if (!isVisual(layer)) continue;
      const overlap = last ? effectiveTransition(last, layer, fps) : 0;
      if (last && overlap > 0) {
        ranges[last.id]!.end += overlap / 2;
        ranges[layer.id]!.start -= overlap / 2;
      }
      last = layer;
    }
  };
  for (const track of comp.tracks) addRow(rows.get(track.id) ?? [], track.hidden, track.locked);
  // A layer whose track is gone would otherwise vanish without a trace.
  addRow(stray, false, false);

  const value: SceneComp = {
    id: comp.id,
    width: comp.width,
    height: comp.height,
    background: comp.background,
    duration: Math.max(end, 1 / fps),
    order,
    layers: sameAsInput ? comp.layers : shown,
    parents: comp.layers,
    ranges,
  };
  compMemo.set(comp.layers, {
    id: comp.id,
    tracks: comp.tracks,
    width: comp.width,
    height: comp.height,
    background: comp.background,
    fps,
    cut,
    value,
  });
  return value;
}

/**
 * Group layers that would make a composition contain itself (a group pasted
 * inside its own contents). Drawing those would never end, so they are left out.
 */
function findCycles(project: Project): Map<ID, Set<ID>> {
  const cuts = new Map<ID, Set<ID>>();
  const state = new Map<ID, 'open' | 'done'>();
  const visit = (compId: ID): void => {
    const comp = project.comps[compId];
    if (!comp) return;
    state.set(compId, 'open');
    for (const layer of Object.values(comp.layers)) {
      if (layer.type !== 'group') continue;
      const seen = state.get(layer.compId);
      if (seen === 'open') {
        const set = cuts.get(compId) ?? new Set<ID>();
        set.add(layer.id);
        cuts.set(compId, set);
      } else if (!seen) {
        visit(layer.compId);
      }
    }
    state.set(compId, 'done');
  };
  visit(project.rootCompId);
  for (const compId of Object.keys(project.comps)) if (!state.has(compId)) visit(compId);
  return cuts;
}

export function compileScene(project: Project): Scene {
  const fps = project.fps > 0 ? project.fps : 30;
  const cuts = findCycles(project);
  const comps: Record<ID, SceneComp> = {};
  const ids = Object.keys(project.comps);
  for (const id of ids) comps[id] = compileComp(project.comps[id]!, fps, cuts.get(id));

  // Edits outside the picture (name, cover, mute...) return the same scene, so
  // nothing is copied to the UI thread and nothing redraws.
  if (
    previous &&
    previous.rootCompId === project.rootCompId &&
    previous.fps === fps &&
    previous.assets === project.assets &&
    Object.keys(previous.comps).length === ids.length &&
    ids.every((id) => previous?.comps[id] === comps[id])
  ) {
    return previous;
  }

  previous = {
    rootCompId: project.rootCompId,
    fps,
    duration: comps[project.rootCompId]?.duration ?? 1 / fps,
    comps,
    assets: project.assets,
  };
  return previous;
}
