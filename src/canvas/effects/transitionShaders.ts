/**
 * Transitions that need both pictures at once, as steps of a filter graph: the
 * outgoing clip is the layer the graph is applied to (an input of null), the
 * incoming one comes as a picture. The SkSL is in shaders/transitions.ts, with
 * the meaning of the uniforms.
 *
 * All timing is here, as a pure function of the progress. Both ends must be the
 * plain clips, and nothing may arrive there with speed left, or it shows as a jolt.
 */
import type { TransitionType } from '@/engine/types';
import { TRANSITION_SHADERS } from '../shaders/transitions';
import { shaderNode } from './nodes';
import type { FilterInput, FilterNode } from './nodes';
import { invert3, mul3, translate3 } from './space';
import type { Box, Mat3 } from './space';
import { transitionSide } from './transitions';

type Key = keyof typeof TRANSITION_SHADERS;

/** Where and on what a transition is drawn. Lengths are raster px. */
export type PairSpace = {
  /** The part of the frame the two clips fill, whole px. */
  window: Box;
  /** The whole composition. */
  frame: Box;
  /** Both clips are solid rectangles. */
  solid: boolean;
};

/** Half the time the shutter is open, as a part of the transition. */
const SHUTTER = 0.034;
const FAR = 1e6;

function clamp01(t: number): number {
  'worklet';
  return t < 0 ? 0 : t > 1 ? 1 : t;
}

function smooth(from: number, to: number, t: number): number {
  'worklet';
  const u = clamp01((t - from) / (to - from));
  return u * u * (3 - 2 * u);
}

/** Slow, fast, slow; the higher `n`, the faster the middle. */
function inOut(t: number, n: number): number {
  'worklet';
  const u = clamp01(t);
  return u < 0.5 ? Math.pow(2 * u, n) / 2 : 1 - Math.pow(2 - 2 * u, n) / 2;
}

/** 0 at both ends, 1 in between. */
function ends(p: number, width: number): number {
  'worklet';
  return smooth(0, width, p) * smooth(0, width, 1 - p);
}

/** A swing that dies out: 0 at both ends of 0..1. */
function ring(t: number, turns: number, decay: number): number {
  'worklet';
  const u = clamp01(t);
  return Math.sin(u * turns * 2 * Math.PI) * Math.exp(-decay * u) * (1 - u) * (1 - u);
}

/** How far a slide has come: 0 = the old clip in place, 1 = the new one. */
function travel(type: TransitionType, p: number): number {
  'worklet';
  if (type === 'pushBounce') {
    const hit = 0.36;
    if (p < hit) return Math.pow(clamp01(p / hit), 2.6);
    return 1 + 0.17 * ring((p - hit) / (1 - hit), 1.5, 2.2);
  }
  if (type === 'frameRoll') return inOut(p, 2.6);
  // A whip that runs a little too far and comes back.
  const back = Math.sin(clamp01((p - 0.62) / 0.38) * Math.PI);
  return inOut(p, 4) + 0.022 * back * back;
}

/** Scale (as a logarithm), turn (radians) and shift (short sides) of both clips. */
type Moves = { a: [number, number, number, number]; b: [number, number, number, number]; mix: number };

