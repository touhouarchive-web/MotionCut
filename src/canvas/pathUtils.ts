/**
 * Path building shared by shapes, masks and the canvas overlay. All worklets.
 * Paths are centred on (0, 0). Callers own the returned path: dispose it, or
 * hand it to `track()` while drawing a frame.
 */
import { Skia } from '@shopify/react-native-skia';
import type { SkPath, SkPathBuilder } from '@shopify/react-native-skia';
import type { ResolvedMask, ShapeKind, Vec2, VectorPath } from '@/engine/types';
import type { Mat3 } from './effects/space';
import { release } from './shaders/runtime';

/** Appends a bezier path. A closed path also gets the curve from its last node back to the first. */
export function addVectorPath(builder: SkPathBuilder, path: VectorPath): void {
  'worklet';
  const nodes = path.nodes;
  const n = nodes.length;
  if (n === 0) return;
  const first = nodes[0]!;
  builder.moveTo(first.x, first.y);
  const segments = path.closed ? n : n - 1;
  for (let i = 0; i < segments; i++) {
    const a = nodes[i]!;
    const b = nodes[(i + 1) % n]!;
    if (a.outX === 0 && a.outY === 0 && b.inX === 0 && b.inY === 0) {
      builder.lineTo(b.x, b.y);
    } else {
      builder.cubicTo(a.x + a.outX, a.y + a.outY, b.x + b.inX, b.y + b.inY, b.x, b.y);
    }
  }
  if (path.closed) builder.close();
}

export function vectorPath(path: VectorPath): SkPath {
  'worklet';
  const builder = Skia.PathBuilder.Make();
  addVectorPath(builder, path);
  const made = builder.build();
  release(builder);
  return made;
}

/** Corners of a regular polygon in a w x h box, first one at the top. */
export function polygonPoints(sides: number, width: number, height: number): Vec2[] {
  'worklet';
  const n = Math.max(3, Math.round(sides));
  const out: Vec2[] = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 - Math.PI / 2;
    out.push({ x: (Math.cos(a) * width) / 2, y: (Math.sin(a) * height) / 2 });
  }
  return out;
}

/** Star corners, outer and inner by turns, first one at the top. `inner` is a fraction of the outer radius. */
export function starPoints(points: number, inner: number, width: number, height: number): Vec2[] {
  'worklet';
  const n = Math.max(2, Math.round(points));
  const r = Math.min(1, Math.max(0, inner));
  const out: Vec2[] = [];
  for (let i = 0; i < n * 2; i++) {
    const a = (i / (n * 2)) * Math.PI * 2 - Math.PI / 2;
    const s = i % 2 === 0 ? 1 : r;
    out.push({ x: (Math.cos(a) * width * s) / 2, y: (Math.sin(a) * height * s) / 2 });
  }
  return out;
}

/** Closed polygon with corners rounded by circle arcs of up to `radius`. */
export function addRoundedPolygon(builder: SkPathBuilder, points: Vec2[], radius: number): void {
  'worklet';
  const n = points.length;
  if (n < 2) return;
  for (let i = 0; i < n; i++) {
    const b = points[i]!;
    const a = points[(i + n - 1) % n]!;
    const c = points[(i + 1) % n]!;
    const la = Math.hypot(a.x - b.x, a.y - b.y);
    const lc = Math.hypot(c.x - b.x, c.y - b.y);
    let cut = 0;
    let weight = 1;
    if (radius > 0.01 && la > 0.01 && lc > 0.01) {
      const cosine = ((a.x - b.x) * (c.x - b.x) + (a.y - b.y) * (c.y - b.y)) / (la * lc);
      const half = Math.acos(Math.min(1, Math.max(-1, cosine))) / 2;
      // Neighbouring corners share an edge, so each may use half of it.
      if (half > 0.01 && half < 1.56) cut = Math.min(radius / Math.tan(half), la / 2, lc / 2);
      weight = Math.sin(half);
    }
    const sx = cut > 0 ? b.x + ((a.x - b.x) / la) * cut : b.x;
    const sy = cut > 0 ? b.y + ((a.y - b.y) / la) * cut : b.y;
    if (i === 0) builder.moveTo(sx, sy);
    else builder.lineTo(sx, sy);
    if (cut > 0) {
      builder.conicTo(b.x, b.y, b.x + ((c.x - b.x) / lc) * cut, b.y + ((c.y - b.y) / lc) * cut, weight);
    }
  }
  builder.close();
}

