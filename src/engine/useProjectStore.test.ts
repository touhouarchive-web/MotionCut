import { beforeEach, describe, expect, it } from 'vitest';

import { EFFECT_LIST } from './effectRegistry';
import { cloneJson, createDemoProject } from './factories';
import { useHistoryStore } from './historyStore';
import { listAnimatable } from './propertyPath';
import { compDuration, layersOnTrack } from './selectors';
import { F, asset, problems, project, random } from './testKit';
import { SPEED_CURVE_PRESETS } from './timeMap';
import type { BlendMode, Composition, Easing, ID, Layer, Project } from './types';
import type { StylePart } from './storeTypes';
import { presetFrom } from './timelineOps';
import { useEditorStore } from './useEditorStore';
import { HISTORY_LIMIT, useProjectStore } from './useProjectStore';
import { validateProject } from './validateProject';

const store = () => useProjectStore.getState();
const history = () => useHistoryStore.getState();
const editor = () => useEditorStore.getState();
const now = () => store().project as Project;
const comp = () => now().comps[store().activeCompId as ID] as Composition;
const layer = (id: ID) => comp().layers[id] as Layer;
const pastCount = () => useProjectStore.temporal.getState().pastStates.length;

beforeEach(() => store().loadProject(project()));

describe('lifecycle', () => {
  it('starts, loads and closes without history', () => {
    store().newProject({ name: ' My film ', aspect: '16:9', fps: 60 });
    expect([now().name, now().fps, comp().width, comp().height]).toEqual(['My film', 60, 1920, 1080]);
    store().addTextLayer();
    expect(history().canUndo).toBe(true);
    store().loadProject(createDemoProject());
    expect([history().canUndo, history().canRedo]).toEqual([false, false]);
    expect(editor().selectedLayerIds).toEqual([]);
    store().closeProject();
    expect([store().project, store().activeCompId]).toEqual([null, null]);
    history().undo();
    expect(store().project).toBeNull();
    expect(store().addTextLayer()).toBe('');
  });

  it('does not share the loaded object', () => {
    const p = project();
    store().loadProject(p);
    store().renameProject('Other');
    expect(p.name).toBe('Test');
  });
});

