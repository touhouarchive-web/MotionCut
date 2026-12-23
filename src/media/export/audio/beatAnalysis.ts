/**
 * Onset and beat detection on mono PCM. Pure TypeScript, streamed and sliced so
 * that it can run on the JS thread without blocking it.
 *
 * 1. Onset strength: positive change of log band energies between short frames.
 * 2. Tempo: autocorrelation of that curve, with a preference for 70-180 BPM.
 * 3. Beats: dynamic programming finds the sequence that best agrees with both the
 *    onsets and the tempo (Ellis, "Beat Tracking by Dynamic Programming", 2007).
 * 4. Each beat is moved onto the attack next to it, if there is a clear one.
 */
import { createSpectrumPlan, powerSpectrum } from './fft';

/** Sample rate the analysis expects. Low enough to be quick, high enough for hi-hats. */
export const ANALYSIS_RATE = 11025;

const FFT_SIZE = 256;
const HOP = 128;
const FRAME_RATE = ANALYSIS_RATE / HOP;
/** An attack is first seen near the end of the analysis window. */
const FRAME_DELAY = 200 / ANALYSIS_RATE;
const FINE_HOP = 32;
const FINE_RATE = ANALYSIS_RATE / FINE_HOP;

/** First FFT bin of each band; bins are 43 Hz wide. */
const BAND_EDGES = [1, 2, 3, 4, 5, 6, 8, 10, 12, 15, 18, 22, 27, 33, 40, 49, 60, 73, 89, 108, 128];
/** Bands below about 190 Hz: kick drum and bass, which carry the beat more often than hi-hats do. */
const LOW_BANDS = 4;
const LOW_WEIGHT = 4;
/** Compression of band levels: higher values hear quieter onsets, and more noise. */
const COMPRESSION = 6;

const MIN_BPM = 45;
const MAX_BPM = 230;
const PREFERRED_BPM = 120;

export type BeatResult = {
  /** Seconds from the start of the audio, sorted. */
  beats: number[];
  /** 0 if no steady tempo was found; `beats` then holds the strongest onsets. */
  bpm: number;
};

export type OnsetCurves = {
  /** Onset strength per frame. */
  onsets: Float32Array;
  /** Log energy per 32 samples. */
  fine: Float32Array;
  duration: number;
};

/** Collects audio in chunks of any length and turns it into an onset curve. */
export class OnsetAnalyser {
  private readonly plan = createSpectrumPlan(FFT_SIZE);
  private readonly power = new Float32Array(FFT_SIZE >> 1);
  private previous = new Float32Array(BAND_EDGES.length - 1);
  private current = new Float32Array(BAND_EDGES.length - 1);
  private pending = new Float32Array(0);
  private readonly onsets: number[] = [];
  private readonly fine: number[] = [];
  private fineSum = 0;
  private fineCount = 0;
  private samples = 0;

  push(chunk: Float32Array): void {
    this.samples += chunk.length;
    this.pushFine(chunk);
    const data = new Float32Array(this.pending.length + chunk.length);
    data.set(this.pending);
    data.set(chunk, this.pending.length);
    let at = 0;
    while (at + FFT_SIZE <= data.length) {
      this.frame(data, at);
      at += HOP;
    }
    this.pending = data.slice(at);
  }

  finish(): OnsetCurves {
    if (this.pending.length > 0) {
      const tail = new Float32Array(FFT_SIZE);
      tail.set(this.pending.subarray(0, FFT_SIZE));
      this.frame(tail, 0);
      this.pending = new Float32Array(0);
    }
    return {
      onsets: Float32Array.from(this.onsets),
      fine: Float32Array.from(this.fine),
      duration: this.samples / ANALYSIS_RATE,
    };
  }

  private frame(data: Float32Array, offset: number): void {
    powerSpectrum(this.plan, data, offset, this.power);
    const { power, current, previous } = this;
    let flux = 0;
    for (let b = 0; b < current.length; b++) {
      const to = BAND_EDGES[b + 1]!;
      let sum = 0;
      for (let k = BAND_EDGES[b]!; k < to; k++) sum += power[k]!;
      const level = Math.log(1 + COMPRESSION * Math.sqrt(sum));
      current[b] = level;
      const rise = level - previous[b]!;
      if (rise > 0) flux += b < LOW_BANDS ? rise * LOW_WEIGHT : rise;
    }
    this.previous = current;
    this.current = previous;
    this.onsets.push(flux);
  }

