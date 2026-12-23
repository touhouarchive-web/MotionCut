import type { ColorEffect } from '@/engine/effects/color';
import type { ResolvedEffect } from '@/engine/types';
import { parseColor } from '../../shaders/runtime';
import { bounded, num, radians, roomy, shaderNode, str, ticks } from '../nodes';
import type { EffectTraits, FilterInput, PackEnv, PackStep } from '../nodes';

export const COLOR_TRAITS: Record<ColorEffect, EffectTraits> = {
  invert: { keepsRect: true },
  duotone: { keepsRect: true },
  gradientMap: { keepsRect: true },
  posterInks: { keepsRect: true, heavy: true },
  posterise: { keepsRect: true },
  threshold: { keepsRect: true },
  solarise: { keepsRect: true },
  acidColors: { keepsRect: true, moving: true },
  hueCycle: { keepsRect: true, moving: true },
  colorPulse: { keepsRect: true, moving: true },
  thermal: { keepsRect: true, heavy: true },
  nightVision: { keepsRect: true, moving: true },
  infrared: { keepsRect: true },
  dayForNight: { keepsRect: true },
  bleachBypass: { keepsRect: true },
  crossProcess: { keepsRect: true },
  levels: { keepsRect: true },
  richContrast: { keepsRect: true },
  vibrance: { keepsRect: true },
  colorBalance: { keepsRect: true },
  splitTone: { keepsRect: true },
  blackWhite: { keepsRect: true },
  channelSwap: { keepsRect: true },
  keepColor: { keepsRect: true },
  replaceColor: { keepsRect: true },
  tuneColor: { keepsRect: true },
  colorWipe: { keepsRect: true },
  colorOverlay: { keepsRect: true },
  gradientOverlay: { keepsRect: true },
};

type Vec3 = [number, number, number];

function linear(v: number): number {
  'worklet';
  return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
}