describe('undo and redo', () => {
  it('goes back and forth to equal states', () => {
    const states = [now()];
    const id = store().addMediaLayer('v10', { target: 'primary' });
    states.push(now());
    store().splitLayer(id, 3);
    states.push(now());
    store().setProperty(id, 'transform.x', 40, 0);
    states.push(now());
    for (let i = states.length - 2; i >= 0; i--) {
      history().undo();
      expect(now()).toBe(states[i]);
    }
    expect(history().canUndo).toBe(false);
    for (let i = 1; i < states.length; i++) {
      history().redo();
      expect(now()).toBe(states[i]);
    }
    expect(history().canRedo).toBe(false);
  });

  it('ignores edits that change nothing', () => {
    const id = store().addTextLayer();
    const [before, revision, count] = [now(), store().revision, pastCount()];
    store().setProperty(id, 'transform.x', 0, 0);
    store().updateLayer(id, { name: layer(id).name });
    store().updateTextStyle(id, { background: { ...cloneJson(layer(id) as Layer & { type: 'text' }).text.background } });
    store().moveLayer(id, 0);
    store().setMagnetic(true);
    store().removeLayers(['nobody']);
    expect(store().splitLayer(id, 0)).toBeNull();
    expect(now()).toBe(before);
    expect([store().revision, pastCount()]).toEqual([revision, count]);
  });

  it('collapses a gesture, however deep, into one step', () => {
    const id = store().addTextLayer();
    const before = now();
    const count = pastCount();
    store().beginGesture();
    for (let i = 0; i < 50; i++) store().setProperty(id, 'transform.x', i, 0);
    store().beginGesture();
    store().addShapeLayer('star');
    store().endGesture();
    store().setProperty(id, 'transform.y', 9, 0);
    expect(pastCount()).toBe(count);
    store().endGesture();
    expect(pastCount()).toBe(count + 1);
    history().undo();
    expect(now()).toBe(before);
    history().redo();
    expect(layer(id).transform.x.value).toBe(49);
  });

  it('leaves no step, and keeps redo, when a gesture ends where it began', () => {
    const id = store().addTextLayer();
    store().setProperty(id, 'transform.x', 5, 0);
    history().undo();
    const count = pastCount();
    store().beginGesture();
    store().setProperty(id, 'transform.x', 80, 0);
    store().setProperty(id, 'transform.x', 0, 0);
    store().endGesture();
    store().endGesture();
    expect([pastCount(), history().canRedo]).toEqual([count, true]);
  });

  it('undo during a gesture that never ended still works, and so does recording afterwards', () => {
    const id = store().addTextLayer();
    store().beginGesture();
    store().setProperty(id, 'transform.x', 80, 0);
    history().undo();
    expect(layer(id).transform.x.value).toBe(0);
    store().setProperty(id, 'transform.x', 3, 0);
    history().undo();
    expect(layer(id).transform.x.value).toBe(0);
    expect(layer(id)).toBeDefined();
  });

  it('keeps a limited number of steps', () => {
    const id = store().addTextLayer();
    for (let i = 1; i <= HISTORY_LIMIT + 20; i++) store().setProperty(id, 'transform.x', i, 0);
    expect(pastCount()).toBe(HISTORY_LIMIT);
    store().beginGesture();
    store().setProperty(id, 'transform.x', -1, 0);
    store().endGesture();
    expect(pastCount()).toBe(HISTORY_LIMIT);
  });

  it('shares everything an edit did not touch, so steps are cheap', () => {
    store().loadProject(createDemoProject());
    const before = now();
    const [first, second] = Object.keys(comp().layers) as [ID, ID];
    store().setProperty(first, 'transform.anchorX', 12, 0);
    const root = before.rootCompId;
    expect(now().comps[root]).not.toBe(before.comps[root]);
    expect(now().comps[root]?.layers[second]).toBe(before.comps[root]?.layers[second]);
    expect(now().comps[root]?.layers[first]?.effects).toBe(before.comps[root]?.layers[first]?.effects);
    expect(now().comps[root]?.tracks).toBe(before.comps[root]?.tracks);
    expect(now().assets).toBe(before.assets);
    for (const id of Object.keys(before.comps)) if (id !== root) expect(now().comps[id]).toBe(before.comps[id]);
  });

  it('counts revisions also for undo', () => {
    store().addTextLayer();
    const r = store().revision;
    history().undo();
    expect(store().revision).toBe(r + 1);
  });

  it('changes the canvas size in one step', () => {
    store().loadProject(createDemoProject());
    const before = now();
    store().setCanvasSize(2160, 3840);
    expect(pastCount()).toBe(1);
    expect(comp().width).toBe(2160);
    history().undo();
    expect(now()).toBe(before);
  });
});

describe('live edits inside a gesture', () => {
  it('trims from where the drag began, also on a magnetic storyline', () => {
    const a = store().addMediaLayer('v10', { target: 'primary' });
    store().addMediaLayer('v4', { target: 'primary' });
    store().toggleKeyframe(a, ['transform.x'], 9);
    store().beginGesture();
    for (const t of [1, 2, 3, 2.5]) store().trimLayer(a, 'start', t);
    const clip = layer(a);
    expect(clip.type === 'video' && [clip.start, clip.duration, clip.sourceIn]).toEqual([0, 7.5, 2.5]);
    expect(clip.transform.x.keyframes[0]?.time).toBeCloseTo(6.5, 9);
    store().trimLayer(a, 'start', 0);
    store().endGesture();
    expect(layer(a).duration).toBe(10);
    expect(problems(now())).toEqual([]);
  });

  it('a keyframe dragged across another does not swallow it', () => {
    const id = store().addTextLayer(undefined, { duration: 5 });
    store().toggleKeyframe(id, ['transform.x'], 0);
    store().setProperty(id, 'transform.x', 1, 1);
    store().setProperty(id, 'transform.x', 2, 2);
    const kf = layer(id).transform.x.keyframes[0]?.id as ID;
    store().beginGesture();
    for (let t = 0; t <= 3.001; t += 0.1) store().moveKeyframe(id, 'transform.x', kf, t);
    store().endGesture();
    expect(layer(id).transform.x.keyframes.map((k) => Math.round(k.time))).toEqual([1, 2, 3]);
    store().beginGesture();
    for (const t of [2.5, 2, 1.5]) store().moveKeyframesAt(id, 3, t);
    store().endGesture();
    expect(layer(id).transform.x.keyframes).toHaveLength(3);
  });

  it('dragging over a neighbour and back returns to the same track', () => {
    const a = store().addTextLayer(undefined, { start: 0, duration: 4 });
    const lane = layer(a).trackId;
    const b = store().addTextLayer(undefined, { start: 5, duration: 1, trackId: lane });
    store().beginGesture();
    for (const t of [4, 2, 1, 6]) store().moveLayer(b, t);
    store().endGesture();
    expect([layer(b).trackId, layer(b).start]).toEqual([lane, 6]);
  });
});

