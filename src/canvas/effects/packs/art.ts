import type { ArtEffect } from '@/engine/effects/art';
import type { ResolvedEffect } from '@/engine/types';
import { parseColor } from '../../shaders/runtime';
import { num, radians, shaderNode, str, ticks } from '../nodes';
import type { EffectTraits, FilterInput, FilterNode, PackEnv, PackStep } from '../nodes';

const DRAWN: EffectTraits = { keepsRect: true, moving: true, heavy: true };
const PAINTED: EffectTraits = { keepsRect: true, heavy: true };
const CELLS: EffectTraits = { keepsRect: true, jumps: true };

export const ART_TRAITS: Record<ArtEffect, EffectTraits> = {
  lineArt: DRAWN,
  pencilSketch: DRAWN,
  mangaInk: DRAWN,
  crosshatch: PAINTED,
  engraving: PAINTED,
  chalkboard: DRAWN,
  blueprint: PAINTED,
  neonSketch: DRAWN,
  cartoon: PAINTED,
  celShade: PAINTED,
  popArt: PAINTED,
  paperCut: PAINTED,
  oilPaint: PAINTED,
  brushStrokes: { keepsRect: true, moving: true, heavy: true, jumps: true },
  watercolor: DRAWN,
  dotPainting: { keepsRect: true, heavy: true, jumps: true },
  emboss: { keepsRect: true },
  clay: DRAWN,
  stainedGlass: { keepsRect: true, heavy: true, jumps: true },
  lowPoly: CELLS,
  hexMosaic: CELLS,
  crossStitch: CELLS,
  knit: CELLS,
  toyBricks: CELLS,
};

/** Times a second that boiling lines are drawn anew. */
const BOIL_RATE = 8;

function rgb(params: ResolvedEffect['params'], key: string, fallback: string, w = 0): number[] {
  'worklet';
  const c = parseColor(str(params, key, fallback));
  return [c[0], c[1], c[2], w];
}

/** Where the noise is read, another place at every new drawing. */
function drawing(env: PackEnv, boil: number): [number, number] {
  'worklet';
  const n = boil > 0 ? ticks(env.time, BOIL_RATE) : 0;
  return [(n * 37) % 97, (n * 59) % 89];
}

/** 0 when a texture of `size` layer px is too fine for the raster, 1 when it can be drawn in full. */
function fine(env: PackEnv, size: number): number {
  'worklet';
  return Math.max(0, Math.min(1, size * env.k * 0.8 - 0.6));
}

function soften(env: PackEnv, input: FilterInput, sigma: number): FilterNode {
  'worklet';
  return { op: 'blur', sigma, rect: env.opaque ? env.box : null, input };
}

/** Similar neighbours averaged. `radius` in raster px. */
function flatten(env: PackEnv, radius: number, sharp: number): FilterNode {
  'worklet';
  return shaderNode('artFlat', env.edge.concat([radius, sharp, 0, 0]), radius + 1, [env.input]);
}

type Traced = {
  /** The softened picture, and the map of its edges. */
  soft: FilterNode;
  map: FilterNode;
  /** What the line shaders take as u1. */
  u: number[];
};

/** Prepares lines `width` layer px wide. `detail` 0..1: how weak and how small an edge may be to get one. */
function traced(env: PackEnv, input: FilterInput, width: number, detail: number): Traced {
  'worklet';
  // The softening must reach across the line, or its rim would have nothing to go by.
  const sigma = Math.max(0.85, env.k * (0.7 + width * 0.3 + (1 - detail) * 2.6));
  const soft = soften(env, input, sigma);
  // A step of one sigma sees 68% of an edge.
  const map = shaderNode('artGrad', env.edge.concat([sigma, 1.465, 0, 0]), sigma + 1, [soft]);
  const from = 0.02 + 0.2 * (1 - detail) * (1 - detail);
  return { soft, map, u: [sigma * 1.155, width * env.k, from, from * 1.9 + 0.015] };
}

