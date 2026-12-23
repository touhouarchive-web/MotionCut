/**
 * Keeps the preview moving on a phone that can't keep up: the slower the frames
 * come while something moves, the lower the resolution at which effects are
 * computed, and as a last resort only every other frame is drawn. At rest there
 * is always one sharp frame. Export doesn't come near this.
 *
 * It judges by the time between two frames of the screen, because that is what
 * counts, and because the GPU's own time can't be asked for: a GPU that is
 * behind makes the UI thread wait.
 *
 * Plain state and worklets, so all of it runs in tests.
 */

/** Share of the output resolution for effects, best first. */
export const QUALITY = [1, 0.75, 0.5, 0.35] as const;
const LAST = QUALITY.length - 1;

/** Averages above this miss the 60 Hz beat, one in three frames or more. */
const LATE_MS = 22;
/** With 30 pictures a second, wanted or as a compromise. */
const LATE_AT_30_MS = 37;
/** Below this there is time to spare. */
const EASY_MS = 18.5;
/** With frames drawn at half the rate. */
const HALF_RATE_MS = 29;
/** A judgement takes this many frames, or this long and at least four of them. */
const WINDOW_FRAMES = 12;
const WINDOW_MS = 260;
/** Without a new picture for this long, the preview is at rest. */
export const REST_MS = 110;
/** How long it has to run easily before a step up, doubled after each one that failed. */
const CALM_MS = 1500;
const CALM_MAX_MS = 24000;
/** A step up that turns out late within this time has failed. */
const TRIAL_MS = 1500;

export type Pace = {
  level: number;
  /** Draw at most every other frame. */
  half: boolean;
  /** Timestamp of the last frame of the screen in this run; -1 between runs. */
  ts: number;
  /** When something last changed in the picture. */
  changedAt: number;
  drawnAt: number;
  /** The window being judged. */
  frames: number;
  sum: number;
  worst: number;
  /** Average before the last step down, 0 = the last step was up. */
  before: number;
  calm: number;
  easySince: number;
  raisedAt: number;
};

export function newPace(): Pace {
  'worklet';
  return {
    level: 0, half: false, ts: -1, changedAt: -1e9, drawnAt: -1e9,
    frames: 0, sum: 0, worst: 0, before: 0, calm: CALM_MS, easySince: -1, raisedAt: -1e9,
  };
}

function restartWindow(p: Pace): void {
  'worklet';
  p.frames = 0;
  p.sum = 0;
  p.worst = 0;
}

function lower(p: Pace, average: number, ts: number, floor: number): void {
  'worklet';
  if (ts - p.raisedAt < TRIAL_MS) p.calm = Math.min(CALM_MAX_MS, p.calm * 2);
  p.easySince = -1;
  const helped = p.before === 0 || average < p.before * 0.9;
  if (!p.half && p.level >= 2 && !helped) {
    // Fewer pixels made no difference, so it isn't the GPU's pixels that take the time.
    p.half = true;
    p.level = 1;
  } else if (p.level < floor) {
    p.level = Math.min(floor, p.level + (average > 45 ? 2 : 1));
  } else {
    p.half = true;
  }
  p.before = average;
}

function raise(p: Pace, ts: number): void {
  'worklet';
  if (p.half) p.half = false;
  else p.level = Math.max(0, p.level - 1);
  p.before = 0;
  p.raisedAt = ts;
  p.easySince = -1;
}

/**
 * Once per frame of the screen while the picture is moving. `at30`: the project
 * has no more than 30 pictures a second, so that many are enough. Returns true
 * when the level has changed.
 */