function moves(type: TransitionType, at: number): Moves {
  'worklet';
  const p = clamp01(at);
  switch (type) {
    case 'pullIn':
    case 'pullOut': {
      const size = type === 'pullIn' ? 1.35 : -1.35;
      const e = inOut(p, 3.4) + 0.02 * Math.pow(Math.sin(clamp01((p - 0.62) / 0.38) * Math.PI), 2);
      return { a: [size * e, 0, 0, 0], b: [size * (e - 1), 0, 0, 0], mix: smooth(0.44, 0.56, p) };
    }
    case 'punchZoom': {
      const cut = 0.36;
      const rush = Math.pow(clamp01(p / cut), 3);
      const x = clamp01((p - cut) / (1 - cut));
      const swing = Math.exp(-5.5 * x) * Math.cos(x * 2.5 * Math.PI) * (1 - x) * (1 - x);
      return { a: [0.42 * rush, 0, 0, 0], b: [0.55 * swing, 0.05 * swing, 0, 0], mix: p < cut ? 0 : 1 };
    }
    case 'whirlRight':
    case 'whirlLeft': {
      const turn = (type === 'whirlRight' ? 1 : -1) * 3.5;
      const e = inOut(p, 3);
      const out = 0.28 * Math.pow(Math.sin(p * Math.PI), 2);
      return { a: [out, turn * e, 0, 0], b: [out, turn * (e - 1), 0, 0], mix: smooth(0.45, 0.55, p) };
    }
    case 'shakeCut': {
      const s = Math.pow(Math.sin(p * Math.PI), 1.5);
      const x = 0.62 * Math.sin(p * 39) + 0.38 * Math.sin(p * 67 + 1.3);
      const y = 0.6 * Math.sin(p * 47 + 2.1) + 0.4 * Math.sin(p * 71 + 0.4);
      const m: [number, number, number, number] = [0.07 * s, 0.05 * s * Math.sin(p * 43 + 0.7), 0.075 * s * x, 0.075 * s * y];
      return { a: m, b: m, mix: p < 0.5 ? 0 : 1 };
    }
    case 'radialBlur': {
      const e = inOut(p, 2);
      return { a: [0.16 * e, 0, 0, 0], b: [0.16 * (e - 1), 0, 0, 0], mix: smooth(0.25, 0.75, p) };
    }
    default: {
      const e = inOut(p, 2);
      return { a: [0, 0, -0.12 * e, 0], b: [0, 0, 0.12 * (1 - e), 0], mix: smooth(0.25, 0.75, p) };
    }
  }
}

/** Blur of 64 samples in two passes: `first` has every eighth, this fills in between. */
function fineBlur(first: FilterNode, space: PairSpace, area: Box, by: [number, number, number, number], reach: number): FilterNode {
  'worklet';
  const [log, angle, x, y] = by;
  const w = space.window;
  const half = Math.sqrt((w[2] - w[0]) * (w[2] - w[0]) + (w[3] - w[1]) * (w[3] - w[1])) / 2;
  const length = Math.max(Math.sqrt(x * x + y * y), Math.abs(log) * half, Math.abs(angle) * half);
  if (length < 8) return first;
  const s = Math.exp(log / 64);
  const t = Math.exp((-3.5 * log) / 64);
  const a = angle / 64;
  const u = [
    ...w, ...area,
    s * Math.cos(a), s * Math.sin(a), x / 64, y / 64,
    t * Math.cos(-3.5 * a), t * Math.sin(-3.5 * a), (-3.5 * x) / 64, (-3.5 * y) / 64,
  ];
  return shaderNode('txFine', u, Math.min(reach, length / 16 + 2), [first]);
}

/**
 * A picture as a wall in space: turned by `angle` about an upright axis that is
 * `depth` behind it, `back` px away. Gives the mapping from the screen to the
 * picture, or null when the wall shows its back.
 */
function wall(window: Box, angle: number, depth: number, back: number): Mat3 | null {
  'worklet';
  const w = window[2] - window[0];
  const h = window[3] - window[1];
  const eye = 2.1 * Math.max(w, h * 0.75);
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const away = -depth - back;
  if (c * (eye - away) - depth <= 0.01 * eye) return null;
  const m: Mat3 = [eye * c, 0, eye * depth * s, 0, eye, 0, s, 0, eye - depth * c - away];
  return invert3(mul3(translate3(window[0] + w / 2, window[1] + h / 2), mul3(m, translate3(-w / 2, -h / 2))));
}

