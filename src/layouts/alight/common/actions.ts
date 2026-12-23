import { compileScene } from '@/engine/compileScene';
import { layerMatrix, transformAt } from '@/engine/evaluate';
import { positionForAnchor } from '@/engine/matrix';
import { valueAt } from '@/engine/propertyPath';
import { isLayerLocked, primaryTrack } from '@/engine/selectors';
import { presetFrom } from '@/engine/timelineOps';
import type { ID, Layer, PropertyPath } from '@/engine/types';
import { useEditorStore } from '@/engine/useEditorStore';
import { useHistoryStore } from '@/engine/historyStore';
import type { StylePart } from '@/engine/storeTypes';
import { useProjectStore } from '@/engine/useProjectStore';
import { pasteClipboard } from '@/media/paste';
import { confirm, haptics, promptText, toast } from '@/ui';
import { trimLimits } from '@/ui/timeline/trim';

import { dropTarget } from '../LayerStack/stackModel';
import { planDrop, storylineIds } from '../LayerStack/storyline';
import { usePresetStore } from '../presets/presetStore';
import { hasPart, partsOf, type StylePreset } from '../presets/stylePresets';
import { useAlightUi } from '../state/alightUi';
import { getComp, getLayer, getProject, getStackIds, getTrackOf } from './project';
import { cutOutBy, isPrimary, layerTitle } from './layerInfo';

/**
 * Everything a button in this skin can do to layers. JS thread only. Each
 * action is one undo step and explains itself when it can't run.
 */
const store = () => useProjectStore.getState();
const editor = () => useEditorStore.getState();

const quoted = (layer: Layer) => `“${layerTitle(layer)}”`;
const count = (n: number) => (n === 1 ? '1 layer' : `${n} layers`);
const undoAction = { label: 'Undo', onPress: () => useHistoryStore.getState().undo() };

/** Several store calls as one undo step. */
export function asOneStep<T>(work: () => T): T {
  store().beginGesture();
  try {
    return work();
  } finally {
    store().endGesture();
  }
}

/** Locked by itself, or because its whole track is (set in CapCut mode). */
export function isLocked(layer: Layer): boolean {
  const comp = getComp();
  return comp ? isLayerLocked(comp, layer) : layer.locked;
}

/** The layers that can be edited; says so when some or all are locked. */
function editable(ids: ID[]): ID[] {
  const layers = ids.map(getLayer).filter((l): l is Layer => l !== null);
  const free = layers.filter((l) => !isLocked(l));
  if (free.length < layers.length) {
    toast(free.length === 0 ? 'Unlock the layer first' : `${count(layers.length - free.length)} locked and left alone`);
  }
  return free.map((l) => l.id);
}

const frame = () => 1 / (getProject()?.fps ?? 30);

const inside = (layer: Layer, time: number) =>
  time > layer.start + frame() / 2 && time < layer.start + layer.duration - frame() / 2;

export function canSplit(layer: Layer | null, time: number): boolean {
  return layer !== null && inside(layer, time);
}

export function splitAt(ids: ID[], time: number): void {
  const free = editable(ids);
  if (free.length === 0) return;
  const targets = free.filter((id) => canSplit(getLayer(id), time));
  if (targets.length === 0) {
    toast('Move the playhead inside the layer to split it');
    return;
  }
  const right = asOneStep(() => targets.map((id) => store().splitLayer(id, time)).filter((id): id is ID => id !== null));
  if (right.length === 0) return;
  editor().selectMany(right);
  haptics.impact();
}

/**
 * Trims one layer. Every layer has a row of its own here, so another one that happens to share its
 * track is no limit: a layer that grows over it gets its own track, in the same place of the stack.
 */
export function trimFree(id: ID, edge: 'start' | 'end', wanted: number): void {
  const old = getLayer(id);
  const project = getProject();
  if (!old || !project) return;
  // As far as its media goes.
  const assetDuration = 'assetId' in old ? (project.assets[old.assetId]?.duration ?? 0) : 0;
  const { min, max } = trimLimits(old, { assetDuration, fps: project.fps, magnetic: false, previousEnd: 0, nextStart: Infinity })[edge];
  const time = Math.min(max, Math.max(min, wanted));
  store().trimLayer(id, edge, time);
  const layer = getLayer(id);
  if (!layer || isPrimary(getTrackOf(layer))) return;
  const at = edge === 'start' ? layer.start : layer.start + layer.duration;
  if (Math.abs(time - at) < frame() / 2) return;
  const wall = Object.values(getComp()?.layers ?? {}).find(
    (l) => l.id !== id && l.trackId === layer.trackId && Math.abs((edge === 'start' ? l.start + l.duration : l.start) - at) < frame() / 2,
  );
  if (!wall) return;
  const order = getStackIds();
  store().reorderLayer(id, wall.id, order.indexOf(id) < order.indexOf(wall.id) ? 'above' : 'below');
  store().trimLayer(id, edge, time);
}

