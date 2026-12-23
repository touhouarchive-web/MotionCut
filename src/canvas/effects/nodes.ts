/** The steps an effect graph is made of, and what effects are written with. */
import type { BlendMode as SkBlendMode, SkColor, SkPicture } from '@shopify/react-native-skia';
import type { ResolvedEffect } from '@/engine/types';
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

/** Steps that read their own pixel only. */
export const POINTWISE: Partial<Record<ShaderKey, true>> = {
  vignette: true,
  chromaKey: true,
  colorAdjust: true,
  grade: true,
  grain: true,
  tint: true,
  ...(Object.fromEntries(Object.entries(SHADERS).flatMap(([key, s]) => (s.own ? [[key, true]] : []))) as Partial<Record<ShaderKey, true>>),
};

export type ShaderStep = Extract<FilterNode, { op: 'shader' }>;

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
export function roomy(box: Box, by: number): Box {
  'worklet';
  return [
    Math.floor((box[0] - by) / 8) * 8, Math.floor((box[1] - by) / 8) * 8,
    Math.ceil((box[2] + by) / 8) * 8, Math.ceil((box[3] + by) / 8) * 8,
  ];
}

/** The same node, telling Skia where its picture ends. */
export function bounded(node: FilterInput, bounds: Box): FilterInput {
  'worklet';
  if (node && node.op === 'shader') node.bounds = bounds;
  return node;
}

export function num(params: ResolvedEffect['params'], key: string, fallback: number): number {
  'worklet';
  const v = params[key];
  return typeof v === 'number' && v === v ? v : fallback;
}

export function str(params: ResolvedEffect['params'], key: string, fallback: string): string {
  'worklet';
  const v = params[key];
  return typeof v === 'string' ? v : fallback;
}

/** Corner of `box` farthest from a point. */
export function farthest(box: Box, x: number, y: number): number {
  'worklet';
  const dx = Math.max(Math.abs(box[0] - x), Math.abs(box[2] - x));
  const dy = Math.max(Math.abs(box[1] - y), Math.abs(box[3] - y));
  return Math.sqrt(dx * dx + dy * dy);
}

/** Degrees → radians. */
export function radians(degrees: number): number {
  'worklet';
  return (degrees * Math.PI) / 180;
}

/** A counter that goes up `rate` times a second, the same at the same time on every render. For seeds. */
export function ticks(time: number, rate: number, wrap = 997): number {
  'worklet';
  return Math.floor(Math.max(0, time) * rate + 0.001) % wrap;
}

/** What an effect of a pack knows about the picture it changes. Lengths are raster px. */
export type PackEnv = {
  /** Raster px per layer px. Multiply every parameter in px by it. */
  k: number;
  /** Seconds since the layer began. */
  time: number;
  /** The picture so far. */
  input: FilterInput;
  /** Content rectangle: the frame of a video or photo, the box of a shape or text. */
  box: Box;
  w: number;
  h: number;
  cx: number;
  cy: number;
  /** `box` while the picture is a solid rectangle, else four zeros. The usual `u0` for edge() and cover(). */
  edge: Box;
  opaque: boolean;
  /** How far the picture so far may already reach outside `box`. */
  spread: number;
};

/** The picture after one effect of a pack. Null in its place means that the effect changes nothing. */
export type PackStep = {
  node: FilterInput;
  /** How much farther out it can paint. Ignored while the picture is a solid rectangle, unless `loose`. */
  grow?: number;
  /** It took more than one pass (any step that isn't a shader with taps reads of `input`). */
  passes?: true;
  /** A solid rectangle may no longer be one: something shows outside it, or its outline changed. */
  loose?: true;
  /** Holes inside: whatever is behind may show through. */
  holes?: true;
};

export type EffectTraits = {
  /** Several passes: worth drawing on a kept picture, at lower quality when the phone is behind. */
  heavy?: true;
  /** A solid rectangle stays one (no holes, nothing outside). */
  keepsRect?: true;
  /** Changes with time alone, even without keyframes. */
  moving?: true;
  /** Neighbouring pixels may read far-apart places: blocks, bands, tiles. */
  jumps?: true;
};
