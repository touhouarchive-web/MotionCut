/**
 * The canvas gesture: one pointer tracker that decides which tool a touch is
 * for and feeds it. UI thread only.
 *
 * One tracker instead of Simultaneous(pan, pinch, rotation): with the raw
 * fingers in hand, moving, scaling and turning come from a single similarity
 * transform. The layer sticks to both fingers exactly, and nothing jumps when a
 * second finger lands or lifts, which three separately activating recognisers
 * can't promise.
 */
import { scheduleOnRN } from 'react-native-worklets';

import type { ID, Vec2, VectorPath } from '@/engine/types';

import { startCamera } from './cameraTool';
import { abandonDrawing, startFreehand, startPen } from './drawTool';
import {
  currentFrame,
  editablePath,
  gizmoOnScreen,
  maskOnScreen,
  nodesOnScreen,
  type Ctx,
  type EditablePath,
  type Finger,
  type Frame,
} from './frame';
import { distance, HIT_RADIUS, inTurnZone, isBoxButton, pickHandle, pickTransformHandle, type GizmoHandleId } from './gizmoMath';
import { invert3, unproject } from './homography';
import { layerInfo, layersAt, type LayerInfo } from './layerInfo';
import { insideMask, maskBox, type MaskHandleId } from './maskMath';
import { maskEdit, startMask, startNode } from './maskTool';
import { emptyDraft, type LiveEdit } from './model';
import { hasHandles, insertNode, nearestOnPath, pickPathPart, removeNode, toggleSmooth, type PathHit } from './pathEdit';
import { finishTool, moveTool, rebaseTool, startWorkspace, takesTwoFingers, type Tool } from './tools';
import { startHandle, startTransform } from './transformTool';
import { FIT_VIEW, isAtFit, screenToComp } from './viewportMath';

export type GestureState = {
  /** 'spent': the tool is done, but fingers are still down. */
  phase: 'idle' | 'down' | 'active' | 'spent';
  fingers: Finger[];
  /** Finger that owns a one-finger tool. */
  owner: number;
  tool: Tool;
  downAt: number;
  lastTap: { x: number; y: number; at: number } | null;
};

export function idleGesture(): GestureState {
  'worklet';
  return { phase: 'idle', fingers: [], owner: -1, tool: { kind: 'none' }, downAt: 0, lastTap: null };
}

export type Touch = { id: number; x: number; y: number };

/** How far a finger moves before it is a drag, dp. Handles are aimed at, so they react sooner. */
const SLOP = 7;
const HANDLE_SLOP = 3;
const DOUBLE_TAP_MS = 300;
/** Resting this long on the pivot before dragging takes the pivot instead of the layer. */
const HOLD_MS = 320;
const SAME_SPOT = 26;
/** A drawing touch this short is still allowed to become a two-finger zoom. */
const UNDO_DRAWING_MS = 220;

type Grab =
  | { on: 'nothing' }
  | { on: 'handle'; id: GizmoHandleId }
  | { on: 'mask'; id: MaskHandleId }
  | { on: 'node'; hit: PathHit };

type Selected = { info: LayerInfo; path: EditablePath | null; grab: Grab };

function selectedInfo(c: Ctx, f: Frame): LayerInfo | null {
  'worklet';
  const ids = c.m.selection.value;
  const id = ids[0];
  if (id === undefined || ids.length !== 1) return null;
  return layerInfo(f.scene, f.compId, id, f.time, c.m.overrides.value, c.measure);
}

/** What a finger at `p` (dp) would take hold of. */
function grabAt(c: Ctx, f: Frame, p: Vec2): Selected | null {
  'worklet';
  const mode = c.m.mode.value;
  if (mode !== null && mode !== 'editPath') return null;
  const info = selectedInfo(c, f);
  if (info === null) return null;
  const path = editablePath(c.m, info);
  if (path !== null) {
    const hit = pickPathPart(nodesOnScreen(path.path, path.plane, f.map), c.m.node.value, p, HIT_RADIUS);
    if (hit !== null) return { info, path, grab: { on: 'node', hit } };
  }
  if (c.m.maskId.value !== null) {
    const mask = maskOnScreen(c.m, f, info);
    const id = mask === null ? null : pickHandle(mask.handles, p);
    return { info, path, grab: id === null ? { on: 'nothing' } : { on: 'mask', id } };
  }
  if (mode === null && info.kind === 'transform' && !info.locked) {
    const gizmo = gizmoOnScreen(c.m, f, info);
    let id = gizmo.style === 'full' ? pickTransformHandle(gizmo.quad, gizmo.handles, p) : pickHandle(gizmo.handles, p);
    // The turning zone starts within reach of the corner handles, so it goes first there.
    const onSide = id !== null && id.length === 1;
    if (gizmo.style === 'full' && !onSide && id !== 'pivot' && inTurnZone(gizmo.quad, p)) id = 'rotate';
    if (id !== null) return { info, path, grab: { on: 'handle', id } };
  }
  return { info, path, grab: { on: 'nothing' } };
}

