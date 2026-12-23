import { describe, expect, it } from 'vitest';

import { compileScene } from '@/engine/compileScene';
import { createProject, createShapeLayer, createSpecialLayer, createTrack } from '@/engine/factories';
import type { Layer, Project } from '@/engine/types';

import type { StoreEdit } from './model';

/**
 * The gesture code after the real worklets Babel plugin, rebuilt function by
 * function from code string and captured closure, as the UI thread does it. That
 * shows mistakes plain tests can't: a helper declared after its caller, a
 * parameter default that reads a captured constant, a function without the
 * 'worklet' directive.
 */
const node = async <T>(name: string) => (await import(/* @vite-ignore */ `node:${name}`)) as T;
const { readFileSync, existsSync } = await node<{
  readFileSync: (path: string, encoding: 'utf8') => string;
  existsSync: (path: string) => boolean;
}>('fs');
const { fileURLToPath } = await node<{ fileURLToPath: (url: URL) => string }>('url');
const { createRequire } = await node<{
  createRequire: (from: string) => ((id: string) => unknown) & { resolve: (id: string) => string };
}>('module');

const src = fileURLToPath(new URL('../../', import.meta.url));
const overlay = `${src}canvas/overlay/`;
const require = createRequire(import.meta.url);
const babel = require('@babel/core') as { transformSync: (code: string, options: object) => { code: string } | null };

type Module = Record<string, unknown>;
type Worklet = ((...args: never[]) => unknown) & { __closure?: Record<string, unknown>; __initData?: { code: string } };

const calls: { fn: string; args: unknown[] }[] = [];
/** On the UI thread scheduleOnRN is there natively; here it records the call. */
const scheduleOnRN = Object.assign((fn: { name: string }, ...args: unknown[]) => calls.push({ fn: fn.name, args }), {
  isNative: true,
});

const loaded = new Map<string, Module>();
function load(file: string): Module {
  const known = loaded.get(file);
  if (known) return known;
  const exports: Module = {};
  loaded.set(file, exports);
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
  const resolve = (id: string): Module => {
    if (id === 'react-native-worklets') return { scheduleOnRN };
    const base = id.startsWith('@/') ? src + id.slice(2) : fileURLToPath(new URL(id, `file://${file}`));
    const found = [`${base}.ts`, `${base}/index.ts`].find((p) => existsSync(p));
    if (!found) throw new Error(`Unexpected import ${id} in ${file}`);
    return load(found);
  };
  new Function('exports', 'require', 'global', out!.code)(exports, resolve, globalThis);
  return exports;
}

