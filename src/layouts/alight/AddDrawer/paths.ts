import type { PathNode, VectorPath } from '@/engine/types';

/** Vector paths drawn in code. Units are px from the layer's centre. */
export const corner = (x: number, y: number): PathNode => ({ x, y, inX: 0, inY: 0, outX: 0, outY: 0 });

/** A node with one straight tangent through it. */
export const smooth = (x: number, y: number, dx: number, dy: number): PathNode => ({
  x,
  y,
  inX: -dx,
  inY: -dy,
  outX: dx,
  outY: dy,
});

export function polyline(points: [number, number][], closed = false): VectorPath {
  return { nodes: points.map(([x, y]) => corner(x, y)), closed };
}

export function line(x1: number, y1: number, x2: number, y2: number): VectorPath {
  return polyline([
    [x1, y1],
    [x2, y2],
  ]);
}

export function triangle(size: number): VectorPath {
  const h = (size * Math.sqrt(3)) / 2;
  return polyline(
    [
      [0, -h / 2],
      [size / 2, h / 2],
      [-size / 2, h / 2],
    ],
    true,
  );
}

export function heart(size: number): VectorPath {
  const s = size / 2;
  return {
    closed: true,
    nodes: [
      { x: 0, y: -s * 0.45, inX: s * 0.12, inY: -s * 0.4, outX: -s * 0.12, outY: -s * 0.4 },
      { x: -s, y: -s * 0.3, inX: 0, inY: -s * 0.5, outX: 0, outY: s * 0.55 },
      { x: 0, y: s * 0.9, inX: -s * 0.25, inY: -s * 0.25, outX: s * 0.25, outY: -s * 0.25 },
      { x: s, y: -s * 0.3, inX: 0, inY: s * 0.55, outX: 0, outY: -s * 0.5 },
    ],
  };
}
