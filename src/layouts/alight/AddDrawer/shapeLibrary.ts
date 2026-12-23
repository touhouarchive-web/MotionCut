import type { PathNode, PropertyPath, ShapeKind, VectorPath } from '@/engine/types';

import { corner, polyline, smooth } from './paths';

/**
 * The shapes of the add drawer. All are drawn by code in a box of 2 x 2 around
 * the origin (x and y from -1 to 1). Parametric kinds keep their sliders; the
 * others are paths whose points can be dragged.
 */
export type ShapeDef = {
  id: string;
  label: string;
  kind: ShapeKind;
  /** For kind 'path', in units of half the shape's size. */
  path?: VectorPath;
  /** Size relative to the standard one. */
  size?: { w: number; h: number };
  /** Corner radius, in units of half the size. */
  corner?: number;
  points?: number;
  inner?: number;
  /** Drawn as a line of this width (units of half the size) instead of a filled area. */
  line?: number;
  /** Trim of the outline, for the open ring. */
  trim?: [number, number];
};

type P = [number, number];
const K = 0.5522847498;
const TAU = Math.PI * 2;
const TOP = -Math.PI / 2;
const closed = (nodes: PathNode[]): VectorPath => ({ nodes, closed: true });
const polar = (angle: number, radius: number): P => [Math.cos(angle) * radius, Math.sin(angle) * radius];
const poly = (...points: P[]): VectorPath => polyline(points, true);

/** Circle arc from `a` to `b` radians as Bezier nodes, in pieces of at most a quarter turn. */
export function arc(cx: number, cy: number, r: number, a: number, b: number): PathNode[] {
  const count = Math.max(1, Math.ceil(Math.abs(b - a) / (Math.PI / 2) - 1e-6));
  const step = (b - a) / count;
  const reach = (4 / 3) * Math.tan(step / 4) * r;
  return Array.from({ length: count + 1 }, (_, i) => {
    const t = a + step * i;
    const dx = -Math.sin(t) * reach;
    const dy = Math.cos(t) * reach;
    return {
      x: cx + Math.cos(t) * r,
      y: cy + Math.sin(t) * r,
      inX: i === 0 ? 0 : -dx,
      inY: i === 0 ? 0 : -dy,
      outX: i === count ? 0 : dx,
      outY: i === count ? 0 : dy,
    };
  });
}

const sameSpot = (a: PathNode, b: PathNode) => Math.hypot(a.x - b.x, a.y - b.y) < 1e-6;

/** Joins runs of nodes into one outline; where a run ends on the start of the next, two nodes become one. */
function outline(...runs: PathNode[][]): VectorPath {
  const out: PathNode[] = [];
  for (const node of runs.flat()) {
    const last = out[out.length - 1];
    if (last && sameSpot(last, node)) {
      last.outX = node.outX;
      last.outY = node.outY;
    } else {
      out.push({ ...node });
    }
  }
  const first = out[0];
  const last = out[out.length - 1];
  if (first && last && out.length > 2 && sameSpot(first, last)) {
    first.inX = last.inX;
    first.inY = last.inY;
    out.pop();
  }
  return closed(out);
}

/** Rounds every corner of a polygon by up to `r`. */
function rounded(points: P[], r: number): VectorPath {
  const n = points.length;
  return outline(
    points.flatMap(([x, y], i) => {
      const [ax, ay] = points[(i + n - 1) % n]!;
      const [bx, by] = points[(i + 1) % n]!;
      const la = Math.hypot(ax - x, ay - y);
      const lb = Math.hypot(bx - x, by - y);
      const cut = Math.min(r, la / 2.01, lb / 2.01);
      const ux = ((ax - x) / la) * cut;
      const uy = ((ay - y) / la) * cut;
      const vx = ((bx - x) / lb) * cut;
      const vy = ((by - y) / lb) * cut;
      return [
        { x: x + ux, y: y + uy, inX: 0, inY: 0, outX: -ux * K, outY: -uy * K },
        { x: x + vx, y: y + vy, inX: -vx * K, inY: -vy * K, outX: 0, outY: 0 },
      ];
    }),
  );
}

