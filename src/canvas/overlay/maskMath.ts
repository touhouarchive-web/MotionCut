/** Mask handles. A mask lives in its layer's space: T(x, y) · R(rotation) around the mask's own centre. */
import { sampleNumber } from '@/engine/interpolation';
import { cosDeg, sinDeg } from '@/engine/matrix';
import type { Mask, MaskKind, Vec2, VectorPath } from '@/engine/types';

import { distance, midpoint, MIN_SIDE_FOR_HANDLE, OUTER_GAP, rectOfSize, type Handle, type Rect } from './gizmoMath';
import { multiply3, type Mat3 } from './homography';
import { pathBounds } from './pathEdit';
import type { Size } from './viewportMath';

export type MaskValues = {
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
  cornerRadius: number;
  feather: number;
};
export type MaskHandleId = 'tl' | 'tr' | 'br' | 'bl' | 't' | 'r' | 'b' | 'l' | 'rotate' | 'feather' | 'radius';
export type MaskHandle = Handle<MaskHandleId>;

const MIN_SIZE = 2;
const DEG = 180 / Math.PI;

export function maskValuesAt(mask: Mask, localTime: number, live: Partial<MaskValues> | null): MaskValues {
  'worklet';
  return {
    x: live?.x ?? sampleNumber(mask.x, localTime),
    y: live?.y ?? sampleNumber(mask.y, localTime),
    width: live?.width ?? Math.max(0, sampleNumber(mask.width, localTime)),
    height: live?.height ?? Math.max(0, sampleNumber(mask.height, localTime)),
    rotation: live?.rotation ?? sampleNumber(mask.rotation, localTime),
    cornerRadius: live?.cornerRadius ?? Math.max(0, sampleNumber(mask.cornerRadius, localTime)),
    feather: live?.feather ?? Math.max(0, sampleNumber(mask.feather, localTime)),
  };
}

/** Mask space (origin at the mask's centre) → wherever `layerPlane` goes. */
export function maskPlane(layerPlane: Mat3, v: MaskValues): Mat3 {
  'worklet';
  const c = cosDeg(v.rotation);
  const s = sinDeg(v.rotation);
  return multiply3(layerPlane, [c, -s, v.x, s, c, v.y, 0, 0, 1]);
}

/** Layer space → mask space. */
export function toMaskSpace(v: MaskValues, p: Vec2): Vec2 {
  'worklet';
  const c = cosDeg(v.rotation);
  const s = sinDeg(v.rotation);
  const dx = p.x - v.x;
  const dy = p.y - v.y;
  return { x: dx * c + dy * s, y: -dx * s + dy * c };
}

/** Outline box in mask space. A linear mask is just a line; a path has bounds of its own. */
export function maskBox(kind: MaskKind, v: MaskValues, path: VectorPath | null): Rect {
  'worklet';
  if (kind === 'path') return (path === null ? null : pathBounds(path)) ?? rectOfSize(0, 0);
  return rectOfSize(v.width, kind === 'linear' ? 0 : v.height);
}

export function insideMask(kind: MaskKind, v: MaskValues, box: Rect, p: Vec2): boolean {
  'worklet';
  if (kind === 'linear') return true;
  const m = toMaskSpace(v, p);
  if (m.y < box.top || m.y > box.bottom) return false;
  return kind === 'mirror' || (m.x >= box.left && m.x <= box.right);
}

