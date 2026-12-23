import type { RetroEffect } from '@/engine/effects/retro';
import type { ResolvedEffect } from '@/engine/types';
import { parseColor } from '../../shaders/runtime';
import { num, radians, shaderNode, str, ticks } from '../nodes';
import type { EffectTraits, FilterNode, PackEnv, PackStep } from '../nodes';

export const RETRO_TRAITS: Record<RetroEffect, EffectTraits> = {
  vhs: { keepsRect: true, moving: true, heavy: true, jumps: true },
  tapeRewind: { keepsRect: true, moving: true, jumps: true },
  crtScreen: { keepsRect: true, moving: true, heavy: true },
  scanLines: { keepsRect: true, moving: true },
  interlaced: { keepsRect: true, moving: true, jumps: true },
  tvStatic: { keepsRect: true, moving: true },
  badSignal: { keepsRect: true, moving: true, jumps: true },
  oldFilm: { keepsRect: true, moving: true, heavy: true },
  homeMovie: { keepsRect: true, moving: true, heavy: true },
  filmBurn: { keepsRect: true, moving: true },
  camcorder: { keepsRect: true, moving: true },
  digitalGlitch: { keepsRect: true, moving: true, jumps: true },
  rgbShake: { keepsRect: true, moving: true },
  dataMosh: { keepsRect: true, moving: true, heavy: true, jumps: true },
  pixelSort: { keepsRect: true, moving: true, heavy: true, jumps: true },
  eightBit: { keepsRect: true, jumps: true },
  pocketConsole: { keepsRect: true, jumps: true },
  oneBitDither: { keepsRect: true, jumps: true },
  ledWall: { keepsRect: true, moving: true, jumps: true },
  terminalScreen: { keepsRect: true, moving: true, jumps: true },
  cmykPrint: { keepsRect: true, jumps: true },
  photocopy: { keepsRect: true, moving: true, heavy: true },
  hologram: { moving: true, jumps: true },
  raisedLines: { heavy: true, jumps: true },
};

/** A size that goes with the picture: about 1 raster px on a frame of 1080 x 1080. Text keeps readable details. */
function unitOf(env: PackEnv): number {
  'worklet';
  return Math.max(Math.sqrt(env.w * env.h), 320 * env.k) / 1080;
}

/** Turns → 0..1. */
function phase(turns: number): number {
  'worklet';
  return turns - Math.floor(turns);
}

/** A number 0..1 that belongs to `n`. */
function chance(n: number): number {
  'worklet';
  return phase(Math.sin(n * 12.9898 + 4.1414) * 43758.5453);
}

/** Smooth wandering -1..1, one new direction per unit of `x`. */
function drift(x: number, seed: number): number {
  'worklet';
  const i = Math.floor(x);
  const f = x - i;
  const s = f * f * (3 - 2 * f);
  return (chance(i + seed * 57) * (1 - s) + chance(i + 1 + seed * 57) * s) * 2 - 1;
}

/** How much of a wave with this period in px is left once it is drawn in pixels. */
function visible(period: number): number {
  'worklet';
  if (period <= 1) return 0;
  const x = Math.PI / period;
  return Math.sin(x) / x;
}

/** Cells smaller than a pixel or so can't be drawn: 1 = use their average. */
function tiny(size: number): number {
  'worklet';
  return Math.min(1, Math.max(0, 1.9 - size));
}

/** Seed of a noise pattern: far apart for neighbouring ticks. */
function seedOf(tick: number): number {
  'worklet';
  return (tick * 37) % 997;
}

/** Strength 0..1 of bursts that come `rate` times a second and last `share` of the pause, never quite the same. */
function burst(time: number, rate: number, share: number, seed: number): number {
  'worklet';
  if (rate <= 0) return 1;
  const x = Math.max(0, time) * rate;
  const i = Math.floor(x);
  const start = chance(i * 1.7 + seed) * 0.3 * (1 - share);
  const g = (x - i - start) / Math.max(0.01, share);
  if (g < 0 || g >= 1) return 0;
  return (0.6 + 0.4 * chance(i * 2.3 + seed + 9)) * (1 - 0.45 * g);
}