function turn(path: VectorPath, degrees: number): VectorPath {
  const a = (degrees * Math.PI) / 180;
  const c = Math.cos(a);
  const s = Math.sin(a);
  return {
    closed: path.closed,
    nodes: path.nodes.map((n) => ({
      x: n.x * c - n.y * s,
      y: n.x * s + n.y * c,
      inX: n.inX * c - n.inY * s,
      inY: n.inX * s + n.inY * c,
      outX: n.outX * c - n.outY * s,
      outY: n.outX * s + n.outY * c,
    })),
  };
}

const plus = (arm: number): VectorPath =>
  poly([-arm, -1], [arm, -1], [arm, -arm], [1, -arm], [1, arm], [arm, arm], [arm, 1], [-arm, 1], [-arm, arm], [-1, arm], [-1, -arm], [-arm, -arm]);

/** Petals around a centre, with a valley between each two. */
function flower(petals: number): VectorPath {
  const half = Math.PI / petals;
  const width = Math.sin(half) * 0.62;
  return closed(
    Array.from({ length: petals }, (_, i) => {
      const tip = TOP + (i / petals) * TAU;
      const valley = tip - half;
      const [vx, vy] = polar(valley, 0.34);
      const [x, y] = polar(tip, 1);
      const [sx, sy] = [-Math.sin(tip) * width, Math.cos(tip) * width];
      // The valley's handles point out along the petals on either side of it.
      const before = polar(valley - half * 0.55, 0.36);
      const after = polar(valley + half * 0.55, 0.36);
      return [
        { x: vx, y: vy, inX: before[0], inY: before[1], outX: after[0], outY: after[1] },
        { x, y, inX: -sx, inY: -sy, outX: sx, outY: sy },
      ];
    }).flat(),
  );
}

function gear(teeth: number): VectorPath {
  const step = TAU / teeth;
  return rounded(
    Array.from({ length: teeth }, (_, i) => {
      const a = TOP + i * step;
      return [polar(a - step * 0.3, 0.76), polar(a - step * 0.19, 1), polar(a + step * 0.19, 1), polar(a + step * 0.3, 0.76)];
    }).flat(),
    0.05,
  );
}

/** A square with half-round bites along every edge. */
function stamp(bites: number): VectorPath {
  const r = 0.09;
  const runs: PathNode[][] = [];
  for (let side = 0; side < 4; side++) {
    const quarterTurn = (side * Math.PI) / 2;
    const spin = (x: number, y: number): P => {
      const c = Math.cos(quarterTurn);
      const s = Math.sin(quarterTurn);
      return [x * c - y * s, x * s + y * c];
    };
    runs.push([corner(...spin(-1, -1))]);
    for (let i = 0; i < bites; i++) {
      const [cx, cy] = spin(-1 + ((i + 1) * 2) / (bites + 1), -1);
      runs.push(arc(cx, cy, r, Math.PI + quarterTurn, quarterTurn));
    }
  }
  return outline(...runs);
}

/** Outer edge a circle, inner edge a flatter curve between the same two tips. */
const crescent: VectorPath = (() => {
  const reach = 0.95;
  const outer = arc(0.35, 0, 1, TOP - 0.36, -TAU + (Math.PI / 2 + 0.36));
  const tipTop = outer[0]!;
  const tipBottom = outer[outer.length - 1]!;
  return outline(outer, [
    { ...tipBottom, inX: 0, inY: 0, outX: -0.42 * reach, outY: -0.42 },
    { ...tipTop, inX: -0.42 * reach, inY: 0.42, outX: 0, outY: 0 },
  ]);
})();

const cloud: VectorPath = closed([
  { x: -0.58, y: 0.6, inX: 0.2, inY: 0, outX: -0.56, outY: 0 },
  { x: -0.62, y: -0.16, inX: -0.46, inY: 0.02, outX: 0.02, outY: -0.52 },
  { x: 0.24, y: -0.36, inX: -0.22, inY: -0.46, outX: 0.36, outY: -0.14 },
  { x: 0.62, y: -0.08, inX: 0, inY: -0.24, outX: 0.48, outY: 0.02 },
  { x: 0.58, y: 0.6, inX: 0.54, inY: 0, outX: -0.2, outY: 0 },
]);

