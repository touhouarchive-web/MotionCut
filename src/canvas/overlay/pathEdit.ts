/** Editing vector paths node by node. Paths are treated as immutable values. */
import type { PathNode, Vec2, VectorPath } from '@/engine/types';

import type { Rect } from './gizmoMath';
import { catmullRomPath, cubicAt, type Cubic } from './pathFit';

export type PathPart = 'node' | 'in' | 'out';
export type PathHit = { part: PathPart; index: number };

export function makeNode(x: number, y: number): PathNode {
  'worklet';
  return { x, y, inX: 0, inY: 0, outX: 0, outY: 0 };
}

export function segmentCount(path: VectorPath): number {
  'worklet';
  const n = path.nodes.length;
  return n < 2 ? 0 : path.closed ? n : n - 1;
}

export function segmentAt(path: VectorPath, index: number): Cubic {
  'worklet';
  const a = path.nodes[index]!;
  const b = path.nodes[(index + 1) % path.nodes.length]!;
  return [
    { x: a.x, y: a.y },
    { x: a.x + a.outX, y: a.y + a.outY },
    { x: b.x + b.inX, y: b.y + b.inY },
    { x: b.x, y: b.y },
  ];
}

/** Tight bounds, from the curve's extremes rather than its handles. */
export function pathBounds(path: VectorPath): Rect | null {
  'worklet';
  const first = path.nodes[0];
  if (first === undefined) return null;
  const r: Rect = { left: first.x, right: first.x, top: first.y, bottom: first.y };
  const add = (x: number, y: number) => {
    r.left = Math.min(r.left, x);
    r.right = Math.max(r.right, x);
    r.top = Math.min(r.top, y);
    r.bottom = Math.max(r.bottom, y);
  };
  for (const n of path.nodes) add(n.x, n.y);
  for (let i = 0; i < segmentCount(path); i++) {
    const c = segmentAt(path, i);
    for (const axis of ['x', 'y'] as const) {
      // Roots of the derivative: a t² + b t + d = 0.
      const p0 = c[0][axis];
      const p1 = c[1][axis];
      const p2 = c[2][axis];
      const p3 = c[3][axis];
      const a = 3 * (-p0 + 3 * p1 - 3 * p2 + p3);
      const b = 6 * (p0 - 2 * p1 + p2);
      const d = 3 * (p1 - p0);
      const roots: number[] = [];
      if (Math.abs(a) < 1e-9) {
        if (Math.abs(b) > 1e-9) roots.push(-d / b);
      } else {
        const disc = b * b - 4 * a * d;
        if (disc >= 0) {
          const s = Math.sqrt(disc);
          roots.push((-b + s) / (2 * a), (-b - s) / (2 * a));
        }
      }
      for (const t of roots) {
        if (t > 0 && t < 1) {
          const p = cubicAt(c, t);
          add(p.x, p.y);
        }
      }
    }
  }
  return r;
}

export function translatePath(path: VectorPath, dx: number, dy: number): VectorPath {
  'worklet';
  return { closed: path.closed, nodes: path.nodes.map((n) => ({ ...n, x: n.x + dx, y: n.y + dy })) };
}

export function replaceNode(path: VectorPath, index: number, node: PathNode): VectorPath {
  'worklet';
  return { closed: path.closed, nodes: path.nodes.map((n, i) => (i === index ? node : n)) };
}

/** Handles lie on one line through the node, so dragging one should turn the other. */
export function isSmooth(n: PathNode): boolean {
  'worklet';
  const a = Math.hypot(n.inX, n.inY);
  const b = Math.hypot(n.outX, n.outY);
  if (a < 1e-6 || b < 1e-6) return false;
  return (n.inX * n.outX + n.inY * n.outY) / (a * b) < -0.996;
}

export function hasHandles(n: PathNode): boolean {
  'worklet';
  return Math.hypot(n.inX, n.inY) > 1e-6 || Math.hypot(n.outX, n.outY) > 1e-6;
}

/** Moves one part to an absolute point. `smooth` keeps the opposite handle in line, at its own length. */
export function movePart(path: VectorPath, hit: PathHit, to: Vec2, smooth: boolean): VectorPath {
  'worklet';
  const n = path.nodes[hit.index];
  if (n === undefined) return path;
  if (hit.part === 'node') return replaceNode(path, hit.index, { ...n, x: to.x, y: to.y });
  const x = to.x - n.x;
  const y = to.y - n.y;
  const len = Math.hypot(x, y);
  const other = hit.part === 'in' ? Math.hypot(n.outX, n.outY) : Math.hypot(n.inX, n.inY);
  const ox = smooth && len > 1e-6 ? (-x / len) * other : hit.part === 'in' ? n.outX : n.inX;
  const oy = smooth && len > 1e-6 ? (-y / len) * other : hit.part === 'in' ? n.outY : n.inY;
  return replaceNode(
    path,
    hit.index,
    hit.part === 'in'
      ? { x: n.x, y: n.y, inX: x, inY: y, outX: ox, outY: oy }
      : { x: n.x, y: n.y, inX: ox, inY: oy, outX: x, outY: y },
  );
}

