import type { RevealEffect } from '@/engine/effects/reveal';
import type { ResolvedEffect } from '@/engine/types';
import { hexColor, parseColor } from '../../shaders/runtime';
import type { ShaderKey } from '../../shaders/sksl';
import { farthest, num, radians, shaderNode, str, ticks } from '../nodes';
import type { EffectTraits, FilterInput, PackEnv, PackStep } from '../nodes';
import type { Box } from '../space';

export const REVEAL_TRAITS: Record<RevealEffect, EffectTraits> = {
  linearWipe: {}, clockWipe: {}, irisReveal: {}, blindsReveal: {}, burnDissolve: {}, blockDissolve: {}, checkerWipe: {},
  rowReveal: {}, dotReveal: {}, brushReveal: {}, scanReveal: {}, blink: { moving: true }, gradientFade: {},
  outerGlow: { heavy: true },
  innerGlow: { heavy: true, keepsRect: true },
  innerShadow: { heavy: true, keepsRect: true },
  longShadow: { heavy: true },
  extrude: { heavy: true },
  bevel: { heavy: true, keepsRect: true },
  sticker: { heavy: true },
  doubleOutline: { heavy: true, keepsRect: true },
  hollowOutline: { heavy: true },
  neonTube: { heavy: true, moving: true },
  gradientFill: { keepsRect: true },
  roughEdges: { moving: true },
  softEdges: { heavy: true },
  roundCorners: {},
  lumaKey: {}, colorRangeKey: {},
  spillRemover: { keepsRect: true },
  matteCleaner: { heavy: true },
  invertAlpha: {}, cropEdges: {},
};

/**
 * Has a green-screen key been at work? What it leaves has an outline of its own,
 * though the picture still counts as a solid rectangle. Follows the picture
 * only (every step's first input): nodes are shared, and trying all ways through
 * the graph would take three times as long with every glow in it.
 */
function keyed(input: FilterInput): boolean {
  'worklet';
  let node = input;
  while (node && node.op !== 'picture') {
    if (node.op === 'shader') {
      if (node.keys.indexOf('chromaKey') >= 0) return true;
      node = node.inputs[0] ?? null;
    } else {
      node = node.op === 'blend' ? node.back : node.input;
    }
  }
  return false;
}

function blurred(input: FilterInput, sigma: number, rect: Box | null): FilterInput {
  'worklet';
  return sigma < 0.3 ? input : { op: 'blur', sigma, rect, input };
}

/** The outline moved out by `width`, in steps that leave no holes in something `thickness` thick. */
function grown(input: FilterInput, width: number, thickness: number): FilterInput {
  'worklet';
  let node = input;
  let left = width;
  let thick = thickness;
  for (let i = 0; i < 6 && left > 0.01; i++) {
    const r = i === 5 ? left : Math.min(left, thick * 2);
    node = shaderNode(r > 20 ? 'growWide' : 'grow', [r, 0, 0, 0], r + 1, [node]);
    left -= r;
    thick += 2 * r;
  }
  return node;
}

/** Drags a shape by (dx, dy) in passes of twelve samples; the samples end up about a pixel apart. */
function swept(key: 'longShadowSweep' | 'extrudeSweep', input: FilterInput, dx: number, dy: number, fade: number): FilterInput {
  'worklet';
  const length = Math.sqrt(dx * dx + dy * dy);
  const count = length <= 14 ? 12 : length <= 190 ? 144 : 1728;
  let node = input;
  for (let step = 1; step < count; step *= 12) {
    const f = step / count;
    node = shaderNode(key, [dx * f, dy * f, fade * f, step === 1 ? 1 : 0], length * f * 11 + 1, [node]);
  }
  return node;
}

/** Lightness, green-red and blue-yellow of a colour, as the shader of the same key works them out. */
function perceived(c: ArrayLike<number>): [number, number, number] {
  'worklet';
  const lin = (v: number) => {
    'worklet';
    return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  };
  const r = lin(c[0]!);
  const g = lin(c[1]!);
  const b = lin(c[2]!);
  const l = Math.cbrt(0.4122 * r + 0.5363 * g + 0.0515 * b + 1e-5);
  const m = Math.cbrt(0.2119 * r + 0.6807 * g + 0.1074 * b + 1e-5);
  const s = Math.cbrt(0.0883 * r + 0.2817 * g + 0.63 * b + 1e-5);
  return [0.2105 * l + 0.7936 * m - 0.0041 * s, 1.978 * l - 2.4286 * m + 0.4506 * s, 0.0259 * l + 0.7828 * m - 0.8087 * s];
}