const drop: VectorPath = closed([
  { x: 0, y: -1, inX: -0.12, inY: 0.34, outX: 0.12, outY: 0.34 },
  { x: 0.66, y: 0.34, inX: 0, inY: -0.34, outX: 0, outY: 0.37 },
  { x: 0, y: 1, inX: 0.37, inY: 0, outX: -0.37, outY: 0 },
  { x: -0.66, y: 0.34, inX: 0, inY: 0.37, outX: 0, outY: -0.34 },
]);

const heart: VectorPath = closed([
  { x: 0, y: -0.5, inX: -0.1, inY: -0.28, outX: 0.1, outY: -0.28 },
  { x: 0.52, y: -0.86, inX: -0.28, inY: 0, outX: 0.28, outY: 0 },
  { x: 1, y: -0.34, inX: 0, inY: -0.3, outX: 0, outY: 0.5 },
  corner(0, 0.92),
  { x: -1, y: -0.34, inX: 0, inY: 0.5, outX: 0, outY: -0.3 },
  { x: -0.52, y: -0.86, inX: -0.28, inY: 0, outX: 0.28, outY: 0 },
]);

/** A rounded box; the tail goes into the bottom edge, between its last two corners. */
const speech: VectorPath = (() => {
  const box = rounded([[-0.9, -1], [0.9, -1], [0.9, 0.55], [-0.9, 0.55]], 0.22).nodes;
  return closed([...box.slice(0, 6), corner(-0.1, 0.55), corner(-0.42, 1), corner(-0.56, 0.55), ...box.slice(6)]);
})();

const arrow = (shaft: number, head: number): VectorPath =>
  poly([-1, -shaft], [0.1, -shaft], [0.1, -head], [1, 0], [0.1, head], [0.1, shaft], [-1, shaft]);

const wave: VectorPath = {
  closed: false,
  nodes: [
    { ...corner(-1, 0), outX: 0.16, outY: -0.26 },
    smooth(-0.5, -0.35, 0.2, 0),
    smooth(0, 0, 0.16, 0.24),
    smooth(0.5, 0.35, 0.2, 0),
    { ...corner(1, 0), inX: -0.16, inY: 0.26 },
  ],
};

const spiral: VectorPath = {
  closed: false,
  nodes: Array.from({ length: 12 }, (_, i) => {
    const a = i * (Math.PI / 2);
    const r = 0.1 + (i / 11) * 0.88;
    const [x, y] = polar(a, r);
    return smooth(x, y, -Math.sin(a) * r * K, Math.cos(a) * r * K);
  }),
};