describe('selection', () => {
  it('selects what is created', () => {
    const id = store().addShapeLayer('ellipse');
    expect(editor().selectedLayerIds).toEqual([id]);
    const right = store().splitLayer(id, 1);
    expect(editor().selectedLayerIds).toEqual([right]);
    const copies = store().duplicateLayers([id, right as ID]);
    expect(editor().selectedLayerIds).toEqual(copies);
  });

  it('drops what no longer exists after undo and removal', () => {
    const a = store().addTextLayer();
    const b = store().addTextLayer();
    const mask = store().addMask(b, 'ellipse');
    store().toggleKeyframe(b, ['transform.x'], 0);
    editor().selectMany([a, b]);
    editor().setActiveMask(mask);
    editor().selectKeyframe({ layerId: b, path: 'transform.x', keyframeId: layer(b).transform.x.keyframes[0]?.id as ID });
    history().undo();
    expect([editor().selectedKeyframe, editor().activeMaskId]).toEqual([null, mask]);
    history().undo();
    expect(editor().activeMaskId).toBeNull();
    history().undo();
    expect(editor().selectedLayerIds).toEqual([a]);
    store().removeLayers([a]);
    expect(editor().selectedLayerIds).toEqual([]);
  });

  it('leaves a group that an undo takes away', () => {
    const g = store().groupLayers([store().addTextLayer(), store().addShapeLayer('star')]) as ID;
    const inner = (layer(g) as Layer & { type: 'group' }).compId;
    store().openComp(inner);
    expect([store().activeCompId, editor().selectedLayerIds]).toEqual([inner, []]);
    const seen: (string | undefined)[] = [];
    const stop = useProjectStore.subscribe((s) => seen.push(s.project?.comps[s.activeCompId as ID]?.name));
    history().undo();
    stop();
    expect(store().activeCompId).toBe(now().rootCompId);
    expect(seen.every((name) => name !== undefined)).toBe(true);
  });

  it('closes nested groups one at a time', () => {
    const inner = store().groupLayers([store().addTextLayer()], { name: 'Inner' }) as ID;
    const outer = store().groupLayers([inner], { name: 'Outer' }) as ID;
    const outerComp = (layer(outer) as Layer & { type: 'group' }).compId;
    store().openComp(outerComp);
    store().openComp((layer(inner) as Layer & { type: 'group' }).compId);
    expect(comp().name).toBe('Inner');
    const text = store().addTextLayer();
    expect(layer(text)).toBeDefined();
    expect(comp().tracks.every((t) => t.kind !== 'primary')).toBe(true);
    store().closeComp();
    expect(store().activeCompId).toBe(outerComp);
    store().closeComp();
    store().closeComp();
    expect(store().activeCompId).toBe(now().rootCompId);
    expect(problems(now())).toEqual([]);
  });
});

describe('clipboard', () => {
  it('cut and paste a group, also into another project and resolution', () => {
    const g = store().groupLayers([store().addTextLayer(), store().addShapeLayer('star')]) as ID;
    store().setProperty(g, 'transform.x', 100, 0);
    editor().copyLayers([layer(g)]);
    store().removeLayers([g]);
    const [back] = store().pasteLayers(editor().clipboard, 2);
    expect(layer(back as ID).start).toBe(2);
    store().newProject();
    store().setCanvasSize(720, 1280);
    const [there] = store().pasteLayers(editor().clipboard.filter(() => true), 1);
    expect(layer(there as ID).transform.x.value).toBeCloseTo(100 / 1.5, 9);
    expect(problems(now())).toEqual([]);
  });
});

