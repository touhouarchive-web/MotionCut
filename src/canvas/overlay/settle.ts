/**
 * Letting go of live values. After a gesture its result is still on its way
 * (store → compileScene → UI thread); dropping the override at once would show
 * the old value for a few frames. So it goes in the same frame in which the
 * scene arrives with the committed value.
 */
import { sampleNumber } from '@/engine/interpolation';
import type { ID, LiveOverrides, Scene, TransformKey, VectorPath } from '@/engine/types';

import type { MaskValues } from './maskMath';
import type { OverlayModel, PendingEdit } from './model';

function near(a: number, b: number): boolean {
  'worklet';
  return Math.abs(a - b) <= 1e-6 + Math.abs(b) * 1e-9;
}

export function samePath(a: VectorPath | null, b: VectorPath | null): boolean {
  'worklet';
  if (a === null || b === null) return a === b;
  if (a.closed !== b.closed || a.nodes.length !== b.nodes.length) return false;
  for (let i = 0; i < a.nodes.length; i++) {
    const p = a.nodes[i]!;
    const q = b.nodes[i]!;
    if (!near(p.x, q.x) || !near(p.y, q.y) || !near(p.inX, q.inX) || !near(p.inY, q.inY)) return false;
    if (!near(p.outX, q.outX) || !near(p.outY, q.outY)) return false;
  }
  return true;
}

/** True when the scene shows the edit (or its layer is gone, and there is nothing left to wait for). */
export function hasArrived(scene: Scene, edit: PendingEdit): boolean {
  'worklet';
  const layer = scene.comps[edit.compId]?.parents[edit.layerId];
  if (edit.draftToken !== null) return layer !== undefined;
  if (layer === undefined) return true;
  const local = edit.time - layer.start;
  for (const key in edit.transform) {
    const wanted = edit.transform[key as TransformKey];
    if (wanted !== undefined && !near(sampleNumber(layer.transform[key as TransformKey], local), wanted)) return false;
  }
  const live = edit.live;
  if (live === null) return true;
  if (live.maskId === null) return live.path === null || (layer.type === 'shape' && samePath(layer.shape.path, live.path));
  const mask = layer.masks.find((m) => m.id === live.maskId);
  if (mask === undefined) return true;
  if (live.path !== null && !samePath(mask.path, live.path)) return false;
  for (const key in live.values) {
    const wanted = live.values[key as keyof MaskValues];
    if (wanted !== undefined && !near(sampleNumber(mask[key as keyof MaskValues], local), wanted)) return false;
  }
  return true;
}

function withoutKeys(all: LiveOverrides, layerId: ID, keys: PendingEdit['transform']): LiveOverrides {
  'worklet';
  const mine = all[layerId];
  if (mine === undefined || keys === null) return all;
  const rest = { ...mine };
  for (const key in keys) delete rest[key as TransformKey];
  const next = { ...all };
  if (Object.keys(rest).length > 0) next[layerId] = rest;
  else delete next[layerId];
  return next;
}

function drop(m: OverlayModel, edit: PendingEdit): void {
  'worklet';
  if (edit.transform !== null) m.overrides.value = withoutKeys(m.overrides.value, edit.layerId, edit.transform);
  const live = m.live.value;
  if (edit.live !== null && live !== null && live.layerId === edit.live.layerId && live.maskId === edit.live.maskId) {
    m.live.value = null;
  }
  if (edit.draftToken !== null && m.draft.value?.token === edit.draftToken) m.draft.value = null;
}

/** Runs when a scene arrives or an edit was committed. Must run before the scene is drawn. */
export function settlePending(m: OverlayModel): void {
  'worklet';
  const pending = m.pending.value;
  const scene = m.scene.value;
  if (pending.length === 0 || scene === null) return;
  const busy = m.busy.value;
  const keep: PendingEdit[] = [];
  for (const edit of pending) {
    // A new gesture on the same layer builds on these values and commits them again.
    if (edit.draftToken === null && busy.indexOf(edit.layerId) >= 0) keep.push(edit);
    else if (hasArrived(scene, edit)) drop(m, edit);
    else keep.push(edit);
  }
  if (keep.length !== pending.length) m.pending.value = keep;
}

/** What is left of an older edit once a newer one of the same layer has taken over some of its values. */
function without(old: PendingEdit, next: PendingEdit): PendingEdit | null {
  'worklet';
  if (old.draftToken !== null || next.draftToken !== null) return old;
  if (old.layerId !== next.layerId || old.compId !== next.compId) return old;
  const rest: Partial<Record<TransformKey, number>> = {};
  for (const key in old.transform) {
    const k = key as TransformKey;
    if (next.transform?.[k] === undefined) rest[k] = old.transform[k];
  }
  const transform = Object.keys(rest).length > 0 ? rest : null;
  const live = old.live !== null && next.live !== null && old.live.maskId === next.live.maskId ? null : old.live;
  return transform === null && live === null ? null : { ...old, transform, live };
}

export function addPending(m: OverlayModel, edits: PendingEdit[]): void {
  'worklet';
  const kept: PendingEdit[] = [];
  for (const old of m.pending.value) {
    let rest: PendingEdit | null = old;
    for (const next of edits) if (rest !== null) rest = without(rest, next);
    if (rest !== null) kept.push(rest);
  }
  m.pending.value = [...kept, ...edits];
}

/** Last resort: stop waiting for these edits. */
export function expirePending(m: OverlayModel, tokens: number[]): void {
  'worklet';
  const keep: PendingEdit[] = [];
  for (const edit of m.pending.value) {
    if (tokens.indexOf(edit.token) >= 0 && m.busy.value.indexOf(edit.layerId) < 0) drop(m, edit);
    else keep.push(edit);
  }
  if (keep.length !== m.pending.value.length) m.pending.value = keep;
}