export const SHAPES: ShapeDef[] = [
  // Page 1
  { id: 'circle', label: 'Circle', kind: 'ellipse' },
  { id: 'rounded', label: 'Rounded square', kind: 'rectangle', corner: 0.24 },
  { id: 'plus', label: 'Plus', kind: 'path', path: plus(0.26) },
  { id: 'ring', label: 'Open ring', kind: 'ellipse', line: 0.2, trim: [0, 0.75] },
  { id: 'triangle', label: 'Triangle', kind: 'path', path: poly([0, -1], [1, 1], [-1, 1]) },
  { id: 'speech', label: 'Speech bubble', kind: 'path', path: speech },
  { id: 'pie', label: 'Pie', kind: 'path', path: outline([corner(0, 0)], arc(0, 0, 1, TOP + TAU / 8, TOP + TAU)) },
  { id: 'hexagon', label: 'Hexagon', kind: 'polygon', points: 6 },
  { id: 'flower', label: 'Flower', kind: 'path', path: flower(5) },
  { id: 'arrow', label: 'Arrow', kind: 'path', path: turn(arrow(0.24, 0.66), -45) },
  { id: 'trapezoid', label: 'Trapezoid', kind: 'path', path: poly([-1, -1], [0.5, -1], [1, 1], [-1, 1]) },
  { id: 'crescent', label: 'Crescent', kind: 'path', path: crescent },
  { id: 'square', label: 'Square', kind: 'rectangle' },
  { id: 'star', label: 'Star', kind: 'star', points: 5, inner: 0.42 },
  { id: 'line', label: 'Line', kind: 'path', path: polyline([[-1, 1], [1, -1]]), line: 0.1 },
  { id: 'bar', label: 'Bar', kind: 'path', path: turn(poly([-1.2, -0.17], [1.2, -0.17], [1.2, 0.17], [-1.2, 0.17]), -45) },
  { id: 'corner', label: 'Corner', kind: 'path', path: poly([-1, -1], [0, -1], [0, 0], [1, 1], [-1, 1]) },
  { id: 'stamp', label: 'Stamp', kind: 'path', path: stamp(5) },
  // Page 2
  { id: 'heart', label: 'Heart', kind: 'path', path: heart },
  { id: 'drop', label: 'Drop', kind: 'path', path: drop },
  { id: 'gear', label: 'Gear', kind: 'path', path: gear(8) },
  { id: 'burst', label: 'Burst', kind: 'star', points: 14, inner: 0.72 },
  { id: 'cloud', label: 'Cloud', kind: 'path', path: cloud },
  { id: 'chevron', label: 'Chevron', kind: 'path', path: poly([-0.8, -1], [0, -1], [0.9, 0], [0, 1], [-0.8, 1], [0.1, 0]) },
  { id: 'bolt', label: 'Lightning', kind: 'path', path: poly([0.2, -1], [-0.7, 0.15], [-0.08, 0.15], [-0.25, 1], [0.7, -0.25], [0.08, -0.25]) },
  { id: 'pentagon', label: 'Pentagon', kind: 'polygon', points: 5 },
  { id: 'octagon', label: 'Octagon', kind: 'polygon', points: 8 },
  { id: 'diamond', label: 'Diamond', kind: 'path', path: poly([0, -1], [0.72, 0], [0, 1], [-0.72, 0]) },
  { id: 'parallelogram', label: 'Parallelogram', kind: 'path', path: poly([-0.45, -0.7], [1, -0.7], [0.45, 0.7], [-1, 0.7]) },
  { id: 'half', label: 'Half circle', kind: 'path', path: outline(arc(0, 0.45, 1, Math.PI, TAU)) },
  { id: 'quarter', label: 'Quarter circle', kind: 'path', path: outline([corner(-0.9, 0.9)], arc(-0.9, 0.9, 1.8, TOP, 0)) },
  { id: 'pill', label: 'Pill', kind: 'rectangle', size: { w: 1, h: 0.42 }, corner: 0.42 },
  { id: 'wide', label: 'Wide box', kind: 'rectangle', size: { w: 1, h: 0.56 } },
  { id: 'oval', label: 'Oval', kind: 'ellipse', size: { w: 1, h: 0.62 } },
  { id: 'sparkle', label: 'Sparkle', kind: 'star', points: 4, inner: 0.3 },
  { id: 'seal', label: 'Seal', kind: 'star', points: 24, inner: 0.9 },
  // Page 3
  { id: 'arrowBlock', label: 'Block arrow', kind: 'path', path: arrow(0.36, 0.8) },
  { id: 'arrowDouble', label: 'Double arrow', kind: 'path', path: poly([-1, 0], [-0.4, -0.6], [-0.4, -0.22], [0.4, -0.22], [0.4, -0.6], [1, 0], [0.4, 0.6], [0.4, 0.22], [-0.4, 0.22], [-0.4, 0.6]) },
  { id: 'rightTriangle', label: 'Right triangle', kind: 'path', path: poly([-1, -1], [1, 1], [-1, 1]) },
  { id: 'softTriangle', label: 'Soft triangle', kind: 'path', path: rounded([[0, -1], [1, 0.9], [-1, 0.9]], 0.34) },
  { id: 'cross', label: 'Cross', kind: 'path', path: turn(plus(0.24), 45) },
  { id: 'circleLine', label: 'Ring', kind: 'ellipse', line: 0.16 },
  { id: 'squareLine', label: 'Frame', kind: 'rectangle', line: 0.16 },
  { id: 'arcLine', label: 'Arc', kind: 'path', path: { closed: false, nodes: arc(0, 0.5, 1, Math.PI, TAU) }, line: 0.18 },
  { id: 'wave', label: 'Wave', kind: 'path', path: wave, line: 0.16 },
  { id: 'spiral', label: 'Spiral', kind: 'path', path: spiral, line: 0.12 },
  { id: 'zigzag', label: 'Zigzag', kind: 'path', path: polyline([[-1, 0.3], [-0.6, -0.3], [-0.2, 0.3], [0.2, -0.3], [0.6, 0.3], [1, -0.3]]), line: 0.16 },
  { id: 'tag', label: 'Tag', kind: 'path', path: rounded([[-1, -0.55], [0.45, -0.55], [1, 0], [0.45, 0.55], [-1, 0.55]], 0.12) },
  { id: 'ticket', label: 'Ticket', kind: 'path', path: outline([corner(-1, -0.6), corner(1, -0.6)], arc(1, 0, 0.22, TOP, TOP - Math.PI), [corner(1, 0.6), corner(-1, 0.6)], arc(-1, 0, 0.22, -TOP, -TOP - Math.PI)) },
  { id: 'banner', label: 'Banner', kind: 'path', path: poly([-1, -0.45], [1, -0.45], [0.74, 0], [1, 0.45], [-1, 0.45], [-0.74, 0]) },
  { id: 'bookmark', label: 'Bookmark', kind: 'path', path: poly([-0.6, -1], [0.6, -1], [0.6, 1], [0, 0.5], [-0.6, 1]) },
  { id: 'blossom', label: 'Blossom', kind: 'path', path: flower(8) },
  { id: 'fineGear', label: 'Fine gear', kind: 'path', path: gear(14) },
  { id: 'stairs', label: 'Stairs', kind: 'path', path: poly([-1, 1], [-1, 0.4], [-0.33, 0.4], [-0.33, -0.3], [0.33, -0.3], [0.33, -1], [1, -1], [1, 1]) },
];

