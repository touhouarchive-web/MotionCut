/**
 * Turns a clip's source audio into what is heard: speed, reverse, pitch, volume
 * keyframes and fades. Worklets, working on one piece at a time so that length
 * costs time but not memory. The caller asks `sourceSpan` which part of the
 * file a piece needs, decodes that, and passes it to `renderPiece`.
 */
import { timelineToSource, type TimedLayer } from '@/engine/timeMap';

export type GainPoint = { time: number; gain: number };

export type AudioPlan = {
  sampleRate: number;
  /** Total length of the result. */
  frames: number;
  clip: TimedLayer;
  /** Keep the pitch while the speed differs from 1x. */
  keepPitch: boolean;
  /** Loudness over clip time, straight lines between points, sorted. */
  ramp: GainPoint[];
};

/** Position of the last stretched segment, so the next piece joins on without a click. */
export type StretchState = { previous: number } | null;

export type SourcePiece = {
  channels: Float32Array[];
  /** File time of the first sample. */
  start: number;
};

/** Overlap-add step and how far a segment may move to match the one before it. */
const HOP_S = 0.02;
const SEARCH_S = 0.012;
/** The time map is evaluated once per this many samples, straight lines between. */
const KNOT = 128;

export function hopFrames(sampleRate: number): number {
  'worklet';
  return Math.max(16, Math.round(sampleRate * HOP_S));
}

function stretches(plan: AudioPlan): boolean {
  'worklet';
  const speed = plan.clip.speed;
  return plan.keepPitch && !(speed.mode === 'constant' && Math.abs(speed.rate - 1) < 1e-6);
}

/** Pieces must start and end on a multiple of this (except the last end). */
export function pieceFrames(plan: AudioPlan): number {
  'worklet';
  const hop = hopFrames(plan.sampleRate);
  return stretches(plan) ? hop * Math.max(1, Math.round(plan.sampleRate / hop)) : plan.sampleRate;
}

function sourceAt(plan: AudioPlan, frame: number): number {
  'worklet';
  const clip = plan.clip;
  const t = timelineToSource(clip, frame / plan.sampleRate);
  return t < clip.sourceIn ? clip.sourceIn : t > clip.sourceOut ? clip.sourceOut : t;
}

/** File range needed for output frames [from, to). Never starts before 0. */
export function sourceSpan(plan: AudioPlan, from: number, to: number): { start: number; end: number } {
  'worklet';
  const hop = hopFrames(plan.sampleRate);
  const wide = stretches(plan);
  const a = sourceAt(plan, wide ? Math.max(0, from - hop) : from);
  const b = sourceAt(plan, to);
  const margin = wide ? 2 * SEARCH_S + 3 * HOP_S : 0.004;
  return { start: Math.max(0, Math.min(a, b) - margin), end: Math.max(a, b) + margin };
}

/** Straight variable-speed playback: pitch follows speed, as on tape. */
function resample(plan: AudioPlan, from: number, to: number, piece: SourcePiece): Float32Array[] {
  'worklet';
  const n = to - from;
  const rate = plan.sampleRate;
  const origin = piece.start * rate;
  const out: Float32Array[] = [];
  for (let c = 0; c < piece.channels.length; c++) out.push(new Float32Array(n));
  let p0 = sourceAt(plan, from) * rate - origin;
  for (let k = 0; k < n; k += KNOT) {
    const count = Math.min(KNOT, n - k);
    const p1 = sourceAt(plan, from + k + count) * rate - origin;
    const step = (p1 - p0) / count;
    const width = Math.abs(step);
    for (let c = 0; c < out.length; c++) {
      const input = piece.channels[c]!;
      const output = out[c]!;
      const last = input.length - 1;
      let p = p0;
      if (width < 1.0001) {
        for (let i = 0; i < count; i++, p += step) {
          const at = Math.floor(p + 1e-6);
          const f = p - at;
          const b = at >= 0 && at <= last ? input[at]! : 0;
          if (f < 1e-5) {
            output[k + i] = b;
            continue;
          }
          // Catmull-Rom through the four samples around the position.
          const a = at >= 1 && at - 1 <= last ? input[at - 1]! : 0;
          const d = at + 1 >= 0 && at + 1 <= last ? input[at + 1]! : 0;
          const e = at + 2 >= 0 && at + 2 <= last ? input[at + 2]! : 0;
          output[k + i] = b + 0.5 * f * (d - a + f * (2 * a - 5 * b + 4 * d - e + f * (3 * (b - d) + e - a)));
        }
      } else {
        // Faster than the original: average over the samples passed, or they alias.
        for (let i = 0; i < count; i++, p += step) {
          const lo = Math.max(0, Math.ceil(p - width));
          const hi = Math.min(last, Math.floor(p + width));
          let sum = 0;
          let total = 0;
          for (let j = lo; j <= hi; j++) {
            const w = 1 - Math.abs(j - p) / width;
            sum += w * input[j]!;
            total += w;
          }
          output[k + i] = total > 0 ? sum / Math.max(total, width * 0.5) : 0;
        }
      }
    }
    p0 = p1;
  }
  return out;
}

/**
 * How well the input at `b` continues the input at `a`: normalised correlation
 * of the two, looking at every `stride`-th sample.
 */
function likeness(mono: Float32Array, a: number, b: number, count: number, stride: number): number {
  'worklet';
  const last = mono.length;
  let dot = 0;
  let energy = 1e-9;
  for (let i = 0; i < count; i += stride) {
    const j = b + i;
    if (j < 0 || j >= last) continue;
    const y = mono[j]!;
    const k = a + i;
    if (k >= 0 && k < last) dot += mono[k]! * y;
    energy += y * y;
  }
  return dot / Math.sqrt(energy);
}

