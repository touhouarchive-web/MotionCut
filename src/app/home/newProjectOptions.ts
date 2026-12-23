import { aspectSize } from '@/engine/factories';
import type { AspectRatioId } from '@/engine/types';

export type RatioId = AspectRatioId | 'custom';
export type RatioOption = { id: RatioId; w: number; h: number };

/** In the order they are shown. `custom` is typed as width and height. */
export const RATIO_OPTIONS: RatioOption[] = [
  { id: '16:9', w: 16, h: 9 },
  { id: '9:16', w: 9, h: 16 },
  { id: '4:5', w: 4, h: 5 },
  { id: '1:1', w: 1, h: 1 },
  { id: '4:3', w: 4, h: 3 },
  { id: '21:9', w: 21, h: 9 },
  { id: 'custom', w: 1, h: 1 },
];

/** Short side in px. */
export const RESOLUTION_OPTIONS: { value: number; label: string }[] = [
  { value: 720, label: '720p (HD)' },
  { value: 1080, label: '1080p (Full HD)' },
  { value: 1440, label: '1440p (2K)' },
  { value: 2160, label: '2160p (4K)' },
];

export const FPS_OPTIONS = [24, 25, 30, 50, 60];

export const MIN_SIDE = 64;
export const MAX_SIDE = 4096;

export type Size = { width: number; height: number };

export function canvasSize(ratio: RatioId, shortSide: number, custom: Size): Size {
  if (ratio !== 'custom') return aspectSize(ratio, shortSide);
  // Video encoders need even sides.
  const side = (v: number) => Math.min(MAX_SIDE, Math.max(MIN_SIDE, Math.round(v / 2) * 2));
  return { width: side(custom.width), height: side(custom.height) };
}

/** "Project 4": the first number that no existing project uses. */
export function defaultProjectName(existing: readonly string[]): string {
  const taken = new Set(existing.map((n) => n.trim().toLowerCase()));
  let n = 1;
  while (taken.has(`project ${n}`)) n += 1;
  return `Project ${n}`;
}
