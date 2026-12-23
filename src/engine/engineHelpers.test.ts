import { describe, expect, it } from 'vitest';

import { EFFECTS } from './effectRegistry';
import {
  ASPECT_RATIOS,
  aspectOf,
  aspectSize,
  cloneJson,
  cloneLayer,
  createDemoProject,
  createEffect,
  createMask,
  createProject,
  createShapeLayer,
  createTextLayer,
  createVideoLayer,
  pathBounds,
} from './factories';
import * as engine from './index';
import {
  TRANSFORM_PATHS,
  effectPath,
  getAnimatable,
  hasKeyframeAt,
  layerKeyframeTimes,
  listAnimatable,
  maskPath,
  sanitizeValue,
  segmentAt,
  valueAt,
} from './propertyPath';
import { compDuration, layerAt, layerStack, layersOnTrack } from './selectors';
import { collectSnapTargets, snapRange, snapTime } from './snapping';
import { asset, difference, look, problems, project, rootOf } from './testKit';
import { addLayer } from './timelineOps';
import type { Easing, Project } from './types';
import { MAX_PX_PER_SECOND, useEditorStore } from './useEditorStore';
import { useLayoutModeStore } from './layoutModeStore';
import { validateProject } from './validateProject';

describe('property paths', () => {
  const layer = createShapeLayer('star');
  layer.effects.push(createEffect('glow'));
  layer.masks.push(createMask('ellipse', { width: 100, height: 100 }));
  const fx = layer.effects[0]?.id ?? '';
  const mask = layer.masks[0]?.id ?? '';

  it('lists nothing it cannot read, and reads everything it lists', () => {
    const list = listAnimatable(layer);
    expect(list.every((p) => getAnimatable(layer, p.path) !== null && p.label !== '' && p.group !== '')).toBe(true);
    expect(new Set(list.map((p) => p.path)).size).toBe(list.length);
    for (const path of [...TRANSFORM_PATHS, effectPath(fx, 'radius'), maskPath(mask, 'feather'), 'fill.color', 'stroke.trimEnd', 'shape.points']) {
      expect(list.map((p) => p.path)).toContain(path);
    }
    for (const path of ['volume', 'transform', 'transform.nope', 'effects', `effects.${fx}`, 'effects.x.radius', `masks.${mask}.kind`, 'fill.type', 'name', '']) {
      expect(getAnimatable(layer, path)).toBeNull();
    }
    const video = createVideoLayer(asset('video'));
    expect(listAnimatable(video).map((p) => p.path)).toContain('volume');
  });

  it('answers questions about time in composition time', () => {
    const text = createTextLayer();
    text.start = 2;
    text.duration = 4;
    text.transform.x.keyframes = [
      { id: 'a', time: -1, value: 0, easing: { type: 'linear' } },
      { id: 'b', time: 1, value: 100, easing: { type: 'linear' } },
      { id: 'c', time: 3, value: 0, easing: { type: 'linear' } },
    ];
    text.transform.y.keyframes = [{ id: 'd', time: 1.0001, value: 5, easing: { type: 'linear' } }];
    expect(valueAt(text, 'transform.x', 2)).toBe(50);
    expect(valueAt(text, 'transform.nope', 2)).toBe(0);
    expect(layerKeyframeTimes(text)).toEqual([1, 3]);
    expect(hasKeyframeAt(text, ['transform.x', 'transform.y'], 3.01, 30)).toBe(true);
    expect(hasKeyframeAt(text, ['transform.x', 'transform.y'], 5, 30)).toBe(false);
    expect(hasKeyframeAt(text, ['transform.z'], 3, 30)).toBe(false);
    expect(segmentAt(text, 'transform.x', 3)?.from.id).toBe('b');
    expect(segmentAt(text, 'transform.x', 5)?.from.id).toBe('b');
    expect(segmentAt(text, 'transform.x', 5.5)).toBeNull();
    expect(segmentAt(text, 'transform.y', 3)).toBeNull();
  });

  it('checks values', () => {
    expect(sanitizeValue(layer, 'transform.opacity', -3)).toBe(0);
    expect(sanitizeValue(layer, 'transform.rotation', -3000)).toBe(-3000);
    expect(sanitizeValue(layer, 'shape.width', -3)).toBe(0);
    expect(sanitizeValue(layer, effectPath(fx, 'radius'), 900)).toBe(200);
    expect(sanitizeValue(layer, 'fill.color', '#fff')).toBeNull();
    expect(sanitizeValue(layer, 'fill.color', '#FFFFFF80')).toBe('#FFFFFF80');
    expect(sanitizeValue(layer, 'transform.x', Infinity)).toBeNull();
  });
});

