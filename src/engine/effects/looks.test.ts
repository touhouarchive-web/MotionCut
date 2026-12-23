import { beforeEach, describe, expect, it } from 'vitest';

import { EFFECTS, FILTER_PRESETS } from '../effectRegistry';
import { useHistoryStore } from '../historyStore';
import { activeComp } from '../selectors';
import type { ID, Layer } from '../types';
import { useProjectStore } from '../useProjectStore';
import { effectFrom, LOOK_GROUPS, LOOKS } from './looks';

const store = () => useProjectStore.getState();
const history = () => useHistoryStore.getState();
const layer = (id: ID): Layer => activeComp(store())!.layers[id]!;

describe('looks', () => {
  it('have names and ids of their own', () => {
    expect(new Set(LOOKS.map((l) => l.id)).size).toBe(LOOKS.length);
    expect(new Set(LOOKS.map((l) => l.label)).size).toBe(LOOKS.length);
    for (const { label } of LOOKS) expect(label.length, label).toBeLessThanOrEqual(16);
    for (const { id } of LOOK_GROUPS) expect(LOOKS.some((l) => l.group === id), id).toBe(true);
  });

  it.each(LOOKS.map((l) => [l.label, l] as const))('"%s" uses effects and settings that exist, within their ranges', (_label, look) => {
    expect(look.steps.length).toBeGreaterThan(0);
    expect(look.steps.length).toBeLessThanOrEqual(4);
    for (const { type, preset, params = {} } of look.steps) {
      const def = EFFECTS[type];
      expect(def, type).toBeDefined();
      if (type === 'filter') expect(FILTER_PRESETS.map((f) => f.id)).toContain(preset);
      else expect(preset ?? null).toBeNull();
      for (const [key, value] of Object.entries(params)) {
        const param = def.params.find((p) => p.key === key);
        const name = `${type}.${key}`;
        expect(param, name).toBeDefined();
        if (param!.kind === 'color') expect(value, name).toMatch(/^#[0-9A-F]{6}$/i);
        else {
          expect(typeof value, name).toBe('number');
          expect(value, name).toBeGreaterThanOrEqual(param!.min);
          expect(value, name).toBeLessThanOrEqual(param!.max);
        }
      }
      expect(Object.keys(effectFrom({ type, preset, params }).params)).toEqual(def.params.map((p) => p.key));
    }
    expect(look.knobs.length).toBeGreaterThanOrEqual(2);
    expect(look.knobs.length).toBeLessThanOrEqual(3);
    for (const [step, key] of look.knobs) expect(EFFECTS[look.steps[step]!.type].params.map((p) => p.key), look.id).toContain(key);
  });
});

describe('applyEffects', () => {
  let id: ID;
  const types = () => layer(id).effects.map((e) => e.type);
  beforeEach(() => {
    store().newProject({});
    id = store().addShapeLayer('star', null, { start: 0 });
    history().clear();
  });

  it('adds a look on top as one undo step, as effects like any others', () => {
    store().addEffect(id, 'border');
    history().clear();
    const ids = store().applyEffects(id, [{ type: 'glow', params: { radius: 70 } }, { type: 'filter', preset: 'noir' }]);
    expect(types()).toEqual(['border', 'glow', 'filter']);
    expect(layer(id).effects.slice(1).map((e) => e.id)).toEqual(ids);
    expect(layer(id).effects[1]!.params.radius!.value).toBe(70);
    expect(layer(id).effects[2]!.preset).toBe('noir');
    history().undo();
    expect(types()).toEqual(['border']);
    expect(history().canUndo).toBe(false);
  });

  it('swaps what it is told to, in the same place', () => {
    const tried = store().applyEffects(id, [{ type: 'glow' }, { type: 'grain' }]);
    store().addEffect(id, 'border');
    store().applyEffects(id, [{ type: 'wave' }], tried);
    expect(types()).toEqual(['wave', 'border']);
    store().applyEffects(id, [], [layer(id).effects[0]!.id]);
    expect(types()).toEqual(['border']);
  });

  it('fits lengths to the resolution, and leaves locked layers alone', () => {
    store().setCanvasSize(2160, 3840);
    store().applyEffects(id, [{ type: 'glow', params: { radius: 50, intensity: 90 } }]);
    expect(layer(id).effects[0]!.params).toMatchObject({ radius: { value: 100 }, intensity: { value: 90 } });
    store().updateLayer(id, { locked: true });
    expect(store().applyEffects(id, [{ type: 'grain' }])).toEqual([]);
    expect(types()).toEqual(['glow']);
  });
});

describe('join', () => {
  let id: ID;
  beforeEach(() => {
    store().newProject({});
    id = store().addShapeLayer('star', null, { start: 0 });
    history().clear();
  });
  const types = () => layer(id).effects.map((e) => e.type);

  it('makes one step of everything that was tried', () => {
    store().addEffect(id, 'border');
    const before = store().project!;
    const first = store().applyEffects(id, [{ type: 'glow' }]);
    const second = store().applyEffects(id, [{ type: 'wave' }], first);
    store().setProperty(id, `effects.${second[0]}.speed`, 3, 0);
    history().join(before);
    expect(types()).toEqual(['border', 'wave']);
    history().undo();
    expect(types()).toEqual(['border']);
    history().redo();
    expect(types()).toEqual(['border', 'wave']);
    history().undo();
    history().undo();
    expect(types()).toEqual([]);
  });

  it('leaves no step when nothing was kept, or everything was undone', () => {
    const before = store().project!;
    const tried = store().applyEffects(id, [{ type: 'glow' }]);
    store().applyEffects(id, [], tried);
    history().join(before);
    expect(history().canUndo).toBe(false);

    const again = store().project!;
    store().applyEffects(id, [{ type: 'glow' }]);
    history().undo();
    history().join(again);
    expect(history().canUndo).toBe(false);
    expect(history().canRedo).toBe(true);
  });

  it('ends a drag that is still open', () => {
    const before = store().project!;
    store().applyEffects(id, [{ type: 'glow' }]);
    store().beginGesture();
    store().setProperty(id, `effects.${layer(id).effects[0]!.id}.radius`, 90, 0);
    history().join(before);
    store().endGesture();
    history().undo();
    expect(types()).toEqual([]);
    expect(history().canUndo).toBe(false);
  });
});
