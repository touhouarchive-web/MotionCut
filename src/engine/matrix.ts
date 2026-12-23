/**
 * 4x4 maths, layer transforms and the camera.
 *
 * Convention: row-major, column vectors, translation at indices 3, 7 and 11.
 * That is what react-native-skia's `processTransform3d` builds and what
 * `canvas.concat(m)` takes (it keeps rows and columns 0, 1 and 3).
 *
 * Axes: +x right, +y down, +z towards the viewer. Positive rotation is
 * clockwise on screen; positive rotationX tips the TOP edge away.
 *
 * All worklets; helpers come before callers.
 */
import type { Matrix4, TransformKey, Vec2 } from './types';

/**
 * Camera distance used when a composition has no camera. New cameras must start
 * with this `focalLength`, so that adding one changes nothing on screen.
 */
export const DEFAULT_FOCAL_LENGTH = 1500;
/** Short side the default focal length is meant for. */
const FOCAL_REFERENCE = 1080;

/** The neutral focal length of a composition. It grows with the canvas, so perspective looks the same at every resolution. */
export function focalLengthFor(width: number, height: number): number {
  'worklet';
  return (DEFAULT_FOCAL_LENGTH * Math.min(width, height)) / FOCAL_REFERENCE;
}

/** Points closer to the eye than this fraction of the focal length are not drawn. */
export const NEAR_W = 0.01;

/** Transform values at one instant. */
export type TransformValues = Record<TransformKey, number>;

