/** Moving, pinching and the handles of the transform gizmo. Everything is live in `playback.overrides`. */
import { layerMatrix, positionMatrix } from '@/engine/evaluate';
import { positionForAnchor, type TransformValues } from '@/engine/matrix';
import type { ID, TransformKey, Vec2 } from '@/engine/types';

import { inComp, patchOverride, showSnap, snapReach, type Ctx, type Finger, type Frame } from './frame';
import {
  angleTurn,
  applySimilarity,
  cornerFactor,
  distance,
  handlePoint,
  isBoxButton,
  oppositeHandle,
  quadBounds,
  rectQuad,
  roundTo,
  scaleBy,
  scaleOrigin,
  sideFactor,
  similarity,
  unwrapDegrees,
  type CornerId,
  type GizmoHandleId,
  type Rect,
  type SideId,
} from './gizmoMath';
import { invert3, orientationAt, planeOf, project, unproject, type Mat3 } from './homography';
import { followsLayer, layerInfo, snapNeighbours, type LayerInfo } from './layerInfo';
import { snapAxis, snapBox, snapLines, snapRotation, type Guide, type SnapLines } from './snapMath';
import { screenToComp } from './viewportMath';

/** Fingers are less steady than a handle, so a pinch snaps from further away. */
export const PINCH_SNAP_DEGREES = 5;

type MovingLayer = {
  id: ID;
  base: TransformValues;
  /** Before snapping, so that a finger can pull out of a snap. */
  raw: TransformValues;
  shown: TransformValues;
  /** Space of transform.x / y → composition px, and back. */
  inv: Mat3;
  plane: Mat3;
  /** The anchor, where the drag began. */
  start: Vec2;
  /** -1 under a mirrored parent, where clockwise runs the other way. */
  sign: 1 | -1;
  rect: Rect;
};

export type TransformTool = {
  kind: 'transform';
  items: MovingLayer[];
  lines: SnapLines | null;
  from: Vec2[];
  turn: number;
  pinched: boolean;
};

export type HandleTool = {
  kind: 'handle';
  handle: GizmoHandleId;
  item: MovingLayer;
  lines: SnapLines | null;
  /** Layer space ↔ composition px at the start. */
  layerPlane: Mat3;
  layerInv: Mat3;
  from: Vec2;
  turn: number;
};

/** Bounds of a layer if it had these transform values. */
function boundsWith(c: Ctx, f: Frame, item: MovingLayer, v: TransformValues): Rect {
  'worklet';
  const live = c.m.overrides.value;
  const m = layerMatrix(f.scene, f.compId, item.id, f.time, { ...live, [item.id]: { ...live[item.id], ...v } });
  return quadBounds(rectQuad(planeOf(m), item.rect));
}

function movingLayer(c: Ctx, f: Frame, info: LayerInfo): MovingLayer | null {
  'worklet';
  const plane = planeOf(positionMatrix(f.scene, f.compId, info.id, f.time, c.m.overrides.value));
  const inv = invert3(plane);
  if (inv === null) return null;
  const v = info.values;
  return {
    id: info.id,
    base: v,
    raw: v,
    shown: v,
    plane,
    inv,
    start: project(plane, v.x, v.y),
    sign: orientationAt(plane, v.x, v.y),
    rect: info.rect,
  };
}

function linesFor(c: Ctx, f: Frame, ids: ID[]): SnapLines | null {
  'worklet';
  if (!c.m.snapping.value) return null;
  return snapLines(f.comp, snapNeighbours(f.scene, f.compId, f.time, ids, c.measure));
}