/**
 * Time stretching by overlap-add of matching segments (WSOLA). Works in a
 * coordinate that always runs forward; reversed clips get mirrored input.
 */
function stretch(
  plan: AudioPlan,
  from: number,
  to: number,
  piece: SourcePiece,
  state: StretchState,
): { channels: Float32Array[]; state: StretchState } {
  'worklet';
  const rate = plan.sampleRate;
  const hop = hopFrames(rate);
  const radius = Math.round(rate * SEARCH_S);
  const mirrored = plan.clip.reversed;
  const length = piece.channels[0]?.length ?? 0;
  const first = Math.round(piece.start * rate);
  const input: Float32Array[] = [];
  for (let c = 0; c < piece.channels.length; c++) {
    input.push(mirrored ? piece.channels[c]!.slice().reverse() : piece.channels[c]!);
  }
  // Index into `input` = absolute position - base.
  const base = mirrored ? -(first + length - 1) : first;
  let mono = input[0] ?? new Float32Array(0);
  if (input.length > 1) {
    const right = input[1]!;
    const mixed = new Float32Array(length);
    for (let i = 0; i < length; i++) mixed[i] = mono[i]! + right[i]!;
    mono = mixed;
  }
  const coarse = Math.max(1, Math.round(rate / 11025));
  const out: Float32Array[] = [];
  for (let c = 0; c < input.length; c++) out.push(new Float32Array(to - from));

  let previous = state ? state.previous : null;
  for (let frame = from; frame < to; frame += hop) {
    const source = Math.round(sourceAt(plan, frame) * rate);
    const target = mirrored ? -source : source;
    let position = target;
    let follow = target;
    if (previous !== null) {
      follow = previous + hop;
      let best = -Infinity;
      for (let d = -radius; d <= radius; d += coarse * 2) {
        const score = likeness(mono, follow - base, target + d - base, hop, coarse * 2);
        if (score > best) {
          best = score;
          position = target + d;
        }
      }
      const around = position;
      best = -Infinity;
      for (let d = -coarse * 2; d <= coarse * 2; d++) {
        const at = around + d;
        if (at < target - radius || at > target + radius) continue;
        const score = likeness(mono, follow - base, at - base, hop, coarse);
        if (score > best) {
          best = score;
          position = at;
        }
      }
      // The natural continuation is perfect whenever it is within reach.
      if (
        Math.abs(follow - target) <= radius &&
        likeness(mono, follow - base, follow - base, hop, coarse) >= best * 0.999
      ) {
        position = follow;
      }
    }
    const count = Math.min(hop, to - frame);
    for (let c = 0; c < input.length; c++) {
      const data = input[c]!;
      const output = out[c]!;
      const a = follow - base;
      const b = position - base;
      const at = frame - from;
      for (let i = 0; i < count; i++) {
        const w = previous === null ? 1 : 0.5 - 0.5 * Math.cos((Math.PI * (i + 0.5)) / hop);
        const x = a + i >= 0 && a + i < length ? data[a + i]! : 0;
        const y = b + i >= 0 && b + i < length ? data[b + i]! : 0;
        output[at + i] = x + (y - x) * w;
      }
    }
    previous = position;
  }
  return { channels: out, state: previous === null ? null : { previous } };
}

/** Interleaved 16-bit samples with the gain ramp applied, clipped at full scale. */
export function toPcm16(channels: Float32Array[], sampleRate: number, startTime: number, ramp: GainPoint[]): Int16Array {
  'worklet';
  const width = Math.min(2, channels.length);
  const n = channels[0]?.length ?? 0;
  const out = new Int16Array(n * width);
  const left = channels[0];
  if (!left || ramp.length === 0) return out;
  const right = width > 1 ? channels[1]! : left;
  let seg = 0;
  let i = 0;
  while (i < n) {
    const t = startTime + i / sampleRate;
    while (seg < ramp.length - 1 && t >= ramp[seg + 1]!.time) seg++;
    const a = ramp[seg]!;
    const b = ramp[seg + 1];
    let gain = a.gain;
    let slope = 0;
    let end = n;
    if (b) {
      const until = t < a.time ? a.time : b.time;
      end = Math.min(n, Math.max(i + 1, Math.ceil((until - startTime) * sampleRate - 1e-6)));
      if (t >= a.time && b.time > a.time) {
        slope = (b.gain - a.gain) / (b.time - a.time) / sampleRate;
        gain = a.gain + ((b.gain - a.gain) * (t - a.time)) / (b.time - a.time);
      }
    }
    gain *= 32767;
    slope *= 32767;
    for (; i < end; i++, gain += slope) {
      const l = left[i]! * gain;
      out[i * width] = l > 32767 ? 32767 : l < -32768 ? -32768 : l;
      if (width > 1) {
        const r = right[i]! * gain;
        out[i * width + 1] = r > 32767 ? 32767 : r < -32768 ? -32768 : r;
      }
    }
  }
  return out;
}

/** Output frames [from, to) as little-endian 16-bit PCM bytes. */
export function renderPiece(
  plan: AudioPlan,
  from: number,
  to: number,
  piece: SourcePiece,
  state: StretchState,
): { bytes: Uint8Array; state: StretchState } {
  'worklet';
  let channels: Float32Array[];
  let next: StretchState = null;
  if (stretches(plan)) {
    const result = stretch(plan, from, to, piece, state);
    channels = result.channels;
    next = result.state;
  } else {
    channels = resample(plan, from, to, piece);
  }
  const pcm = toPcm16(channels, plan.sampleRate, from / plan.sampleRate, plan.ramp);
  return { bytes: new Uint8Array(pcm.buffer), state: next };
}
