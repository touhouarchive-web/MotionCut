import { describe, expect, it } from 'vitest';

import { retimedDuration, type TimedLayer } from '@/engine/timeMap';
import type { Speed } from '@/engine/types';

import { pieceFrames, renderPiece, sourceSpan, toPcm16, type AudioPlan, type GainPoint, type StretchState } from './dsp';

const RATE = 22050;

function sine(freq: number, seconds: number, rate = RATE): Float32Array {
  const out = new Float32Array(Math.round(seconds * rate));
  for (let i = 0; i < out.length; i++) out[i] = 0.5 * Math.sin((2 * Math.PI * freq * i) / rate);
  return out;
}

function clip(sourceIn: number, sourceOut: number, speed: Speed, reversed = false): TimedLayer {
  return { sourceIn, sourceOut, speed, reversed, duration: retimedDuration(sourceOut - sourceIn, speed) };
}

const FLAT: GainPoint[] = [{ time: 0, gain: 1 }, { time: 1000, gain: 1 }];

/** Renders in pieces, decoding only what each piece asks for, as the app does. */
function render(source: Float32Array[], plan: AudioPlan): Int16Array {
  const step = pieceFrames(plan);
  const channels = Math.min(2, source.length);
  const out = new Int16Array(plan.frames * channels);
  let state: StretchState = null;
  for (let from = 0; from < plan.frames; from += step) {
    const to = Math.min(plan.frames, from + step);
    const span = sourceSpan(plan, from, to);
    const a = Math.round(span.start * plan.sampleRate);
    const b = Math.round(span.end * plan.sampleRate);
    const piece = { channels: source.map((c) => c.slice(a, b)), start: a / plan.sampleRate };
    const result = renderPiece(plan, from, to, piece, state);
    state = result.state;
    out.set(new Int16Array(result.bytes.buffer), from * channels);
  }
  return out;
}

/** Frequency from the number of upward zero crossings. */
function pitch(pcm: Int16Array, rate = RATE): number {
  let first = -1;
  let last = -1;
  let count = 0;
  for (let i = 1; i < pcm.length; i++) {
    if (pcm[i - 1]! < 0 && pcm[i]! >= 0) {
      if (first < 0) first = i;
      last = i;
      count++;
    }
  }
  return ((count - 1) * rate) / (last - first);
}

/** Largest step between neighbouring samples. */
function roughness(pcm: Int16Array): number {
  let worst = 0;
  for (let i = 1; i < pcm.length; i++) worst = Math.max(worst, Math.abs(pcm[i]! - pcm[i - 1]!));
  return worst;
}

function planFor(c: TimedLayer, keepPitch: boolean, ramp = FLAT, rate = RATE): AudioPlan {
  return { sampleRate: rate, frames: Math.round(c.duration * rate), clip: c, keepPitch, ramp };
}

