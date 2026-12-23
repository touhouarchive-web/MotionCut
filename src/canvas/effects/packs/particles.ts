import type { ParticlesEffect } from '@/engine/effects/particles';
import type { ResolvedEffect } from '@/engine/types';
import { parseColor } from '../../shaders/runtime';
import { bounded, farthest, num, radians, roomy, shaderNode, str, ticks } from '../nodes';
import type { EffectTraits, PackEnv, PackStep } from '../nodes';

const STEADY: EffectTraits = { keepsRect: true, moving: true };
/** So much arithmetic per pixel that the preview may do with fewer of them. */
const COSTLY: EffectTraits = { keepsRect: true, moving: true, heavy: true };
/** Can paint outside the picture. */
const AROUND: EffectTraits = { moving: true, heavy: true };

export const PARTICLES_TRAITS: Record<ParticlesEffect, EffectTraits> = {
  focusLines: STEADY,
  rushLines: STEADY,
  impactBurst: STEADY,
  electricOutline: AROUND,
  powerAura: AROUND,
  lightningStrike: COSTLY,
  twinkles: AROUND,
  glitter: COSTLY,
  confetti: COSTLY,
  fireworks: COSTLY,
  risingHearts: AROUND,
  petals: COSTLY,
  autumnLeaves: COSTLY,
  snowfall: COSTLY,
  rainfall: STEADY,
  rainOnGlass: COSTLY,
  fogDrift: COSTLY,
  smokeRise: COSTLY,
  cloudBank: COSTLY,
  fireWall: COSTLY,
  embers: COSTLY,
  fireflies: COSTLY,
  dustMotes: COSTLY,
  bubbles: STEADY,
  starFlight: COSTLY,
  shootingStars: COSTLY,
  glyphRain: STEADY,
  scanGrid: STEADY,
};

/** Drawn as a filter, because a step that reads its own pixel only is otherwise painted on the picture's rectangle alone. */
const OUTSIDE = { loose: true, passes: true } as const;

/** Cells after which a scroll starts over; cell numbers repeat every 128 and speeds are multiples of a quarter. */
const LOOP = 512;

function wrap(x: number, n: number): number {
  'worklet';
  return x - Math.floor(x / n) * n;
}

/** Raster px of one design px: the square root of the picture's area is 1440 of them. */
function unit(env: PackEnv): number {
  'worklet';
  return Math.max(1e-3, Math.sqrt(Math.max(1, env.w * env.h)) / 1440);
}

/** The colour picked as the parameter `key`, then its opacity. */
function tint(p: ResolvedEffect['params'], key: string, fallback: string): number[] {
  'worklet';
  const c = parseColor(str(p, key, fallback));
  return [c[0], c[1], c[2], c[3]];
}

/** Black for light colours, white for dark ones. */
function opposite(c: number[]): number[] {
  'worklet';
  return 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]! > 0.35 ? [0.03, 0.03, 0.05] : [1, 1, 1];
}

