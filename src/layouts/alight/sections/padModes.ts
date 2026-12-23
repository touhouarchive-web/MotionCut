import { positionForAnchor, type TransformValues } from '@/engine/matrix';
import type { PropertyPath, TransformKey } from '@/engine/types';

/** The items of the right rail in Move & Transform, and what a swipe does in each. */
export type PadMode = 'move' | 'rotate' | 'scale' | 'skew' | 'pivot';
/** The value boxes that a swipe changes: the first or the second group of the mode. */
export type PadGroup = 0 | 1;

export type PadBox = { key: TransformKey; label: string; name: string };
export type PadDef = {
  id: PadMode;
  title: string;
  /** null: the font has no such icon, so the rail draws it. */
  icon: string | null;
  groups: PadBox[][];
  hints: string[];
  /** Resting values of everything the mode can change. */
  rest: Partial<Record<TransformKey, number>>;
};

const box = (key: TransformKey, label: string, name: string): PadBox => ({ key, label, name });

export const PAD_MODES: PadDef[] = [
  {
    id: 'move',
    title: 'Position',
    icon: 'lucide:move',
    groups: [[box('x', 'X', 'Position X'), box('y', 'Y', 'Position Y')], [box('z', 'Z', 'Depth')]],
    hints: ['Swipe here to move the layer', 'Swipe up to bring it closer, down to push it away'],
    rest: { x: 0, y: 0, z: 0 },
  },
  {
    id: 'rotate',
    title: 'Rotation',
    icon: 'lucide:rotate-cw-square',
    groups: [[box('rotation', 'Z', 'Rotation')], [box('rotationX', 'X', 'Tilt up and down'), box('rotationY', 'Y', 'Tilt left and right')]],
    hints: ['Turn the dial', 'Swipe here to tilt the layer'],
    rest: { rotation: 0, rotationX: 0, rotationY: 0 },
  },
  {
    id: 'scale',
    title: 'Scale',
    icon: 'lucide:scaling',
    groups: [[box('scaleX', 'W', 'Width'), box('scaleY', 'H', 'Height')]],
    hints: ['Swipe here to resize the layer'],
    rest: { scaleX: 1, scaleY: 1 },
  },
  {
    id: 'skew',
    title: 'Skew',
    icon: null,
    groups: [[box('skewX', 'X', 'Skew sideways'), box('skewY', 'Y', 'Skew up and down')]],
    hints: ['Swipe here to slant the layer'],
    rest: { skewX: 0, skewY: 0 },
  },
  {
    id: 'pivot',
    title: 'Pivot',
    icon: 'lucide:locate-fixed',
    groups: [[box('anchorX', 'X', 'Pivot X'), box('anchorY', 'Y', 'Pivot Y')]],
    hints: ['Swipe here to move the pivot'],
    rest: { anchorX: 0, anchorY: 0 },
  },
];
/** A camera pans, dollies, rolls and tilts; it has no size, skew or pivot. */
export const CAMERA_MODES: PadDef[] = PAD_MODES.filter((m) => m.id === 'move' || m.id === 'rotate').map((m) =>
  m.id === 'move'
    ? { ...m, hints: ['Swipe here to pan the camera', 'Swipe up to move in, down to move out'] }
    : { ...m, hints: ['Turn the dial to roll', 'Swipe here to tilt the camera'] },
);

export const modePaths = (mode: PadDef): PropertyPath[] => mode.groups.flat().map((b) => `transform.${b.key}`);

export type Canvas = { width: number; height: number };
type Values = Partial<Record<TransformKey, number>>;

/** Finger travel is slowed down, so that a swipe is more precise than dragging on the canvas. */
const SLOW = 0.5;
/** dp of travel that double the size, above 100%. */
const DOUBLING = 130;

/**
 * Size after `travel` dp. Above 100% the same travel multiplies by the same factor; below, it adds the
 * same amount, so that a swipe reaches 0% for a layer that grows from nothing, and gets it back from there.
 */
