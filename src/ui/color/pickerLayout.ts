/** Geometry of the picker's canvas: colour square, hue bar, optional alpha bar. */
export type Box = { x: number; y: number; width: number; height: number };
export type PickerLayout = { square: Box; hue: Box; alpha: Box | null };
export type PickerZone = 'square' | 'hue' | 'alpha';

export const BAR = 20;
export const GAP = 14;
/** Room for the thumbs at the edges. */
export const INSET = 10;

export function pickerLayout(width: number, height: number, withAlpha: boolean): PickerLayout {
  const bars = (withAlpha ? 2 : 1) * (BAR + GAP);
  const w = Math.max(0, width - INSET * 2);
  const square = { x: INSET, y: INSET, width: w, height: Math.max(0, height - bars - INSET * 2) };
  const hue = { x: INSET, y: square.y + square.height + GAP, width: w, height: BAR };
  const alpha = withAlpha ? { x: INSET, y: hue.y + BAR + GAP, width: w, height: BAR } : null;
  return { square, hue, alpha };
}

/** Which control a touch belongs to; the gaps go to the nearest bar. */
export function zoneAt(layout: PickerLayout, y: number): PickerZone {
  'worklet';
  if (y < layout.square.y + layout.square.height + GAP / 2) return 'square';
  if (layout.alpha && y >= layout.alpha.y - GAP / 2) return 'alpha';
  return 'hue';
}

/** Position inside a box, 0..1. */
export function within(position: number, start: number, size: number): number {
  'worklet';
  if (!(size > 0)) return 0;
  const f = (position - start) / size;
  return f < 0 ? 0 : f > 1 ? 1 : f;
}