describe('snapping', () => {
  it('takes the nearest target within reach', () => {
    expect(snapTime(1.04, [0, 1, 1.1, 5], 0.1)).toEqual({ time: 1, target: 1 });
    expect(snapTime(3, [0, 1, 1.1, 5], 0.1)).toEqual({ time: 3, target: null });
    expect(snapTime(3, [], 1)).toEqual({ time: 3, target: null });
    expect(snapTime(0.1, [0], 0.1)).toEqual({ time: 0, target: 0 });
  });

  it('snaps whichever edge of a clip is nearer', () => {
    const tail = snapRange(2.05, 2, [2, 4.02], 0.1);
    expect([tail.target, Math.round(tail.time * 1e6) / 1e6]).toEqual([4.02, 2.02]);
    expect(snapRange(2.01, 2, [2, 4.05], 0.1)).toEqual({ time: 2, target: 2 });
    expect(snapRange(2.5, 1, [0], 0.1)).toEqual({ time: 2.5, target: null });
  });

  it('collects edges, markers and the playhead, but not those of the dragged clip', () => {
    const p = project();
    const id = addLayer(p, p.rootCompId, createTextLayer(), { start: 1, duration: 2 });
    const other = addLayer(p, p.rootCompId, createTextLayer(), { start: 4, duration: 2 });
    (rootOf(p).layers[other] as { markers: number[] }).markers = [0.5, 1];
    expect(collectSnapTargets(rootOf(p), { playhead: 2.5, exclude: [id] })).toEqual([0, 2.5, 4, 4.5, 5, 6]);
    expect(collectSnapTargets(rootOf(p), { markers: false })).toEqual([0, 1, 3, 4, 6]);
  });
});

describe('selectors', () => {
  it('reads a composition', () => {
    const p = project();
    const a = addLayer(p, p.rootCompId, createTextLayer(), { start: 0, duration: 2 });
    const comp = rootOf(p);
    const lane = comp.layers[a]?.trackId ?? '';
    const b = addLayer(p, p.rootCompId, createTextLayer(), { start: 2, duration: 2, trackId: lane });
    expect(compDuration(comp)).toBe(4);
    expect(layersOnTrack(comp, lane).map((l) => l.id)).toEqual([a, b]);
    expect(layerStack(comp).map((r) => [r.layer.id, r.trackIndex])).toEqual([[b, 1], [a, 1]]);
    expect([layerAt(comp, lane, 1.9)?.id, layerAt(comp, lane, 2)?.id, layerAt(comp, lane, 4)]).toEqual([a, b, null]);
  });
});

