/** Transform gizmo geometry. Pure functions; every one runs on the UI thread. */
import type { Vec2 } from '@/engine/types';

import { project, type Mat3 } from './homography';
import type { Size } from './viewportMath';

/** Content bounds in layer space (origin at the layer's centre). */
export type Rect = { left: number; top: number; right: number; bottom: number };
/** Top-left, top-right, bottom-right, bottom-left of the content, wherever they land. */
export type Quad = [Vec2, Vec2, Vec2, Vec2];

export type CornerId = 'tl' | 'tr' | 'br' | 'bl';
export type SideId = 't' | 'r' | 'b' | 'l';
/** Corner buttons of the simple look. They are tapped, not dragged. */
export type BoxButtonId = 'delete' | 'edit' | 'duplicate';
/** 'rotate' is the zone outside the corners, 'pivot' the anchor point, 'turnScale' turns and scales at once. */
export type GizmoHandleId = CornerId | SideId | 'rotate' | 'pivot' | 'turnScale' | BoxButtonId;
export type Handle<T extends string = string> = {
  id: T;
  x: number;
  y: number;
  /** Direction of the side a pill-shaped handle lies on, degrees. */
  angle: number;
};

/** Touch radius: a 44 dp target around a small visual. */
export const HIT_RADIUS = 22;
/** Distance of a mask's rotate and feather handles from its side, dp. */
export const OUTER_GAP = 30;
/** Sides shorter than this on screen get no side handles, so the layer stays draggable. */
export const MIN_SIDE_FOR_HANDLE = 66;
export const MIN_SCALE = 0.01;
export const MAX_SCALE = 100;

const DEG = 180 / Math.PI;

export function rectOfSize(width: number, height: number): Rect {
  'worklet';
  return { left: -width / 2, top: -height / 2, right: width / 2, bottom: height / 2 };
}

export function rectQuad(plane: Mat3, r: Rect): Quad {
  'worklet';
  return [
    project(plane, r.left, r.top),
    project(plane, r.right, r.top),
    project(plane, r.right, r.bottom),
    project(plane, r.left, r.bottom),
  ];
}

export function mapQuad(q: Quad, scale: number, x: number, y: number): Quad {
  'worklet';
  return [
    { x: q[0].x * scale + x, y: q[0].y * scale + y },
    { x: q[1].x * scale + x, y: q[1].y * scale + y },
    { x: q[2].x * scale + x, y: q[2].y * scale + y },
    { x: q[3].x * scale + x, y: q[3].y * scale + y },
  ];
}

export function quadBounds(q: Quad): Rect {
  'worklet';
  return {
    left: Math.min(q[0].x, q[1].x, q[2].x, q[3].x),
    top: Math.min(q[0].y, q[1].y, q[2].y, q[3].y),
    right: Math.max(q[0].x, q[1].x, q[2].x, q[3].x),
    bottom: Math.max(q[0].y, q[1].y, q[2].y, q[3].y),
  };
}

export function distance(a: Vec2, b: Vec2): number {
  'worklet';
  return Math.hypot(a.x - b.x, a.y - b.y);
}