function resize(value: number, travel: number): number {
  'worklet';
  const rate = Math.LN2 / DOUBLING;
  const size = Math.abs(value);
  const place = (size > 1 ? Math.log(size) : size - 1) + travel * rate;
  const next = place > 0 ? Math.exp(place) : Math.max(0, 1 + place);
  return value < 0 ? -next : next;
}

/** At 90 degrees a slanted layer is infinitely wide. */
function limitSkew(value: number): number {
  'worklet';
  return Math.min(85, Math.max(-85, value));
}

/** Moves the pivot and makes up for it with the position, so the picture stays where it is. */
function pivotTo(base: TransformValues, anchorX: number, anchorY: number): Values {
  'worklet';
  const at = positionForAnchor(base, anchorX, anchorY);
  const tilted = Math.abs(at.z - base.z) > 1e-6;
  return tilted ? { anchorX, anchorY, x: at.x, y: at.y, z: at.z } : { anchorX, anchorY, x: at.x, y: at.y };
}

/**
 * New values for a swipe of (dx, dy) dp from `base`. `pxPerDp` is how many canvas
 * px one dp covers on screen. Runs on the UI thread.
 */
export function swipe(mode: PadMode, group: PadGroup, base: TransformValues, dx: number, dy: number, pxPerDp: number, linked: boolean): Values {
  'worklet';
  const step = pxPerDp * SLOW;
  if (mode === 'move') {
    if (group === 1) return { z: base.z - dy * step * 2 };
    return { x: base.x + dx * step, y: base.y + dy * step };
  }
  if (mode === 'rotate') {
    if (group === 0) return { rotation: base.rotation + dx * 0.5 };
    return { rotationX: base.rotationX - dy * 0.5, rotationY: base.rotationY + dx * 0.5 };
  }
  if (mode === 'scale') {
    if (!linked) return { scaleX: resize(base.scaleX, dx), scaleY: resize(base.scaleY, -dy) };
    const largest = Math.abs(base.scaleX) > Math.abs(base.scaleY) ? base.scaleX : base.scaleY;
    const next = resize(largest, dx - dy);
    if (largest === 0) return { scaleX: next, scaleY: next };
    return { scaleX: (base.scaleX / largest) * next, scaleY: (base.scaleY / largest) * next };
  }
  if (mode === 'skew') {
    return { skewX: limitSkew(base.skewX + dx * 0.3), skewY: limitSkew(base.skewY + dy * 0.3) };
  }
  return pivotTo(base, base.anchorX + dx * step, base.anchorY + dy * step);
}

/** Rotation after the finger went from angle `from` to `to` (radians) around the dial, keeping whole turns. */
export function dialTurn(rotation: number, from: number, to: number): number {
  'worklet';
  let delta = ((to - from) * 180) / Math.PI;
  while (delta > 180) delta -= 360;
  while (delta < -180) delta += 360;
  return rotation + delta;
}

/**
 * What a value box shows. Positions count from the top-left corner of the
 * canvas, sizes in percent; the engine keeps centre-based positions and factors.
 */
export function toShown(key: TransformKey, value: number, canvas: Canvas): number {
  'worklet';
  if (key === 'x') return value + canvas.width / 2;
  if (key === 'y') return value + canvas.height / 2;
  if (key === 'scaleX' || key === 'scaleY') return value * 100;
  return value;
}

export function fromShown(key: TransformKey, shown: number, canvas: Canvas): number {
  if (key === 'x') return shown - canvas.width / 2;
  if (key === 'y') return shown - canvas.height / 2;
  if (key === 'scaleX' || key === 'scaleY') return shown / 100;
  if (key === 'skewX' || key === 'skewY') return limitSkew(shown);
  return shown;
}

/** Two decimals like the readouts of the pad, without "-0.00". */
export function shownText(value: number): string {
  'worklet';
  const text = value.toFixed(2);
  return text === '-0.00' ? '0.00' : text;
}

export const unitOf = (key: TransformKey): string =>
  key === 'scaleX' || key === 'scaleY' ? '%' : key.startsWith('rotation') || key.startsWith('skew') ? '°' : 'px';