/** Direction of the edges, averaged over `sigma` raster px. */
function flow(env: PackEnv, sigma: number): FilterNode {
  'worklet';
  // The same distance at every size: a slow gradient would count for less when it is sampled closer together.
  const step = Math.max(1, env.k * 3.6);
  return soften(env, shaderNode('artFlow', env.edge.concat([step, 3, 0, 0]), step + 1, [env.input]), sigma);
}

export function buildArt(effect: ResolvedEffect, env: PackEnv): PackStep | null {
  'worklet';
  const p = effect.params;
  const { k, input, edge, cx, cy } = env;
  const centre = [cx, cy, 1 / k];
  const boil = num(p, 'boil', 0) / 100;
  /** Lines move by up to half of this. */
  const shake = boil * 9 * k;
  const seed = drawing(env, boil);
  const grain = fine(env, 2.4);
  const weight = num(p, 'weight', 3);
  /** Room for a line around the outline of a cut-out. */
  const room = (weight * k) / 2 + shake / 2 + 1;

  switch (effect.type as ArtEffect) {
    case 'lineArt': {
      const t = traced(env, input, weight, num(p, 'detail', 60) / 100);
      const u = edge.concat(t.u, centre, [shake], seed, [num(p, 'keep', 0) / 100, grain], rgb(p, 'ink', '#1B1B22'), rgb(p, 'paper', '#F7F2E8'));
      return { node: shaderNode('lineArt', u, t.u[0]! + room, [input, t.map]), grow: room, passes: true };
    }
    case 'pencilSketch': {
      const size = Math.max(1, num(p, 'size', 4));
      const wide = Math.max(1, k * (4 + size * 1.2));
      const u = edge.concat(
        [num(p, 'lines', 100) / 100, num(p, 'shading', 65) / 100, 1 / size, num(p, 'color', 0) / 100],
        centre, [shake], seed, [fine(env, size * 2), grain], rgb(p, 'paper', '#F5F2EA'),
      );
      return { node: shaderNode('pencilSketch', u, shake + 1, [input, soften(env, input, wide)]), passes: true };
    }
    case 'mangaInk': {
      const t = traced(env, input, Math.max(weight, 0.01), 0.62);
      const black = num(p, 'blacks', 40) / 100;
      const from = black * 0.62;
      const a = radians(num(p, 'angle', 45));
      const spacing = Math.max(2, num(p, 'spacing', 11) * k);
      const u = edge.concat(
        t.u, centre, [shake], seed, [from, from + (num(p, 'hatching', 45) / 100) * 0.75],
        [-Math.sin(a), Math.cos(a), spacing, 0], [0.055, 0.05, 0.075, 0],
      );
      return { node: shaderNode('mangaInk', u, t.u[0]! + room, [input, t.soft, t.map]), grow: room, passes: true };
    }
    case 'crosshatch': {
      const dark = num(p, 'darkness', 115) / 100;
      if (dark <= 0 && num(p, 'keep', 0) >= 100) return null;
      const line = num(p, 'spacing', 10) * 0.28;
      const t = traced(env, input, line, 0.55);
      const a = radians(num(p, 'angle', 40));
      const u = edge.concat(
        t.u, centre, [grain], [Math.cos(a), Math.sin(a), Math.max(2, num(p, 'spacing', 10) * k), dark],
        rgb(p, 'ink', '#1C2A4F', num(p, 'keep', 0) / 100), rgb(p, 'paper', '#F6EFDF'),
      );
      return { node: shaderNode('crosshatch', u, t.u[0]! * 2 + line * k + 1, [input, t.soft, t.map]), grow: line * k + 1, passes: true };
    }
    case 'engraving': {
      const spacing = Math.max(2, num(p, 'spacing', 9) * k);
      const a = radians(num(p, 'angle', 20));
      const u = edge.concat(
        [1 / spacing, (num(p, 'relief', 45) / 100) * 2.6, num(p, 'contrast', 130) / 100, 0.04], centre, [grain],
        [Math.cos(a), Math.sin(a), 0, 0], rgb(p, 'ink', '#17352C'), rgb(p, 'paper', '#EFEBD8'),
      );
      return { node: shaderNode('engraving', u, 2, [input, soften(env, input, spacing * 1.1)]), passes: true };
    }
    case 'chalkboard': {
      const t = traced(env, input, weight, 0.55);
      const u = edge.concat(
        t.u, centre, [shake], seed, [num(p, 'shading', 40) / 100, fine(env, 1.8)],
        rgb(p, 'board', '#24372F', num(p, 'color', 70) / 100), rgb(p, 'chalk', '#F4F1E6'),
      );
      return { node: shaderNode('chalkboard', u, t.u[0]! + room, [input, t.map]), grow: room, passes: true };
    }
    case 'blueprint': {
      const t = traced(env, input, weight, num(p, 'detail', 60) / 100);
      const u = edge.concat(
        t.u, centre, [num(p, 'grid', 70) / 100], [Math.max(3, num(p, 'gridSize', 45) * k), 1.6 * k, 1, grain],
        rgb(p, 'paper', '#1D4FA3'), rgb(p, 'ink', '#EAF3FF'),
      );
      return { node: shaderNode('blueprint', u, t.u[0]! + 8 * k + 1, [input, t.map]), grow: room, passes: true };
    }
    case 'neonSketch': {
      const t = traced(env, input, weight, 0.55);
      const turns = env.time * (num(p, 'speed', 25) / 100) * 1.2;
      const tubes = shaderNode(
        'artTubes',
        edge.concat(t.u, centre, [k], drawing(env, 0), [turns - Math.floor(turns), 0], rgb(p, 'color', '#FF2BD6'), rgb(p, 'color2', '#19E3FF')),
        t.u[0]! + room, [input, t.map],
      );
      const glow = num(p, 'glow', 100) / 100;
      const sigma = Math.max(0.8, k * (6 + weight * 2.2));
      const u = edge.concat([glow * 2.6, (num(p, 'picture', 20) / 100) * 0.9, 0, 0]);
      return { node: shaderNode('neonSketch', u, 0, [input, tubes, soften(env, tubes, sigma)]), grow: room + sigma * 2.5, passes: true };
    }
    case 'cartoon': {
      const flat = flatten(env, Math.max(1, num(p, 'smooth', 12) * k), 60);
      const t = traced(env, flat, weight, 0.62);
      const u = edge.concat(t.u, [Math.max(1, num(p, 'steps', 4)), num(p, 'saturation', 135) / 100, 0, 0], rgb(p, 'ink', '#15121C'));
      return { node: shaderNode('cartoon', u, t.u[0]! + 1, [flat, t.map, t.soft]), grow: room, passes: true };
    }
    case 'celShade': {
      const flat = flatten(env, Math.max(1, 9 * k), 60);
      const t = traced(env, flat, weight, 0.55);
      const high = num(p, 'highlight', 45) / 100;
      const u = edge.concat(
        t.u, [num(p, 'shadow', 48) / 100, 1.02 - 0.22 * high, (num(p, 'soft', 2) / 100) * 0.5, high],
        rgb(p, 'color', '#7A6CC8', num(p, 'strength', 65) / 100),
      );
      return { node: shaderNode('celShade', u, t.u[0]! + 2, [flat, t.soft, t.map]), grow: room, passes: true };
    }
    case 'popArt': {
      const flat = flatten(env, Math.max(1, 12 * k), 40);
      const t = traced(env, flat, weight, 0.5);
      const off = num(p, 'offset', 9) * k * 0.5;
      const u = edge.concat(
        t.u, centre, [grain], [off * 0.9, off * 0.45, num(p, 'brightness', 0) / 100, 0],
        rgb(p, 'dark', '#2A1FA8'), rgb(p, 'middle', '#FF2D6F'), rgb(p, 'light', '#FFD21F'),
      );
      return { node: shaderNode('popArt', u, t.u[0]! + off + 2, [flat, t.map]), grow: room, passes: true };
    }
    case 'paperCut': {
      const depth = num(p, 'depth', 16) * k;
      const a = radians(num(p, 'angle', -125));
      const u = edge.concat(
        [Math.max(1, num(p, 'layers', 5)), -Math.cos(a) * depth, -Math.sin(a) * depth, 0.62 * Math.min(1, num(p, 'depth', 16) / 6)],
        centre, [grain], rgb(p, 'front', '#35195C', num(p, 'keep', 0) / 100), rgb(p, 'back', '#FFC98A', Math.max(1, 1.6 * k)),
      );
      return { node: shaderNode('paperCut', u, depth * 2.6 + 2, [input, soften(env, input, Math.max(0.8, 4.5 * k))]), passes: true };
    }
    case 'oilPaint': {
      const size = num(p, 'size', 24);
      const lines = flow(env, Math.max(1, size * 0.45 * k));
      const radius = Math.max(1.2, size * 0.8 * k);
      const paint = shaderNode('artPaint', edge.concat(centre, [radius], [0.7, 0, 0, 0]), radius * 1.9 + 1, [input, lines]);
      const u = edge.concat(
        centre, [num(p, 'relief', 75) / 100], [size, num(p, 'saturation', 120) / 100, Math.max(1, k), fine(env, (size + 5) / 5.2)],
      );
      return { node: shaderNode('oilPaint', u, 2 * k + 2, [paint, lines]), grow: radius, passes: true };
    }
    case 'brushStrokes': {
      const cell = Math.max(3, num(p, 'size', 32) * k);
      const lines = flow(env, cell * 0.45);
      const soft = soften(env, input, Math.max(0.8, cell * 0.16));
      const turn = radians(num(p, 'turn', 0));
      const shape = [0.62 + (num(p, 'length', 55) / 100) * 0.62, 0.4, num(p, 'relief', 60) / 100];
      const last = [Math.cos(turn), Math.sin(turn), num(p, 'variety', 40) / 100, 0];
      const big = shaderNode('artStrokes', edge.concat([cx, cy, cell, seed[0]], shape, [0], last), cell * 2, [soft, soft, lines]);
      // Smaller strokes where there is something to describe.
      const small = shaderNode('artStrokes', edge.concat([cx, cy, cell * 0.48, seed[0] + 23], shape, [0.05], last), cell, [big, input, lines]);
      return { node: small, grow: cell * 1.6, passes: true };
    }
    case 'watercolor': {
      const flat = flatten(env, Math.max(1, 14 * k), 25);
      const bleed = num(p, 'bleed', 16) * k;
      const u = edge.concat(
        [bleed, (num(p, 'rims', 60) / 100) * 1.6, num(p, 'paper', 60) / 100, num(p, 'pigment', 85) / 100], centre, [grain], seed, [Math.min(bleed * 0.6, 12 * k), 0],
      );
      return { node: shaderNode('watercolor', u, bleed + 1, [flat, soften(env, flat, Math.max(0.8, 5 * k))]), grow: bleed, passes: true };
    }
    case 'dotPainting': {
      const cell = Math.max(2, num(p, 'size', 18) * k);
      const u = edge.concat(
        [cx, cy, cell, 0.7], [num(p, 'variety', 35) / 100, num(p, 'relief', 30) / 100, 0, 0], rgb(p, 'canvas', '#EFE6D2'),
      );
      return { node: shaderNode('dotPainting', u, cell * 2, [input]), grow: cell };
    }
    case 'emboss': {
      const strength = num(p, 'strength', 180) / 100;
      if (strength <= 0 && num(p, 'keep', 0) >= 100) return null;
      const depth = Math.max(0.7, num(p, 'depth', 6) * k * 0.5);
      const a = radians(num(p, 'angle', -135));
      const u = edge.concat(
        [Math.cos(a) * depth, Math.sin(a) * depth, strength, num(p, 'keep', 0) / 100], rgb(p, 'material', '#8E8E93'),
      );
      return { node: shaderNode('emboss', u, depth + 1, [input]) };
    }
    case 'clay': {
      const flat = flatten(env, Math.max(1, 9 * k), 40);
      const soft = Math.max(1, num(p, 'soft', 18) * 0.4 * k);
      const a = radians(num(p, 'angle', -125));
      const step = Math.max(1, soft * 0.7);
      const u = edge.concat(
        [Math.cos(a) * 0.62, Math.sin(a) * 0.62, 0.7846, num(p, 'shine', 35) / 100], centre, [step],
        seed, [(num(p, 'depth', 55) / 100) * 6, num(p, 'marks', 35) / 100], [fine(env, 2.6), 0, 0, 0],
      );
      return { node: shaderNode('clay', u, step + 1, [flat, soften(env, flat, soft)]), passes: true };
    }
    case 'stainedGlass': {
      const cell = Math.max(3, num(p, 'size', 52) * k);
      const u = edge.concat(
        [cx, cy, cell, num(p, 'lead', 6) * k], [num(p, 'glow', 60) / 100, num(p, 'variety', 50) / 100, 1 / k, 0], rgb(p, 'color', '#1C1C22'),
      );
      const soft = soften(env, input, Math.max(0.8, cell * 0.14));
      return { node: shaderNode('stainedGlass', u, cell * 1.6, [soft]), grow: cell * 0.8, passes: true };
    }
    case 'lowPoly': {
      const cell = Math.max(3, num(p, 'size', 46) * k);
      const u = edge.concat(
        [cx, cy, cell, (num(p, 'irregular', 75) / 100) * 0.72], [num(p, 'facets', 35) / 100, num(p, 'lines', 0) / 100, Math.max(1, 1.5 * k), 0],
      );
      return { node: shaderNode('lowPoly', u, cell * 1.6, [input]), grow: cell };
    }
    case 'hexMosaic': {
      const cell = Math.max(2, num(p, 'size', 36) * k);
      const u = edge.concat(
        [cx, cy, cell, num(p, 'gap', 3) * k], [num(p, 'relief', 60) / 100, num(p, 'variety', 30) / 100, grain, 1 / k], rgb(p, 'grout', '#2A2A30'),
      );
      return { node: shaderNode('hexMosaic', u, cell, [input]), grow: cell * 0.6 };
    }
    case 'crossStitch': {
      const size = num(p, 'size', 20);
      const cell = Math.max(2, size * k);
      const u = edge.concat(
        [cx, cy, cell, 0.08 + (num(p, 'thread', 85) / 100) * 0.2], [Math.max(2, num(p, 'tones', 7)), fine(env, size * 0.18), num(p, 'relief', 80) / 100, 0],
        rgb(p, 'cloth', '#EDE4D0'),
      );
      return { node: shaderNode('crossStitch', u, cell, [input]), grow: cell * 0.6 };
    }
    case 'knit': {
      const size = num(p, 'size', 24);
      const cell = Math.max(2, size * k);
      const u = edge.concat([cx, cy, cell, num(p, 'relief', 85) / 100], [fine(env, size * 0.12), 1 / k, (num(p, 'fuzz', 40) / 100) * Math.min(0.13, 2.4 / size), 0]);
      return { node: shaderNode('knit', u, cell * 1.5, [input]), grow: cell };
    }
    case 'toyBricks': {
      const cell = Math.max(3, num(p, 'size', 36) * k);
      const u = edge.concat(
        [cx, cy, cell, num(p, 'gap', 1.5) * k], [Math.max(2, num(p, 'tones', 6)), num(p, 'relief', 80) / 100, num(p, 'shine', 50) / 100, 0],
      );
      return { node: shaderNode('toyBricks', u, cell * 1.6, [input]), grow: cell * 0.6 };
    }
  }
}
