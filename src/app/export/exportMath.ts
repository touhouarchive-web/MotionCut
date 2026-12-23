export const RESOLUTIONS = [
  { value: '480', label: '480p' },
  { value: '720', label: '720p' },
  { value: '1080', label: '1080p' },
  { value: '1440', label: '1440p' },
  { value: '2160', label: '4K' },
] as const;
export type ResolutionValue = (typeof RESOLUTIONS)[number]['value'];

export const FRAME_RATES = [
  { value: '24', label: '24' },
  { value: '25', label: '25' },
  { value: '30', label: '30' },
  { value: '50', label: '50' },
  { value: '60', label: '60' },
] as const;
export type FrameRateValue = (typeof FRAME_RATES)[number]['value'];

/** The option a sheet starts on: the project's own rate, or the closest there is. */
export function nearest<T extends string>(options: readonly { value: T }[], wanted: number): T {
  return options.reduce((best, o) =>
    Math.abs(Number(o.value) - wanted) < Math.abs(Number(best.value) - wanted) ? o : best,
  ).value;
}

export const QUALITIES = [
  { value: 'low', label: 'Smaller file' },
  { value: 'medium', label: 'Balanced' },
  { value: 'high', label: 'Best' },
] as const;
export type QualityValue = (typeof QUALITIES)[number]['value'];

/** "18 MB", "1.2 GB", "640 KB". */
export function formatBytes(bytes: number): string {
  if (bytes < 1e6) return `${Math.max(1, Math.round(bytes / 1e3))} KB`;
  if (bytes < 1e7) return `${(bytes / 1e6).toFixed(1)} MB`;
  if (bytes < 1e9) return `${Math.round(bytes / 1e6)} MB`;
  return `${(bytes / 1e9).toFixed(1)} GB`;
}

/** Null until the pace is known well enough to say something. */
export function timeLeft(progress: number, elapsedMs: number): string | null {
  if (progress < 0.04 || progress >= 1 || elapsedMs < 2500) return null;
  const seconds = ((elapsedMs / progress) * (1 - progress)) / 1000;
  if (seconds < 10) return 'A few seconds left';
  if (seconds < 55) return `About ${Math.round(seconds / 10) * 10} s left`;
  const minutes = Math.round(seconds / 60);
  return minutes <= 1 ? 'About 1 min left' : `About ${minutes} min left`;
}

/** "1080p · 30 fps · Balanced" */
export function settingsLabel(s: { resolution: number; fps: number; quality: QualityValue }): string {
  const size = RESOLUTIONS.find((r) => r.value === String(s.resolution))?.label ?? `${s.resolution}p`;
  const quality = QUALITIES.find((q) => q.value === s.quality)?.label ?? s.quality;
  return `${size} · ${s.fps} fps · ${quality}`;
}