export function startTransform(c: Ctx, f: Frame, ids: ID[], fingers: Finger[]): TransformTool | null {
  'worklet';
  const items: MovingLayer[] = [];
  for (const id of ids) {
    // A child of another moving layer is carried along already.
    if (ids.some((other) => other !== id && followsLayer(f.comp, id, other))) continue;
    const info = layerInfo(f.scene, f.compId, id, f.time, c.m.overrides.value, c.measure);
    if (info === null || info.kind !== 'transform' || info.locked) continue;
    const item = movingLayer(c, f, info);
    if (item !== null) items.push(item);
  }
  if (items.length === 0) return null;
  const moving = items.map((i) => i.id);
  c.m.busy.value = moving;
  return {
    kind: 'transform',
    items,
    lines: linesFor(c, f, moving),
    from: inComp(f, fingers, true),
    turn: 0,
    pinched: false,
  };
}

export function startHandle(c: Ctx, f: Frame, info: LayerInfo, handle: GizmoHandleId, finger: Finger): HandleTool | null {
  'worklet';
  const item = movingLayer(c, f, info);
  const layerInv = invert3(info.plane);
  if (item === null || layerInv === null) return null;
  c.m.busy.value = [info.id];
  return {
    kind: 'handle',
    handle,
    item,
    lines: linesFor(c, f, [info.id]),
    layerPlane: info.plane,
    layerInv,
    from: screenToComp(f.map, { x: finger.x0, y: finger.y0 }),
    turn: 0,
  };
}

export function moveTransform(c: Ctx, f: Frame, tool: TransformTool, fingers: Finger[]): void {
  'worklet';
  const s = similarity(tool.from, inComp(f, fingers, false));
  const single = tool.items.length === 1;
  const pinch = tool.from.length > 1 && single;
  if (pinch) {
    tool.turn = unwrapDegrees(tool.turn, s.rotation);
    tool.pinched = true;
  }
  const sim = pinch ? { ...s, rotation: tool.turn } : { ...s, rotation: 0, factor: 1 };
  let box: Rect | null = null;
  let turned = false;
  const targets: Vec2[] = [];
  for (const item of tool.items) {
    const target = applySimilarity(sim, item.start);
    targets.push(target);
    const at = unproject(item.inv, target);
    const raw: TransformValues = at === null ? { ...item.raw } : { ...item.base, x: at.x, y: at.y };
    if (pinch) {
      raw.scaleX = scaleBy(item.base.scaleX, s.factor);
      raw.scaleY = scaleBy(item.base.scaleY, s.factor);
      raw.rotation = item.base.rotation + item.sign * tool.turn;
    }
    item.raw = raw;
    item.shown = { ...raw };
    if (pinch && tool.lines !== null) {
      const r = snapRotation(raw.rotation, PINCH_SNAP_DEGREES);
      item.shown.rotation = r.value;
      turned = r.snapped;
    }
    if (tool.lines !== null) {
      const b = boundsWith(c, f, item, item.shown);
      box =
        box === null
          ? b
          : {
              left: Math.min(box.left, b.left),
              top: Math.min(box.top, b.top),
              right: Math.max(box.right, b.right),
              bottom: Math.max(box.bottom, b.bottom),
            };
    }
  }
  const snap = box !== null && tool.lines !== null ? snapBox(box, tool.lines, snapReach(f)) : null;
  showSnap(c, snap?.guides ?? [], turned ? `r${Math.round(tool.items[0]!.shown.rotation)}` : '');
  tool.items.forEach((item, i) => {
    if (snap !== null && (snap.dx !== 0 || snap.dy !== 0)) {
      const t = targets[i]!;
      const at = unproject(item.inv, { x: t.x + snap.dx, y: t.y + snap.dy });
      if (at !== null) {
        item.shown.x = at.x;
        item.shown.y = at.y;
      }
    }
    // The live value is rounded like the stored one, so committing it changes nothing on screen.
    const patch: Partial<Record<TransformKey, number>> = { x: roundTo(item.shown.x, 2), y: roundTo(item.shown.y, 2) };
    if (tool.pinched && single) {
      patch.scaleX = roundTo(item.shown.scaleX, 4);
      patch.scaleY = roundTo(item.shown.scaleY, 4);
      patch.rotation = roundTo(item.shown.rotation, 2);
    }
    patchOverride(c.m, item.id, patch);
  });
}

