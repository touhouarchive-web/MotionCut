import { describe, expect, it } from 'vitest';
import {
  EASING_PRESETS,
  applyEasing,
  bezierParameter,
  cubicBezier,
  easingLabel,
  easingToSvgSamples,
  mirrorEasing,
  sameEasing,
  splitBezier,
  splitEasing,
  stepCount,
} from './bezierMath';
import type { BezierTuple, Easing } from './types';

const axis = (p1: number, p2: number, t: number) =>
  3 * (1 - t) * (1 - t) * t * p1 + 3 * (1 - t) * t * t * p2 + t * t * t;

/** Slow, independent reference: 200 bisections. */
function reference(p: BezierTuple, x: number): number {
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 200; i++) {
    const mid = (lo + hi) / 2;
    if (axis(p[0], p[2], mid) < x) lo = mid;
    else hi = mid;
  }
  return axis(p[1], p[3], (lo + hi) / 2);
}

const CURVES: BezierTuple[] = [
  [0.42, 0, 0.58, 1],
  [0, 0, 1, 1],
  [0.87, 0, 0.13, 1],
  [1, 0, 0, 1],
  [0, 1, 1, 0],
  [0, 1, 0, 1],
  [1, 0, 1, 0],
  [0.68, -0.6, 0.32, 1.6],
  [0.36, 0, 0.66, -0.56],
  [0.01, 3, 0.99, -2],
];

describe('cubicBezier', () => {
  it('matches a brute-force reference', () => {
    for (const p of CURVES) {
      // Where x(t) is flat, y is as steep as a cube root: doubles can't do better.
      const flat = (p[0] === 1 && p[2] === 0) || (p[0] === 1 && p[2] === 1);
      for (let i = 0; i < 1000; i++) {
        const x = i / 1000;
        expect(Math.abs(cubicBezier(p, x) - reference(p, x))).toBeLessThan(flat ? 2e-5 : 1e-10);
      }
    }
  });

  it('is exact at the ends, clamps x and leaves y free', () => {
    for (const p of CURVES) {
      expect(cubicBezier(p, 0)).toBe(0);
      expect(cubicBezier(p, 1)).toBe(1);
      expect(cubicBezier(p, -3)).toBe(0);
      expect(cubicBezier(p, 7)).toBe(1);
      expect(cubicBezier(p, NaN)).toBe(0);
    }
    expect(cubicBezier([-1, 0.2, 2, 0.8], 0.3)).toBeCloseTo(cubicBezier([0, 0.2, 1, 0.8], 0.3), 12);
    expect(cubicBezier([0.34, 1.56, 0.64, 1], 0.6)).toBeGreaterThan(1);
  });

  it('is monotone in x for the parameter', () => {
    for (const p of CURVES) {
      let last = 0;
      for (let i = 1; i <= 500; i++) {
        const t = bezierParameter(p[0], p[2], i / 500);
        expect(t).toBeGreaterThanOrEqual(last - 1e-9);
        last = t;
      }
    }
  });
});

const EASINGS: Easing[] = [
  ...EASING_PRESETS.map((p) => p.easing),
  { type: 'elastic', mode: 'out', amplitude: 2.5, period: 0.2 },
  { type: 'elastic', mode: 'in', amplitude: 0.3, period: 0.5 },
  { type: 'elastic', mode: 'inOut', amplitude: 1, period: 0 },
  { type: 'bounce', mode: 'out', bounces: 0, decay: 0.5 },
  { type: 'bounce', mode: 'inOut', bounces: 8, decay: 0.8 },
  { type: 'bounce', mode: 'in', bounces: 1, decay: 0 },
];

describe('applyEasing', () => {
  it('goes exactly from 0 to 1 and stays finite', () => {
    for (const e of EASINGS) {
      expect(applyEasing(e, 0)).toBe(0);
      expect(applyEasing(e, 1)).toBe(1);
      expect(applyEasing(e, -1)).toBe(0);
      expect(applyEasing(e, 2)).toBe(1);
      for (let i = 0; i <= 200; i++) {
        const y = applyEasing(e, i / 200);
        expect(Number.isFinite(y)).toBe(true);
        expect(Math.abs(y)).toBeLessThan(4);
      }
    }
  });

  it('meets both ends without a jump (hold and steps excepted)', () => {
    for (const e of EASINGS) {
      if (e.type === 'hold' || e.type === 'steps') continue;
      expect(Math.abs(applyEasing(e, 1e-6))).toBeLessThan(0.02);
      expect(Math.abs(applyEasing(e, 1 - 1e-6) - 1)).toBeLessThan(0.02);
    }
  });

  it('holds until the very end', () => {
    expect(applyEasing({ type: 'hold' }, 0.999999)).toBe(0);
  });

  it('reproduces the classic three-bounce curve with decay 0.25', () => {
    const classic = (t: number) => {
      const n = 7.5625;
      const d = 2.75;
      if (t < 1 / d) return n * t * t;
      if (t < 2 / d) return n * (t -= 1.5 / d) * t + 0.75;
      if (t < 2.5 / d) return n * (t -= 2.25 / d) * t + 0.9375;
      return n * (t -= 2.625 / d) * t + 0.984375;
    };
    const e: Easing = { type: 'bounce', mode: 'out', bounces: 3, decay: 0.25 };
    for (let i = 0; i <= 300; i++) expect(applyEasing(e, i / 300)).toBeCloseTo(classic(i / 300), 9);
  });

  it('elastic is continuous in amplitude at 1', () => {
    for (let i = 1; i < 50; i++) {
      const at = (amplitude: number) => applyEasing({ type: 'elastic', mode: 'out', amplitude, period: 0.3 }, i / 50);
      expect(Math.abs(at(1) - at(1.000001))).toBeLessThan(0.01);
    }
  });
});

