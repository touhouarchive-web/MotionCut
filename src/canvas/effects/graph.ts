/**
 * Effects as data: a small graph of filter steps, built from a layer's resolved
 * effects. `backends.ts` turns it into Skia image filters.
 *
 * Sizes in a graph are raster px (layer px times `k`, the raster scale), so the
 * same project gives the same picture at preview and export resolution.
 */
import type { BlendMode as SkBlendMode, SkColor, SkPicture } from '@shopify/react-native-skia';
import type { ResolvedEffect } from '@/engine/types';
import { gradeUniforms } from '../colorMatrix';
import { hexColor, parseColor } from '../shaders/runtime';
import { SHADERS } from '../shaders/sksl';
import type { ShaderKey } from '../shaders/sksl';
import type { Box } from './space';

/** An input of null is the layer's own picture. */
export type FilterInput = FilterNode | null;
/** `built` holds the native filter while a graph is turned into one, so a node used twice is evaluated once. */
export type FilterNode = { built?: unknown } & (
  | {
      op: 'shader';
      /** Steps compiled into one program, first to last. Their uniforms follow each other. */
      keys: ShaderKey[];
      uniforms: number[];
      reach: number;
      inputs: FilterInput[];
      /**
       * Nothing visible lies outside. Skia can't know that of a shader, and would
       * run it (and the blur that follows) over a much larger, empty area.
       */
      bounds: Box | null;
    }
  | {
      op: 'blur';
      sigma: number;
      /** Edge of an opaque picture, which is repeated outwards; null for one with transparency around it. */
      rect: Box | null;
      input: FilterInput;
    }
  | { op: 'shadow'; dx: number; dy: number; sigma: number; color: SkColor; input: FilterInput }
  | { op: 'blend'; mode: SkBlendMode; back: FilterInput; front: FilterInput }
  | { op: 'picture'; picture: SkPicture; box: Box }
);

export type EffectGraph = {
  node: FilterInput;
  /** How far the result can reach outside the content, raster px. */
  spread: number;
  /** Colour-only: each output pixel depends on the same input pixel alone. */
  pointwise: boolean;
  /** Samples of the source per output pixel if every step were one draw; 99 = needs separate passes. */
  taps: number;
  /**
   * Neighbouring pixels may read far-apart places (blocks, bands). A GPU then
   * picks a tiny mipmap level along the breaks, which shows as thin lines.
   */
  jumps: boolean;
};

export type EffectContext = {
  /** Raster px per layer px. */
  k: number;
  /** Content rectangle, raster space. */
  box: Box;
  /** Everything the content may paint on, raster space. */
  ink: Box;
  /** The content is a solid rectangle (video, photo, a finished frame), so blurs keep its edge. */
  opaque: boolean;
  /** Nothing outside `box` can be seen: the content fills the frame. */
  fills: boolean;
  /** Layer-local time, seconds. */
  time: number;
};

const POINTWISE: Partial<Record<ShaderKey, true>> = {
  vignette: true,
  chromaKey: true,
  colorAdjust: true,
  grade: true,
  grain: true,
  tint: true,
};

type ShaderStep = Extract<FilterNode, { op: 'shader' }>;

/** Longest chain of steps in one program. */
const MAX_CHAIN = 6;

export function shaderNode(key: ShaderKey, uniforms: number[], reach: number, inputs: FilterInput[]): ShaderStep {
  'worklet';
  const input = inputs.length === 1 ? inputs[0]! : null;
  if (input && POINTWISE[key] && input.op === 'shader' && input.keys.length < MAX_CHAIN) {
    // Reads its own pixel only: one more step in the program before it, instead of one more pass.
    return {
      op: 'shader',
      keys: input.keys.concat(key),
      uniforms: input.uniforms.concat(uniforms),
      reach: input.reach,
      inputs: input.inputs,
      bounds: null,
    };
  }
  return { op: 'shader', keys: [key], uniforms, reach, inputs, bounds: null };
}