/** Puts that end of the layers at the playhead: it cuts them there, or makes them reach it. */
export function trimTo(ids: ID[], edge: 'start' | 'end', time: number): void {
  const free = editable(ids);
  if (free.length === 0) return;
  const near = frame() / 2;
  const targets = free.map(getLayer).filter((l): l is Layer => {
    if (!l) return false;
    const end = l.start + l.duration;
    return edge === 'start' ? time < end - near && Math.abs(time - l.start) > near : time > l.start + near && Math.abs(time - end) > near;
  });
  if (targets.length === 0) {
    toast(edge === 'start' ? 'Move the playhead before the end of the layer, to where it should start' : 'Move the playhead after the start of the layer, to where it should end');
    return;
  }
  const before = getProject();
  asOneStep(() => targets.forEach((l) => trimFree(l.id, edge, time)));
  if (getProject() === before) toast('This clip has no more footage there');
  else haptics.impact();
}

export function duplicate(ids: ID[]): void {
  if (ids.length === 0) return;
  const copies = store().duplicateLayers(ids);
  if (copies.length === 0) return;
  editor().selectMany(copies);
  haptics.tick();
  toast(`Duplicated ${count(copies.length)}`);
}

/** The style of the first copied layer, in sizes that also fit a project of another resolution. */
let copied: { id: ID; look: Layer } | null = null;
function remember(layers: Layer[]): void {
  const project = getProject();
  const [first] = layers;
  copied = project && first ? { id: first.id, look: presetFrom(project, first) } : null;
  editor().copyLayers(layers);
}

export function copy(ids: ID[]): void {
  const layers = ids.map(getLayer).filter((l): l is Layer => l !== null);
  if (layers.length === 0) return;
  remember(layers);
  toast(`Copied ${count(layers.length)}`);
}

export function cut(ids: ID[]): void {
  const free = editable(ids);
  if (free.length === 0) return;
  remember(free.map(getLayer).filter((l): l is Layer => l !== null));
  store().removeLayers(free);
  editor().select(null);
  toast(`Cut ${count(free.length)}`);
}

/** A second tap while media is still being copied must not paste twice. */
let pasting = false;

export async function paste(time: number): Promise<void> {
  if (pasting) return;
  if (editor().clipboard.length === 0) {
    toast('Nothing to paste yet');
    return;
  }
  pasting = true;
  // Only media from another project takes a while.
  const slow = setTimeout(() => toast('Copying media…'), 400);
  try {
    const pasted = await pasteClipboard(time);
    if (!pasted) return;
    const { ids, left } = pasted;
    if (ids.length === 0) toast('The copied media is no longer on this phone', { kind: 'error' });
    else if (left > 0) toast(`Pasted ${count(ids.length)}. The media of the others is no longer on this phone.`);
    else toast(`Pasted ${count(ids.length)} at the playhead`);
  } catch (error) {
    toast(error instanceof Error && error.message ? error.message : 'Something went wrong', { kind: 'error' });
  } finally {
    clearTimeout(slow);
    pasting = false;
  }
}

export function remove(ids: ID[]): void {
  const free = editable(ids);
  if (free.length === 0) return;
  store().removeLayers(free);
  editor().select(null);
  haptics.tick();
}

export function group(ids: ID[], mask: boolean): void {
  const free = editable(ids);
  if (free.length === 0) return;
  if (mask && free.length < 2) {
    toast('Pick at least two layers. The front one becomes the mask.');
    return;
  }
  const front = getStackIds().find((id) => free.includes(id));
  const maskLayer = getLayer(front);
  const links = followers();
  const id = store().groupLayers(free, { mask, name: mask ? 'Mask group' : 'Group' });
  if (!id) {
    toast('These layers can’t be grouped', { kind: 'error' });
    return;
  }
  useAlightUi.getState().setPicking(false);
  editor().select(id);
  haptics.success();
  // The dock of a plain group already offers to open it.
  if (cutLinks(links, id)) toast(LINKS_LOST, { action: undoAction });
  else if (mask && maskLayer) toast(`${quoted(maskLayer)} now cuts out the rest of the group`);
}