export function paceFrame(p: Pace, ts: number, at30: boolean): boolean {
  'worklet';
  const last = p.ts;
  p.ts = ts;
  if (last < 0) {
    restartWindow(p);
    return false;
  }
  const ms = ts - last;
  if (ms <= 0) return false;
  p.frames++;
  p.sum += ms;
  if (ms > p.worst) p.worst = ms;
  if (p.frames < WINDOW_FRAMES && !(p.frames >= 4 && p.sum >= WINDOW_MS)) return false;
  // One hiccup (a clip that starts, a file being saved) is no reason to do anything.
  const average = (p.sum - p.worst) / (p.frames - 1);
  restartWindow(p);
  const level = p.level;
  const half = p.half;
  const relaxed = at30 || p.half;
  if (average > (relaxed ? LATE_AT_30_MS : LATE_MS)) {
    lower(p, average, ts, LAST);
  } else if (average > LATE_MS && at30 && p.level < 2) {
    // The pictures are in time, but the rest of the screen isn't smooth.
    lower(p, average, ts, 2);
  } else if (average <= EASY_MS && (p.level > 0 || p.half)) {
    if (p.easySince < 0) p.easySince = ts;
    else if (ts - p.easySince >= p.calm) raise(p, ts);
  } else {
    p.easySince = -1;
  }
  return p.level !== level || p.half !== half;
}

/** May a new picture be drawn now? */
export function paceDraws(p: Pace, ts: number): boolean {
  'worklet';
  return !p.half || ts - p.drawnAt >= HALF_RATE_MS || ts < p.drawnAt;
}

/** The movement is over: the time until the next one doesn't count. */
export function paceRests(p: Pace): void {
  'worklet';
  p.ts = -1;
  p.easySince = -1;
  restartWindow(p);
}

// ───────────────────────────── For the diagnostics ─────────────────────────────

const REPORT_MS = 4000;

export type PaceLog = {
  from: number;
  frames: number;
  sum: number;
  worst: number;
  drawn: number;
  drawMs: number;
  worstDrawMs: number;
  /** Time spent at each quality, ms. */
  at: number[];
};

export function newPaceLog(): PaceLog {
  'worklet';
  return { from: -1, frames: 0, sum: 0, worst: 0, drawn: 0, drawMs: 0, worstDrawMs: 0, at: [0, 0, 0, 0] };
}

export function logDraw(log: PaceLog, ms: number): void {
  'worklet';
  log.drawn++;
  log.drawMs += ms;
  if (ms > log.worstDrawMs) log.worstDrawMs = ms;
}

export function logFrame(log: PaceLog, p: Pace, ts: number, ms: number): void {
  'worklet';
  if (log.from < 0) log.from = ts;
  if (!(ms > 0)) return;
  log.frames++;
  log.sum += ms;
  if (ms > log.worst) log.worst = ms;
  log.at[p.level]! += ms;
}

/** One line about the playback since the last one, every few seconds and at the end; '' when there is nothing to say yet. */
export function logLine(log: PaceLog, p: Pace, ts: number, ended: boolean, width: number, height: number, layers: number): string {
  'worklet';
  if (log.from < 0 || (!ended && ts - log.from < REPORT_MS)) return '';
  let line = '';
  if (log.frames > 5 && log.drawn > 0) {
    const shares: string[] = [];
    for (let i = 0; i < log.at.length; i++) {
      const share = Math.round((log.at[i]! / log.sum) * 100);
      if (share > 0) shares.push(`${Math.round(QUALITY[i]! * 100)}%${share < 100 ? ` for ${share}% of the time` : ''}`);
    }
    line =
      `${width}x${height}, ${layers} layers: frames ${(log.sum / log.frames).toFixed(1)} ms, worst ${Math.round(log.worst)}; ` +
      `${log.drawn} drawn in ${(log.drawMs / log.drawn).toFixed(1)} ms, worst ${Math.round(log.worstDrawMs)}; ` +
      `effects at ${shares.join(', ')}${p.half ? ', half rate' : ''}`;
  }
  const next = newPaceLog();
  log.from = ended ? -1 : ts;
  log.frames = 0;
  log.sum = 0;
  log.worst = 0;
  log.drawn = 0;
  log.drawMs = 0;
  log.worstDrawMs = 0;
  log.at = next.at;
  return line;
}
