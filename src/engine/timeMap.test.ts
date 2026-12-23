import { describe, expect, it } from 'vitest';
import {
  SPEED_CURVE_PRESETS,
  clampedSourceTime,
  needsBake,
  retimedDuration,
  sliceSpeed,
  sourceToTimeline,
  speedAt,
  timelineToSource,
} from './timeMap';
import type { TimedLayer } from './timeMap';
import type { Speed, SpeedPoint } from './types';

const curve = (points: SpeedPoint[]): Speed => ({ mode: 'curve', preset: null, points });
const clip = (speed: Speed, reversed = false, sourceIn = 3, span = 600): TimedLayer => ({
  sourceIn,
  sourceOut: sourceIn + span,
  speed,
  reversed,
  duration: retimedDuration(span, speed),
});

const HARD: Speed[] = [
  ...SPEED_CURVE_PRESETS.map((p) => curve(p.points)),
  curve([{ x: 0, rate: 0.1 }, { x: 0.5, rate: 10 }, { x: 1, rate: 0.1 }]),
  curve([{ x: 0, rate: 10 }, { x: 0.01, rate: 0.1 }, { x: 1, rate: 10 }]),
  curve([{ x: 0, rate: 1 }, { x: 1, rate: 1 }]),
  curve([{ x: 0.2, rate: 2 }, { x: 0.7, rate: 0.5 }]),
  curve([{ x: 0, rate: 2 }, { x: 0.5, rate: 2 }, { x: 0.5, rate: 0.5 }, { x: 1, rate: 0.5 }]),
];

describe('constant speed', () => {
  it('maps both ways, forwards and reversed', () => {
    const fwd = clip({ mode: 'constant', rate: 2 }, false, 3, 10);
    expect(fwd.duration).toBe(5);
    expect(timelineToSource(fwd, 0)).toBe(3);
    expect(timelineToSource(fwd, 2)).toBe(7);
    expect(sourceToTimeline(fwd, 7)).toBe(2);
    const rev = { ...fwd, reversed: true };
    expect(timelineToSource(rev, 0)).toBe(13);
    expect(timelineToSource(rev, 5)).toBe(3);
    expect(sourceToTimeline(rev, 13)).toBe(0);
  });
  it('goes on past the edges for trimming', () => {
    const c = clip({ mode: 'constant', rate: 0.5 }, false, 3, 10);
    expect(timelineToSource(c, -2)).toBe(2);
    expect(timelineToSource(c, c.duration + 2)).toBe(14);
  });
  it('survives nonsense rates', () => {
    for (const rate of [0, -1, NaN, Infinity]) {
      expect(Number.isFinite(retimedDuration(10, { mode: 'constant', rate }))).toBe(true);
    }
    expect(retimedDuration(0, { mode: 'constant', rate: 1 })).toBe(0);
  });
});