function rows(m: Mat3 | null): number[] {
  'worklet';
  if (!m) return [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  // The scale of the last row is free: positive in front of the eye.
  return [m[0], m[1], m[2], 0, m[3], m[4], m[5], 0, m[6], m[7], m[8], 0];
}

/** Window px → the picture a side has moved, and how solid it is. For `txOver`. */
function moved(m: Mat3 | null, alpha: number): number[] {
  'worklet';
  const back = m ? invert3(m) : null;
  return back ? [back[0], back[1], back[2], alpha, back[3], back[4], back[5], 0] : [1, 0, 0, alpha, 0, 1, 0, 0];
}

/** The two clips at `p` (0..1) of a transition for which `needsBoth` is true. */
export function mixPair(type: TransitionType, p: number, space: PairSpace, incoming: FilterNode): FilterNode {
  'worklet';
  const w = space.window;
  const f = space.frame;
  const wide = w[2] - w[0];
  const high = w[3] - w[1];
  const short = Math.min(wide, high);
  const corner = Math.sqrt(wide * wide + high * high) / 2;
  // Where the window touches the frame there is nothing around it.
  const area: Box = [
    w[0] <= f[0] + 1 ? -FAR : w[0] - 1, w[1] <= f[1] + 1 ? -FAR : w[1] - 1,
    w[2] >= f[2] - 1 ? FAR : w[2] + 1, w[3] >= f[3] - 1 ? FAR : w[3] + 1,
  ];
  const reach = Math.max(f[2] - f[0], f[3] - f[1]);
  const inputs: FilterInput[] = [null, incoming];
  const make = (key: Key, strength: number, ...more: number[]) => {
    return shaderNode(key, [...w, ...area, smooth(0.2, 0.8, p), short, space.solid ? 1 : 0, strength, ...more], reach, inputs);
  };
  const mid = Math.sin(p * Math.PI);

  switch (type) {
    // These come here only for clips that leave some of the frame free; see `needsBoth`.
    case 'slideLeft':
    case 'slideRight':
      return make('txPan', 1, type === 'slideRight' ? 1 : -1, 0, inOut(p, 3), 0);
    case 'slideUp':
    case 'slideDown':
      return make('txPan', 1, 0, type === 'slideDown' ? 1 : -1, inOut(p, 3), 0);
    case 'wipeLeft':
    case 'wipeRight':
      return make('txWipe', 1, type === 'wipeRight' ? 1 : -1, 0, inOut(p, 3), 0);
    case 'wipeUp':
    case 'wipeDown':
      return make('txWipe', 1, 0, type === 'wipeDown' ? 1 : -1, inOut(p, 3), 0);
    case 'zoomIn':
    case 'zoomOut':
    case 'spin': {
      const a = transitionSide(type, 'out', p, wide, high);
      const b = transitionSide(type, 'in', p, wide, high);
      return make('txOver', 1, ...moved(a.move, a.alpha), ...moved(b.move, b.alpha));
    }
    case 'whipLeft':
    case 'whipRight':
    case 'whipUp':
    case 'whipDown':
    case 'pushBounce': {
      const dx = type === 'whipRight' ? 1 : type === 'whipLeft' || type === 'pushBounce' ? -1 : 0;
      const dy = type === 'whipDown' ? 1 : type === 'whipUp' ? -1 : 0;
      const length = dx !== 0 ? wide : high;
      const run = Math.abs(travel(type, p + SHUTTER) - travel(type, p - SHUTTER)) * length * (type === 'pushBounce' ? 0.6 : 1);
      const node = make('txPan', 1, dx, dy, travel(type, p), run / 8);
      return fineBlur(node, space, area, [0, 0, dx * run, dy * run], reach);
    }
    case 'frameRoll': {
      const frames = 3;
      const run = Math.abs(travel(type, p + SHUTTER * 0.45) - travel(type, p - SHUTTER * 0.45)) * frames * high;
      const node = make('txRoll', 1, travel(type, p) * frames, frames, 0.09, run / 8);
      return fineBlur(node, space, area, [0, 0, 0, run], reach);
    }
    case 'pullIn':
    case 'pullOut':
    case 'punchZoom':
    case 'whirlRight':
    case 'whirlLeft':
    case 'shakeCut':
    case 'smear':
    case 'radialBlur': {
      const now = moves(type, p);
      const side = now.mix < 0.5 ? 'a' : 'b';
      // Across a hard cut the camera is a different one: stay on this side of it.
      const cut = type === 'punchZoom' ? 0.36 : 2;
      const from = moves(type, p >= cut ? Math.max(cut, p - SHUTTER) : p - SHUTTER)[side];
      const to = moves(type, p < cut ? Math.min(cut - 1e-6, p + SHUTTER) : p + SHUTTER)[side];
      const by: [number, number, number, number] = [to[0] - from[0], to[1] - from[1], (to[2] - from[2]) * short, (to[3] - from[3]) * short];
      const bell = mid * mid;
      if (type === 'smear') by[2] = 0.45 * wide * bell;
      if (type === 'radialBlur') by[0] = 0.62 * bell;
      const back = (m: [number, number, number, number]) => {
        const s = Math.exp(-m[0]);
        const c = s * Math.cos(-m[1]);
        const n = s * Math.sin(-m[1]);
        const x = -m[2] * short;
        const y = -m[3] * short;
        return [c, n, x * c - y * n, x * n + y * c];
      };
      const step = Math.exp(by[0] / 8);
      const first = Math.exp((-3.5 * by[0]) / 8);
      const node = make(
        'txTurn', 1, ...back(now.a), ...back(now.b),
        step * Math.cos(by[1] / 8), step * Math.sin(by[1] / 8), by[2] / 8, by[3] / 8,
        first * Math.cos((-3.5 * by[1]) / 8), first * Math.sin((-3.5 * by[1]) / 8), (-3.5 * by[2]) / 8, (-3.5 * by[3]) / 8,
        now.mix, 0, 0, 0,
      );
      return fineBlur(node, space, area, by, reach);
    }
    case 'zoomThrough': {
      const size = 2.3;
      const e = inOut(p, 2.4);
      const log = size * (inOut(p + SHUTTER, 2.4) - inOut(p - SHUTTER, 2.4));
      const left = 1 - smooth(0.55, 1, e);
      const node = make(
        'txThrough', 1, Math.exp(-size * e), Math.exp(size * (1 - e)), Math.exp((-3.5 * log) / 8), Math.exp(log / 8),
        0.16 * left, smooth(0, 0.1, p), 0.14 * left, 0,
      );
      return fineBlur(node, space, area, [log, 0, 0, 0], reach);
    }
    case 'stackSlide': {
      const e = inOut(p, 3);
      return make('txStack', ends(p, 0.15), (1 - e) * high, 0.22 * e * high, 0.55 * e, 0.10 * short);
    }
    case 'splitDoors': {
      const e = inOut(p, 2.6);
      return make('txDoors', ends(p, 0.15), 0.5 * wide * e, 1 / (1.18 - 0.18 * e), 0.22 * (1 - e), 0.05 * short);
    }
    case 'slices':
      return make('txSlices', 1, p, wide > high * 1.2 ? 8 : 5, 0.7, 0.03);
    case 'jellySlide':
      return make('txJelly', 1, p, 0.55, 0.045, 0);
    case 'cubeTurn': {
      const angle = inOut(p, 2.4) * (Math.PI / 2);
      const back = wide * 0.27 * Math.sin(angle * 2);
      const a = wall(w, -angle, wide / 2, back);
      const b = wall(w, Math.PI / 2 - angle, wide / 2, back);
      return make(
        'txFaces', 1, ...rows(a), ...rows(b),
        a ? 0.3 + 0.7 * Math.cos(angle) : 0, b ? 0.3 + 0.7 * Math.sin(angle) : 0, 0.5, 0,
      );
    }
    case 'cardFlip': {
      const angle = inOut(p, 2.4) * Math.PI;
      const old = angle < Math.PI / 2;
      const m = wall(w, old ? angle : angle - Math.PI, 0, wide * 0.32 * Math.sin(angle));
      const light = 0.35 + 0.65 * Math.abs(Math.cos(angle));
      const none = rows(null);
      return make('txFaces', 1, ...(old ? rows(m) : none), ...(old ? none : rows(m)), old && m ? light : 0, !old && m ? light : 0, 0, Math.sin(angle));
    }
    case 'fold': {
      const e = inOut(p, 2.2);
      const panels = Math.max(2, Math.round((wide / short) * 2)) * 2;
      return make('txFold', ends(p, 0.12), 1 - e, panels, 0.34 * smooth(0, 0.35, e), 0.22 * (1 - e));
    }
    case 'stretch': {
      const wideAt = (t: number, second: boolean) => {
        if (!second) return 1 + 2.4 * Math.pow(clamp01(t / 0.5), 3);
        const x = clamp01((t - 0.5) / 0.5);
        return 1 + 2.4 * Math.pow(1 - x, 4) - 0.10 * Math.pow(Math.sin(x * Math.PI), 2) * x;
      };
      const second = p >= 0.5;
      const blur = Math.abs(Math.log(wideAt(p + 0.03, second) / wideAt(p - 0.03, second)));
      return make('txStretch', 1, 1 / wideAt(p, false), 1 / wideAt(p, true), smooth(0.43, 0.57, p), Math.min(0.3, blur / 2));
    }
    case 'lumaFade':
      return make('txLuma', ends(p, 0.2), inOut(p, 1.4), 0.42, 0, 0);
    case 'ink':
      return make('txInk', ends(p, 0.12), inOut(p, 1.25), 0.026, 3.7, 11.2);
    case 'burnAway':
      return make('txBurn', ends(p, 0.10), -0.02 + 1.04 * p, p, 5.3, 2.9);
    case 'flash': {
      const rise = Math.pow(clamp01(p / 0.3), 2.2);
      const fall = Math.pow(1 - clamp01((p - 0.3) / 0.7), 2.4);
      return make('txFlash', 1, p < 0.3 ? rise : fall, p < 0.3 ? 0 : 1, 0, 0);
    }
    case 'lightLeak':
      return make('txLeak', Math.pow(mid, 1.2), inOut(p, 1.3), smooth(0.3, 0.7, p), 4.2, 0);
    case 'filmBurn': {
      const flicker = 1 + 0.06 * Math.sin(p * 61) * mid;
      return make('txFilm', 1, clamp01(Math.pow(mid, 2.6) * flicker), p < 0.5 ? 0 : 1, 2.1 + p * 1.6, 8.3 - p * 0.9);
    }
    case 'lightSweep':
      return make('txSweep', ends(p, 0.16), 0.9285, 0.3714, -1.35 + 2.7 * inOut(p, 1.6), 0.24);
    case 'glitchCut': {
      const step = Math.floor(p * 13);
      const amount = Math.pow(Math.sin(Math.min(1, (step + 0.5) / 13) * Math.PI), 0.7) * ends(p, 0.1);
      return make('txGlitch', 1, step * 7.3 + 1, amount, smooth(0.25, 0.75, p), Math.max(2, short / 26));
    }
    case 'rgbSplit': {
      const far = Math.pow(mid, 2) * 0.17 * short;
      return make(
        'txSplit', 1, far, far * 0.12 * Math.sin(p * 9), -far, 0,
        smooth(0.26, 0.52, p), smooth(0.37, 0.63, p), smooth(0.48, 0.74, p), 0,
        1, 0, 1 / (1 + 0.10 * mid * mid), 0,
      );
    }
    case 'pixelate': {
      // Seven sizes up, seven down: steps read as squares, a glide as a mess.
      const n = Math.round(Math.pow(mid, 1.2) * 7);
      return make('txPixels', 1, n === 0 ? 1 : (short / 130) * Math.pow(1.5, n - 1), smooth(0.3, 0.7, p), 0, 0);
    }
    case 'tvStatic': {
      const step = Math.floor(p * 18);
      return make(
        'txStatic', ends(p, 0.15), Math.pow(mid, 1.5), p < 0.5 ? 0 : 1, step * 3.17 + 0.5, step * 1.31 + 9,
        (p * 2.3) % 1.4 - 0.2, 0.16 * short * mid, 0, 0,
      );
    }
    case 'iris': {
      const r = (corner + 2) * inOut(p, 2.2);
      return make('txShape', ends(p, 0.12), r, 0, 0, Math.min(0.06 * short, 0.3 * r) + 1);
    }
    case 'diamond': {
      const r = ((wide + high) / 2 + 3) * inOut(p, 2.2);
      return make('txShape', ends(p, 0.12), r, 1, 0, Math.min(0.06 * short, 0.3 * r) + 1);
    }
    case 'heart': {
      // Pops up, beats once, then swallows the screen.
      const pop = 0.26 * smooth(0, 0.18, p) - 0.09 * smooth(0.18, 0.30, p) + 0.07 * smooth(0.30, 0.42, p) - 0.05 * smooth(0.42, 0.52, p);
      const rush = Math.pow(smooth(0.46, 1, p), 2);
      return make('txShape', ends(p, 0.12), pop * 1.25 * short * (1 - rush) + corner * 3.5 * rush, 2, 0, 0.06 * short);
    }
    case 'star': {
      const e = inOut(p, 2.6);
      const pop = 0.30 * smooth(0, 0.25, p) * (1 - e);
      return make('txShape', ends(p, 0.12), pop * short + corner * 2.75 * Math.pow(e, 1.6), 3, -1.9 * (1 - inOut(p, 1.6)), 0.06 * short);
    }
    case 'clock':
      return make('txClock', ends(p, 0.08), -0.01 + 6.32 * inOut(p, 1.7), 0.10 * short, 0, 0);
    case 'blinds':
      return make('txBlinds', 1, p, Math.max(4, Math.round((high / short) * 7)), 0.6, 0);
    case 'stripes':
      return make('txStripes', ends(p, 0.12), p, short / 5.5, 0.8192, 0.5736, 1.1, 0, 0, 0);
    case 'checker':
      return make('txChecker', 1, p, short / 5, 2.2, 0.35);
    case 'honeycomb':
      return make('txHoney', 1, p, short / 5.2, 1.5, 0);
    case 'ripple': {
      const width = 0.30 * short;
      return make('txRipple', ends(p, 0.14), -1.4 * width + (corner + 3 * width) * Math.pow(p, 1.15), width, 0.075 * short, 7.5);
    }
    case 'twirl': {
      const e = inOut(p, 2.6);
      return make('txTwirl', mid * mid, -9.5 * e, 9.5 * (1 - e), smooth(0.38, 0.62, p), 1 / (corner * 1.02));
    }
    case 'liquid':
      return make('txLiquid', ends(p, 0.25), inOut(p, 1.5), -0.8 * p, 0.42 * short * Math.pow(mid, 1.3), 0.11);
    case 'drip': {
      // The drops start first; the rest of the paint catches up with them.
      const width = short / 7;
      const ahead = 0.62 * high * Math.pow(Math.sin(Math.pow(p, 0.8) * Math.PI), 1.2);
      return make('txDrip', ends(p, 0.1), -1.2 * width + (high + 2.6 * width) * Math.pow(p, 2.1), ahead, width, 0);
    }
    case 'pageTurn': {
      // From the lower right corner to beyond the upper left one.
      const length = Math.sqrt(wide * wide + high * high * 0.2);
      const x = -wide / length;
      const y = (-high * 0.4472) / length;
      const span = (Math.abs(x) * wide + Math.abs(y) * high) / 2;
      const r = 0.13 * short;
      const e = inOut(p, 1.45);
      return make('txPage', ends(p, 0.1), x, y, -(span + r) + (2 * span + r * 4.3) * e, r);
    }
    case 'glassBars':
      return make('txGlass', 1, short / 8, ends(p, 0.4), smooth(0.26, 0.74, p), 0.8);
    case 'shatter':
      return make('txShatter', ends(p, 0.14), p, short / 4.2, 0.9, 7);
    case 'lensBlur':
    default: {
      const radius = 0.075 * short * Math.pow(mid, 1.4);
      const node = make('txLens', 1, radius, smooth(0.3, 0.7, p), 5 * mid, 0);
      return radius < 2 ? node : shaderNode('txSoft', [...w, ...area, radius * 0.27, 0, 0, 0], radius * 0.27 + 2, [node]);
    }
  }
}
