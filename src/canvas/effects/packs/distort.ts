import type { DistortEffect } from '@/engine/effects/distort';
import type { ResolvedEffect } from '@/engine/types';
import { parseColor } from '../../shaders/runtime';
import { farthest, num, radians, shaderNode, str, ticks } from '../nodes';
import type { EffectTraits, PackEnv, PackStep } from '../nodes';

export const DISTORT_TRAITS: Record<DistortEffect, EffectTraits> = {
  bulge: { keepsRect: true },
  twirl: { keepsRect: true },
  nudge: { keepsRect: true },
  stretch: { keepsRect: true },
  fisheye: { keepsRect: true },
  lensDistortion: { keepsRect: true },
  ripple: { keepsRect: true, moving: true },
  shockwave: { keepsRect: true },
  turbulence: { keepsRect: true, moving: true },
  liquid: { keepsRect: true, moving: true },
  heatHaze: { keepsRect: true, moving: true },
  lineBoil: { keepsRect: true, moving: true },
  zigzag: { keepsRect: true, moving: true },
  sway: { keepsRect: true, moving: true },
  flag: { moving: true },
  bend: {},
  cornerPin: {},
  glassTiles: { keepsRect: true, jumps: true },
  ribbedGlass: { keepsRect: true, heavy: true, jumps: true },
  glassBall: { keepsRect: true, jumps: true },
  globe: { moving: true, jumps: true },
  tinyPlanet: { keepsRect: true, jumps: true },
  tunnel: { keepsRect: true, moving: true, jumps: true },
  blackHole: { keepsRect: true, moving: true, jumps: true },
  slices: { keepsRect: true, moving: true, jumps: true },
  pixelStretch: { keepsRect: true },
  paperFold: { keepsRect: true, jumps: true },
  pageCurl: { jumps: true },
  shatter: { heavy: true, jumps: true },
  melt: {},
  waterMirror: { keepsRect: true, moving: true, jumps: true },
};

const TAU = Math.PI * 2;

/** Whole rounds don't matter, and small numbers keep their digits on the GPU. */
function fraction(turns: number): number {
  'worklet';
  return turns - Math.floor(turns);
}

function clamp(v: number, min: number, max: number): number {
  'worklet';
  return Math.min(max, Math.max(min, v));
}

/** Half the longer side: 100 % of a radius reaches across the picture. */
function halfLong(env: PackEnv): number {
  'worklet';
  return Math.max(env.w, env.h) / 2;
}

function diagonal(env: PackEnv): number {
  'worklet';
  return Math.sqrt(env.w * env.w + env.h * env.h);
}

/** Length of the picture along a direction. */
function extent(env: PackEnv, ux: number, uy: number): number {
  'worklet';
  return Math.abs(env.w * ux) + Math.abs(env.h * uy);
}

/** What the size of a ball in the picture goes by. In a line of text it may be taller than the text. */
function roundSize(env: PackEnv): number {
  'worklet';
  const short = Math.min(env.w, env.h);
  return env.opaque ? short : Math.max(short, 0.55 * Math.max(env.w, env.h));
}

/** How far a disc sticks out of the picture. */
function overhang(env: PackEnv, x: number, y: number, r: number): number {
  'worklet';
  return Math.max(0, env.box[0] - x + r, x + r - env.box[2], env.box[1] - y + r, y + r - env.box[3]);
}

/**
 * Rows of the matrix that takes a pixel to its place in the picture, for a
 * picture whose corners (top left, then clockwise) are at `c`; null if they
 * span no area.
 */
