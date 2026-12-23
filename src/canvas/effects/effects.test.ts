import { describe, expect, it, vi } from 'vitest';
import { EFFECTS, FILTER_PRESETS } from '@/engine/effectRegistry';
import type { EffectType, ResolvedEffect, TransitionType } from '@/engine/types';
import { FILTER_LOOKS, gradeUniforms } from '../colorMatrix';
import { programSource, SHADERS } from '../shaders/sksl';
import type { ShaderKey } from '../shaders/sksl';
import { buildEffects, growSteps, sameGraph } from './graph';
import type { FilterInput } from './graph';
import { invert3, mapBox, mul3, rasterScale } from './space';
import type { Box, Mat3 } from './space';
import { pairMode, transitionSide } from './transitions';

vi.mock('@shopify/react-native-skia', () => import('./fakeSkia'));

const box: Box = [-540, -960, 540, 960];
const context = { k: 1, box, ink: box, opaque: false, fills: false, time: 1.23 };

function resolved(type: EffectType, overrides: Record<string, number | string> = {}): ResolvedEffect {
  const params: ResolvedEffect['params'] = {};
  for (const p of EFFECTS[type].params) params[p.key] = p.default;
  return { id: type, type, preset: type === 'filter' ? 'noir' : null, params: { ...params, ...overrides } };
}

function walk(node: FilterInput, visit: (n: NonNullable<FilterInput>) => void): void {
  if (!node) return;
  visit(node);
  if (node.op === 'shader') node.inputs.forEach((i) => walk(i, visit));
  else if (node.op === 'blend') [node.back, node.front].forEach((i) => walk(i, visit));
  else if (node.op !== 'picture') walk(node.input, visit);
}

describe('shaders', () => {
  it('follow the uniform and child conventions the backends rely on', () => {
    for (const key of Object.keys(SHADERS) as ShaderKey[]) {
      const { body, uniforms, children } = SHADERS[key];
      const used = new Set([...body.matchAll(/\bu(\d)\b/g)].map((m) => Number(m[1])));
      expect([...used].every((u) => u < uniforms), key).toBe(true);
      expect(body, key).not.toMatch(/\buniform\b/);
      const source = programSource([key]);
      expect([...source.matchAll(/uniform shader (\w+);/g)].map((m) => m[1]), key).toEqual(['image', 'aux', 'mask'].slice(0, children));
      expect(source, key).toContain(`uniform float4 u[${uniforms}];`);
      expect(source, key).not.toMatch(/\bu\d\b/);
    }
  });

  it('combine into one program, each step reading the one before', () => {
    const source = programSource(['glitch', 'vignette', 'grain', 'grain']);
    const count = (what: string) => source.split(what).length - 1;
    expect(count('float hash(')).toBe(1);
    expect(count('float luma(')).toBe(1);
    expect(count('half4 main(')).toBe(1);
    expect(source).toContain(`uniform float4 u[${SHADERS.glitch.uniforms + SHADERS.vignette.uniforms + 2 * SHADERS.grain.uniforms}];`);
    // Only the first step looks at the picture itself.
    expect(source.lastIndexOf('image.eval(')).toBeLessThan(source.indexOf('half4 step1('));
    expect(source.slice(source.indexOf('half4 main('))).toContain('step2(p)');
  });

  it('get as many uniforms and inputs as they declare, for every effect', () => {
    for (const type of Object.keys(EFFECTS) as EffectType[]) {
      for (const opaque of [false, true]) {
        const params: Record<string, number> = type === 'colorAdjust' ? { hue: 30 } : {};
        const { node } = buildEffects([resolved(type, params)], { ...context, opaque });
        expect(node, type).not.toBeNull();
        walk(node, (n) => {
          if (n.op !== 'shader') return;
          const name = n.keys.join('+');
          expect(n.uniforms.length, name).toBe(n.keys.reduce((sum, key) => sum + SHADERS[key].uniforms * 4, 0));
          expect(n.uniforms.every((u) => Number.isFinite(u)), name).toBe(true);
          expect(n.inputs.length, name).toBe(SHADERS[n.keys[0]!].children);
          expect(Number.isFinite(n.reach) && n.reach >= 0, name).toBe(true);
        });
      }
    }
  });
});

