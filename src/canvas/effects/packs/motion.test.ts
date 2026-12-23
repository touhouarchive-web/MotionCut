import { describe, expect, it, vi } from 'vitest';
import { EFFECTS } from '@/engine/effectRegistry';
import { MOTION_EFFECTS, type MotionEffect } from '@/engine/effects/motion';
import type { ResolvedEffect } from '@/engine/types';
import type { PackEnv, PackStep } from '../nodes';
import type { Box } from '../space';
import { buildMotion, chillShift } from './motion';

vi.mock('@shopify/react-native-skia', () => import('../fakeSkia'));

const box: Box = [-960, -540, 960, 540];
const env = (time: number, opaque = true): PackEnv => ({
  k: 1, time, input: null, box, w: 1920, h: 1080, cx: 0, cy: 0, edge: opaque ? box : [0, 0, 0, 0], opaque, spread: 0,
});
const make = (type: MotionEffect, params: Record<string, number | string>, at: PackEnv): PackStep | null => {
  const all: ResolvedEffect['params'] = {};
  for (const p of EFFECTS[type].params) all[p.key] = p.default;
  return buildMotion({ id: type, type, preset: null, params: { ...all, ...params } }, at);
};
const uniforms = (step: PackStep | null) => {
  if (!step?.node || step.node.op !== 'shader') throw new Error('no shader');
  return step.node;
};

describe('chill shake', () => {
  const X = [50, 42, 56, 46, 50];
  const Y = [50, 42, 55, 47, 50];
  const at = (beat: number) => chillShift(beat, 1).map((v) => v + 50) as [number, number];

  it('goes through its keyframes on the beat, and half a beat later up and down', () => {
    for (let loop = 0; loop < 3; loop++) {
      X.forEach((x, i) => expect(at(loop * 4 + i)[0]).toBeCloseTo(x, 9));
      Y.forEach((y, i) => expect(at(loop * 4 + i + 0.5)[1]).toBeCloseTo(y, 9));
    }
  });

  it('stands still at every keyframe', () => {
    const speed = (axis: 0 | 1, beat: number) => (at(beat + 1e-4)[axis] - at(beat - 1e-4)[axis]) / 2e-4;
    for (let i = 0; i <= 8; i++) {
      expect(Math.abs(speed(0, i))).toBeLessThan(0.02);
      expect(Math.abs(speed(1, i + 0.5))).toBeLessThan(0.02);
    }
    // In between it moves, on both sides of the loop's seam.
    expect(Math.abs(speed(0, 3.5))).toBeGreaterThan(3);
    expect(Math.abs(speed(0, 4.5))).toBeGreaterThan(3);
  });

  it('starts at rest and never jumps', () => {
    for (const beat of [-1, 0, 0.2, 0.5]) expect(at(beat)[1]).toBe(50);
    expect(at(0)).toEqual([50, 50]);
    for (let b = 0; b < 12; b += 0.01) {
      const [x, y] = at(b);
      const [x2, y2] = at(b + 0.01);
      expect(Math.abs(x2 - x)).toBeLessThan(0.3);
      expect(Math.abs(y2 - y)).toBeLessThan(0.3);
    }
  });

  it('moves evenly without its ease', () => {
    expect(chillShift(0.25, 0)[0]).toBeCloseTo(-2, 9);
    expect(chillShift(0.25, 1)[0]).toBeGreaterThan(-2);
  });

  it('is a mirror shift with the same numbers', () => {
    for (const opaque of [true, false]) {
      for (const time of [0.13, 0.5, 0.75, 1.4, 1.9, 2.6]) {
        const [horizontal, vertical] = at(time * 2);
        const a = make('chillShake', {}, env(time, opaque));
        const b = make('mirrorShift', { horizontal, vertical }, env(time, opaque));
        expect(uniforms(a).keys).toEqual(uniforms(b).keys);
        uniforms(a).uniforms.forEach((u, i) => expect(u).toBeCloseTo(uniforms(b).uniforms[i]!, 6));
        expect(a!.loose).toBeUndefined();
      }
    }
  });

  it('shifts by one percent of the picture per unit', () => {
    // Output to picture: the picture has gone 8% to the left.
    expect(uniforms(make('chillShake', {}, env(0.5))).uniforms[8]).toBeCloseTo(0.08 * 1920, 6);
  });
});

describe('motion pack', () => {
  it('leaves the picture alone when nothing is asked for', () => {
    const still: [MotionEffect, Record<string, number>][] = [
      ['mirrorShift', {}], ['mirrorShift', { blur: 100, atmosphere: 100 }], ['chillShake', { horizontal: 0, vertical: 0 }],
      ['autoShake', { position: 0, rotation: 0, zoom: 0 }], ['handheld', { amount: 0, tilt: 0 }], ['beatPulse', { amount: 0 }], ['heartbeat', { amount: 0 }],
      ['zoomPunch', { amount: 0 }], ['jitter', { position: 0, rotation: 0 }], ['wiggle', { amountX: 0, amountY: 0, rotation: 0 }],
      ['floating', { height: 0, sway: 0, tilt: 0 }], ['swing', { angle: 0 }], ['spin', { speed: 0 }], ['bounce', { height: 0 }], ['squashStretch', { amount: 0 }],
      ['earthquake', { strength: 0 }], ['stopMotion', { movement: 0, flicker: 0 }], ['rubberWobble', { amount: 0 }], ['sway3d', { amount: 0 }],
      ['linearRepeat', { copies: 1 }], ['echoTrail', { distance: 0 }],
    ];
    for (const [type, params] of still) expect(make(type, params, env(0.7)), type).toBeNull();
  });

  it('gives finite numbers at any time and at the ends of every range', () => {
    for (const type of Object.keys(MOTION_EFFECTS) as MotionEffect[]) {
      for (const side of ['min', 'default', 'max'] as const) {
        const params: Record<string, number> = {};
        for (const p of EFFECTS[type].params) if (p.kind !== 'color') params[p.key] = p[side];
        for (const time of [0, 0.017, 0.5, 3.3, 1800.01]) {
          for (const opaque of [true, false]) {
            const step = make(type, params, env(time, opaque));
            if (!step) continue;
            expect(Number.isFinite(step.grow ?? 0) && (step.grow ?? 0) >= 0, `${type} ${side} ${time}: grow ${step.grow}`).toBe(true);
            const { uniforms: u, reach } = uniforms(step);
            expect(u.every(Number.isFinite) && Number.isFinite(reach), `${type} ${side} ${time}`).toBe(true);
            // What leaves the box has to be drawn as a layer of its own.
            if (step.loose) expect(step.passes, type).toBe(true);
          }
        }
      }
    }
  });

  it('keeps a solid picture in its frame while the edges are hidden', () => {
    for (const type of Object.keys(MOTION_EFFECTS) as MotionEffect[]) {
      if (!EFFECTS[type].params.some((p) => p.key === 'hideEdges')) continue;
      expect(make(type, {}, env(0.6))?.loose, type).toBeUndefined();
      expect(make(type, { hideEdges: 0 }, env(0.6))?.loose, type).toBe(true);
    }
  });

  it('shakes to somewhere else every time', () => {
    const places = new Set<string>();
    for (let i = 0; i < 400; i++) {
      const u = uniforms(make('autoShake', { smooth: 0, blur: 0 }, env(i / 10 + 0.04))).uniforms;
      places.add(`${Math.round(u[8]!)},${Math.round(u[9]!)}`);
    }
    expect(places.size).toBeGreaterThan(370);
  });
});
