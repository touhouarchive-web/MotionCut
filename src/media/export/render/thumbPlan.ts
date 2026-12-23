/** Which frames to decode for a row of thumbnails, and in what order. Pure. */

export type VideoTimes = {
  /** Frames a decoder can start from; empty when unknown or when every frame is one. */
  syncTimes: number[];
  /** Every frame can be decoded on its own. */
  allSync: boolean;
  lastTime: number;
};

/** `time` is what was asked for, `at` the frame that is decoded for it. */
export type Grab = { time: number; at: number };

/** Index of the last entry <= t, or -1. */
function lastAtOrBefore(sorted: number[], t: number): number {
  let lo = 0;
  let hi = sorted.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (sorted[mid]! <= t) lo = mid + 1;
    else hi = mid;
  }
  return lo - 1;
}

/**
 * Splits thumbnails into runs that one decoder plays through. A start frame that
 * is within `tolerance` of the wanted time is taken instead, because it costs a
 * single decoded frame. Opening a decoder costs about as much as decoding
 * `maxGap` seconds, so closer thumbnails share one.
 */
export function planGrabs(
  times: number[],
  video: VideoTimes,
  opts: { tolerance: number; maxGap: number; maxCount: number },
): Grab[][] {
  const grabs = times.map((time): Grab => {
    const wanted = Math.min(Math.max(0, time), Math.max(0, video.lastTime));
    if (video.allSync || video.syncTimes.length === 0 || opts.tolerance <= 0) return { time, at: wanted };
    const i = lastAtOrBefore(video.syncTimes, wanted);
    let best = wanted;
    let distance = opts.tolerance;
    for (const s of [video.syncTimes[i], video.syncTimes[i + 1]]) {
      if (s === undefined || Math.abs(s - wanted) > distance) continue;
      distance = Math.abs(s - wanted);
      best = s;
    }
    return { time, at: best };
  });
  grabs.sort((a, b) => a.at - b.at);

  const runs: Grab[][] = [];
  for (const grab of grabs) {
    const run = runs[runs.length - 1];
    const before = run?.[run.length - 1];
    if (run && before && run.length < opts.maxCount) {
      const gap = grab.at - before.at;
      const canJump = video.allSync || (video.syncTimes[lastAtOrBefore(video.syncTimes, grab.at)] ?? 0) > before.at + 1e-6;
      if (gap <= opts.maxGap || !canJump) {
        run.push(grab);
        continue;
      }
    }
    runs.push([grab]);
  }
  return runs;
}

const HEIGHTS = [96, 144, 216, 320, 480, 720, 1080];

/** Height in px to make thumbnails at: few different ones, so that they can be shared. */
export function thumbHeight(dp: number, pixelRatio: number): number {
  const px = dp * Math.min(pixelRatio, 2.5);
  return HEIGHTS.find((h) => h >= px * 0.95) ?? HEIGHTS[HEIGHTS.length - 1]!;
}

/** The known time closest to `ms`; null if there is none. */
export function nearestTime(known: Iterable<number>, ms: number): number | null {
  let best: number | null = null;
  for (const k of known) if (best === null || Math.abs(k - ms) < Math.abs(best - ms)) best = k;
  return best;
}
