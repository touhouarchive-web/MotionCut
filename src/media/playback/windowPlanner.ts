/**
 * Decides which clips get a video decoder, and when. Pure.
 *
 * The timeline is cut into windows, inside which the same clips are on screen.
 * In each window at most `limit` clips are decoded, topmost first; the others
 * are "held": they keep the last picture they had.
 *
 * A decoder ("voice") opens a whole file, so it can serve any clip of that file
 * after a seek. The planner keeps voices with the clip they are playing, hands
 * a free voice of the same file to an upcoming clip (jump cuts in one recording
 * then need no new decoder at all), and only then opens or replaces one.
 */
/** Something that needs a decoder during [from, to). Higher `z` wins when there are too many. */
export type PlannedRun = { id: string; from: number; to: number; z: number };

export type Window = {
  start: number;
  end: number;
  /** Run ids with a decoder, topmost first. */
  live: string[];
  /** Run ids over the limit, topmost first. */
  held: string[];
};

const EPS = 1e-4;

export function buildWindows(runs: PlannedRun[], limit: number): Window[] {
  const cuts = new Set<number>();
  for (const run of runs) {
    cuts.add(run.from);
    cuts.add(run.to);
  }
  const times = [...cuts].sort((a, b) => a - b);
  const windows: Window[] = [];
  const topFirst = runs.slice().sort((a, b) => b.z - a.z);
  for (let i = 0; i < times.length - 1; i++) {
    const start = times[i]!;
    const end = times[i + 1]!;
    if (end - start < EPS) continue;
    const mid = (start + end) / 2;
    const shown = topFirst.filter((run) => run.from <= mid && mid < run.to).map((run) => run.id);
    if (shown.length === 0) continue;
    const live = shown.slice(0, limit);
    const held = shown.slice(limit);
    const last = windows[windows.length - 1];
    if (last && Math.abs(last.end - start) < EPS && same(last.live, live) && same(last.held, held)) last.end = end;
    else windows.push({ start, end, live, held });
  }
  return windows;
}

function same(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((v, i) => v === b[i]);
}

/** Index of the first window that ends after `t`; may start later than `t`. `windows.length` if none. */
export function windowIndexAt(windows: Window[], t: number): number {
  'worklet';
  let lo = 0;
  let hi = windows.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (windows[mid]!.end <= t + 1e-6) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** Changes when the set of wanted runs may change; cheap enough for every frame. */
export function planStamp(windows: Window[], t: number, horizon: number): number {
  'worklet';
  const a = windowIndexAt(windows, t);
  let b = a;
  while (b < windows.length && windows[b]!.start < t + horizon) b++;
  return a * 4096 + b;
}

export type VoiceInfo = {
  id: number;
  /** What it has open; voices with equal signatures are interchangeable. */
  signature: string;
  runId: string | null;
  /** Any increasing number; smaller = unused for longer. */
  lastUsed: number;
};

export type VoicePlan = {
  /** Runs that must have a voice, most important first. */
  wanted: string[];
  /** Existing voices: which run each one serves now (null = idle). */
  assign: { voiceId: number; runId: string | null }[];
  create: { runId: string; signature: string }[];
  dispose: number[];
  /** Runs that found no voice; they show a held picture. */
  starved: string[];
};

export type PlanInput = {
  windows: Window[];
  signatureOf: (runId: string) => string | null;
  time: number;
  /** Seconds before its start that a clip's decoder is opened. */
  horizon: number;
  voices: VoiceInfo[];
  /** Decoders that may exist at once, including pre-rolled and idle ones. */
  maxVoices: number;
};

export function planVoices(input: PlanInput): VoicePlan {
  const { windows, signatureOf, time, horizon, voices, maxVoices } = input;
  const wanted: string[] = [];
  const seen = new Set<string>();
  for (let i = windowIndexAt(windows, time); i < windows.length; i++) {
    const w = windows[i]!;
    if (w.start > time + horizon) break;
    for (const runId of w.live) {
      if (seen.has(runId) || signatureOf(runId) === null) continue;
      seen.add(runId);
      wanted.push(runId);
    }
  }
  const starved = wanted.splice(maxVoices);

  const runOf = new Map<number, string | null>();
  const served = new Set<string>();
  for (const voice of voices) {
    const keeps =
      voice.runId !== null &&
      !served.has(voice.runId) &&
      wanted.includes(voice.runId) &&
      signatureOf(voice.runId) === voice.signature;
    runOf.set(voice.id, keeps ? voice.runId : null);
    if (keeps && voice.runId !== null) served.add(voice.runId);
  }

  const free = voices.filter((v) => runOf.get(v.id) === null).sort((a, b) => a.lastUsed - b.lastUsed);
  const takeFree = (match: (v: VoiceInfo) => boolean): VoiceInfo | null => {
    const at = free.findIndex(match);
    return at < 0 ? null : free.splice(at, 1)[0]!;
  };

  const create: VoicePlan['create'] = [];
  const pending: { runId: string; signature: string }[] = [];
  // First let every run take a matching open file, then open new ones, so that
  // a new decoder never replaces one that a later run could have used.
  for (const runId of wanted) {
    if (served.has(runId)) continue;
    const signature = signatureOf(runId)!;
    const match = takeFree((v) => v.signature === signature);
    if (match) runOf.set(match.id, runId);
    else pending.push({ runId, signature });
  }
  const dispose: number[] = [];
  let count = voices.length;
  for (const item of pending) {
    if (count >= maxVoices) {
      const oldest = takeFree(() => true);
      if (!oldest) {
        starved.push(item.runId);
        continue;
      }
      dispose.push(oldest.id);
      runOf.delete(oldest.id);
      count--;
    }
    create.push(item);
    count++;
  }
  // The limit may have been lowered since these were opened.
  while (count > maxVoices) {
    const oldest = takeFree(() => true);
    if (!oldest) break;
    dispose.push(oldest.id);
    runOf.delete(oldest.id);
    count--;
  }
  return {
    wanted,
    assign: [...runOf].map(([voiceId, runId]) => ({ voiceId, runId })),
    create,
    dispose,
    starved,
  };
}