  private pushFine(chunk: Float32Array): void {
    let sum = this.fineSum;
    let count = this.fineCount;
    for (let i = 0; i < chunk.length; i++) {
      const v = chunk[i]!;
      sum += v * v;
      if (++count === FINE_HOP) {
        this.fine.push(Math.log(1e-5 + sum / FINE_HOP));
        sum = 0;
        count = 0;
      }
    }
    this.fineSum = sum;
    this.fineCount = count;
  }
}

/** Removes the slow part of the curve, keeps what sticks out, scales to unit deviation. */
export function normaliseOnsets(raw: Float32Array): Float32Array {
  const n = raw.length;
  const out = new Float32Array(n);
  if (n === 0) return out;
  const reach = Math.round(FRAME_RATE * 0.75);
  let sum = 0;
  let from = 0;
  let to = 0;
  for (let i = 0; i < n; i++) {
    while (to < n && to <= i + reach) sum += raw[to++]!;
    while (from < i - reach) sum -= raw[from++]!;
    const above = raw[i]! - sum / (to - from);
    out[i] = above > 0 ? above : 0;
  }
  let square = 0;
  for (let i = 0; i < n; i++) square += out[i]! * out[i]!;
  const deviation = Math.sqrt(square / n);
  if (deviation < 1e-4) return new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = out[i]! / deviation;
  return out;
}

const clampIndex = (i: number, n: number): number => (i < 0 ? 0 : i >= n ? n - 1 : i);

function interpolate(a: Float32Array, x: number): number {
  const i = Math.floor(x);
  if (i < 0 || i + 1 >= a.length) return 0;
  const f = x - i;
  return a[i]! * (1 - f) + a[i + 1]! * f;
}

export type Tempo = {
  /** Beat length in onset frames, with a fraction. */
  period: number;
  bpm: number;
  /** How well the onsets repeat at this period, 0..1. */
  confidence: number;
  /** The same over 1, 2 and 4 beats, where music in 4 repeats and 3/4 of a beat does not. */
  metre: number;
};

function metre(near: (lag: number) => number, period: number): number {
  return (Math.max(0, near(period)) + Math.max(0, near(period * 2)) + 3 * Math.max(0, near(period * 4))) / 5;
}

/** Likely tempos, best first. Multiples and fractions of the true tempo are usually among them. */
export function tempoCandidates(onsets: Float32Array, count = 8): Tempo[] {
  const n = onsets.length;
  const minLag = Math.floor((FRAME_RATE * 60) / MAX_BPM);
  const maxLag = Math.ceil((FRAME_RATE * 60) / MIN_BPM);
  if (n < maxLag * 2) return [];
  const lags = Math.min(maxLag * 4 + 8, n - 1);
  const ac = new Float32Array(lags + 1);
  // Onset curves are mostly zeros, so go through the others only.
  const at: number[] = [];
  let mean = 0;
  for (let i = 0; i < n; i++) {
    if (onsets[i]! > 0.05) at.push(i);
    mean += onsets[i]!;
  }
  mean /= n;
  for (let lag = 0; lag <= lags; lag++) {
    let sum = 0;
    for (let k = at.length - 1; k >= 0; k--) {
      const i = at[k]!;
      if (i < lag) break;
      sum += onsets[i]! * onsets[i - lag]!;
    }
    ac[lag] = sum / (n - lag);
  }
  const floor = mean * mean;
  const energy = ac[0]! - floor;
  if (energy <= 1e-6) return [];
  for (let lag = 0; lag <= lags; lag++) ac[lag] = (ac[lag]! - floor) / energy;

  // An onset rarely repeats on exactly the same frame, so look at a small neighbourhood.
  const near = (x: number): number =>
    Math.max(interpolate(ac, x - 1), interpolate(ac, x), interpolate(ac, x + 1));
  const scores = new Float32Array(maxLag + 2);
  for (let lag = minLag; lag <= maxLag; lag++) {
    scores[lag] = metre(near, lag) * tempoPreference(lag);
  }
  const peaks: number[] = [];
  for (let lag = minLag; lag <= maxLag; lag++) {
    const v = scores[lag]!;
    if (v > 0 && v >= (scores[lag - 1] ?? 0) && v > scores[lag + 1]!) peaks.push(lag);
  }
  peaks.sort((x, y) => scores[y]! - scores[x]!);

  return peaks.slice(0, count).map((lag) => {
    // Later repeats pin the period down to a fraction of a frame.
    const repeats = Math.min(4, Math.floor((lags - 2) / lag));
    let period = lag;
    let best = -Infinity;
    for (let p = lag - 1.5; p <= lag + 1.5; p += 0.02) {
      let score = 0;
      for (let k = 1; k <= repeats; k++) score += interpolate(ac, p * k);
      if (score > best) {
        best = score;
        period = p;
      }
    }
    return {
      period,
      bpm: (FRAME_RATE * 60) / period,
      confidence: Math.max(0, near(period), near(period * 2), near(period * 4)),
      metre: metre(near, period),
    };
  });
}

