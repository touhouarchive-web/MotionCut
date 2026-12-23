/** Freehand strokes and the pen: new path shapes and path masks. */
import { scheduleOnRN } from 'react-native-worklets';

import type { VectorPath } from '@/engine/types';

import { draftPlane, nodesOnScreen, type Ctx, type Finger, type Frame } from './frame';
import { distance } from './gizmoMath';
import { invert3, project, unproject, type Mat3 } from './homography';
import type { Draft } from './model';
import { isSmooth, makeNode, movePart, type PathHit } from './pathEdit';
import { screenToComp } from './viewportMath';

export type FreehandTool = { kind: 'freehand'; inv: Mat3 };

export type PenTool = {
  kind: 'pen';
  inv: Mat3;
  /** Path as it was before this touch, to restore if a second finger lands. */
  before: VectorPath;
  hit: PathHit | null;
  added: boolean;
  smooth: boolean;
};

export function startFreehand(c: Ctx, f: Frame, draft: Draft, finger: Finger): FreehandTool | null {
  'worklet';
  const plane = draftPlane(c, f, draft);
  const inv = plane === null ? null : invert3(plane);
  const p = unproject(inv, screenToComp(f.map, finger));
  if (inv === null || p === null) return null;
  c.m.draft.value = { ...draft, points: [p] };
  return { kind: 'freehand', inv };
}

/** Pen: a touch either grabs an existing node, closes the path on its first one, or adds a node. */
export function startPen(c: Ctx, f: Frame, draft: Draft, finger: Finger, radius: number): PenTool | null {
  'worklet';
  const plane = draftPlane(c, f, draft);
  const inv = plane === null ? null : invert3(plane);
  const p = unproject(inv, screenToComp(f.map, finger));
  if (plane === null || inv === null || p === null) return null;
  const path = draft.path;
  const nodes = nodesOnScreen(path, plane, f.map);
  let hit: PathHit | null = null;
  let best = radius;
  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i]!;
    const d = Math.hypot(n.x - finger.x, n.y - finger.y);
    if (d < best) {
      best = d;
      hit = { part: 'node', index: i };
    }
  }
  const closing = hit !== null && hit.index === 0 && nodes.length > 2;
  if (hit !== null) {
    c.m.node.value = hit.index;
    c.m.draft.value = { ...draft, closing };
    return { kind: 'pen', inv, before: path, hit, added: false, smooth: isSmooth(path.nodes[hit.index]!) };
  }
  const next: VectorPath = { nodes: [...path.nodes, makeNode(p.x, p.y)], closed: false };
  const index = next.nodes.length - 1;
  c.m.node.value = index;
  c.m.draft.value = { ...draft, path: next, closing: false };
  return { kind: 'pen', inv, before: path, hit: { part: 'out', index }, added: true, smooth: true };
}

export function moveFreehand(c: Ctx, f: Frame, tool: FreehandTool, fingers: Finger[]): void {
  'worklet';
  const finger = fingers[0];
  const draft = c.m.draft.value;
  const p = finger === undefined ? null : unproject(tool.inv, screenToComp(f.map, finger));
  if (p === null || draft === null) return;
  // Same array on purpose: long strokes must not be copied at every touch.
  draft.points.push(p);
  c.m.draft.value = { ...draft };
}

export function movePen(c: Ctx, f: Frame, tool: PenTool, fingers: Finger[]): void {
  'worklet';
  const finger = fingers[0];
  const draft = c.m.draft.value;
  const p = finger === undefined ? null : unproject(tool.inv, screenToComp(f.map, finger));
  if (finger === undefined || p === null || draft === null || tool.hit === null) return;
  const { index } = tool.hit;
  const n = draft.path.nodes[index];
  if (n === undefined) return;
  let path: VectorPath;
  if (tool.added) {
    // Pulling right after placing a node gives it a pair of equal handles.
    path = {
      closed: false,
      nodes: draft.path.nodes.map((k, i) =>
        i === index ? { x: n.x, y: n.y, outX: p.x - n.x, outY: p.y - n.y, inX: n.x - p.x, inY: n.y - p.y } : k,
      ),
    };
  } else {
    path = movePart(draft.path, tool.hit, p, tool.smooth);
  }
  c.m.draft.value = { ...draft, path, closing: false };
}

/** dp on screen → units of the space drawings are stored in. */
function draftUnits(c: Ctx, f: Frame, draft: Draft, dp: number): number {
  'worklet';
  const plane = draftPlane(c, f, draft);
  const at = draft.points[0] ?? { x: 0, y: 0 };
  if (plane === null) return dp;
  const a = project(plane, at.x, at.y);
  const b = project(plane, at.x + 1, at.y);
  const d = project(plane, at.x, at.y + 1);
  const perUnit = Math.sqrt(Math.max(1e-9, distance(a, b) * distance(a, d))) * f.map.scale;
  return dp / (perUnit || 1);
}

export function sendStroke(c: Ctx, f: Frame, draft: Draft): void {
  'worklet';
  const sent = { ...draft, sent: true };
  c.m.draft.value = sent;
  scheduleOnRN(c.js.finishStroke, sent, f.compId, f.time, draftUnits(c, f, draft, 2.2), draftUnits(c, f, draft, 26));
}

export function sendPen(c: Ctx, f: Frame, draft: Draft): void {
  'worklet';
  const sent = { ...draft, closing: false, sent: true };
  c.m.draft.value = sent;
  c.m.node.value = -1;
  scheduleOnRN(c.js.finishPen, sent, f.compId, f.time);
}

/** Drops what a drawing touch did so far, because a second finger turned it into a zoom. */
export function abandonDrawing(c: Ctx, tool: FreehandTool | PenTool): void {
  'worklet';
  const draft = c.m.draft.value;
  if (draft === null) return;
  if (tool.kind === 'freehand') c.m.draft.value = null;
  if (tool.kind === 'pen') {
    c.m.draft.value = { ...draft, path: tool.before, closing: false };
    c.m.node.value = tool.before.nodes.length - 1;
  }
}
