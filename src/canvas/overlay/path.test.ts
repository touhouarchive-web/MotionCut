import { describe, expect, it } from 'vitest';

import type { Vec2, VectorPath } from '@/engine/types';

import {
  insertNode,
  isSmooth,
  makeNode,
  movePart,
  nearestOnPath,
  pathBounds,
  pickPathPart,
  removeNode,
  screenNodes,
  segmentAt,
  segmentCount,
  toggleSmooth,
  translatePath,
} from './pathEdit';
import { catmullRomPath, cubicAt, rdp, resample, smooth, strokeLength, strokeToPath } from './pathFit';

/** Repeatable jitter, so failures can be reproduced. */
function noise(seed: number) {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647 - 0.5;
  };
}
/** Largest distance from a true curve's samples to the fitted path. */
function deviation(path: VectorPath, truth: Vec2[]): number {
  return Math.max(...truth.map((p) => nearestOnPath(path, p)!.distance));
}
const arc = (n: number, r: number, from: number, to: number): Vec2[] =>
  Array.from({ length: n }, (_, i) => {
    const a = from + ((to - from) * i) / (n - 1);
    return { x: Math.cos(a) * r, y: Math.sin(a) * r };
  });

describe('stroke clean-up', () => {
  it('resamples evenly and keeps both ends', () => {
    const pts = resample([{ x: 0, y: 0 }, { x: 3, y: 0 }, { x: 10, y: 0 }], 2);
    expect(pts[0]).toEqual({ x: 0, y: 0 });
    expect(pts[pts.length - 1]).toEqual({ x: 10, y: 0 });
    for (let i = 1; i < pts.length; i++) expect(pts[i]!.x - pts[i - 1]!.x).toBeCloseTo(2);
    expect(strokeLength(pts)).toBeCloseTo(10);
  });

  it('smooths without moving the ends', () => {
    const pts = smooth([{ x: 0, y: 0 }, { x: 1, y: 4 }, { x: 2, y: 0 }], 2);
    expect(pts[0]).toEqual({ x: 0, y: 0 });
    expect(pts[2]).toEqual({ x: 2, y: 0 });
    expect(pts[1]!.y).toBeLessThan(4);
  });

  it('RDP keeps corners and drops points on straight runs', () => {
    const pts: Vec2[] = [];
    for (let i = 0; i <= 50; i++) pts.push({ x: i, y: 0 });
    for (let i = 1; i <= 50; i++) pts.push({ x: 50, y: i });
    expect(rdp(pts, 0.5)).toEqual([{ x: 0, y: 0 }, { x: 50, y: 0 }, { x: 50, y: 50 }]);
  });

  it('RDP handles a stroke that returns along itself', () => {
    const pts = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 0, y: 0 }];
    expect(rdp(pts, 1)).toHaveLength(3);
  });
});

describe('strokeToPath', () => {
  it('ignores taps', () => {
    expect(strokeToPath([], { tolerance: 2 })).toBeNull();
    expect(strokeToPath([{ x: 1, y: 1 }, { x: 1.5, y: 1 }], { tolerance: 2 })).toBeNull();
  });

  it('turns a straight stroke into two nodes', () => {
    const r = noise(7);
    const pts = Array.from({ length: 80 }, (_, i) => ({ x: i * 5, y: i * 2 + r() }));
    const path = strokeToPath(pts, { tolerance: 3 })!;
    expect(path.closed).toBe(false);
    expect(path.nodes.length).toBeLessThanOrEqual(3);
    expect(deviation(path, pts)).toBeLessThan(4);
  });

  it('fits a shaky arc closely with few nodes', () => {
    const r = noise(42);
    const truth = arc(200, 300, 0, Math.PI * 1.2);
    const path = strokeToPath(truth.map((p) => ({ x: p.x + r() * 4, y: p.y + r() * 4 })), { tolerance: 4 })!;
    expect(path.nodes.length).toBeLessThanOrEqual(8);
    expect(deviation(path, truth)).toBeLessThan(6);
  });

  it('keeps the corners of a zigzag', () => {
    const corners = [{ x: 0, y: 0 }, { x: 200, y: 150 }, { x: 400, y: 0 }, { x: 600, y: 150 }];
    const pts: Vec2[] = [];
    for (let k = 0; k < 3; k++) {
      for (let i = 0; i < 40; i++) {
        const t = i / 40;
        pts.push({ x: corners[k]!.x + (corners[k + 1]!.x - corners[k]!.x) * t, y: corners[k]!.y + (corners[k + 1]!.y - corners[k]!.y) * t });
      }
    }
    pts.push(corners[3]!);
    const path = strokeToPath(pts, { tolerance: 3 })!;
    for (const c of corners) {
      expect(Math.min(...path.nodes.map((n) => Math.hypot(n.x - c.x, n.y - c.y)))).toBeLessThan(8);
    }
    expect(path.nodes.length).toBeLessThanOrEqual(8);
  });

  it('closes a loop smoothly when the ends meet', () => {
    const r = noise(3);
    const truth = arc(240, 200, 0, Math.PI * 2 - 0.06);
    const path = strokeToPath(truth.map((p) => ({ x: p.x + r() * 3, y: p.y + r() * 3 })), { tolerance: 4, closeDistance: 30 })!;
    expect(path.closed).toBe(true);
    expect(isSmooth(path.nodes[0]!)).toBe(true);
    expect(deviation(path, truth)).toBeLessThan(9);
    expect(path.nodes.length).toBeLessThanOrEqual(10);
  });

  it('gives finite numbers for repeated and wild input', () => {
    const r = noise(11);
    for (let k = 0; k < 30; k++) {
      const pts = Array.from({ length: 3 + k * 9 }, () => ({ x: r() * 800, y: r() * 800 }));
      pts.push(pts[pts.length - 1]!, pts[pts.length - 1]!, { x: NaN, y: 0 });
      const path = strokeToPath(pts, { tolerance: 3, closeDistance: 40 });
      for (const n of path?.nodes ?? []) {
        for (const v of [n.x, n.y, n.inX, n.inY, n.outX, n.outY]) expect(Number.isFinite(v)).toBe(true);
      }
    }
  });
});