describe('speed curves', () => {
  it('the rate passes through the points and never leaves the range of its neighbours', () => {
    for (const p of SPEED_CURVE_PRESETS) {
      const s = curve(p.points);
      for (const pt of p.points) expect(speedAt(s, pt.x)).toBeCloseTo(pt.rate, 9);
      for (let i = 0; i < p.points.length - 1; i++) {
        const a = p.points[i]!;
        const b = p.points[i + 1]!;
        for (let k = 0; k <= 50; k++) {
          const r = speedAt(s, a.x + ((b.x - a.x) * k) / 50);
          expect(r).toBeGreaterThanOrEqual(Math.min(a.rate, b.rate) - 1e-9);
          expect(r).toBeLessThanOrEqual(Math.max(a.rate, b.rate) + 1e-9);
        }
      }
    }
  });

  it('the length matches a million-step integral', () => {
    for (const s of HARD) {
      const n = 1_000_000;
      let sum = 0;
      for (let i = 0; i < n; i++) sum += 1 / speedAt(s, (i + 0.5) / n);
      const reference = (600 * sum) / n;
      // A jump in the middle of a step costs the midpoint rule more than it costs us.
      expect(Math.abs(retimedDuration(600, s) - reference)).toBeLessThan(5e-4);
    }
  });

  it('round trips under 0.5 ms on a 10 minute clip, in both directions', () => {
    let worst = 0;
    for (const s of HARD) {
      for (const reversed of [false, true]) {
        const c = clip(s, reversed);
        let last = reversed ? Infinity : -Infinity;
        for (let i = 0; i <= 500; i++) {
          const t = (c.duration * i) / 500;
          const src = timelineToSource(c, t);
          worst = Math.max(worst, Math.abs(sourceToTimeline(c, src) - t));
          if (reversed) expect(src).toBeLessThanOrEqual(last);
          else expect(src).toBeGreaterThanOrEqual(last);
          last = src;
        }
        expect(timelineToSource(c, 0)).toBeCloseTo(reversed ? 603 : 3, 6);
        expect(timelineToSource(c, c.duration)).toBeCloseTo(reversed ? 3 : 603, 6);
      }
    }
    expect(worst).toBeLessThan(5e-4);
  });

  it('a flat curve is the same as constant speed', () => {
    const s = curve([{ x: 0, rate: 2 }, { x: 0.3, rate: 2 }, { x: 1, rate: 2 }]);
    expect(retimedDuration(10, s)).toBeCloseTo(5, 12);
    expect(retimedDuration(10, curve([]))).toBe(10);
    expect(retimedDuration(10, curve([{ x: 0, rate: 4 }]))).toBe(2.5);
  });

  it('slicing keeps the length and the feel of both parts', () => {
    for (const p of SPEED_CURVE_PRESETS) {
      const s = curve(p.points);
      const whole = retimedDuration(10, s);
      for (const x of [0.1, 0.33, 0.5, 0.72, 0.95]) {
        const left = retimedDuration(10 * x, sliceSpeed(s, 0, x));
        const right = retimedDuration(10 * (1 - x), sliceSpeed(s, x, 1));
        expect(Math.abs(left + right - whole)).toBeLessThan(1e-6);
        const slice = sliceSpeed(s, x, 1);
        for (let i = 0; i <= 20; i++) {
          const ratio = speedAt(slice, i / 20) / speedAt(s, x + ((1 - x) * i) / 20);
          expect(Math.abs(ratio - 1)).toBeLessThan(0.06);
        }
      }
    }
    const constant: Speed = { mode: 'constant', rate: 2 };
    expect(sliceSpeed(constant, 0.2, 0.4)).toBe(constant);
  });

  it('does not pile up points while a trim handle is dragged', () => {
    for (const p of SPEED_CURVE_PRESETS) {
      let s: Speed = curve(p.points);
      const whole = retimedDuration(1, s);
      let kept = 1;
      for (let i = 0; i < 200; i++) {
        s = i % 2 ? sliceSpeed(s, 0.003, 1) : sliceSpeed(s, 0, 0.997);
        kept *= 0.997;
      }
      if (s.mode !== 'curve') throw new Error('mode');
      expect(s.points.length).toBeLessThan(40);
      expect(retimedDuration(kept, s)).toBeLessThan(whole);
      // Still the same curve: compare with one single cut to the same range.
      let from = 0;
      let to = 1;
      for (let i = 0; i < 200; i++) {
        if (i % 2) from += 0.003 * (to - from);
        else to = from + 0.997 * (to - from);
      }
      const once = retimedDuration(to - from, sliceSpeed(curve(p.points), from, to));
      expect(Math.abs(retimedDuration(kept, s) / once - 1)).toBeLessThan(2e-3);
    }
  });

  it('drops points that do not shape anything', () => {
    const flat = curve([{ x: 0, rate: 1 }, { x: 0.2, rate: 1 }, { x: 0.4, rate: 1 }, { x: 1, rate: 3 }]);
    const out = sliceSpeed(flat, 0, 1);
    expect(out.mode === 'curve' && out.points.map((q) => q.x)).toEqual([0, 0.4, 1]);
    expect(retimedDuration(10, out)).toBeCloseTo(retimedDuration(10, flat), 12);
    const plain = curve([{ x: 0, rate: 1 }, { x: 1, rate: 3 }]);
    expect(sliceSpeed(plain, 0, 1)).toBe(plain);
  });
});

describe('what to show and bake', () => {
  it('never asks for a frame outside the used range', () => {
    for (const reversed of [false, true]) {
      const c = clip({ mode: 'constant', rate: 1 }, reversed, 3, 10);
      for (const t of [-5, 0, 5, 10, 50]) {
        expect(clampedSourceTime(c, t)).toBeGreaterThanOrEqual(3);
        expect(clampedSourceTime(c, t)).toBeLessThan(13);
      }
    }
  });
  it('bakes only what changes', () => {
    const one: Speed = { mode: 'constant', rate: 1 };
    expect(needsBake({ speed: one, reversed: false })).toBe(false);
    expect(needsBake({ speed: one, reversed: true })).toBe(true);
    expect(needsBake({ speed: { mode: 'constant', rate: 1.5 }, reversed: false })).toBe(true);
    expect(needsBake({ speed: curve([{ x: 0, rate: 1 }, { x: 1, rate: 1 }]), reversed: false })).toBe(false);
    expect(needsBake({ speed: curve(SPEED_CURVE_PRESETS[0]!.points), reversed: false })).toBe(true);
  });
  it('presets are well formed', () => {
    for (const p of SPEED_CURVE_PRESETS) {
      expect(p.points[0]!.x).toBe(0);
      expect(p.points[p.points.length - 1]!.x).toBe(1);
      p.points.forEach((pt, i) => {
        expect(pt.rate).toBeGreaterThanOrEqual(0.1);
        expect(pt.rate).toBeLessThanOrEqual(10);
        if (i > 0) expect(pt.x).toBeGreaterThan(p.points[i - 1]!.x);
      });
    }
  });
});