/** The corner handle that scales and turns around the anchor, following one finger. */
function moveTurnScale(c: Ctx, tool: HandleTool, at: Vec2): void {
  'worklet';
  const { item } = tool;
  const v = item.base;
  const corner = project(tool.layerPlane, item.rect.right, item.rect.bottom);
  const middle = project(tool.layerPlane, (item.rect.left + item.rect.right) / 2, (item.rect.top + item.rect.bottom) / 2);
  // Measured from the anchor, unless that sits in this very corner.
  const centre = distance(item.start, corner) < distance(middle, corner) * 0.25 ? middle : item.start;
  tool.turn = unwrapDegrees(tool.turn, angleTurn(centre, tool.from, at));
  const factor = distance(centre, at) / Math.max(1e-3, distance(centre, tool.from));
  const raw = v.rotation + item.sign * tool.turn;
  const r = tool.lines === null ? { value: raw, snapped: false } : snapRotation(raw, PINCH_SNAP_DEGREES);
  showSnap(c, [], r.snapped ? `r${Math.round(r.value)}` : '');
  patchOverride(c.m, item.id, {
    scaleX: roundTo(scaleBy(v.scaleX, factor), 4),
    scaleY: roundTo(scaleBy(v.scaleY, factor), 4),
    rotation: roundTo(r.value, 2),
  });
}

/** Extra factor that puts a scale handle exactly on a guide. */
function snapScale(
  c: Ctx,
  f: Frame,
  item: MovingLayer,
  lines: SnapLines,
  handle: CornerId | SideId,
  origin: Vec2,
  scaled: TransformValues,
): { factor: number; guides: Guide[] } {
  'worklet';
  const live = c.m.overrides.value;
  const plane = planeOf(
    layerMatrix(f.scene, f.compId, item.id, f.time, { ...live, [item.id]: { ...live[item.id], ...scaled } }),
  );
  const q = rectQuad(plane, item.rect);
  const flat = (a: Vec2, b: Vec2) => Math.min(Math.abs(a.x - b.x), Math.abs(a.y - b.y)) < 0.5;
  // Turned layers have no edge that could line up.
  if (!flat(q[0], q[1]) || !flat(q[1], q[2])) return { factor: 1, guides: [] };
  const corner = handle.length === 2;
  const point = handlePoint(item.rect, handle);
  const h = project(plane, point.x, point.y);
  const o = project(plane, origin.x, origin.y);
  const dx = h.x - o.x;
  const dy = h.y - o.y;
  const reach = snapReach(f);
  const sx = Math.abs(dx) > 1 && (corner || Math.abs(dx) > Math.abs(dy)) ? snapAxis([h.x], lines.x, reach) : null;
  const sy = Math.abs(dy) > 1 && (corner || Math.abs(dy) >= Math.abs(dx)) ? snapAxis([h.y], lines.y, reach) : null;
  const useX = sx !== null && (sy === null || Math.abs(sx.delta) <= Math.abs(sy.delta));
  if (useX) {
    return { factor: (dx + sx.delta) / dx, guides: [{ axis: 'x', pos: sx.line.pos, from: sx.line.from, to: sx.line.to, kind: sx.line.kind }] };
  }
  if (sy !== null) {
    return { factor: (dy + sy.delta) / dy, guides: [{ axis: 'y', pos: sy.line.pos, from: sy.line.from, to: sy.line.to, kind: sy.line.kind }] };
  }
  return { factor: 1, guides: [] };
}