describe('factories', () => {
  it('knows the ratios', () => {
    expect(aspectSize('9:16')).toEqual({ width: 1080, height: 1920 });
    expect(aspectSize('4:5')).toEqual({ width: 1080, height: 1350 });
    expect(aspectSize('21:9', 720)).toEqual({ width: 1680, height: 720 });
    for (const r of ASPECT_RATIOS) {
      const size = aspectSize(r.id);
      expect(aspectOf(size.width, size.height)).toBe(r.id);
      expect([size.width % 2, size.height % 2]).toEqual([0, 0]);
    }
    expect(aspectOf(1000, 1900)).toBeNull();
  });

  it('centres a drawing on itself without moving it', () => {
    const at = (x: number, y: number) => ({ x, y, inX: 0, inY: 0, outX: 0, outY: 0 });
    const layer = createShapeLayer('path', { nodes: [at(100, 50), at(300, 50), at(300, 250)], closed: true });
    expect(difference([layer.transform.x.value, layer.transform.y.value], [200, 150])).toBeLessThan(1e-9);
    const box = pathBounds(layer.shape.path ?? { nodes: [], closed: false });
    expect(difference(box, { center: { x: 0, y: 0 }, width: 200, height: 200 })).toBeLessThan(1e-9);
    expect(createShapeLayer('path', { nodes: [at(5, 5), at(9, 5)], closed: false }).stroke.enabled).toBe(true);
  });

  it('copies with new ids all the way down', () => {
    const demo = createDemoProject();
    for (const layer of Object.values(rootOf(demo).layers)) {
      const copy = cloneLayer(layer);
      const idsOf = (v: unknown): string[] => [...JSON.stringify(v).matchAll(/"id":"([^"]+)"/g)].map((m) => m[1] as string);
      const old = new Set(idsOf(layer));
      expect(idsOf(copy).some((id) => old.has(id))).toBe(false);
      expect(idsOf(copy)).toHaveLength(old.size);
    }
  });

  it('makes a sound demo that uses the engine', () => {
    const demo = createDemoProject();
    expect(problems(demo)).toEqual([]);
    const layers = Object.values(demo.comps).flatMap((c) => Object.values(c.layers));
    expect(compDuration(rootOf(demo))).toBe(8);
    expect([rootOf(demo).width, rootOf(demo).height]).toEqual([1080, 1920]);
    expect(new Set(layers.map((l) => l.type))).toEqual(new Set(['shape', 'text', 'null', 'group', 'adjustment', 'camera']));
    expect(layers.some((l) => l.masks.length > 0) && layers.some((l) => l.parentId) && layers.some((l) => l.transition)).toBe(true);
    expect(new Set(layers.map((l) => l.blendMode)).size).toBeGreaterThan(3);
    for (let t = 0; t < 8; t += 0.25) expect(look(demo, t).length).toBeGreaterThan(4);
  });

  it('gives every effect all its parameters', () => {
    for (const def of Object.values(EFFECTS)) {
      expect(Object.keys(createEffect(def.type).params)).toEqual(def.params.map((p) => p.key));
    }
    expect(createEffect('filter', 'noir').preset).toBe('noir');
    expect(createEffect('filter', 'nonsense').preset).toBe('none');
  });
});

describe('validateProject', () => {
  const demo = () => cloneJson(createDemoProject()) as Project;

  it('gives a good project back unchanged', () => {
    for (const p of [demo(), createProject(), project()]) expect(validateProject(cloneJson(p))).toEqual(p);
  });

  it('refuses what is not a project', () => {
    for (const junk of [null, undefined, 5, 'x', [], {}, { schemaVersion: 1 }, { ...demo(), rootCompId: 'gone' }, { ...demo(), schemaVersion: 99 }, { ...demo(), comps: null }]) {
      expect(validateProject(junk)).toBeNull();
    }
  });

  it('repairs a damaged one', () => {
    const p = demo() as unknown as { comps: Record<string, { tracks: unknown[]; layers: Record<string, Record<string, unknown>> }>; rootCompId: string; fps: unknown; magnetic: unknown };
    const root = p.comps[p.rootCompId];
    if (!root) throw new Error('no root');
    const [a, b, c, d, e, f, g] = Object.values(root.layers);
    if (!a || !b || !c || !d || !e || !f || !g) throw new Error('too few layers');
    const count = Object.keys(root.layers).length;
    p.fps = 'fast';
    delete p.magnetic;
    a.trackId = 'nowhere';
    b.start = null;
    (c.transform as Record<string, unknown>).x = 12;
    delete c.effects;
    d.parentId = d.id;
    e.type = 'hologram';
    f.matte = { layerId: 'gone', mode: 'alpha' };
    (g.transform as Record<string, unknown>).y = {
      value: 1,
      keyframes: [{ id: 'z', time: 2, value: 3 }, { time: 1, value: 4, easing: { type: 'bezier', p: [0, 'x', 1, 1] } }, { time: 'soon', value: 1 }, { id: 's', time: 3, value: 5, easing: { type: 'steps', count: 900 } }],
    };
    root.tracks.reverse();
    const fixed = validateProject(JSON.parse(JSON.stringify(p)));
    if (!fixed) throw new Error('refused');
    expect(problems(fixed)).toEqual([]);
    expect([fixed.fps, fixed.magnetic]).toEqual([30, true]);
    expect(Object.keys(rootOf(fixed).layers)).toHaveLength(count - 1);
    expect(rootOf(fixed).layers[c.id as string]?.transform.x).toEqual({ value: 12, keyframes: [] });
    expect(rootOf(fixed).layers[g.id as string]?.transform.y.keyframes.map((k) => k.time)).toEqual([1, 2, 3]);
    expect(rootOf(fixed).layers[g.id as string]?.transform.y.keyframes[2]?.easing).toEqual({ type: 'steps', count: 60 });
  });

  it('keeps every kind of easing', () => {
    const p = project();
    const easings: Easing[] = [...engine.EASING_PRESETS.map((e) => e.easing), { type: 'steps', count: 7 }];
    const id = addLayer(p, p.rootCompId, createTextLayer(), { start: 0, duration: 60 });
    const layer = rootOf(p).layers[id];
    if (!layer) throw new Error('no layer');
    layer.transform.x.keyframes = easings.map((easing, i) => ({ id: `k${i}`, time: i, value: i, easing: cloneJson(easing) }));
    expect(validateProject(cloneJson(p))).toEqual(p);
  });

  it('separates overlapping clips and groups that share or contain each other', () => {
    const p = demo();
    const root = rootOf(p);
    const group = Object.values(root.layers).find((l) => l.type === 'group');
    if (group?.type !== 'group') throw new Error('no group');
    const twin = { ...cloneJson(group), id: 'twin' };
    root.layers.twin = twin;
    const inner = p.comps[group.compId];
    if (!inner) throw new Error('no comp');
    inner.layers.loop = { ...cloneJson(group), id: 'loop', trackId: inner.tracks[0]?.id ?? '' };
    const fixed = validateProject(cloneJson(p));
    if (!fixed) throw new Error('refused');
    expect(problems(fixed)).toEqual([]);
    expect(rootOf(fixed).layers.twin).toBeDefined();
  });

  it('survives random damage', () => {
    let seed = 7;
    const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let round = 0; round < 150; round++) {
      const p = demo() as unknown;
      const slots: [Record<string, unknown>, string][] = [];
      const walk = (v: unknown) => {
        if (typeof v !== 'object' || v === null) return;
        for (const k of Object.keys(v)) {
          slots.push([v as Record<string, unknown>, k]);
          walk((v as Record<string, unknown>)[k]);
        }
      };
      walk(p);
      for (let i = 0; i < 6; i++) {
        const [holder, key] = slots[Math.floor(rand() * slots.length)] ?? [{}, ''];
        const junk = [null, 'junk', -1, 1e9, {}, [], true, undefined][Math.floor(rand() * 8)];
        if (junk === undefined) delete holder[key];
        else holder[key] = junk;
      }
      const fixed = validateProject(JSON.parse(JSON.stringify(p)));
      if (fixed) expect(problems(fixed), `round ${round}`).toEqual([]);
    }
  });
});

