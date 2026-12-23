/**
 * Plane-to-plane maths. A layer is a flat sheet, so its 4x4 matrix restricted to
 * z = 0 is a 3x3 homography. That stays exact with a camera, perspective, skew
 * and any chain of parents, and it can be inverted once per gesture instead of
 * per touch. The same goes for the plane transform.x / y live in, which the
 * engine gives as `positionMatrix`.
 */
import type { Matrix4, Vec2 } from '@/engine/types';

/** Row-major 3x3. */
export type Mat3 = number[];

export const IDENTITY3: Mat3 = [1, 0, 0, 0, 1, 0, 0, 0, 1];

/** Points closer to (or behind) the viewer than this are clamped, not flipped. */
const MIN_W = 1e-4;

export function planeOf(m: Matrix4): Mat3 {
  'worklet';
  return [m[0]!, m[1]!, m[3]!, m[4]!, m[5]!, m[7]!, m[12]!, m[13]!, m[15]!];
}

export function multiply3(a: Mat3, b: Mat3): Mat3 {
  'worklet';
  const out: number[] = [];
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) {
      out.push(a[r * 3]! * b[c]! + a[r * 3 + 1]! * b[c + 3]! + a[r * 3 + 2]! * b[c + 6]!);
    }
  }
  return out;
}

export function determinant3(m: Mat3): number {
  'worklet';
  return (
    m[0]! * (m[4]! * m[8]! - m[5]! * m[7]!) -
    m[1]! * (m[3]! * m[8]! - m[5]! * m[6]!) +
    m[2]! * (m[3]! * m[7]! - m[4]! * m[6]!)
  );
}

/** null when the plane is seen edge-on or a scale is zero. */
export function invert3(m: Mat3): Mat3 | null {
  'worklet';
  const det = determinant3(m);
  let size = 0;
  for (let i = 0; i < 9; i++) size = Math.max(size, Math.abs(m[i]!));
  if (!Number.isFinite(det) || size === 0 || Math.abs(det) < 1e-12 * size) return null;
  const d = 1 / det;
  return [
    (m[4]! * m[8]! - m[5]! * m[7]!) * d,
    (m[2]! * m[7]! - m[1]! * m[8]!) * d,
    (m[1]! * m[5]! - m[2]! * m[4]!) * d,
    (m[5]! * m[6]! - m[3]! * m[8]!) * d,
    (m[0]! * m[8]! - m[2]! * m[6]!) * d,
    (m[2]! * m[3]! - m[0]! * m[5]!) * d,
    (m[3]! * m[7]! - m[4]! * m[6]!) * d,
    (m[1]! * m[6]! - m[0]! * m[7]!) * d,
    (m[0]! * m[4]! - m[1]! * m[3]!) * d,
  ];
}

export function project(m: Mat3, x: number, y: number): Vec2 {
  'worklet';
  let w = m[6]! * x + m[7]! * y + m[8]!;
  if (Math.abs(w) < MIN_W) w = w < 0 ? -MIN_W : MIN_W;
  return { x: (m[0]! * x + m[1]! * y + m[2]!) / w, y: (m[3]! * x + m[4]! * y + m[5]!) / w };
}

/** True when the plane point is in front of the viewer. */
export function inFront(m: Mat3, x: number, y: number): boolean {
  'worklet';
  return m[6]! * x + m[7]! * y + m[8]! > MIN_W;
}

/** +1 when the mapping keeps clockwise clockwise at this point, -1 when it mirrors. */
export function orientationAt(m: Mat3, x: number, y: number): 1 | -1 {
  'worklet';
  const o = project(m, x, y);
  const e = 0.5;
  const px = project(m, x + e, y);
  const py = project(m, x, y + e);
  const cross = (px.x - o.x) * (py.y - o.y) - (px.y - o.y) * (py.x - o.x);
  return cross < 0 ? -1 : 1;
}

/** Point of the plane seen at `target`, given the inverted mapping. null without a finite answer. */
export function unproject(inv: Mat3 | null, target: Vec2): Vec2 | null {
  'worklet';
  if (inv === null) return null;
  const p = project(inv, target.x, target.y);
  return Number.isFinite(p.x) && Number.isFinite(p.y) ? p : null;
}