/** How bright a neon tube is: it hums a little and now and then drops out. */
function flicker(time: number, amount: number): number {
  'worklet';
  if (amount <= 0) return 1;
  const rnd = (n: number) => {
    'worklet';
    const v = Math.sin(n * 127.1 + 311.7) * 43758.5453;
    return v - Math.floor(v);
  };
  const fine = ticks(time, 24, 4096);
  const slow = ticks(time, 2.5, 1024);
  const hum = 1 - amount * 0.22 * rnd(fine);
  // In some of the 0.4 s stretches the tube stutters.
  const stutter = rnd(slow + 0.37) < 0.15 + 0.45 * amount && rnd(fine + 0.71) < 0.45;
  return stutter ? hum * (1 - 0.85 * Math.min(1, amount * 1.6)) : hum;
}

const IRIS_COVERS = [1, 0.7071, 0.866, 0.44, 0.62];
const IRIS_PACE = [1, 1.3, 1, 2, 1.4];

export function buildReveal(effect: ResolvedEffect, env: PackEnv): PackStep | null {
  'worklet';
  const p = effect.params;
  const { k, box, w, h, cx, cy, input } = env;
  const type = effect.type as RevealEffect;
  const n = (key: string, fallback: number) => {
    'worklet';
    return num(p, key, fallback);
  };
  /** Part of 1, for a parameter in %. */
  const part = (key: string, fallback: number) => {
    'worklet';
    return num(p, key, fallback) / 100;
  };
  const own = (key: ShaderKey, uniforms: number[]) => {
    'worklet';
    return shaderNode(key, uniforms, 0, [input]);
  };

  const a = radians(n('angle', 0));
  const ux = Math.cos(a);
  const uy = Math.sin(a);
  /** What is already around the picture is revealed with it. */
  const bw = w + 2 * env.spread;
  const bh = h + 2 * env.spread;
  /** Length of the picture in the direction of the angle. */
  const extent = Math.max(1, Math.abs(ux) * bw + Math.abs(uy) * bh);
  const e = Math.min(1, Math.max(0, part('progress', 50)));
  const soft = Math.max(0, part('softness', 0));

  /** A solid rectangle: outlines can be worked out instead of looked for. */
  const solid = env.opaque && !keyed(input);
  /** A person cut out of a video goes on past the edge of the frame: no outline there. */
  const rect = env.opaque ? box : null;
  const c = parseColor(str(p, 'color', '#FFFFFF'));

  switch (type) {
    // ── Reveals: 0 % shows nothing, 100 % everything.
    case 'linearWipe': {
      if (e >= 1) return null;
      const f = Math.max(soft * 0.8, 1.4 / extent);
      const s = 1 / (extent * f);
      return { node: own('linearWipe', [ux * s, uy * s, (e * (1 + f) - 0.5) / f + (cx * ux + cy * uy) * s, 0]), holes: true };
    }
    case 'clockWipe': {
      if (e >= 1) return null;
      const hands = Math.max(1, Math.round(n('hands', 1)));
      return {
        node: own('clockWipe', [
          box[0] + w * part('centerX', 50), box[1] + h * part('centerY', 50), a - Math.PI / 2, hands,
          e, soft * 0.7, hands / (2 * Math.PI), 0,
        ]),
        holes: true,
      };
    }
    case 'irisReveal': {
      if (e >= 1) return null;
      const x = box[0] + w * part('centerX', 50);
      const y = box[1] + h * part('centerY', 50);
      const shape = Math.min(4, Math.max(0, n('shape', 1) - 1));
      const i = Math.floor(shape);
      const between = shape - i;
      const covers = IRIS_COVERS[i]! + (IRIS_COVERS[Math.min(4, i + 1)]! - IRIS_COVERS[i]!) * between;
      const pace = IRIS_PACE[i]! + (IRIS_PACE[Math.min(4, i + 1)]! - IRIS_PACE[i]!) * between;
      const far = farthest(box, x, y) + env.spread;
      const f = Math.max(1.4, soft * 0.6 * far);
      const size = Math.max(0.01, ((far + f) / covers) * Math.pow(e, pace));
      return { node: own('irisReveal', [x, y, 1 / size, size / f, ux, -uy, shape, 0]), holes: true };
    }
    case 'blindsReveal': {
      if (e >= 1) return null;
      const count = Math.max(1, Math.round(n('count', 9)));
      const s = count / extent;
      const late = part('stagger', 15) * 4;
      const f = Math.max(soft, 1.4 * s);
      return {
        node: own('blindsReveal', [
          ux * s, uy * s, count / 2 - (cx * ux + cy * uy) * s, Math.min(0.5, s),
          e * (1 + late), late / Math.max(1, count - 1), f, 0,
        ]),
        holes: true,
      };
    }
    case 'burnDissolve': {
      if (e >= 1) return null;
      // Part of the picture, so that a word or a small shape burns as well as a whole video.
      const size = Math.max(4, part('size', 34) * Math.sqrt(w * h));
      const edge = part('edge', 40) * 0.4;
      // The noise runs from -0.35 to 1.35, less of it where the direction counts. Few places
      // have its ends, so the first and last per cent go over them faster.
      const sweep = part('sweep', 0);
      const rough = 1 - 0.78 * sweep;
      const low = -0.35 * rough - 0.01;
      const high = 1.35 * rough + 0.78 * sweep + edge * 1.8 + 0.02;
      const x = 2 * e - 1;
      const level = low + (high - low) * (0.5 + 0.5 * (0.6 * x + 0.4 * x * x * x));
      return {
        node: own('burnDissolve', [
          cx - size * 31.7, cy - size * 17.3, 1 / size, level,
          c[0], c[1], c[2], edge,
          ux / extent, uy / extent, 0.5 - (cx * ux + cy * uy) / extent, sweep,
        ]),
        holes: true,
      };
    }
    case 'blockDissolve': {
      if (e >= 1) return null;
      const size = Math.max(2, n('size', 54) * k);
      const fade = Math.max(0.002, part('fade', 15) * 0.7);
      return {
        node: own('blockDissolve', [
          cx, cy, 1 / size, 0,
          (ux * size) / extent, (uy * size) / extent, 0.5, part('sweep', 55),
          e * (1 + fade), fade, 0, 0,
        ]),
        holes: true,
      };
    }
    case 'checkerWipe': {
      if (e >= 1) return null;
      const size = Math.max(2, w / Math.max(1, Math.round(n('columns', 8))));
      const across = Math.abs(ux) + Math.abs(uy);
      return {
        node: own('checkerWipe', [cx, cy, 1 / size, 0, ux / across, uy / across, Math.max(soft, 1.4 / size), e * 2]),
        holes: true,
      };
    }
    case 'rowReveal': {
      if (e >= 1) return null;
      const rows = Math.max(1, Math.round(n('rows', 4)));
      const wait = 1 - part('overlap', 0);
      const back = n('reverse', 0) >= 0.5;
      return {
        node: own('rowReveal', [
          back ? cx + bw / 2 : cx - bw / 2, (back ? -1 : 1) / bw, box[1], rows / h,
          e * (1 + (rows - 1) * wait), wait, Math.max(soft * 0.5, 1.4 / bw), Math.round(n('steps', 0)),
          rows - 1, 0, 0, 0,
        ]),
        holes: true,
      };
    }
    case 'dotReveal': {
      if (e >= 1) return null;
      const size = Math.max(3, n('size', 60) * k);
      const late = part('sweep', 70) * 3;
      // The dots lie on a grid turned by 45 degrees.
      const s = (size * Math.SQRT1_2) / extent;
      return {
        node: own('dotReveal', [
          cx, cy, 1 / size, Math.max(soft * 0.6, 1.4 / size),
          (ux - uy) * s, (ux + uy) * s, 0.5, 0,
          e * (1 + late), late, 0, 0,
        ]),
        holes: true,
      };
    }
    case 'brushReveal': {
      if (e >= 1) return null;
      const count = Math.max(1, Math.round(n('strokes', 4)));
      const across = Math.max(1, Math.abs(uy) * bw + Math.abs(ux) * bh);
      const s = count / across;
      const wait = 0.8;
      return {
        node: own('brushReveal', [
          ux / extent, uy / extent, 0.5 - (cx * ux + cy * uy) / extent, 0,
          -uy * s, ux * s, count / 2 - (-cx * uy + cy * ux) * s, Math.min(0.5, s),
          e * (1 + (count - 1) * wait), wait, 0.06 + part('rough', 50) * 0.7, Math.max(0.03, 2 / extent),
          count - 1, 0, 0, 0,
        ]),
        holes: true,
      };
    }
    case 'scanReveal': {
      if (e >= 1) return null;
      const glow = Math.max(0.5, n('glow', 110) * k * 0.5);
      const line = n('width', 5) * k * 0.6;
      // Starts and ends with its light outside.
      const room = glow * 5 + line * 2 + 2;
      return {
        node: own('scanReveal', [
          ux, uy, cx * ux + cy * uy - extent / 2 - room + e * (extent + 2 * room), 1 / glow,
          c[0], c[1], c[2], line > 0 ? 1 / Math.max(0.6, line) : 0,
          (Math.PI * 2) / Math.max(3, 7 * k), 0, 0, 0,
        ]),
        holes: true,
      };
    }
    case 'blink': {
      const amount = part('amount', 100);
      if (amount <= 0) return null;
      const turns = Math.max(0, env.time) * n('rate', 2) + 1e-4;
      const at = turns - Math.floor(turns);
      const on = part('on', 50);
      const fade = part('fade', 0);
      let seen = at < on ? 1 : 0;
      if (fade > 0.01 && on > 0 && on < 1) {
        // It comes up within the visible time and goes down within the hidden one.
        seen = at < on ? Math.min(1, at / (on * fade)) : Math.max(0, 1 - (at - on) / ((1 - on) * fade));
      }
      return { node: own('blink', [1 - amount * (1 - seen), 0, 0, 0]), holes: true };
    }
    case 'gradientFade': {
      const amount = part('amount', 100);
      if (amount <= 0) return null;
      const length = Math.max(1.4 / extent, part('length', 70));
      return {
        node: own('gradientFade', [
          ux / extent, uy / extent, 0.5 - (cx * ux + cy * uy) / extent, n('both', 0) >= 0.5 ? 1 : 0,
          amount, part('position', 60) - length / 2, 1 / length, 0,
        ]),
        holes: true,
      };
    }

    // ── Edges
    case 'outerGlow': {
      const sigma = (n('size', 70) * k) / 2;
      const strength = part('strength', 120);
      if (sigma < 0.3 || strength <= 0) return null;
      const grow = sigma * 3;
      if (solid) {
        return {
          node: shaderNode('outerGlowBox', [box[0], box[1], box[2], box[3], c[0], c[1], c[2], strength, sigma, sigma * 0.3, 0, 0], 0, [input]),
          grow, loose: true, passes: true,
        };
      }
      const wide = blurred(input, sigma, null);
      const tight = blurred(input, sigma * 0.3, null);
      return { node: shaderNode('outerGlow', [c[0], c[1], c[2], strength], 0, [input, wide, tight]), grow, loose: true, passes: true };
    }
    case 'innerGlow':
    case 'innerShadow': {
      const glow = type === 'innerGlow';
      const strength = glow ? part('strength', 100) : part('opacity', 75);
      const sigma = (glow ? n('size', 60) : n('softness', 30)) * k * 0.5;
      const d = glow ? 0 : n('distance', 18) * k;
      if (strength <= 0 || (sigma < 0.3 && Math.abs(d) < 0.3)) return null;
      const u = [ux * d, uy * d, glow ? 2 : 1.25, glow ? 1.4 : 1.15];
      if (solid) {
        return {
          node: own('edgeInsideBox', [box[0], box[1], box[2], box[3], c[0], c[1], c[2], strength, u[0]!, u[1]!, u[2]!, u[3]!, Math.max(0.4, sigma), 0, 0, 0]),
        };
      }
      return {
        node: shaderNode('edgeInside', [c[0], c[1], c[2], strength, u[0]!, u[1]!, u[2]!, u[3]!], Math.abs(d) + 1, [input, blurred(input, sigma, rect)]),
        passes: true,
      };
    }
    case 'longShadow': {
      const length = n('length', 260) * k;
      const opacity = part('opacity', 70);
      if (length < 0.5 || opacity <= 0) return null;
      const shape = swept('longShadowSweep', input, ux * length, uy * length, part('fade', 100));
      return { node: shaderNode('longShadow', [c[0], c[1], c[2], opacity], 0, [input, shape]), grow: length, loose: true, passes: true };
    }
    case 'extrude': {
      const depth = n('depth', 45) * k;
      if (depth < 0.5) return null;
      const shape = swept('extrudeSweep', input, ux * depth, uy * depth, 0.9);
      const apart = Math.max(1.5, 2.5 * k);
      return {
        node: shaderNode('extrude', [c[0], c[1], c[2], part('shading', 60) * 1.4, ux * depth, uy * depth, 1 / 0.9, apart], depth + apart + 1, [input, shape, blurred(input, Math.max(2, 4 * k), null)]),
        grow: depth, loose: true, passes: true,
      };
    }
    case 'bevel': {
      const size = n('size', 22) * k;
      const strength = part('strength', 70);
      if (size < 0.5 || strength <= 0) return null;
      if (solid) return { node: own('bevelBox', [box[0], box[1], box[2], box[3], ux, uy, strength, soft, 1 / size, 0, 0, 0]) };
      const sigma = Math.max(0.6, size * 0.5);
      return {
        node: shaderNode('bevel', [ux, uy, strength, soft, sigma, 1 / size, Math.max(1, sigma * 0.35), 0], sigma + 2, [input, blurred(input, sigma, rect)]),
        passes: true,
      };
    }
    case 'sticker': {
      const width = n('width', 18) * k;
      const sheen = part('sheen', 28);
      const shadow = part('shadow', 45);
      let node: FilterInput;
      if (solid) {
        node = own('stickerBox', [
          box[0], box[1], box[2], box[3], c[0], c[1], c[2], sheen,
          Math.min(width, Math.min(w, h) / 2), Math.min(width * 1.2, Math.min(w, h) / 2), width * 0.35, 0,
        ]);
      } else {
        const line = Math.min(width, Math.max(1.5, 3 * k));
        const border = width < 0.05 ? input : shaderNode('stickerBorder', [c[0], c[1], c[2], 0, line, line * 0.7071, 0, 0], line + 1, [input, grown(input, width, 1.5)]);
        node = sheen <= 0 ? border : shaderNode('sticker', [box[0] - width, box[1] - width, box[2] + width, box[3] + width, sheen, 0, 0, 0], 0, [border]);
      }
      let grow = solid ? 0 : width + 1;
      if (shadow > 0) {
        const drop = Math.max(width * 0.45, 3 * k);
        node = { op: 'shadow', dx: drop * 0.35, dy: drop, sigma: drop * 0.9, color: hexColor('#000000', Math.min(1, shadow)), input: node };
        grow += drop * 3.7;
      }
      return node === input ? null : { node, grow, loose: true, holes: true, passes: true };
    }
    case 'doubleOutline': {
      const c2 = parseColor(str(p, 'color2', '#FF2E7E'));
      const w1 = n('width', 10) * k;
      const w2 = n('width2', 12) * k;
      if (w1 + w2 < 0.05) return null;
      if (solid) {
        return {
          node: own('doubleOutlineBox', [
            box[0], box[1], box[2], box[3], c[0], c[1], c[2], 1, c2[0], c2[1], c2[2], 1,
            w1 < 0.05 ? w2 : w1 + w2, w2 < 0.05 ? -1 : w2, 0, 0,
          ]),
        };
      }
      const inner = grown(input, w1, 1.5);
      const outer = grown(inner, w2, 1.5 + 2 * w1);
      return {
        node: shaderNode('doubleOutline', [c[0], c[1], c[2], c[3], c2[0], c2[1], c2[2], c2[3]], 0, [input, inner, outer]),
        grow: w1 + w2 + 1, loose: true, passes: true,
      };
    }
    case 'hollowOutline': {
      const width = n('width', 7) * k;
      const fill = part('fill', 0);
      if (width < 0.05 && fill >= 1) return null;
      if (solid) {
        return {
          node: own('hollowOutlineBox', [box[0], box[1], box[2], box[3], c[0], c[1], c[2], c[3], width < 0.05 ? -1 : width, fill, 0, 0]),
          holes: true,
        };
      }
      return {
        node: shaderNode('hollowOutline', [c[0], c[1], c[2], c[3], fill, 0, 0, 0], 0, [input, grown(input, width, 1.5)]),
        grow: width + 1, loose: true, holes: true, passes: true,
      };
    }
    case 'neonTube': {
      const width = Math.max(1, n('width', 12) * k);
      const glow = Math.max(1, n('glow', 70) * k);
      const strength = part('strength', 100);
      const fill = part('fill', 0);
      const light = flicker(env.time, part('flicker', 25));
      if (solid) {
        const inset = Math.min(width * 1.5 + Math.min(w, h) * 0.05, Math.min(w, h) * 0.3);
        // A whole video isn't hollow: the tube hangs in front of it.
        const seen = 0.7 + 0.3 * fill;
        return {
          node: own('neonTubeBox', [
            box[0] + inset, box[1] + inset, box[2] - inset, box[3] - inset, c[0], c[1], c[2], light,
            Math.min(w, h) * 0.08, width / 2, n('glow', 70) > 0 ? 1.6 / glow : 1000, n('glow', 70) > 0 ? strength : 0, seen, 0, 0, 0,
          ]),
          holes: true,
        };
      }
      const ring = shaderNode('neonRing', [0, 0, 0, 0], 0, [input, grown(input, width, 1.5)]);
      const sigma = glow / 2;
      const halo = blurred(ring, sigma, null);
      return {
        node: shaderNode(
          'neonTube',
          [c[0], c[1], c[2], light, n('glow', 70) > 0 ? strength * Math.min(6, Math.max(0.6, (1.1 * sigma) / width)) : 0, fill, 0, 0],
          0,
          [input, blurred(ring, width * 0.27, null), halo],
        ),
        grow: width + sigma * 3, loose: true, holes: true, passes: true,
      };
    }
    case 'gradientFill': {
      const amount = part('amount', 100);
      if (amount <= 0) return null;
      const c2 = parseColor(str(p, 'color2', '#FFC23D'));
      const s = 1 / (extent * Math.max(0.01, part('length', 80)));
      return {
        node: own('gradientFill', [
          ux * s, uy * s, 0.5 - (cx * ux + cy * uy) * s, amount, c[0], c[1], c[2], part('detail', 60), c2[0], c2[1], c2[2], 0,
        ]),
      };
    }
    case 'roughEdges': {
      const amount = n('amount', 26) * k;
      const paper = n('paper', 9) * k;
      if (amount < 0.05 && paper < 0.05) return null;
      const seed = ticks(env.time, n('redraw', 0), 64) * 5.31;
      const size = Math.max(2, n('size', 90) * k);
      const u = [cx - size * 40, cy - size * 40, 2 / size, amount, c[0], c[1], c[2], paper, seed, 1 / Math.max(1, 2.5 * k), 0, 0];
      if (solid) return { node: own('roughEdgesBox', u.concat([box[0], box[1], box[2], box[3]])), holes: true };
      const reach = amount * 1.7 + paper * 1.75 + 1;
      return { node: shaderNode('roughEdges', u, reach, [input]), grow: amount * 1.2, holes: true, loose: true };
    }
    case 'softEdges': {
      const sigma = (n('size', 130) * k) / 2;
      const amount = part('amount', 100);
      if (sigma < 0.3 || amount <= 0) return null;
      if (solid) return { node: own('softEdgesBox', [box[0], box[1], box[2], box[3], sigma, amount, 0, 0]), holes: true };
      return { node: shaderNode('softEdges', [amount, 0, 0, 0], 0, [input, blurred(input, sigma, rect)]), holes: true, passes: true };
    }
    case 'roundCorners': {
      const most = Math.min(w, h) / 2;
      const inset = Math.min(n('inset', 0) * k, most * 0.98);
      const f = Math.max(1.4, n('softness', 0) * k);
      const wanted = n('radius', 90) * k;
      if (wanted < 0.05 && inset < 0.05 && f <= 1.4) return null;
      const smooth = part('smooth', 30);
      const radius = Math.max(0, Math.min(wanted * (1 + 0.35 * smooth), most - inset));
      return {
        node: own('roundCorners', [box[0] + inset, box[1] + inset, box[2] - inset, box[3] - inset, radius, 2 + 2.2 * smooth, 1 / f, 0]),
        holes: true,
      };
    }

    // ── Mattes
    case 'lumaKey': {
      const t = part('strength', 40);
      if (t <= 0) return null;
      const f = Math.max(0.01, soft * 0.8);
      return { node: own('lumaKey', [t * (1 + f) - f, 1 / f, n('light', 0) >= 0.5 ? 1 : 0, 0]), holes: true };
    }
    case 'colorRangeKey': {
      const range = part('range', 30);
      if (range <= 0) return null;
      const lab = perceived(c);
      return {
        node: own('colorRangeKey', [lab[0], lab[1], lab[2], 0, range * 0.5, 1 / Math.max(0.01, soft * 0.4), n('keep', 0) >= 0.5 ? 1 : 0, 0]),
        holes: true,
      };
    }
    case 'spillRemover': {
      const amount = part('amount', 100);
      const cb = -0.1146 * c[0] - 0.3854 * c[1] + 0.5 * c[2];
      const cr = 0.5 * c[0] - 0.4542 * c[1] - 0.0458 * c[2];
      const chroma = Math.sqrt(cb * cb + cr * cr);
      if (amount <= 0 || chroma < 0.02) return null;
      return { node: own('spillRemover', [cb / chroma, cr / chroma, amount, 1.3 - 1.25 * part('range', 50)]) };
    }
    case 'matteCleaner': {
      const choke = n('choke', 6) * k;
      const soften = n('soften', 4) * k;
      if (Math.abs(choke) < 0.05 && soften < 0.05) return null;
      if (solid) {
        const by = Math.max(0, choke - soften / 2);
        return {
          node: own('cropEdges', [box[0] + by, box[1] + by, box[2] - by, box[3] - by, 1 / Math.max(1.3, soften), 0, 0, 0]),
          holes: true,
        };
      }
      const f = Math.max(1.6, soften);
      // The blur is a measure of distance for about two of its sigmas.
      const sigma = Math.max(1, (Math.abs(choke) + f / 2) / 1.9);
      return {
        node: shaderNode('matteCleaner', [sigma, choke, 1 / f, 0], 0, [input, blurred(input, sigma, rect)]),
        grow: Math.max(0, f / 2 - choke) + 1, holes: true, loose: true, passes: true,
      };
    }
    case 'invertAlpha': {
      const margin = n('margin', 24) * k;
      const radius = Math.min(n('radius', 20) * k, Math.min(w, h) / 2 + margin);
      return {
        node: own('invertAlpha', [box[0] - margin, box[1] - margin, box[2] + margin, box[3] + margin, c[0], c[1], c[2], c[3], radius, 0, 0, 0]),
        grow: margin + 1, holes: true, loose: true, passes: true,
      };
    }
    case 'cropEdges': {
      const sides = [part('left', 12), part('top', 12), part('right', 12), part('bottom', 12)];
      if (sides[0]! + sides[1]! + sides[2]! + sides[3]! <= 0) return null;
      const f = Math.max(1.3, n('feather', 0) * k);
      // A side that isn't cropped isn't feathered either, and keeps what is outside.
      const free = (side: number) => {
        'worklet';
        return (f + env.spread + 2) * Math.max(0, 1 - side * 100);
      };
      return {
        node: own('cropEdges', [
          box[0] + w * sides[0]! - free(sides[0]!), box[1] + h * sides[1]! - free(sides[1]!),
          box[2] - w * sides[2]! + free(sides[2]!), box[3] - h * sides[3]! + free(sides[3]!),
          1 / f, 0, 0, 0,
        ]),
        holes: true,
      };
    }
  }
}
