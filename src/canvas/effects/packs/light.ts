import type { LightEffect } from '@/engine/effects/light';
import type { ResolvedEffect } from '@/engine/types';
import { parseColor } from '../../shaders/runtime';
import { bounded, farthest, num, radians, roomy, shaderNode, str, ticks } from '../nodes';
import type { EffectTraits, FilterInput, PackEnv, PackStep } from '../nodes';

const STILL: EffectTraits = { keepsRect: true };
const LIVE: EffectTraits = { keepsRect: true, moving: true };
const PASSES: EffectTraits = { keepsRect: true, heavy: true };
/** Several passes, or a long program for every pixel. */
const LONG: EffectTraits = { keepsRect: true, heavy: true, moving: true };

export const LIGHT_TRAITS: Record<LightEffect, EffectTraits> = {
  lightLeak: LIVE,
  sunRays: LONG,
  lensFlare: STILL,
  anamorphicStreak: PASSES,
  starGlints: PASSES,
  softBloom: PASSES,
  halation: PASSES,
  neonEdges: PASSES,
  shineSweep: LIVE,
  spotlight: LIVE,
  windowLight: LIVE,
  rainbowLight: LIVE,
  colorWash: LIVE,
  bokehLights: LONG,
  waterLight: LONG,
  aurora: LONG,
  prism: LIVE,
  beatFlash: LIVE,
  clubStrobe: LIVE,
  discoBall: LIVE,
  lightFlicker: LIVE,
  rgbPulse: LIVE,
};

const TAU = Math.PI * 2;

/** The part of a turn, 0..1. Also for negative numbers. */
function part(turns: number): number {
  'worklet';
  return turns - Math.floor(turns);
}

/** Sine of a slow swing: `turns` counts whole ones. */
function swing(turns: number): number {
  'worklet';
  return Math.sin(part(turns) * TAU);
}

