/**
 * Native objects, per JS runtime.
 *
 * The UI runtime and the export runtime each get their own set, kept on that
 * runtime's `globalThis`; nothing here may live in module state, because
 * worklets copy module state instead of sharing it.
 *
 * - Runtime effects are compiled once.
 * - Paints come from a stack that is rewound every frame.
 * - Everything else made for a frame (filters, shaders, paths) is handed to
 *   `track()` and released when the frame has been drawn. Waiting for the
 *   garbage collector would let native memory grow for thousands of frames.
 */
import { Skia } from '@shopify/react-native-skia';
import type { SkColor, SkPaint, SkRect, SkRuntimeEffect } from '@shopify/react-native-skia';
import { SHADERS } from './sksl';
import type { ShaderKey } from './sksl';

type Disposable = { dispose?: () => void };

export type RuntimeCache = {
  effects: Partial<Record<ShaderKey, SkRuntimeEffect>>;
  paints: SkPaint[];
  used: number;
  garbage: Disposable[];
  /** Nesting depth of frames, so a frame drawn inside another doesn't rewind it. */
  depth: number;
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
    cache = { effects: {}, paints: [], used: 0, garbage: [], depth: 0, text: {}, textCount: 0, tick: 0 };
    g.__motionCutCanvas = cache;
  }
  return cache;
}

/** Native objects have `dispose`, but not all of them (ParagraphBuilder doesn't). */
export function release(object: unknown): void {
  'worklet';
  const d = object as Disposable | null | undefined;
  if (d && typeof d.dispose === 'function') d.dispose();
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
  if (cache.depth === 0) cache.used = 0;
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

/**
 * Bounds for `canvas.saveLayer`. They must be a native rect: for a plain object
 * react-native-skia 2.6 keeps a pointer to a temporary that is already gone
 * (JsiSkCanvas.h, saveLayer). Other calls copy the rect and take plain objects.
 */
export function layerBounds(left: number, top: number, right: number, bottom: number): SkRect {
  'worklet';
  return track(Skia.XYWHRect(left, top, right - left, bottom - top));
}

export function getEffect(key: ShaderKey): SkRuntimeEffect {
  'worklet';
  const cache = runtimeCache();
  let effect = cache.effects[key];
  if (!effect) {
    const made = Skia.RuntimeEffect.Make(SHADERS[key].source);
    if (!made) throw new Error(`Shader "${key}" does not compile`);
    effect = made;
    cache.effects[key] = made;
  }
  return effect;
}

function hexByte(s: string, at: number): number {
  'worklet';
  const v = parseInt(s.slice(at, at + 2), 16);
  return v >= 0 ? v : 0;
}

/** #RRGGBB or #RRGGBBAA → [r, g, b, a], 0..1. Anything else is transparent. */
export function parseColor(value: string): [number, number, number, number] {
  'worklet';
  if (value.charAt(0) !== '#' || value.length < 7) return [0, 0, 0, 0];
  return [
    hexByte(value, 1) / 255,
    hexByte(value, 3) / 255,
    hexByte(value, 5) / 255,
    value.length >= 9 ? hexByte(value, 7) / 255 : 1,
  ];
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

export function hexColor(value: string, alpha = 1): SkColor {
  'worklet';
  const c = parseColor(value);
  return skColor(c[0], c[1], c[2], c[3] * alpha);
}