/** Name of a handle for highlighting it: 'handle:tl', 'mask:rotate', 'node:3:in'. */
function grabKey(grab: Grab): string | null {
  'worklet';
  switch (grab.on) {
    case 'nothing':
      return null;
    case 'node':
      return `node:${grab.hit.index}:${grab.hit.part}`;
    default:
      return `${grab.on}:${grab.id}`;
  }
}

/** The tool for fingers that just started to move. `at` is where the first one landed (dp), `held` for how long it rested. */
function chooseTool(c: Ctx, f: Frame, fingers: Finger[], at: Vec2, held: number): Tool {
  'worklet';
  const none: Tool = { kind: 'none' };
  const mode = c.m.mode.value;
  const first = fingers[0];
  if (first === undefined) return none;
  const two = fingers.length > 1;
  if (mode !== null && mode !== 'editPath') return two ? startWorkspace(c, fingers) : none;

  // CapCut mode has no sign that the view is zoomed and no button to reset it, so outside of
  // drawing a zoomed view there would be mistaken for a bigger clip.
  const zooms = c.m.look.value === 'full' || mode === 'editPath';
  const selected = two ? null : grabAt(c, f, at);
  const info = selected?.info ?? selectedInfo(c, f);
  if (info !== null) {
    const grab: Grab = selected?.grab ?? { on: 'nothing' };
    const maskId = c.m.maskId.value;
    const editsMask = maskId !== null && info.layer.masks.some((k) => k.id === maskId);
    if (info.locked && (editsMask || mode === 'editPath' || info.kind !== 'none')) {
      if (two && zooms) return startWorkspace(c, fingers);
      scheduleOnRN(c.js.hint, 'locked');
      return none;
    }
    if (grab.on === 'node' && selected !== null && selected.path !== null) {
      c.m.node.value = grab.hit.index;
      return startNode(c, f, selected.path, grab.hit, first) ?? none;
    }
    if (editsMask) return startMask(c, f, info, maskId, grab.on === 'mask' ? grab.id : null, fingers) ?? none;
    if (mode === 'editPath') return two || !isAtFit(c.m.workspace.value) ? startWorkspace(c, fingers) : none;
    if (info.kind === 'camera') return startCamera(c, f, info, fingers) ?? none;
    if (info.kind === 'transform') {
      // Dragging away from a button moves the layer, as from anywhere else.
      if (!two && held >= HOLD_MS && distance(gizmoOnScreen(c.m, f, info).pivot, at) < HIT_RADIUS) {
        c.m.hot.value = 'handle:pivot';
        scheduleOnRN(c.js.tick);
        return startHandle(c, f, info, 'pivot', first) ?? none;
      }
      if (grab.on === 'handle' && !isBoxButton(grab.id)) return startHandle(c, f, info, grab.id, first) ?? none;
      return startTransform(c, f, [info.id], fingers) ?? none;
    }
  }
  if (two && zooms) return startWorkspace(c, fingers);

  const ids = c.m.selection.value;
  if (ids.length > 1) {
    const together = startTransform(c, f, ids, fingers);
    if (together !== null) return together;
  }
  // Nothing on screen is selected: take whatever is under the finger.
  const second = fingers[1];
  const spot = second === undefined ? at : { x: (first.x + second.x) / 2, y: (first.y + second.y) / 2 };
  const hit = layersAt(f.scene, f.compId, f.time, screenToComp(f.map, spot), c.measure)[0];
  if (hit !== undefined) {
    c.m.selection.value = [hit];
    scheduleOnRN(c.js.select, hit);
    return startTransform(c, f, [hit], fingers) ?? none;
  }
  return isAtFit(c.m.workspace.value) ? none : startWorkspace(c, fingers);
}