/** Heart that fills a w x h box. */
export function addHeart(builder: SkPathBuilder, width: number, height: number): void {
  'worklet';
  const w = width / 2;
  const h = height / 2;
  builder.moveTo(0, h);
  builder.cubicTo(-0.36 * w, 0.62 * h, -w, 0.2 * h, -w, -0.38 * h);
  builder.cubicTo(-w, -0.76 * h, -0.76 * w, -h, -0.46 * w, -h);
  builder.cubicTo(-0.25 * w, -h, -0.08 * w, -0.86 * h, 0, -0.62 * h);
  builder.cubicTo(0.08 * w, -0.86 * h, 0.25 * w, -h, 0.46 * w, -h);
  builder.cubicTo(0.76 * w, -h, w, -0.76 * h, w, -0.38 * h);
  builder.cubicTo(w, 0.2 * h, 0.36 * w, 0.62 * h, 0, h);
  builder.close();
}

export type ShapeSpec = {
  kind: ShapeKind;
  width: number;
  height: number;
  cornerRadius: number;
  points: number;
  innerRadius: number;
  path: VectorPath | null;
};

export function shapePath(s: ShapeSpec): SkPath {
  'worklet';
  const builder = Skia.PathBuilder.Make();
  const w = s.width;
  const h = s.height;
  const rect = { x: -w / 2, y: -h / 2, width: w, height: h };
  switch (s.kind) {
    case 'rectangle': {
      const r = Math.min(s.cornerRadius, w / 2, h / 2);
      if (r > 0.01) builder.addRRect({ rect, rx: r, ry: r });
      else builder.addRect(rect);
      break;
    }
    case 'ellipse':
      builder.addOval(rect);
      break;
    case 'polygon':
      addRoundedPolygon(builder, polygonPoints(s.points, w, h), s.cornerRadius);
      break;
    case 'star':
      addRoundedPolygon(builder, starPoints(s.points, s.innerRadius, w, h), s.cornerRadius);
      break;
    case 'path':
      if (s.path) addVectorPath(builder, s.path);
      break;
  }
  const made = builder.build();
  release(builder);
  return made;
}

/** Mask space (centred on the mask, not turned) → layer space. */
export function maskTransform(mask: ResolvedMask): Mat3 {
  'worklet';
  const a = (mask.rotation * Math.PI) / 180;
  const c = Math.cos(a);
  const s = Math.sin(a);
  return [c, -s, mask.x, s, c, mask.y, 0, 0, 1];
}

/**
 * A mask's outline in layer space. 'linear' keeps the half above its line and
 * 'mirror' the band between two lines; `reach` (px) is how far those go on.
 */
export function maskPath(mask: ResolvedMask, reach: number): SkPath {
  'worklet';
  const builder = Skia.PathBuilder.Make();
  const w = mask.width;
  const h = mask.height;
  switch (mask.kind) {
    case 'rectangle': {
      const r = Math.min(mask.cornerRadius, w / 2, h / 2);
      const rect = { x: -w / 2, y: -h / 2, width: w, height: h };
      if (r > 0.01) builder.addRRect({ rect, rx: r, ry: r });
      else builder.addRect(rect);
      break;
    }
    case 'ellipse':
      builder.addOval({ x: -w / 2, y: -h / 2, width: w, height: h });
      break;
    case 'linear':
      builder.addRect({ x: -reach, y: -reach, width: reach * 2, height: reach });
      break;
    case 'mirror':
      builder.addRect({ x: -reach, y: -h / 2, width: reach * 2, height: h });
      break;
    case 'star':
      addRoundedPolygon(builder, starPoints(5, 0.5, w, h), mask.cornerRadius);
      break;
    case 'heart':
      addHeart(builder, w, h);
      break;
    case 'path':
      if (mask.path && mask.path.nodes.length > 1) addVectorPath(builder, { nodes: mask.path.nodes, closed: true });
      break;
  }
  if (mask.rotation !== 0 || mask.x !== 0 || mask.y !== 0) builder.transform(maskTransform(mask));
  const made = builder.build();
  release(builder);
  return made;
}
