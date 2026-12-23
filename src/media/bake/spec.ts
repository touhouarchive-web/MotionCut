/**
 * What has to be baked for a layer, and under which name the result is cached.
 * Pure: equal specs always give equal keys.
 */
import { audioGainRamp } from '@/engine/evaluate';
import { needsBake } from '@/engine/timeMap';
import type { AudioLayer, ID, MediaAsset, Speed, VideoLayer } from '@/engine/types';

import type { GainPoint } from './dsp';

type Common = {
  key: string;
  /** Same for every range of one source at one constant speed; null if a part can't be reused. */
  family: string | null;
  uri: string;
  assetId: ID;
  sourceIn: number;
  sourceOut: number;
  speed: Speed;
  reversed: boolean;
  /** Length of the result, seconds. */
  duration: number;
};

export type VideoBakeSpec = Common & {
  kind: 'video';
  fps: number;
  /** Longest side of the result, px. */
  maxSide: number;
  /** Upright size and stored rotation of the source. */
  width: number;
  height: number;
  rotation: 0 | 90 | 180 | 270;
  fileDuration: number;
};

export type AudioBakeSpec = Common & {
  kind: 'audio';
  keepPitch: boolean;
  ramp: GainPoint[];
  fileDuration: number;
};

export type BakeSpec = VideoBakeSpec | AudioBakeSpec;

/** Longest side of retimed copies. Sharper than any phone preview, and full quality for 1080p exports. */
export const BAKE_MAX_SIDE = 1920;

/** 53-bit string hash (cyrb53), as 14 hex digits. Two seeds make collisions a non-issue here. */
export function hashText(text: string, seed = 0): string {
  let a = 0xdeadbeef ^ seed;
  let b = 0x41c6ce57 ^ seed;
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i);
    a = Math.imul(a ^ ch, 2654435761);
    b = Math.imul(b ^ ch, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(16).padStart(14, '0');
}

const r4 = (n: number): number => Math.round(n * 1e4) / 1e4;

function speedText(speed: Speed): string {
  return speed.mode === 'constant'
    ? `c${r4(speed.rate)}`
    : `v${speed.points.map((p) => `${r4(p.x)}:${r4(p.rate)}`).join(',')}`;
}

/** null when the clip can be played straight from its file. */
export function videoSpec(layer: VideoLayer, asset: MediaAsset, projectFps: number, maxSide = BAKE_MAX_SIDE): VideoBakeSpec | null {
  if (!needsBake(layer) || !(layer.duration > 0) || !(layer.sourceOut > layer.sourceIn)) return null;
  const fps = Math.max(1, Math.min(60, Math.round(projectFps)));
  const side = Math.min(maxSide, Math.max(asset.width, asset.height, 2));
  const family = ['v2', asset.uri, speedText(layer.speed), layer.reversed ? 'r' : 'f', fps, side].join('|');
  return {
    kind: 'video',
    key: `v${hashText(`${family}|${r4(layer.sourceIn)}|${r4(layer.sourceOut)}`)}`,
    family: layer.speed.mode === 'constant' ? hashText(family) : null,
    uri: asset.uri,
    assetId: asset.id,
    sourceIn: layer.sourceIn,
    sourceOut: layer.sourceOut,
    speed: layer.speed,
    reversed: layer.reversed,
    duration: layer.duration,
    fps,
    maxSide: side,
    width: asset.width,
    height: asset.height,
    rotation: asset.rotation,
    fileDuration: asset.duration,
  };
}

/** Loudness that a player can apply by itself: constant, and not above 100%. */
export function constantVolume(layer: VideoLayer | AudioLayer): number | null {
  if (layer.volume.keyframes.length > 0 || layer.fadeIn > 0 || layer.fadeOut > 0) return null;
  const v = Math.max(0, layer.volume.value);
  return v <= 1 ? v : null;
}

/**
 * null when the sound can be played straight from its file at a constant volume.
 * `convert` asks for a copy anyway, for files the player can't handle.
 */
export function audioSpec(layer: VideoLayer | AudioLayer, asset: MediaAsset, convert = false): AudioBakeSpec | null {
  if (!(layer.duration > 0) || !(layer.sourceOut > layer.sourceIn)) return null;
  const volume = constantVolume(layer);
  const retimed = needsBake(layer);
  if (volume !== null && !retimed && !convert) return null;
  if (volume === 0) return null;
  // A constant volume stays out of the file, so changing it needs no new bake.
  const ramp: GainPoint[] =
    volume !== null
      ? [{ time: 0, gain: 1 }, { time: layer.duration, gain: 1 }]
      : audioGainRamp({ ...layer, muted: false });
  const keepPitch = retimed && layer.preservePitch;
  const family = ['a2', asset.uri, speedText(layer.speed), layer.reversed ? 'r' : 'f', keepPitch ? 'p' : 't'].join('|');
  const loudness = volume !== null ? '1' : ramp.map((p) => `${r4(p.time)}:${r4(p.gain)}`).join(',');
  return {
    kind: 'audio',
    key: `a${hashText(`${family}|${r4(layer.sourceIn)}|${r4(layer.sourceOut)}|${loudness}`)}`,
    family: volume !== null && layer.speed.mode === 'constant' ? hashText(family) : null,
    uri: asset.uri,
    assetId: asset.id,
    sourceIn: layer.sourceIn,
    sourceOut: layer.sourceOut,
    speed: layer.speed,
    reversed: layer.reversed,
    duration: layer.duration,
    keepPitch,
    ramp,
    fileDuration: asset.duration,
  };
}
