/**
 * Editing the active mask and the nodes of paths. Overrides can't carry these
 * values, so they go to the store while the finger moves (at most once a frame)
 * and `live` keeps the outline under the finger until the scene catches up.
 */
import { scheduleOnRN } from 'react-native-worklets';

import type { ID, Vec2, VectorPath } from '@/engine/types';

import {
  inComp,
  liveFor,
  showSnap,
  snapReach,
  toLayer,
  type Ctx,
  type EditablePath,
  type Finger,
  type Frame,
} from './frame';
import { angleTurn, applySimilarity, distance, roundTo, similarity, unwrapDegrees } from './gizmoMath';
import { invert3, project, unproject, type Mat3 } from './homography';
import type { LayerInfo } from './layerInfo';
import { dragMaskHandle, maskValuesAt, toMaskSpace, type MaskHandleId, type MaskValues } from './maskMath';
import type { LiveEdit, StoreEdit } from './model';
import { isSmooth, movePart, type PathHit } from './pathEdit';
import { snapRotation } from './snapMath';
import { PINCH_SNAP_DEGREES } from './transformTool';
import { screenToComp } from './viewportMath';

export type MaskTool = {
  kind: 'mask';
  layerId: ID;
  maskId: ID;
  handle: MaskHandleId | null;
  base: MaskValues;
  basePath: VectorPath | null;
  inv: Mat3;
  /** Fingers in layer space. */
  from: Vec2[];
  turn: number;
  pinched: boolean;
  changed: boolean;
};

export type NodeTool = {
  kind: 'node';
  layerId: ID;
  maskId: ID | null;
  hit: PathHit;
  base: VectorPath;
  smooth: boolean;
  /** Composition px → path space. */
  inv: Mat3;
  from: Vec2;
  changed: boolean;
};

export function startMask(
  c: Ctx,
  f: Frame,
  info: LayerInfo,
  maskId: ID,
  handle: MaskHandleId | null,
  fingers: Finger[],
): MaskTool | null {
  'worklet';
  const mask = info.layer.masks.find((m) => m.id === maskId);
  const inv = invert3(info.plane);
  if (mask === undefined || inv === null) return null;
  const live = liveFor(c.m.live.value, info.id, maskId);
  c.m.busy.value = [info.id];
  scheduleOnRN(c.js.beginEdit);
  return {
    kind: 'mask',
    layerId: info.id,
    maskId,
    handle,
    base: maskValuesAt(mask, info.localTime, live?.values ?? null),
    basePath: live?.path ?? mask.path,
    inv,
    from: toLayer(inv, inComp(f, fingers, true)),
    turn: 0,
    pinched: false,
    changed: false,
  };
}

/** Scales a path mask's nodes around the mask's own centre. */
function scalePath(path: VectorPath, k: number): VectorPath {
  'worklet';
  return {
    closed: path.closed,
    nodes: path.nodes.map((n) => ({
      x: n.x * k,
      y: n.y * k,
      inX: n.inX * k,
      inY: n.inY * k,
      outX: n.outX * k,
      outY: n.outY * k,
    })),
  };
}

export function maskEdit(f: Frame, live: LiveEdit): StoreEdit {
  'worklet';
  const values: Record<string, number> = {};
  const v = live.values;
  if (v !== null) {
    for (const key in v) values[`masks.${live.maskId}.${key}`] = v[key as keyof MaskValues]!;
  }
  return {
    compId: f.compId,
    time: f.time,
    props: v === null ? [] : [{ layerId: live.layerId, values }],
    path: live.path === null ? null : { layerId: live.layerId, maskId: live.maskId, path: live.path },
  };
}

/** Only what the gesture really changes gets written, so an animated mask gains no needless keyframes. */
function maskKeys(handle: MaskHandleId | null, pinched: boolean): (keyof MaskValues)[] {
  'worklet';
  switch (handle) {
    case null:
      return pinched ? ['x', 'y', 'width', 'height', 'rotation', 'cornerRadius'] : ['x', 'y'];
    case 'rotate':
      return ['rotation'];
    case 'feather':
      return ['feather'];
    case 'radius':
      return ['cornerRadius'];
    case 'l':
    case 'r':
      return ['width'];
    case 't':
    case 'b':
      return ['height'];
    default:
      return ['width', 'height'];
  }
}