export function identity4(): Matrix4 {
  'worklet';
  return [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
}

export function translate4(x: number, y: number, z: number): Matrix4 {
  'worklet';
  return [1, 0, 0, x, 0, 1, 0, y, 0, 0, 1, z, 0, 0, 0, 1];
}

/** a · b: applies `b` first, then `a`. */
export function multiply4(a: Matrix4, b: Matrix4): Matrix4 {
  'worklet';
  const b0 = b[0]!, b1 = b[1]!, b2 = b[2]!, b3 = b[3]!;
  const b4 = b[4]!, b5 = b[5]!, b6 = b[6]!, b7 = b[7]!;
  const b8 = b[8]!, b9 = b[9]!, b10 = b[10]!, b11 = b[11]!;
  const b12 = b[12]!, b13 = b[13]!, b14 = b[14]!, b15 = b[15]!;
  const a0 = a[0]!, a1 = a[1]!, a2 = a[2]!, a3 = a[3]!;
  const a4 = a[4]!, a5 = a[5]!, a6 = a[6]!, a7 = a[7]!;
  const a8 = a[8]!, a9 = a[9]!, a10 = a[10]!, a11 = a[11]!;
  const a12 = a[12]!, a13 = a[13]!, a14 = a[14]!, a15 = a[15]!;
  return [
    a0 * b0 + a1 * b4 + a2 * b8 + a3 * b12,
    a0 * b1 + a1 * b5 + a2 * b9 + a3 * b13,
    a0 * b2 + a1 * b6 + a2 * b10 + a3 * b14,
    a0 * b3 + a1 * b7 + a2 * b11 + a3 * b15,
    a4 * b0 + a5 * b4 + a6 * b8 + a7 * b12,
    a4 * b1 + a5 * b5 + a6 * b9 + a7 * b13,
    a4 * b2 + a5 * b6 + a6 * b10 + a7 * b14,
    a4 * b3 + a5 * b7 + a6 * b11 + a7 * b15,
    a8 * b0 + a9 * b4 + a10 * b8 + a11 * b12,
    a8 * b1 + a9 * b5 + a10 * b9 + a11 * b13,
    a8 * b2 + a9 * b6 + a10 * b10 + a11 * b14,
    a8 * b3 + a9 * b7 + a10 * b11 + a11 * b15,
    a12 * b0 + a13 * b4 + a14 * b8 + a15 * b12,
    a12 * b1 + a13 * b5 + a14 * b9 + a15 * b13,
    a12 * b2 + a13 * b6 + a14 * b10 + a15 * b14,
    a12 * b3 + a13 * b7 + a14 * b11 + a15 * b15,
  ];
}

/** null when the matrix can't be inverted (a scale of 0, for example). */
export function invert4(m: Matrix4): Matrix4 | null {
  'worklet';
  const a00 = m[0]!, a01 = m[1]!, a02 = m[2]!, a03 = m[3]!;
  const a10 = m[4]!, a11 = m[5]!, a12 = m[6]!, a13 = m[7]!;
  const a20 = m[8]!, a21 = m[9]!, a22 = m[10]!, a23 = m[11]!;
  const a30 = m[12]!, a31 = m[13]!, a32 = m[14]!, a33 = m[15]!;
  const b00 = a00 * a11 - a01 * a10;
  const b01 = a00 * a12 - a02 * a10;
  const b02 = a00 * a13 - a03 * a10;
  const b03 = a01 * a12 - a02 * a11;
  const b04 = a01 * a13 - a03 * a11;
  const b05 = a02 * a13 - a03 * a12;
  const b06 = a20 * a31 - a21 * a30;
  const b07 = a20 * a32 - a22 * a30;
  const b08 = a20 * a33 - a23 * a30;
  const b09 = a21 * a32 - a22 * a31;
  const b10 = a21 * a33 - a23 * a31;
  const b11 = a22 * a33 - a23 * a32;
  const det = b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06;
  if (!(Math.abs(det) > 1e-14) || det === Infinity || det === -Infinity) return null;
  const d = 1 / det;
  return [
    (a11 * b11 - a12 * b10 + a13 * b09) * d,
    (a02 * b10 - a01 * b11 - a03 * b09) * d,
    (a31 * b05 - a32 * b04 + a33 * b03) * d,
    (a22 * b04 - a21 * b05 - a23 * b03) * d,
    (a12 * b08 - a10 * b11 - a13 * b07) * d,
    (a00 * b11 - a02 * b08 + a03 * b07) * d,
    (a32 * b02 - a30 * b05 - a33 * b01) * d,
    (a20 * b05 - a22 * b02 + a23 * b01) * d,
    (a10 * b10 - a11 * b08 + a13 * b06) * d,
    (a01 * b08 - a00 * b10 - a03 * b06) * d,
    (a30 * b04 - a31 * b02 + a33 * b00) * d,
    (a21 * b02 - a20 * b04 - a23 * b00) * d,
    (a11 * b07 - a10 * b09 - a12 * b06) * d,
    (a00 * b09 - a01 * b07 + a02 * b06) * d,
    (a31 * b01 - a30 * b03 - a32 * b00) * d,
    (a20 * b03 - a21 * b01 + a22 * b00) * d,
  ];
}

/** Sine of an angle in degrees, exact at multiples of 90 so turned layers stay on the pixel grid. */
export function sinDeg(deg: number): number {
  'worklet';
  const r = deg % 360;
  if (r === 0 || r === 180 || r === -180) return 0;
  if (r === 90 || r === -270) return 1;
  if (r === 270 || r === -90) return -1;
  return Math.sin((r * Math.PI) / 180);
}

export function cosDeg(deg: number): number {
  'worklet';
  return sinDeg(deg + 90);
}

/** Skew slope, kept finite near ±90°. */
function skewSlope(deg: number): number {
  'worklet';
  if (deg === 0) return 0;
  const d = deg > 89 ? 89 : deg < -89 ? -89 : deg;
  return Math.tan((d * Math.PI) / 180);
}

/** Rz · Ry · Rx as the upper-left 3x3 of a 4x4, translated to (x, y, z). */
function rigid4(x: number, y: number, z: number, rx: number, ry: number, rz: number): Matrix4 {
  'worklet';
  const cz = cosDeg(rz);
  const sz = sinDeg(rz);
  if (rx === 0 && ry === 0) return [cz, -sz, 0, x, sz, cz, 0, y, 0, 0, 1, z, 0, 0, 0, 1];
  const cy = cosDeg(ry);
  const sy = sinDeg(ry);
  const cx = cosDeg(rx);
  const sx = sinDeg(rx);
  return [
    cz * cy, cz * sy * sx - sz * cx, cz * sy * cx + sz * sx, x,
    sz * cy, sz * sy * sx + cz * cx, sz * sy * cx - cz * sx, y,
    -sy, cy * sx, cy * cx, z,
    0, 0, 0, 1,
  ];
}

/**
 * Layer space (origin at the layer's centre) → its parent's space:
 * T(position) · Rz · Ry · Rx · Skew · Scale · T(-anchor).
 *
 * So `position` is where the ANCHOR lands, as in After Effects. To move an
 * anchor without moving the picture, see `positionForAnchor`.
 */
export function composeTransform(v: TransformValues): Matrix4 {
  'worklet';
  const m = rigid4(v.x, v.y, v.z, v.rotationX, v.rotationY, v.rotation);
  const kx = skewSlope(v.skewX);
  const ky = skewSlope(v.skewY);
  // Skew · Scale = [[sx, kx·sy], [ky·sx, sy]], applied to the first two columns.
  const s00 = v.scaleX;
  const s01 = kx * v.scaleY;
  const s10 = ky * v.scaleX;
  const s11 = v.scaleY;
  for (let row = 0; row < 12; row += 4) {
    const p = m[row]!;
    const q = m[row + 1]!;
    const c0 = p * s00 + q * s10;
    const c1 = p * s01 + q * s11;
    m[row] = c0;
    m[row + 1] = c1;
    m[row + 3] = m[row + 3]! - c0 * v.anchorX - c1 * v.anchorY;
  }
  return m;
}

/**
 * Position that keeps a layer where it is while its anchor moves to
 * (anchorX, anchorY). Returns the new transform.x / y / z.
 */
export function positionForAnchor(
  v: TransformValues,
  anchorX: number,
  anchorY: number,
): { x: number; y: number; z: number } {
  'worklet';
  const m = composeTransform(v);
  return {
    x: m[0]! * anchorX + m[1]! * anchorY + m[3]!,
    y: m[4]! * anchorX + m[5]! * anchorY + m[7]!,
    z: m[8]! * anchorX + m[9]! * anchorY + m[11]!,
  };
}

/**
 * Camera view in centre-origin coordinates: zoom · perspective · (camera)⁻¹.
 *
 * `world` places the camera; the eye sits `focalLength` in front of that point
 * (towards the viewer) and the camera turns about the EYE, like a real one.
 * With no movement, rotation or zoom, the z = 0 plane maps onto itself.
 */
export function cameraView(world: Matrix4 | null, zoom: number, focalLength: number): Matrix4 {
  'worklet';
  const f = focalLength > 1 ? focalLength : 1;
  const s = zoom > 0.001 ? zoom : 0.001;
  const lens = [s, 0, 0, 0, 0, s, 0, 0, 0, 0, 1, 0, 0, 0, -1 / f, 1];
  const back = world === null ? null : invert4(world);
  if (back === null) return lens;
  return multiply4(lens, back);
}

/** Camera placement from its own transform. Its scale, skew and anchor have no meaning and are ignored. */
export function cameraWorld(v: TransformValues, focalLength: number): Matrix4 {
  'worklet';
  const f = focalLength > 1 ? focalLength : 1;
  const m = rigid4(v.x, v.y, v.z, v.rotationX, v.rotationY, v.rotation);
  // T(position) · T(0,0,f) · R · T(0,0,-f)
  m[3] = m[3]! - m[2]! * f;
  m[7] = m[7]! - m[6]! * f;
  m[11] = m[11]! + f - m[10]! * f;
  return m;
}

/** Maps a layer-space point through a matrix. `w` <= 0 means it is behind the eye. */
export function projectPoint(m: Matrix4, x: number, y: number, z = 0): { x: number; y: number; w: number } {
  'worklet';
  const w = m[12]! * x + m[13]! * y + m[14]! * z + m[15]!;
  const d = w === 0 ? 1e-9 : w;
  return {
    x: (m[0]! * x + m[1]! * y + m[2]! * z + m[3]!) / d,
    y: (m[4]! * x + m[5]! * y + m[6]! * z + m[7]!) / d,
    w,
  };
}

/**
 * The layer-space point (on the layer's own plane) seen at a composition point.
 * null if the layer is edge-on, has no size, or the point is behind the eye.
 */
export function unprojectPoint(m: Matrix4, px: number, py: number): Vec2 | null {
  'worklet';
  // For a point on the layer plane (z = 0) only columns 0, 1 and 3 matter: a 3x3.
  const a = m[0]!, b = m[1]!, c = m[3]!;
  const d = m[4]!, e = m[5]!, f = m[7]!;
  const g = m[12]!, h = m[13]!, i = m[15]!;
  const det = a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g);
  if (!(Math.abs(det) > 1e-12)) return null;
  const x = (e * i - f * h) * px + (c * h - b * i) * py + (b * f - c * e);
  const y = (f * g - d * i) * px + (a * i - c * g) * py + (c * d - a * f);
  const w = (d * h - e * g) * px + (b * g - a * h) * py + (a * e - b * d);
  if (w === 0) return null;
  const lx = x / w;
  const ly = y / w;
  if (g * lx + h * ly + i <= 0) return null;
  return { x: lx, y: ly };
}