describe('buildEffects', () => {
  it('leaves out effects at zero', () => {
    const zero: ResolvedEffect[] = [
      resolved('gaussianBlur', { radius: 0 }), resolved('directionalBlur', { distance: 0 }), resolved('zoomBlur', { amount: 0 }),
      resolved('chromaticAberration', { amount: 0 }), resolved('glow', { intensity: 0 }), resolved('vignette', { amount: 0 }),
      resolved('dropShadow', { opacity: 0 }), resolved('border', { width: 0 }), resolved('chromaKey', { similarity: 0 }),
      resolved('colorAdjust'), resolved('filter', { intensity: 0 }), resolved('grain', { amount: 0 }), resolved('pixelate', { size: 1 }),
      resolved('wave', { amplitude: 0 }), resolved('glitch', { amount: 0 }), resolved('mosaicTile', { columns: 1, rows: 1 }),
    ];
    for (const e of zero) expect(buildEffects([e], context).node, e.type).toBeNull();
  });

  it('scales sizes with the raster', () => {
    const effects = [resolved('gaussianBlur'), resolved('dropShadow')];
    const one = buildEffects(effects, context);
    const two = buildEffects(effects, { ...context, k: 2 });
    expect(two.spread).toBeCloseTo(one.spread * 2);
  });

  it('keeps the edge of a solid picture, until something reaches past it', () => {
    const blur = resolved('gaussianBlur');
    const solid = { ...context, opaque: true };
    expect(buildEffects([blur], solid).node).toMatchObject({ op: 'blur', rect: box });
    expect(buildEffects([blur], solid).spread).toBe(0);
    expect(buildEffects([resolved('border'), blur], solid).node).toMatchObject({ op: 'blur', rect: null });
  });

  it('gives the same grain and glitch for the same time', () => {
    for (const type of ['grain', 'glitch'] as const) {
      const at = (time: number) => JSON.stringify(buildEffects([resolved(type)], { ...context, time }).node);
      expect(at(1)).toBe(at(1));
      expect(at(1)).not.toBe(at(1.5));
    }
  });

  it('puts colour effects into the step before them', () => {
    const { node, taps } = buildEffects([resolved('chromaticAberration'), resolved('vignette'), resolved('grain')], context);
    expect(node).toMatchObject({ op: 'shader', keys: ['chromaticAberration', 'vignette', 'grain'], inputs: [null] });
    expect(taps).toBe(3);
    expect(buildEffects([resolved('gaussianBlur'), resolved('vignette')], context).node).toMatchObject({
      op: 'shader', keys: ['vignette'], inputs: [{ op: 'blur' }],
    });
  });

  it('tells whether two graphs draw the same', () => {
    const all = (Object.keys(EFFECTS) as EffectType[]).map((t) => resolved(t, t === 'colorAdjust' ? { hue: 30 } : {}));
    const at = (effects: ResolvedEffect[], k = 1) => buildEffects(effects, { ...context, k }).node;
    expect(sameGraph(at(all), at(all))).toBe(true);
    expect(sameGraph(null, null)).toBe(true);
    for (const e of all) {
      expect(sameGraph(at([e]), at([e])), e.type).toBe(true);
      expect(sameGraph(at([e]), null), e.type).toBe(false);
      for (const p of EFFECTS[e.type].params) {
        if (p.kind === 'color' || typeof p.default !== 'number') continue;
        const other = { ...e, params: { ...e.params, [p.key]: p.default === p.max ? p.min : p.max } };
        const node = at([other]);
        if (JSON.stringify(node) !== JSON.stringify(at([e]))) expect(sameGraph(at([e]), node), `${e.type} ${p.key}`).toBe(false);
      }
    }
  });

  it('grows outlines in steps that leave no holes', () => {
    for (const width of [0.5, 3, 8, 40, 100, 400]) {
      const steps = growSteps(width);
      expect(steps.reduce((a, b) => a + b, 0)).toBeCloseTo(width);
      let thickness = 1.5;
      for (const r of steps) {
        expect(r).toBeLessThanOrEqual(thickness * 2 + 1e-6);
        thickness += r * 2;
      }
    }
  });
});