export const SHAPES_PER_PAGE = 18;

/** Scales a unit path to a shape whose box is `size` px wide. */
function scalePath(path: VectorPath, size: number): VectorPath {
  const f = size / 2;
  return {
    closed: path.closed,
    nodes: path.nodes.map((n) => ({ x: n.x * f, y: n.y * f, inX: n.inX * f, inY: n.inY * f, outX: n.outX * f, outY: n.outY * f })),
  };
}

/** What a new layer of this shape needs: arguments for `addShapeLayer`, values, and whether it is only a line. */
export function shapeRecipe(def: ShapeDef, size: number, color: string) {
  // A filled shape keeps the default outline colour, or its outline couldn't be told from the fill.
  const values: Record<PropertyPath, number | string> = def.line === undefined ? { 'fill.color': color } : { 'fill.color': color, 'stroke.color': color };
  if (def.kind !== 'path') {
    values['shape.width'] = Math.round(size * (def.size?.w ?? 1));
    values['shape.height'] = Math.round(size * (def.size?.h ?? 1));
  }
  if (def.corner !== undefined) values['shape.cornerRadius'] = Math.round((def.corner * size) / 2);
  if (def.points !== undefined) values['shape.points'] = def.points;
  if (def.inner !== undefined) values['shape.innerRadius'] = def.inner;
  if (def.line !== undefined) values['stroke.width'] = Math.max(1, Math.round((def.line * size) / 2));
  if (def.trim) {
    values['stroke.trimStart'] = def.trim[0];
    values['stroke.trimEnd'] = def.trim[1];
  }
  return { kind: def.kind, path: def.path ? scalePath(def.path, size) : null, values, line: def.line !== undefined };
}
