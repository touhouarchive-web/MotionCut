/**
 * Output sizes, bitrates and the choice of encoder. Pure: the phone's answer to
 * "can you encode this?" is passed in.
 */
import type { EncoderConfig } from '../native/encoderConfigs';
import type { ExportSettings } from '../types';

export const RESOLUTIONS = [480, 720, 1080, 1440, 2160];
export const FRAME_RATES = [24, 25, 30, 50, 60];

export const AUDIO_SAMPLE_RATE = 48000;
export const AUDIO_CHANNELS = 2;

/** Mbit/s for a 16:9 picture at 30 fps and medium quality, by short side. */
const MEDIUM_MBPS: [shortSide: number, mbps: number][] = [
  [240, 0.8],
  [480, 3],
  [720, 6],
  [1080, 12],
  [1440, 22],
  [2160, 45],
];
const QUALITY_FACTOR: Record<ExportSettings['quality'], number> = { low: 0.55, medium: 1, high: 1.7 };

const even = (n: number): number => Math.max(2, Math.round(n / 2) * 2);

/** Output size with `shortSide` px on the short side and the canvas's aspect ratio. */
export function outputSize(
  canvas: { width: number; height: number },
  shortSide: number,
  align = 2,
): { width: number; height: number } {
  const w = canvas.width > 0 ? canvas.width : 9;
  const h = canvas.height > 0 ? canvas.height : 16;
  const k = shortSide / Math.min(w, h);
  if (align <= 2) return { width: even(w * k), height: even(h * k) };
  // Round down, so that a size the phone just about supports stays within its limits.
  const down = (n: number) => Math.max(align, Math.floor((n + 0.5) / align) * align);
  return { width: down(w * k), height: down(h * k) };
}

function interpolateMbps(shortSide: number): number {
  const table = MEDIUM_MBPS;
  if (shortSide <= table[0]![0]) return table[0]![1];
  for (let i = 1; i < table.length; i++) {
    const [s1, m1] = table[i]!;
    if (shortSide > s1) continue;
    const [s0, m0] = table[i - 1]!;
    // Bitrate grows with a power of the size, so interpolate on logarithms.
    const f = Math.log(shortSide / s0) / Math.log(s1 / s0);
    return m0 * (m1 / m0) ** f;
  }
  const [s, m] = table[table.length - 1]!;
  return m * (shortSide / s) ** 1.9;
}

/** Bits per second for an H.264 picture of this size. */
export function videoBitRate(width: number, height: number, fps: number, quality: ExportSettings['quality']): number {
  const shortSide = Math.min(width, height);
  const area = (width * height) / ((shortSide * shortSide * 16) / 9);
  // Twice the frames need less than twice the bits, because neighbours look alike.
  const motion = (fps / 30) ** 0.6;
  const bps = interpolateMbps(shortSide) * 1e6 * area ** 0.85 * motion * QUALITY_FACTOR[quality];
  return Math.round(Math.min(120e6, Math.max(300e3, bps)) / 1000) * 1000;
}

export function audioBitRate(quality: ExportSettings['quality']): number {
  return quality === 'low' ? 128000 : quality === 'medium' ? 192000 : 256000;
}

/** Rough file size, for showing before an export and for checking free space. */
export function estimateBytes(
  canvas: { width: number; height: number },
  settings: ExportSettings,
  duration: number,
): number {
  const { width, height } = outputSize(canvas, settings.resolution);
  const bits = videoBitRate(width, height, settings.fps, settings.quality) + audioBitRate(settings.quality);
  return Math.ceil((bits * Math.max(0, duration)) / 8);
}

export type { EncoderConfig };

export type EncoderChoice = {
  encoderName: string;
  width: number;
  height: number;
  fps: number;
  bitRate: number;
  /** Tells the user what was changed, if anything. */
  message: string | null;
};

export function resolutionLabel(shortSide: number): string {
  return shortSide >= 2160 ? '4K' : shortSide >= 1440 ? '2K' : `${shortSide}p`;
}

function changeMessage(wantedSize: number, wantedFps: number, size: number, fps: number): string | null {
  if (wantedSize === size && wantedFps === fps) return null;
  return `This phone can't export ${resolutionLabel(wantedSize)} at ${wantedFps} fps, so ${resolutionLabel(size)} at ${fps} fps is used.`;
}

/**
 * Finds an encoder for the wanted settings, or the nearest ones that work: first
 * the same size at a lower frame rate, then smaller sizes. Hardware encoders are
 * preferred; a software one is used only when no size works in hardware.
 *
 * `query` returns configurations that the phone accepted, possibly adjusted.
 */
export function chooseEncoder(
  canvas: { width: number; height: number },
  settings: ExportSettings,
  query: (width: number, height: number, fps: number, bitRate: number) => EncoderConfig[],
): EncoderChoice | null {
  const wantedFps = Math.max(1, Math.round(settings.fps));
  const rates = [wantedFps, ...[50, 30].filter((r) => r < wantedFps)];
  const sizes = [settings.resolution, ...RESOLUTIONS.filter((r) => r < settings.resolution).reverse()];
  const cache = new Map<string, EncoderConfig[]>();
  const ask = (width: number, height: number, fps: number): EncoderConfig[] => {
    const key = `${width}x${height}@${fps}`;
    let found = cache.get(key);
    if (!found) {
      found = query(width, height, fps, videoBitRate(width, height, fps, settings.quality));
      cache.set(key, found);
    }
    return found;
  };
  for (const hardware of [true, false]) {
    for (const shortSide of sizes) {
      for (const fps of rates) {
        // Some encoders only take multiples of 16, which few of them say.
        for (const align of [2, 16]) {
          const { width, height } = outputSize(canvas, shortSide, align);
          const match = ask(width, height, fps).find(
            (c) => c.hardwareAccelerated === hardware && c.width === width && c.height === height && c.frameRate >= fps,
          );
          if (!match) continue;
          return {
            encoderName: match.encoderName,
            width,
            height,
            fps,
            bitRate: match.bitRate,
            message: changeMessage(settings.resolution, wantedFps, shortSide, fps),
          };
        }
      }
    }
  }
  // Nothing fits our own rules. Rather than refuse, take what the phone offered, if it has the canvas's shape.
  const shape = canvas.width / canvas.height;
  const score = (c: EncoderConfig) => (c.hardwareAccelerated ? 1e9 : 0) + c.width * c.height;
  let best: EncoderConfig | null = null;
  for (const configs of cache.values()) {
    for (const c of configs) {
      if (Math.abs(c.width / c.height / shape - 1) > 0.02 || c.width % 2 || c.height % 2 || c.frameRate < 15) continue;
      if (!best || score(c) > score(best)) best = c;
    }
  }
  if (!best) return null;
  const shortSide = Math.min(best.width, best.height);
  const fps = Math.min(wantedFps, Math.floor(best.frameRate));
  return {
    encoderName: best.encoderName,
    width: best.width,
    height: best.height,
    fps,
    bitRate: best.bitRate,
    message: changeMessage(settings.resolution, wantedFps, shortSide, fps),
  };
}