function toolFingers(s: GestureState): Finger[] {
  'worklet';
  return takesTwoFingers(s.tool) ? s.fingers : s.fingers.filter((p) => p.id === s.owner);
}

function restart(fingers: Finger[]): void {
  'worklet';
  for (const p of fingers) {
    p.x0 = p.x;
    p.y0 = p.y;
  }
}

function begin(c: Ctx, s: GestureState, tool: Tool): void {
  'worklet';
  s.phase = 'active';
  s.tool = tool;
  s.owner = s.fingers[0]?.id ?? -1;
  // Dragging against a running playhead would write keyframes all over the place.
  if (tool.kind !== 'none' && tool.kind !== 'workspace' && c.m.isPlaying.value) scheduleOnRN(c.js.pause);
}

function end(c: Ctx, s: GestureState): void {
  'worklet';
  const f = currentFrame(c.m);
  if (s.phase === 'active' && f !== null) finishTool(c, f, s.tool);
  s.tool = { kind: 'none' };
  s.phase = s.fingers.length > 0 ? 'spent' : 'idle';
  c.m.hot.value = null;
}

/** Starts a pen or freehand drawing if there is none, or picks up the pen path in progress. */
function drawingTool(c: Ctx, f: Frame, finger: Finger, now: number): Tool {
  'worklet';
  const mode = c.m.mode.value;
  const tool = mode === 'freehand' || (mode === 'maskPath' && c.m.lasso.value) ? 'freehand' : 'pen';
  let draft = c.m.draft.value;
  if (draft === null || draft.sent || draft.tool !== tool || tool === 'freehand') {
    let maskLayerId: ID | null = null;
    let maskId: ID | null = null;
    if (mode === 'maskPath') {
      const info = selectedInfo(c, f);
      if (info === null || info.locked) {
        scheduleOnRN(c.js.hint, info === null ? 'offscreen' : 'locked');
        return { kind: 'none' };
      }
      maskLayerId = info.id;
      const active = info.layer.masks.find((k) => k.id === c.m.maskId.value);
      if (active !== undefined && active.kind === 'path') maskId = active.id;
    }
    draft = emptyDraft(now, tool, maskLayerId, maskId);
  }
  const started = tool === 'freehand' ? startFreehand(c, f, draft, finger) : startPen(c, f, draft, finger, HIT_RADIUS);
  return started ?? { kind: 'none' };
}

/** Returns true when the gesture should become active right away. */
export function touchDown(c: Ctx, s: GestureState, touches: Touch[], now: number): boolean {
  'worklet';
  const f = currentFrame(c.m);
  for (const t of touches) {
    if (!s.fingers.some((p) => p.id === t.id)) s.fingers.push({ id: t.id, x: t.x, y: t.y, x0: t.x, y0: t.y });
  }
  if (f === null || s.phase === 'spent') return false;
  const first = s.fingers[0];
  if (first === undefined) return false;

  if (s.phase === 'idle') {
    s.phase = 'down';
    s.downAt = now;
    const mode = c.m.mode.value;
    if (s.fingers.length === 1 && mode !== null && mode !== 'editPath') {
      begin(c, s, drawingTool(c, f, first, now));
      return true;
    }
    c.m.hot.value = s.fingers.length === 1 ? grabKey(grabAt(c, f, first)?.grab ?? { on: 'nothing' }) : null;
    return false;
  }
  if (s.phase === 'down') {
    c.m.hot.value = null;
    return false;
  }

  // A finger joined a running tool.
  if (s.tool.kind === 'freehand' || s.tool.kind === 'pen') {
    if (now - s.downAt > UNDO_DRAWING_MS) return false;
    abandonDrawing(c, s.tool);
    s.tool = startWorkspace(c, s.fingers);
  } else if (s.tool.kind === 'none') {
    restart(s.fingers);
    begin(c, s, chooseTool(c, f, s.fingers, first, 0));
  } else if (takesTwoFingers(s.tool)) {
    rebaseTool(c, f, s.tool, s.fingers);
  }
  return false;
}