/** Ids of all layers that follow another one, in every composition. */
const followers = () =>
  Object.values(getProject()?.comps ?? {}).flatMap((comp) => Object.values(comp.layers).filter((l) => l.parentId).map((l) => l.id));

/** A group cuts the links that lead in or out of it, unless it can take them over as a whole. */
function cutLinks(before: ID[], groupId: ID): boolean {
  const now = new Set(followers());
  const outside = getComp()?.layers ?? {};
  const takenOver = outside[groupId]?.parentId != null;
  return before.some((id) => !now.has(id) && !(takenOver && !outside[id]));
}
const LINKS_LOST = 'Layers inside the group and outside it no longer follow each other';

export function precompose(ids: ID[]): void {
  const free = editable(ids);
  if (free.length === 0) return;
  const name = free.length === 1 ? layerTitle(getLayer(free[0])!) : 'Pre-comp';
  const links = followers();
  const id = store().groupLayers(free, { name });
  if (!id) {
    toast('These layers can’t be pre-composed', { kind: 'error' });
    return;
  }
  useAlightUi.getState().setPicking(false);
  editor().select(id);
  haptics.success();
  if (cutLinks(links, id)) toast(LINKS_LOST, { action: undoAction });
  else toast(`Pre-composed ${count(free.length)} into one`);
}

export function ungroup(id: ID): void {
  if (editable([id]).length === 0) return;
  const ids = store().ungroupLayer(id);
  if (ids.length === 0) {
    toast('This group is empty');
    return;
  }
  useAlightUi.getState().closeSection();
  editor().selectMany(ids);
  toast(`Ungrouped ${count(ids.length)}`, { action: undoAction });
}

export function openGroup(id: ID): void {
  const layer = getLayer(id);
  if (layer?.type !== 'group') return;
  useAlightUi.getState().closeAll();
  editor().select(null);
  store().openComp(layer.compId);
}

export function nudge(id: ID, direction: 'up' | 'down'): void {
  const layer = getLayer(id);
  if (!layer || editable([id]).length === 0) return;
  const order = getStackIds();
  const place = order.indexOf(id);
  const before = storylineIds(getComp());
  store().nudgeLayer(id, direction);
  if (getStackIds().indexOf(id) === place) {
    const below = getLayer(order[place + 1]);
    if (direction === 'up') toast('Already in front');
    else if (below && isPrimary(getTrackOf(below))) toast('The main storyline stays at the back');
    else toast('Already at the back');
    return;
  }
  haptics.tick();
  reportStoryline(id, before);
}

/** Commits the drop of a row in slot `slot` among the other rows. */
export function dropRow(id: ID, slot: number): void {
  const comp = getComp();
  const layer = getLayer(id);
  const target = dropTarget(getStackIds(), id, slot);
  if (!comp || !layer || !target) return;
  const plan = planDrop(comp, getProject()?.magnetic ?? false, id, target);
  if (plan.kind === 'nothing') {
    toast('Main storyline clips never overlap, so their order changes nothing. Drag the bar to move this one in time.');
    return;
  }
  if (plan.kind === 'time') {
    store().moveLayer(id, plan.time);
    toast(
      plan.after
        ? `${quoted(layer)} plays after ${quoted(plan.after)} now. Storyline clips follow each other in time.`
        : `${quoted(layer)} plays first now. Storyline clips follow each other in time.`,
      { action: undoAction },
    );
    return;
  }
  const before = storylineIds(comp);
  store().reorderLayer(id, target.targetId, target.side);
  reportStoryline(id, before);
}

/** Whether the layer is on the main storyline, can join it, or neither. */
export function storylineState(layer: Layer): 'on' | 'off' | 'none' {
  const comp = getComp();
  const primary = comp && primaryTrack(comp);
  if (!primary) return 'none';
  if (layer.trackId === primary.id) return 'on';
  return ['video', 'image', 'group'].includes(layer.type) ? 'off' : 'none';
}