export function buildRetro(effect: ResolvedEffect, env: PackEnv): PackStep | null {
  'worklet';
  const p = effect.params;
  const { k, time, box, w, h, cx, cy, input } = env;
  const [e0, e1, e2, e3] = env.edge;
  const U = unitOf(env);
  const TAU = Math.PI * 2;

  switch (effect.type as RetroEffect) {
    case 'vhs': {
      const amount = num(p, 'amount', 85) / 100;
      if (amount <= 0) return null;
      const seed = seedOf(ticks(time, 30));
      const bleed = amount * (num(p, 'bleed', 55) / 100) * 85 * U;
      const noise = amount * (num(p, 'noise', 45) / 100);
      const tracking = amount * (num(p, 'tracking', 55) / 100);
      const wobble = amount * (num(p, 'wobble', 35) / 100) * 16 * U;
      const soft = amount * 2.6 * U;
      // The band climbs through the picture and comes back from below.
      const top = 1.04 - phase(time * 0.13 + 0.42) * 1.24;
      const strength = Math.min(1, tracking * 1.7) * (0.8 + 0.2 * drift(time * 2.1, 3));
      const pull = tracking * 0.075 * w;
      const torn = tracking * 0.13 * w;
      const reach = wobble * 1.2 + pull * 1.2 + torn * 1.3 + bleed + soft * 4;
      const node = shaderNode('vhs', [
        e0, e1, e2, e3,
        box[0], box[1], w, h,
        3 * U, bleed, wobble, soft,
        seed, phase(time * 0.31) * TAU, phase(time * -0.83) * TAU, amount,
        top, 0.07 + 0.07 * tracking, strength, pull,
        noise, 0.018 + 0.014 * tracking, torn, U,
      ], reach + 2, [input]);
      return { node, grow: reach };
    }

    case 'tapeRewind': {
      const amount = num(p, 'amount', 100) / 100;
      if (amount <= 0) return null;
      const tick = ticks(time, 30);
      const slant = amount * (num(p, 'slant', 50) / 100) * 0.22 * w;
      const shake = amount * (chance(tick * 1.3) - 0.5) * 9 * U;
      const bleed = amount * 34 * U;
      const reach = slant * 1.6 + bleed + Math.abs(shake) + 6 * U;
      const node = shaderNode('tapeRewind', [
        e0, e1, e2, e3,
        box[0], box[1], w, h,
        3 * U, Math.max(0.5, num(p, 'bars', 3)), phase(time * num(p, 'speed', 1.2) + 0.55), slant,
        seedOf(tick), num(p, 'noise', 50) / 100, 0.3, amount,
        U, shake, bleed, 0,
      ], reach + 2, [input]);
      return { node, grow: reach };
    }

    case 'crtScreen': {
      const line = Math.max(1, num(p, 'size', 9) * k);
      const lines = num(p, 'lines', 60) / 100;
      const dots = num(p, 'dots', 50) / 100;
      const curve = (num(p, 'curve', 35) / 100) * 0.2;
      const glow = num(p, 'glow', 45) / 100;
      const corners = num(p, 'corners', 45) / 100;
      if (lines <= 0 && dots <= 0 && curve <= 0 && glow <= 0 && corners <= 0) return null;
      const small = Math.min(w, h);
      const sigma = 11 * U;
      const rect = env.opaque ? box : null;
      const halo: FilterNode = { op: 'blur', sigma, rect, input };
      const split = 1.6 * U * Math.min(1, lines + dots + curve * 5);
      const reach = (curve * Math.max(w, h)) / 2 + split + 2;
      const node = shaderNode('crtScreen', [
        e0, e1, e2, e3,
        cx, cy, w / 2, h / 2,
        curve, small * (0.02 + 0.45 * curve) * Math.min(1, curve * 20), lines * visible(line), dots * 0.8 * visible(line / 1.5),
        1 / line, 1.5 / line, glow, corners,
        split, phase(time * 0.35) * TAU, 0.05 * lines, env.opaque ? 1 : 0,
      ], reach, [input, halo]);
      return { node, grow: split, passes: true };
    }

    case 'scanLines': {
      const amount = num(p, 'amount', 60) / 100;
      if (amount <= 0) return null;
      const size = Math.max(1, num(p, 'size', 10) * k);
      const a = radians(num(p, 'angle', 0));
      const c = parseColor(str(p, 'color', '#000000'));
      return {
        node: shaderNode('scanLines', [
          cx, cy, -Math.sin(a), Math.cos(a),
          1 / size, num(p, 'width', 50) / 100, Math.max(1 / size, 0.22), phase(-time * num(p, 'speed', 2)),
          c[0], c[1], c[2], amount,
        ], 0, [input]),
      };
    }

    case 'interlaced': {
      const amount = num(p, 'amount', 22) * k;
      if (amount < 0.05) return null;
      const speed = num(p, 'speed', 2.5);
      const line = Math.max(0.5, num(p, 'size', 5) * k);
      // Half of it stays, so that a frozen frame shows the combs too.
      const shift = (amount / 2) * (speed <= 0 ? 1 : 0.7 + 0.3 * drift(time * speed + 0.3, 5));
      return {
        node: shaderNode('interlaced', [
          e0, e1, e2, e3,
          cx, cy, 1 / (2 * line), 1 / (2 * line),
          shift, 0, num(p, 'blend', 20) / 200, 0,
        ], amount / 2 + 1, [input]),
        grow: amount / 2,
      };
    }

    case 'tvStatic': {
      const amount = num(p, 'amount', 65) / 100;
      if (amount <= 0) return null;
      const size = Math.max(0.25, num(p, 'size', 4) * k);
      return {
        node: shaderNode('tvStatic', [
          box[0], box[1], 1 / (size * 1.3), 1 / (size * 0.65),
          amount, seedOf(ticks(time, num(p, 'speed', 24))), phase(time * 0.27), num(p, 'color', 0) / 100,
          1 / h, 0.5 - 0.42 * (num(p, 'contrast', 60) / 100), 0, 0,
        ], 0, [input]),
      };
    }

    case 'badSignal': {
      const amount = num(p, 'amount', 80) / 100;
      if (amount <= 0) return null;
      const speed = num(p, 'speed', 1);
      const rolling = amount * (num(p, 'rolling', 40) / 100);
      const tear = amount * (num(p, 'tearing', 50) / 100) * 0.4 * w;
      const ghost = amount * (num(p, 'ghost', 50) / 100);
      // The picture slips, catches itself, and slips again.
      const x = time * speed * 0.8;
      const i = Math.floor(x);
      const f = x - i;
      const slip = f < 0.55 ? 0 : (f - 0.55) / 0.45;
      const whole = chance(i * 3.1 + 5) < rolling * 1.1 ? 1 : 0;
      const back = Math.sin(slip * Math.PI) * 0.16 * rolling * (chance(i * 1.9) < 0.5 ? -1 : 1);
      const roll = rolling <= 0 ? 0 : whole ? slip * slip * (3 - 2 * slip) : back;
      const reach = tear * 2 + 0.06 * w * ghost + (roll === 0 ? 0 : h);
      const node = shaderNode('badSignal', [
        e0, e1, e2, e3,
        box[0], box[1], w, h,
        roll, rolling > 0 ? 0.07 : 0, tear, ghost,
        seedOf(ticks(time, 30)), (time * speed * 1.6) % 512, 3 * U, amount * (num(p, 'snow', 45) / 100),
        0.028 * w, 0.75 * amount, U, amount,
      ], reach + 2, [input]);
      return { node, grow: tear * 2 + 0.06 * w };
    }

    case 'oldFilm': {
      const amount = num(p, 'amount', 100) / 100;
      if (amount <= 0) return null;
      const tick = ticks(time, 18, 99991);
      const scratches = num(p, 'scratches', 55) / 100;
      const dust = num(p, 'dust', 55) / 100;
      const flicker = num(p, 'flicker', 45) / 100;
      const shake = amount * (num(p, 'shake', 35) / 100) * 13 * U;
      const jump = chance(tick * 0.77) < 0.07 ? 3 : 1;
      const weaveX = shake * (0.6 * drift(time * 1.3, 1) + 0.4 * (chance(tick * 1.1) * 2 - 1));
      const weaveY = shake * jump * (0.5 * drift(time * 1.9, 2) + 0.5 * (chance(tick * 1.7 + 3) * 2 - 1));
      const at: number[] = [];
      const strong: number[] = [];
      for (let i = 0; i < 4; i++) {
        // A scratch stays for a while and trembles from frame to frame.
        const slot = Math.floor(time * (0.8 + 0.45 * i) + i * 0.37);
        const id = slot * 4.3 + i * 31;
        const on = chance(id) < 0.25 + 0.75 * scratches ? 1 : 0;
        at.push(chance(id + 1) * 0.94 + 0.03 + 0.0022 * (chance(tick * 1.9 + i) - 0.5));
        strong.push(on * Math.min(1, scratches * 1.6) * (chance(id + 2) < 0.62 ? 0.55 : -0.5) * (0.55 + 0.45 * chance(tick * 2.3 + i)));
      }
      const hair = Math.floor(time * 1.7);
      const turn = chance(hair * 5.1 + 2) * TAU;
      const node = shaderNode('oldFilm', [
        e0, e1, e2, e3,
        box[0], box[1], w, h,
        weaveX, weaveY, 1 + flicker * (0.34 * (chance(tick * 3.1) - 0.5) + 0.10 * drift(time * 3, 4)), amount,
        num(p, 'sepia', 45) / 100, 1 / (2.6 * U), seedOf(tick % 997), dust,
        at[0]!, at[1]!, at[2]!, at[3]!,
        strong[0]!, strong[1]!, strong[2]!, strong[3]!,
        chance(hair * 3.3) + 0.004 * chance(tick), chance(hair * 7.7 + 1) + 0.004 * chance(tick * 1.4), Math.cos(turn), Math.sin(turn),
        (40 + 70 * chance(hair * 2.9)) * U, 0.6 * (chance(hair * 4.7) - 0.5), chance(hair * 6.1 + 4) < dust * 0.75 ? 0.9 * Math.min(1, dust * 2) : 0, U,
      ], shake * 3 + 2, [input]);
      return { node, grow: shake * 3 };
    }

    case 'homeMovie': {
      const warmth = num(p, 'warmth', 80) / 100;
      const grain = num(p, 'grain', 50) / 100;
      const shakes = num(p, 'shake', 40) / 100;
      const flicker = num(p, 'flicker', 40) / 100;
      const flashes = num(p, 'flashes', 45) / 100;
      const frame = num(p, 'frame', 70) / 100;
      const all = Math.max(warmth, grain, shakes, flicker, flashes, frame);
      if (all <= 0) return null;
      const tick = ticks(time, 18, 99991);
      const shake = shakes * 14 * U;
      const slot = Math.floor(time / 1.7);
      const since = time / 1.7 - slot - 0.35 * chance(slot * 2.7);
      const flash = chance(slot * 1.3 + 8) < flashes && since > 0 && since < 0.24
        ? Math.sin((since / 0.24) * Math.PI) * (0.65 + 0.35 * chance(tick * 1.21)) * Math.min(1, 0.4 + flashes) : 0;
      const soft = 1.7 * U * Math.min(1, all * 1.5);
      const node = shaderNode('homeMovie', [
        e0, e1, e2, e3,
        cx, cy, w / 2, h / 2,
        shake * (0.65 * drift(time * 2.3, 6) + 0.35 * (chance(tick * 1.1) * 2 - 1)),
        shake * (0.4 * drift(time * 1.7, 7) + 0.8 * Math.pow(chance(tick * 1.7 + 3), 3)),
        1 + flicker * (0.3 * (chance(tick * 3.1) - 0.5) + 0.12 * drift(time * 1.4, 8)), warmth,
        1 / (2.8 * U), seedOf(tick % 997), grain, frame,
        flash, chance(slot * 5.9) < 0.5 ? -1 : 1, soft, U,
      ], shake * 1.2 + soft + 1, [input]);
      return { node, grow: shake * 1.2 + soft };
    }

    case 'filmBurn': {
      const amount = num(p, 'amount', 45) / 100;
      if (amount <= 0) return null;
      const speed = num(p, 'speed', 35) / 100;
      const x = box[0] + (w * num(p, 'centerX', 68)) / 100;
      const y = box[1] + (h * num(p, 'centerY', 42)) / 100;
      const far = Math.hypot(Math.max(x - box[0], box[2] - x), Math.max(y - box[1], box[3] - y));
      const size = num(p, 'size', 260) * k;
      const turn = phase(time * speed * 0.35) * TAU;
      const flick = speed > 0 ? 0.93 + 0.14 * chance(ticks(time, 24, 99991) * 1.3) : 1;
      const light = parseColor(str(p, 'color', '#FFF1CF'));
      return {
        node: shaderNode('filmBurn', [
          x, y, 1 / size, 1 / Math.max(1, far),
          amount * 2.05 - 0.5, 31 + 0.45 * Math.cos(turn), 17 + 0.45 * Math.sin(turn), flick,
          light[0], light[1], light[2], 0,
        ], 0, [input]),
      };
    }

    case 'camcorder': {
      const opacity = num(p, 'opacity', 95) / 100;
      if (opacity <= 0) return null;
      const u = U * (num(p, 'size', 100) / 100);
      const inset = (num(p, 'inset', 6) / 100) * Math.min(w, h);
      const c = parseColor(str(p, 'color', '#FFFFFF'));
      const lamp = parseColor(str(p, 'lamp', '#FF2E2E'));
      const blink = num(p, 'blink', 1);
      const f = phase(time * blink);
      // On for a bit more than half of the time, with a lamp's short glow at either end.
      const on = blink <= 0 ? 1 : Math.min(1, Math.max(0, f < 0.8 ? Math.min(f / 0.05, (0.6 - f) / 0.08) : 0));
      const level = 0.45 + 0.3 * drift(time * 7, 9) + 0.15 * drift(time * 17, 10);
      return {
        node: shaderNode('camcorder', [
          cx, cy, w / 2 - inset, h / 2 - inset,
          4.6 * u, 84 * u, u, opacity,
          c[0], c[1], c[2], on,
          lamp[0], lamp[1], lamp[2], level,
        ], 0, [input]),
      };
    }

    case 'digitalGlitch': {
      const amount = num(p, 'amount', 60) / 100;
      if (amount <= 0) return null;
      const hit = burst(time, num(p, 'rate', 1.5), num(p, 'length', 50) / 100, 4);
      // Between bursts a few slow errors stay, so that a frame picked there isn't untouched.
      const power = amount * Math.max(0.2, hit);
      const size = Math.max(2, num(p, 'size', 54) * k);
      const split = num(p, 'split', 16) * k * Math.min(1, power * 1.6);
      const reach = size * 8.5 + split * 1.2;
      return {
        node: shaderNode('digitalGlitch', [
          e0, e1, e2, e3,
          cx, cy, size, power,
          ticks(time, hit > 0 ? 14 : 3), split, num(p, 'errors', 55) / 100, 0,
        ], reach + 1, [input]),
        grow: reach,
      };
    }

    case 'rgbShake': {
      const distance = num(p, 'distance', 55) * k;
      const rate = num(p, 'rate', 2);
      const x = Math.max(0, time) * rate;
      const i = rate > 0 ? Math.floor(x) : 0;
      const f = rate > 0 ? x - i : 0;
      const fall = 8 - 7 * (num(p, 'fade', 50) / 100);
      // Fades to nothing before the next hit, and swings back on its way.
      const left = rate > 0 ? Math.exp(-f * fall) * (1 - f * f) : 1;
      const swing = rate > 0 ? Math.cos((f / rate) * 34) : 1;
      const zoom = (num(p, 'zoom', 25) / 100) * 0.35 * left;
      const d = distance * left * (0.75 + 0.25 * swing) * (0.75 + 0.25 * chance(i * 1.9 + 2));
      if (d < 0.05 && zoom < 0.0005) return null;
      const a = chance(i * 3.7 + 1) * TAU;
      const b = a + Math.PI + (chance(i * 2.1 + 6) - 0.5) * 1.7;
      const g = d * 0.3 * swing;
      const reach = d + (zoom * Math.max(w, h)) / 2;
      return {
        node: shaderNode('rgbShake', [
          e0, e1, e2, e3,
          cx, cy, 1 - zoom / (1 + zoom), (num(p, 'trail', 35) / 100) * 0.5,
          Math.cos(a) * d, Math.sin(a) * d * 0.7, Math.cos(a + 1.6) * g, Math.sin(a + 1.6) * g,
          Math.cos(b) * d, Math.sin(b) * d * 0.7, 0, 0,
        ], reach + 1, [input]),
        grow: reach,
      };
    }

    case 'dataMosh': {
      const speed = num(p, 'speed', 0.5);
      const x = Math.max(0, time) * speed;
      const i = Math.floor(x);
      const f = x - i;
      const amount = num(p, 'amount', 260) * k * (speed > 0 ? f * (1.6 - 0.6 * f) : 1);
      if (amount < 0.5) return null;
      const a = radians(num(p, 'angle', -25));
      const lag = num(p, 'lag', 40) / 100;
      const reach = amount * 2.2;
      return {
        node: shaderNode('dataMosh', [
          e0, e1, e2, e3,
          cx, cy, Math.max(2, num(p, 'size', 32) * k), amount,
          Math.cos(a), Math.sin(a), (i % 97) * 7.31 + 3, num(p, 'hold', 30) / 100,
          lag, 0, 0, 0,
        ], reach + 1, [input]),
        grow: reach,
      };
    }

    case 'pixelSort': {
      const amount = num(p, 'amount', 80) / 100;
      const size = num(p, 'size', 480) * k;
      if (amount <= 0 || size < 2) return null;
      const a = radians(num(p, 'angle', 90));
      return {
        node: shaderNode('pixelSort', [
          e0, e1, e2, e3,
          cx, cy, Math.cos(a), Math.sin(a),
          1 / Math.max(1, num(p, 'width', 4) * k), size, (num(p, 'threshold', 45) / 100) * 0.98 + 0.004, amount,
          7, (time * num(p, 'speed', 0.3)) % 256, 0, 0,
        ], size + 1, [input]),
      };
    }

    case 'oneBitDither': {
      const size = Math.max(0.5, num(p, 'size', 6) * k);
      const dark = parseColor(str(p, 'dark', '#17152B'));
      const light = parseColor(str(p, 'light', '#F6ECD8'));
      return {
        node: shaderNode('oneBitDither', [
          e0, e1, e2, e3,
          cx, cy, size, tiny(size),
          dark[0], dark[1], dark[2], num(p, 'brightness', 0) / 200,
          light[0], light[1], light[2], 1 + 2.2 * (num(p, 'contrast', 30) / 100),
        ], size + 1, [input]),
        grow: size,
      };
    }

    case 'pocketConsole': {
      const size = Math.max(0.5, num(p, 'size', 12) * k);
      const dark = parseColor(str(p, 'dark', '#22302C'));
      const light = parseColor(str(p, 'light', '#D3DC96'));
      return {
        node: shaderNode('pocketConsole', [
          e0, e1, e2, e3,
          cx, cy, size, tiny(size),
          dark[0], dark[1], dark[2], 1 + 1.8 * (num(p, 'contrast', 40) / 100),
          light[0], light[1], light[2], num(p, 'dither', 70) / 100,
          (num(p, 'grid', 60) / 100) * Math.min(1, Math.max(0, (size - 2) / 5)), 0, 0, 0,
        ], size + 1, [input]),
        grow: size,
      };
    }

    case 'eightBit': {
      const size = Math.max(0.5, num(p, 'size', 14) * k);
      return {
        node: shaderNode('eightBit', [
          e0, e1, e2, e3,
          cx, cy, size, tiny(size),
          Math.max(1, num(p, 'steps', 4) - 1), num(p, 'dither', 60) / 100, 1 + 1.2 * (num(p, 'boost', 45) / 100), 0,
        ], size + 1, [input]),
        grow: size,
      };
    }

    case 'ledWall': {
      const size = Math.max(0.5, num(p, 'size', 20) * k);
      return {
        node: shaderNode('ledWall', [
          e0, e1, e2, e3,
          cx, cy, size, Math.min(1, Math.max(0, (4 - size) / 2.5)),
          0.5 * (num(p, 'fill', 80) / 100), 0.7 + 1.6 * (num(p, 'brightness', 55) / 100), num(p, 'glow', 50) / 100, phase(time * 0.6),
          num(p, 'three', 0) / 100, (num(p, 'refresh', 20) / 100) * 0.7, 1 / h, 0,
        ], size + 1, [input]),
        grow: size,
      };
    }

    case 'terminalScreen': {
      const size = Math.max(2, num(p, 'size', 27) * k);
      const c = parseColor(str(p, 'color', '#4DFF88'));
      const wide = (size * 6) / 10;
      return {
        node: shaderNode('terminalScreen', [
          e0, e1, e2, e3,
          cx, cy, 1 / wide, 1 / size,
          c[0], c[1], c[2], 1 + 1.6 * (num(p, 'contrast', 45) / 100),
          seedOf(ticks(time, num(p, 'speed', 5))), num(p, 'glow', 45) / 100, (num(p, 'lines', 35) / 100) * 0.7, Math.min(1, Math.max(0, (9 - size) / 5)),
          phase(time * 0.4) * TAU, 1.12, 0, 0,
        ], size + 1, [input]),
        grow: size,
      };
    }

    case 'cmykPrint': {
      const size = Math.max(0.75, num(p, 'size', 13) * k);
      const misprint = num(p, 'misprint', 3) * k;
      const a = radians(num(p, 'angle', 0));
      const paper = parseColor(str(p, 'paper', '#FBF5E6'));
      return {
        node: shaderNode('cmykPrint', [
          e0, e1, e2, e3,
          cx, cy, 1 / size, num(p, 'ink', 100) / 100,
          misprint, num(p, 'colored', 100) / 100, Math.cos(a), Math.sin(a),
          paper[0], paper[1], paper[2], Math.min(1, Math.max(0, (4.5 - size) / 2.5)),
        ], size + misprint + 1, [input]),
      };
    }

    case 'photocopy': {
      const tick = ticks(time, num(p, 'speed', 8));
      const reach = 15 * U;
      const ink = parseColor(str(p, 'ink', '#1B1A1E'));
      const paper = parseColor(str(p, 'paper', '#F3F0E8'));
      const dirt = num(p, 'dirt', 50) / 100;
      const slip = 4 * U * dirt;
      return {
        node: shaderNode('photocopy', [
          e0, e1, e2, e3,
          box[0], box[1], w, h,
          reach, num(p, 'detail', 55) / 100, 0.42 - 0.38 * (num(p, 'contrast', 70) / 100), dirt,
          ink[0], ink[1], ink[2], num(p, 'brightness', 0) / 220 + 0.04,
          paper[0], paper[1], paper[2], seedOf(tick) % 331,
          slip * (chance(tick * 1.3) - 0.5), slip * (chance(tick * 1.9 + 2) - 0.5), U, 0,
        ], reach + slip + 1, [input]),
      };
    }

    case 'hologram': {
      const amount = num(p, 'amount', 100) / 100;
      if (amount <= 0) return null;
      const glitch = amount * (num(p, 'glitch', 50) / 100);
      const line = Math.max(1, num(p, 'size', 9) * k);
      const c = parseColor(str(p, 'color', '#3FD0FF'));
      const hit = burst(time, 1.6, 0.3, 2);
      const slip = glitch * hit * 0.16 * w;
      const split = amount * 3 * U;
      const tick = ticks(time, 24, 99991);
      const flick = 1 + glitch * (0.3 * (chance(tick * 1.7) - 0.7) - 0.25 * (chance(tick * 0.63) < 0.06 ? 1 : 0));
      const reach = slip + split * 3;
      return {
        node: shaderNode('hologram', [
          e0, e1, e2, e3,
          box[0], box[1], w, h,
          c[0], c[1], c[2], amount,
          1 / line, amount * (num(p, 'lines', 60) / 100) * 0.8 * visible(line), phase(time * 1.1), amount * (num(p, 'clear', 65) / 100),
          slip, ticks(time, 15), 1 + amount * (flick * 1.12 - 1), phase(time * 0.38),
          split, 34 * U, 2.2 * U, 0,
        ], reach + 2, [input]),
        grow: reach,
        holes: true,
      };
    }

    case 'raisedLines': {
      const size = Math.max(1.5, num(p, 'size', 18) * k);
      // Eleven lines are looked at, so none may rise over more than that.
      const height = Math.min(num(p, 'height', 110) * k, size * 10);
      const c = parseColor(str(p, 'color', '#74F2FF'));
      const background = num(p, 'background', 100) / 100;
      const soft = 2.5 * U;
      return {
        node: shaderNode('raisedLines', [
          e0, e1, e2, e3,
          cx, cy, size, height,
          c[0], c[1], c[2], num(p, 'own', 30) / 100,
          Math.min(num(p, 'width', 3.5) * k, size * 0.8), background, 0, soft,
        ], height + size + soft + 1, [input]),
        grow: height,
        ...(background < 1 ? { holes: true as const } : null),
      };
    }
  }
}
