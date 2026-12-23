import type { FocusEffect } from '@/engine/effects/focus';
import type { ResolvedEffect } from '@/engine/types';
import { farthest, num, radians, shaderNode } from '../nodes';
import type { EffectTraits, FilterInput, PackEnv, PackStep } from '../nodes';

export const FOCUS_TRAITS: Record<FocusEffect, EffectTraits> = {
  lensBlur: { heavy: true, keepsRect: true },
  irisBlur: { heavy: true, keepsRect: true },
  tiltShift: { heavy: true, keepsRect: true },
  progressiveBlur: { heavy: true, keepsRect: true },
  focusPull: { heavy: true, keepsRect: true, moving: true },
  spinBlur: { heavy: true, keepsRect: true },
  prismBlur: { heavy: true, keepsRect: true },
  starBlur: { heavy: true, keepsRect: true },
  rushBlur: { heavy: true, keepsRect: true, moving: true },
  shakeBlur: { heavy: true, keepsRect: true, moving: true },
  doubleVision: { heavy: true, keepsRect: true, moving: true },
  frostedGlass: { heavy: true, keepsRect: true, jumps: true },
  softFocus: { heavy: true, keepsRect: true },
  smoothSkin: { heavy: true, keepsRect: true },
  sharpen: { keepsRect: true },
  clarity: { heavy: true, keepsRect: true },
  censorBlur: { heavy: true, keepsRect: true },
  censorMosaic: { keepsRect: true, jumps: true },
};

/** A blurred copy of the picture so far. */
function blurred(env: PackEnv, input: FilterInput, sigma: number): FilterInput {
  'worklet';
  return sigma < 0.15 ? input : { op: 'blur', sigma, rect: env.opaque ? env.box : null, input };
}

/** A step that mixes the picture with a slightly and a fully blurred copy of it. */
function levels(key: 'irisBlur' | 'tiltShift' | 'progressiveBlur', env: PackEnv, sigma: number, uniforms: number[]): PackStep {
  'worklet';
  const node = shaderNode(key, uniforms, 0, [env.input, blurred(env, env.input, sigma * 0.3), blurred(env, env.input, sigma)]);
  return { node, grow: sigma * 3, passes: true };
}

/** Weight of lights, 0..1 → shader. In a cut-out or a word nearly everything is bright; there it would only fatten the shape. */
function lightWeight(env: PackEnv, lights: number): number {
  'worklet';
  return lights * (env.opaque ? 110 : 10);
}

/**
 * The picture before its lights are looked for. A tiny light loses brightness when the picture is
 * drawn small, so it would shine in the export and not in the preview. Softened by the same amount
 * of layer px at every size, less what the pixels do by themselves, it counts the same in both.
 */
function evened(env: PackEnv, size: number, gap: number): FilterInput {
  'worklet';
  const even = Math.min(3 * env.k, size * 0.12);
  const sigma = Math.max(gap, Math.sqrt(Math.max(0, even * even - 0.2)));
  return blurred(env, env.input, sigma);
}

/** Lens blur of the given radius, raster px; `zoom` enlarges the picture a little. */
function lens(env: PackEnv, radius: number, lights: number, hexagon: number, turn: number, zoom: number): PackStep {
  'worklet';
  const e = env.edge;
  const weight = lightWeight(env, lights);
  const c = Math.cos(turn);
  const s = Math.sin(turn);
  // The points are far apart when the blur is large; a little softness before and after closes the last gaps.
  const soft = evened(env, radius, radius < 6 ? 0 : radius * 0.03);
  const small = shaderNode(
    'focusDiscFine', [e[0], e[1], e[2], e[3], radius * 0.23, weight, hexagon, 1, env.cx, env.cy, c, s], radius * 0.28 + 1, [soft],
  );
  const reach = radius * 1.1 + farthest(env.box, env.cx, env.cy) * (1 - 1 / zoom) + 1;
  const node = shaderNode('focusDisc', [e[0], e[1], e[2], e[3], radius * 0.86, weight, hexagon, 1 / zoom, env.cx, env.cy, c, s], reach, [small]);
  return { node: blurred(env, node, radius < 6 ? 0 : radius * 0.075), grow: radius * 1.6 + reach - radius * 1.1, passes: true };
}