describe('small stores', () => {
  it('editor: selection, zoom, clipboard', () => {
    const s = () => useEditorStore.getState();
    s().select('a');
    s().select('b', true);
    expect(s().selectedLayerIds).toEqual(['a', 'b']);
    s().select('a', true);
    expect(s().selectedLayerIds).toEqual(['b']);
    s().setPxPerSecond(1e9);
    expect(s().pxPerSecond).toBe(MAX_PX_PER_SECOND);
    s().setPxPerSecond(NaN);
    expect(s().pxPerSecond).toBe(MAX_PX_PER_SECOND);
    const text = createTextLayer();
    s().copyLayers([text]);
    text.name = 'changed later';
    expect(s().clipboard[0]?.name).toBe('Text');
    s().toggle('showGrid');
    s().toggle('fullscreen');
    s().resetForProject();
    expect([s().selectedLayerIds, s().fullscreen, s().showGrid, s().clipboard.length]).toEqual([[], false, true, 1]);
  });

  it('layout mode', () => {
    const s = () => useLayoutModeStore.getState();
    expect(s().mode).toBe('capcut');
    s().toggle();
    expect(s().mode).toBe('alight_motion');
    s().setMode('capcut');
    expect(s().mode).toBe('capcut');
  });

  it('the barrel offers everything without clashes', () => {
    for (const name of ['useProjectStore', 'useHistoryStore', 'useEditorStore', 'useLayoutModeStore', 'validateProject', 'createDemoProject', 'compileScene', 'evaluateScene', 'cubicBezier', 'sampleAny', 'retimedDuration', 'snapTime', 'layerStack', 'EFFECTS', 'ANIMATION_PRESETS', 'invert4']) {
      expect(engine, name).toHaveProperty(name);
    }
    expect(difference(1, 1)).toBe(0);
  });
});
