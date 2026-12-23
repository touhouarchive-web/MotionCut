import { describe, expect, it } from 'vitest';

import { clampedSourceTime, retimedDuration } from '@/engine/timeMap';
import type { Speed } from '@/engine/types';

import type { VideoBakeSpec } from './spec';
import { planVideoBake, reverseChunkFrames } from './videoPlan';

function spec(sourceIn: number, sourceOut: number, speed: Speed, reversed = false): VideoBakeSpec {
  return {
    kind: 'video', key: 'k', family: null, uri: 'file:///a.mp4', assetId: 'a', sourceIn, sourceOut, speed, reversed,
    duration: retimedDuration(sourceOut - sourceIn, speed), fps: 30, maxSide: 1920, width: 1920, height: 1080, rotation: 0, fileDuration: 60,
  };
}

/** File time of every output frame, in the order it is written. */
function written(plan: ReturnType<typeof planVideoBake>): number[] {
  return plan.jobs.flatMap((job) => {
    const times = job.times.map((t) => t + job.from - 0.002);
    return plan.reversed ? times.reverse() : times;
  });
}

const fast: Speed = { mode: 'constant', rate: 2.5 };
const curve: Speed = { mode: 'curve', preset: null, points: [{ x: 0, rate: 0.5 }, { x: 0.6, rate: 4 }, { x: 1, rate: 1 }] };

describe('planVideoBake', () => {
  for (const [name, speed] of [['constant', fast], ['curve', curve]] as const) {
    for (const reversed of [false, true]) {
      it(`writes every frame once, in order (${name}${reversed ? ', reversed' : ''})`, () => {
        const s = spec(3, 11, speed, reversed);
        const plan = planVideoBake(s, 11);
        const times = written(plan);
        expect(times.length).toBe(Math.round(s.duration * 30));
        for (const [i, t] of times.entries()) expect(t).toBeCloseTo(clampedSourceTime(s, i / 30), 6);
      });
    }
  }

  it('asks each decoder for rising times inside its range', () => {
    for (const plan of [planVideoBake(spec(0, 9, curve), 11), planVideoBake(spec(0, 9, curve, true), 7)]) {
      for (const [i, job] of plan.jobs.entries()) {
        const before = job.continues ? plan.jobs[i - 1]!.times.at(-1)! : 0;
        let last = before;
        expect(job.from).toBeGreaterThanOrEqual(0);
        for (const t of job.times) {
          expect(t).toBeGreaterThanOrEqual(last);
          expect(t).toBeLessThan(job.to - job.from);
          last = t;
        }
      }
    }
  });

  it('keeps few pictures in memory for reversed clips', () => {
    expect(reverseChunkFrames(1920, 1080)).toBe(11);
    expect(reverseChunkFrames(640, 360)).toBe(24);
    expect(reverseChunkFrames(3840, 2160)).toBe(4);
    const plan = planVideoBake(spec(0, 10, fast, true), 11);
    expect(Math.max(...plan.jobs.map((j) => j.times.length))).toBeLessThanOrEqual(11);
  });

  it('starts from the frame on screen in a recording where nothing moved for a while', () => {
    const timing = { firstTime: 0, lastTime: 12, pauses: [{ from: 4, to: 9.5 }] };
    // Without this the decoder waits for a frame that isn't in the range it was given.
    expect(planVideoBake(spec(8, 11, fast), 11, timing).jobs[0]!.from).toBeCloseTo(3.75, 6);
    for (const job of planVideoBake(spec(6, 14, fast, true), 11, timing).jobs) {
      expect(job.from).toBeLessThanOrEqual(Math.min(12, job.from + job.times[0]!));
      expect(job.from <= 4 || job.from >= 9.25 - 1e-6).toBe(true);
      expect(job.from).toBeLessThan(12);
    }
  });
});
