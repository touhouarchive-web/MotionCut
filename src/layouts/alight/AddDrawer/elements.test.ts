import { beforeEach, describe, expect, it } from 'vitest';

import { compileScene } from '@/engine/compileScene';
import { evaluateScene } from '@/engine/evaluate';
import { useHistoryStore } from '@/engine/historyStore';
import { forEachAnimatable } from '@/engine/propertyPath';
import type { AspectRatioId, Layer, Project } from '@/engine/types';
import { useEditorStore } from '@/engine/useEditorStore';
import { useProjectStore } from '@/engine/useProjectStore';

import { buildElement, ELEMENTS, insertElement } from './elements';

const store = () => useProjectStore.getState();
const project = () => store().project!;
const root = () => project().comps[project().rootCompId]!;
const ids = ELEMENTS.map((e) => e.id);
type RawGlob = { glob: (patterns: string[], options: object) => Record<string, string> };
const ASPECTS: AspectRatioId[] = ['9:16', '16:9', '1:1'];

function numbers(layer: Layer): number[] {
  const out = [layer.start, layer.duration];
  forEachAnimatable(layer, (a) => {
    for (const v of [a.value, ...a.keyframes.flatMap((k) => [k.time, k.value])]) if (typeof v === 'number') out.push(v);
  });
  return out;
}

/** The promises `types.ts` makes about a project, for every composition in it. */
function expectValid(p: Project): void {
  expect(JSON.parse(JSON.stringify(p))).toEqual(p);
  for (const comp of Object.values(p.comps)) {
    const tracks = new Set(comp.tracks.map((t) => t.id));
    const layers = Object.values(comp.layers);
    for (const layer of layers) {
      expect(tracks.has(layer.trackId), `${layer.name} sits on a track`).toBe(true);
      expect(layer.duration).toBeGreaterThan(0);
      expect(numbers(layer).every(Number.isFinite), `${layer.name} has only finite numbers`).toBe(true);
      if (layer.parentId) expect(comp.layers[layer.parentId], `${layer.name}'s parent`).toBeDefined();
      if (layer.type === 'group') expect(p.comps[layer.compId]).toBeDefined();
      forEachAnimatable(layer, (a) => {
        const times = a.keyframes.map((k) => k.time);
        expect(times).toEqual([...new Set(times)].sort((x, y) => x - y));
      });
    }
    for (const a of layers) {
      for (const b of layers) {
        if (a.id >= b.id || a.trackId !== b.trackId) continue;
        const overlap = Math.min(a.start + a.duration, b.start + b.duration) - Math.max(a.start, b.start);
        expect(overlap, `${a.name} and ${b.name} share a track`).toBeLessThan(1e-6);
      }
    }
  }
}

describe('ready-made elements', () => {
  beforeEach(() => {
    store().newProject({ name: 'Test', aspect: '9:16', fps: 30 });
    useEditorStore.getState().resetForProject();
  });

  it('offers at least eight, with unique ids and names', () => {
    expect(ELEMENTS.length).toBeGreaterThanOrEqual(8);
    expect(new Set(ids).size).toBe(ids.length);
    expect(new Set(ELEMENTS.map((e) => e.label)).size).toBe(ids.length);
  });

  it.each(ids)('%s becomes one valid, selected group at the playhead', (id) => {
    const def = ELEMENTS.find((e) => e.id === id)!;
    const groupId = insertElement(id, 1.5);
    expect(groupId).not.toBeNull();
    const layers = Object.values(root().layers);
    expect(layers).toHaveLength(1);
    const group = layers[0]!;
    expect(group).toMatchObject({ id: groupId, type: 'group', name: def.label });
    expect(group.start).toBeCloseTo(1.5, 5);
    expect(group.duration).toBeCloseTo(def.duration, 1);
    const inner = project().comps[group.type === 'group' ? group.compId : '']!;
    expect(Object.keys(inner.layers).length).toBeGreaterThanOrEqual(2);
    expect(useEditorStore.getState().selectedLayerIds).toEqual([groupId]);
    expectValid(project());
  });

  it.each(ids)('%s is one undo step', (id) => {
    const before = JSON.stringify(root());
    insertElement(id, 0);
    const after = JSON.stringify(root());
    expect(after).not.toBe(before);
    useHistoryStore.getState().undo();
    expect(JSON.stringify(root())).toBe(before);
    expect(Object.keys(project().comps)).toHaveLength(1);
    expect(useHistoryStore.getState().canUndo).toBe(false);
    useHistoryStore.getState().redo();
    expect(JSON.stringify(root())).toBe(after);
  });

  it.each(ids)('%s keeps its drawing order and draws something at every moment', (id) => {
    const def = ELEMENTS.find((e) => e.id === id)!;
    const parts = buildElement(def, root(), 30).filter((l) => l.type !== 'null').map((l) => l.name);
    insertElement(id, 0);
    const scene = compileScene(project());
    const inner = Object.values(scene.comps).find((c) => c.id !== scene.rootCompId)!;
    expect(inner.order.map((l) => inner.layers[l]!.name).filter((n) => parts.includes(n))).toEqual(parts);
    for (const share of [0.3, 0.5, 0.7]) {
      const drawn = evaluateScene(scene, inner.id, def.duration * share, null);
      expect(drawn.some((d) => d.opacity > 0.01), `${share} of the way`).toBe(true);
    }
  });

  it('uses only bundled fonts', () => {
    // fonts.ts loads Skia, which vitest can't, so the list is read from its source.
    const [source = ''] = Object.values(
      (import.meta as unknown as RawGlob).glob(['../../../canvas/fonts.ts'], { query: '?raw', import: 'default', eager: true }),
    );
    const bundled = [...source.matchAll(/id: '([^']+)', label:/g)].map((m) => m[1]);
    expect(bundled.length).toBeGreaterThan(5);
    for (const def of ELEMENTS) {
      for (const layer of buildElement(def, root(), 30)) {
        if (layer.type === 'text') expect(bundled, `${def.label}: ${layer.name}`).toContain(layer.text.fontFamily);
      }
    }
  });

  it('fits every aspect ratio', () => {
    for (const aspect of ASPECTS) {
      store().newProject({ aspect, fps: 24 });
      for (const id of ids) insertElement(id, 0);
      expectValid(project());
      const { width, height } = root();
      for (const layer of buildElement(ELEMENTS.find((e) => e.id === 'lowerThird')!, root(), 24)) {
        const last = (a: { value: number; keyframes: { value: number }[] }) =>
          Math.max(Math.abs(a.value), ...a.keyframes.map((k) => Math.abs(k.value)));
        expect(last(layer.transform.x)).toBeLessThan(width / 2);
        expect(last(layer.transform.y)).toBeLessThan(height / 2);
      }
    }
  });

  it('works inside an opened group too', () => {
    const outer = insertElement('badge', 0)!;
    const layer = root().layers[outer]!;
    if (layer.type !== 'group') throw new Error('not a group');
    store().openComp(layer.compId);
    const nested = insertElement('burst', 0);
    expect(project().comps[layer.compId]!.layers[nested!]).toBeDefined();
    expectValid(project());
  });
});