export function midpoint(a: Vec2, b: Vec2): Vec2 {
  'worklet';
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

export function quadCentre(q: Quad): Vec2 {
  'worklet';
  return { x: (q[0].x + q[1].x + q[2].x + q[3].x) / 4, y: (q[0].y + q[1].y + q[2].y + q[3].y) / 4 };
}

/** Works for mirrored quads too. */
export function pointInQuad(q: Quad, p: Vec2): boolean {
  'worklet';
  let positive = 0;
  let negative = 0;
  for (let i = 0; i < 4; i++) {
    const a = q[i]!;
    const b = q[(i + 1) % 4]!;
    const cross = (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
    if (cross > 0) positive++;
    else if (cross < 0) negative++;
  }
  return positive === 0 || negative === 0;
}

// ───────────────────────────── Fingers ─────────────────────────────

/** To (-180, 180]. */
export function wrapDegrees(d: number): number {
  'worklet';
  const w = d - 360 * Math.floor((d + 180) / 360);
  return w === -180 ? 180 : w;
}

/** Continues `total` to the angle congruent with `next`, so several turns add up. */
export function unwrapDegrees(total: number, next: number): number {
  'worklet';
  return total + wrapDegrees(next - total);
}

/** What one or two fingers did since the gesture (or the last finger change) began. */
export type Similarity = { factor: number; rotation: number; from: Vec2; to: Vec2 };

export function similarity(from: Vec2[], to: Vec2[]): Similarity {
  'worklet';
  const a0 = from[0];
  const a1 = to[0];
  if (a0 === undefined || a1 === undefined) {
    return { factor: 1, rotation: 0, from: { x: 0, y: 0 }, to: { x: 0, y: 0 } };
  }
  const b0 = from[1];
  const b1 = to[1];
  if (b0 === undefined || b1 === undefined) return { factor: 1, rotation: 0, from: a0, to: a1 };
  const d0 = Math.max(1, distance(a0, b0));
  const d1 = Math.max(1, distance(a1, b1));
  const turn = (Math.atan2(b1.y - a1.y, b1.x - a1.x) - Math.atan2(b0.y - a0.y, b0.x - a0.x)) * DEG;
  return { factor: d1 / d0, rotation: wrapDegrees(turn), from: midpoint(a0, b0), to: midpoint(a1, b1) };
}

/** Where a point fixed to the fingers' plane goes. */
export function applySimilarity(s: Similarity, p: Vec2): Vec2 {
  'worklet';
  const r = s.rotation / DEG;
  const dx = (p.x - s.from.x) * s.factor;
  const dy = (p.y - s.from.y) * s.factor;
  return {
    x: s.to.x + dx * Math.cos(r) - dy * Math.sin(r),
    y: s.to.y + dx * Math.sin(r) + dy * Math.cos(r),
  };
}

export function angleTurn(centre: Vec2, from: Vec2, to: Vec2): number {
  'worklet';
  return wrapDegrees(
    (Math.atan2(to.y - centre.y, to.x - centre.x) - Math.atan2(from.y - centre.y, from.x - centre.x)) * DEG,
  );
}

// ───────────────────────────── Handles ─────────────────────────────

/** Uniform scale that keeps the dragged point under the finger, all in layer space. */
export function cornerFactor(anchor: Vec2, from: Vec2, to: Vec2): number {
  'worklet';
  const ax = from.x - anchor.x;
  const ay = from.y - anchor.y;
  const len = ax * ax + ay * ay;
  if (len < 1e-6) return 1;
  return ((to.x - anchor.x) * ax + (to.y - anchor.y) * ay) / len;
}

/** One-axis version; `at` values are coordinates on that axis. */
export function sideFactor(anchorAt: number, fromAt: number, toAt: number): number {
  'worklet';
  const len = fromAt - anchorAt;
  if (Math.abs(len) < 1e-3) return 1;
  return (toAt - anchorAt) / len;
}

/** Multiplies, never crossing or reaching zero: a flip stays the user's explicit choice. */
export function scaleBy(base: number, factor: number): number {
  'worklet';
  const sign = base < 0 ? -1 : 1;
  const size = Math.abs(base) * Math.max(0, Number.isFinite(factor) ? factor : 1);
  return sign * Math.min(MAX_SCALE, Math.max(MIN_SCALE, size));
}

/**
 * Reference point for a scale drag. When the anchor sits on the handle itself the
 * factor would blow up, so the opposite handle takes over as the measuring point.
 */
export function scaleOrigin(anchor: Vec2, handle: Vec2, opposite: Vec2): Vec2 {
  'worklet';
  const reach = distance(handle, opposite);
  return distance(anchor, handle) < reach * 0.12 ? opposite : anchor;
}

export function handlePoint(r: Rect, id: CornerId | SideId): Vec2 {
  'worklet';
  const cx = (r.left + r.right) / 2;
  const cy = (r.top + r.bottom) / 2;
  const x = id === 'tl' || id === 'bl' || id === 'l' ? r.left : id === 'tr' || id === 'br' || id === 'r' ? r.right : cx;
  const y = id === 'tl' || id === 'tr' || id === 't' ? r.top : id === 'bl' || id === 'br' || id === 'b' ? r.bottom : cy;
  return { x, y };
}

export function oppositeHandle(id: CornerId | SideId): CornerId | SideId {
  'worklet';
  switch (id) {
    case 'tl': return 'br';
    case 'tr': return 'bl';
    case 'br': return 'tl';
    case 'bl': return 'tr';
    case 't': return 'b';
    case 'b': return 't';
    case 'l': return 'r';
    case 'r': return 'l';
  }
}

/** Nearest handle within reach; earlier entries win ties. */
export function pickHandle<T extends string>(handles: Handle<T>[], p: Vec2): T | null {
  'worklet';
  let best: T | null = null;
  let bestDistance = HIT_RADIUS;
  for (const h of handles) {
    const d = Math.hypot(h.x - p.x, h.y - p.y);
    if (d < bestDistance) {
      best = h.id;
      bestDistance = d;
    }
  }
  return best;
}

/** Corner and side handles of the full gizmo, and the pivot where it can be taken hold of directly. */
export function transformHandles(q: Quad, pivot: Vec2): Handle<GizmoHandleId>[] {
  'worklet';
  const at = (id: GizmoHandleId, p: Vec2): Handle<GizmoHandleId> => ({ id, x: p.x, y: p.y, angle: 0 });
  const out = [at('tl', q[0]), at('tr', q[1]), at('br', q[2]), at('bl', q[3])];
  // The top and bottom handles need a wide layer, the left and right ones a tall layer.
  if (Math.min(distance(q[0], q[1]), distance(q[3], q[2])) >= MIN_SIDE_FOR_HANDLE) {
    out.push(at('t', midpoint(q[0], q[1])), at('b', midpoint(q[3], q[2])));
  }
  if (Math.min(distance(q[0], q[3]), distance(q[1], q[2])) >= MIN_SIDE_FOR_HANDLE) {
    out.push(at('l', midpoint(q[0], q[3])), at('r', midpoint(q[1], q[2])));
  }
  // Inside the layer a touch on the pivot must keep moving the layer.
  if (!pointInQuad(q, pivot)) out.push(at('pivot', pivot));
  return out;
}

/**
 * The handle of the full gizmo at `p`. Inside a small layer the handles reach
 * less far, or there would be no spot left to drag the layer itself.
 */
export function pickTransformHandle(q: Quad, handles: Handle<GizmoHandleId>[], p: Vec2): GizmoHandleId | null {
  'worklet';
  const id = pickHandle(handles, p);
  if (id === null || !pointInQuad(q, p)) return id;
  const short = Math.min(distance(q[0], q[1]), distance(q[1], q[2]), distance(q[2], q[3]), distance(q[3], q[0]));
  const h = handles.find((k) => k.id === id);
  return h !== undefined && distance(h, p) > short * 0.3 ? null : id;
}

const TURN_ZONE_FROM = 15;
const TURN_ZONE_TO = 58;

/** Just outside a corner, beyond both of its sides: a drag from there turns the layer. */
export function inTurnZone(q: Quad, p: Vec2): boolean {
  'worklet';
  for (let i = 0; i < 4; i++) {
    const c = q[i]!;
    const d = distance(c, p);
    if (d < TURN_ZONE_FROM || d > TURN_ZONE_TO) continue;
    let outside = true;
    for (const other of [q[(i + 1) % 4]!, q[(i + 3) % 4]!]) {
      const len = Math.max(1e-3, distance(c, other));
      if (((p.x - c.x) * (c.x - other.x) + (p.y - c.y) * (c.y - other.y)) / len < 4) outside = false;
    }
    if (outside) return true;
  }
  return false;
}

// ───────────────────────────── The simple look ─────────────────────────────

export function isBoxButton(id: GizmoHandleId): id is BoxButtonId {
  'worklet';
  return id === 'delete' || id === 'edit' || id === 'duplicate';
}

/**
 * Content bounds with `pad` dp of air around them on screen, and with sides of at
 * least `least` dp, so that the corner buttons of a tiny layer stay apart.
 * `q` is where the bounds are on screen.
 */
export function roomyRect(r: Rect, q: Quad, pad: number, least: number): Rect {
  'worklet';
  const wide = Math.max(1e-3, (distance(q[0], q[1]) + distance(q[3], q[2])) / 2);
  const tall = Math.max(1e-3, (distance(q[0], q[3]) + distance(q[1], q[2])) / 2);
  const dx = (Math.max(pad, (least - wide) / 2) * (r.right - r.left)) / wide;
  const dy = (Math.max(pad, (least - tall) / 2) * (r.bottom - r.top)) / tall;
  return { left: r.left - dx, top: r.top - dy, right: r.right + dx, bottom: r.bottom + dy };
}

/** Delete, edit, duplicate and turn + scale on the corners, pulled inside the view when a corner is off it. */
export function boxHandles(q: Quad, view: Size, editable: boolean): Handle<GizmoHandleId>[] {
  'worklet';
  const margin = 15;
  const at = (id: GizmoHandleId, p: Vec2): Handle<GizmoHandleId> => ({
    id,
    x: Math.min(view.width - margin, Math.max(margin, p.x)),
    y: Math.min(view.height - margin, Math.max(margin, p.y)),
    angle: 0,
  });
  const out = [at('turnScale', q[2]), at('delete', q[0]), at('duplicate', q[3])];
  if (editable) out.push(at('edit', q[1]));
  return out;
}

/** The quad reaches from one side of the frame to the other, as a fitted clip does. */
export function spansFrame(q: Quad, frame: Rect): boolean {
  'worklet';
  const b = quadBounds(q);
  const slack = 1;
  const across = b.left <= frame.left + slack && b.right >= frame.right - slack;
  const down = b.top <= frame.top + slack && b.bottom >= frame.bottom - slack;
  return across || down;
}

/** The whole frame lies inside the quad, so none of the quad's sides can be seen. */
export function hidesFrame(q: Quad, frame: Rect): boolean {
  'worklet';
  return (
    pointInQuad(q, { x: frame.left, y: frame.top }) &&
    pointInQuad(q, { x: frame.right, y: frame.top }) &&
    pointInQuad(q, { x: frame.right, y: frame.bottom }) &&
    pointInQuad(q, { x: frame.left, y: frame.bottom })
  );
}

export function roundTo(v: number, decimals: number): number {
  'worklet';
  const k = Math.pow(10, decimals);
  const r = Math.round(v * k) / k;
  return r === 0 ? 0 : r;
}
