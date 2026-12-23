/**
 * Movements are worked out here, as one flat mapping per frame, and drawn by one look-up per pixel
 * (eight through an open shutter). Every pose is a function of time alone.
 */
import { cubicBezier } from '@/engine/bezierMath';
import type { MotionEffect } from '@/engine/effects/motion';
import type { ResolvedEffect } from '@/engine/types';
import { parseColor } from '../../shaders/runtime';
import { num, radians, shaderNode, str } from '../nodes';
import type { EffectTraits, FilterInput, PackEnv, PackStep } from '../nodes';
import { invert3 } from '../space';
import type { Box, Mat3 } from '../space';

const MOVES: EffectTraits = { moving: true };

export const MOTION_TRAITS: Record<MotionEffect, EffectTraits> = {
  chillShake: { moving: true, keepsRect: true },
  mirrorShift: { keepsRect: true },
  autoShake: MOVES,
  handheld: MOVES,
  beatPulse: MOVES,
  heartbeat: MOVES,
  zoomPunch: { moving: true, keepsRect: true },
  jitter: MOVES,
  wiggle: MOVES,
  floating: MOVES,
  swing: MOVES,
  spin: MOVES,
  bounce: MOVES,
  squashStretch: MOVES,
  earthquake: MOVES,
  stopMotion: MOVES,
  rubberWobble: MOVES,
  flip3d: MOVES,
  sway3d: MOVES,
  mirror: { keepsRect: true },
  quadMirror: { keepsRect: true },
  kaleidoscope: { moving: true, keepsRect: true },
  linearRepeat: { heavy: true },
  radialRepeat: { moving: true, heavy: true },
  gridRepeat: { moving: true, jumps: true },
  infiniteZoom: { moving: true, heavy: true, keepsRect: true },
  splitScreen: { jumps: true },
  echoTrail: { keepsRect: true },
  endlessScroll: { moving: true, jumps: true, keepsRect: true },
};

const TAU = Math.PI * 2;

/** x and y px, turn in radians, width and height as factors, slant. */
type Pose = [number, number, number, number, number, number];
/** x' = m0 x + m1 y + m2, y' = m3 x + m4 y + m5 */
type Flat = [number, number, number, number, number, number];

function clamp(v: number, low: number, high: number): number {
  'worklet';
  return v < low ? low : v > high ? high : v;
}

/** Position within a turn, 0..1. */
function wrapped(turns: number): number {
  'worklet';
  return turns - Math.floor(turns);
}

function smooth(x: number): number {
  'worklet';
  const t = clamp(x, 0, 1);
  return t * t * t * (t * (t * 6 - 15) + 10);
}