/** Handles on screen. `map` takes mask space to the screen. */
export function maskHandles(
  kind: MaskKind,
  v: MaskValues,
  box: Rect,
  map: (x: number, y: number) => Vec2,
  view: Size,
): MaskHandle[] {
  'worklet';
  const cx = (box.left + box.right) / 2;
  const centre = map(cx, (box.top + box.bottom) / 2);
  const top = map(cx, box.top);
  const bottom = map(cx, box.bottom);
  // Outward direction from the mask's own up axis, so it is defined for a line too.
  const up = map(cx, box.top - 1);
  const down = map(cx, box.top + 1);
  let ux = up.x - down.x;
  let uy = up.y - down.y;
  const len = Math.hypot(ux, uy) || 1;
  ux /= len;
  uy /= len;

  const margin = 20;
  const keep = (p: Vec2): Vec2 => ({
    x: Math.min(view.width - margin, Math.max(margin, p.x)),
    y: Math.min(view.height - margin, Math.max(margin, p.y)),
  });
  const soft = map(cx, box.top - v.feather);
  const out: MaskHandle[] = [];
  const add = (id: MaskHandleId, p: Vec2, angle = 0) => out.push({ id, x: p.x, y: p.y, angle });

  const feather = keep({ x: soft.x + ux * OUTER_GAP, y: soft.y + uy * OUTER_GAP });
  let rotate = keep({ x: bottom.x - ux * OUTER_GAP, y: bottom.y - uy * OUTER_GAP });
  // Both squeezed into the same edge of the view: put them side by side.
  if (distance(rotate, feather) < 44) rotate = keep({ x: feather.x + (feather.x < view.width / 2 ? 46 : -46), y: feather.y });
  add('rotate', rotate);
  add('feather', feather);

  const angle = Math.atan2(uy, ux) * DEG + 90;
  if (kind === 'mirror') {
    add('t', top, angle);
    add('b', bottom, angle);
    return out;
  }
  // A path is shaped by its nodes and scaled with two fingers.
  if (kind === 'linear' || kind === 'path') return out;

  const tl = map(box.left, box.top);
  const tr = map(box.right, box.top);
  const br = map(box.right, box.bottom);
  const bl = map(box.left, box.bottom);
  add('tl', tl);
  add('tr', tr);
  add('br', br);
  add('bl', bl);
  if (Math.min(distance(tl, tr), distance(bl, br)) >= MIN_SIDE_FOR_HANDLE) {
    add('t', midpoint(tl, tr), angle);
    add('b', midpoint(bl, br), angle);
  }
  if (Math.min(distance(tl, bl), distance(tr, br)) >= MIN_SIDE_FOR_HANDLE) {
    add('l', midpoint(tl, bl), angle + 90);
    add('r', midpoint(tr, br), angle + 90);
  }
  if (kind === 'rectangle' && Math.min(distance(tl, tr), distance(tl, bl)) >= MIN_SIDE_FOR_HANDLE * 1.4) {
    // On the diagonal, one step inside the corner's arc.
    const r = Math.min(v.cornerRadius, v.width / 2, v.height / 2);
    const p = map(box.left + r, box.top + r);
    const toCentre = Math.hypot(centre.x - p.x, centre.y - p.y) || 1;
    const step = Math.min(30, toCentre);
    add('radius', { x: p.x + ((centre.x - p.x) / toCentre) * step, y: p.y + ((centre.y - p.y) / toCentre) * step });
  }
  return out;
}

/**
 * Drags one handle. `from` and `to` are finger positions in the mask space of
 * `base`. Sizes change around the mask's centre, so a shape keeps its place.
 */
export function dragMaskHandle(id: MaskHandleId, base: MaskValues, from: Vec2, to: Vec2): MaskValues {
  'worklet';
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const out: MaskValues = { ...base };
  const wide = (d: number) => Math.max(MIN_SIZE, base.width + 2 * d);
  const tall = (d: number) => Math.max(MIN_SIZE, base.height + 2 * d);
  switch (id) {
    case 'l':
      out.width = wide(-dx);
      break;
    case 'r':
      out.width = wide(dx);
      break;
    case 't':
      out.height = tall(-dy);
      break;
    case 'b':
      out.height = tall(dy);
      break;
    case 'tl':
    case 'tr':
    case 'br':
    case 'bl': {
      // Corners keep the proportions; the side handles are there to change them.
      const sx = id === 'tl' || id === 'bl' ? -1 : 1;
      const sy = id === 'tl' || id === 'tr' ? -1 : 1;
      const cx = (base.width / 2) * sx;
      const cy = (base.height / 2) * sy;
      const len = cx * cx + cy * cy || 1;
      const factor = Math.max(0.001, 1 + (dx * cx + dy * cy) / len);
      out.width = Math.max(MIN_SIZE, base.width * factor);
      out.height = Math.max(MIN_SIZE, base.height * factor);
      break;
    }
    case 'feather':
      out.feather = Math.max(0, base.feather - dy);
      break;
    case 'radius': {
      const most = Math.min(base.width, base.height) / 2;
      out.cornerRadius = Math.min(most, Math.max(0, Math.min(base.cornerRadius, most) + (dx + dy) / 2));
      break;
    }
    case 'rotate':
      break;
  }
  return out;
}