export function buildParticles(effect: ResolvedEffect, env: PackEnv): PackStep | null {
  'worklet';
  const p = effect.params;
  const { box, w, h, cx, cy, time } = env;
  const u = unit(env);
  const amount = num(p, 'amount', 50) / 100;
  if (amount <= 0) return null;
  const size = Math.max(0.05, num(p, 'size', 100) / 100);
  const pace = num(p, 'speed', 100) / 100;
  /** Particles grow with Size, and the room between them with them. */
  const s = u * size;
  const frame = [cx, cy, 1 / s, s];
  const color = tint(p, 'color', '#FFFFFF');
  const halfW = w / (2 * u);
  const halfH = h / (2 * u);
  // Falling and rising things move along the direction of the wind.
  const wind = radians(num(p, 'wind', 0));
  const a = radians(num(p, 'angle', 0));

  switch (effect.type as ParticlesEffect) {
    case 'focusLines': {
      const x = box[0] + (w * num(p, 'centerX', 50)) / 100;
      const y = box[1] + (h * num(p, 'centerY', 50)) / 100;
      const under = opposite(color);
      const uniforms = [x, y, 2 / w, 2 / h, amount, num(p, 'opening', 45) / 100, (num(p, 'width', 100) / 100) * 9 * u, ticks(time, 12) * 3 + 1];
      return {
        node: shaderNode('focusLines', uniforms.concat(color, under, [farthest(box, x, y)]), 0, [env.input]),
      };
    }
    case 'rushLines': {
      const across = Math.abs(Math.sin(a)) * halfW + Math.abs(Math.cos(a)) * halfH;
      return {
        node: shaderNode(
          'rushLines',
          [cx, cy, 1 / u, u, amount, wrap(time * pace * 5.5, LOOP), num(p, 'width', 100) / 100, 0]
            .concat(color, [Math.cos(a), Math.sin(a), num(p, 'clear', 60) / 100, across], opposite(color), [0]),
          0,
          [env.input],
        ),
      };
    }
    case 'impactBurst': {
      const x = box[0] + (w * num(p, 'centerX', 50)) / 100;
      const y = box[1] + (h * num(p, 'centerY', 50)) / 100;
      const rate = Math.max(0.05, num(p, 'rate', 1));
      const turns = Math.max(0, time) * rate;
      const round = Math.floor(turns + 0.001);
      // How far this burst is, 0..1. It takes 0.75 s, or less if the next one comes sooner.
      const f = (Math.max(0, turns - round) / rate) / Math.min(0.75, 1 / rate);
      if (f >= 1) return null;
      const open = 1 - Math.pow(1 - Math.min(1, f / 0.42), 3);
      const tear = Math.max(0, (f - 0.3) / 0.7);
      const full = Math.sqrt(w * h) * 0.46 * size;
      const outer = full * (0.30 + 0.70 * open + 0.12 * f);
      const hole = tear > 0 ? outer * 1.5 * tear * (2 - tear) : 0;
      return {
        node: shaderNode(
          'impactBurst',
          [x, y, u, 7 * u * Math.sqrt(size), outer, outer * 0.62, hole, (round % 991) * 5 + 2]
            .concat(color, [Math.max(3, Math.round(num(p, 'spikes', 18))), f > 0.8 ? (1 - f) / 0.2 : 1, 0, 0]),
          0,
          [env.input],
        ),
      };
    }
    case 'electricOutline': {
      const reach = num(p, 'reach', 22) * env.k;
      const wide = (num(p, 'width', 100) / 100) * 2.1 * u;
      const seed = ticks(time, 14 * pace, 499);
      const sigma = Math.max(0.8, reach * 0.7);
      const solid = env.opaque;
      const grow = reach * 3.5;
      const near = solid ? env.input : { op: 'blur' as const, sigma, rect: null, input: bounded(env.input, roomy(box, env.spread + 1)) };
      return {
        node: shaderNode(
          'electricOutline',
          [cx, cy, 1 / u, u, solid ? box[0] : 0, solid ? box[1] : 0, solid ? box[2] : 0, solid ? box[3] : 0,
            reach, wide, sigma, 0].concat(color, [seed * 7.3, amount, 0, 0]),
          solid ? 0 : sigma * 0.4 + 2,
          [env.input, near],
        ),
        passes: true,
        grow: solid ? 0 : grow,
      };
    }
    case 'powerAura': {
      const reach = Math.max(1, num(p, 'reach', 60) * env.k);
      const solid = env.opaque;
      const near = solid ? env.input : { op: 'blur' as const, sigma: reach * 0.36, rect: null, input: bounded(env.input, roomy(box, env.spread + 1)) };
      return {
        node: shaderNode(
          'powerAura',
          [cx, cy, 1 / reach, reach, solid ? box[0] : 0, solid ? box[1] : 0, solid ? box[2] : 0, solid ? box[3] : 0,
            amount * 1.2, wrap(time * pace * 1.5, 4096), wrap((time * pace) / 12, 1), 0].concat(color, tint(p, 'core', '#FFFFFF')),
          solid ? 0 : reach * 4.2 + 2,
          [env.input, near],
        ),
        passes: true,
        ...(solid ? null : { loose: true as const, grow: reach * 5 }),
      };
    }
    case 'lightningStrike': {
      const rate = Math.max(0.05, num(p, 'rate', 1.2));
      const turns = Math.max(0, time) * rate;
      const strike = Math.floor(turns + 0.001);
      const t = Math.max(0, turns - strike) / rate;
      // A strike flickers: bright, almost out, bright again, then it fades.
      const first = Math.exp(-t * 26);
      const second = t > 0.09 ? Math.exp(-(t - 0.09) * 9) * 0.85 : 0;
      const power = Math.max(first, second) * amount;
      if (power < 0.01) return null;
      return {
        node: shaderNode(
          'lightningStrike',
          [cx, cy, 1 / u, u, power, (power * num(p, 'flash', 60)) / 100, (strike * 13) % 1009, (num(p, 'width', 100) / 100) * 3.2]
            .concat(color, [halfW, halfH, num(p, 'branches', 65) / 100, 0]),
          0,
          [env.input],
        ),
      };
    }
    case 'twinkles': {
      const outside = num(p, 'outside', 0);
      const margin = 200 * s;
      return {
        node: shaderNode(
          'twinkles',
          frame.concat([amount, wrap((time * pace) / 9, 1), outside, 0], color, [box[0], box[1], box[2], box[3]], [Math.cos(a), Math.sin(a), margin, 0]),
          0,
          [env.input],
        ),
        grow: outside > 0 ? margin : 0,
        ...(outside > 0 ? OUTSIDE : null),
      };
    }
    case 'glitter':
      return {
        node: shaderNode(
          'glitter',
          frame.concat([amount, wrap((time * pace) / 9, 1), num(p, 'highlights', 0) / 100, num(p, 'rainbow', 25) / 100], color),
          0,
          [env.input],
        ),
      };
    case 'confetti':
      return {
        node: shaderNode(
          'confetti',
          frame.concat(
            [amount, wrap(time * pace * 1.5, LOOP), wrap((time * pace) / 10, 1), 0],
            tint(p, 'color1', '#FF3D7F'), tint(p, 'color2', '#FFC42E'), tint(p, 'color3', '#2FA8FF'), [1, 0, 0, 0],
          ),
          0,
          [env.input],
        ),
      };
    case 'fireworks':
      return {
        node: shaderNode(
          'fireworks',
          [cx, cy, 1 / u, u, amount, wrap(time * pace * 0.5, 192), 300 * size, num(p, 'mix', 80) / 100].concat(color, [halfW, halfH, 0, 0]),
          0,
          [env.input],
        ),
      };
    case 'risingHearts': {
      const outside = num(p, 'outside', 0);
      const margin = 170 * s;
      return {
        node: shaderNode(
          'risingHearts',
          frame.concat(
            [amount, wrap(time * pace * 0.75, LOOP), wrap((time * pace) / 14, 1), outside], color, [box[0], box[1], box[2], box[3]], [margin, 0, 0, 0],
          ),
          0,
          [env.input],
        ),
        grow: outside > 0 ? margin : 0,
        ...(outside > 0 ? OUTSIDE : null),
      };
    }
    case 'petals':
    case 'autumnLeaves':
      return {
        node: shaderNode(
          effect.type as 'petals' | 'autumnLeaves',
          frame.concat([amount, wrap(time * pace * 0.8, LOOP), wrap((time * pace) / 16, 1), 0], color, [Math.cos(-wind), Math.sin(-wind), 0, 0]),
          0,
          [env.input],
        ),
      };
    case 'snowfall':
      return {
        node: shaderNode(
          'snowfall',
          frame.concat([amount, num(p, 'softness', 55) / 100, wrap(time * pace * 1.1, LOOP), wrap((time * pace) / 16, 1)], color, [Math.cos(-wind), Math.sin(-wind), 0, 0]),
          0,
          [env.input],
        ),
      };
    case 'rainfall':
      return {
        node: shaderNode(
          'rainfall',
          frame.concat(
            [amount, wrap(time * pace * 5, LOOP), 0, 0],
            color, [Math.cos(-wind), Math.sin(-wind), num(p, 'splashes', 0) / 100, wrap((time * pace) / 7, 1)], [halfH / size, (halfH * 0.5) / size, 0, 0],
          ),
          0,
          [env.input],
        ),
      };
    case 'rainOnGlass': {
      const mist = num(p, 'mist', 60) / 100;
      const e = env.edge;
      const bend = (num(p, 'bend', 55) / 100) * 95 * u;
      const dull = mist > 0
        ? { op: 'blur' as const, sigma: Math.max(0.3, 9 * u), rect: env.opaque ? box : null, input: env.input }
        : env.input;
      return {
        node: shaderNode(
          'rainOnGlass',
          frame.concat([e[0], e[1], e[2], e[3]], [amount, bend, wrap(time * pace * 0.55, LOOP), wrap((time * pace) / 24, 1)], [mist, 0, 0, 0]),
          bend * 1.1 + 2,
          [env.input, dull],
        ),
        passes: true,
      };
    }
    case 'fogDrift':
      return {
        node: shaderNode(
          'fogDrift',
          frame.concat([amount * 1.25, wrap(time * pace * 0.1, 4096), wrap((time * pace) / 40, 1), num(p, 'height', 65) / 100], color,
            [Math.cos(a), Math.sin(a), halfH / size, 0]),
          0,
          [env.input],
        ),
      };
    case 'smokeRise':
      return {
        node: shaderNode(
          'smokeRise',
          frame.concat([amount * 1.25, wrap(time * pace * 0.4, 4096), wrap((time * pace) / 40, 1), num(p, 'height', 80) / 100], color,
            [Math.cos(-wind), Math.sin(-wind), halfH / size, 0]),
          0,
          [env.input],
        ),
      };
    case 'cloudBank':
      return {
        node: shaderNode(
          'cloudBank',
          frame.concat([amount, wrap(time * pace * 0.12, 4096), wrap((time * pace) / 40, 1), num(p, 'shade', 70) / 100], color, [Math.cos(a), Math.sin(a), 0, 0]),
          0,
          [env.input],
        ),
      };
    case 'fireWall':
      return {
        node: shaderNode(
          'fireWall',
          [cx, cy, 1 / u, u, (2 * halfH * num(p, 'height', 45)) / 100, wrap(time * pace * 1.9, 4096), wrap((time * pace) / 16, 1), amount]
            .concat(color, [halfH, size, 0, 0]),
          0,
          [env.input],
        ),
      };
    case 'embers':
      return {
        node: shaderNode(
          'embers',
          frame.concat([amount, wrap(time * pace * 1.5, LOOP), wrap((time * pace) / 14, 1), num(p, 'glow', 45) / 100], color,
            [Math.cos(wind), Math.sin(wind), halfH / size, 0]),
          0,
          [env.input],
        ),
      };
    case 'fireflies':
      return {
        node: shaderNode('fireflies', frame.concat([amount, wrap((time * pace) / 22, 1), num(p, 'glow', 60) / 60, 0], color), 0, [env.input]),
      };
    case 'dustMotes':
      return {
        node: shaderNode(
          'dustMotes',
          frame.concat([amount, wrap(time * pace * 0.45, LOOP), wrap((time * pace) / 36, 1), num(p, 'beams', 60) / 100], color,
            [Math.cos(a), Math.sin(a), (Math.sqrt(halfW * halfW + halfH * halfH) * 1.6) / size, 0]),
          0,
          [env.input],
        ),
      };
    case 'bubbles':
      return {
        node: shaderNode(
          'bubbles',
          frame.concat([amount, wrap(time * pace * 0.7, LOOP), wrap((time * pace) / 16, 1), num(p, 'rainbow', 60) / 100], color, [1, 0, 0, 0]),
          0,
          [env.input],
        ),
      };
    case 'starFlight': {
      const x = box[0] + (w * num(p, 'centerX', 50)) / 100;
      const y = box[1] + (h * num(p, 'centerY', 50)) / 100;
      return {
        node: shaderNode(
          'starFlight',
          [x, y, 1 / u, u, amount, wrap(time * pace * 0.3, 64), num(p, 'streaks', 40) / 100, farthest(box, x, y) / u].concat(color, [1.7, 0, 0, 0]),
          0,
          [env.input],
        ),
      };
    }
    case 'shootingStars':
      return {
        node: shaderNode(
          'shootingStars',
          [cx, cy, 1 / u, u, amount, wrap(time * pace * 0.4, 192), (num(p, 'length', 100) / 100) * 430, (num(p, 'width', 100) / 100) * 3.2]
            .concat(color, [halfW, halfH, num(p, 'angle', 35) / 360, 0]),
          0,
          [env.input],
        ),
      };
    case 'glyphRain':
      return {
        node: shaderNode(
          'glyphRain',
          frame.concat([amount, wrap(time * pace * 11, LOOP), wrap((time * pace) / 9, 1), num(p, 'darken', 45) / 100], color),
          0,
          [env.input],
        ),
      };
    case 'scanGrid': {
      const span = Math.abs(Math.sin(a)) * halfW + Math.abs(Math.cos(a)) * halfH;
      // The beam leaves the picture before it starts again at the top.
      const at = wrap(time * pace * 0.45 + 0.3, 1) * 1.4 - 0.08;
      return {
        node: shaderNode(
          'scanGrid',
          [cx, cy, 1 / u, u, amount, at, (num(p, 'size', 60) * env.k) / u, num(p, 'relief', 45) / 100].concat(color, [Math.cos(a), Math.sin(a), span, 0]),
          0,
          [env.input],
        ),
      };
    }
  }
}