/** A random number 0..1 for a whole number. Never repeats within a clip's length. */
function chance(n: number, seed: number): number {
  'worklet';
  let h = (Math.imul(n | 0, 374761393) + Math.imul(seed | 0, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h = Math.imul(h ^ (h >>> 16), 2246822519 | 0);
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}

/** A curve through four values, between the middle two. */
function through(a: number, b: number, c: number, d: number, f: number): number {
  'worklet';
  return b + 0.5 * f * (c - a + f * (2 * a - 5 * b + 4 * c - d + f * (3 * (b - c) + d - a)));
}

/** Smooth random movement, about -1..1, one new direction per unit of `x`. */
function drift(x: number, seed: number): number {
  'worklet';
  const i = Math.floor(x);
  const v = (n: number) => chance(i + n, seed) * 2 - 1;
  return through(v(-1), v(0), v(1), v(2), x - i);
}

/** Drift with finer drift on it, about -1..1. */
function wander(x: number, seed: number): number {
  'worklet';
  return (drift(x, seed) + 0.45 * drift(x * 2.17 + 31, seed + 57)) * 0.8;
}

/**
 * Where shake number `n` goes: 0 = x, 1 = y, 2 = turn, 3 = size. Each is well away from the one before
 * (about 140 degrees further round), so there are no weak moments, and still never the same twice.
 */
function shakeTarget(n: number, axis: number, seed: number): number {
  'worklet';
  if (axis === 3) return chance(n, seed + 3);
  if (axis === 2) return Math.sin(n * 2.4 + chance(n, seed + 2) * 1.8);
  const a = n * 2.399963 + (chance(n, seed) - 0.5) * 1.7;
  const r = 0.62 + 0.38 * chance(n, seed + 1);
  return r * (axis === 0 ? Math.cos(a) : Math.sin(a));
}

/** The shake at `x` (in shakes): flowing from place to place, or snapping to the next and staying there. */
function shakeAt(x: number, axis: number, seed: number, flow: number): number {
  'worklet';
  const i = Math.floor(x);
  const f = x - i;
  // One path whatever the smoothness; only how it is travelled differs.
  const quick = smooth(f / 0.35);
  return through(
    shakeTarget(i - 1, axis, seed), shakeTarget(i, axis, seed), shakeTarget(i + 1, axis, seed), shakeTarget(i + 2, axis, seed), quick + (f - quick) * flow,
  );
}

/** Forward mapping of a pose about a pivot, after zooming about the centre. */
function flatOf(pose: Pose, env: PackEnv, px: number, py: number, zoom: number): Flat {
  'worklet';
  const c = Math.cos(pose[2]);
  const s = Math.sin(pose[2]);
  const a = c * pose[3];
  const b = (c * pose[5] - s) * pose[4];
  const d = s * pose[3];
  const e = (s * pose[5] + c) * pose[4];
  const x = env.cx - px;
  const y = env.cy - py;
  // Where the centre goes.
  const tx = px + pose[0] + a * x + b * y;
  const ty = py + pose[1] + d * x + e * y;
  return [
    a * zoom, b * zoom, tx - zoom * (a * env.cx + b * env.cy),
    d * zoom, e * zoom, ty - zoom * (d * env.cx + e * env.cy),
  ];
}

function inverted(m: Flat): Flat {
  'worklet';
  const det = m[0] * m[4] - m[1] * m[3];
  const i = 1 / (Math.abs(det) < 1e-6 ? 1e-6 : det);
  const a = m[4] * i;
  const b = -m[1] * i;
  const d = -m[3] * i;
  const e = m[0] * i;
  return [a, b, -(a * m[2] + b * m[5]), d, e, -(d * m[2] + e * m[5])];
}

/** Room around the content box that may hold something: earlier effects, strokes and shadows of text. */
function margin(env: PackEnv): number {
  'worklet';
  return env.opaque ? 0 : env.spread + 0.25 * Math.min(env.w, env.h);
}

/** How far `m` takes the box out of itself. */
function outside(m: Flat, box: Box): number {
  'worklet';
  let far = 0;
  for (let i = 0; i < 4; i++) {
    const x = i & 1 ? box[2] : box[0];
    const y = i & 2 ? box[3] : box[1];
    const u = m[0] * x + m[1] * y + m[2];
    const v = m[3] * x + m[4] * y + m[5];
    far = Math.max(far, box[0] - u, u - box[2], box[1] - v, v - box[3]);
  }
  return far;
}

/** Longest way between where `m` and `n` (the picture itself by default) take a point of the box. */
function farApart(m: Flat, n: Flat | null, box: Box): number {
  'worklet';
  let far = 0;
  for (let i = 0; i < 4; i++) {
    const x = i & 1 ? box[2] : box[0];
    const y = i & 2 ? box[3] : box[1];
    const u = m[0] * x + m[1] * y + m[2] - (n ? n[0] * x + n[1] * y + n[2] : x);
    const v = m[3] * x + m[4] * y + m[5] - (n ? n[3] * x + n[4] * y + n[5] : y);
    far = Math.max(far, u * u + v * v);
  }
  return Math.sqrt(far);
}

function grown(box: Box, by: number): Box {
  'worklet';
  return [box[0] - by, box[1] - by, box[2] + by, box[3] + by];
}

/** Zoom that keeps a rectangle covered while it moves by up to x, y and `turn`, and shrinks to `least`. The mirrored edges take over beyond 35%. */
function coverZoom(env: PackEnv, x: number, y: number, turn: number, least: number): number {
  'worklet';
  const ratio = env.h / Math.max(1, env.w);
  const a = Math.min(Math.abs(turn), 0.8);
  const c = Math.cos(a);
  const s = Math.sin(a);
  const z = Math.max(1, c + ratio * s + (2 * Math.abs(x)) / Math.max(1, env.w), c + s / Math.max(0.01, ratio) + (2 * Math.abs(y)) / Math.max(1, env.h));
  return 1 + Math.min(z / Math.max(0.2, least) - 1, 0.35);
}

/** Does the picture stay inside its frame? Only a solid one can. */
function framed(effect: ResolvedEffect, env: PackEnv): boolean {
  'worklet';
  return env.opaque && num(effect.params, 'hideEdges', 1) >= 0.5;
}

/**
 * The picture in a pose. With three poses (start, middle and end of the shutter's time) it is blurred along the way
 * between them; a long way takes a second pass, so that no single copies show.
 */
function moved(env: PackEnv, inside: boolean, poses: Pose[], px: number, py: number, zoom: number): PackStep {
  'worklet';
  const box = grown(env.box, margin(env));
  const middle = flatOf(poses.length === 3 ? poses[1]! : poses[0]!, env, px, py, zoom);
  const back = inverted(middle);
  const r = env.edge;
  const flag = inside ? 1 : 0;
  const fx = Math.sqrt(back[0] * back[0] + back[1] * back[1]);
  const fy = Math.sqrt(back[3] * back[3] + back[4] * back[4]);
  let grow = inside ? 0 : outside(middle, box);
  const sharp = () => {
    const seen = grown(box, grow);
    return shaderNode(
      'motionMove',
      [r[0], r[1], r[2], r[3], back[0], back[1], back[3], back[4], back[2], back[5], fx, fy, flag, 0, 0, 0],
      farApart(back, null, seen) + 2,
      [env.input],
    );
  };
  const loose = env.opaque && !inside;
  if (poses.length < 3) return { node: sharp(), grow: grow + 1, ...(loose ? { loose: true, passes: true } : null) };

  const first = flatOf(poses[0]!, env, px, py, zoom);
  const last = flatOf(poses[2]!, env, px, py, zoom);
  const way = farApart(first, middle, box) + farApart(middle, last, box);
  if (!inside) grow = Math.max(grow, outside(first, box), outside(last, box));
  if (way < 0.75) return { node: sharp(), grow: grow + 1, ...(loose ? { loose: true, passes: true } : null) };

  const from = inverted(first);
  const to = inverted(last);
  const v: number[] = [];
  const w: number[] = [];
  for (let i = 0; i < 6; i++) {
    v.push((to[i]! - from[i]!) / 2);
    w.push((to[i]! + from[i]!) / 2 - back[i]!);
  }
  const seen = grown(box, grow);
  const reach = Math.max(farApart(from, null, seen), farApart(back, null, seen), farApart(to, null, seen)) + 2;
  let input = env.input;
  let edge: Box = r;
  const fine = way > 20;
  if (fine) {
    // The same way, eight times shorter and as seen from the picture, fills the steps in between.
    const m = middle;
    const f = [
      (v[0]! * m[0] + v[1]! * m[3]) / 8, (v[0]! * m[1] + v[1]! * m[4]) / 8, (v[0]! * m[2] + v[1]! * m[5] + v[2]!) / 8,
      (v[3]! * m[0] + v[4]! * m[3]) / 8, (v[3]! * m[1] + v[4]! * m[4]) / 8, (v[3]! * m[2] + v[4]! * m[5] + v[5]!) / 8,
    ];
    input = shaderNode(
      'motionSmear',
      [r[0], r[1], r[2], r[3], 1, 0, 0, 1, 0, 0, 1, 1, f[0]!, f[1]!, f[3]!, f[4]!, f[2]!, f[5]!, flag, 0, 0, 0, 0, 0, 0, 0, 0, 0],
      way / 8 + 2,
      [env.input],
    );
    // Its edges are soft now and reach a little further.
    if (loose) edge = [0, 0, 0, 0];
  }
  const node = shaderNode(
    'motionSmear',
    [
      edge[0], edge[1], edge[2], edge[3], back[0], back[1], back[3], back[4], back[2], back[5], fx, fy,
      v[0]!, v[1]!, v[3]!, v[4]!, v[2]!, v[5]!, flag, 0, w[0]!, w[1]!, w[3]!, w[4]!, w[2]!, w[5]!, 0, 0,
    ],
    reach,
    [input],
  );
  return { node, grow: grow + way / 8 + 1, ...(loose || fine ? { passes: true } : null), ...(loose ? { loose: true } : null) };
}

/** Times to look at for `blur` percent of an open shutter: half its time before and after. */
function shutter(params: ResolvedEffect['params'], fallback: number): number {
  'worklet';
  return clamp(num(params, 'blur', fallback) / 100, 0, 1) / 48;
}

/** The chill shake's keyframes, one per beat, in percent of the picture's size with 50 as its place at rest. */
const CHILL_X = [50, 42, 56, 46, 50];
const CHILL_Y = [50, 42, 55, 47, 50];

/**
 * How far the chill shake is from rest, percent of width and height. It sways sideways on the beat and up and down
 * between the beats, and stands still for a moment at each keyframe. A loop is four beats.
 */
export function chillShift(beats: number, ease: number): [number, number] {
  'worklet';
  const e = 0.42 * clamp(ease, 0, 1);
  const out: [number, number] = [0, 0];
  for (let axis = 0; axis < 2; axis++) {
    const keys = axis === 0 ? CHILL_X : CHILL_Y;
    const b = beats - axis * 0.5;
    // Nothing moves before its first keyframe.
    if (b <= 0) continue;
    const i = Math.floor(b);
    const from = keys[i % 4]!;
    out[axis] = from + (keys[(i % 4) + 1]! - from) * cubicBezier([e, 0, 1 - e, 1], b - i) - 50;
  }
  return out;
}

/** A knock and its fading, 0..1, `x` in lengths of the knock. */
function knock(x: number): number {
  'worklet';
  return x <= 0 ? 0 : x * Math.exp(1 - x);
}

/** Turns with a rest at the end of each, by how much `ease` says. */
function easedTurns(turns: number, ease: number): number {
  'worklet';
  const n = Math.floor(turns);
  const f = turns - n;
  return n + f + (smooth(smooth(f)) - f) * ease;
}

/** The picture as a card turned in space by `turn` (3 x 3, row by row), seen from `distance` px. */
function card(env: PackEnv, turn: number[], distance: number, light: number, zoom: number, inside: boolean): PackStep {
  'worklet';
  const by = margin(env);
  const box = grown(env.box, by);
  const hw = (box[2] - box[0]) / 2;
  const hh = (box[3] - box[1]) / 2;
  const D = Math.max(distance, 1.15 * Math.sqrt(hw * hw + hh * hh) * zoom);
  const z = zoom;
  const m: Mat3 = [turn[0]! * z, turn[1]! * z, 0, turn[3]! * z, turn[4]! * z, 0, (turn[6]! * z) / D, (turn[7]! * z) / D, 1];
  const back = invert3(m) ?? [1, 0, 0, 0, 1, 0, 0, 0, 1];
  let grow = 0;
  if (!inside) {
    for (let i = 0; i < 4; i++) {
      const x = i & 1 ? hw : -hw;
      const y = i & 2 ? hh : -hh;
      const near = Math.max(0.05, m[6] * x + m[7] * y + 1);
      grow = Math.max(grow, Math.abs((m[0] * x + m[1] * y) / near) - hw, Math.abs((m[3] * x + m[4] * y) / near) - hh);
    }
  }
  const r = env.edge;
  const node = shaderNode(
    'motionCard',
    [r[0], r[1], r[2], r[3], back[0], back[1], back[2], back[3], back[4], back[5], back[6], back[7], back[8], light, inside ? 1 : 0, 0, env.cx, env.cy, 0, 0],
    hw + hh + grow + 2,
    [env.input],
  );
  return { node, grow: grow + 2, ...(env.opaque && !inside ? { loose: true, holes: true, passes: true } : null) };
}

/** What a mipmap `shrink` times smaller would hold, at full size. */
function softened(env: PackEnv, shrink: number): FilterInput {
  'worklet';
  if (shrink < 1.25) return env.input;
  return { op: 'blur', sigma: 0.42 * Math.sqrt(shrink * shrink - 1), rect: env.opaque ? env.box : null, input: env.input };
}

/** Farthest shrinking that copies are made ready for: beyond it they are too small to tell. */
const MOST_SHRUNK = 10;

type Copies = {
  /** Centre of the turns and sizes. */
  x: number;
  y: number;
  /** Visited from the one on top. */
  count: number;
  /** Offset of the first; the next is that turned by `offsetTurn`, plus `add`. */
  offset: [number, number];
  add: [number, number];
  offsetTurn: number;
  /** Turn and size of the first, and of each next compared with the one before. */
  turn: number;
  size: number;
  turnStep: number;
  sizeStep: number;
  alpha: number;
  alphaStep: number;
  light: number;
  lightStep: number;
  firstAlpha: number;
  lastAlpha: number;
  /** The last one is mirrored outwards, and fills the frame. */
  fill: boolean;
};

function copies(env: PackEnv, c: Copies): PackStep {
  'worklet';
  const by = margin(env);
  const box = grown(env.box, by);
  // Reach and smallest size, found by going through them.
  let grow = 0;
  let shrink = 1;
  let ox = c.offset[0];
  let oy = c.offset[1];
  let size = c.size;
  let turn = c.turn;
  const co = Math.cos(c.offsetTurn);
  const so = Math.sin(c.offsetTurn);
  for (let i = 0; i < c.count; i++) {
    const a = Math.cos(turn) * size;
    const b = Math.sin(turn) * size;
    grow = Math.max(grow, outside([a, -b, c.x + ox - a * c.x + b * c.y, b, a, c.y + oy - b * c.x - a * c.y], box));
    shrink = Math.max(shrink, 1 / Math.max(1e-6, size));
    const x = ox * co - oy * so + c.add[0];
    oy = ox * so + oy * co + c.add[1];
    ox = x;
    size *= c.sizeStep;
    turn += c.turnStep;
  }
  if (c.fill) grow = 0;
  shrink = Math.min(shrink, MOST_SHRUNK);
  const even = Math.abs(c.sizeStep - 1) < 1e-4;
  let image = env.input;
  let half = env.input;
  let small = env.input;
  let levels = 0;
  if (shrink >= 1.25) {
    small = softened(env, shrink);
    half = even ? small : softened(env, Math.sqrt(shrink));
    if (even) image = small;
    else levels = 2 / Math.log2(shrink);
  }
  const r = env.edge;
  return {
    node: shaderNode(
      'motionCopies',
      [
        r[0], r[1], r[2], r[3], box[0], box[1], box[2], box[3], c.x, c.y, c.count, c.fill ? 1 : 0,
        c.offset[0], c.offset[1], c.add[0], c.add[1],
        Math.cos(c.turn) / c.size, -Math.sin(c.turn) / c.size, Math.cos(c.turnStep) / c.sizeStep, -Math.sin(c.turnStep) / c.sizeStep,
        co, so, levels, 0, c.alpha, c.alphaStep, c.light, c.lightStep, c.firstAlpha, c.lastAlpha, 0, 0,
      ],
      (box[2] - box[0]) + (box[3] - box[1]) + 2 * grow,
      [image, half, small],
    ),
    grow: grow + 1,
    passes: true,
  };
}

export function buildMotion(effect: ResolvedEffect, env: PackEnv): PackStep | null {
  'worklet';
  const p = effect.params;
  const { k, time: t, w, h, cx, cy, box } = env;
  const r = env.edge;
  const type = effect.type as MotionEffect;
  switch (type) {
    case 'chillShake': {
      const x = (num(p, 'horizontal', 100) / 100) * (w / 100);
      const y = (num(p, 'vertical', 100) / 100) * (h / 100);
      if (x <= 0 && y <= 0) return null;
      const ease = num(p, 'ease', 100) / 100;
      const pose = (at: number): Pose => {
        const way = chillShift((at * num(p, 'bpm', 120)) / 60 + num(p, 'offset', 0) / 100, ease);
        return [x * way[0], y * way[1], 0, 1, 1, 0];
      };
      const open = shutter(p, 0);
      return moved(env, env.opaque, open > 0 ? [pose(t - open), pose(t), pose(t + open)] : [pose(t)], cx, cy, 1);
    }
    case 'mirrorShift': {
      const size = clamp(num(p, 'range', 100) / 100, 0.05, 4);
      const x = (w * (num(p, 'horizontal', 50) - 50)) / 100;
      const y = (h * (num(p, 'vertical', 50) - 50)) / 100;
      const turn = radians(num(p, 'rotate', 0));
      // Blur and haze are for what lies outside the picture: with nothing outside, they change nothing.
      if (x === 0 && y === 0 && turn === 0 && size === 1) return null;
      const pose: Pose = [x, y, turn, size, size, 0];
      const small = softened(env, 1 / size);
      const sigma = num(p, 'blur', 0) * 0.4 * k;
      const air = clamp(num(p, 'atmosphere', 0) / 100, 0, 1);
      if (!env.opaque || (sigma < 0.15 && air <= 0)) {
        const step = moved(small === env.input ? env : { ...env, input: small }, env.opaque, [pose], cx, cy, 1);
        return small === env.input ? step : { ...step, passes: true };
      }
      const back = inverted(flatOf(pose, env, cx, cy, 1));
      const base = small && small.op === 'blur' && small !== env.input ? small.sigma : 0;
      const world: FilterInput = sigma < 0.15 ? small : { op: 'blur', sigma: Math.sqrt(sigma * sigma + base * base), rect: box, input: env.input };
      const node = shaderNode(
        'mirrorShift',
        [r[0], r[1], r[2], r[3], back[0], back[1], back[3], back[4], back[2], back[5], 1 / size, 22 / (w + h), air, 0, 0, 0],
        farApart(back, null, box) + 2,
        [small, world],
      );
      return { node, passes: true };
    }
    case 'autoShake': {
      const position = num(p, 'position', 40) * k;
      const rotation = radians(num(p, 'rotation', 2));
      const zoom = num(p, 'zoom', 5) / 100;
      const rate = num(p, 'rate', 10);
      if (rate <= 0 || (position <= 0 && rotation <= 0 && zoom <= 0)) return null;
      const flow = clamp(num(p, 'smooth', 60) / 100, 0, 1);
      const inside = framed(effect, env);
      const pose = (at: number): Pose => {
        const x = at * rate + 0.5;
        // A finer tremor on top; more of it the harder the shake.
        const fine = 0.32 - 0.2 * flow;
        const both = (axis: number) => (shakeAt(x, axis, 11, flow) + fine * shakeAt(x * 2.31 + 7, axis, 47, flow)) / (1 + 0.5 * fine);
        const size = 1 + zoom * clamp(both(3), 0, 1.1);
        return [position * both(0), position * both(1), rotation * both(2), size, size, 0];
      };
      const open = shutter(p, 50);
      return moved(env, inside, open > 0 ? [pose(t - open), pose(t), pose(t + open)] : [pose(t)], cx, cy, inside ? coverZoom(env, position, position, rotation, 1) : 1);
    }
    case 'handheld': {
      const amount = num(p, 'amount', 45) * k;
      const tilt = radians(num(p, 'tilt', 1.5));
      const speed = num(p, 'speed', 1);
      if (speed <= 0 || (amount <= 0 && tilt <= 0)) return null;
      const tremble = num(p, 'tremble', 30) / 100;
      const x = t * speed;
      const slow = (seed: number) => wander(x * 0.55, seed) + tremble * (0.1 * drift(x * 5.3, seed + 5) + 0.05 * drift(x * 11.7, seed + 6));
      const inside = framed(effect, env);
      // Hands also move a little to and fro.
      const size = 1 + (amount / Math.max(1, w)) * 0.35 * (1 + slow(131));
      const pose: Pose = [amount * slow(101), amount * 0.8 * slow(111), tilt * slow(121), size, size, 0];
      return moved(env, inside, [pose], cx, cy + h * 0.2, inside ? coverZoom(env, amount * 1.1, amount * 0.9, tilt, 1) : 1);
    }
    case 'beatPulse': {
      const amount = num(p, 'amount', 18) / 100;
      const beats = num(p, 'bpm', 120) / 60;
      if (amount <= 0 || beats <= 0) return null;
      const attack = clamp(num(p, 'attack', 10) / 100, 0.005, 0.95);
      const decay = clamp(num(p, 'decay', 70) / 100, 0.01, 1);
      const f = wrapped(t * beats + num(p, 'offset', 0) / 100);
      const x = f - attack;
      // Down again before the next beat, whatever the decay.
      const e = x < 0 ? smooth(f / attack) : Math.pow(Math.max(0, 1 - x / Math.min(decay, 1 - attack)), 2.4);
      const size = 1 + amount * e;
      return moved(env, framed(effect, env), [[0, 0, 0, size, size, 0]], cx, cy, 1);
    }
    case 'heartbeat': {
      const amount = num(p, 'amount', 14) / 100;
      const beats = num(p, 'bpm', 72) / 60;
      if (amount <= 0 || beats <= 0) return null;
      const f = wrapped(t * beats);
      // The end of the last beat is still fading when the next begins.
      const e = knock(f / 0.075) + knock((f + 1) / 0.075) + (num(p, 'second', 65) / 100) * (knock((f - 0.3) / 0.08) + knock((f + 0.7) / 0.08));
      return moved(env, framed(effect, env), [[0, 0, 0, 1 + amount * e, 1 + amount * e, 0]], cx, cy, 1);
    }
    case 'zoomPunch': {
      const amount = num(p, 'amount', 35) / 100;
      if (amount <= 0) return null;
      const every = Math.max(0.1, num(p, 'every', 1));
      const into = Math.min(0.13, every * 0.3);
      const out = Math.min(0.3, every * 0.35);
      const stay = into + (every - into - out) * clamp(num(p, 'hold', 45) / 100, 0, 1);
      const pose = (at: number): Pose => {
        const s = wrapped(at / every) * every;
        const x = s / into;
        // In with a kick that swings back once, out softly.
        const e = s < stay ? 1 - Math.exp(-4.2 * x) * Math.cos(3.1 * x) : (1 - Math.exp((-4.2 * stay) / into) * Math.cos((3.1 * stay) / into)) * (1 - smooth((s - stay) / out));
        const size = 1 + amount * Math.max(0, e);
        return [0, 0, 0, size, size, 0];
      };
      const open = shutter(p, 60);
      return moved(
        env, env.opaque, open > 0 ? [pose(t - open), pose(t), pose(t + open)] : [pose(t)],
        box[0] + (w * num(p, 'centerX', 50)) / 100, box[1] + (h * num(p, 'centerY', 50)) / 100, 1,
      );
    }
    case 'jitter': {
      const position = num(p, 'position', 18) * k;
      const rotation = radians(num(p, 'rotation', 1.5));
      const often = num(p, 'chance', 100) / 100;
      if ((position <= 0 && rotation <= 0) || often <= 0) return null;
      const n = Math.floor(Math.max(0, t) * Math.max(0.1, num(p, 'rate', 12)) + 0.001);
      const inside = framed(effect, env);
      const zoom = inside ? coverZoom(env, position, position, rotation, 1) : 1;
      const on = chance(n, 211) < often ? 1 : 0;
      return moved(
        env, inside, [[on * position * shakeTarget(n, 0, 201), on * position * shakeTarget(n, 1, 201), on * rotation * shakeTarget(n, 2, 201), 1, 1, 0]], cx, cy, zoom,
      );
    }
    case 'wiggle': {
      const x = num(p, 'amountX', 60) * k;
      const y = num(p, 'amountY', 30) * k;
      const rotation = radians(num(p, 'rotation', 2));
      if (x <= 0 && y <= 0 && rotation <= 0) return null;
      const fx = num(p, 'rateX', 1.5);
      const fy = num(p, 'rateY', 2.5);
      const inside = framed(effect, env);
      return moved(
        env, inside, [[x * drift(t * fx * 2, 301), y * drift(t * fy * 2, 311), rotation * drift(t * (fx + fy), 321), 1, 1, 0]],
        cx, cy, inside ? coverZoom(env, x, y, rotation, 1) : 1,
      );
    }
    case 'floating': {
      const height = num(p, 'height', 36) * k;
      const sway = num(p, 'sway', 16) * k;
      const tilt = radians(num(p, 'tilt', 2));
      if (height <= 0 && sway <= 0 && tilt <= 0) return null;
      const a = wrapped(t * num(p, 'speed', 0.4)) * TAU;
      const inside = framed(effect, env);
      const y = -height * (0.88 * Math.sin(a) + 0.12 * Math.sin(2 * a + 0.9));
      return moved(
        env, inside, [[sway * Math.sin(a + 1.1), y, tilt * Math.sin(a + 2.2), 1, 1, 0]], cx, cy, inside ? coverZoom(env, sway, height, tilt, 1) : 1,
      );
    }
    case 'swing': {
      const swing = radians(num(p, 'angle', 10));
      const speed = num(p, 'speed', 0.7);
      if (Math.abs(swing) < 1e-4) return null;
      const py = box[1] + (h * num(p, 'pivot', 0)) / 100;
      const inside = framed(effect, env);
      const pose = (at: number): Pose => [0, 0, swing * Math.sin(wrapped(at * speed) * TAU), 1, 1, 0];
      const open = shutter(p, 30);
      const far = Math.sin(Math.min(1.5, Math.abs(swing))) * Math.abs(cy - py);
      const up = (1 - Math.cos(swing)) * Math.abs(cy - py);
      return moved(env, inside, open > 0 ? [pose(t - open), pose(t), pose(t + open)] : [pose(t)], cx, py, inside ? coverZoom(env, far, up, swing, 1) : 1);
    }
    case 'spin': {
      const speed = num(p, 'speed', 0.5);
      if (Math.abs(speed) < 1e-4) return null;
      const burst = clamp(num(p, 'burst', 0) / 100, 0, 1);
      const from = Math.floor(t * speed);
      const pose = (at: number): Pose => [0, 0, (easedTurns(at * speed, burst) - from) * TAU, 1, 1, 0];
      // More than a sixth of a turn in one exposure is a blur of anything into anything.
      const open = Math.min(shutter(p, 50), 0.085 / (Math.abs(speed) * (1 + 3 * burst)));
      return moved(env, framed(effect, env), open > 0 ? [pose(t - open), pose(t), pose(t + open)] : [pose(t)], cx, cy, 1);
    }
    case 'bounce': {
      const height = num(p, 'height', 120) * k;
      const speed = num(p, 'speed', 1.6);
      if (height <= 0 || speed <= 0) return null;
      const inside = framed(effect, env);
      const squash = num(p, 'squash', 35) / 100;
      const f = wrapped(t * speed);
      const up = 4 * f * (1 - f);
      // Flat for a moment on the ground, long while fast.
      const near = Math.min(f, 1 - f);
      const flat = Math.exp(-Math.pow(near / 0.075, 2));
      const long = smooth((near - 0.05) / 0.12) * (1 - smooth((near - 0.14) / 0.3));
      const sy = 1 - 0.55 * squash * flat + 0.22 * squash * long;
      const y = -height * (inside ? up - 0.5 : up);
      return moved(env, inside, [[0, y, 0, 1 / Math.sqrt(sy), sy, 0]], cx, box[3], inside ? coverZoom(env, 0, height / 2, 0, 1 - 0.3 * squash) : 1);
    }
    case 'squashStretch': {
      const amount = num(p, 'amount', 18) / 100;
      if (amount <= 0) return null;
      const elastic = clamp(num(p, 'elastic', 40) / 100, 0, 1);
      const f = wrapped(t * num(p, 'speed', 1.5));
      // From an even breathing to a hit that wobbles out. Both start and end a turn at the same place.
      const even = Math.sin(f * TAU);
      const hit = -Math.exp(-4.5 * f) * Math.sin(f * TAU * 3) * 1.5 * (1 - smooth((f - 0.75) / 0.25));
      const sy = Math.max(0.2, 1 + amount * (even + (hit - even) * elastic));
      const inside = framed(effect, env);
      return moved(
        env, inside, [[0, 0, 0, 1 / sy, sy, 0]], cx, box[1] + (h * num(p, 'pivot', 100)) / 100, inside ? coverZoom(env, 0, (amount * h) / 4, 0, 1 / (1 + amount)) : 1,
      );
    }
    case 'earthquake': {
      const strength = num(p, 'strength', 60) * k;
      if (strength <= 0) return null;
      const speed = Math.max(0.1, num(p, 'speed', 1));
      const bursts = clamp(num(p, 'bursts', 50) / 100, 0, 1);
      const turn = (strength / Math.max(1, w)) * 0.35;
      const inside = framed(effect, env);
      const pose = (at: number): Pose => {
        const x = at * speed;
        // The ground heaves, rolls and rattles; jolts come and go.
        const wave = clamp(0.5 + 1.1 * drift(x * 1.6, 401), 0, 1);
        const force = 1 - bursts * 0.85 * (1 - wave);
        const roll = 0.8 * shakeAt(x * 8.5, 0, 411, 0.8) + 0.4 * shakeAt(x * 19, 0, 421, 0.6);
        const heave = 0.7 * shakeAt(x * 7.1 + 3, 1, 431, 0.8) + 0.5 * shakeAt(x * 21 + 5, 1, 441, 0.6);
        return [
          strength * force * roll, strength * 0.6 * force * heave, turn * force * shakeAt(x * 6.3, 2, 451, 1), 1, 1,
          turn * 1.6 * force * shakeAt(x * 9.7, 2, 461, 0.8),
        ];
      };
      const open = shutter(p, 80);
      return moved(
        env, inside, open > 0 ? [pose(t - open), pose(t), pose(t + open)] : [pose(t)], cx, cy,
        inside ? coverZoom(env, strength * (1 + (0.55 * h) / Math.max(1, w)), strength * 0.6, turn, 1) : 1,
      );
    }
    case 'stopMotion': {
      const movement = num(p, 'movement', 26) * k;
      const flicker = num(p, 'flicker', 25) / 100;
      if (movement <= 0 && flicker <= 0) return null;
      const slips = num(p, 'slips', 45) / 100;
      const rate = Math.max(0.1, num(p, 'rate', 8));
      const n = Math.floor(Math.max(0, t) * rate + 0.001);
      const at = n / rate;
      let step: PackStep = { node: env.input };
      if (movement > 0) {
        const turn = radians(3) * Math.min(3, movement / (26 * k));
        const slip = (seed: number) => slips * 0.55 * (chance(n, seed) * 2 - 1);
        const inside = framed(effect, env);
        const size = 1 + 0.02 * slip(504);
        // A path somebody could have moved it along by hand, and hands that never quite hit it.
        step = moved(
          env, inside,
          [[movement * (wander(at * 1.7, 501) + slip(511)), movement * (0.7 * wander(at * 1.9, 502) + slip(512)), turn * (0.6 * wander(at * 1.5, 503) + slip(513)), size, size, 0]],
          cx, cy, inside ? coverZoom(env, movement * 1.1, movement * 0.9, turn * 0.8, 1) : 1,
        );
      }
      if (flicker <= 0) return step;
      return { ...step, node: shaderNode('motionFlicker', [1 + flicker * 0.5 * (chance(n, 521) * 2 - 1.1), 0, 0, 0], 0, [step.node]) };
    }
    case 'rubberWobble': {
      const amount = num(p, 'amount', 60) * k;
      if (amount <= 0) return null;
      const bend = (num(p, 'bend', 60) / 100) * amount;
      const a = wrapped(t * num(p, 'speed', 1.2)) * TAU;
      const inside = framed(effect, env);
      // Slanting, squeezing and twisting, each a little behind the other.
      const slant = amount * 0.6 * Math.sin(a);
      const squeeze = amount * 0.32 * Math.sin(2 * a + 0.7);
      const twist = amount * 0.3 * Math.sin(a - 1.3);
      const zoom = inside ? 1 / (1 + Math.min(0.3, (1.5 * amount) / Math.max(1, Math.min(w, h)))) : 1;
      const node = shaderNode(
        'rubberWobble',
        [
          r[0], r[1], r[2], r[3], box[0], box[1], box[2], box[3],
          slant - squeeze, squeeze + twist, slant + squeeze, squeeze - twist, -slant - squeeze, -squeeze + twist, -slant + squeeze, -squeeze - twist,
          bend * 0.5 * Math.sin(a - 0.9), bend * 0.5 * Math.sin(a - 1.6), bend * 0.5 * Math.sin(2 * a - 0.4), bend * 0.5 * Math.sin(2 * a - 1.2),
          inside ? 1 : 0, zoom, 0, 0,
        ],
        amount * 2.5 + bend + (w + h) * (1 - zoom) + 2,
        [env.input],
      );
      return { node, grow: amount * 1.4 + bend * 0.6 + 2, ...(env.opaque && !inside ? { loose: true, passes: true } : null) };
    }
    case 'flip3d': {
      const turn = easedTurns(t * num(p, 'speed', 0.4), clamp(num(p, 'ease', 0) / 100, 0, 1)) * TAU + radians(num(p, 'angle', 0));
      const axis = radians(num(p, 'axis', 0));
      const s = Math.sin(turn);
      let c = Math.cos(turn);
      // Seen exactly from the side it would be gone for a frame.
      if (Math.abs(c) < 0.015) c = c < 0 ? -0.015 : 0.015;
      const ac = Math.cos(axis);
      const as = Math.sin(axis);
      const depth = clamp(num(p, 'depth', 50) / 100, 0, 1);
      const far = Math.sqrt(w * w + h * h) * (0.65 + 5 * Math.pow(1 - depth, 2.2));
      const light = 1 - (num(p, 'shade', 40) / 100) * (0.5 * (1 - Math.abs(c)) + 0.35 * Math.max(0, s * (c < 0 ? -1 : 1)));
      return card(
        env,
        [ac * ac * c + as * as, ac * as * (c - 1), 0, ac * as * (c - 1), as * as * c + ac * ac, 0, ac * s, as * s, 0],
        far, light, 1, false,
      );
    }
    case 'sway3d': {
      const amount = radians(num(p, 'amount', 14));
      if (amount <= 0) return null;
      const a = wrapped(t * num(p, 'speed', 0.4)) * TAU;
      const other = amount * (num(p, 'upDown', 60) / 100);
      const y = amount * Math.sin(a);
      const x = other * Math.cos(a);
      const inside = framed(effect, env);
      const depth = clamp(num(p, 'depth', 60) / 100, 0, 1);
      const far = Math.sqrt(w * w + h * h) * (0.65 + 5 * Math.pow(1 - depth, 2.2));
      const cy1 = Math.cos(y);
      const sy1 = Math.sin(y);
      const cx1 = Math.cos(x);
      const sx1 = Math.sin(x);
      // The far side shrinks by its distance, and all of it by being turned.
      const most = (1 + (w * Math.sin(amount) + h * Math.sin(other)) / (2 * far)) / Math.min(Math.cos(amount), Math.cos(other));
      return card(env, [cy1, sy1 * sx1, 0, 0, cx1, 0, -sy1, cy1 * sx1, 0], far, 1, inside ? 1 + Math.min(most - 1, 0.45) : 1, inside);
    }

    case 'mirror': {
      const a = radians(num(p, 'angle', 0));
      const nx = Math.cos(a);
      const ny = Math.sin(a);
      const half = (Math.abs(w * nx) + Math.abs(h * ny)) / 2;
      const at = half * (num(p, 'center', 50) / 50 - 1);
      const node = shaderNode('mirror', [r[0], r[1], r[2], r[3], cx + nx * at, cy + ny * at, nx, ny], half + Math.abs(at) + margin(env) + Math.min(w, h), [env.input]);
      return { node, grow: Math.max(0, 2 * at) + margin(env) };
    }
    case 'quadMirror': {
      // Unturned, the top left quarter stays as it is.
      const a = radians(num(p, 'angle', 0) + 180);
      const zoom = Math.max(0.05, num(p, 'zoom', 100) / 100);
      const node = shaderNode(
        'quadMirror',
        [
          r[0], r[1], r[2], r[3], cx, cy, box[0] + (w * num(p, 'centerX', 50)) / 100, box[1] + (h * num(p, 'centerY', 50)) / 100,
          Math.cos(a) / zoom, Math.sin(a) / zoom, 0.25 * Math.max(0, 1 / zoom - 0.8), 0,
        ],
        (w + h) * (1 + 0.5 / zoom), [env.input],
      );
      return { node, grow: (w + h) * 0.5 * zoom };
    }
    case 'kaleidoscope': {
      const n = Math.max(1, Math.round(num(p, 'segments', 8)));
      const zoom = Math.max(0.05, num(p, 'zoom', 100) / 100);
      const node = shaderNode(
        'kaleidoscope',
        [
          r[0], r[1], r[2], r[3], cx, cy, box[0] + (w * num(p, 'centerX', 50)) / 100, box[1] + (h * num(p, 'centerY', 50)) / 100,
          TAU / n, radians(num(p, 'angle', 0)), 1 / zoom, 0.25 * Math.max(0, 1 / zoom - 0.8), wrapped((t * num(p, 'speed', 3)) / 60) * TAU, 0, 0, 0,
        ],
        (w + h) * (1 + 0.5 / zoom), [env.input],
      );
      return { node, grow: (w + h) * 0.5 * zoom };
    }
    case 'linearRepeat': {
      const wanted = clamp(num(p, 'copies', 6), 1, 12);
      if (wanted <= 1) return null;
      const count = Math.ceil(wanted - 1e-6);
      const x = num(p, 'offsetX', 70) * k;
      const y = num(p, 'offsetY', 50) * k;
      const size = clamp(num(p, 'scale', 85) / 100, 0.05, 4);
      const turn = radians(num(p, 'turn', 0));
      const keep = clamp(1 - num(p, 'fade', 0) / 100, 0.02, 1);
      // Between whole numbers the newest copy fades in.
      const newest = wanted - (count - 1);
      const down = num(p, 'firstOnTop', 0) >= 0.5;
      const e = count - 1;
      const step = copies(env, down
        ? {
          x: cx, y: cy, count, offset: [0, 0], add: [x, y], offsetTurn: 0, turn: 0, size: 1, turnStep: turn, sizeStep: size,
          alpha: 1, alphaStep: keep, light: 1, lightStep: 1, firstAlpha: 1, lastAlpha: newest, fill: false,
        }
        : {
          x: cx, y: cy, count, offset: [x * e, y * e], add: [-x, -y], offsetTurn: 0, turn: turn * e, size: Math.pow(size, e), turnStep: -turn, sizeStep: 1 / size,
          alpha: Math.pow(keep, e), alphaStep: 1 / keep, light: 1, lightStep: 1, firstAlpha: newest, lastAlpha: 1, fill: false,
        });
      return { ...step, loose: true };
    }
    case 'radialRepeat': {
      const wanted = clamp(num(p, 'copies', 8), 1, 12);
      const count = Math.ceil(wanted - 1e-6);
      const radius = num(p, 'radius', 290) * k;
      const apart = TAU / wanted;
      const start = radians(num(p, 'angle', 0)) + wrapped((t * num(p, 'speed', 4)) / 60) * TAU;
      const outward = num(p, 'outward', 1) >= 0.5;
      const step = copies(env, {
        x: cx, y: cy, count, offset: [radius * Math.sin(start), -radius * Math.cos(start)], add: [0, 0], offsetTurn: apart,
        turn: outward ? start : 0, size: Math.max(0.02, num(p, 'size', 26) / 100), turnStep: outward ? apart : 0, sizeStep: 1,
        alpha: 1, alphaStep: 1, light: 1, lightStep: 1, firstAlpha: 1, lastAlpha: wanted - (count - 1), fill: false,
      });
      return { ...step, loose: true, holes: true };
    }
    case 'gridRepeat': {
      const columns = Math.max(1, Math.round(num(p, 'columns', 4)));
      const rows = Math.max(1, Math.round(num(p, 'rows', 4)));
      const size = Math.max(0.02, num(p, 'size', 23) / 100);
      const gap = num(p, 'gap', 16) * k;
      const x = w * size + gap;
      const y = h * size + gap;
      const shift = rows > 1 ? (x * num(p, 'shift', 0)) / 100 : 0;
      const grow = Math.max(0, (columns * x + Math.abs(shift) - w) / 2, (rows * y - h) / 2);
      const stagger = clamp(num(p, 'stagger', 40) / 100, 0, 1) * 0.7;
      const node = shaderNode(
        'gridRepeat',
        [r[0], r[1], r[2], r[3], cx, cy, x, y, columns, rows, 1 / size, shift, stagger, wrapped(t * 0.4) * TAU, 0, 0],
        w + h + 2 * grow, [softened(env, 1 / size)],
      );
      return { node, grow: grow + 1, passes: true, loose: true, holes: true };
    }
    case 'infiniteZoom': {
      const size = clamp(num(p, 'size', 65) / 100, 0.05, 0.97);
      const twist = radians(num(p, 'twist', 0));
      const f = wrapped(t * num(p, 'speed', 0.6));
      const count = Math.round(clamp(Math.log(0.006) / Math.log(size), 3, 12));
      const inner = count - 1 - f;
      const dark = clamp(1 - num(p, 'shade', 15) / 100, 0.05, 1);
      return copies(env, {
        x: box[0] + (w * num(p, 'centerX', 50)) / 100, y: box[1] + (h * num(p, 'centerY', 50)) / 100, count,
        offset: [0, 0], add: [0, 0], offsetTurn: 0, turn: twist * inner, size: Math.pow(size, inner), turnStep: -twist, sizeStep: 1 / size,
        alpha: 1, alphaStep: 1, light: Math.pow(dark, inner), lightStep: 1 / dark,
        // The innermost comes and the outermost goes unnoticed.
        firstAlpha: smooth(f), lastAlpha: env.opaque ? 1 : 1 - smooth(f), fill: env.opaque,
      });
    }
    case 'splitScreen': {
      const columns = Math.max(1, Math.round(num(p, 'columns', 3)));
      const rows = Math.max(1, Math.round(num(p, 'rows', 1)));
      const gap = num(p, 'gap', 10) * k;
      const pw = Math.max(1, (w - gap * (columns - 1)) / columns);
      const ph = Math.max(1, (h - gap * (rows - 1)) / rows);
      const zoom = Math.max(pw / Math.max(1, w), ph / Math.max(1, h)) * Math.max(0.1, num(p, 'zoom', 100) / 100);
      const offset = num(p, 'offset', 0) / 100;
      if (columns * rows === 1 && Math.abs(zoom - 1) < 1e-4) return null;
      const soft = softened(env, 1 / zoom);
      const node = shaderNode(
        'splitScreen',
        [
          r[0], r[1], r[2], r[3], box[0], box[1], box[2], box[3], pw, ph, pw + gap, ph + gap, columns, rows, 1 / zoom, gap,
          offset * w, rows > 1 && columns > 1 ? 0 : offset * h, 0, 0,
        ],
        w + h, [soft],
      );
      return { node, ...(soft !== env.input ? { passes: true } : null), ...(gap > 0.01 ? { loose: true, holes: true, passes: true } : null) };
    }
    case 'echoTrail': {
      const count = clamp(num(p, 'copies', 8), 0, 12);
      const distance = num(p, 'distance', 30) * k;
      const keep = clamp(1 - num(p, 'fade', 25) / 100, 0, 1);
      if (count <= 0 || distance <= 0 || keep <= 0) return null;
      const a = radians(num(p, 'angle', 180));
      const c = parseColor(str(p, 'color', '#5AA0FF'));
      const node = shaderNode(
        'echoTrail',
        [r[0], r[1], r[2], r[3], Math.cos(a) * distance, Math.sin(a) * distance, count, keep, c[0], c[1], c[2], num(p, 'tint', 40) / 100],
        distance * 12 + 2, [env.input],
      );
      return { node, grow: distance * count + 1 };
    }
    case 'endlessScroll': {
      const size = Math.max(0.05, num(p, 'size', 100) / 100);
      const x = num(p, 'speedX', 300) * k;
      const y = num(p, 'speedY', 0) * k;
      const mirror = num(p, 'mirror', 1) >= 0.5;
      // Both ways repeat after two pictures, mirrored or not.
      const wx = wrapped((t * x) / (2 * w * size)) * 2 * w;
      const wy = wrapped((t * y) / (2 * h * size)) * 2 * h;
      const open = (num(p, 'blur', 40) / 100 / 24) / size / 8;
      const step = Math.sqrt(x * x + y * y) * open;
      let input = softened(env, 1 / size);
      const fine = step > 3;
      if (fine) {
        input = shaderNode('directionalBlur', [r[0], r[1], r[2], r[3], (x * open) / 16, (y * open) / 16, 0, 0], step / 2 + 2, [input]);
      }
      const node = shaderNode(
        'endlessScroll',
        [r[0], r[1], r[2], r[3], box[0], box[1], box[2], box[3], wx, wy, 1 / size, mirror ? 1 : 0, x * open, y * open, 0.25 * clamp(1 / size - 1, 0, 1), 0],
        w + h, [input],
      );
      return { node, ...(fine || input !== env.input ? { passes: true } : null) };
    }
  }
}
