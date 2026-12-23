/**
 * 3x3 maths for the compositor (row-major, points as columns). Layers are flat,
 * so the z row and column of the engine's 4x4 matrices play no part here.
 */
import type { Matrix4 } from '@/engine/types';

export type Mat3 = [number, number, number, number, number, number, number, number, number];
/** left, top, right, bottom */
export type Box = [number, number, number, number];

export function flatten(m: Matrix4): Mat3 {
  'worklet';
  return [m[0]!, m[1]!, m[3]!, m[4]!, m[5]!, m[7]!, m[12]!, m[13]!, m[15]!];
}

export function mul3(a: Mat3, b: Mat3): Mat3 {
  'worklet';
  return [
    a[0] * b[0] + a[1] * b[3] + a[2] * b[6],
    a[0] * b[1] + a[1] * b[4] + a[2] * b[7],
    a[0] * b[2] + a[1] * b[5] + a[2] * b[8],
    a[3] * b[0] + a[4] * b[3] + a[5] * b[6],
    a[3] * b[1] + a[4] * b[4] + a[5] * b[7],
    a[3] * b[2] + a[4] * b[5] + a[5] * b[8],
    a[6] * b[0] + a[7] * b[3] + a[8] * b[6],
    a[6] * b[1] + a[7] * b[4] + a[8] * b[7],
    a[6] * b[2] + a[7] * b[5] + a[8] * b[8],
  ];
}

export function scale3(s: number): Mat3 {
  'worklet';
  return [s, 0, 0, 0, s, 0, 0, 0, 1];
}

export function translate3(x: number, y: number): Mat3 {
  'worklet';
  return [1, 0, x, 0, 1, y, 0, 0, 1];
}

/** Turn (degrees, clockwise) and scale about a point. */
export function aboutPoint(cx: number, cy: number, scale: number, degrees: number): Mat3 {
  'worklet';
  const a = (degrees * Math.PI) / 180;
  const c = Math.cos(a) * scale;
  const s = Math.sin(a) * scale;
  return [c, -s, cx - c * cx + s * cy, s, c, cy - s * cx - c * cy, 0, 0, 1];
}

/** Largest stretch of the mapping at one point; 0 behind the eye. */
function stretchAt(m: Mat3, x: number, y: number): number {
  'worklet';
  const w = m[6] * x + m[7] * y + m[8];
  if (!(w > 0.01)) return 0;
  const px = (m[0] * x + m[1] * y + m[2]) / w;
  const py = (m[3] * x + m[4] * y + m[5]) / w;
  const a = (m[0] - px * m[6]) / w;
  const b = (m[1] - px * m[7]) / w;
  const c = (m[3] - py * m[6]) / w;
  const d = (m[4] - py * m[7]) / w;
  const e = (a * a + b * b + c * c + d * d) / 2;
  const det = a * d - b * c;
  return Math.sqrt(e + Math.sqrt(Math.max(0, e * e - det * det)));
}

/**
 * Pixels per layer unit that keep a layer sharp under `m`. In perspective the
 * near end needs more than the middle, up to double.
 */
export function rasterScale(m: Mat3, box: Box): number {
  'worklet';
  const middle = stretchAt(m, (box[0] + box[2]) / 2, (box[1] + box[3]) / 2);
  if (m[6] === 0 && m[7] === 0) return middle;
  const corners = Math.max(
    stretchAt(m, box[0], box[1]),
    stretchAt(m, box[2], box[1]),
    stretchAt(m, box[0], box[3]),
    stretchAt(m, box[2], box[3]),
  );
  return middle > 0 ? Math.min(Math.max(middle, corners), middle * 2) : corners;
}

/** Bounding box of a projected box; null if part of it is behind the eye. */
export function mapBox(m: Mat3, box: Box): Box | null {
  'worklet';
  const out: Box = [Infinity, Infinity, -Infinity, -Infinity];
  for (let i = 0; i < 4; i++) {
    const x = i & 1 ? box[2] : box[0];
    const y = i & 2 ? box[3] : box[1];
    const w = m[6] * x + m[7] * y + m[8];
    if (!(w > 1e-4)) return null;
    const px = (m[0] * x + m[1] * y + m[2]) / w;
    const py = (m[3] * x + m[4] * y + m[5]) / w;
    out[0] = Math.min(out[0], px);
    out[1] = Math.min(out[1], py);
    out[2] = Math.max(out[2], px);
    out[3] = Math.max(out[3], py);
  }
  return out;
}

export function invert3(m: Mat3): Mat3 | null {
  'worklet';
  const a = m[4] * m[8] - m[5] * m[7];
  const b = m[5] * m[6] - m[3] * m[8];
  const c = m[3] * m[7] - m[4] * m[6];
  const det = m[0] * a + m[1] * b + m[2] * c;
  if (!(Math.abs(det) > 1e-12)) return null;
  const d = 1 / det;
  return [
    a * d,
    (m[2] * m[7] - m[1] * m[8]) * d,
    (m[1] * m[5] - m[2] * m[4]) * d,
    b * d,
    (m[0] * m[8] - m[2] * m[6]) * d,
    (m[2] * m[3] - m[0] * m[5]) * d,
    c * d,
    (m[1] * m[6] - m[0] * m[7]) * d,
    (m[0] * m[4] - m[1] * m[3]) * d,
  ];
}

export function growBox(b: Box, by: number): Box {
  'worklet';
  return [b[0] - by, b[1] - by, b[2] + by, b[3] + by];
}

export function scaleBox(b: Box, k: number): Box {
  'worklet';
  return [b[0] * k, b[1] * k, b[2] * k, b[3] * k];
}

export function boxesMeet(a: Box, b: Box): boolean {
  'worklet';
  return a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];
}

/** Plain rect. Not for `saveLayer` bounds: see `layerBounds` in shaders/runtime.ts. */
export function boxRect(b: Box): { x: number; y: number; width: number; height: number } {
  'worklet';
  return { x: b[0], y: b[1], width: b[2] - b[0], height: b[3] - b[1] };
}