/** Corner → smooth (Catmull-Rom handles) and back. */
export function toggleSmooth(path: VectorPath, index: number): VectorPath {
  'worklet';
  const n = path.nodes[index];
  if (n === undefined) return path;
  if (hasHandles(n)) return replaceNode(path, index, makeNode(n.x, n.y));
  const rounded = catmullRomPath(path.nodes, path.closed).nodes[index]!;
  return replaceNode(path, index, rounded);
}

export function removeNode(path: VectorPath, index: number): VectorPath {
  'worklet';
  const nodes = path.nodes.filter((_, i) => i !== index);
  return { nodes, closed: path.closed && nodes.length > 2 };
}

/** Splits a segment at t without changing the drawn curve. */
export function insertNode(path: VectorPath, segment: number, t: number): VectorPath {
  'worklet';
  const [p0, p1, p2, p3] = segmentAt(path, segment);
  const mix = (a: Vec2, b: Vec2): Vec2 => {
    return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
  };
  const a = mix(p0, p1);
  const b = mix(p1, p2);
  const c = mix(p2, p3);
  const d = mix(a, b);
  const e = mix(b, c);
  const mid = mix(d, e);
  const next = (segment + 1) % path.nodes.length;
  const from = path.nodes[segment]!;
  const to = path.nodes[next]!;
  if (from.outX === 0 && from.outY === 0 && to.inX === 0 && to.inY === 0) {
    // A straight line gets a plain corner, not one with handles lying along it.
    const nodes = path.nodes.slice();
    nodes.splice(segment + 1, 0, makeNode(mid.x, mid.y));
    return { nodes, closed: path.closed };
  }
  const nodes = path.nodes.map((n, i) => {
    let out = n;
    if (i === segment) out = { ...out, outX: a.x - p0.x, outY: a.y - p0.y };
    if (i === next) out = { ...out, inX: c.x - p3.x, inY: c.y - p3.y };
    return out;
  });
  nodes.splice(segment + 1, 0, {
    x: mid.x,
    y: mid.y,
    inX: d.x - mid.x,
    inY: d.y - mid.y,
    outX: e.x - mid.x,
    outY: e.y - mid.y,
  });
  return { nodes, closed: path.closed };
}

/** Nearest point on the path: which segment, where, and how far. */
export function nearestOnPath(path: VectorPath, p: Vec2): { segment: number; t: number; distance: number } | null {
  'worklet';
  let best: { segment: number; t: number; distance: number } | null = null;
  const steps = 16;
  for (let i = 0; i < segmentCount(path); i++) {
    const c = segmentAt(path, i);
    const far = (t: number) => {
      const q = cubicAt(c, t);
      return Math.hypot(q.x - p.x, q.y - p.y);
    };
    let at = 0;
    let d = far(0);
    for (let k = 1; k <= steps; k++) {
      const next = far(k / steps);
      if (next < d) {
        d = next;
        at = k / steps;
      }
    }
    // Close in on the minimum around the best sample.
    for (let span = 0.5 / steps; span > 1e-5; span /= 2) {
      for (const t of [at - span, at + span]) {
        if (t < 0 || t > 1) continue;
        const next = far(t);
        if (next < d) {
          d = next;
          at = t;
        }
      }
    }
    if (best === null || d < best.distance) best = { segment: i, t: at, distance: d };
  }
  return best;
}

/**
 * What a finger picks up. `screen` holds the node positions already mapped to
 * the screen, handles included. Handles are offered only for the selected node
 * and win over it, because they start on top of it.
 */
export function pickPathPart(screen: ScreenNode[], selected: number, p: Vec2, radius: number): PathHit | null {
  'worklet';
  let best: PathHit | null = null;
  let bestDistance = radius;
  const active = screen[selected];
  if (active !== undefined) {
    for (const part of ['out', 'in'] as const) {
      const h = part === 'in' ? active.in : active.out;
      if (h === null) continue;
      const d = Math.hypot(h.x - p.x, h.y - p.y);
      if (d < bestDistance) {
        best = { part, index: selected };
        bestDistance = d;
      }
    }
  }
  for (let i = 0; i < screen.length; i++) {
    const n = screen[i]!;
    const d = Math.hypot(n.x - p.x, n.y - p.y);
    if (d < bestDistance) {
      best = { part: 'node', index: i };
      bestDistance = d;
    }
  }
  return best;
}

/** A node on screen; a handle too short to grab is null. */
export type ScreenNode = { x: number; y: number; in: Vec2 | null; out: Vec2 | null };

export function screenNodes(path: VectorPath, map: (x: number, y: number) => Vec2, minHandle = 6): ScreenNode[] {
  'worklet';
  return path.nodes.map((n) => {
    const at = map(n.x, n.y);
    const i = map(n.x + n.inX, n.y + n.inY);
    const o = map(n.x + n.outX, n.y + n.outY);
    return {
      x: at.x,
      y: at.y,
      in: Math.hypot(i.x - at.x, i.y - at.y) < minHandle ? null : i,
      out: Math.hypot(o.x - at.x, o.y - at.y) < minHandle ? null : o,
    };
  });
}
