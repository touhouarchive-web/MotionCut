import { describe, expect, it } from 'vitest';

/**
 * Runs the worklets Babel plugin over the files whose functions work on the UI
 * thread and rebuilds each exported worklet from its code string and captured
 * closure, the way that runtime does. A helper that is declared after its
 * caller is captured as undefined, which neither tsc nor ordinary tests notice.
 */
// By computed name: a plain import would need Node's type definitions, which
// would change globals such as setTimeout for the whole app.
const node = async <T>(name: string) => (await import(/* @vite-ignore */ `node:${name}`)) as T;
const { readFileSync } = await node<{ readFileSync: (path: string, encoding: 'utf8') => string }>('fs');
const { fileURLToPath } = await node<{ fileURLToPath: (url: URL) => string }>('url');
const { createRequire } = await node<{
  createRequire: (from: string) => ((id: string) => unknown) & { resolve: (id: string) => string };
}>('module');

type Exports = Record<string, unknown>;
type Worklet = { name: string; __closure?: Record<string, unknown>; __initData?: { code: string } };

/** Dependency order. The name is how the other files import it. */
const FILES: [string, string][] = [
  ['./selectors', '../../engine/selectors.ts'],
  ['@/engine/snapping', '../../engine/snapping.ts'],
  ['./layout', './layout.ts'],
  ['./motion', './motion.ts'],
];

const native = (name: string) => Object.assign((v: unknown) => v, { fromLibrary: name });

function load(): Record<string, Exports> {
  const require = createRequire(import.meta.url);
  const babel = require('@babel/core') as {
    transformSync: (code: string, options: object) => { code: string } | null;
  };
  const modules: Record<string, Exports> = {
    'react-native-reanimated': { withTiming: native('withTiming'), Easing: { out: native('out'), cubic: native('cubic') } },
  };
  for (const [name, path] of FILES) {
    const file = fileURLToPath(new URL(path, import.meta.url));
    const out = babel.transformSync(readFileSync(file, 'utf8'), {
      filename: file,
      configFile: false,
      babelrc: false,
      plugins: [
        require.resolve('react-native-worklets/plugin'),
        [require.resolve('@babel/plugin-transform-typescript'), { onlyRemoveTypeImports: false }],
        require.resolve('@babel/plugin-transform-modules-commonjs'),
      ],
    });
    const exports: Exports = {};
    const get = (id: string) => {
      const found = modules[id];
      if (!found) throw new Error(`${file} imports ${id}, which this test doesn't know`);
      return found;
    };
    new Function('exports', 'require', 'global', out!.code)(exports, get, globalThis);
    modules[name] = exports;
  }
  return modules;
}

function toUiRuntime(value: unknown, done = new Map<unknown, unknown>()): unknown {
  if (done.has(value)) return done.get(value);
  if (typeof value === 'function') {
    if ('fromLibrary' in value) return value;
    const worklet = value as unknown as Worklet;
    if (!worklet.__initData) throw new Error(`${worklet.name} is not a worklet`);
    const closure: Record<string, unknown> = {};
    const self = { __closure: closure };
    for (const [key, captured] of Object.entries(worklet.__closure ?? {})) {
      if (captured === undefined) throw new Error(`${worklet.name} captured ${key} before it was defined`);
      closure[key] = toUiRuntime(captured, done);
    }
    const code = new Function(`return (${worklet.__initData.code})`)() as (...args: unknown[]) => unknown;
    const run = (...args: unknown[]) => code.apply(self, args);
    done.set(value, run);
    return run;
  }
  if (value !== null && typeof value === 'object') {
    const copy: Exports = {};
    for (const [key, v] of Object.entries(value)) copy[key] = toUiRuntime(v, done);
    return Array.isArray(value) ? Object.values(copy) : copy;
  }
  return value;
}

describe('on the UI runtime', () => {
  const modules = load();

  it('every function of motion.ts can be rebuilt', () => {
    const names = Object.entries(modules['./motion']!).filter(([, v]) => typeof v === 'function');
    expect(names.length).toBeGreaterThan(8);
    for (const [name, value] of names) expect(() => toUiRuntime(value), name).not.toThrow();
  });

  it('runs a drag from pick-up to release', () => {
    const sv = <T>(value: T) => ({ value });
    const drag = {
      mode: sv('none'), layerId: sv(null), start: sv(0), duration: sv(0), sourceRow: sv(-1), targetRow: sv(-1),
      offsetY: sv(0), insertIndex: sv(-1), snapTime: sv(-1),
    };
    const refs = {
      time: sv(5), isScrubbing: sv(false), pps: sv(100), scrollY: sv(0), overscroll: sv(0), viewportWidth: sv(400),
      viewportHeight: sv(300), maxScrollY: sv(0), focused: sv(false), duration: sv(20), fps: sv(30),
      rows: sv([{ id: 'a', index: 0, top: 0, height: 40 }]), geometry: sv({}), magnetic: sv(null), version: sv(0),
      drag, spec: sv<unknown>(null), instance: sv(-1), targets: sv<number[]>([]), fingerX: sv(0), fingerY: sv(0),
      firstFingerX: sv(0), firstFingerY: sv(0), liftX: sv(0), ghostX: sv(0), compact: sv(0), compactTarget: sv(0),
      ghostId: sv(null), grabX: sv(0), acceptedRow: sv(-1), anchor: sv(0), fling: sv('none'), velocity: sv(0),
      ticking: sv(false), tickTime: sv(-1), swallowTap: sv(false),
    };
    const frames: ((t: number) => void)[] = [];
    const before = globalThis.requestAnimationFrame;
    globalThis.requestAnimationFrame = ((f: (t: number) => void) => frames.push(f)) as typeof before;
    try {
      const ui = (name: string) => toUiRuntime(modules['./motion']![name]) as (...args: unknown[]) => unknown;
      const spec = {
        mode: 'move', layerId: 'x', layerType: 'text', start: 4, duration: 2, row: 0, barTop: 0, grabX: 0, grabY: 5,
        vertical: true, min: 0, max: 0, snap: true,
      };
      ui('beginDrag')(refs, spec, 1, 100, 5);
      refs.targets.value = [4.52];
      refs.fingerX.value = 150;
      ui('updateDrag')(refs);
      expect(drag.start.value).toBeCloseTo(4.52, 1);
      expect(drag.snapTime.value).toBe(4.52);
      frames.splice(0).forEach((f) => f(16));
      ui('endDrag')(refs);
      ui('settle')(refs, { x: [4.5, 2] }, null);
      expect(drag.mode.value).toBe('none');
      ui('startFling')(refs, 'x', 900);
      for (let t = 32; frames.length > 0 && t < 9000; t += 16) frames.splice(0).forEach((f) => f(t));
      expect(refs.time.value).toBeGreaterThan(5.5);
      expect(refs.fling.value).toBe('none');
    } finally {
      globalThis.requestAnimationFrame = before;
    }
  });
});
