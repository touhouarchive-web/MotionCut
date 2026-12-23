import type { Crop } from '@/engine/types';

/** Crop edits on a unit square, so they don't depend on how large the picture is drawn. */
export type CropHandle = 'move' | 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';
type Rect = { x0: number; y0: number; x1: number; y1: number };

export const MIN_CROP = 0.05;
export const NO_CROP: Crop = { left: 0, top: 0, right: 0, bottom: 0 };

const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi);
const toRect = (c: Crop): Rect => ({ x0: c.left, y0: c.top, x1: 1 - c.right, y1: 1 - c.bottom });
const round = (v: number) => Math.round(v * 1e5) / 1e5;
const toCrop = (r: Rect): Crop => ({
  left: round(clamp(r.x0, 0, 1)),
  top: round(clamp(r.y0, 0, 1)),
  right: round(clamp(1 - r.x1, 0, 1)),
  bottom: round(clamp(1 - r.y1, 0, 1)),
});

/** Moves a handle by (dx, dy). `ratio` is width / height in unit-square space, or null when free. */
export function dragCrop(from: Crop, handle: CropHandle, dx: number, dy: number, ratio: number | null): Crop {
  const r = toRect(from);
  if (handle === 'move') {
    const mx = clamp(dx, -r.x0, 1 - r.x1);
    const my = clamp(dy, -r.y0, 1 - r.y1);
    return toCrop({ x0: r.x0 + mx, x1: r.x1 + mx, y0: r.y0 + my, y1: r.y1 + my });
  }
  const west = handle.includes('w');
  const east = handle.includes('e');
  const north = handle.includes('n');
  const south = handle.includes('s');
  const free: Rect = {
    x0: west ? clamp(r.x0 + dx, 0, r.x1 - MIN_CROP) : r.x0,
    x1: east ? clamp(r.x1 + dx, r.x0 + MIN_CROP, 1) : r.x1,
    y0: north ? clamp(r.y0 + dy, 0, r.y1 - MIN_CROP) : r.y0,
    y1: south ? clamp(r.y1 + dy, r.y0 + MIN_CROP, 1) : r.y1,
  };
  if (ratio === null) return toCrop(free);

  const horizontal = west || east;
  const vertical = north || south;
  // Space on each axis from the side (or centre line) that stays put.
  const cx = (r.x0 + r.x1) / 2;
  const cy = (r.y0 + r.y1) / 2;
  const maxW = west ? r.x1 : east ? 1 - r.x0 : 2 * Math.min(cx, 1 - cx);
  const maxH = north ? r.y1 : south ? 1 - r.y0 : 2 * Math.min(cy, 1 - cy);
  const wantW = free.x1 - free.x0;
  const wantH = free.y1 - free.y0;
  const wanted = horizontal && vertical ? Math.max(wantW, wantH * ratio) : horizontal ? wantW : wantH * ratio;
  const smallest = Math.max(MIN_CROP, MIN_CROP * ratio);
  const w = Math.min(Math.max(wanted, smallest), maxW, maxH * ratio);
  const h = w / ratio;
  return toCrop({
    x0: west ? r.x1 - w : east ? r.x0 : cx - w / 2,
    x1: west ? r.x1 : east ? r.x0 + w : cx + w / 2,
    y0: north ? r.y1 - h : south ? r.y0 : cy - h / 2,
    y1: north ? r.y1 : south ? r.y0 + h : cy + h / 2,
  });
}

/** The largest crop of that shape, as close to the current one as the picture allows. */
export function fitCropRatio(from: Crop, ratio: number): Crop {
  const r = toRect(from);
  const w = Math.min(1, ratio);
  const h = w / ratio;
  const x0 = clamp((r.x0 + r.x1) / 2 - w / 2, 0, 1 - w);
  const y0 = clamp((r.y0 + r.y1) / 2 - h / 2, 0, 1 - h);
  return toCrop({ x0, y0, x1: x0 + w, y1: y0 + h });
}

/** Shape of the crop in unit-square space for an output shape in pixels. */
export function unitRatio(outputRatio: number, sourceWidth: number, sourceHeight: number): number {
  return outputRatio / (sourceWidth / Math.max(1, sourceHeight));
}