describe('path editing', () => {
  const square: VectorPath = {
    closed: true,
    nodes: [makeNode(0, 0), makeNode(100, 0), makeNode(100, 100), makeNode(0, 100)],
  };
  const curve = catmullRomPath([{ x: 0, y: 0 }, { x: 100, y: 80 }, { x: 220, y: -20 }], false);

  it('counts segments', () => {
    expect(segmentCount(square)).toBe(4);
    expect(segmentCount(curve)).toBe(2);
    expect(segmentCount({ nodes: [makeNode(0, 0)], closed: true })).toBe(0);
  });

  it('measures the curve, not its handles', () => {
    const bump: VectorPath = {
      closed: false,
      nodes: [{ ...makeNode(0, 0), outX: 0, outY: 100 }, { ...makeNode(100, 0), inX: 0, inY: 100 }],
    };
    expect(pathBounds(bump)).toEqual({ left: 0, top: 0, right: 100, bottom: 75 });
    expect(pathBounds({ nodes: [], closed: false })).toBeNull();
    expect(pathBounds(translatePath(square, 10, -5))).toEqual({ left: 10, top: -5, right: 110, bottom: 95 });
  });

  it('inserting a node does not change the drawn curve', () => {
    for (const path of [curve, square]) {
      for (let seg = 0; seg < segmentCount(path); seg++) {
        const next = insertNode(path, seg, 0.3);
        expect(next.nodes).toHaveLength(path.nodes.length + 1);
        const before = segmentAt(path, seg);
        for (let k = 0; k <= 10; k++) {
          const p = cubicAt(before, k / 10);
          expect(nearestOnPath(next, p)!.distance).toBeLessThan(0.05);
        }
      }
    }
  });

  it('dragging a smooth handle turns the opposite one but keeps its length', () => {
    const n = curve.nodes[1]!;
    const before = Math.hypot(n.inX, n.inY);
    const moved = movePart(curve, { part: 'out', index: 1 }, { x: n.x, y: n.y + 50 }, true).nodes[1]!;
    expect(moved.outX).toBeCloseTo(0);
    expect(moved.outY).toBeCloseTo(50);
    expect(moved.inX).toBeCloseTo(0);
    expect(moved.inY).toBeCloseTo(-before);
    const broken = movePart(curve, { part: 'out', index: 1 }, { x: n.x, y: n.y + 50 }, false).nodes[1]!;
    expect(broken.inX).toBe(n.inX);
  });

  it('toggles corners and removes nodes', () => {
    const round = toggleSmooth(square, 1);
    expect(isSmooth(round.nodes[1]!)).toBe(true);
    expect(toggleSmooth(round, 1).nodes[1]).toEqual(square.nodes[1]);
    expect(removeNode(square, 0).nodes).toHaveLength(3);
    expect(removeNode(removeNode(square, 0), 0).closed).toBe(false);
  });

  it('offers handles only on the selected node', () => {
    const s = screenNodes(curve, (x, y) => ({ x, y }));
    const h = s[1]!.out!;
    expect(pickPathPart(s, 1, h, 20)).toEqual({ part: 'out', index: 1 });
    expect(pickPathPart(s, 0, h, 20)).toBeNull();
    expect(pickPathPart(s, 0, { x: 103, y: 78 }, 20)).toEqual({ part: 'node', index: 1 });
  });
});