/** Returns true when the gesture should become active. */
export function touchMove(c: Ctx, s: GestureState, touches: Touch[], now: number): boolean {
  'worklet';
  for (const t of touches) {
    const p = s.fingers.find((k) => k.id === t.id);
    if (p !== undefined) {
      p.x = t.x;
      p.y = t.y;
    }
  }
  if (s.phase !== 'down' && s.phase !== 'active') return false;
  const f = currentFrame(c.m);
  if (f === null) return false;
  if (s.phase === 'active') {
    const fingers = toolFingers(s);
    if (fingers.length > 0) moveTool(c, f, s.tool, fingers);
    return false;
  }
  const slop = c.m.hot.value !== null || s.fingers.length > 1 ? HANDLE_SLOP : SLOP;
  if (!s.fingers.some((p) => Math.hypot(p.x - p.x0, p.y - p.y0) > slop)) return false;
  const first = s.fingers[0]!;
  const landed = { x: first.x0, y: first.y0 };
  // Measure from here, so the layer doesn't leap by the slop.
  restart(s.fingers);
  begin(c, s, chooseTool(c, f, s.fingers, landed, now - s.downAt));
  return true;
}

function pathEdited(c: Ctx, f: Frame, target: EditablePath, path: VectorPath, node: number): void {
  'worklet';
  const live: LiveEdit = { layerId: target.layerId, maskId: target.maskId, values: null, path };
  c.m.live.value = live;
  c.m.node.value = node;
  scheduleOnRN(c.js.finishEdit, maskEdit(f, live));
}

/** Tap while nodes are shown: pick a node, double-tap it to switch corner / smooth, tap the line to add one. */
function tapPath(c: Ctx, f: Frame, target: EditablePath, p: Vec2, double: boolean): boolean {
  'worklet';
  const hit = pickPathPart(nodesOnScreen(target.path, target.plane, f.map), -1, p, HIT_RADIUS);
  if (hit !== null) {
    if (double && c.m.node.value === hit.index) pathEdited(c, f, target, toggleSmooth(target.path, hit.index), hit.index);
    c.m.node.value = hit.index;
    return true;
  }
  const at = unproject(invert3(target.plane), screenToComp(f.map, p));
  const near = at === null ? null : nearestOnPath(target.path, at);
  if (near === null) return false;
  const added = insertNode(target.path, near.segment, near.t);
  // Measure on screen, where the finger is.
  const spot = nodesOnScreen({ nodes: [added.nodes[near.segment + 1]!], closed: false }, target.plane, f.map)[0]!;
  if (Math.hypot(spot.x - p.x, spot.y - p.y) > 16) return false;
  pathEdited(c, f, target, added, near.segment + 1);
  return true;
}

function tap(c: Ctx, f: Frame, s: GestureState, p: Vec2, now: number): void {
  'worklet';
  const last = s.lastTap;
  const same = last !== null && Math.hypot(last.x - p.x, last.y - p.y) < SAME_SPOT;
  const double = same && now - last.at < DOUBLE_TAP_MS;
  s.lastTap = { x: p.x, y: p.y, at: now };
  if (c.m.isPlaying.value) scheduleOnRN(c.js.pause);

  const selected = grabAt(c, f, p);
  if (selected !== null && selected.grab.on === 'handle' && isBoxButton(selected.grab.id)) {
    s.lastTap = null;
    scheduleOnRN(c.js.press, selected.grab.id, selected.info.id);
    return;
  }
  if (selected !== null && selected.path !== null && !selected.info.locked) {
    if (tapPath(c, f, selected.path, p, double)) return;
    c.m.node.value = -1;
  }
  if (double && !isAtFit(c.m.workspace.value)) {
    s.lastTap = null;
    c.m.workspace.value = c.easeTo(FIT_VIEW);
    return;
  }
  if (c.m.mode.value !== null) return;

  if (c.m.maskId.value !== null && selected !== null) {
    const mask = maskOnScreen(c.m, f, selected.info);
    const at = unproject(invert3(selected.info.plane), screenToComp(f.map, p));
    const inside =
      mask !== null && at !== null && insideMask(mask.kind, mask.values, maskBox(mask.kind, mask.values, mask.path), at);
    if (selected.grab.on === 'nothing' && !inside) scheduleOnRN(c.js.leaveMask);
    return;
  }

  const hits = layersAt(f.scene, f.compId, f.time, screenToComp(f.map, p), c.measure);
  if (hits.length === 0) {
    // Tapping a handle beside the layer is a missed drag, not a wish to deselect.
    if (selected !== null && selected.grab.on !== 'nothing') return;
    c.m.selection.value = [];
    scheduleOnRN(c.js.select, null);
    return;
  }
  const ids = c.m.selection.value;
  const current = ids.length === 1 ? hits.indexOf(ids[0]!) : -1;
  // The same spot again: one layer further down, and round to the top.
  const next = same && current >= 0 ? hits[(current + 1) % hits.length]! : hits[0]!;
  c.m.selection.value = [next];
  scheduleOnRN(c.js.select, next);
}