/** Takes a clip off the main storyline, or puts it there at the nearest cut. */
export function toggleStoryline(id: ID): void {
  const comp = getComp();
  const layer = getLayer(id);
  const primary = comp && primaryTrack(comp);
  if (!comp || !layer || !primary || editable([id]).length === 0) return;
  const before = storylineIds(comp);
  // A track that doesn't exist yet means a new one on top.
  store().moveLayer(id, layer.start, layer.trackId === primary.id ? 'new' : primary.id);
  reportStoryline(id, before);
}

/** Says what a move did to the main storyline. `before` is `storylineIds` from before it. */
function reportStoryline(id: ID, before: ID[]): void {
  const layer = getLayer(id);
  if (!layer) return;
  const after = storylineIds(getComp());
  const was = before.includes(id);
  const is = after.includes(id);
  const undoable = { action: undoAction, duration: 5000 };
  if (was && !is) {
    const closed = (getProject()?.magnetic ?? false) && before[before.length - 1] !== id;
    toast(`${quoted(layer)} left the main storyline and is a free layer now.${closed ? ' The clips after it closed the gap.' : ''}`, undoable);
  } else if (!was && is) {
    toast(`${quoted(layer)} joined the main storyline`, undoable);
  } else if (before.length > 0 && after.length === 0) {
    toast(`${quoted(layer)} is at the back now. For that, the main storyline clips became normal layers.`, undoable);
  }
}

export async function rename(id: ID): Promise<void> {
  const layer = getLayer(id);
  if (!layer) return;
  const name = await promptText({
    title: 'Rename layer',
    initialValue: layerTitle(layer),
    confirmLabel: 'Rename',
    maxLength: 60,
    selectAll: true,
  });
  if (name?.trim() && getLayer(id)) store().updateLayer(id, { name: name.trim() });
}

export async function renameProject(): Promise<void> {
  const project = getProject();
  if (!project) return;
  const name = await promptText({
    title: 'Rename project',
    initialValue: project.name,
    confirmLabel: 'Rename',
    maxLength: 60,
    selectAll: true,
  });
  if (name?.trim()) store().renameProject(name.trim());
}

export function detachAudio(id: ID): void {
  if (editable([id]).length === 0) return;
  const audio = store().extractAudio(id);
  if (!audio) {
    toast('This clip has no sound to extract');
    return;
  }
  editor().select(audio);
  useAlightUi.getState().closeSection();
  toast('The sound is its own layer now. The clip was muted.', { action: undoAction });
}

export function toggleVisible(id: ID): void {
  const layer = getLayer(id);
  if (!layer) return;
  if (layer.visible && getTrackOf(layer)?.hidden) {
    void clearTrackSwitch(layer, 'hidden');
    return;
  }
  store().updateLayer(id, { visible: !layer.visible });
  const user = cutOutBy(id, getComp()?.layers ?? {});
  if (user && !layer.visible) toast(`${quoted(layer)} shows now, and still cuts out ${quoted(user)}`);
}

export function toggleLocked(id: ID): void {
  const layer = getLayer(id);
  if (!layer) return;
  if (!layer.locked && getTrackOf(layer)?.locked) void clearTrackSwitch(layer, 'locked');
  else store().updateLayer(id, { locked: !layer.locked });
  haptics.tick();
}

/** Whole tracks are hidden and locked in CapCut mode. Here that shows on each of their layers. */
async function clearTrackSwitch(layer: Layer, key: 'hidden' | 'locked'): Promise<void> {
  const track = getTrackOf(layer);
  if (!track) return;
  const ok = await confirm({
    title: key === 'hidden' ? 'Show the whole track?' : 'Unlock the whole track?',
    message: `This layer shares a ${key} track with other clips. This changes all of them.`,
    confirmLabel: key === 'hidden' ? 'Show track' : 'Unlock track',
  });
  if (ok) store().updateTrack(track.id, { [key]: false });
}

/** Changes a number relative to its value at `time` (writes a keyframe if it is animated). */
export function changeValue(id: ID, path: PropertyPath, change: (value: number) => number, time: number): void {
  const layer = getLayer(id);
  if (layer) store().setProperty(id, path, change(Number(valueAt(layer, path, time))), time);
}

/** Moves the pivot without moving the picture: the position makes up for it. */
export function moveAnchor(id: ID, anchorX: number, anchorY: number, time: number): void {
  const layer = getLayer(id);
  if (!layer || editable([id]).length === 0) return;
  const { x, y, z } = positionForAnchor(transformAt(layer, time - layer.start, null), anchorX, anchorY);
  const values: Record<PropertyPath, number> = {
    'transform.anchorX': anchorX,
    'transform.anchorY': anchorY,
    'transform.x': x,
    'transform.y': y,
  };
  // Only a tilted layer needs a new depth.
  if (Math.abs(z - Number(valueAt(layer, 'transform.z', time))) > 1e-6) values['transform.z'] = z;
  store().setProperties(id, values, time);
}