describe('pasteStyle', () => {
  const ALL: StylePart[] = ['fill', 'stroke', 'text', 'effects', 'blending', 'transform', 'animations', 'masks'];
  const two = () => {
    const from = store().addShapeLayer('star');
    store().addEffect(from, 'glow');
    store().setProperties(from, { 'stroke.width': 30, 'fill.color': '#ABCDEF' }, 0);
    return { from, to: store().addShapeLayer('ellipse') };
  };
  const strokeOf = (id: ID) => (layer(id) as Layer & { type: 'shape' }).stroke.width.value;

  it('is one undo step, and none when nothing changes', () => {
    const { from, to } = two();
    const other = store().addShapeLayer('polygon');
    const [before, count] = [now(), pastCount()];
    store().pasteStyle([to, other], layer(from), ALL);
    expect([strokeOf(to), strokeOf(other), pastCount()]).toEqual([30, 30, count + 1]);
    const after = now();
    store().pasteStyle([to, other], layer(from), ALL);
    store().pasteStyle([from], layer(from), ALL);
    store().pasteStyle([to], layer(from), []);
    store().pasteStyle([], layer(from), ALL);
    store().pasteStyle(['nobody'], layer(from), ALL);
    store().pasteStyle([to], layer(from), ['text']);
    expect(now()).toBe(after);
    expect(pastCount()).toBe(count + 1);
    history().undo();
    expect(now()).toBe(before);
    expect(problems(now())).toEqual([]);
  });

  it('takes a preset from disk, damaged or not', () => {
    const { from, to } = two();
    const saved = JSON.parse(JSON.stringify(presetFrom(now(), layer(from)))) as Layer & { type: 'shape' };
    store().setCanvasSize(2160, 3840);
    store().pasteStyle([to], saved, ['stroke', 'effects']);
    expect(strokeOf(to)).toBe(60);
    const damaged = { ...saved, effects: [{ type: 'nonsense' }, { type: 'gaussianBlur', params: { radius: 'wide' } }], stroke: null, transform: 7, masks: 'none' };
    store().pasteStyle([to], damaged as unknown as Layer, ['effects', 'stroke', 'masks', 'transform']);
    expect(layer(to).effects.map((e) => e.type)).toEqual(['gaussianBlur']);
    expect(problems(now())).toEqual([]);
    const same = now();
    for (const junk of [null, 5, {}, { type: 'hologram' }]) store().pasteStyle([to], junk as unknown as Layer, ALL);
    expect(now()).toBe(same);
    // Media presets don't need their media.
    store().pasteStyle([to], { type: 'video', effects: [{ type: 'grain', params: {} }] } as unknown as Layer, ['effects']);
    expect(layer(to).effects.map((e) => e.type)).toEqual(['grain']);
  });

  it('knows the resolution of layers copied or held before the canvas changed', () => {
    const { from, to } = two();
    editor().copyLayers([layer(from)]);
    const held = layer(from);
    store().removeLayers([from]);
    store().setCanvasSize(2160, 3840);
    store().pasteStyle([to], editor().clipboard[0] as Layer, ['stroke']);
    expect(strokeOf(to)).toBe(60);
    history().undo();
    store().pasteStyle([to], held, ['stroke']);
    expect(strokeOf(to)).toBe(60);
    store().pasteStyle([to], layer(to), ['stroke']);
    expect(strokeOf(to)).toBe(60);
  });
});

