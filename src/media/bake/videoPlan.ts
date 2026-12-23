/** Splits a video bake into short jobs for the background thread. Pure. */
import { clampedSourceTime } from '@/engine/timeMap';

import { openRange, type FrameTiming } from '../export/render/plan';
import type { VideoBakeSpec } from './spec';

export type BakeJob = {
  /** File range to open. */
  from: number;
  to: number;
  /** File times to decode, ascending, relative to `from`. */
  times: number[];
  /** The decoder of the job before can go on (forward playback). */
  continues: boolean;
};

export type VideoBakePlan = {
  frames: number;
  reversed: boolean;
  jobs: BakeJob[];
};

/** Start decoding a little early: the frame on screen began before the time asked for. */
const LOOKBACK_S = 0.25;
/** So that a frame stamped exactly at the wanted time counts as reached. */
const AHEAD_S = 0.002;
const FORWARD_JOB_FRAMES = 24;

/** Reversed clips hold a few decoded frames in GPU memory at once. */
export function reverseChunkFrames(width: number, height: number, budgetBytes = 96e6): number {
  return Math.max(4, Math.min(24, Math.floor(budgetBytes / Math.max(1, width * height * 4))));
}

export function planVideoBake(
  spec: VideoBakeSpec,
  chunkFrames: number,
  timing: FrameTiming | null = null,
  lookback = LOOKBACK_S,
): VideoBakePlan {
  const frames = Math.max(1, Math.round(spec.duration * spec.fps));
  const clip = {
    sourceIn: spec.sourceIn,
    sourceOut: spec.sourceOut,
    speed: spec.speed,
    reversed: spec.reversed,
    duration: spec.duration,
  };
  const source: number[] = [];
  for (let i = 0; i < frames; i++) source.push(clampedSourceTime(clip, i / spec.fps));
  const jobs: BakeJob[] = [];
  if (!spec.reversed) {
    const { start: from, end: to } = openRange(spec.sourceIn, spec.sourceOut, spec.fileDuration, lookback, timing);
    let last = 0;
    for (let i = 0; i < frames; i += FORWARD_JOB_FRAMES) {
      const times = source.slice(i, i + FORWARD_JOB_FRAMES).map((t) => (last = Math.max(last, t - from + AHEAD_S)));
      jobs.push({ from, to, times, continues: i > 0 });
    }
    return { frames, reversed: false, jobs };
  }
  const step = Math.max(1, chunkFrames);
  for (let i = 0; i < frames; i += step) {
    const chunk = source.slice(i, i + step).reverse();
    const { start: from, end: to } = openRange(chunk[0]!, chunk[chunk.length - 1]!, spec.fileDuration, lookback, timing);
    let last = 0;
    jobs.push({
      from,
      to,
      times: chunk.map((t) => (last = Math.max(last, t - from + AHEAD_S))),
      continues: false,
    });
  }
  return { frames, reversed: true, jobs };
}