/** 1 at the preferred tempo, falling off by octaves on both sides. */
function tempoPreference(period: number): number {
  const octaves = Math.log2((FRAME_RATE * 60) / period / PREFERRED_BPM);
  return Math.exp(-0.5 * (octaves / 1.2) ** 2);
}

/**
 * Autocorrelation alone can't tell 100 from 150 BPM when there are hits on the
 * off-beats. So each candidate is tracked, and the one whose beats land on the
 * strongest onsets wins.
 */
export function chooseBeats(onsets: Float32Array): { tempo: Tempo; frames: number[] } | null {
  // A minute and a half is plenty to compare tempos.
  const length = Math.min(onsets.length, Math.round(FRAME_RATE * 90));
  const skip = Math.floor((onsets.length - length) / 2);
  const sample = onsets.subarray(skip, skip + length);
  // In a short recording even noise seems to repeat a little.
  const enough = Math.max(0.12, 5.5 / Math.sqrt(onsets.length));
  let best: { tempo: Tempo; score: number } | null = null;
  for (const tempo of tempoCandidates(onsets)) {
    if (tempo.confidence < enough) continue;
    const frames = trackBeats(sample, tempo.period);
    if (frames.length < 4) continue;
    // Roots, so that many good beats count for more than a few huge ones.
    let sum = 0;
    let onAttack = 0;
    for (const f of frames) {
      const v = Math.max(sample[f]!, sample[clampIndex(f - 1, length)]!, sample[clampIndex(f + 1, length)]!);
      sum += Math.sqrt(v);
      if (v > 0.7) onAttack++;
    }
    const strength = (sum / frames.length) ** 2 * Math.sqrt(onAttack / frames.length);
    const score = strength * tempoPreference(tempo.period) * tempo.metre;
    if (!best || score > best.score) best = { tempo, score };
  }
  if (!best) return null;
  const frames = trackBeats(onsets, best.tempo.period);
  return frames.length >= 4 ? { tempo: best.tempo, frames } : null;
}

/** Frame indices of the best beat sequence for a given period. */
export function trackBeats(onsets: Float32Array, period: number, tightness = 100): number[] {
  const n = onsets.length;
  if (n === 0) return [];
  // A slightly blurred curve forgives small timing errors.
  const sigma = Math.max(0.6, period / 32);
  const reach = Math.ceil(sigma * 3);
  const kernel: number[] = [];
  for (let i = -reach; i <= reach; i++) kernel.push(Math.exp(-0.5 * (i / sigma) ** 2));
  const local = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const v = onsets[i]!;
    if (v === 0) continue;
    for (let k = -reach; k <= reach; k++) {
      const j = i + k;
      if (j >= 0 && j < n) local[j] = local[j]! + v * kernel[k + reach]!;
    }
  }

  const minStep = Math.max(1, Math.round(period / 2));
  const maxStep = Math.round(period * 2);
  const cost = new Float32Array(maxStep + 1);
  for (let s = minStep; s <= maxStep; s++) cost[s] = tightness * Math.log(s / period) ** 2;

  let peak = 0;
  for (let i = 0; i < n; i++) if (local[i]! > peak) peak = local[i]!;
  const total = new Float32Array(n);
  const link = new Int32Array(n).fill(-1);
  let started = false;
  for (let i = 0; i < n; i++) {
    let best = -Infinity;
    let from = -1;
    const lo = Math.max(0, i - maxStep);
    for (let j = i - minStep; j >= lo; j--) {
      const score = total[j]! - cost[i - j]!;
      if (score > best) {
        best = score;
        from = j;
      }
    }
    if (!started && local[i]! < 0.01 * peak) {
      total[i] = local[i]!;
      continue;
    }
    started = true;
    if (from >= 0 && best > 0) {
      total[i] = local[i]! + best;
      link[i] = from;
    } else {
      total[i] = local[i]!;
    }
  }

  // The last beat is the best-scoring frame within the final period or so.
  let last = n - 1;
  let lastScore = -Infinity;
  for (let i = Math.max(0, n - Math.ceil(period * 1.5)); i < n; i++) {
    if (total[i]! > lastScore) {
      lastScore = total[i]!;
      last = i;
    }
  }
  const beats: number[] = [];
  for (let i = last; i >= 0; i = link[i]!) beats.push(i);
  beats.reverse();

  // Drop beats that were only extrapolated over silence before and after the music.
  let square = 0;
  for (const b of beats) square += local[b]! * local[b]!;
  const threshold = 0.25 * Math.sqrt(square / Math.max(1, beats.length));
  let start = 0;
  let end = beats.length;
  while (start < end && local[beats[start]!]! < threshold) start++;
  while (end > start && local[beats[end - 1]!]! < threshold) end--;
  return beats.slice(start, end);
}