describe('filters', () => {
  it('have a look for every preset', () => {
    for (const { id } of FILTER_PRESETS) {
      if (id === 'none') expect(gradeUniforms(id, 1)).toBeNull();
      else expect(gradeUniforms(id, 1), id).toHaveLength(24);
    }
    expect(Object.keys(FILTER_LOOKS)).toHaveLength(FILTER_PRESETS.length - 1);
  });
});

describe('transitions', () => {
  const types: TransitionType[] = [
    'dissolve', 'fadeBlack', 'fadeWhite', 'slideLeft', 'slideRight', 'slideUp', 'slideDown', 'wipeLeft', 'wipeRight',
    'zoomIn', 'zoomOut', 'spin', 'blur',
  ];
  const same = (m: Mat3 | null) => m === null || [1, 0, 0, 0, 1, 0, 0, 0, 1].every((v, i) => Math.abs(m[i]! - v) < 1e-6);

  it('start with the old clip untouched and end with the new one', () => {
    for (const type of types) {
      const first = transitionSide(type, 'out', 0, 1080, 1920);
      const last = transitionSide(type, 'in', 1, 1080, 1920);
      for (const side of [first, last]) {
        expect(side.alpha, type).toBe(1);
        expect(same(side.move), type).toBe(true);
        expect(side.blur, type).toBe(0);
        expect(side.tint?.[3] ?? 0, type).toBe(0);
        if (side.clip) expect(side.clip, type).toEqual([0, 0, 1080, 1920]);
      }
    }
  });

  it('cross at full strength', () => {
    for (const type of types.filter((t) => pairMode(t) === 'cross')) {
      for (let p = 0; p <= 1; p += 0.1) {
        expect(transitionSide(type, 'out', p, 100, 100).alpha + transitionSide(type, 'in', p, 100, 100).alpha).toBeCloseTo(1);
      }
    }
  });

  it('never let the background show through a pair that lies on top of each other', () => {
    for (const type of types.filter((t) => pairMode(t) === 'outOnTop')) {
      for (let p = 0; p <= 1; p += 0.05) {
        const out = transitionSide(type, 'out', p, 1080, 1920);
        const into = transitionSide(type, 'in', p, 1080, 1920);
        expect(into.alpha).toBe(1);
        const covers = (m: Mat3 | null) => {
          const back = m ? invert3(m) : null;
          const seen = back ? mapBox(back, [0, 0, 1080, 1920]) : [0, 0, 1080, 1920];
          return seen![0]! > -25 && seen![1]! > -25 && seen![2]! < 1105 && seen![3]! < 1945;
        };
        expect(out.alpha === 1 && type !== 'zoomOut' ? covers(out.move) || covers(into.move) : covers(into.move), `${type} ${p}`).toBe(true);
      }
    }
  });
});

describe('space', () => {
  it('inverts what it multiplies', () => {
    const m: Mat3 = [2, 0.3, 40, -0.1, 1.5, 7, 0.0002, -0.0001, 1];
    const back = mul3(m, invert3(m)!);
    [1, 0, 0, 0, 1, 0, 0, 0, 1].forEach((v, i) => expect(back[i]).toBeCloseTo(v));
    expect(invert3([1, 0, 0, 0, 0, 0, 0, 0, 1])).toBeNull();
  });

  it('measures scale through rotation, squash and perspective', () => {
    const unit: Box = [-1, -1, 1, 1];
    expect(rasterScale([0, -3, 0, 3, 0, 0, 0, 0, 1], unit)).toBeCloseTo(3);
    expect(rasterScale([4, 0, 0, 0, 1, 0, 0, 0, 1], unit)).toBeCloseTo(4);
    expect(rasterScale([1, 0, 0, 0, 1, 0, 0.5, 0, 1], unit)).toBeCloseTo(2);
  });

  it('knows when a box reaches behind the eye', () => {
    expect(mapBox([1, 0, 0, 0, 1, 0, 1, 0, 1], [-2, -1, 2, 1])).toBeNull();
  });
});
