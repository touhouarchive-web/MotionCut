/** The short side names a format: 1080x1920 and 1920x1080 are both "1080p". */
export const RESOLUTIONS: { side: number; label: string; hint: string }[] = [
  { side: 720, label: '720p', hint: 'Smaller files' },
  { side: 1080, label: '1080p', hint: 'Best for phones' },
  { side: 1440, label: '1440p', hint: 'Sharper' },
  { side: 2160, label: '4K', hint: 'Largest, slow to export' },
];
export const FRAME_RATES = [24, 25, 30, 50, 60];

export function resolutionLabel(width: number, height: number): string {
  const side = Math.min(width, height);
  return RESOLUTIONS.find((r) => r.side === side)?.label ?? `${side}p`;
}

export function formatLabel(width: number, height: number, fps: number): string {
  return `${resolutionLabel(width, height)} · ${Number.isInteger(fps) ? fps : fps.toFixed(2)}`;
}

/** Same shape, other short side. Encoders need even sides. */
export function resized(width: number, height: number, side: number): { width: number; height: number } {
  const scale = side / Math.min(width, height);
  const even = (v: number) => Math.max(2, Math.round((v * scale) / 2) * 2);
  return { width: even(width), height: even(height) };
}