/** Where a hand-held camera is after `time` seconds, -1..1. Never repeats noticeably. */
function wobble(turns: number, seed: number): number {
  'worklet';
  const a = turns + seed * 0.37;
  const b = turns * 1.713 + seed * 0.71;
  const c = turns * 0.437 + seed * 0.13;
  return (
    0.5 * Math.sin((a - Math.floor(a)) * Math.PI * 2) + 0.3 * Math.sin((b - Math.floor(b)) * Math.PI * 2) +
    0.35 * Math.sin((c - Math.floor(c)) * Math.PI * 2)
  );
}

export function buildFocus(effect: ResolvedEffect, env: PackEnv): PackStep | null {
  'worklet';
  const p = effect.params;
  const { k, box, w, h, cx, cy, edge: e, input, time } = env;
  const px = box[0] + (w * num(p, 'centerX', 50)) / 100;
  const py = box[1] + (h * num(p, 'centerY', 50)) / 100;
  const short = Math.max(1, Math.min(w, h));

  switch (effect.type as FocusEffect) {
    case 'lensBlur': {
      const radius = num(p, 'size', 0) * k;
      if (radius < 0.3) return null;
      return lens(env, radius, num(p, 'highlights', 0) / 100, num(p, 'hexagon', 0) / 100, radians(num(p, 'angle', 0)), 1);
    }

    case 'focusPull': {
      const size = num(p, 'size', 0) * k;
      const zoom = (num(p, 'breathing', 0) / 100) * 0.12;
      if (size < 0.3 && zoom <= 0) return null;
      const turns = time * num(p, 'speed', 0);
      const wave = 0.5 - 0.5 * Math.cos((turns - Math.floor(turns)) * Math.PI * 2);
      const hold = num(p, 'hold', 0) / 100;
      const x = Math.max(0, (wave - hold) / (1 - hold));
      const out = x * x * (3 - 2 * x);
      if (out * size < 0.2 && out * zoom < 0.0005) return null;
      return lens(env, Math.max(0.01, size * out), num(p, 'highlights', 0) / 100, 0, 0, 1 + zoom * out);
    }

    case 'irisBlur': {
      const sigma = (num(p, 'radius', 0) * k) / 2;
      if (sigma < 0.15) return null;
      const size = Math.max(0.005, num(p, 'size', 30) / 100) * short;
      const shape = Math.pow(2, num(p, 'shape', 0) / 100);
      const soft = 0.04 + (num(p, 'softness', 50) / 100) * 1.6;
      return levels('irisBlur', env, sigma, [px, py, 1 / (size * shape), shape / size, 1 / soft, 0, 0, 0]);
    }

    case 'tiltShift': {
      const sigma = (num(p, 'radius', 0) * k) / 2;
      const toy = num(p, 'miniature', 0) / 100;
      if (sigma < 0.15 && toy <= 0) return null;
      const a = radians(num(p, 'angle', 0));
      const nx = -Math.sin(a);
      const ny = Math.cos(a);
      // Half the picture as seen across the band.
      const half = (Math.abs(nx) * w + Math.abs(ny) * h) / 2;
      const middle = cx * nx + cy * ny + (num(p, 'position', 50) / 50 - 1) * half;
      const soft = (0.04 + (num(p, 'softness', 40) / 100) * 1.4) * half;
      return levels('tiltShift', env, sigma, [nx, ny, middle, (num(p, 'width', 20) / 100) * half, 1 / soft, toy, 0, 0]);
    }

    case 'progressiveBlur': {
      const sigma = (num(p, 'radius', 0) * k) / 2;
      const shade = (num(p, 'shade', 0) / 100) * 0.9;
      if (sigma < 0.15 && shade <= 0) return null;
      const a = radians(num(p, 'angle', 90));
      const nx = Math.cos(a);
      const ny = Math.sin(a);
      const half = (Math.abs(nx) * w + Math.abs(ny) * h) / 2;
      const first = cx * nx + cy * ny - half;
      const start = first + (num(p, 'start', 35) / 100) * 2 * half;
      const end = first + (num(p, 'end', 85) / 100) * 2 * half;
      return levels('progressiveBlur', env, sigma, [nx, ny, start, 1 / Math.max(half * 0.01, end - start), shade, 0, 0, 0]);
    }

    case 'spinBlur': {
      const range = (num(p, 'amount', 0) / 100) * 1.4;
      if (range < 0.002) return null;
      const far = farthest(box, px, py);
      const sharp = (num(p, 'sharp', 0) / 100) * short * 0.6;
      const u = [sharp, 1 / (sharp * 0.9 + 1), 0, 0];
      const reach = 2 * (far + env.spread) * Math.sin(range / 4) + 2;
      const fine = shaderNode('spinBlur', [e[0], e[1], e[2], e[3], px, py, range / 256, 0].concat(u), reach / 8 + 1, [input]);
      const node = shaderNode('spinBlur', [e[0], e[1], e[2], e[3], px, py, range / 16, 0].concat(u), reach, [fine]);
      return { node, grow: reach, passes: true };
    }

    case 'prismBlur': {
      const range = (num(p, 'amount', 0) / 100) * 0.8;
      if (range < 0.002) return null;
      const far = farthest(box, px, py) + env.spread;
      const sharp = (num(p, 'sharp', 0) / 100) * short * 0.7;
      const soft = [sharp, 1 / (sharp + 0.25 * short), 0, 0];
      const reach = far * (Math.exp(range / 2) - 1) * 1.5 + 2;
      const fine = shaderNode('prismBlur', [e[0], e[1], e[2], e[3], px, py, range / 256, 0].concat(soft), reach / 8 + 1, [input]);
      const node = shaderNode(
        'prismBlur', [e[0], e[1], e[2], e[3], px, py, range / 16, num(p, 'colour', 100) / 100].concat(soft), reach, [fine],
      );
      return { node, grow: far * (Math.exp(range / 2) - 1), passes: true };
    }

    case 'starBlur': {
      const length = num(p, 'length', 0) * k;
      if (length < 0.5) return null;
      const a = radians(num(p, 'angle', 45));
      const lights = lightWeight(env, num(p, 'highlights', 0) / 100);
      const x = (Math.cos(a) * length) / 8;
      const y = (Math.sin(a) * length) / 8;
      const soft = evened(env, length / 3, length < 30 ? 0 : length / 120);
      const along = shaderNode('starLine', [e[0], e[1], e[2], e[3], x / 4, y / 4, lights, 0], length / 8 + 1, [soft]);
      const across = shaderNode('starLine', [e[0], e[1], e[2], e[3], -y / 4, x / 4, lights, 0], length / 8 + 1, [soft]);
      const node = shaderNode('starBlur', [e[0], e[1], e[2], e[3], x, y, lights, 0], length / 2 + 1, [along, across]);
      return { node, grow: length * 0.6, passes: true };
    }

    case 'rushBlur': {
      const length = num(p, 'length', 0) * k;
      if (length < 0.5) return null;
      const turns = time * num(p, 'speed', 0);
      const phase = turns - Math.floor(turns);
      // In fast, out slowly, and still before the next one.
      const rise = 0.14;
      const t = phase < rise ? phase / rise : 1 - (phase - rise) / (1 - rise);
      const d = length * (phase < rise ? t * t * (3 - 2 * t) : Math.pow(t, 1.5 + (num(p, 'snap', 50) / 100) * 7));
      if (d < 0.4) return null;
      const a = radians(num(p, 'angle', 0));
      const ux = (Math.cos(a) * d) / 16;
      const uy = (Math.sin(a) * d) / 16;
      const fine = d > 24 ? shaderNode('directionalBlur', [e[0], e[1], e[2], e[3], ux / 16, uy / 16, 0, 0], d / 16 + 1, [input]) : input;
      const node = shaderNode('rushBlur', [e[0], e[1], e[2], e[3], ux, uy, 0, 0], d + 1, [fine]);
      return { node, grow: d, passes: true };
    }

    case 'shakeBlur': {
      const amount = num(p, 'amount', 0) * k;
      const roll = radians(num(p, 'roll', 0));
      if (amount < 0.05 && roll < 0.0002) return null;
      const turns = time * num(p, 'speed', 0);
      // The shutter stays open for up to a third of a swing.
      const open = (num(p, 'trails', 0) / 100) * 0.15;
      const x = wobble(turns, 1) * amount;
      const y = wobble(turns, 2) * amount;
      const x0 = wobble(turns - open, 1) * amount;
      const y0 = wobble(turns - open, 2) * amount;
      const x1 = wobble(turns + open, 1) * amount;
      const y1 = wobble(turns + open, 2) * amount;
      const angle = wobble(turns * 0.8, 3) * roll;
      const turning = ((wobble((turns + open) * 0.8, 3) - wobble((turns - open) * 0.8, 3)) / 2) * roll;
      const vx = (x0 - x1) / 2;
      const vy = (y0 - y1) / 2;
      const far = farthest(box, cx, cy) + env.spread;
      // Slightly enlarged, as every stabiliser does, so that less of the edge comes into view.
      const zoom = env.opaque ? 1 + Math.min(0.25, (amount * 1.4 + far * roll * 0.8) / short) : 1;
      const path = Math.sqrt(vx * vx + vy * vy);
      const swing = path + far * Math.abs(turning);
      const fine = swing > 10
        ? shaderNode(
            'shakeBlur',
            [e[0], e[1], e[2], e[3], cx, cy, 1, 0, 0, 0, vx / 16, vy / 16, 0, 0, turning / 16, 0], swing / 16 + 1, [input],
          )
        : input;
      const reach = amount * 1.7 + path + far * (roll * 1.2 + zoom - 1) + 2;
      const node = shaderNode(
        'shakeBlur',
        [e[0], e[1], e[2], e[3], cx, cy, Math.cos(angle) / zoom, Math.sin(angle) / zoom, x, y, vx, vy,
          x - (x0 + x1) / 2, y - (y0 + y1) / 2, turning, 0],
        reach,
        [fine],
      );
      return { node, grow: reach, passes: true };
    }

    case 'doubleVision': {
      const distance = num(p, 'distance', 0) * k;
      const ghost = num(p, 'ghost', 0) / 100;
      const sigma = (num(p, 'radius', 0) * k) / 2;
      if (ghost <= 0 || (distance < 0.1 && sigma < 0.15)) return null;
      const turns = time * num(p, 'speed', 0);
      const a = radians(num(p, 'angle', 0)) + wobble(turns, 4) * 0.5;
      const d = (distance / 2) * (0.72 + 0.4 * wobble(turns * 1.3, 5));
      const node = shaderNode(
        'doubleVision', [e[0], e[1], e[2], e[3], Math.cos(a) * d, Math.sin(a) * d, ghost, 0], Math.abs(d) + 1,
        [input, blurred(env, input, sigma)],
      );
      return { node, grow: Math.abs(d) + sigma * 3, passes: true };
    }

    case 'frostedGlass': {
      const amount = num(p, 'amount', 0) * k;
      const sigma = (num(p, 'radius', 0) * k) / 2;
      const frost = num(p, 'frost', 0) / 100;
      if (amount < 0.05 && sigma < 0.15 && frost <= 0) return null;
      const node = shaderNode(
        'frostedGlass',
        [e[0], e[1], e[2], e[3], box[0], box[1], 1 / Math.max(0.2, num(p, 'grain', 4) * k), amount * 1.6, frost, 0, 0, 0],
        amount * 1.4 + 1,
        [blurred(env, input, sigma)],
      );
      return { node, grow: amount * 1.4 + sigma * 3, passes: true };
    }

    case 'softFocus': {
      const amount = num(p, 'amount', 0) / 100;
      if (amount <= 0) return null;
      const sigma = (num(p, 'radius', 0) * k) / 2;
      const warm = num(p, 'warmth', 0) / 100;
      const node = shaderNode(
        'softFocus',
        [amount * 0.75, (num(p, 'glow', 0) / 100) * amount * 1.3, 0, 0, 1 + 0.25 * warm, 1, 1 - 0.55 * warm, 0],
        0,
        [input, blurred(env, input, sigma)],
      );
      return { node, grow: sigma * 3, passes: true };
    }

    case 'smoothSkin': {
      const amount = num(p, 'amount', 0) / 100;
      const radius = num(p, 'size', 0) * k;
      if (amount <= 0 || radius < 0.3) return null;
      const near = 0.4 - 0.32 * (num(p, 'edges', 50) / 100);
      const count = 1 / (near * near);
      const first = shaderNode('smoothSkinFirst', [e[0], e[1], e[2], e[3], radius, count, 0, 0], radius + 1, [input]);
      const node = shaderNode(
        'smoothSkin', [e[0], e[1], e[2], e[3], radius * 0.45, count, amount, num(p, 'skinOnly', 0) / 100], radius * 0.45 + 1, [first, input],
      );
      return { node, grow: radius * 1.5, passes: true };
    }

    case 'sharpen': {
      const radius = num(p, 'radius', 2) * k;
      // Detail finer than a pixel can't be seen, and sharpening it would only make stairs.
      const amount = (num(p, 'amount', 0) / 100) * 4 * Math.min(1, Math.pow(radius / 0.8, 1.5));
      if (amount <= 0) return null;
      const node = shaderNode(
        'sharpen', [e[0], e[1], e[2], e[3], radius, amount, 0.002 + (num(p, 'guard', 0) / 100) * 0.12, 0], radius + 1, [input],
      );
      return { node };
    }

    case 'clarity': {
      const amount = num(p, 'amount', 0) / 100;
      const texture = num(p, 'texture', 0) / 100;
      if (amount === 0 && texture === 0) return null;
      const fine = 3 * k;
      const node = shaderNode(
        'clarity', [e[0], e[1], e[2], e[3], amount * (amount > 0 ? 1.5 : 0.85), texture * (texture > 0 ? 2.2 : 0.9), fine, 0], fine * 1.1 + 1,
        [input, blurred(env, input, (num(p, 'size', 60) * k) / 2)],
      );
      return { node, passes: true };
    }

    case 'censorBlur': {
      const sigma = (num(p, 'radius', 0) * k) / 2;
      const rx = (num(p, 'width', 0) / 200) * w;
      const ry = (num(p, 'height', 0) / 200) * h;
      if (sigma < 0.15 || rx < 0.3 || ry < 0.3) return null;
      const soft = Math.max(1.5 / Math.min(rx, ry), num(p, 'softness', 0) / 100);
      const node = shaderNode('censorBlur', [px, py, 1 / rx, 1 / ry, 1 / soft, 0, 0, 0], 0, [input, blurred(env, input, sigma)]);
      return { node, grow: sigma * 3, passes: true };
    }

    case 'censorMosaic': {
      const size = num(p, 'size', 0) * k;
      const rx = (num(p, 'width', 0) / 200) * w;
      const ry = (num(p, 'height', 0) / 200) * h;
      if (size < 1.2 || rx < 0.3 || ry < 0.3) return null;
      const soft = Math.max(1, (num(p, 'softness', 0) / 100) * Math.min(rx, ry));
      const node = shaderNode('censorMosaic', [e[0], e[1], e[2], e[3], px, py, rx, ry, size, 1 / soft, 0, 0], size + 1, [input]);
      return { node, grow: size };
    }
  }
}