describe('renderPiece', () => {
  it('copies the source untouched at 1x', () => {
    const source = sine(441, 4);
    const out = render([source], planFor(clip(1, 3, { mode: 'constant', rate: 1 }), false));
    expect(out.length).toBe(2 * RATE);
    for (let i = 0; i < out.length; i += 97) expect(Math.abs(out[i]! - source[RATE + i]! * 32767)).toBeLessThan(1.01);
  });

  it('doubles the pitch at 2x, and keeps it when asked to', () => {
    const source = sine(300, 6);
    const c = clip(0.5, 5.5, { mode: 'constant', rate: 2 });
    const tape = render([source], planFor(c, false));
    const kept = render([source], planFor(c, true));
    expect(tape.length).toBe(Math.round(2.5 * RATE));
    expect(kept.length).toBe(tape.length);
    expect(pitch(tape)).toBeCloseTo(600, 0);
    expect(Math.abs(pitch(kept) - 300)).toBeLessThan(3);
  });

  it('halves the pitch at 0.5x, and keeps it when asked to', () => {
    const source = sine(440, 4);
    const c = clip(1, 3, { mode: 'constant', rate: 0.5 });
    expect(Math.abs(pitch(render([source], planFor(c, false))) - 220)).toBeLessThan(1);
    expect(Math.abs(pitch(render([source], planFor(c, true))) - 440)).toBeLessThan(4);
  });

  it('stretches a steady tone without clicks, also where pieces join', () => {
    const source = sine(200, 8);
    const smooth = 0.5 * 32767 * ((2 * Math.PI * 200) / RATE);
    for (const rate of [0.4, 0.8, 1.3, 3]) {
      const out = render([source], planFor(clip(1, 7, { mode: 'constant', rate }), true));
      expect(roughness(out.slice(100, -600))).toBeLessThan(smooth * 1.35);
    }
  });

  it('plays backwards', () => {
    const source = new Float32Array(4 * RATE);
    for (let i = 0; i < source.length; i++) source[i] = i / source.length;
    const c = clip(1, 3, { mode: 'constant', rate: 1 }, true);
    const out = render([source], planFor(c, false));
    expect(out[0]! / 32767).toBeCloseTo(0.75, 2);
    expect(out[out.length - 1]! / 32767).toBeCloseTo(0.25, 2);
    expect(out[RATE]!).toBeLessThan(out[RATE - 200]!);
  });

  it('keeps the pitch of a reversed, faster clip', () => {
    const source = sine(330, 5);
    const out = render([source], planFor(clip(0, 5, { mode: 'constant', rate: 1.5 }, true), true));
    expect(Math.abs(pitch(out.slice(500, -900)) - 330)).toBeLessThan(4);
  });

  it('follows a speed curve', () => {
    const source = sine(400, 6);
    const points = [{ x: 0, rate: 1 }, { x: 0.5, rate: 1 }, { x: 0.5001, rate: 2 }, { x: 1, rate: 2 }];
    const c = clip(0, 6, { mode: 'curve', preset: null, points });
    expect(c.duration).toBeCloseTo(4.5, 2);
    const out = render([source], planFor(c, false));
    expect(Math.abs(pitch(out.slice(1000, 2 * RATE)) - 400)).toBeLessThan(2);
    expect(Math.abs(pitch(out.slice(Math.round(3.2 * RATE), Math.round(4.3 * RATE))) - 800)).toBeLessThan(3);
  });

  it('removes what would alias when played much faster', () => {
    const source = sine(9000, 5);
    const out = render([source], planFor(clip(0, 5, { mode: 'constant', rate: 4 }), false));
    let peak = 0;
    for (let i = 200; i < out.length - 200; i++) peak = Math.max(peak, Math.abs(out[i]!));
    expect(peak).toBeLessThan(0.5 * 32767 * 0.15);
  });

  it('handles stereo separately', () => {
    const left = sine(300, 3);
    const right = sine(600, 3);
    const out = render([left, right], planFor(clip(0, 3, { mode: 'constant', rate: 1.25 }), true));
    const l = out.filter((_, i) => i % 2 === 0);
    const r = out.filter((_, i) => i % 2 === 1);
    expect(Math.abs(pitch(l.slice(400, -900)) - 300)).toBeLessThan(5);
    expect(Math.abs(pitch(r.slice(400, -900)) - 600)).toBeLessThan(8);
  });
});

describe('toPcm16', () => {
  it('follows the ramp, also when a piece starts in the middle', () => {
    const ones = new Float32Array(1000).fill(1);
    const ramp: GainPoint[] = [{ time: 0, gain: 0 }, { time: 1, gain: 1 }, { time: 1, gain: 0.5 }, { time: 2, gain: 0.5 }];
    const a = toPcm16([ones], 1000, 0, ramp);
    expect(a[0]).toBe(0);
    expect(a[500]! / 32767).toBeCloseTo(0.5, 3);
    const b = toPcm16([ones], 1000, 0.75, ramp);
    expect(b[0]! / 32767).toBeCloseTo(0.75, 3);
    expect(b[249]! / 32767).toBeCloseTo(0.999, 2);
    expect(b[250]! / 32767).toBeCloseTo(0.5, 3);
    expect(b[999]! / 32767).toBeCloseTo(0.5, 3);
  });

  it('clips instead of wrapping around', () => {
    const out = toPcm16([new Float32Array([0.9, -0.9])], 1000, 0, [{ time: 0, gain: 2 }, { time: 1, gain: 2 }]);
    expect([...out]).toEqual([32767, -32768]);
  });
});