/** A random but repeatable editing session. */
function session(seed: number, steps: number, start: () => Project) {
  const rand = random(seed);
  const int = (n: number) => Math.floor(rand() * n);
  const pick = <T>(list: readonly T[]): T | undefined => list[int(list.length)];
  const time = () => Math.round(rand() * (compDuration(comp()) + 1) * 40) / 40;
  store().loadProject(start());
  store().addAsset(asset('video', 7.31, { id: 'odd', beats: [0.4, 1.1, 2.2, 5] }));
  const easings: Easing[] = [
    { type: 'linear' }, { type: 'hold' }, { type: 'bezier', p: [0.68, -0.6, 0.32, 1.6] },
    { type: 'elastic', mode: 'out', amplitude: 1, period: 0.3 }, { type: 'bounce', mode: 'in', bounces: 3, decay: 0.25 },
    { type: 'steps', count: 7 },
  ];
  const log: string[] = [];
  const states: { project: Project }[] = [{ project: now() }];

  const moves: Record<string, (id: ID) => void> = {
    media: () => store().addMediaLayer(pick(['v10', 'v4', 'img', 'a20', 'odd']) as ID, {
      target: pick(['primary', 'visual', 'audio', undefined] as const), start: pick([undefined, time()]), duration: pick([undefined, rand() * 6]),
    }),
    text: () => store().addTextLayer(undefined, { start: time(), duration: rand() * 5, trackId: pick(comp().tracks)?.id }),
    shape: () => store().addShapeLayer(pick(['star', 'ellipse', 'path'] as const) ?? 'star', null, { start: time() }),
    helper: () => store().addSpecialLayer(pick(['adjustment', 'null', 'camera'] as const) ?? 'null'),
    remove: (id) => store().removeLayers([id, ...(int(3) ? [] : [pick(Object.keys(comp().layers)) as ID])], { ripple: rand() < 0.5 }),
    duplicate: (id) => store().duplicateLayers([id, pick(Object.keys(comp().layers)) as ID]),
    copy: (id) => editor().copyLayers([layer(id), layer(pick(Object.keys(comp().layers)) as ID)].filter((l, i, all) => all.indexOf(l) === i)),
    paste: () => store().pasteLayers(editor().clipboard, time()),
    move: (id) => store().moveLayer(id, time(), pick([undefined, pick(comp().tracks)?.id, 'new'])),
    trimStart: (id) => store().trimLayer(id, 'start', time()),
    trimEnd: (id) => store().trimLayer(id, 'end', time()),
    trimNear: (id) => store().trimLayer(id, pick(['start', 'end'] as const) ?? 'end', layer(id).start + rand() * layer(id).duration),
    split: (id) => store().splitLayer(id, layer(id).start + rand() * layer(id).duration),
    reorder: (id) => store().reorderLayer(id, pick(Object.keys(comp().layers)) as ID, rand() < 0.5 ? 'above' : 'below'),
    nudge: (id) => store().nudgeLayer(id, rand() < 0.5 ? 'up' : 'down'),
    speed: (id) => store().setSpeed(id, { mode: 'constant', rate: 0.25 + rand() * 4 }),
    curve: (id) => store().setSpeed(id, { mode: 'curve', preset: 'x', points: cloneJson(pick(SPEED_CURVE_PRESETS)?.points ?? []) }),
    reverse: (id) => store().setReversed(id, rand() < 0.5),
    freeze: (id) => store().insertFreezeFrame(id, layer(id).start + rand() * layer(id).duration, 'img', 1 + rand()),
    extract: (id) => store().extractAudio(id),
    replace: (id) => store().replaceMedia(id, pick(['v10', 'v4', 'img', 'a20', 'odd']) as ID),
    transition: (id) => store().setTransition(id, { type: 'dissolve', duration: rand() * 3 }),
    animation: (id) => store().setClipAnimation(id, pick(['in', 'out', 'combo'] as const) ?? 'in', { preset: 'fadeIn', duration: rand() * 2 }),
    marker: (id) => store().toggleMarker(id, time()),
    beats: (id) => store().applyBeatMarkers(id, rand() < 0.5 ? 'all' : 'half'),
    property: (id) => {
      const path = pick(listAnimatable(layer(id)))?.path ?? 'transform.x';
      store().setProperty(id, path, rand() < 0.2 ? '#12AB34' : (rand() - 0.3) * 300, time());
    },
    keyframe: (id) => store().toggleKeyframe(id, [pick(listAnimatable(layer(id)))?.path ?? 'volume', 'transform.x', 'transform.opacity'], time()),
    moveKeys: (id) => store().moveKeyframesAt(id, pick(layer(id).transform.x.keyframes)?.time ?? 0, rand() * layer(id).duration),
    easing: (id) => store().setSegmentEasing(id, ['transform.x', 'transform.opacity'], time(), pick(easings) as Easing),
    clearKeys: (id) => store().clearKeyframes(id, ['transform.opacity']),
    parent: (id) => store().setParent(id, pick([null, pick(Object.keys(comp().layers)) ?? null])  ?? null),
    matte: (id) => store().setMatte(id, pick([null, { layerId: pick(Object.keys(comp().layers)) as ID, mode: 'luma' as const }]) ?? null),
    blend: (id) => store().setBlendMode(id, pick(['add', 'screen', 'normal'] as BlendMode[]) ?? 'normal'),
    style: (id) => store().pasteStyle(Object.keys(comp().layers).filter(() => rand() < 0.4), layer(id), (['fill', 'stroke', 'text', 'effects', 'blending', 'transform', 'animations', 'masks'] as StylePart[]).filter(() => rand() < 0.6)),
    mask: (id) => store().addMask(id, pick(['ellipse', 'path', 'linear'] as const) ?? 'ellipse'),
    effect: (id) => store().addEffect(id, pick(EFFECT_LIST)?.type ?? 'glow'),
    group: (id) => store().groupLayers([id, ...Object.keys(comp().layers).filter(() => rand() < 0.3)], { mask: rand() < 0.4 }),
    ungroup: (id) => store().ungroupLayer(Object.values(comp().layers).find((l) => l.type === 'group')?.id ?? id),
    open: () => {
      const g = Object.values(comp().layers).find((l) => l.type === 'group');
      if (g?.type === 'group') store().openComp(g.compId);
    },
    close: () => store().closeComp(),
    magnetic: () => store().setMagnetic(rand() < 0.7),
    size: () => store().setCanvasSize(...(pick([[1080, 1920], [2160, 3840], [1920, 1080], [720, 1280]] as [number, number][]) ?? [1080, 1920])),
    lock: (id) => store().updateLayer(id, { locked: rand() < 0.3 }),
    gesture: (id) => {
      store().beginGesture();
      for (let i = 0; i < 4; i++) store().trimLayer(id, 'end', layer(id).start + rand() * 6);
      store().moveLayer(id, time());
      store().endGesture();
    },
    undoRedo: () => {
      const before = now();
      history().undo();
      history().redo();
      expect(now()).toBe(before);
    },
    beatsFound: () => store().updateAsset('odd', { beats: [rand(), 1 + rand(), 3 + rand()] }),
  };
  const list = Object.keys(moves);
  for (let i = 0; i < steps; i++) {
    const name = pick(list) as string;
    const id = pick(Object.keys(comp().layers));
    if (!id && !['media', 'text', 'shape', 'helper', 'paste', 'close'].includes(name)) continue;
    log.push(name);
    const count = pastCount();
    const before = now();
    moves[name]?.(id ?? '');
    const broken = problems(now());
    if (broken.length > 0) throw new Error(`seed ${seed}, step ${i} (${log.slice(-6).join(', ')}): ${broken.slice(0, 4).join('; ')}`);
    if (name === 'undoRedo') continue;
    if (name === 'beatsFound') {
      expect(pastCount()).toBe(count);
      states[states.length - 1] = { project: now() };
      continue;
    }
    // One action, one step; and only if something changed.
    const same = now() === before || JSON.stringify({ ...now(), updatedAt: 0 }) === JSON.stringify({ ...before, updatedAt: 0 });
    const grown = same ? 0 : 1;
    expect(pastCount(), `${name} at ${i}`).toBe(Math.min(HISTORY_LIMIT, count + grown));
    if (grown) states.push({ project: now() });
    // A drag that ended where it began: equal, but edited later.
    else states[states.length - 1] = { project: now() };
    for (const s of editor().selectedLayerIds) expect(comp().layers[s]).toBeDefined();
  }
  return { states, log };
}