/** Returns true when the last finger is gone and the gesture is over. */
export function touchUp(c: Ctx, s: GestureState, touches: Touch[], now: number): boolean {
  'worklet';
  const lifted = s.fingers.filter((p) => touches.some((t) => t.id === p.id));
  const f = currentFrame(c.m);
  const paired = s.fingers.length > 1;
  s.fingers = s.fingers.filter((p) => !touches.some((t) => t.id === p.id));

  if (s.phase === 'active') {
    const lost = takesTwoFingers(s.tool) ? s.fingers.length === 0 : lifted.some((p) => p.id === s.owner);
    if (lost) end(c, s);
    else if (takesTwoFingers(s.tool) && f !== null) rebaseTool(c, f, s.tool, s.fingers);
  } else if (s.phase === 'down') {
    c.m.hot.value = null;
    // Two resting fingers are no tap.
    if (paired) s.phase = 'spent';
    else if (lifted[0] !== undefined && f !== null) tap(c, f, s, lifted[0], now);
  }
  if (s.fingers.length > 0) return false;
  s.phase = 'idle';
  return true;
}

/** The system took the touch away. What was dragged so far is kept, as one undo step. */
export function touchCancel(c: Ctx, s: GestureState): void {
  'worklet';
  s.fingers = [];
  if (s.phase === 'active') end(c, s);
  s.phase = 'idle';
  c.m.hot.value = null;
}

// ───────────────────────────── Toolbar commands ─────────────────────────────

export type PathCommand = 'delete' | 'smooth';

/** Delete / corner-smooth for the selected node, of an existing path or the pen path in progress. */
export function runPathCommand(c: Ctx, command: PathCommand): void {
  'worklet';
  const f = currentFrame(c.m);
  const index = c.m.node.value;
  if (f === null || index < 0) return;
  const change = (path: VectorPath) => (command === 'delete' ? removeNode(path, index) : toggleSmooth(path, index));
  const draft = c.m.draft.value;
  if (draft !== null && !draft.sent) {
    const path = change(draft.path);
    const changed = { ...draft, path };
    c.m.draft.value = changed;
    c.m.node.value = Math.min(index, path.nodes.length - 1);
    scheduleOnRN(c.js.keepPath, changed);
    return;
  }
  const info = selectedInfo(c, f);
  const target = info === null || info.locked ? null : editablePath(c.m, info);
  if (target === null || target.path.nodes[index] === undefined) return;
  // A shape needs a line to stay visible, a mask an area.
  if (command === 'delete' && target.path.nodes.length <= (target.maskId === null ? 2 : 3)) return;
  pathEdited(c, f, target, change(target.path), command === 'delete' ? -1 : index);
}

export type PathStatus = { selected: number; count: number; smooth: boolean };

/** What the toolbar shows: selected node, number of nodes, and whether that node has handles. */
export function pathStatus(c: Ctx): PathStatus {
  'worklet';
  const none: PathStatus = { selected: -1, count: 0, smooth: false };
  const draft = c.m.draft.value;
  let path: VectorPath | null = null;
  if (draft !== null && !draft.sent && draft.tool === 'pen') {
    // Also before the canvas has a size: a path from the other layout is there first.
    path = draft.path;
  } else {
    const f = currentFrame(c.m);
    const info = f === null ? null : selectedInfo(c, f);
    if (info !== null) path = editablePath(c.m, info)?.path ?? null;
  }
  if (path === null) return none;
  const node = path.nodes[c.m.node.value];
  return {
    selected: node === undefined ? -1 : c.m.node.value,
    count: path.nodes.length,
    smooth: node !== undefined && hasHandles(node),
  };
}