/** Links a layer to a parent (or unlinks it) and says so if that moves it on the canvas. */
export function linkParent(id: ID, parentId: ID | null, time: number): void {
  const layer = getLayer(id);
  if (!layer || layer.parentId === parentId || editable([id]).length === 0) return;
  const before = placeOnCanvas(id, time);
  store().setParent(id, parentId);
  const now = getLayer(id);
  if (!now || now.parentId !== parentId) {
    toast('These two layers can’t be linked');
    return;
  }
  haptics.tick();
  const after = placeOnCanvas(id, time);
  const jumped = before.some((v, i) => Math.abs(v - (after[i] ?? v)) > (i % 4 === 3 ? 0.5 : 0.002));
  const parent = getLayer(parentId);
  if (jumped) {
    toast(`${quoted(layer)} moved, because keyframes, tilt or skew keep it from holding its place`, { action: undoAction });
  } else {
    toast(parent ? `${quoted(layer)} follows ${quoted(parent)} now` : `${quoted(layer)} moves on its own again`);
  }
}

function placeOnCanvas(id: ID, time: number): number[] {
  const { project, activeCompId } = store();
  return project && activeCompId ? layerMatrix(compileScene(project), activeCompId, id, time, null) : [];
}

/** A look was put on layers and nothing happened: they can't have it, or have it already. */
function whyUnchanged(ids: ID[], parts: StylePart[]): string {
  const fits = ids.some((id) => parts.some((part) => hasPart(getLayer(id)?.type ?? 'null', part)));
  return fits ? 'It looks like that already' : 'This kind of layer can’t have that look';
}

/** Puts parts of the first copied layer's look onto the given layers. */
export function pasteStyle(ids: ID[], parts: StylePart[]): void {
  const [from] = editor().clipboard;
  const free = editable(ids);
  if (!from || free.length === 0) return;
  const before = getProject();
  const here = Object.values(before?.comps ?? {}).some((comp) => comp.layers[from.id]);
  store().pasteStyle(free, !here && copied?.id === from.id ? copied.look : from, parts);
  if (getProject() === before) toast(whyUnchanged(free, parts));
  else {
    haptics.tick();
    toast(`Style of ${quoted(from)} pasted`, { action: undoAction });
  }
}

export async function saveAsPreset(id: ID): Promise<void> {
  const layer = getLayer(id);
  if (!layer) return;
  if (partsOf(layer).length === 0) {
    toast('This layer has no look to save');
    return;
  }
  const name = await promptText({ title: 'Save preset', message: 'Keeps the look: colours, effects, blending and animations.', initialValue: layerTitle(layer), confirmLabel: 'Save', maxLength: 40, selectAll: true });
  const now = getLayer(id);
  if (!name?.trim() || !now) return;
  const project = getProject();
  if (!project) return;
  await usePresetStore.getState().add(project, now, name.trim());
  toast(`Preset “${name.trim()}” saved`, { kind: 'success' });
}

/** Sound on or off for a layer that has any. */
export function toggleMuted(id: ID): void {
  const layer = getLayer(id);
  if (!layer || (layer.type !== 'video' && layer.type !== 'audio') || editable([id]).length === 0) return;
  store().updateLayer(id, { muted: !layer.muted });
  haptics.tick();
}

/** Puts a saved or built-in look onto a layer. Undo takes it off again. */
export function applyPreset(id: ID, preset: StylePreset): void {
  if (editable([id]).length === 0) return;
  const before = getProject();
  store().pasteStyle([id], preset.layer, preset.parts);
  if (getProject() === before) toast(whyUnchanged([id], preset.parts));
  else haptics.tick();
}

/** The layer is or isn't on this preset's list of effects right now: the same effects in the same order. */
export function wearsPreset(layer: Layer, preset: StylePreset): boolean {
  if (!preset.parts.includes('effects') || preset.layer.effects.length === 0) return false;
  const look = (l: Layer) => l.effects.map((e) => [e.type, e.preset, Object.values(e.params).map((p) => p.value)]);
  return JSON.stringify(look(layer)) === JSON.stringify(look(preset.layer));
}
