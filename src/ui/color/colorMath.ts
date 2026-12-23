/** Colour conversions for the picker. Worklets; helpers come before callers. */
import { formatColor, parseColor } from '@/engine/interpolation';

/** h 0..360, s / v / a 0..1 */
export type Hsva = { h: number; s: number; v: number; a: number };

export function hsvaToHex(h: number, s: number, v: number, a: number): string {
  'worklet';
  const hue = (((h % 360) + 360) % 360) / 60;
  const c = v * s;
  const x = c * (1 - Math.abs((hue % 2) - 1));
  const m = v - c;
  const i = Math.floor(hue);
  const r = i === 0 || i === 5 ? c : i === 1 || i === 4 ? x : 0;
  const g = i === 1 || i === 2 ? c : i === 0 || i === 3 ? x : 0;
  const b = i === 3 || i === 4 ? c : i === 2 || i === 5 ? x : 0;
  return formatColor(r + m, g + m, b + m, a);
}

export function hexToHsva(hex: string): Hsva {
  'worklet';
  const [r, g, b, a] = parseColor(hex);
  const max = Math.max(r, g, b);
  const d = max - Math.min(r, g, b);
  let h = 0;
  if (d > 0) {
    if (max === r) h = ((g - b) / d + 6) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
  }
  return { h: h * 60, s: max > 0 ? d / max : 0, v: max, a };
}

/** "#abc", "ff8800", "#FF8800CC" -> '#RRGGBB' / '#RRGGBBAA'; null if it isn't a colour. */
export function normalizeHex(text: string, allowAlpha: boolean): string | null {
  const raw = text.trim().replace(/^#/, '');
  if (!/^[0-9a-f]+$/i.test(raw)) return null;
  const long = raw.length === 3 || raw.length === 4 ? [...raw].map((c) => c + c).join('') : raw;
  if (long.length !== 6 && long.length !== 8) return null;
  const upper = long.toUpperCase();
  const alpha = upper.slice(6);
  return `#${upper.slice(0, 6)}${allowAlpha && alpha !== '' && alpha !== 'FF' ? alpha : ''}`;
}

/** Black or white, whichever reads better on `hex`. */
export function readableOn(hex: string): '#000000' | '#FFFFFF' {
  const [r, g, b, a] = parseColor(hex);
  // Drawn over a dark surface, so transparency darkens it.
  return (0.299 * r + 0.587 * g + 0.114 * b) * a > 0.55 ? '#000000' : '#FFFFFF';
}

export const DEFAULT_SWATCHES: readonly string[] = [
  '#FFFFFF', '#000000', '#8E8E93', '#FF3B30', '#FF9500', '#FFCC00', '#34C759', '#00C7BE',
  '#32ADE6', '#007AFF', '#5856D6', '#AF52DE', '#FF2D55', '#A2845E',
];

const MAX_RECENT = 10;

/** Newest first, without repeats. */
export function pushRecent(list: readonly string[], hex: string): string[] {
  return [hex, ...list.filter((c) => c !== hex)].slice(0, MAX_RECENT);
}