function luma(r: number, g: number, b: number): number {
  'worklet';
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** A colour in OKLab. */
function lab(hex: string): Vec3 {
  'worklet';
  const c = parseColor(hex);
  const r = linear(c[0]);
  const g = linear(c[1]);
  const b = linear(c[2]);
  const l = Math.cbrt(0.4122215 * r + 0.5363325 * g + 0.051446 * b);
  const m = Math.cbrt(0.2119035 * r + 0.6806995 * g + 0.107397 * b);
  const s = Math.cbrt(0.0883025 * r + 0.2817188 * g + 0.6299787 * b);
  return [
    0.2104543 * l + 0.7936178 * m - 0.0040721 * s,
    1.9779985 * l - 2.4285922 * m + 0.4505937 * s,
    0.0259040 * l + 0.7827718 * m - 0.8086758 * s,
  ];
}

/** What a colour adds to a grey of the same brightness, times `by`. */
function cast(hex: string, by: number): Vec3 {
  'worklet';
  const c = parseColor(hex);
  const y = luma(c[0], c[1], c[2]);
  return [(c[0] - y) * by, (c[1] - y) * by, (c[2] - y) * by];
}

/** A colour of light on linear values, half made up for the brightness it takes away. */
function light(hex: string): Vec3 {
  'worklet';
  const c = parseColor(hex);
  const r = linear(c[0]) + 0.004;
  const g = linear(c[1]) + 0.004;
  const b = linear(c[2]) + 0.004;
  const top = Math.max(r, g, b);
  const y = Math.sqrt(luma(r, g, b) / top) * top;
  return [r / y, g / y, b / y];
}

/** Direction in the CbCr plane, length and brightness of a colour. */
function hueOf(hex: string): { x: number; y: number; length: number; luma: number } {
  'worklet';
  const c = parseColor(hex);
  const cb = -0.1146 * c[0] - 0.3854 * c[1] + 0.5 * c[2];
  const cr = 0.5 * c[0] - 0.4542 * c[1] - 0.0458 * c[2];
  const length = Math.sqrt(cb * cb + cr * cr);
  return { x: length > 0 ? cb / length : 1, y: length > 0 ? cr / length : 0, length, luma: luma(c[0], c[1], c[2]) };
}

/** The first two uniforms of the shaders that pick a colour, and the inner distance for a colour without a hue. */
function picker(hex: string, range: number, softness: number): { uniforms: number[]; inner: number; grey: boolean } {
  'worklet';
  const c = parseColor(hex);
  const hue = hueOf(hex);
  if (hue.length < 0.035) {
    const outer = 0.08 + (0.9 * range) / 100;
    return { uniforms: [1, 0, 0, 0, c[0], c[1], c[2], outer], inner: outer * (0.95 - (0.95 * softness) / 100), grey: true };
  }
  const inner = 2 + 1.18 * range;
  const outer = Math.min(180, inner + 3 + 0.57 * softness);
  return { uniforms: [hue.x, hue.y, Math.cos(radians(outer)), Math.cos(radians(inner)), 0, 0, 0, 0], inner: 0, grey: false };
}

/** 0..1, wherever a counter of turns has got to. */
function wrap(turns: number): number {
  'worklet';
  return turns - Math.floor(turns);
}

/** The picture so far, softened. */
function softened(env: PackEnv, radius: number): FilterInput {
  'worklet';
  const sigma = (radius * env.k) / 2;
  if (sigma < 0.15) return env.input;
  if (env.opaque) return { op: 'blur', sigma, rect: env.box, input: env.input };
  // Letters and strokes may stick out of the box a little.
  const room = env.spread + 1 + 0.25 * Math.min(env.w, env.h);
  return { op: 'blur', sigma, rect: null, input: bounded(env.input, roomy(env.box, room)) };
}

export function buildColor(effect: ResolvedEffect, env: PackEnv): PackStep | null {
  'worklet';
  const p = effect.params;
  const { k, box, w, h, cx, cy, time, input } = env;
  const amount = num(p, 'amount', 100) / 100;
  switch (effect.type as ColorEffect) {
    case 'invert': {
      if (amount <= 0) return null;
      return { node: shaderNode('invert', [amount, 0, 0, 0], 0, [input]) };
    }
    case 'duotone': {
      if (amount <= 0) return null;
      const power = 1 + (1.6 * num(p, 'contrast', 30)) / 100;
      return {
        node: shaderNode('duotone', [...lab(str(p, 'dark', '#2A1275')), power, ...lab(str(p, 'light', '#5CF0B4')), amount], 0, [input]),
      };
    }
    case 'gradientMap': {
      if (amount <= 0) return null;
      const middle = 0.5 - (0.35 * num(p, 'balance', 0)) / 100;
      return {
        node: shaderNode(
          'gradientMap',
          [...lab(str(p, 'dark', '#0B1F4B')), middle, ...lab(str(p, 'mid', '#E23E78')), amount, ...lab(str(p, 'light', '#FFEBB0')), 0],
          0,
          [input],
        ),
      };
    }
    case 'posterInks': {
      const gamma = Math.pow(2, (-1.2 * num(p, 'balance', 0)) / 100);
      return {
        node: shaderNode(
          'posterInks',
          [...lab(str(p, 'ink1', '#17204D')), gamma, ...lab(str(p, 'ink2', '#D8334A')), 0.012,
            ...lab(str(p, 'ink3', '#F6A13C')), 0, ...lab(str(p, 'ink4', '#FFF1D0')), 0],
          0,
          [input, softened(env, num(p, 'smooth', 5))],
        ),
        passes: true,
      };
    }
    case 'posterise': {
      if (amount <= 0) return null;
      const levels = Math.max(2, num(p, 'levels', 5));
      const whole = Math.floor(levels);
      return {
        node: shaderNode(
          'posterise',
          [whole, levels - whole, 0.02 + (0.48 * num(p, 'softness', 10)) / 100, amount, num(p, 'color', 110) / 100, 0, 0, 0],
          0,
          [input],
        ),
      };
    }
    case 'threshold': {
      if (amount <= 0) return null;
      const half = 0.004 + (0.5 * num(p, 'softness', 6)) / 100;
      // All light at 0, all dark at 100, however soft the edge.
      const middle = -half + (num(p, 'level', 55) / 100) * (1 + 2 * half);
      return {
        node: shaderNode(
          'threshold',
          [...lab(str(p, 'dark', '#000000')), middle - half, ...lab(str(p, 'light', '#FFFFFF')), middle + half, amount, 0, 0, 0],
          0,
          [input],
        ),
      };
    }
    case 'solarise': {
      if (amount <= 0) return null;
      return { node: shaderNode('solarise', [num(p, 'point', 60) / 100, num(p, 'color', 75) / 100, amount, 0], 0, [input]) };
    }
    case 'acidColors': {
      if (amount <= 0) return null;
      const phase = wrap(num(p, 'hue', 0) / 360 - time * num(p, 'speed', 0.25));
      return { node: shaderNode('acidColors', [num(p, 'bands', 1.6), phase, num(p, 'shading', 45) / 100, amount], 0, [input]) };
    }
    case 'hueCycle': {
      if (amount <= 0) return null;
      const a = radians(num(p, 'angle', 30));
      const way = Math.max(1, Math.abs(Math.cos(a)) * w + Math.abs(Math.sin(a)) * h);
      const turns = num(p, 'spread', 60) / 100 / way;
      const phase = wrap(num(p, 'hue', 0) / 360 - time * num(p, 'speed', 0.3));
      return {
        node: shaderNode('hueCycle', [cx, cy, Math.cos(a) * turns, Math.sin(a) * turns, phase, amount, num(p, 'color', 130) / 100, 0], 0, [input]),
      };
    }
    case 'colorPulse': {
      if (amount <= 0) return null;
      const wave = 0.5 - 0.5 * Math.cos(2 * Math.PI * wrap(time * num(p, 'speed', 1)));
      const steep = Math.max(0, Math.min(1, 0.5 + (wave - 0.5) / (1 - (0.96 * num(p, 'snap', 20)) / 100)));
      const t = steep * steep * (3 - 2 * steep);
      const a = light(str(p, 'first', '#FF8A3C'));
      const b = light(str(p, 'second', '#3C78FF'));
      return {
        node: shaderNode(
          'colorPulse',
          [1 + (a[0] + (b[0] - a[0]) * t - 1) * amount, 1 + (a[1] + (b[1] - a[1]) * t - 1) * amount,
            1 + (a[2] + (b[2] - a[2]) * t - 1) * amount, 0],
          0,
          [input],
        ),
      };
    }
    case 'thermal': {
      if (amount <= 0) return null;
      return {
        node: shaderNode(
          'thermal',
          [(0.5 * num(p, 'heat', 0)) / 100, 1 + (1.5 * num(p, 'contrast', 40)) / 100, num(p, 'warm', 60) / 100, num(p, 'rainbow', 0) / 100,
            amount, 0, 0, 0],
          0,
          [input, softened(env, num(p, 'smooth', 8))],
        ),
        passes: true,
      };
    }
    case 'nightVision': {
      if (amount <= 0) return null;
      const c = parseColor(str(p, 'color', '#4DFF6A'));
      const grain = 2.5 * k;
      const line = 6 * k;
      const frame = ticks(time, 24);
      return {
        node: shaderNode(
          'nightVision',
          [c[0], c[1], c[2], Math.pow(2, -0.5 + (4 * num(p, 'gain', 50)) / 100),
            cx, cy, 2 / Math.max(1, w), 2 / Math.max(1, h),
            // Grain finer than a pixel evens out, and so do lines closer together than two.
            (num(p, 'noise', 45) / 100) * Math.min(1, grain) * 2, 1 / Math.max(1, grain), (frame * 37) % 499, (frame * 59) % 491,
            num(p, 'lines', 40) / 100, Math.max(0, Math.min(1, (line - 2) / 2)), (2 * Math.PI) / Math.max(2, line), box[1],
            num(p, 'edges', 65) / 100, wrap(time * 0.35), amount, 0],
          0,
          [input],
        ),
      };
    }
    case 'infrared': {
      if (amount <= 0) return null;
      return {
        node: shaderNode(
          'infrared',
          [...cast(str(p, 'leaves', '#FF5C96'), 1), num(p, 'bright', 50) / 100, num(p, 'sky', 50) / 100, amount, 0, 0],
          0,
          [input],
        ),
      };
    }
    case 'dayForNight': {
      if (amount <= 0) return null;
      return {
        node: shaderNode(
          'dayForNight',
          [...light(str(p, 'moon', '#7FA0E8')), Math.pow(2, -0.4 - (3.4 * num(p, 'darkness', 50)) / 100), num(p, 'color', 30) / 100, amount, num(p, 'lights', 30) / 100, 0],
          0,
          [input],
        ),
      };
    }
    case 'bleachBypass': {
      if (amount <= 0) return null;
      return { node: shaderNode('bleachBypass', [num(p, 'silver', 60) / 100, num(p, 'contrast', 70) / 100, amount, 0], 0, [input]) };
    }
    case 'crossProcess': {
      if (amount <= 0) return null;
      const contrast = num(p, 'contrast', 50) / 100;
      const tint = (0.09 * num(p, 'cast', -25)) / 100;
      return {
        node: shaderNode(
          'crossProcess',
          [1 + 1.1 * contrast, 1 + 0.8 * contrast, 0.35 + 0.65 * contrast, amount, tint, -tint, tint, 0],
          0,
          [input],
        ),
      };
    }
    case 'levels': {
      const black = num(p, 'black', 10) / 100;
      const range = Math.max(0.01, num(p, 'white', 88) / 100 - black);
      const gamma = Math.pow(2, (-1.6 * num(p, 'mid', 0)) / 100);
      const outBlack = num(p, 'outBlack', 0) / 100;
      const outRange = num(p, 'outWhite', 100) / 100 - outBlack;
      if (black === 0 && range === 1 && gamma === 1 && outBlack === 0 && outRange === 1) return null;
      return {
        node: shaderNode('levels', [black, 1 / range, gamma, Math.max(0, Math.min(1, 1 / range - 1)), outBlack, outRange, 0, 0], 0, [input]),
      };
    }
    case 'richContrast': {
      if (amount <= 0) return null;
      return {
        node: shaderNode(
          'richContrast',
          [1 + 1.3 * amount, num(p, 'middle', 48) / 100, (amount * num(p, 'color', 25)) / 100, num(p, 'highlights', 50) / 100,
            num(p, 'skin', 60) / 100, 0, 0, 0],
          0,
          [input],
        ),
      };
    }
    case 'vibrance': {
      const vibrance = num(p, 'amount', 65) / 100;
      const saturation = num(p, 'saturation', 0) / 100;
      if (vibrance === 0 && saturation === 0) return null;
      return {
        node: shaderNode(
          'vibrance',
          [vibrance, saturation > 0 ? 1 + 1.3 * saturation : 1 + saturation, num(p, 'skin', 70) / 100, 0],
          0,
          [input],
        ),
      };
    }
    case 'colorBalance': {
      const uniforms: number[] = [];
      let used = false;
      const zones = ['shadow', 'mid', 'light'];
      for (let i = 0; i < 3; i++) {
        const warm = num(p, zones[i]! + 'Warm', 0) / 100;
        const tint = num(p, zones[i]! + 'Tint', 0) / 100;
        if (warm !== 0 || tint !== 0) used = true;
        uniforms.push(0.24 * warm + 0.12 * tint, 0.03 * warm - 0.16 * tint, -0.27 * warm + 0.12 * tint, 0);
      }
      return used ? { node: shaderNode('colorBalance', uniforms, 0, [input]) } : null;
    }
    case 'splitTone': {
      if (amount <= 0) return null;
      return {
        node: shaderNode(
          'splitTone',
          [...cast(str(p, 'dark', '#5A2CA8'), 0.75 * amount), 0.5 - (0.4 * num(p, 'balance', 0)) / 100,
            ...cast(str(p, 'light', '#FFC458'), 0.6 * amount), 0],
          0,
          [input],
        ),
      };
    }
    case 'blackWhite': {
      return {
        node: shaderNode(
          'blackWhite',
          [num(p, 'reds', 60) / 100, num(p, 'yellows', 85) / 100, num(p, 'greens', 45) / 100, 0,
            num(p, 'cyans', 40) / 100, num(p, 'blues', 5) / 100, num(p, 'magentas', 60) / 100, 0],
          0,
          [input],
        ),
      };
    }
    case 'channelSwap': {
      const rb = num(p, 'redBlue', 100) / 100;
      const rg = num(p, 'redGreen', 0) / 100;
      const gb = num(p, 'greenBlue', 0) / 100;
      if (rb <= 0 && rg <= 0 && gb <= 0) return null;
      // Red with blue, then red with green, then green with blue: together every order is possible.
      const r0 = [1 - rb, 0, rb];
      const b0 = [rb, 0, 1 - rb];
      const r1 = [r0[0]! * (1 - rg), rg, r0[2]! * (1 - rg)];
      const g1 = [r0[0]! * rg, 1 - rg, r0[2]! * rg];
      const row = (a: number[], b: number[], t: number) => {
        'worklet';
        return [a[0]! + (b[0]! - a[0]!) * t, a[1]! + (b[1]! - a[1]!) * t, a[2]! + (b[2]! - a[2]!) * t];
      };
      return {
        node: shaderNode('channelSwap', [...r1, num(p, 'keep', 50) / 100, ...row(g1, b0, gb), 0, ...row(b0, g1, gb), 0], 0, [input]),
      };
    }
    case 'keepColor': {
      const pick = picker(str(p, 'color', '#E02828'), num(p, 'range', 8), num(p, 'softness', 15));
      return {
        node: shaderNode(
          'keepColor',
          [...pick.uniforms, 1 + num(p, 'boost', 20) / 100, num(p, 'rest', 0) / 100, pick.inner, 0],
          0,
          [input],
        ),
      };
    }
    case 'replaceColor': {
      if (amount <= 0) return null;
      const from = hueOf(str(p, 'from', '#D03030'));
      const to = hueOf(str(p, 'to', '#1F6FE0'));
      const pick = picker(str(p, 'from', '#D03030'), num(p, 'range', 8), num(p, 'softness', 15));
      const match = num(p, 'match', 50) / 100;
      const y0 = Math.max(0.04, Math.min(0.96, from.luma));
      const y1 = Math.max(0.04, Math.min(0.96, to.luma));
      let power = Math.exp(match * Math.log(Math.log(y1) / Math.log(y0)));
      if (pick.grey) {
        // White has no brightness to spare for a colour: it is scaled down, not bent.
        const scale = Math.exp(match * Math.log(y1 / y0));
        pick.uniforms[0] = Math.min(1, scale);
        power = scale < 1 ? 1 : power;
      }
      const add = pick.grey ? to.length / Math.max(0.15, to.luma) : 0;
      return {
        node: shaderNode(
          'replaceColor',
          [...pick.uniforms, from.x * to.x + from.y * to.y, from.x * to.y - from.y * to.x,
            pick.grey ? 0 : Math.min(4, to.length / from.length), Math.max(0.15, Math.min(6, power)),
            pick.inner, amount, to.x * add, to.y * add],
          0,
          [input],
        ),
      };
    }
    case 'tuneColor': {
      const turn = num(p, 'hue', -30);
      const saturation = num(p, 'saturation', 40) / 100;
      const brightness = num(p, 'brightness', -20) / 100;
      if (turn === 0 && saturation === 0 && brightness === 0) return null;
      const pick = picker(str(p, 'color', '#3F7FD0'), num(p, 'range', 25), num(p, 'softness', 40));
      // In the CbCr plane red, yellow, green follow each other the other way round.
      const a = radians(turn);
      return {
        node: shaderNode(
          'tuneColor',
          [...pick.uniforms, Math.cos(a), Math.sin(a), saturation > 0 ? 1 + 1.5 * saturation : 1 + saturation, Math.pow(2, -1.5 * brightness),
            pick.inner, 0, 0, 0],
          0,
          [input],
        ),
      };
    }
    case 'colorWipe': {
      const progress = num(p, 'progress', 50) / 100;
      const grey = num(p, 'grey', 100) / 100;
      if (progress >= 1 || grey <= 0) return null;
      const a = radians(num(p, 'angle', 0));
      const way = Math.max(1, Math.abs(Math.cos(a)) * w + Math.abs(Math.sin(a)) * h);
      const soft = 0.004 + num(p, 'softness', 25) / 100;
      const start = progress * (1 + soft) - soft;
      return {
        node: shaderNode(
          'colorWipe',
          [cx, cy, Math.cos(a) / way, Math.sin(a) / way,
            start, start + soft, Math.max(0, Math.min(1, num(p, 'round', 0))), 2 / Math.max(1, Math.sqrt(w * w + h * h)),
            grey, 0, 0, 0],
          0,
          [input],
        ),
      };
    }
    case 'colorOverlay': {
      const c = parseColor(str(p, 'color', '#FF4F2E'));
      if (amount * c[3] <= 0) return null;
      return {
        node: shaderNode(
          'colorOverlay',
          [c[0], c[1], c[2], amount * c[3], num(p, 'light', -35) / 100, num(p, 'flat', 0) / 100, 0, 0],
          0,
          [input],
        ),
      };
    }
    case 'gradientOverlay': {
      if (amount <= 0) return null;
      const a = radians(num(p, 'angle', 45));
      const way = Math.max(1, Math.abs(Math.cos(a)) * w + Math.abs(Math.sin(a)) * h);
      return {
        node: shaderNode(
          'gradientOverlay',
          [...lab(str(p, 'first', '#FF2E7E')), num(p, 'light', -20) / 100, ...lab(str(p, 'second', '#2B6BFF')), amount,
            cx, cy, Math.cos(a) / way, Math.sin(a) / way, num(p, 'position', 0) / 100, 0, 0, 0],
          0,
          [input],
        ),
      };
    }
  }
}
