/**
 * Native objects, per JS runtime.
 *
 * The UI runtime and the export runtime each get their own set, kept on that
 * runtime's `globalThis`; nothing here may live in module state, because
 * worklets copy module state instead of sharing it.
 *
 * - Runtime effects are compiled once.
 * - Paints come from a stack that is rewound every frame.
 * - What a layer can use again in the next frame is kept in its LayerCache.
 * - Everything else made for a frame (filters, shaders, paths) is handed to
 *   `track()` and released when the frame has been drawn. Waiting for the
 *   garbage collector would let native memory grow for thousands of frames.
 *
 * Making a filter or a shader is expensive in a way that profiles don't show:
 * react-native-skia tells Hermes that each one weighs 1 MB, and after about four
 * of them Hermes collects garbage, released or not. So use old ones where possible.
 */
import { Skia } from '@shopify/react-native-skia';
import type { SkColor, SkPaint, SkRuntimeEffect, SkRuntimeShaderBuilder } from '@shopify/react-native-skia';
import { programSource } from './sksl';
import type { ShaderKey } from './sksl';

type Disposable = { dispose?: () => void };
/** `sk` is the same colour the way Skia takes it, made when needed. */
type Rgba = [number, number, number, number] & { sk?: SkColor };

/** Parsed colours kept; an animated colour has a new one every frame. */
const COLORS_KEPT = 256;

export type RuntimeCache = {
  /** By the keys of the steps in it, joined with '+'. */
  effects: Record<string, SkRuntimeEffect>;
  builders: Record<string, SkRuntimeShaderBuilder>;
  colors: Record<string, Rgba>;
  colorCount: number;
  paints: SkPaint[];
  used: number;
  garbage: Disposable[];
  /** Nesting depth of frames, so a frame drawn inside another doesn't rewind it. */
  depth: number;
  /** Layers in the last frame, those in groups included. */
  drawn: number;
  /** Text layouts by key; see text.ts. */
  text: Record<string, unknown>;
  textCount: number;
  tick: number;
};

export function runtimeCache(): RuntimeCache {
  'worklet';
  const g = globalThis as unknown as { __motionCutCanvas?: RuntimeCache };
  let cache = g.__motionCutCanvas;
  if (!cache) {
    cache = {
      effects: {}, builders: {}, colors: {}, colorCount: 0, paints: [], used: 0, garbage: [], depth: 0, drawn: 0,
      text: {}, textCount: 0, tick: 0,
    };
    g.__motionCutCanvas = cache;
  }
  return cache;
}

/** Native objects have `dispose`, but not all of them (ParagraphBuilder doesn't). */
export function release(object: unknown): void {
  'worklet';
  if (!object) return;
  // Asking a native object for a method costs about as much as calling it: ask once.
  const dispose = (object as Disposable).dispose;
  if (dispose) dispose.call(object);
}

/** Releases `object` once the current frame is finished. */
export function track<T>(object: T): T {
  'worklet';
  runtimeCache().garbage.push(object as Disposable);
  return object;
}

export function beginFrame(): void {
  'worklet';
  const cache = runtimeCache();
  if (cache.depth === 0) {
    cache.used = 0;
    cache.drawn = 0;
  }
  cache.depth++;
  cache.tick++;
}

/** Skia keeps its own references to whatever was recorded, so this is safe right after drawing. */
export function endFrame(): void {
  'worklet';
  const cache = runtimeCache();
  cache.depth--;
  if (cache.depth > 0) return;
  cache.depth = 0;
  const garbage = cache.garbage;
  if (garbage.length === 0) return;
  cache.garbage = [];
  for (let i = garbage.length - 1; i >= 0; i--) release(garbage[i]);
}

/** A clean, anti-aliased paint. Valid until the end of the frame. */
export function takePaint(): SkPaint {
  'worklet';
  const cache = runtimeCache();
  let paint = cache.paints[cache.used];
  if (!paint) {
    paint = Skia.Paint();
    cache.paints[cache.used] = paint;
  }
  cache.used++;
  paint.reset();
  paint.setAntiAlias(true);
  return paint;
}

/** The compiled program of one step, or of several in one. */
export function getEffect(keys: ShaderKey[]): SkRuntimeEffect {
  'worklet';
  const cache = runtimeCache();
  const name = keys.length === 1 ? keys[0]! : keys.join('+');
  let effect = cache.effects[name];
  if (!effect) {
    const made = Skia.RuntimeEffect.Make(programSource(keys));
    if (!made) throw new Error(`Shader "${name}" does not compile`);
    effect = made;
    cache.effects[name] = made;
  }
  return effect;
}

/** Filters copy the builder they are made with, so one per program is enough. */
export function getBuilder(keys: ShaderKey[]): SkRuntimeShaderBuilder {
  'worklet';
  const cache = runtimeCache();
  const name = keys.length === 1 ? keys[0]! : keys.join('+');
  let builder = cache.builders[name];
  if (!builder) {
    builder = Skia.RuntimeShaderBuilder(getEffect(keys));
    cache.builders[name] = builder;
  }
  return builder;
}

function hexByte(s: string, at: number): number {
  'worklet';
  const v = parseInt(s.slice(at, at + 2), 16);
  return v >= 0 ? v : 0;
}

/** #RRGGBB or #RRGGBBAA → [r, g, b, a], 0..1. Anything else is transparent. Not to be written to. */
export function parseColor(value: string): Rgba {
  'worklet';
  const cache = runtimeCache();
  const known = cache.colors[value];
  if (known) return known;
  const parsed: Rgba =
    value.charAt(0) !== '#' || value.length < 7
      ? [0, 0, 0, 0]
      : [
          hexByte(value, 1) / 255,
          hexByte(value, 3) / 255,
          hexByte(value, 5) / 255,
          value.length >= 9 ? hexByte(value, 7) / 255 : 1,
        ];
  if (cache.colorCount >= COLORS_KEPT) {
    cache.colors = {};
    cache.colorCount = 0;
  }
  cache.colors[value] = parsed;
  cache.colorCount++;
  return parsed;
}

/**
 * SkColor. Native code turns the floats back into bytes by truncating, so each
 * value gets a quarter step on top to land on the byte it came from.
 */
export function skColor(r: number, g: number, b: number, a: number): SkColor {
  'worklet';
  const e = 0.25 / 255;
  return new Float32Array([Math.min(1, r + e), Math.min(1, g + e), Math.min(1, b + e), a >= 1 ? 1 : a <= 0 ? 0 : a + e]);
}

/** The SkColor of a hex colour. Not to be written to. */
export function hexColor(value: string, alpha = 1): SkColor {
  'worklet';
  const c = parseColor(value);
  if (alpha !== 1) return skColor(c[0], c[1], c[2], c[3] * alpha);
  c.sk = c.sk ?? skColor(c[0], c[1], c[2], c[3]);
  return c.sk;
}
