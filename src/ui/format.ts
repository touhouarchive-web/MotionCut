/** Plain formatting helpers (no React Native imports: covered by vitest). */

const pad2 = (n: number) => (n < 10 ? `0${n}` : `${n}`);

/** 3.4 s at 30 fps -> "00:03:12"; hours appear only when needed. */
export function formatTimecode(seconds: number, fps: number): string {
  const rate = Math.max(1, Math.round(fps));
  const total = Math.max(0, Math.round((Number.isFinite(seconds) ? seconds : 0) * rate));
  const frames = total % rate;
  const secs = Math.floor(total / rate);
  const h = Math.floor(secs / 3600);
  const mm = pad2(Math.floor((secs % 3600) / 60));
  const base = `${mm}:${pad2(secs % 60)}:${pad2(frames)}`;
  return h > 0 ? `${h}:${base}` : base;
}

/** "3.2s" under a minute, "1:05" above. */
export function formatDuration(seconds: number): string {
  const s = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  if (s < 59.95) return `${s.toFixed(1)}s`;
  const whole = Math.round(s);
  const h = Math.floor(whole / 3600);
  const m = Math.floor((whole % 3600) / 60);
  return h > 0 ? `${h}:${pad2(m)}:${pad2(whole % 60)}` : `${m}:${pad2(whole % 60)}`;
}

/** 1 -> "1x", 0.25 -> "0.25x", 1.5 -> "1.5x". */
export function formatRate(rate: number): string {
  const digits = rate < 1 ? 2 : 1;
  return `${trimZeros(rate.toFixed(digits))}x`;
}

function trimZeros(s: string): string {
  return s.includes('.') ? s.replace(/\.?0+$/, '') : s;
}

/** Decimal places that a step needs once scaled for display (at most 3). */
export function decimalsFor(step: number, displayScale = 1): number {
  const shown = Math.abs(step * displayScale);
  if (!(shown > 0)) return 0;
  for (let d = 0; d < 3; d++) {
    const scaled = shown * 10 ** d;
    if (Math.abs(scaled - Math.round(scaled)) < 1e-6) return d;
  }
  return 3;
}

export type FormatValueOptions = { displayScale?: number; unit?: string; decimals?: number };

export function formatValue(value: number, options: FormatValueOptions = {}): string {
  const { displayScale = 1, unit = '', decimals = 0 } = options;
  const shown = (Number.isFinite(value) ? value : 0) * displayScale;
  const text = shown.toFixed(decimals);
  // toFixed keeps the sign of tiny negatives: "-0", "-0.0".
  const clean = Number(text) === 0 ? text.replace('-', '') : text;
  return `${clean}${unit}`;
}

/** Reads what people type: "12", "-1,5", "50 %", ".5". Null when it isn't a number. */
export function parseNumber(text: string): number | null {
  const match = text.trim().replace(',', '.').replace('\u2212', '-').match(/^[+-]?(\d+\.?\d*|\.\d+)/);
  if (!match) return null;
  const n = Number(match[0]);
  return Number.isFinite(n) ? n : null;
}