/** Projected corners of a w x h box centred on the layer's origin: top-left, top-right, bottom-right, bottom-left. */
export function matrixToCorners(m: Matrix4, w: number, h: number): [Vec2, Vec2, Vec2, Vec2] {
  'worklet';
  const a = projectPoint(m, -w / 2, -h / 2);
  const b = projectPoint(m, w / 2, -h / 2);
  const c = projectPoint(m, w / 2, h / 2);
  const d = projectPoint(m, -w / 2, h / 2);
  return [
    { x: a.x, y: a.y },
    { x: b.x, y: b.y },
    { x: c.x, y: c.y },
    { x: d.x, y: d.y },
  ];
}

/** True when some part of the box is in front of the eye. */
export function isInFront(m: Matrix4, w: number, h: number): boolean {
  'worklet';
  const g = m[12]!;
  const k = m[13]!;
  const reach = (Math.abs(g) * w + Math.abs(k) * h) / 2;
  return m[15]! + reach > NEAR_W;
}

/** How much the matrix enlarges the layer around its centre (geometric mean of both axes). */
export function matrixScale(m: Matrix4): number {
  'worklet';
  const w = m[15]!;
  if (!(w > 0)) return 0;
  const cx = m[3]! / w;
  const cy = m[7]! / w;
  const a = (m[0]! - cx * m[12]!) / w;
  const b = (m[1]! - cx * m[13]!) / w;
  const c = (m[4]! - cy * m[12]!) / w;
  const d = (m[5]! - cy * m[13]!) / w;
  return Math.sqrt(Math.abs(a * d - b * c));
}

/** The transform of an untouched layer. */
export function neutralTransform(): TransformValues {
  'worklet';
  return {
    x: 0, y: 0, z: 0, scaleX: 1, scaleY: 1, rotation: 0, rotationX: 0, rotationY: 0,
    anchorX: 0, anchorY: 0, skewX: 0, skewY: 0, opacity: 1,
  };
}
