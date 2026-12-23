import { describe, expect, it } from 'vitest';

import type { ProjectState } from '@/engine/storeTypes';

import { readModel, sameModel } from './model';

const layer = (id: string, trackId: string, start: number, duration: number) => ({ id, trackId, start, duration });
const state = (layers: object[]) =>
  ({
    activeCompId: 'c',
    revision: 0,
    project: { comps: { c: { tracks: [], layers: Object.fromEntries(layers.map((l) => [(l as { id: string }).id, l])) } } },
  }) as unknown as ProjectState;
const rows = [
  { id: 'over', height: 30, trackId: 'over' },
  { id: 'main', height: 50, trackId: 'main', magnetic: true },
];

describe('readModel', () => {
  const s = state([layer('b', 'main', 2, 3), layer('a', 'main', 0, 2), layer('t', 'over', 1, 1)]);

  it('lists where every clip is, and the magnetic row in order of time', () => {
    const model = readModel(s, rows);
    expect(model.geometry).toEqual({ a: [0, 2], b: [2, 3], t: [1, 1] });
    expect(model.magnetic).toEqual({ row: 1, trackId: 'main', ids: ['a', 'b'], starts: [0, 2], durations: [2, 3] });
  });

  it('has no magnetic row when no row says so, and survives a closed project', () => {
    expect(readModel(s, [rows[0]!]).magnetic).toBeNull();
    expect(readModel({ project: null, activeCompId: null, revision: 0 }, rows)).toEqual({ geometry: {}, magnetic: null });
  });

  it('notices moves, new clips and a changed row, and nothing else', () => {
    const model = readModel(s, rows);
    expect(sameModel(model, readModel(s, rows))).toBe(true);
    expect(sameModel(model, readModel(state([layer('a', 'main', 0, 2), layer('b', 'main', 2, 3), layer('t', 'over', 1.5, 1)]), rows))).toBe(false);
    expect(sameModel(model, readModel(state([layer('a', 'main', 0, 2), layer('b', 'main', 2, 3)]), rows))).toBe(false);
    expect(sameModel(model, readModel(s, [...rows].reverse()))).toBe(false);
  });
});
