import { valueAt } from '@/engine/propertyPath';
import type { PathNode, ShapeLayer, VectorPath } from '@/engine/types';

/** Distance of a Bézier handle that makes a quarter circle of radius 1. */
const KAPPA = 0.5522847498;

const node = (x: number, y: number, inX = 0, inY = 0, outX = 0, outY = 0): PathNode => ({ x, y, inX, inY, outX, outY });

/** The outline a parametric shape has at `time`, as editable points. */
export function shapeOutline(layer: ShapeLayer, time: number): VectorPath {
  const read = (key: string) => Number(valueAt(layer, `shape.${key}`, time));
  const w = read('width') / 2;
  const h = read('height') / 2;
  switch (layer.shape.kind) {
    case 'path':
      return layer.shape.path ?? { nodes: [], closed: true };
    case 'ellipse': {
      const kx = w * KAPPA;
      const ky = h * KAPPA;
      return {
        closed: true,
        // Clockwise from the right, where the parametric ellipse starts too, so a trimmed outline looks the same.
        nodes: [
          node(w, 0, 0, -ky, 0, ky),
          node(0, h, kx, 0, -kx, 0),
          node(-w, 0, 0, ky, 0, -ky),
          node(0, -h, -kx, 0, kx, 0),
        ],
      };
    }
    case 'rectangle': {
      const r = Math.min(read('cornerRadius'), w, h);
      if (r < 0.5) return { closed: true, nodes: [node(-w, -h), node(w, -h), node(w, h), node(-w, h)] };
      const k = r * KAPPA;
      return {
        closed: true,
        nodes: [
          node(-w + r, -h, -k, 0),
          node(w - r, -h, 0, 0, k, 0),
          node(w, -h + r, 0, -k),
          node(w, h - r, 0, 0, 0, k),
          node(w - r, h, k, 0),
          node(-w + r, h, 0, 0, -k, 0),
          node(-w, h - r, 0, k),
          node(-w, -h + r, 0, 0, 0, -k),
        ],
      };
    }
    case 'polygon':
    case 'star': {
      const star = layer.shape.kind === 'star';
      const points = Math.min(64, Math.max(3, Math.round(read('points'))));
      const inner = star ? read('innerRadius') : 1;
      const count = star ? points * 2 : points;
      return {
        closed: true,
        nodes: Array.from({ length: count }, (_, i) => {
          const angle = -Math.PI / 2 + (i * 2 * Math.PI) / count;
          const radius = star && i % 2 === 1 ? inner : 1;
          return node(Math.cos(angle) * w * radius, Math.sin(angle) * h * radius);
        }),
      };
    }
  }
}