export function moveMask(c: Ctx, f: Frame, tool: MaskTool, fingers: Finger[]): void {
  'worklet';
  const to = toLayer(tool.inv, inComp(f, fingers, false));
  const first = to[0];
  const start = tool.from[0];
  if (first === undefined || start === undefined) return;
  const base = tool.base;
  let next: MaskValues;
  let path: VectorPath | null = null;
  let snapped = '';
  const snapping = c.m.snapping.value;

  if (tool.handle === 'rotate') {
    tool.turn = unwrapDegrees(tool.turn, angleTurn({ x: base.x, y: base.y }, start, first));
    const r = snapping ? snapRotation(base.rotation + tool.turn) : { value: base.rotation + tool.turn, snapped: false };
    if (r.snapped) snapped = `r${Math.round(r.value)}`;
    next = { ...base, rotation: r.value };
  } else if (tool.handle !== null) {
    next = dragMaskHandle(tool.handle, base, toMaskSpace(base, start), toMaskSpace(base, first));
  } else {
    const s = similarity(tool.from, to);
    const pinch = tool.from.length > 1 && to.length > 1;
    if (pinch) {
      tool.pinched = true;
      tool.turn = unwrapDegrees(tool.turn, s.rotation);
    }
    const centre = applySimilarity(pinch ? { ...s, rotation: tool.turn } : s, { x: base.x, y: base.y });
    next = { ...base, x: centre.x, y: centre.y };
    if (pinch) {
      next.width = Math.max(2, base.width * s.factor);
      next.height = Math.max(2, base.height * s.factor);
      next.cornerRadius = base.cornerRadius * s.factor;
      const r = snapping ? snapRotation(base.rotation + tool.turn, PINCH_SNAP_DEGREES) : { value: base.rotation + tool.turn, snapped: false };
      if (r.snapped) snapped = `r${Math.round(r.value)}`;
      next.rotation = r.value;
      if (tool.basePath !== null) path = scalePath(tool.basePath, s.factor);
    }
    if (snapping) {
      // The middle of the layer; `reach` is measured on the layer's own scale.
      const c0 = project(tool.inv, 0, 0);
      const c1 = project(tool.inv, snapReach(f), 0);
      const reach = distance(c0, c1);
      if (Math.abs(next.x) < reach) {
        next.x = 0;
        snapped += 'x';
      }
      if (Math.abs(next.y) < reach) {
        next.y = 0;
        snapped += 'y';
      }
    }
  }
  showSnap(c, [], snapped);

  const changed: Partial<MaskValues> = {};
  for (const key of maskKeys(tool.handle, tool.pinched)) changed[key] = roundTo(next[key], 2);
  const before = liveFor(c.m.live.value, tool.layerId, tool.maskId);
  const live: LiveEdit = {
    layerId: tool.layerId,
    maskId: tool.maskId,
    values: { ...before?.values, ...changed },
    path: path ?? before?.path ?? null,
  };
  tool.changed = true;
  c.m.live.value = live;
  scheduleOnRN(c.js.liveEdit, maskEdit(f, live));
}

export function rebaseMask(c: Ctx, f: Frame, tool: MaskTool, fingers: Finger[]): void {
  'worklet';
  const live = liveFor(c.m.live.value, tool.layerId, tool.maskId);
  tool.from = toLayer(tool.inv, inComp(f, fingers, false));
  tool.turn = 0;
  if (live !== null) {
    tool.base = { ...tool.base, ...live.values };
    tool.basePath = live.path ?? tool.basePath;
  }
}

export function startNode(c: Ctx, f: Frame, target: EditablePath, hit: PathHit, finger: Finger): NodeTool | null {
  'worklet';
  const inv = invert3(target.plane);
  const node = target.path.nodes[hit.index];
  if (inv === null || node === undefined) return null;
  const from = unproject(inv, screenToComp(f.map, { x: finger.x0, y: finger.y0 }));
  if (from === null) return null;
  c.m.busy.value = [target.layerId];
  scheduleOnRN(c.js.beginEdit);
  return {
    kind: 'node',
    layerId: target.layerId,
    maskId: target.maskId,
    hit,
    base: target.path,
    smooth: isSmooth(node),
    inv,
    from,
    changed: false,
  };
}

export function moveNode(c: Ctx, f: Frame, tool: NodeTool, fingers: Finger[]): void {
  'worklet';
  const finger = fingers[0];
  const at = finger === undefined ? null : unproject(tool.inv, screenToComp(f.map, finger));
  const n = tool.base.nodes[tool.hit.index];
  if (at === null || n === undefined) return;
  const part = tool.hit.part;
  const x = n.x + (part === 'in' ? n.inX : part === 'out' ? n.outX : 0) + at.x - tool.from.x;
  const y = n.y + (part === 'in' ? n.inY : part === 'out' ? n.outY : 0) + at.y - tool.from.y;
  const moved = movePart(tool.base, tool.hit, { x: roundTo(x, 2), y: roundTo(y, 2) }, tool.smooth);
  const before = liveFor(c.m.live.value, tool.layerId, tool.maskId);
  const live: LiveEdit = { layerId: tool.layerId, maskId: tool.maskId, values: before?.values ?? null, path: moved };
  tool.changed = true;
  c.m.live.value = live;
  scheduleOnRN(c.js.liveEdit, maskEdit(f, live));
}
