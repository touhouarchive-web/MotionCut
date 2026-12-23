import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import * as animationPresets from './animationPresets';
import * as bezierMath from './bezierMath';
import { compileScene } from './compileScene';
import * as evaluate from './evaluate';
import * as interpolation from './interpolation';
import * as matrix from './matrix';
import * as timeMap from './timeMap';
import type { Project, Scene } from './types';

// Loaded by computed name on purpose: a plain import would need Node's type
// definitions, and those would change globals such as setTimeout for the whole app.
const node = async <T>(name: string) => (await import(/* @vite-ignore */ `node:${name}`)) as T;
const { readFileSync } = await node<{ readFileSync: (path: string, encoding: 'utf8') => string }>('fs');
const { fileURLToPath } = await node<{ fileURLToPath: (url: URL) => string }>('url');
const { createRequire } = await node<{
  createRequire: (from: string) => ((id: string) => unknown) & { resolve: (id: string) => string };
}>('module');

/** Dependency order: each may import only those before it. */
const FILES = ['bezierMath', 'interpolation', 'timeMap', 'matrix', 'animationPresets', 'evaluate'] as const;
const pathOf = (name: string) => fileURLToPath(new URL(`./${name}.ts`, import.meta.url));

describe('every function is a worklet', () => {
  it.each(FILES)('%s.ts', (name) => {
    const source = ts.createSourceFile(name, readFileSync(pathOf(name), 'utf8'), ts.ScriptTarget.Latest, true);
    const missing: string[] = [];
    let count = 0;
    const visit = (node: ts.Node): void => {
      if (ts.isClassLike(node)) missing.push('class (not allowed in worklet files)');
      if (ts.isFunctionLike(node) && 'body' in node && node.body) {
        count++;
        const body = node.body as ts.ConciseBody;
        const first = ts.isBlock(body) ? body.statements[0] : undefined;
        const directive =
          first && ts.isExpressionStatement(first) && ts.isStringLiteral(first.expression) && first.expression.text;
        if (directive !== 'worklet') {
          const line = source.getLineAndCharacterOfPosition(node.getStart()).line + 1;
          missing.push(`${node.name?.getText() ?? 'anonymous function'} (line ${line})`);
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
    expect(count).toBeGreaterThan(3);
    expect(missing).toEqual([]);
  });

  it.each(FILES)('%s.ts imports no native or JS-only module and keeps no mutable module state', (name) => {
    const text = readFileSync(pathOf(name), 'utf8');
    for (const [, from] of text.matchAll(/^import .* from '([^']+)'|^\} from '([^']+)'/gm)) {
      if (from) expect(from.startsWith('./')).toBe(true);
    }
    expect(text).not.toMatch(/^(let|var) /m);
  });
});

/**
 * The real thing, without a phone: run the worklets Babel plugin over the
 * sources, then rebuild each worklet the way the UI runtime does, from its code
 * string and captured closure. This catches helpers defined after their callers
 * (captured as undefined) and anything that only exists on the JS thread.
 */
type Worklet = ((...args: never[]) => unknown) & {
  __closure?: Record<string, unknown>;
  __initData?: { code: string };
};

function loadTransformed(): Record<string, Record<string, unknown>> {
  const require = createRequire(import.meta.url);
  const babel = require('@babel/core') as {
    transformSync: (code: string, options: object) => { code: string } | null;
  };
  const modules: Record<string, Record<string, unknown>> = {};
  for (const name of FILES) {
    const file = pathOf(name);
    const out = babel.transformSync(readFileSync(file, 'utf8'), {
      filename: file,
      configFile: false,
      babelrc: false,
      plugins: [
        require.resolve('react-native-worklets/plugin'),
        require.resolve('@babel/plugin-transform-typescript'),
        require.resolve('@babel/plugin-transform-modules-commonjs'),
      ],
    });
    const exports: Record<string, unknown> = {};
    const load = (id: string) => modules[id.replace('./', '')] ?? {};
    new Function('exports', 'require', 'global', out!.code)(exports, load, globalThis);
    modules[name] = exports;
  }
  return modules;
}

function toUiRuntime(value: unknown, done = new Map<unknown, unknown>()): unknown {
  if (done.has(value)) return done.get(value);
  if (typeof value === 'function') {
    const worklet = value as Worklet;
    if (!worklet.__initData) throw new Error(`Not a worklet: ${worklet.name}`);
    const closure: Record<string, unknown> = {};
    for (const [key, captured] of Object.entries(worklet.__closure ?? {})) {
      if (captured === undefined) throw new Error(`${worklet.name} captured ${key} before it was defined`);
      closure[key] = toUiRuntime(captured, done);
    }
    const code = new Function(`return (${worklet.__initData.code})`)() as (...args: unknown[]) => unknown;
    const self: { __closure: object; _recur?: unknown } = { __closure: closure };
    const run = (...args: unknown[]) => code.apply(self, args);
    self._recur = run;
    done.set(value, run);
    return run;
  }
  if (value !== null && typeof value === 'object') return JSON.parse(JSON.stringify(value));
  return value;
}

describe('on a second runtime', () => {
  const transformed = loadTransformed();
  const ui = <M extends object, K extends keyof M & string>(module: M, file: string, name: K): M[K] => {
    expect(typeof module[name]).toBe('function');
    return toUiRuntime(transformed[file]![name]) as M[K];
  };

  it('every exported function can be sent there', () => {
    const originals = { bezierMath, interpolation, timeMap, matrix, animationPresets, evaluate };
    for (const name of FILES) {
      for (const [key, value] of Object.entries(originals[name])) {
        if (typeof value === 'function') expect(() => toUiRuntime(transformed[name]![key]), `${name}.${key}`).not.toThrow();
      }
    }
  });

  const num = (value: number, keyframes: object[] = []) => ({ value, keyframes });
  const kf = (time: number, value: number | string, easing: object) => ({ id: `${time}`, time, value, easing });
  const transform = (more: object = {}) => ({
    x: num(0), y: num(0), z: num(0), scaleX: num(1), scaleY: num(1), rotation: num(0), rotationX: num(0),
    rotationY: num(0), anchorX: num(0), anchorY: num(0), skewX: num(0), skewY: num(0), opacity: num(1), ...more,
  });
  const base = (id: string, type: string, trackId: string, more: object) => ({
    id, type, name: id, trackId, start: 0, duration: 4, visible: true, locked: false, colorTag: '#FFFFFF',
    transform: transform(), parentId: null, blendMode: 'normal', masks: [], matte: null, effects: [],
    animations: { in: null, out: null, combo: null }, transition: null, markers: [], ...more,
  });
  const clip = (id: string, start: number, more: object) =>
    base(id, 'video', 't0', {
      start, assetId: 'none', sourceIn: 0, sourceOut: 8, reversed: false, fit: 'contain', muted: false,
      crop: { left: 0, top: 0, right: 0, bottom: 0 }, fadeIn: 1, fadeOut: 1, preservePitch: true,
      volume: num(1, [kf(0, 0, { type: 'bezier', p: [0.4, 0, 0.6, 1] }), kf(3, 1, { type: 'linear' })]),
      speed: { mode: 'curve', preset: null, points: [{ x: 0, rate: 1 }, { x: 0.4, rate: 4 }, { x: 1, rate: 2 }] },
      ...more,
    });
  const layers = [
    clip('a', 0, { transition: { type: 'dissolve', duration: 1 } }),
    clip('b', 4, { animations: { in: null, out: { preset: 'blurOut', duration: 1 }, combo: { preset: 'hopLoop', duration: 1 } } }),
    base('s', 'shape', 't1', {
      parentId: 'n', duration: 8,
      transform: transform({
        x: num(0, [kf(0, 0, { type: 'elastic', mode: 'inOut', amplitude: 1.5, period: 0.3 }), kf(3, 400, { type: 'linear' })]),
        rotationY: num(30),
      }),
      shape: { kind: 'star', width: num(100), height: num(100), cornerRadius: num(0), points: num(5), innerRadius: num(0.5), path: null },
      fill: {
        type: 'solid', color2: num(0), angle: num(0),
        color: { value: '#FF0000', keyframes: [kf(0, '#FF0000', { type: 'bounce', mode: 'out', bounces: 3, decay: 0.25 }), kf(4, '#0000FF', { type: 'linear' })] },
      },
      stroke: { enabled: true, color: num(0), width: num(4), cap: 'butt', join: 'miter', trimStart: num(0), trimEnd: num(1) },
      effects: [{ id: 'e', type: 'glow', enabled: true, preset: null, params: { radius: num(5) } }],
      animations: { in: { preset: 'swingIn', duration: 1 }, out: null, combo: null },
    }),
    base('n', 'null', 't1', { transform: transform({ rotation: num(20), x: num(50) }) }),
    base('c', 'camera', 't2', { duration: 8, zoom: num(1.2), focalLength: num(1200), transform: transform({ rotationX: num(12), z: num(-90) }) }),
  ];
  const project = {
    schemaVersion: 1, id: 'p', name: '', createdAt: 0, updatedAt: 0, fps: 30, rootCompId: 'r', assets: {}, magnetic: true,
    primaryMuted: false, coverTime: 0,
    comps: {
      r: {
        id: 'r', name: '', width: 1080, height: 1920, background: '#000000',
        tracks: ['t0', 't1', 't2'].map((id) => ({ id, kind: 'visual', muted: false, locked: false, hidden: false })),
        layers: Object.fromEntries(layers.map((l) => [l.id, l])),
      },
    },
  } as unknown as Project;
  const scene: Scene = compileScene(project);

  it('evaluates a scene with exactly the same result', () => {
    const run = ui(evaluate, 'evaluate', 'evaluateScene');
    for (let i = 0; i < 80; i++) {
      const time = i / 10;
      expect(run(scene, 'r', time, null)).toEqual(evaluate.evaluateScene(scene, 'r', time, null));
    }
  });

  it('runs the other entry points with the same result', () => {
    const size = () => ({ width: 10, height: 10 });
    const point = { x: 600, y: 900 };
    expect(ui(evaluate, 'evaluate', 'hitTest')(scene, 'r', 1, point, size)).toBe(evaluate.hitTest(scene, 'r', 1, point, size));
    expect(ui(evaluate, 'evaluate', 'layerMatrix')(scene, 'r', 's', 1, null)).toEqual(evaluate.layerMatrix(scene, 'r', 's', 1, null));
    const a = scene.comps.r!.layers.a;
    if (a?.type !== 'video') throw new Error('fixture');
    // Recursive worklet.
    expect(ui(evaluate, 'evaluate', 'audioGainRamp')(a)).toEqual(evaluate.audioGainRamp(a));
    expect(ui(timeMap, 'timeMap', 'sourceToTimeline')(a, 3)).toBe(timeMap.sourceToTimeline(a, 3));
    expect(ui(bezierMath, 'bezierMath', 'splitBezier')([0.87, 0, 0.13, 1], 0.4)).toEqual(
      bezierMath.splitBezier([0.87, 0, 0.13, 1], 0.4),
    );
    expect(ui(bezierMath, 'bezierMath', 'easingLabel')({ type: 'hold' })).toBe('Hold');
    expect(ui(matrix, 'matrix', 'invert4')(matrix.translate4(1, 2, 3))).toEqual(matrix.invert4(matrix.translate4(1, 2, 3)));
    expect(ui(interpolation, 'interpolation', 'lerpColor')('#FF0000', '#00FF00', 0.4)).toBe(
      interpolation.lerpColor('#FF0000', '#00FF00', 0.4),
    );
  });
});
