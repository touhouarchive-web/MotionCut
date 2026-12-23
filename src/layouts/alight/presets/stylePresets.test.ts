import { beforeEach, describe, expect, it } from 'vitest';

import { effectParam } from '@/engine/effectRegistry';
import { useHistoryStore } from '@/engine/historyStore';
import { activeComp } from '@/engine/selectors';
import type { ID, Layer } from '@/engine/types';
import { useProjectStore } from '@/engine/useProjectStore';

import { BUILT_IN_PRESETS, partsOf, presetOf, readPresets } from './stylePresets';

const store = () => useProjectStore.getState();
const layer = (id: ID): Layer => activeComp(store())!.layers[id]!;

describe('style presets', () => {
  let id: ID;
  beforeEach(() => {
    store().newProject({});
    id = store().addShapeLayer('star', null, { start: 0 });
    useHistoryStore.getState().clear();
  });

  it.each(BUILT_IN_PRESETS.map((p) => [p.name, p] as const))('"%s" changes a layer in one undo step', (_name, preset) => {
    expect(preset.parts.length).toBeGreaterThan(0);
    for (const effect of preset.layer.effects) {
      for (const [key, a] of Object.entries(effect.params)) {
        const param = effectParam(effect.type, key)!;
        if (param.kind === 'color') continue;
        expect(a.value, `${effect.type}.${key}`).toBeGreaterThanOrEqual(param.min);
        expect(a.value, `${effect.type}.${key}`).toBeLessThanOrEqual(param.max);
      }
    }
    const before = JSON.stringify(layer(id));
    store().pasteStyle([id], preset.layer, preset.parts);
    const after = layer(id);
    expect(JSON.stringify(after)).not.toBe(before);
    expect(after.effects.map((e) => e.type)).toEqual(preset.layer.effects.map((e) => e.type));
    expect(after.name).toBe('Star');
    useHistoryStore.getState().undo();
    expect(JSON.stringify(layer(id))).toBe(before);
  });

  it('survives being saved, and carries a look to another layer', () => {
    store().addEffect(id, 'glow');
    store().setBlendMode(id, 'screen');
    store().setProperty(id, 'fill.color', '#FF0000', 0);
    const saved = JSON.parse(JSON.stringify([presetOf(store().project!, layer(id), 'p1', 'Mine')])) as unknown;
    const [preset] = readPresets(saved);
    expect(preset).toMatchObject({ id: 'p1', name: 'Mine' });
    expect(preset!.parts).toEqual(['fill', 'stroke', 'blending', 'effects']);
    const other = store().addShapeLayer('rectangle', null, { start: 0 });
    store().pasteStyle([other], preset!.layer, preset!.parts);
    expect(layer(other)).toMatchObject({ blendMode: 'screen', fill: { color: { value: '#FF0000' } } });
    expect(layer(other).effects[0]!.type).toBe('glow');
    expect(layer(other).effects[0]!.id).not.toBe(layer(id).effects[0]!.id);
  });

  it('keeps its proportions in a project of another resolution', () => {
    store().setCanvasSize(2160, 3840);
    store().setProperty(id, 'stroke.width', 40, 0);
    const preset = presetOf(store().project!, layer(id), 'p', 'Thick');
    store().newProject({});
    const other = store().addShapeLayer('rectangle', null, { start: 0 });
    store().pasteStyle([other], preset.layer, ['stroke']);
    expect(layer(other)).toMatchObject({ stroke: { width: { value: 20 } } });
  });

  it('drops saved entries it does not understand', () => {
    const good = presetOf(store().project!, layer(id), 'ok', 'Good');
    const foreign = { ...good, layer: { ...good.layer, effects: [{ type: 'fromTheFuture' }] } };
    expect(readPresets([null, 7, {}, { id: 'x' }, foreign, { ...good, parts: ['nonsense'] }, good]).map((p) => p.id)).toEqual(['ok']);
    expect(readPresets('no')).toEqual([]);
  });

  it('offers only parts the layer has', () => {
    expect(partsOf(layer(id))).toEqual(['fill', 'stroke', 'blending', 'transform']);
    const text = store().addTextLayer({}, { start: 0 });
    store().setClipAnimation(text, 'in', { preset: 'fadeIn', duration: 0.5 });
    expect(partsOf(layer(text))).toEqual(['text', 'blending', 'transform', 'animations']);
  });
});