export function moveHandle(c: Ctx, f: Frame, tool: HandleTool, fingers: Finger[]): void {
  'worklet';
  const finger = fingers[0];
  if (finger === undefined) return;
  const { item, handle, lines } = tool;
  const v = item.base;
  const at = screenToComp(f.map, finger);

  if (handle === 'rotate') {
    tool.turn = unwrapDegrees(tool.turn, angleTurn(item.start, tool.from, at));
    const raw = v.rotation + item.sign * tool.turn;
    const r = lines === null ? { value: raw, snapped: false } : snapRotation(raw);
    showSnap(c, [], r.snapped ? `r${Math.round(r.value)}` : '');
    patchOverride(c.m, item.id, { rotation: roundTo(r.value, 2) });
    return;
  }

  if (handle === 'pivot') {
    const pivot = project(tool.layerPlane, v.anchorX, v.anchorY);
    const target = { x: pivot.x + at.x - tool.from.x, y: pivot.y + at.y - tool.from.y };
    let local = unproject(tool.layerInv, target);
    if (local === null) return;
    let snapped = '';
    if (lines !== null) {
      // The layer's own centre, corners and side middles.
      const r = item.rect;
      let best = snapReach(f) * 1.4;
      for (const x of [(r.left + r.right) / 2, r.left, r.right]) {
        for (const y of [(r.top + r.bottom) / 2, r.top, r.bottom]) {
          const d = distance(project(tool.layerPlane, x, y), target);
          if (d < best) {
            best = d;
            local = { x, y };
            snapped = `a${x},${y}`;
          }
        }
      }
    }
    showSnap(c, [], snapped);
    const ax = roundTo(local.x, 2);
    const ay = roundTo(local.y, 2);
    const pos = positionForAnchor(v, ax, ay);
    const patch: Partial<Record<TransformKey, number>> = {
      anchorX: ax,
      anchorY: ay,
      x: roundTo(pos.x, 4),
      y: roundTo(pos.y, 4),
    };
    // Only a tilted layer changes depth.
    if (Math.abs(pos.z - v.z) > 1e-6) patch.z = roundTo(pos.z, 4);
    patchOverride(c.m, item.id, patch);
    return;
  }

  if (handle === 'turnScale') {
    moveTurnScale(c, tool, at);
    return;
  }
  if (isBoxButton(handle)) return;

  const from = unproject(tool.layerInv, tool.from);
  const to = unproject(tool.layerInv, at);
  if (from === null || to === null) return;
  const anchor = { x: v.anchorX, y: v.anchorY };
  const point = handlePoint(item.rect, handle);
  const origin = scaleOrigin(anchor, point, handlePoint(item.rect, oppositeHandle(handle)));
  const onX = handle !== 't' && handle !== 'b';
  const onY = handle !== 'l' && handle !== 'r';
  const both = onX && onY;
  let factor = both ? cornerFactor(origin, from, to) : onX ? sideFactor(origin.x, from.x, to.x) : sideFactor(origin.y, from.y, to.y);
  const scaled = (k: number): TransformValues => ({
    ...v,
    scaleX: onX ? scaleBy(v.scaleX, k) : v.scaleX,
    scaleY: onY ? scaleBy(v.scaleY, k) : v.scaleY,
  });
  let guides: Guide[] = [];
  if (lines !== null) {
    const s = snapScale(c, f, item, lines, handle, origin, scaled(factor));
    if (s.factor > 0) {
      factor *= s.factor;
      guides = s.guides;
    }
  }
  showSnap(c, guides, '');
  const next = scaled(factor);
  const patch: Partial<Record<TransformKey, number>> = {};
  if (onX) patch.scaleX = roundTo(next.scaleX, 4);
  if (onY) patch.scaleY = roundTo(next.scaleY, 4);
  patchOverride(c.m, item.id, patch);
}

export function rebaseTransform(f: Frame, tool: TransformTool, fingers: Finger[]): void {
  'worklet';
  tool.from = inComp(f, fingers, false);
  tool.turn = 0;
  for (const item of tool.items) {
    // Position goes on from the finger; angle and size from what is on screen.
    item.base = { ...item.raw, rotation: item.shown.rotation, scaleX: item.shown.scaleX, scaleY: item.shown.scaleY };
    item.start = project(item.plane, item.raw.x, item.raw.y);
  }
}
