import { describe, expect, it } from 'vitest';
import { ANALYSIS_RATE, analyseBeats } from './beatAnalysis';
import { createSpectrumPlan, powerSpectrum } from './fft';

/** Repeatable noise, so that a failure can be reproduced. */
function random(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

type Hit = 'kick' | 'snare' | 'hat' | 'click';

function addHit(out: Float32Array, time: number, hit: Hit, gain: number, rnd: () => number): void {
  const from = Math.round(time * ANALYSIS_RATE);
  const length = Math.round({ kick: 0.18, snare: 0.12, hat: 0.03, click: 0.01 }[hit] * ANALYSIS_RATE);
  for (let i = 0; i < length && from + i < out.length; i++) {
    const t = i / ANALYSIS_RATE;
    let v = 0;
    if (hit === 'kick') v = Math.sin(2 * Math.PI * (55 * t + 6 * (1 - Math.exp(-t * 30)))) * Math.exp(-t * 18);
    else if (hit === 'snare') v = ((rnd() * 2 - 1) * 0.7 + Math.sin(2 * Math.PI * 190 * t) * 0.4) * Math.exp(-t * 28);
    else if (hit === 'hat') v = (rnd() * 2 - 1) * Math.exp(-t * 140);
    else v = Math.sin(2 * Math.PI * 1500 * t) * Math.exp(-t * 400);
    if (from + i >= 0) out[from + i] = out[from + i]! + v * gain;
  }
}

function drumLoop(bpm: number, seconds: number, opts: { offset?: number; pad?: number; seed?: number; jitter?: number } = {}): { audio: Float32Array; beats: number[] } {
  const rnd = random(opts.seed ?? 1);
  const audio = new Float32Array(Math.round(seconds * ANALYSIS_RATE));
  const beat = 60 / bpm;
  const offset = opts.offset ?? 0;
  const beats: number[] = [];
  for (let b = 0; offset + b * beat < seconds; b++) {
    const t = offset + b * beat + (rnd() - 0.5) * 2 * (opts.jitter ?? 0);
    beats.push(t);
    addHit(audio, t, b % 2 === 0 ? 'kick' : 'snare', b % 2 === 0 ? 0.8 : 0.6, rnd);
    addHit(audio, t, 'hat', 0.2, rnd);
    addHit(audio, t + beat / 2, 'hat', 0.25, rnd);
    if (b % 4 === 3) addHit(audio, t + beat / 2, 'kick', 0.5, rnd);
  }
  const pad = opts.pad ?? 0;
  for (let i = 0; i < audio.length; i++) {
    const t = i / ANALYSIS_RATE;
    const chord = Math.sin(2 * Math.PI * 220 * t) + Math.sin(2 * Math.PI * 277.2 * t) + Math.sin(2 * Math.PI * 329.6 * t);
    audio[i] = audio[i]! + pad * (chord / 3 + (rnd() * 2 - 1) * 0.3);
  }
  return { audio, beats };
}

function clickTrack(bpm: number, seconds: number, offset: number): { audio: Float32Array; beats: number[] } {
  const audio = new Float32Array(Math.round(seconds * ANALYSIS_RATE));
  const beats: number[] = [];
  for (let t = offset; t < seconds; t += 60 / bpm) {
    beats.push(t);
    addHit(audio, t, 'click', 0.9, Math.random);
  }
  return { audio, beats };
}

/** Share of `found` that lies within `tolerance` of a true beat, and the median error. */
function compare(found: number[], truth: number[], tolerance = 0.04): { hit: number; median: number } {
  const errors = found.map((f) => Math.min(...truth.map((t) => Math.abs(t - f)))).sort((a, b) => a - b);
  return {
    hit: errors.filter((e) => e <= tolerance).length / Math.max(1, errors.length),
    median: errors[errors.length >> 1] ?? Infinity,
  };
}

const octaveError = (found: number, truth: number): number =>
  Math.min(...[0.5, 1, 2].map((k) => Math.abs(found - truth * k) / (truth * k)));

const run = (audio: Float32Array) => analyseBeats([audio], { sliceMs: 1000 });

describe('powerSpectrum', () => {
  it('matches a direct transform', () => {
    const rnd = random(3);
    for (const n of [8, 32, 256]) {
      const input = Float32Array.from({ length: n }, () => rnd() * 2 - 1);
      const plan = createSpectrumPlan(n);
      const out = new Float32Array(n / 2);
      powerSpectrum(plan, input, 0, out);
      for (let k = 0; k < n / 2; k++) {
        let re = 0;
        let im = 0;
        for (let i = 0; i < n; i++) {
          re += input[i]! * plan.window[i]! * Math.cos((2 * Math.PI * k * i) / n);
          im -= input[i]! * plan.window[i]! * Math.sin((2 * Math.PI * k * i) / n);
        }
        expect(out[k]).toBeCloseTo(re * re + im * im, 2);
      }
    }
  });
});

describe('analyseBeats', () => {
  for (const [bpm, offset] of [[90, 0.3], [120, 0], [128, 0.21], [174, 0.1]] as const) {
    it(`finds a ${bpm} BPM click track`, async () => {
      const { audio, beats } = clickTrack(bpm, 30, offset);
      const result = await run(audio);
      expect(octaveError(result.bpm, bpm)).toBeLessThan(0.01);
      const score = compare(result.beats, beats);
      expect(score.hit).toBeGreaterThan(0.95);
      expect(score.median).toBeLessThan(0.012);
    });
  }

  for (const [bpm, offset, pad] of [[84, 0.5, 0.1], [100, 0, 0.15], [126, 0.33, 0.2], [140, 0.05, 0.1], [160, 0.7, 0.15]] as const) {
    it(`finds the beats of a ${bpm} BPM drum loop with chords and noise`, async () => {
      const { audio, beats } = drumLoop(bpm, 40, { offset, pad, seed: bpm });
      const result = await run(audio);
      expect(octaveError(result.bpm, bpm)).toBeLessThan(0.015);
      const truth = beats.flatMap((b) => (result.bpm > bpm * 1.5 ? [b, b + 30 / bpm] : [b]));
      const score = compare(result.beats, truth);
      expect(score.hit).toBeGreaterThan(0.93);
      expect(score.median).toBeLessThan(0.015);
      expect(result.beats.length).toBeGreaterThan((beats.length / 2) * 0.9);
    });
  }

  it('follows a drummer who is not perfectly steady', async () => {
    const { audio, beats } = drumLoop(110, 40, { pad: 0.1, jitter: 0.015, seed: 9 });
    const score = compare((await run(audio)).beats, beats);
    expect(score.hit).toBeGreaterThan(0.9);
  });

  it('gives the same answer whatever the chunk size', async () => {
    const { audio } = drumLoop(120, 20, { pad: 0.1 });
    const pieces: Float32Array[] = [];
    for (let at = 0; at < audio.length; at += 3331) pieces.push(audio.subarray(at, at + 3331));
    expect((await analyseBeats(pieces)).beats).toEqual((await run(audio)).beats);
  });

  it('keeps silence before and after the music free of beats', async () => {
    const { audio, beats } = drumLoop(120, 20);
    const padded = new Float32Array(audio.length + 10 * ANALYSIS_RATE);
    padded.set(audio, 5 * ANALYSIS_RATE);
    const result = await run(padded);
    expect(result.beats[0]!).toBeGreaterThan(4.9);
    expect(result.beats[result.beats.length - 1]!).toBeLessThan(5 + beats[beats.length - 1]! + 0.6);
  });

  it('returns nothing for silence and very little for steady noise', async () => {
    expect((await run(new Float32Array(ANALYSIS_RATE * 10))).beats).toEqual([]);
    const rnd = random(4);
    const noise = Float32Array.from({ length: ANALYSIS_RATE * 10 }, () => (rnd() * 2 - 1) * 0.3);
    expect((await run(noise)).bpm).toBe(0);
    expect((await run(new Float32Array(100))).beats).toEqual([]);
  });

  it('is quick enough for a four minute song', async () => {
    const { audio } = drumLoop(124, 240, { pad: 0.1 });
    const began = process.cpuUsage();
    await run(audio);
    const { user, system } = process.cpuUsage(began);
    expect((user + system) / 1000).toBeLessThan(3000);
  });
});