describe('splitBezier', () => {
  /** Largest gap between a curve and its two halves. */
  const splitError = (p: BezierTuple, x: number): number => {
    const [a, b] = splitBezier(p, x);
    for (const half of [a, b]) {
      expect(half.every(Number.isFinite)).toBe(true);
      for (const hx of [half[0], half[2]]) {
        expect(hx).toBeGreaterThanOrEqual(0);
        expect(hx).toBeLessThanOrEqual(1);
      }
    }
    const y = cubicBezier(p, x);
    let worst = 0;
    for (let i = 0; i <= 40; i++) {
      const u = i / 40;
      worst = Math.max(
        worst,
        Math.abs(cubicBezier(a, u) * y - cubicBezier(p, u * x)),
        Math.abs(y + cubicBezier(b, u) * (1 - y) - cubicBezier(p, x + u * (1 - x))),
      );
    }
    return worst;
  };

  it('the halves retrace the original', () => {
    for (const p of CURVES) {
      // These two need a handle outside 0..1 after the cut; see the next test.
      if ((p[0] === 1 && p[2] === 0) || p[0] === 0.87) continue;
      for (const x of [0.001, 0.1, 0.25, 0.5, 0.77, 0.999]) expect(splitError(p, x)).toBeLessThan(1e-9);
    }
    for (const preset of EASING_PRESETS) {
      if (preset.easing.type !== 'bezier' || preset.id === 'expoInOut') continue;
      for (let i = 1; i < 25; i++) expect(splitError(preset.easing.p, i / 25)).toBeLessThan(1e-6);
    }
  });

  it('stays within 3% where the exact half is not an allowed curve', () => {
    for (let i = 1; i < 25; i++) expect(splitError([0.87, 0, 0.13, 1], i / 25)).toBeLessThan(0.03);
    expect(splitError([1, 0, 0, 1], 0.5)).toBeLessThan(0.2);
  });

  it('survives cutting at the ends and where the curve returns to its start value', () => {
    expect(splitBezier([0.4, 0, 0.6, 1], 0)[1]).toEqual([0.4, 0, 0.6, 1]);
    expect(splitBezier([0.4, 0, 0.6, 1], 1)[0]).toEqual([0.4, 0, 0.6, 1]);
    // An overshoot-in curve dips below 0 and crosses it again: find that x.
    const p: BezierTuple = [0.36, 0, 0.66, -0.56];
    let lo = 0.5;
    let hi = 1;
    for (let i = 0; i < 100; i++) {
      const mid = (lo + hi) / 2;
      if (cubicBezier(p, mid) < 0) lo = mid;
      else hi = mid;
    }
    const [a, b] = splitBezier(p, lo);
    expect([...a, ...b].every(Number.isFinite)).toBe(true);
    for (let i = 0; i <= 20; i++) {
      expect(Math.abs(cubicBezier(b, i / 20) - cubicBezier(p, lo + (i / 20) * (1 - lo)))).toBeLessThan(1e-6);
    }
  });
});

describe('splitEasing', () => {
  it('is exact for linear, hold and bezier', () => {
    expect(splitEasing({ type: 'linear' }, 0.3)).toEqual([{ type: 'linear' }, { type: 'linear' }]);
    expect(splitEasing({ type: 'hold' }, 0.3)).toEqual([{ type: 'hold' }, { type: 'hold' }]);
    const [a] = splitEasing({ type: 'bezier', p: [0.42, 0, 0.58, 1] }, 0.5);
    expect(a).toEqual({ type: 'bezier', p: splitBezier([0.42, 0, 0.58, 1], 0.5)[0] });
  });
  it('gives finite curves for elastic and bounce', () => {
    for (const e of EASINGS) {
      for (const x of [0, 0.2, 0.5, 0.9, 1]) {
        for (const half of splitEasing(e, x)) {
          for (let i = 0; i <= 10; i++) expect(Number.isFinite(applyEasing(half, i / 10))).toBe(true);
        }
      }
    }
  });
});