/** `box` grown by `by`, with some room, so that a layer moving by less than a pixel keeps its filter. */
function roomy(box: Box, by: number): Box {
  'worklet';
  return [
    Math.floor((box[0] - by) / 8) * 8, Math.floor((box[1] - by) / 8) * 8,
    Math.ceil((box[2] + by) / 8) * 8, Math.ceil((box[3] + by) / 8) * 8,
  ];
}

/** The same node, telling Skia where its picture ends. */
function bounded(node: FilterInput, bounds: Box): FilterInput {
  'worklet';
  if (node && node.op === 'shader') node.bounds = bounds;
  return node;
}

/** Do two graphs give the same picture? */
export function sameGraph(a: FilterInput, b: FilterInput): boolean {
  'worklet';
  if (a === b) return true;
  if (!a || !b || a.op !== b.op) return false;
  if (a.op === 'shader' && b.op === 'shader') {
    if (a.reach !== b.reach || a.keys.length !== b.keys.length || a.inputs.length !== b.inputs.length) return false;
    if (a.uniforms.length !== b.uniforms.length || (a.bounds === null) !== (b.bounds === null)) return false;
    for (let i = 0; i < a.uniforms.length; i++) if (a.uniforms[i] !== b.uniforms[i]) return false;
    for (let i = 0; i < a.keys.length; i++) if (a.keys[i] !== b.keys[i]) return false;
    if (a.bounds && b.bounds) for (let i = 0; i < 4; i++) if (a.bounds[i] !== b.bounds[i]) return false;
    for (let i = 0; i < a.inputs.length; i++) if (!sameGraph(a.inputs[i]!, b.inputs[i]!)) return false;
    return true;
  }
  if (a.op === 'blur' && b.op === 'blur') {
    if (a.sigma !== b.sigma || (a.rect === null) !== (b.rect === null)) return false;
    if (a.rect && b.rect) for (let i = 0; i < 4; i++) if (a.rect[i] !== b.rect[i]) return false;
    return sameGraph(a.input, b.input);
  }
  if (a.op === 'shadow' && b.op === 'shadow') {
    if (a.dx !== b.dx || a.dy !== b.dy || a.sigma !== b.sigma) return false;
    for (let i = 0; i < 4; i++) if (a.color[i] !== b.color[i]) return false;
    return sameGraph(a.input, b.input);
  }
  if (a.op === 'blend' && b.op === 'blend') return a.mode === b.mode && sameGraph(a.back, b.back) && sameGraph(a.front, b.front);
  return a.op === 'picture' && b.op === 'picture' && a.picture === b.picture;
}

function num(params: ResolvedEffect['params'], key: string, fallback: number): number {
  'worklet';
  const v = params[key];
  return typeof v === 'number' && v === v ? v : fallback;
}

function str(params: ResolvedEffect['params'], key: string, fallback: string): string {
  'worklet';
  const v = params[key];
  return typeof v === 'string' ? v : fallback;
}

/**
 * Radii to grow an outline by `width` in steps. A ring of samples leaves holes
 * when it is wider than what it grows, so each step is at most twice the
 * thickness reached so far.
 */
export function growSteps(width: number): number[] {
  'worklet';
  const steps: number[] = [];
  let left = width;
  let thickness = 1.5;
  while (left > 0.01 && steps.length < 6) {
    const r = steps.length === 5 ? left : Math.min(left, thickness * 2);
    steps.push(r);
    left -= r;
    thickness += 2 * r;
  }
  return steps;
}

/** Corner of `box` farthest from a point. */
function farthest(box: Box, x: number, y: number): number {
  'worklet';
  const dx = Math.max(Math.abs(box[0] - x), Math.abs(box[2] - x));
  const dy = Math.max(Math.abs(box[1] - y), Math.abs(box[3] - y));
  return Math.sqrt(dx * dx + dy * dy);
}