describe('random sessions', () => {
  const seeds = Array.from({ length: 40 }, (_, i) => i + 1);
  it.each(seeds)('keeps every rule and undoes exactly: seed %i', (seed) => {
    const { states } = session(seed, 140, seed % 4 === 0 ? createDemoProject : project);
    // A saved file opens as the same project.
    const saved = JSON.parse(JSON.stringify(now())) as unknown;
    expect(validateProject(saved)).toEqual(now());
    const snapshots = states.map((s) => JSON.stringify(s.project));
    const last = states.length - 1;
    const depth = Math.min(last, HISTORY_LIMIT);
    for (let i = last - 1; i >= last - depth; i--) {
      history().undo();
      expect(JSON.stringify(now()) === snapshots[i], `undo to ${i}`).toBe(true);
    }
    expect(history().canUndo).toBe(false);
    for (let i = last - depth + 1; i <= last; i++) {
      history().redo();
      expect(JSON.stringify(now()) === snapshots[i], `redo to ${i}`).toBe(true);
    }
  });
});

it('a one-frame clip can still be handled', () => {
  const id = store().addTextLayer(undefined, { duration: 0.001 });
  expect(layer(id).duration).toBeCloseTo(F, 9);
  store().trimLayer(id, 'start', 5);
  store().trimLayer(id, 'end', -5);
  expect(store().splitLayer(id, F / 2)).toBeNull();
  expect(layersOnTrack(comp(), layer(id).trackId)).toHaveLength(1);
  expect(problems(now())).toEqual([]);
});