/** 0..1, always the same for a whole number. */
function chance(n: number): number {
  'worklet';
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

/** Half the length of the picture along a direction. */
function halfAlong(env: PackEnv, x: number, y: number): number {
  'worklet';
  return Math.max(1, (Math.abs(x) * env.w + Math.abs(y) * env.h) / 2);
}

/** Where in its beat the time is (0..1), and what is left of a flash that began with it. */
function beat(time: number, bpm: number, decay: number): number {
  'worklet';
  const phase = part((Math.max(0, time) * bpm) / 60 + 1e-6);
  // Reaches zero before the next beat, however long it takes to fade.
  return Math.exp(-phase / Math.max(0.01, decay * 0.45)) * (1 - phase * phase);
}

/** Area worth lighting up: Skia can't know where a cut-out ends. */
function litArea(env: PackEnv, node: FilterInput): FilterInput {
  'worklet';
  return bounded(node, env.opaque ? env.box : roomy(env.box, env.spread + 1 + 0.35 * Math.min(env.w, env.h)));
}

export function buildLight(effect: ResolvedEffect, env: PackEnv): PackStep | null {
  'worklet';
  const p = effect.params;
  const { k, time, input, box, w, h, cx, cy, edge, opaque } = env;
  const small = Math.max(1, Math.min(w, h));
  /** For patterns: about the short side of a picture, but more than the height of a line of text. */
  const size = Math.max(1, 0.87 * Math.sqrt(w * h));
  const amount = num(p, 'amount', 100) / 100;
  if (amount <= 0) return null;
  const tint = parseColor(str(p, 'color', '#FFFFFF'));
  const tint2 = parseColor(str(p, 'color2', '#FFFFFF'));
  const turn = radians(num(p, 'angle', 0));
  const ux = Math.cos(turn);
  const uy = Math.sin(turn);
  const run = time * num(p, 'speed', 1);

  switch (effect.type as LightEffect) {
    case 'lightLeak': {
      const along = halfAlong(env, ux, uy);
      const across = halfAlong(env, -uy, ux);
      return {
        node: shaderNode('lightLeak', [
          cx, cy, ux, uy,
          1 / along, 1 / across, amount, 1 / (0.25 + (1.5 * num(p, 'size', 50)) / 100),
          0.75 * swing(run * 0.071 + 0.6), 0.9 * swing(run * 0.113 + 0.15), 1.05 * swing(run * 0.047 + 0.32), 0.1 * swing(run * 0.21),
          1.7 + 0.5 * swing(run * 0.09), 2.6 + 0.8 * swing(run * 0.13 + 0.3), 1.3, 0.8 * swing(run * 0.083 + 0.5),
          tint[0], tint[1], tint[2], 2 + 1.6 * swing(run * 0.05),
          tint2[0], tint2[1], tint2[2], 2 + 1.6 * swing(run * 0.05 + 0.25),
        ], 0, [input]),
      };
    }

    case 'sunRays': {
      const range = (num(p, 'length', 60) / 100) * 2.2;
      if (range < 0.01) return null;
      const x = box[0] + (w * num(p, 'centerX', 70)) / 100;
      const y = box[1] + (h * num(p, 'centerY', 25)) / 100;
      const far = farthest(box, x, y) + env.spread;
      const grow = opaque ? 0 : Math.min(far * (Math.exp(range) - 1), Math.max(w, h) * 0.6);
      const coarse = range / 12;
      const fine = coarse / 12;
      const fade = 1.6 / 12;
      let near = 0;
      let wide = 0;
      for (let i = 0; i < 12; i++) {
        near += Math.exp((-fade / 12) * i);
        wide += Math.exp(-fade * i);
      }
      const reach = (far + grow) * (1 - Math.exp(-range)) + 2;
      const first = shaderNode('sunRaysNear', [
        x, y, fine, fade / 12, num(p, 'threshold', 60) / 100, 1 / near, 0, 0,
      ], reach / 8 + 1, [input]);
      return {
        node: shaderNode('sunRays', [
          edge[0], edge[1], edge[2], edge[3], x, y, coarse, fade,
          amount * 1.15, 1 / wide, 1.2 * swing(time * 0.04), 1.2 * swing(time * 0.04 + 0.25),
          tint[0], tint[1], tint[2], 0, box[0], box[1], box[2], box[3], opaque ? 1 : 1 / Math.max(1, grow), 12 / small, 0, 0,
        ], reach, [input, first]),
        grow,
        passes: true,
      };
    }

    case 'lensFlare': {
      const x = box[0] + (w * num(p, 'centerX', 72)) / 100;
      const y = box[1] + (h * num(p, 'centerY', 28)) / 100;
      const unit = (size * Math.max(1, num(p, 'size', 100))) / 100;
      return {
        node: shaderNode('lensFlare', [
          x, y, 1 / unit, amount * 1.2, cx - x, cy - y, num(p, 'ghosts', 70) / 70, 0, tint[0], tint[1], tint[2], 0,
        ], 0, [input]),
      };
    }

    case 'anamorphicStreak': {
      // Half the length of a streak.
      const reach = (Math.max(w, h) * num(p, 'length', 45)) / 100;
      const step = reach / 8;
      const grow = opaque ? 0 : reach;
      // Softened first, or small lights break up into dots and large ones get hard bands.
      const bright = litArea(env, shaderNode('softBloomSource', [num(p, 'threshold', 70) / 100, 0, 0, 0], 0, [input]));
      const soft: FilterInput = { op: 'blur', sigma: small * 0.009, rect: opaque ? box : null, input: bright };
      const near = shaderNode('streakNear', [
        (ux * step) / 14, (uy * step) / 14, 0, 0,
      ], step / 2 + 2, [soft]);
      return {
        node: shaderNode('anamorphicStreak', [
          edge[0], edge[1], edge[2], edge[3], ux * step, uy * step, amount, 0, tint[0], tint[1], tint[2], 0,
          box[0], box[1], box[2], box[3], opaque ? 1 : 1 / Math.max(1, grow), 0, 0, 0,
        ], reach + 2, [input, near]),
        grow,
        passes: true,
      };
    }

    case 'starGlints': {
      const reach = (size * num(p, 'length', 32)) / 100;
      const step = reach / 6;
      const grow = opaque ? 0 : reach;
      const arms = [ux * step, uy * step, -uy * step, ux * step];
      const points = shaderNode('starPoints', [
        edge[0], edge[1], edge[2], edge[3], small * 0.03, num(p, 'threshold', 75) / 100, 0, 0,
      ], small * 0.03 + 2, [input]);
      const near = shaderNode('starNear', [
        arms[0]! / 8, arms[1]! / 8, arms[2]! / 8, arms[3]! / 8,
      ], step / 2 + 2, [points]);
      return {
        node: shaderNode('starGlints', [
          edge[0], edge[1], edge[2], edge[3], arms[0]!, arms[1]!, arms[2]!, arms[3]!, tint[0], tint[1], tint[2], amount * 3,
          box[0], box[1], box[2], box[3], opaque ? 1 : 1 / Math.max(1, grow), 0, 0, 0,
        ], reach + 2, [input, near]),
        grow,
        passes: true,
      };
    }

    case 'softBloom': {
      const sigma = Math.max(0.5, (num(p, 'size', 60) * k) / 1.6);
      const warmth = num(p, 'warmth', 20) / 100;
      const rect = opaque ? box : null;
      const bright = litArea(env, shaderNode('softBloomSource', [num(p, 'threshold', 30) / 100, 0, 0, 0], 0, [input]));
      const mid: FilterInput = { op: 'blur', sigma: Math.max(0.3, sigma * 0.22), rect, input: bright };
      const wide: FilterInput = { op: 'blur', sigma, rect, input: bright };
      return {
        node: shaderNode('softBloom', [
          amount * 1.15, 0, 0, 0, 1 + 0.22 * warmth, 1 - 0.02 * Math.abs(warmth), 1 - 0.38 * warmth, 0,
        ], 0, [input, wide, mid]),
        grow: sigma * 3,
        passes: true,
      };
    }

    case 'halation': {
      const sigma = Math.max(0.4, (num(p, 'size', 28) * k) / 1.6);
      const threshold = num(p, 'threshold', 60) / 100;
      const rect = opaque ? box : null;
      const bright = litArea(env, shaderNode('softBloomSource', [threshold, 0, 0, 0], 0, [input]));
      const tight: FilterInput = { op: 'blur', sigma: Math.max(0.3, sigma * 0.3), rect, input: bright };
      const wide: FilterInput = { op: 'blur', sigma, rect, input: bright };
      return {
        node: shaderNode('halation', [amount, threshold, 0, 0, tint[0], tint[1], tint[2], 0], 0, [input, wide, tight]),
        grow: sigma * 3,
        passes: true,
      };
    }

    case 'neonEdges': {
      const half = Math.max(0.6, (num(p, 'width', 4) * k) / 2);
      const glow = num(p, 'glow', 40);
      const sigma = Math.max(0.3, (glow * k) / 1.8);
      const across = 0.7071 / (2 * halfAlong(env, 0.7071, 0.7071));
      const lines = shaderNode('neonLines', [
        edge[0], edge[1], edge[2], edge[3], half, 0, 0, 0, tint[0], tint[1], tint[2], 0, tint2[0], tint2[1], tint2[2], 0,
        across, across, 0.5 - (cx + cy) * across, 0,
      ], half + 2, [input]);
      lines.bounds = opaque ? box : roomy(box, env.spread + half + 1 + 0.35 * small);
      const halo: FilterInput = { op: 'blur', sigma, rect: opaque ? box : null, input: lines };
      return {
        node: shaderNode('neonEdges', [
          amount, num(p, 'dark', 88) / 100, opaque ? 0 : 1, 2.6 * Math.min(1, glow / 8),
        ], 0, [input, halo, lines]),
        grow: half + sigma * 3 + 1,
        passes: true,
      };
    }

    case 'shineSweep': {
      const half = halfAlong(env, ux, uy);
      const width = Math.max(1, (size * num(p, 'width', 22)) / 100);
      const pause = num(p, 'pause', 35) / 100;
      // Starts and ends outside the picture; slightly faster in the middle.
      const t = Math.min(1, part(run * 0.55) / Math.max(0.05, 1 - pause));
      const eased = t + 0.35 * t * (1 - t) * (2 * t - 1);
      const from = half + width * 3.4;
      const at = ux * cx + uy * cy - from + 2 * from * eased;
      return { node: shaderNode('shineSweep', [ux, uy, at, 1 / width, tint[0], tint[1], tint[2], amount], 0, [input]) };
    }

    case 'spotlight': {
      const radius = Math.max(1, (size * num(p, 'size', 42)) / 100);
      const x = box[0] + (w * num(p, 'centerX', 50)) / 100 + w * 0.09 * swing(run * 0.17) * (run === 0 ? 0 : 1);
      const y = box[1] + (h * num(p, 'centerY', 58)) / 100 + h * 0.025 * swing(run * 0.34 + 0.2) * (run === 0 ? 0 : 1);
      const lx = box[0] + w * 0.5 + (x - cx) * 0.25 - w * 0.22;
      const ly = box[1] - h * 0.28;
      const dx = x - lx;
      const dy = y - ly;
      const d2 = Math.max(1, dx * dx + dy * dy);
      return {
        node: shaderNode('spotlight', [
          x, y, 1 / radius, amount, lx, ly, dx / d2, dy / d2, tint[0], tint[1], tint[2], 0,
        ], 0, [input]),
      };
    }

    case 'windowLight': {
      const unit = (size * 0.36 * num(p, 'size', 100)) / 100;
      const leaves = Math.min(1, num(p, 'speed', 1));
      return {
        node: shaderNode('windowLight', [
          cx, cy, ux, -uy, 1 / Math.max(1, unit), 0.012 + (0.3 * num(p, 'soft', 30)) / 100, amount * 0.72, amount * 0.85,
          tint[0], tint[1], tint[2], 0.7 * leaves,
          5 + 0.5 * swing(run * 0.11) + 0.12 * swing(run * 0.43), 5 + 0.4 * swing(run * 0.13 + 0.25) + 0.1 * swing(run * 0.51), 0, 0,
        ], 0, [input]),
      };
    }

    case 'rainbowLight': {
      const width = Math.max(0.02, num(p, 'width', 35) / 100);
      const reach = halfAlong(env, ux, uy) / size;
      const at = (num(p, 'position', 50) / 50 - 1) * (reach * 0.9);
      return {
        node: shaderNode('rainbowLight', [
          cx, cy, ux, uy, 1 / size, 1 / width, at, amount,
          4 + 1.5 * swing(run * 0.05), 4 + 1.5 * swing(run * 0.05 + 0.25), 0, 0,
        ], 0, [input]),
      };
    }

    case 'colorWash': {
      const extent = 2 * halfAlong(env, ux, uy);
      const sway = 0.14 * swing(run * 0.09);
      return {
        node: shaderNode('colorWash', [
          ux / extent, uy / extent, -(cx * ux + cy * uy) / extent + sway, amount,
          tint[0], tint[1], tint[2], 0.05 + (1.2 * num(p, 'soft', 60)) / 100, tint2[0], tint2[1], tint2[2], 0,
          1.6 / small, -(1.6 * cx) / small + 2 * swing(run * 0.04), -(1.6 * cy) / small + 2 * swing(run * 0.04 + 0.25), 0,
        ], 0, [input]),
      };
    }

    case 'bokehLights': {
      const cell = size * (0.12 + (0.55 * num(p, 'size', 45)) / 100);
      return {
        node: shaderNode('bokehLights', [
          cx, cy, 1 / cell, amount,
          7 + 64 * part((run * 0.05) / 64), 7 + 64 * part((run * 0.11) / 64), 20 + 64 * part((-run * 0.07) / 64), 20 + 64 * part((run * 0.13) / 64),
          tint[0], tint[1], tint[2], num(p, 'density', 55) / 100, tint2[0], tint2[1], tint2[2], 0,
          TAU * part(run * 0.23), TAU * part(run * 0.31), 0, 0,
        ], 0, [input]),
      };
    }

    case 'waterLight': {
      const cell = size * (0.06 + (0.5 * num(p, 'size', 40)) / 100);
      return {
        node: shaderNode('waterLight', [
          cx, cy, 1 / cell, amount, tint[0], tint[1], tint[2], num(p, 'tint', 45) / 100,
          TAU * part(run * 0.14), 1.5 * swing(run * 0.021), 1.5 * swing(run * 0.021 + 0.25), 0,
        ], 0, [input]),
      };
    }

    case 'aurora': {
      const base = box[3] - (h * (15 + 0.75 * num(p, 'position', 60))) / 100;
      return {
        node: shaderNode('aurora', [
          box[0], base, 1 / Math.max(1, w), 1 / Math.max(1, h * 0.75), tint[0], tint[1], tint[2], amount,
          tint2[0], tint2[1], tint2[2], (num(p, 'dark', 45) / 100) * amount,
          TAU * part(run * 0.027), TAU * part(-run * 0.019), TAU * part(run * 0.013), 10 + 6 * swing(run * 0.012),
          Math.max(0.6, w / Math.max(1, h)), 0, 0, 0,
        ], 0, [input]),
      };
    }

    case 'prism': {
      const distance = num(p, 'distance', 110) * k;
      const spread = num(p, 'spread', 60) / 100;
      const a = turn + TAU * part(run * 0.1);
      const x = Math.cos(a) * distance;
      const y = Math.sin(a) * distance;
      const apart = 0.02 + 0.36 * spread;
      const far = distance * (1 + apart);
      return {
        node: shaderNode('prism', [
          edge[0], edge[1], edge[2], edge[3], x, y, amount, opaque ? 0.42 : 0, 1 - apart, 1 + apart, 0, 0,
        ], far + 2, [input]),
        grow: far,
      };
    }

    case 'beatFlash': {
      const f = amount * beat(time, num(p, 'bpm', 120), num(p, 'decay', 45) / 100);
      return { node: shaderNode('beatFlash', [tint[0], tint[1], tint[2], f], 0, [input]) };
    }

    case 'clubStrobe': {
      const bpm = num(p, 'bpm', 128);
      const n = ticks(time, bpm / 60, 3);
      const c = [tint, tint2, parseColor(str(p, 'color3', '#18E0A0'))];
      const left = c[n]!;
      const right = c[(n + 1) % 3]!;
      const f = beat(time, bpm, 0.6);
      return {
        node: shaderNode('clubStrobe', [
          box[0], 1 / Math.max(1, w), f * amount, (num(p, 'dark', 75) / 100) * amount, left[0], left[1], left[2], 0, right[0], right[1], right[2], 0,
        ], 0, [input]),
      };
    }

    case 'discoBall': {
      const cell = size * (0.07 + (0.4 * num(p, 'size', 40)) / 100);
      return {
        node: shaderNode('discoBall', [
          cx, cy, 1 / cell, amount, 64 * part((run * 0.55) / 64), 64 * part((run * 0.8) / 64), num(p, 'colors', 75) / 100,
          (num(p, 'dark', 55) / 100) * amount,
        ], 0, [input]),
      };
    }

    case 'lightFlicker': {
      // Two uneven rhythms between random levels.
      const at = Math.max(0, run);
      const i = Math.floor(at);
      const f = at - i;
      const s = f * f * (3 - 2 * f);
      const fast = chance(i % 4093) * (1 - s) + chance((i + 1) % 4093) * s;
      const slowAt = at * 0.23;
      const j = Math.floor(slowAt);
      const slow = chance((j % 4093) + 0.5) * (1 - (slowAt - j)) + chance(((j + 1) % 4093) + 0.5) * (slowAt - j);
      const level = 1.2 - amount * (0.62 * fast + 0.25 * slow);
      const uneven = (num(p, 'uneven', 60) / 100) * amount;
      return {
        node: shaderNode('lightFlicker', [
          cx + w * 0.06 * (slow - 0.5), cy + h * 0.06 * (fast - 0.5), 2 / Math.max(1, w), 2 / Math.max(1, h),
          1 + (level - 1) * Math.min(1, amount * 3), uneven, 0, 0, 1.06, 0.8, 0.5, (num(p, 'warmth', 45) / 100) * Math.min(1, amount * 1.5),
        ], 0, [input]),
      };
    }

    case 'rgbPulse': {
      const f = beat(time, num(p, 'bpm', 120), num(p, 'decay', 55) / 100);
      const shift = num(p, 'amount', 50) * k * f;
      const punch = (num(p, 'zoom', 35) / 100) * f;
      const zoom = 1 + 0.16 * punch;
      const apart = 0.06 * punch;
      const far = farthest(box, cx, cy);
      return {
        node: shaderNode('rgbPulse', [
          edge[0], edge[1], edge[2], edge[3], ux * shift, uy * shift, apart, 0, cx, cy, 1 / zoom, 0.25 * punch,
        ], shift + far * (apart + 1 - 1 / zoom) + 2, [input]),
        grow: shift + far * (zoom * (1 + 1.2 * apart) - 1) + 1,
      };
    }
  }
}