export function buildEffects(effects: ResolvedEffect[], ctx: EffectContext): EffectGraph {
  'worklet';
  const { k, box, ink, time } = ctx;
  const w = box[2] - box[0];
  const h = box[3] - box[1];
  const cx = (box[0] + box[2]) / 2;
  const cy = (box[1] + box[3]) / 2;
  let node: FilterInput = null;
  let spread = 0;
  let opaque = ctx.opaque;
  /** The frame is full of picture right up to its edges, so nothing can show around it. */
  let full = ctx.opaque && ctx.fills;
  let pointwise = true;
  let taps = 1;
  let jumps = false;

  for (let i = 0; i < effects.length; i++) {
    const effect = effects[i]!;
    const p = effect.params;
    const rect = opaque ? box : null;
    const r4 = opaque ? box : [0, 0, 0, 0];
    let next: FilterInput = node;
    let passes = false;

    switch (effect.type) {
      case 'gaussianBlur': {
        const sigma = (num(p, 'radius', 0) * k) / 2;
        if (sigma < 0.15) break;
        next = { op: 'blur', sigma, rect, input: rect ? node : bounded(node, roomy(ink, spread + 1)) };
        if (!opaque) spread += sigma * 3;
        passes = true;
        break;
      }
      case 'directionalBlur': {
        const d = num(p, 'distance', 0) * k;
        if (d < 0.5) break;
        const a = (num(p, 'angle', 0) * Math.PI) / 180;
        const ux = (Math.cos(a) * d) / 16;
        const uy = (Math.sin(a) * d) / 16;
        let input = node;
        if (d > 24) {
          input = shaderNode('directionalBlur', [r4[0]!, r4[1]!, r4[2]!, r4[3]!, ux / 16, uy / 16, 0, 0], d / 16 + 1, [node]);
        }
        next = shaderNode('directionalBlur', [r4[0]!, r4[1]!, r4[2]!, r4[3]!, ux, uy, 0, 0], d / 2 + 1, [input]);
        if (!opaque) spread += d / 2;
        passes = true;
        break;
      }
      case 'zoomBlur': {
        const range = (num(p, 'amount', 0) / 100) * 0.7;
        if (range < 0.002) break;
        const x = box[0] + (w * num(p, 'centerX', 50)) / 100;
        const y = box[1] + (h * num(p, 'centerY', 50)) / 100;
        const stretch = Math.exp(range / 2) - 1;
        const reach = (farthest(box, x, y) + spread) * stretch * 1.5 + 2;
        const fine = shaderNode('zoomBlur', [r4[0]!, r4[1]!, r4[2]!, r4[3]!, x, y, range / 256, 0], reach / 8 + 1, [node]);
        next = shaderNode('zoomBlur', [r4[0]!, r4[1]!, r4[2]!, r4[3]!, x, y, range / 16, 0], reach, [fine]);
        if (!opaque) spread += (farthest(box, x, y) + spread) * stretch;
        passes = true;
        break;
      }
      case 'chromaticAberration': {
        const amount = num(p, 'amount', 0) * k;
        if (amount < 0.05) break;
        const radial = num(p, 'radial', 0) / 100;
        const a = (num(p, 'angle', 0) * Math.PI) / 180;
        const straight = amount * (1 - radial);
        next = shaderNode(
          'chromaticAberration',
          [r4[0]!, r4[1]!, r4[2]!, r4[3]!, Math.cos(a) * straight, Math.sin(a) * straight, amount * radial, 0,
            cx, cy, 2 / Math.max(1, Math.sqrt(w * w + h * h)), 0],
          amount * 1.5 + 1,
          [node],
        );
        if (!opaque) spread += amount;
        break;
      }
      case 'glow': {
        const sigma = (num(p, 'radius', 0) * k) / 2;
        const intensity = num(p, 'intensity', 0) / 100;
        if (intensity <= 0) break;
        const tint = parseColor(str(p, 'color', '#FFFFFF'));
        const threshold = num(p, 'threshold', 0) / 100;
        // Light may spill over the edge of a picture that doesn't fill the frame.
        const keep = ctx.fills ? rect : null;
        // Bounded, both blurs ask for the same area of it, and Skia works it out only once.
        const bright = shaderNode('glowSource', [threshold, 0, 0, 0, tint[0], tint[1], tint[2], 0], 0, [node]);
        bright.bounds = opaque ? box : roomy(ink, spread + 1);
        const wide: FilterNode = sigma < 0.15 ? bright : { op: 'blur', sigma, rect: keep, input: bright };
        const tight: FilterNode = sigma < 0.6 ? bright : { op: 'blur', sigma: sigma * 0.25, rect: keep, input: bright };
        next = shaderNode('glowMix', [intensity, 0, 0, 0], 0, [node, wide, tight]);
        if (!keep) {
          spread += sigma * 3;
          if (sigma > 0.15) opaque = false;
        }
        passes = true;
        break;
      }
      case 'vignette': {
        const amount = num(p, 'amount', 0) / 100;
        if (Math.abs(amount) < 0.002) break;
        const c = amount > 0 ? parseColor(str(p, 'color', '#000000')) : [1, 1, 1, 1];
        const middle = 0.35 + (0.75 * num(p, 'size', 50)) / 100;
        const soft = Math.max(0.01, num(p, 'feather', 60) / 100) * 0.55;
        next = shaderNode(
          'vignette',
          [box[0], box[1], box[2], box[3], Math.abs(amount) * c[3]!, middle - soft, middle + soft, 0, c[0]!, c[1]!, c[2]!, 0],
          0,
          [node],
        );
        break;
      }
      case 'dropShadow': {
        const opacity = num(p, 'opacity', 0) / 100;
        if (opacity <= 0 || (opaque && full)) break;
        const d = num(p, 'distance', 0) * k;
        const a = (num(p, 'angle', 0) * Math.PI) / 180;
        const sigma = (num(p, 'blur', 0) * k) / 2;
        next = {
          op: 'shadow',
          dx: Math.cos(a) * d,
          dy: Math.sin(a) * d,
          sigma: sigma < 0.05 ? 0 : sigma,
          color: hexColor(str(p, 'color', '#000000'), Math.min(1, opacity)),
          input: bounded(node, roomy(ink, spread + 1)),
        };
        spread += d + sigma * 3;
        opaque = false;
        passes = true;
        break;
      }
      case 'border': {
        const width = num(p, 'width', 0) * k;
        const c = parseColor(str(p, 'color', '#FFFFFF'));
        if (width < 0.05 || c[3] <= 0 || (opaque && full)) break;
        let grown = node;
        const steps = growSteps(width);
        for (let s = 0; s < steps.length; s++) {
          const r = steps[s]!;
          grown = shaderNode(r > 20 ? 'growWide' : 'grow', [r, 0, 0, 0], r + 1, [grown]);
        }
        next = shaderNode('outline', [c[0], c[1], c[2], c[3]], 0, [node, grown]);
        spread += width + 1;
        opaque = false;
        passes = true;
        break;
      }
      case 'chromaKey': {
        const c = parseColor(str(p, 'color', '#00FF00'));
        const cb = -0.1146 * c[0] - 0.3854 * c[1] + 0.5 * c[2];
        const cr = 0.5 * c[0] - 0.4542 * c[1] - 0.0458 * c[2];
        const chroma = Math.sqrt(cb * cb + cr * cr);
        const grey = chroma < 0.06 ? 1 : 0;
        const strength = num(p, 'similarity', 0) / 100;
        if (strength <= 0) break;
        next = shaderNode(
          'chromaKey',
          [cb, cr, strength * 1.3, (num(p, 'smoothness', 0) / 100) * 0.7 + 0.02,
            Math.min(1, num(p, 'spill', 0) / 60), grey, grey ? 0 : 1 / chroma, 0, c[0], c[1], c[2], 0],
          0,
          [node],
        );
        // What is left has an outline of its own.
        full = false;
        break;
      }
      case 'colorAdjust': {
        const u = [
          num(p, 'brightness', 0) / 100, num(p, 'contrast', 0) / 100, num(p, 'saturation', 0) / 100, num(p, 'exposure', 0) / 100,
          num(p, 'temperature', 0) / 100, num(p, 'tint', 0) / 100, (num(p, 'hue', 0) * Math.PI) / 180, num(p, 'highlights', 0) / 100,
          num(p, 'shadows', 0) / 100, num(p, 'fade', 0) / 100, 0, 0,
        ];
        let used = false;
        for (let j = 0; j < u.length; j++) if (Math.abs(u[j]!) > 1e-4) used = true;
        if (used) next = shaderNode('colorAdjust', u, 0, [node]);
        break;
      }
      case 'filter': {
        const u = gradeUniforms(effect.preset, num(p, 'intensity', 80) / 100);
        if (u) next = shaderNode('grade', u, 0, [node]);
        break;
      }
      case 'grain': {
        const amount = num(p, 'amount', 0) / 100;
        if (amount <= 0) break;
        // 24 new patterns a second, the same ones at the same time on every render.
        const frame = Math.floor(Math.max(0, time) * 24 + 0.001);
        next = shaderNode(
          'grain',
          [box[0], box[1], 1 / Math.max(0.25, num(p, 'size', 2) * k), amount * 0.9, (frame * 37) % 997, (frame * 59) % 991, 0, 0],
          0,
          [node],
        );
        break;
      }
      case 'pixelate': {
        const size = num(p, 'size', 1) * k;
        if (size < 1.2) break;
        next = shaderNode('pixelate', [r4[0]!, r4[1]!, r4[2]!, r4[3]!, cx, cy, size, 0], size + 1, [node]);
        if (!opaque) spread += size;
        break;
      }
      case 'wave': {
        const amplitude = num(p, 'amplitude', 0) * k;
        if (amplitude < 0.05) break;
        const a = (num(p, 'angle', 0) * Math.PI) / 180;
        const turns = time * num(p, 'speed', 0);
        next = shaderNode(
          'wave',
          [r4[0]!, r4[1]!, r4[2]!, r4[3]!, Math.cos(a), Math.sin(a), amplitude,
            (Math.PI * 2) / Math.max(1, num(p, 'wavelength', 200) * k), cx, cy, (turns - Math.floor(turns)) * Math.PI * 2, 0],
          amplitude + 1,
          [node],
        );
        if (!opaque) spread += amplitude;
        break;
      }
      case 'glitch': {
        const amount = num(p, 'amount', 0) / 100;
        if (amount <= 0) break;
        const seed = Math.floor(Math.max(0, time) * num(p, 'speed', 0) + 0.001) % 997;
        const shift = amount * 0.22 * w;
        const split = amount * 0.02 * w;
        const reach = shift * 1.06 + split * 1.4;
        next = shaderNode(
          'glitch',
          [r4[0]!, r4[1]!, r4[2]!, r4[3]!, box[0], box[1], Math.max(1, num(p, 'blockSize', 40) * k), Math.min(1, amount), seed, shift, split, 0],
          reach + 1,
          [node],
        );
        if (!opaque) spread += reach;
        break;
      }
      case 'mosaicTile': {
        const columns = Math.max(1, Math.round(num(p, 'columns', 1)));
        const rows = Math.max(1, Math.round(num(p, 'rows', 1)));
        if (columns === 1 && rows === 1) break;
        next = shaderNode(
          'mosaicTile',
          [box[0], box[1], box[2], box[3], columns, rows, num(p, 'mirror', 0) >= 0.5 ? 1 : 0, 0],
          Math.max(w, h),
          [node],
        );
        // Tiles repeat the content rectangle only; what stuck out before is cut off.
        spread = 0;
        break;
      }
    }

    if (next === node) continue;
    node = next;
    if (passes || !next || next.op !== 'shader') {
      taps = 99;
      pointwise = false;
    } else {
      const last = next.keys[next.keys.length - 1]!;
      taps = Math.min(99, taps * SHADERS[last].taps);
      if (!POINTWISE[last]) pointwise = false;
      if (last === 'pixelate' || last === 'glitch') jumps = true;
    }
  }
  return { node, spread, pointwise, taps, jumps };
}