/** Local maxima above an adaptive threshold, at least `minGap` seconds apart. */
export function pickOnsets(onsets: Float32Array, minGap: number): number[] {
  const gap = Math.max(1, Math.round(minGap * FRAME_RATE));
  const picked: number[] = [];
  for (let i = 0; i < onsets.length; i++) {
    const v = onsets[i]!;
    if (v < 2) continue;
    let isPeak = true;
    for (let k = Math.max(0, i - 3); k <= Math.min(onsets.length - 1, i + 3); k++) {
      if (onsets[k]! > v || (onsets[k]! === v && k < i)) {
        isPeak = false;
        break;
      }
    }
    if (!isPeak) continue;
    const previous = picked[picked.length - 1];
    if (previous !== undefined && i - previous < gap) {
      if (v > onsets[previous]!) picked[picked.length - 1] = i;
    } else {
      picked.push(i);
    }
  }
  return picked;
}

/** Time of the steepest rise in loudness around `time`, or `time` if nothing stands out. */
export function snapToAttack(time: number, fine: Float32Array, reach: number): number {
  const centre = time * FINE_RATE;
  const from = Math.max(2, Math.round(centre - reach * FINE_RATE));
  const to = Math.min(fine.length - 2, Math.round(centre + reach * FINE_RATE));
  let best = 0;
  let at = -1;
  for (let i = from; i <= to; i++) {
    const rise = (fine[i]! + fine[i + 1]!) / 2 - (fine[i - 1]! + fine[i - 2]!) / 2;
    const distance = Math.abs(i - centre) / (reach * FINE_RATE);
    const score = rise * (1 - 0.4 * distance);
    if (score > best) {
      best = score;
      at = i;
    }
  }
  // 1.0 is a rise of about 4 dB within 6 ms.
  return at >= 0 && best >= 1 ? at / FINE_RATE : time;
}

export function beatsFromOnsets(curves: OnsetCurves): BeatResult {
  const { fine, duration } = curves;
  const onsets = normaliseOnsets(curves.onsets);

  const toTime = (frame: number): number => (frame * HOP) / ANALYSIS_RATE + FRAME_DELAY;
  const finish = (frames: number[], bpm: number, reach: number): BeatResult => {
    const beats: number[] = [];
    for (const f of frames) {
      const strength = onsets[clampIndex(f - 1, onsets.length)]! + onsets[f]! + onsets[clampIndex(f + 1, onsets.length)]!;
      const time = strength > 1.5 ? snapToAttack(toTime(f), fine, reach) : toTime(f);
      const clamped = Math.min(duration, Math.max(0, time));
      const previous = beats[beats.length - 1];
      if (previous === undefined || clamped - previous > 0.1) beats.push(Math.round(clamped * 1000) / 1000);
    }
    return { beats, bpm };
  };
  const steady = chooseBeats(onsets);
  if (steady) return finish(steady.frames, steady.tempo.bpm, 0.04);
  return finish(pickOnsets(onsets, 0.3), 0, 0.03);
}

const nextTurn = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

/**
 * Runs the whole analysis over chunks of mono audio at ANALYSIS_RATE. Gives the
 * thread back every `sliceMs`.
 */
export async function analyseBeats(
  chunks: AsyncIterable<Float32Array> | Iterable<Float32Array>,
  opts: { sliceMs?: number; isCancelled?: () => boolean } = {},
): Promise<BeatResult> {
  const sliceMs = opts.sliceMs ?? 10;
  const analyser = new OnsetAnalyser();
  let since = Date.now();
  const block = HOP * 16;
  for await (const chunk of chunks) {
    for (let at = 0; at < chunk.length; at += block) {
      analyser.push(chunk.subarray(at, at + block));
      if (Date.now() - since >= sliceMs) {
        await nextTurn();
        if (opts.isCancelled?.()) return { beats: [], bpm: 0 };
        since = Date.now();
      }
    }
  }
  const curves = analyser.finish();
  await nextTurn();
  return beatsFromOnsets(curves);
}
