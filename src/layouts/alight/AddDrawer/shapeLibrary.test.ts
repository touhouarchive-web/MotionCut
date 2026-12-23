import { beforeEach, describe, expect, it } from 'vitest';

import { pathBounds } from '@/engine/factories';
import { activeComp } from '@/engine/selectors';
import { useProjectStore } from '@/engine/useProjectStore';

import { arc, SHAPES, shapeRecipe, SHAPES_PER_PAGE } from './shapeLibrary';

describe('shape library', () => {
  it('fills its pages with unique shapes', () => {
    expect(SHAPES.length % SHAPES_PER_PAGE).toBe(0);
    expect(new Set(SHAPES.map((s) => s.id)).size).toBe(SHAPES.length);
    expect(new Set(SHAPES.map((s) => s.label)).size).toBe(SHAPES.length);
  });

  it.each(SHAPES.filter((s) => s.path).map((s) => [s.id, s.path!] as const))('%s has sound points inside its box', (_id, path) => {
    expect(path.nodes.length).toBeGreaterThanOrEqual(2);
    for (const n of path.nodes) expect([n.x, n.y, n.inX, n.inY, n.outX, n.outY].every(Number.isFinite)).toBe(true);
    const box = pathBounds(path);
    expect(Math.max(box.width, box.height)).toBeGreaterThan(1.1);
    expect(Math.abs(box.center.x) + box.width / 2).toBeLessThan(1.12);
    expect(Math.abs(box.center.y) + box.height / 2).toBeLessThan(1.12);
    // Two points on one spot would make a corner that can't be edited on the canvas.
    path.nodes.forEach((n, i) => {
      const next = path.nodes[(i + 1) % path.nodes.length]!;
      if (i < path.nodes.length - 1 || path.closed) expect(Math.hypot(n.x - next.x, n.y - next.y)).toBeGreaterThan(1e-3);
    });
  });

  it('draws round arcs', () => {
    const nodes = arc(0, 0, 1, 0, Math.PI);
    for (const n of nodes) expect(Math.hypot(n.x, n.y)).toBeCloseTo(1);
    const [a, b] = nodes as [(typeof nodes)[0], (typeof nodes)[0]];
    const mid = (p: number, q: number, r: number, s: number) => (p + 3 * q + 3 * r + s) / 8;
    expect(Math.hypot(mid(a.x, a.x + a.outX, b.x + b.inX, b.x), mid(a.y, a.y + a.outY, b.y + b.inY, b.y))).toBeCloseTo(1, 3);
  });
});

describe('adding a shape from the library', () => {
  beforeEach(() => useProjectStore.getState().newProject({}));

  it.each(SHAPES.map((s) => [s.id, s] as const))('%s becomes a layer with the right values', (_id, def) => {
    const store = useProjectStore.getState();
    const recipe = shapeRecipe(def, 400, '#BCBDC1');
    const id = store.addShapeLayer(recipe.kind, recipe.path, { start: 0 });
    store.setProperties(id, recipe.values, 0);
    const layer = activeComp(useProjectStore.getState())!.layers[id]!;
    if (layer.type !== 'shape') throw new Error('not a shape');
    expect(layer.shape.kind).toBe(def.kind);
    expect(Math.max(layer.shape.width.value, layer.shape.height.value)).toBeGreaterThan(200);
    for (const [path, value] of Object.entries(recipe.values)) {
      const [group, key] = path.split('.') as ['shape' | 'stroke' | 'fill', string];
      expect((layer[group] as unknown as Record<string, { value: unknown }>)[key]!.value, path).toBe(value);
    }
  });
});