describe('steps', () => {
  const steps = (count: number): Easing => ({ type: 'steps', count });
  it('takes `count` equal jumps, the last one exactly at the end', () => {
    for (const count of [2, 3, 7, 12, 60]) {
      const seen = new Set<number>();
      for (let i = 0; i <= count * 20; i++) seen.add(applyEasing(steps(count), i / (count * 20)));
      expect([...seen]).toHaveLength(count + 1);
      expect([...seen].every((y, i) => Math.abs(y - i / count) < 1e-12)).toBe(true);
      expect(applyEasing(steps(count), 1 - 1e-5)).toBeCloseTo((count - 1) / count, 12);
      expect(applyEasing(steps(count), 0)).toBe(0);
      expect(applyEasing(steps(count), 1)).toBe(1);
    }
  });
  it('shows the new value on the frame of a jump, whatever its rounding error', () => {
    // 12 steps over one second at 60 fps, 7 s into a layer: a jump every 5 frames.
    for (let f = 0; f < 60; f++) {
      const t = (7 + f / 60 - 7) / 1;
      expect(applyEasing(steps(12), t), `frame ${f}`).toBeCloseTo(Math.floor(f / 5) / 12, 12);
    }
  });
  it('reads bad counts as allowed ones', () => {
    expect([1, -4, NaN, 2.4, 61, Infinity].map(stepCount)).toEqual([2, 2, 2, 2, 60, 60]);
  });
  it('splits exactly on a jump, and within one step elsewhere', () => {
    expect(splitEasing(steps(8), 0.25)).toEqual([steps(2), steps(6)]);
    expect(splitEasing(steps(4), 0.25)).toEqual([{ type: 'hold' }, steps(3)]);
    expect(splitEasing(steps(3), 2 / 3)).toEqual([steps(2), { type: 'hold' }]);
    for (const count of [2, 5, 24]) {
      for (const x of [0.07, 0.31, 0.5, 0.77, 0.96]) {
        const whole = steps(count);
        const [a, b] = splitEasing(whole, x);
        const y = applyEasing(whole, x);
        for (let i = 0; i < 200; i++) {
          const t = i / 200;
          const got = t < x ? y * applyEasing(a, t / x) : y + (1 - y) * applyEasing(b, (t - x) / (1 - x));
          expect(Math.abs(got - applyEasing(whole, t))).toBeLessThan(1 / count + 1e-9);
        }
      }
    }
  });
  it('draws corners, not slopes', () => {
    expect(easingToSvgSamples(steps(2), 48)).toEqual([
      { x: 0, y: 0 }, { x: 0.5, y: 0 }, { x: 0.5, y: 0.5 }, { x: 1, y: 0.5 }, { x: 1, y: 1 },
    ]);
  });
});

describe('mirrorEasing', () => {
  it('plays every curve backwards, and twice is the original', () => {
    for (const { easing } of EASING_PRESETS) {
      expect(mirrorEasing(mirrorEasing(easing))).toEqual(easing);
      if (easing.type === 'steps' || easing.type === 'hold') continue;
      const back = mirrorEasing(easing);
      for (let i = 0; i <= 40; i++) expect(applyEasing(back, i / 40)).toBeCloseTo(1 - applyEasing(easing, 1 - i / 40), 5);
    }
  });
  it('turns the named presets into their partners', () => {
    const named = (id: string) => EASING_PRESETS.find((p) => p.id === id)!.easing;
    expect(easingLabel(mirrorEasing(named('easeIn')))).toBe('Ease Out');
    expect(easingLabel(mirrorEasing(named('overshootOut')))).toBe('Overshoot In');
    expect(easingLabel(mirrorEasing(named('bounceOut')))).toBe('Bounce In');
    expect(sameEasing(mirrorEasing(named('easeInOut')), named('easeInOut'))).toBe(true);
    expect(sameEasing(mirrorEasing(named('easeIn')), named('easeIn'))).toBe(false);
  });
});

describe('presets, labels and graph samples', () => {
  it('has unique ids and finds its own labels', () => {
    expect(new Set(EASING_PRESETS.map((p) => p.id)).size).toBe(EASING_PRESETS.length);
    for (const p of EASING_PRESETS) expect(easingLabel(p.easing)).toBe(p.label);
    expect(easingLabel({ type: 'bezier', p: [0.1, 0.9, 0.2, 0.4] })).toBe('Custom');
    expect(easingLabel({ type: 'bezier', p: [0.25, 0.25, 0.75, 0.75] })).toBe('Linear');
    expect(easingLabel({ type: 'elastic', mode: 'out', amplitude: 2, period: 0.2 })).toBe('Elastic Out');
    expect(easingLabel({ type: 'steps', count: 24 })).toBe('Steps');
  });
  it('samples run from (0,0) to (1,1) with x never going back', () => {
    for (const e of EASINGS) {
      const pts = easingToSvgSamples(e, 24);
      expect(pts[0]).toEqual({ x: 0, y: 0 });
      expect(pts[pts.length - 1]).toEqual({ x: 1, y: 1 });
      for (let i = 1; i < pts.length; i++) expect(pts[i]!.x).toBeGreaterThanOrEqual(pts[i - 1]!.x);
    }
  });
});