function pinMatrix(box: PackEnv['box'], c: number[]): number[] | null {
  'worklet';
  const [x0, y0, x1, y1, x2, y2, x3, y3] = c as [number, number, number, number, number, number, number, number];
  // From the unit square to the four corners.
  const dx1 = x1 - x2;
  const dx2 = x3 - x2;
  const dy1 = y1 - y2;
  const dy2 = y3 - y2;
  const sx = x0 - x1 + x2 - x3;
  const sy = y0 - y1 + y2 - y3;
  const det = dx1 * dy2 - dx2 * dy1;
  const size = Math.abs(dx1) + Math.abs(dx2) + Math.abs(dy1) + Math.abs(dy2) + 1;
  if (Math.abs(det) < 1e-5 * size * size) return null;
  const g = (sx * dy2 - dx2 * sy) / det;
  const h = (dx1 * sy - sx * dy1) / det;
  const a = x1 - x0 + g * x1;
  const b = x3 - x0 + h * x3;
  const d = y1 - y0 + g * y1;
  const e = y3 - y0 + h * y3;
  // And back: the adjugate, scaled so that the sign tells what is in front of the viewer.
  const m = [
    e - y0 * h, x0 * h - b, b * y0 - x0 * e,
    y0 * g - d, a - x0 * g, x0 * d - a * y0,
    d * h - e * g, b * g - a * h, a * e - b * d,
  ];
  const whole = a * (e - y0 * h) - b * (d - y0 * g) + x0 * (d * h - e * g);
  if (Math.abs(whole) < 1e-5 * size * size) return null;
  for (let i = 0; i < 9; i++) m[i] = m[i]! / whole;
  const w = box[2] - box[0];
  const height = box[3] - box[1];
  const out: number[] = [];
  for (let i = 0; i < 3; i++) out.push(m[i]! * w + m[6 + i]! * box[0]);
  out.push(0);
  for (let i = 0; i < 3; i++) out.push(m[3 + i]! * height + m[6 + i]! * box[1]);
  out.push(0, m[6]!, m[7]!, m[8]!, 0);
  return out;
}

/** The end of an effect that takes the picture apart: a matrix of zeros draws nothing. */
function gone(env: PackEnv): PackStep {
  'worklet';
  return {
    node: shaderNode('cornerPin', [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], 0, [env.input]),
    loose: true,
    holes: true,
    passes: true,
  };
}