function onUI(value: unknown, done = new Map<unknown, unknown>()): unknown {
  if (done.has(value)) return done.get(value);
  if (typeof value === 'function') {
    if ('isNative' in value) return value;
    const worklet = value as Worklet;
    if (!worklet.__initData) throw new Error(`Not a worklet: ${worklet.name}`);
    const closure: Record<string, unknown> = {};
    for (const [key, captured] of Object.entries(worklet.__closure ?? {})) {
      if (captured === undefined) throw new Error(`${worklet.name} captured ${key} before it was defined`);
      closure[key] = onUI(captured, done);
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

const FILES = [
  'homography', 'viewportMath', 'gizmoMath', 'snapMath', 'pathFit', 'pathEdit', 'maskMath', 'layerInfo', 'model', 'frame',
  'transformTool', 'cameraTool', 'maskTool', 'drawTool', 'tools', 'gesture', 'settle',
];

describe('on the UI runtime', () => {
  it.each(FILES)('every function of %s.ts arrives whole', (name) => {
    const module = load(`${overlay}${name}.ts`);
    for (const [key, value] of Object.entries(module)) {
      if (typeof value === 'function') expect(() => onUI(value), key).not.toThrow();
    }
  });

  const gesture = load(`${overlay}gesture.ts`);
  const ui = <A extends unknown[], R>(name: string) => onUI(gesture[name]) as (...args: A) => R;
  const down = ui<[object, object, object[], number], boolean>('touchDown');
  const move = ui<[object, object, object[], number], boolean>('touchMove');
  const up = ui<[object, object, object[], number], boolean>('touchUp');
  const command = ui<[object, string], void>('runPathCommand');

  function stage(layers: Layer[], more: Record<string, unknown> = {}) {
    calls.length = 0;
    const project: Project = createProject({ aspect: '9:16' });
    const comp = project.comps[project.rootCompId]!;
    for (const layer of layers) {
      const track = createTrack('visual');
      comp.tracks.push(track);
      layer.trackId = track.id;
      comp.layers[layer.id] = layer;
    }
    const cell = (value: unknown) => ({ value });
    const m = Object.fromEntries(
      Object.entries({
        time: 0, isPlaying: false, scene: compileScene(project), compId: comp.id, overrides: {}, fonts: null,
        view: { width: 360, height: 400 }, selection: [layers[0]!.id], maskId: null, snapping: true, mode: null,
        lasso: true, look: 'full', gizmo: 'full', mainTrack: null, editsText: true, workspace: { zoom: 1, panX: 0, panY: 0 }, hot: null, guides: [], snapKey: '', node: -1, draft: null,
        live: null, pending: [], busy: [], ...more,
      }).map(([key, value]) => [key, cell(value)]),
    ) as Record<string, { value: unknown }>;
    const js = Object.fromEntries(
      ['select', 'leaveMask', 'pause', 'tick', 'hint', 'beginEdit', 'liveEdit', 'press', 'finishEdit', 'finishStroke', 'finishPen', 'keepPath'].map(
        (name) => [name, { name }],
      ),
    );
    const c = { m, js, measure: () => ({ width: 400, height: 100 }), easeTo: (v: unknown) => v };
    const s = { phase: 'idle', fingers: [], owner: -1, tool: { kind: 'none' }, downAt: 0, lastTap: null };
    const drag = (x: number, y: number, dx: number, dy: number, held = 20) => {
      down(c, s, [{ id: 0, x, y }], 1000);
      move(c, s, [{ id: 0, x: x + 8, y }], 1000 + held);
      for (let i = 1; i <= 4; i++) move(c, s, [{ id: 0, x: x + 8 + (dx * i) / 4, y: y + (dy * i) / 4 }], 1100 + held);
      up(c, s, [{ id: 0, x: x + 8 + dx, y: y + dy }], 1200 + held);
    };
    const last = (fn: string) => calls.filter((k) => k.fn === fn).at(-1)?.args[0] as StoreEdit;
    return { c, s, m, drag, last };
  }
  // A 432 px square in the middle of 1080x1920, shown at 400/1920.
  const half = (216 * 400) / 1920;

  it('moves, scales, turns and re-anchors a layer', () => {
    const values = (edit: StoreEdit) => Object.keys(edit.props[0]!.values).sort();
    const body = stage([createShapeLayer('rectangle')]);
    body.drag(180, 200, 40, -30);
    expect(values(body.last('finishEdit'))).toEqual(['transform.x', 'transform.y']);
    const corner = stage([createShapeLayer('rectangle')]);
    corner.drag(180 + half, 200 + half, 20, 20);
    expect(values(corner.last('finishEdit'))).toEqual(['transform.scaleX', 'transform.scaleY']);
    const rotate = stage([createShapeLayer('rectangle')]);
    rotate.drag(180 + half + 20, 200 + half + 20, 0, -40);
    expect(values(rotate.last('finishEdit'))).toEqual(['transform.rotation']);
    const anchor = stage([createShapeLayer('rectangle')]);
    anchor.drag(180, 200, 25, 12, 400);
    expect(values(anchor.last('finishEdit'))).toEqual(['transform.anchorX', 'transform.anchorY', 'transform.x', 'transform.y']);
  });

  it('has the buttons and the corner handle of the simple look', () => {
    const turn = stage([createShapeLayer('rectangle')], { look: 'simple' });
    turn.drag(180 + half, 200 + half, 30, 10);
    expect(Object.keys(turn.last('finishEdit').props[0]!.values).sort()).toEqual([
      'transform.rotation', 'transform.scaleX', 'transform.scaleY',
    ]);
    const remove = stage([createShapeLayer('rectangle')], { look: 'simple' });
    down(remove.c, remove.s, [{ id: 0, x: 180 - half, y: 200 - half }], 0);
    up(remove.c, remove.s, [{ id: 0, x: 180 - half, y: 200 - half }], 50);
    expect(calls.at(-1)).toMatchObject({ fn: 'press', args: ['delete', expect.any(String)] });
  });

  it('pinches layer, workspace and camera', () => {
    for (const layer of [createShapeLayer('rectangle'), createSpecialLayer('camera')]) {
      const t = stage([layer]);
      down(t.c, t.s, [{ id: 0, x: 150, y: 200 }], 0);
      down(t.c, t.s, [{ id: 1, x: 210, y: 200 }], 10);
      move(t.c, t.s, [{ id: 0, x: 145, y: 200 }], 30);
      move(t.c, t.s, [{ id: 0, x: 120, y: 180 }, { id: 1, x: 250, y: 220 }], 30);
      up(t.c, t.s, [{ id: 1, x: 250, y: 220 }], 90);
      move(t.c, t.s, [{ id: 0, x: 130, y: 185 }], 30);
      up(t.c, t.s, [{ id: 0, x: 130, y: 185 }], 120);
      expect(t.last('finishEdit').props.length).toBeGreaterThan(0);
    }
    const free = stage([createShapeLayer('rectangle')], { selection: [] });
    down(free.c, free.s, [{ id: 0, x: 150, y: 200 }], 0);
    down(free.c, free.s, [{ id: 1, x: 210, y: 200 }], 10);
    move(free.c, free.s, [{ id: 0, x: 100, y: 200 }], 30);
    move(free.c, free.s, [{ id: 0, x: 60, y: 200 }], 30);
    expect((free.m.workspace!.value as { zoom: number }).zoom).toBeGreaterThan(1);
  });

  it('selects by tapping', () => {
    const t = stage([createShapeLayer('rectangle')], { selection: [] });
    down(t.c, t.s, [{ id: 0, x: 180, y: 200 }], 0);
    up(t.c, t.s, [{ id: 0, x: 180, y: 200 }], 50);
    expect(calls.map((k) => k.fn)).toEqual(['select']);
  });

  it('edits masks and nodes, and draws', () => {
    const base = { inX: 0, inY: 0, outX: 0, outY: 0 };
    const path = { closed: true, nodes: [{ x: -200, y: -200, ...base }, { x: 200, y: -200, ...base }, { x: 0, y: 200, ...base }] };
    const shape = createShapeLayer('path', path);
    const nodes = stage([shape], { mode: 'editPath' });
    const k = 400 / 1920;
    nodes.drag(180 + 200 * k, 200 - 200 * k, 30, 10);
    expect(nodes.last('finishEdit').path?.path.nodes).toHaveLength(3);
    nodes.m.live!.value = null;
    command(nodes.c, 'smooth');
    expect(nodes.last('finishEdit').path?.path.nodes[1]!.outX).not.toBe(0);

    const stroke = stage([createShapeLayer('rectangle')], { mode: 'freehand', selection: [] });
    stroke.drag(100, 100, 60, 90);
    expect(calls.at(-1)?.fn).toBe('finishStroke');

    const pen = stage([createShapeLayer('rectangle')], { mode: 'pen', selection: [] });
    pen.drag(100, 100, 20, 0);
    pen.drag(250, 120, 0, 30);
    pen.drag(200, 300, 10, 0);
    down(pen.c, pen.s, [{ id: 0, x: 101, y: 101 }], 5000);
    up(pen.c, pen.s, [{ id: 0, x: 101, y: 101 }], 5050);
    expect(calls.at(-1)?.fn).toBe('finishPen');
  });
});