export function buildDistort(effect: ResolvedEffect, env: PackEnv): PackStep | null {
  'worklet';
  const p = effect.params;
  const { k, box, w, h, cx, cy, edge, opaque, time } = env;
  const [e0, e1, e2, e3] = edge;
  const x = box[0] + (w * num(p, 'centerX', 50)) / 100;
  const y = box[1] + (h * num(p, 'centerY', 50)) / 100;
  /** Nothing is ever read from farther away than this. */
  const across = diagonal(env) + env.spread;

  switch (effect.type as DistortEffect) {
    case 'bulge': {
      const amount = clamp(num(p, 'amount', 0) / 100, -1, 1);
      const r = (halfLong(env) * num(p, 'radius', 80)) / 100;
      if (Math.abs(amount) < 0.002 || r < 1) return null;
      const a = amount > 0 ? amount * 0.78 : amount * 1.2;
      const far = Math.abs(a) * r * 0.29;
      return { node: shaderNode('bulge', [e0, e1, e2, e3, x, y, r, a], far + 2, [env.input]), grow: far };
    }
    case 'twirl': {
      const a = radians(num(p, 'angle', 0));
      const r = (halfLong(env) * num(p, 'radius', 90)) / 100;
      if (Math.abs(a) < 0.002 || r < 1) return null;
      return {
        node: shaderNode('twirl', [e0, e1, e2, e3, x, y, r, a], Math.min(across, r * Math.min(2, Math.abs(a))) + 2, [env.input]),
        grow: Math.min(r * Math.abs(a), overhang(env, x, y, r)),
      };
    }
    case 'nudge': {
      const r = (halfLong(env) * num(p, 'radius', 60)) / 100;
      let mx = num(p, 'moveX', 0) / 100;
      let my = num(p, 'moveY', 0) / 100;
      const long = Math.sqrt(mx * mx + my * my);
      if (long < 0.002 || r < 1) return null;
      // Any farther, and the picture would fold over itself.
      const far = 0.6 * r * Math.min(1, 1 / long);
      mx *= far;
      my *= far;
      return {
        node: shaderNode('nudge', [e0, e1, e2, e3, x + mx, y + my, r, 0, mx, my, 0, 0], long * far + 2, [env.input]),
        grow: long * far,
      };
    }
    case 'stretch': {
      const amount = clamp(num(p, 'amount', 0) / 100, -1, 1);
      if (Math.abs(amount) < 0.002) return null;
      const a = amount > 0 ? amount * 0.8 : amount * 0.4;
      const upright = clamp(num(p, 'vertical', 0), 0, 1) >= 0.5;
      const at = clamp(num(p, 'position', 50) / 100, 0, 1);
      const long = upright ? h : w;
      return {
        node: shaderNode(
          'stretch',
          [e0, e1, e2, e3, upright ? 0 : 1, upright ? 1 : 0, a, 0,
            upright ? cx : box[0] + w * at, upright ? box[1] + h * at : cy, long * at, long * (1 - at)],
          Math.abs(a) * long * 0.39 + 2,
          [env.input],
        ),
      };
    }
    case 'fisheye': {
      const amount = clamp(num(p, 'amount', 0) / 100, 0, 1);
      const zoom = Math.max(0.1, num(p, 'zoom', 100) / 100);
      const round = clamp(num(p, 'round', 0) / 100, 0, 1);
      const rim = clamp(num(p, 'rim', 0) / 100, 0, 1);
      if (amount < 0.002 && Math.abs(zoom - 1) < 0.002 && round < 0.002 && rim < 0.002) return null;
      const field = 0.05 + amount * 1.17;
      const half = diagonal(env) / 2;
      const circle = half + (Math.min(w, h) * 0.49 - half) * round;
      return {
        node: shaderNode(
          'fisheye',
          [e0, e1, e2, e3, cx, cy, 1 / circle, field, half / Math.tan(field) / zoom, rim, round, 0],
          across,
          [env.input],
        ),
        grow: zoom > 1 ? halfLong(env) * (zoom - 1) : 0,
      };
    }
    case 'lensDistortion': {
      const amount = clamp(num(p, 'amount', 0) / 100, -1, 1);
      const fringe = clamp(num(p, 'fringe', 0) / 100, 0, 1);
      const zoom = Math.max(0.1, num(p, 'zoom', 100) / 100);
      if (Math.abs(amount) < 0.002 && fringe < 0.002 && Math.abs(zoom - 1) < 0.002) return null;
      const bent = amount > 0 ? amount * 0.9 : amount * 0.3;
      // A barrel pulls the corners in: enlarge the picture until they are back in place.
      const scale = 1 / (zoom * (1 + Math.max(0, bent)));
      const half = diagonal(env) / 2;
      const far = half * Math.max(Math.abs(scale - 1), Math.abs(scale * (1 + bent) - 1), Math.abs(bent));
      return {
        node: shaderNode(
          'lensDistortion',
          [e0, e1, e2, e3, cx, cy, 1 / half, bent, scale, fringe * 0.07, 0, 0],
          Math.min(across, far + half * 0.08) + 2,
          [env.input],
        ),
        grow: far + half * 0.08 * fringe,
      };
    }
    case 'ripple': {
      const amount = clamp(num(p, 'amount', 0) / 100, 0, 1);
      if (amount < 0.002) return null;
      const size = Math.max(4, num(p, 'size', 130)) * k;
      const high = size * 0.2 * amount;
      const fade = num(p, 'fade', 0) / 100;
      return {
        node: shaderNode(
          'ripple',
          [e0, e1, e2, e3, x, y, high, TAU / size, fraction(time * num(p, 'speed', 1)) * TAU, (fade * fade * 3.5) / halfLong(env),
            (num(p, 'light', 0) / 100) * Math.sqrt(amount), 0],
          high * 1.5 + 2,
          [env.input],
        ),
        grow: high,
      };
    }
    case 'shockwave': {
      const amount = clamp(num(p, 'amount', 0) / 100, 0, 1);
      const progress = clamp(num(p, 'progress', 0) / 100, 0, 1);
      if (amount < 0.002 || progress <= 0.001 || progress >= 0.999) return null;
      const wide = Math.max(2, (halfLong(env) * num(p, 'width', 35)) / 100 * 0.8);
      const r = (farthest(box, x, y) + wide) * progress;
      // It starts small and has lost its force when it leaves the picture.
      const force = amount * Math.min(1, progress * 6) * (1 - progress * progress);
      const push = wide * 0.75 * force;
      return {
        node: shaderNode(
          'shockwave',
          [e0, e1, e2, e3, x, y, r, 1 / wide, push, (num(p, 'fringe', 0) / 100) * 0.3, Math.min(1, force * 1.4), 0],
          push * 1.35 + 2,
          [env.input],
        ),
        grow: push * 1.3,
      };
    }
    case 'turbulence': {
      const amount = clamp(num(p, 'amount', 0) / 100, 0, 1);
      if (amount < 0.002) return null;
      const size = Math.max(4, num(p, 'size', 240)) * k;
      const detail = clamp(num(p, 'detail', 0) / 100, 0, 1);
      const seed = num(p, 'seed', 0);
      const a = size * 0.85 * amount;
      const far = a * 0.72 * (1 + 0.55 * detail + 0.28 * detail * detail);
      return {
        node: shaderNode(
          'turbulence',
          [e0, e1, e2, e3, cx, cy, 1 / size, a, fraction((time * num(p, 'speed', 1)) / 16), detail, 31.4 + seed * 1.37, 7.9 + seed * 0.71],
          far + 2,
          [env.input],
        ),
        grow: far,
      };
    }
    case 'lineBoil': {
      const amount = clamp(num(p, 'amount', 0) / 100, 0, 1);
      if (amount < 0.002) return null;
      const size = Math.max(3, num(p, 'size', 60)) * k;
      const a = size * 0.5 * amount;
      const seed = ticks(time, Math.max(1, num(p, 'rate', 8)));
      return {
        node: shaderNode(
          'lineBoil',
          [e0, e1, e2, e3, cx, cy, 1 / size, a, (seed * 23.37) % 64, (seed * 41.83) % 64, 0, 0],
          a * 0.75 + 2,
          [env.input],
        ),
        grow: a * 0.72,
      };
    }
    case 'heatHaze': {
      const amount = clamp(num(p, 'amount', 0) / 100, 0, 1);
      if (amount < 0.002) return null;
      const size = Math.max(4, num(p, 'size', 70)) * k;
      const a = size * 0.36 * amount;
      const high = num(p, 'height', 100);
      const rise = fraction((time * num(p, 'speed', 1)) / 64);
      return {
        node: shaderNode(
          'heatHaze',
          [e0, e1, e2, e3, cx, box[3], 1 / size, a, rise * 64, fraction(rise * 2) * 64, fraction((time * num(p, 'speed', 1)) / 12),
            high >= 100 ? 0 : 0.65 / Math.max(1, (h * high) / 100)],
          a * 1.4 + 2,
          [env.input],
        ),
        grow: a * 1.1,
      };
    }
    case 'liquid': {
      const amount = clamp(num(p, 'amount', 0) / 100, 0, 1);
      if (amount < 0.002) return null;
      const size = Math.max(8, num(p, 'size', 480)) * k;
      const strength = amount * 1.05;
      const far = (size / TAU) * strength * 2.4;
      return {
        node: shaderNode(
          'liquid',
          [e0, e1, e2, e3, cx, cy, TAU / size, strength, fraction((time * num(p, 'speed', 1)) / 8) * TAU, num(p, 'light', 0) / 100, 0, 0],
          far + 2,
          [env.input],
        ),
        grow: far,
      };
    }
    case 'zigzag': {
      const amount = clamp(num(p, 'amount', 0) / 100, 0, 1);
      if (amount < 0.002) return null;
      const size = Math.max(4, num(p, 'size', 130)) * k;
      const a = radians(num(p, 'angle', 0));
      const high = size * 0.5 * amount;
      return {
        node: shaderNode(
          'zigzag',
          [e0, e1, e2, e3, Math.cos(a), Math.sin(a), high, 1 / size, cx, cy, fraction(time * num(p, 'speed', 0)), 0],
          high + 2,
          [env.input],
        ),
        grow: high,
      };
    }
    case 'sway': {
      const amount = clamp(num(p, 'amount', 0) / 100, 0, 1);
      if (amount < 0.002) return null;
      const top = num(p, 'top', 0) >= 0.5;
      const high = Math.min(h * 0.55, halfLong(env) * 0.5) * amount;
      return {
        node: shaderNode(
          'sway',
          [e0, e1, e2, e3, top ? box[1] : box[3], (top ? 1 : -1) / Math.max(1, h), high, clamp(num(p, 'soft', 60) / 100, 0, 1),
            fraction(time * num(p, 'speed', 0.5)) * TAU, 0, 0, 0],
          high * 1.5 + 2,
          [env.input],
        ),
        grow: high * 1.3,
      };
    }
    case 'flag': {
      const amount = clamp(num(p, 'amount', 0) / 100, 0, 1);
      if (amount < 0.002) return null;
      const size = Math.max(4, (Math.max(w, h) * num(p, 'size', 55)) / 100);
      const high = Math.min(size * 0.16, h * 0.4) * amount;
      const free = num(p, 'edges', 0) >= 0.5;
      const step: PackStep = {
        node: shaderNode(
          'flag',
          [e0, e1, e2, e3, box[0], 1 / Math.max(1, w), TAU / size, high, fraction(time * num(p, 'speed', 1)) * TAU,
            (num(p, 'light', 0) / 100) * Math.min(1, 0.35 + amount), clamp(num(p, 'hold', 0) / 100, 0, 1), free ? 1 : 0, cx, cy, 0, 0],
          high * 1.5 + 2,
          [env.input],
        ),
        grow: high * 1.4,
      };
      if (free) {
        step.loose = true;
        step.passes = true;
      }
      return step;
    }
    case 'bend': {
      const amount = radians(clamp(num(p, 'amount', 0), -360, 360));
      if (Math.abs(amount) < 0.002) return null;
      const a = radians(num(p, 'direction', 0));
      const ux = Math.cos(a);
      const uy = Math.sin(a);
      const long = extent(env, ux, uy);
      const thick = extent(env, -uy, ux);
      const size = Math.abs(amount);
      const r = long / size;
      // Height of the arc; half of it is given back, so that the picture stays where it was.
      const high = r * (1 - Math.cos(size / 2));
      const half = r + thick / 2;
      const side = half * Math.sin(Math.min(size, Math.PI) / 2);
      const up = high / 2 + thick / 2;
      const grow = Math.max(0, Math.max(side, up) - Math.min(w, h) / 2) + 2;
      return {
        node: shaderNode(
          'bend',
          [e0, e1, e2, e3, cx, cy, amount > 0 ? r : -r, high / 2, ux, uy, long / 2, 0],
          Math.min(across + grow, long + thick) + 2,
          [env.input],
        ),
        grow,
        loose: true,
        passes: true,
      };
    }
    case 'cornerPin': {
      const corners: number[] = [];
      const names = ['topLeft', 'topRight', 'bottomRight', 'bottomLeft'];
      let moved = 0;
      let grow = 0;
      for (let i = 0; i < 4; i++) {
        const homeX = i === 1 || i === 2 ? 100 : 0;
        const homeY = i > 1 ? 100 : 0;
        const px = num(p, `${names[i]!}X`, homeX);
        const py = num(p, `${names[i]!}Y`, homeY);
        moved = Math.max(moved, Math.abs(px - homeX), Math.abs(py - homeY));
        grow = Math.max(grow, (Math.max(-px, px - 100) * w) / 100, (Math.max(-py, py - 100) * h) / 100);
        corners.push(box[0] + (px * w) / 100, box[1] + (py * h) / 100);
      }
      if (moved < 0.01) return null;
      // Squashed flat: nothing is left to see, which a row of zeros draws.
      const m = pinMatrix(box, corners) ?? [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
      return {
        node: shaderNode('cornerPin', [e0, e1, e2, e3, ...m], (moved / 100) * across + 2, [env.input]),
        grow: Math.max(0, grow) + 1,
        loose: true,
        passes: true,
      };
    }
    case 'glassTiles': {
      const amount = clamp(num(p, 'amount', 0) / 100, 0, 1);
      const light = clamp(num(p, 'light', 0) / 100, 0, 1);
      if (amount < 0.002 && light < 0.002) return null;
      const size = Math.max(6, num(p, 'size', 180)) * k;
      const a = radians(num(p, 'angle', 0));
      return {
        node: shaderNode(
          'glassTiles',
          [e0, e1, e2, e3, cx, cy, size, amount, Math.cos(a), Math.sin(a), clamp(num(p, 'bevel', 45) / 100, 0.02, 1), light],
          size * amount * 1.1 + 6,
          [env.input],
        ),
        grow: size * amount * 0.9,
      };
    }
    case 'ribbedGlass': {
      const amount = clamp(num(p, 'amount', 0) / 100, 0, 1);
      const light = clamp(num(p, 'light', 0) / 100, 0, 1);
      const soft = clamp(num(p, 'soft', 0) / 100, 0, 1) * 0.55 * Math.min(w, h);
      const covered = clamp(num(p, 'width', 100) / 100, 0, 1);
      if (covered < 0.001 || (amount < 0.002 && light < 0.002 && soft < 0.5)) return null;
      const size = Math.max(3, num(p, 'size', 72)) * k;
      const a = radians(num(p, 'angle', 0));
      const ux = Math.cos(a);
      const uy = Math.sin(a);
      const long = extent(env, ux, uy);
      // The ribs belong to the glass and move with it.
      const at = (num(p, 'position', 50) / 100 - 0.5) * long;
      const wide = 1 + amount * 5;
      const across = size * (wide - 1) * 0.5;
      // The light on the ends of the glass goes out while they leave the picture. Room for what the glass spreads.
      const spill = opaque ? 0 : across + env.spread;
      const reach = (covered * long) / 2 + spill * covered;
      const free = long / 2 + Math.abs(at) - (covered * long) / 2;
      let along: PackEnv['input'] = env.input;
      if (soft >= 0.5) {
        const sx = (-uy * soft) / 16;
        const sy = (ux * soft) / 16;
        // Sixteen samples of sixteen: smooth however long it is.
        if (soft > 24) along = shaderNode('directionalBlur', [e0, e1, e2, e3, sx / 16, sy / 16, 0, 0], soft / 16 + 1, [along]);
        along = shaderNode('directionalBlur', [e0, e1, e2, e3, sx, sy, 0, 0], soft / 2 + 1, [along]);
      }
      return {
        node: shaderNode(
          'ribbedGlass',
          [e0, e1, e2, e3, cx + ux * at, cy + uy * at, size, wide, ux, uy, light, Math.min(1, amount * 3),
            reach, light * clamp(free / (6 * k), 0, 1), k, Math.min(size * 0.5, soft * 0.12)],
          across + size * 0.5 + 4,
          [env.input, along],
        ),
        grow: Math.sqrt(across * across + (soft * soft) / 4) + 1,
        passes: true,
      };
    }
    case 'glassBall': {
      const amount = clamp(num(p, 'amount', 0) / 100, 0, 1);
      const light = clamp(num(p, 'light', 0) / 100, 0, 1);
      const r = (roundSize(env) * num(p, 'radius', 60)) / 200;
      if (r < 1 || (amount < 0.002 && light < 0.002)) return null;
      return {
        node: shaderNode('glassBall', [e0, e1, e2, e3, x, y, r, amount, light, 0, 0, 0], r * amount * 0.6 + 12, [env.input]),
        grow: overhang(env, x, y, r),
      };
    }
    case 'globe': {
      const size = num(p, 'size', 95) / 100;
      const r = Math.max(2, opaque ? Math.min(w, h) / 2 : Math.max(Math.min(w, h) / 2, w / Math.PI)) * Math.max(0.05, size);
      const tilt = radians(num(p, 'tilt', 0));
      const turn = num(p, 'turn', 0) / 360 + time * num(p, 'speed', 0);
      return {
        node: shaderNode(
          'globe',
          [box[0], box[1], box[2], box[3], cx, cy, 1 / r, clamp(num(p, 'light', 0) / 100, 0, 1),
            Math.cos(tilt), Math.sin(tilt), -fraction(turn) * 2, opaque ? 1 : 0,
            w / Math.PI, opaque ? h / Math.PI : w / Math.PI, 0, 0],
          across,
          [env.input],
        ),
        grow: Math.max(0, r - Math.min(w, h) / 2) + 1,
        loose: true,
        holes: true,
        passes: true,
      };
    }
    case 'tinyPlanet': {
      const amount = clamp(num(p, 'amount', 0) / 100, 0, 1);
      if (amount < 0.002) return null;
      const mirror = opaque && num(p, 'mirror', 1) >= 0.5;
      const zoom = Math.max(0.05, num(p, 'zoom', 100) / 100);
      const half = diagonal(env) / 2;
      // A line of text becomes a ring with letters of the usual shape, a logo a ring with a small hole.
      const hole = opaque ? 0 : Math.max(w / TAU - h / 2, 0.1 * Math.min(w, h)) * zoom;
      const rim = opaque ? half : Math.min(hole + h * zoom, halfLong(env) * zoom);
      // Round like a planet for a solid picture; as good as straight upwards for a cut-out.
      const f = opaque ? 0.42 * half * zoom : rim * 20;
      const up = h / (Math.atan(rim / f) - Math.atan(hole / f));
      const ease = amount * amount * (3 - 2 * amount);
      return {
        node: shaderNode(
          'tinyPlanet',
          [box[0], box[1], box[2], box[3], cx, cy, 1 / f, ease,
            fraction(num(p, 'turn', 0) / 360) * TAU, mirror ? w / Math.PI : w / TAU, mirror ? 1 : 0, up,
            num(p, 'inside', 0) >= 0.5 ? 1 : 0, opaque ? 0 : 1, up * Math.atan(hole / f), 0],
          across,
          [env.input],
        ),
        grow: Math.max(0, rim - Math.min(w, h) / 2),
      };
    }
    case 'tunnel': {
      const repeats = Math.max(1, Math.round(num(p, 'repeats', 2)));
      // Mirrored pairs side by side, so that the walls close without a seam.
      const perRadian = (repeats * 2 * w) / TAU;
      return {
        node: shaderNode(
          'tunnel',
          [box[0], box[1], box[2], box[3], x, y, 2 / Math.max(1, Math.min(w, h)), perRadian,
            fraction(time * num(p, 'speed', 0.5) * 0.5) * 2 * h, num(p, 'twist', 1), clamp(num(p, 'depth', 60) / 100, 0, 1),
            12 / Math.max(1, Math.min(w, h)), opaque ? 0 : halfLong(env), 0, 0, 0],
          across,
          [env.input],
        ),
        grow: opaque ? 0 : overhang(env, x, y, halfLong(env)),
      };
    }
    case 'blackHole': {
      const r = (roundSize(env) * num(p, 'size', 32)) / 200;
      if (r < 0.5) return null;
      const c = parseColor(str(p, 'color', '#FFB066'));
      const pull = clamp(num(p, 'pull', 60) / 100, 0, 1) * 2.4;
      const spin = clamp(num(p, 'spin', 0) / 100, -1, 1) * 1.6;
      return {
        node: shaderNode(
          'blackHole',
          [e0, e1, e2, e3, x, y, r, pull, spin, clamp(num(p, 'light', 0) / 100, 0, 1), fraction(time * 0.4) * TAU * (spin < 0 ? -1 : 1), 0,
            c[0], c[1], c[2], 0],
          Math.min(across, r * (pull * 1.6 + 2) * 2) + 2,
          [env.input],
        ),
        grow: r * pull,
      };
    }
    case 'slices': {
      const amount = clamp(num(p, 'amount', 0) / 100, 0, 1);
      if (amount < 0.002) return null;
      const a = radians(num(p, 'angle', 0));
      const ux = Math.cos(a);
      const uy = Math.sin(a);
      const count = Math.max(1, num(p, 'count', 9));
      const shift = extent(env, ux, uy) * 0.5 * amount;
      return {
        node: shaderNode(
          'slices',
          [e0, e1, e2, e3, cx, cy, count / Math.max(1, extent(env, -uy, ux)), shift, ux, uy, fraction(time * num(p, 'speed', 0)),
            num(p, 'stagger', 0) / 200, clamp(num(p, 'random', 0) / 100, 0, 1), count, 0, 0],
          shift + 2,
          [env.input],
        ),
        grow: shift,
      };
    }
    case 'pixelStretch': {
      const a = radians(num(p, 'angle', 0));
      const ux = Math.cos(a);
      const uy = Math.sin(a);
      const long = extent(env, ux, uy);
      const length = (long * num(p, 'length', 0)) / 100;
      if (length < 0.5) return null;
      const at = (num(p, 'position', 50) / 100 - 0.5) * long;
      const drift = (num(p, 'drift', 0) / 100) * extent(env, -uy, ux) * Math.min(1, length / (0.25 * long));
      const far = Math.sqrt(length * length + drift * drift);
      return {
        node: shaderNode('pixelStretch', [e0, e1, e2, e3, cx + ux * at, cy + uy * at, ux, uy, length, drift, 0, 0], far + 2, [env.input]),
        grow: far,
      };
    }
    case 'paperFold': {
      const amount = clamp(num(p, 'amount', 0) / 100, 0, 1);
      if (amount < 0.002) return null;
      const a = radians(num(p, 'angle', 0));
      const ux = Math.cos(a);
      const uy = Math.sin(a);
      const strips = Math.max(1, num(p, 'count', 6)) * 2;
      const wide = extent(env, ux, uy) / strips;
      const deep = amount * 0.34;
      return {
        node: shaderNode(
          'paperFold',
          [e0, e1, e2, e3, cx, cy, 1 / wide, deep, ux, uy, (num(p, 'light', 0) / 100) * Math.min(1, amount * 3), strips / 2],
          deep * across * 0.5 + wide * 0.3 + 2,
          [env.input],
        ),
        grow: extent(env, -uy, ux) * 0.5 * (1 / (1 - deep) - 1),
      };
    }
    case 'pageCurl': {
      const progress = clamp(num(p, 'progress', 0) / 100, 0, 1);
      if (progress < 0.001) return null;
      if (progress > 0.999) return gone(env);
      const a = radians(num(p, 'angle', 215)) + Math.PI;
      const ux = Math.cos(a);
      const uy = Math.sin(a);
      const long = extent(env, ux, uy);
      const r = Math.max(2, (Math.min(w, h) * num(p, 'radius', 30)) / 200);
      // From just past the corner to where even the turned part has left the picture.
      const at = long / 2 - progress * (long + r * 1.2);
      const c = parseColor(str(p, 'color', '#F4F1EA'));
      const light = clamp(num(p, 'light', 0) / 100, 0, 1);
      return {
        node: shaderNode(
          'pageCurl',
          [box[0], box[1], box[2], box[3], cx + ux * at, cy + uy * at, ux, uy, r, light, opaque ? 1 : 0, light * Math.min(1, (1 - progress) * 6),
            c[0], c[1], c[2], 0],
          Math.min(2 * long, 2 * progress * (long + 3 * r) + Math.PI * r) + 2,
          [env.input],
        ),
        grow: Math.min(long, progress * long + 2 * r),
        loose: true,
        holes: true,
        passes: true,
      };
    }
    case 'shatter': {
      const progress = clamp(num(p, 'progress', 0) / 100, 0, 1);
      if (progress < 0.001) return null;
      if (progress > 0.999) return gone(env);
      const size = Math.max(8, num(p, 'size', 190)) * k;
      const spread = clamp(num(p, 'spread', 0) / 100, 0, 1);
      const spin = clamp(num(p, 'spin', 0) / 100, 0, 1);
      const ease = progress * progress;
      const burst = 1 + (0.3 * progress + 2.2 * ease) * spread;
      const small = Math.max(0.01, 1 - ease * ease * progress);
      const fall = (num(p, 'fall', 0) / 100) * h * 1.5 * ease;
      const grow = halfLong(env) * (burst - 1) + Math.abs(fall) + size;
      return {
        node: shaderNode(
          'shatter',
          [e0, e1, e2, e3, x, y, 1 / size, burst, 0, fall, 0.6 * Math.min(1, progress * 1.2) * Math.min(1, spread * 2), spin * progress * 4.6,
            small, 0.6 * k * Math.min(1, progress * 12), Math.min(1, progress * 5), 0],
          Math.min(across * 1.5, grow) + size + 2,
          [env.input],
        ),
        grow,
        loose: true,
        holes: true,
        passes: true,
      };
    }
    case 'melt': {
      const progress = clamp(num(p, 'progress', 0) / 100, 0, 1);
      if (progress < 0.001) return null;
      const size = Math.max(3, num(p, 'size', 70)) * k;
      const run = clamp(num(p, 'slide', 0) / 100, 0, 1);
      if (progress > 0.999 && run > 0.999) return gone(env);
      const stretch = progress * 1.7;
      const slide = run * progress * progress * progress * h * 2.4;
      const grow = h * stretch * 1.15 + slide * 1.5;
      return {
        node: shaderNode(
          'melt',
          [e0, e1, e2, e3, box[1], h, 1 / size, box[0], stretch, slide, clamp(num(p, 'uneven', 0) / 100, 0, 1), 3.5 + num(p, 'seed', 0)],
          Math.min(across * 1.5, grow) + 2,
          [env.input],
        ),
        grow,
        loose: true,
        holes: true,
        passes: true,
      };
    }
    case 'waterMirror': {
      const level = clamp(num(p, 'level', 58) / 100, 0, 1);
      const line = box[1] + h * level;
      const deep = opaque ? box[3] - line : line - box[1];
      if (deep < 1) return null;
      const size = Math.max(4, num(p, 'size', 90)) * k;
      const high = size * 0.42 * clamp(num(p, 'amount', 0) / 100, 0, 1);
      const c = parseColor(str(p, 'color', '#0B3A52'));
      const flow = fraction((time * num(p, 'speed', 1) * 0.6) / 64);
      return {
        node: shaderNode(
          'waterMirror',
          [e0, e1, e2, e3, line, 1 / deep, high, 1 / size, flow * 64, fraction((time * num(p, 'speed', 1)) / 14),
            clamp(num(p, 'depth', 0) / 100, 0, 1), cx, c[0], c[1], c[2], 0],
          2 * deep + high * 2 + 2,
          [env.input],
        ),
        grow: Math.max(high * 1.2, line + deep - box[3]) + high,
      };
    }
  }
}
