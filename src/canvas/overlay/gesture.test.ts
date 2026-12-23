import { beforeEach, describe, expect, it, vi } from 'vitest';

import { compileScene } from '@/engine/compileScene';
import { layerMatrix } from '@/engine/evaluate';
import { sampleNumber } from '@/engine/interpolation';
import { useEditorStore } from '@/engine/useEditorStore';
import { useHistoryStore } from '@/engine/historyStore';
import { useProjectStore } from '@/engine/useProjectStore';
import type { CameraLayer, Layer, ShapeLayer, Vec2 } from '@/engine/types';

import { createBridge } from './bridge';
import { currentFrame, gizmoOnScreen, maskOnScreen, nodesOnScreen, type Ctx } from './frame';
import { idleGesture, pathStatus, runPathCommand, touchCancel, touchDown, touchMove, touchUp, type GestureState } from './gesture';
import { quadCentre } from './gizmoMath';
import { planeOf, project } from './homography';
import { layerInfo, worldPlane } from './layerInfo';
import type { OverlayModel } from './model';
import { addPending, expirePending, settlePending } from './settle';
import { compToScreen, FIT_VIEW, isAtFit, screenToComp } from './viewportMath';

// Both "threads" are this one: calls across arrive at once, unless a test holds the scene back.
vi.mock('react-native-worklets', () => ({
  scheduleOnRN: (fn: (...args: unknown[]) => void, ...args: unknown[]) => fn(...args),
}));

const cell = <T,>(value: T) => ({ value }) as OverlayModel['time'] & { value: T };
const store = () => useProjectStore.getState();
const editor = () => useEditorStore.getState();

let now = 0;

function setup(opts: { lag?: boolean } = {}) {
  store().newProject({ aspect: '9:16', fps: 30 });
  editor().resetForProject();
  useEditorStore.setState({ snapping: false });
  const toasts: string[] = [];
  const edited: string[] = [];
  const ticks = { n: 0 };
  let paused = 0;
  const m = {
    time: cell(0),
    isPlaying: cell(false),
    scene: cell(null),
    compId: cell(store().activeCompId),
    overrides: cell({}),
    fonts: cell(null),
    view: cell({ width: 360, height: 400 }),
    selection: cell([]),
    maskId: cell(null),
    snapping: cell(false),
    mode: cell(null),
    lasso: cell(true),
    look: cell('full'),
    gizmo: cell('full'),
    mainTrack: cell(null),
    editsText: cell(false),
    workspace: cell(FIT_VIEW),
    hot: cell(null),
    guides: cell([]),
    snapKey: cell(''),
    node: cell(-1),
    draft: cell(null),
    live: cell(null),
    pending: cell([]),
    busy: cell([]),
  } as unknown as OverlayModel;
  const frames: (() => void)[] = [];
  const bridge = createBridge({
    pause: () => {
      paused++;
      m.isPlaying.value = false;
    },
    tick: () => ticks.n++,
    toast: (t) => toasts.push(t),
    settle: (edits) => {
      addPending(m, edits);
      settlePending(m);
    },
    dropDraft: (token) => {
      if (m.draft.value?.token === token) m.draft.value = null;
    },
    nextFrame: (run) => {
      frames.push(run);
      return () => frames.splice(frames.indexOf(run), 1);
    },
    nodeInfo: () => {},
    editText: (id) => edited.push(id),
  });
  const c: Ctx = { m, js: bridge, measure: () => ({ width: 400, height: 100 }), easeTo: (v) => v };

  /** The scene reaches the UI thread, with the settle step the real mapper does. */
  const deliver = () => {
    const p = store().project!;
    m.scene.value = compileScene(p);
    m.compId.value = store().activeCompId;
    settlePending(m);
  };
  const mirror = () => {
    const e = editor();
    m.selection.value = e.selectedLayerIds;
    m.maskId.value = e.activeMaskId;
    m.mode.value = e.drawMode;
    m.snapping.value = e.snapping;
    if (!opts.lag) deliver();
  };
  mirror();
  deliver();

  const s: GestureState = idleGesture();
  const sync = () => {
    if (!opts.lag) deliver();
    m.selection.value = editor().selectedLayerIds;
    m.maskId.value = editor().activeMaskId;
    m.mode.value = editor().drawMode;
  };
  const api = {
    c, m, s, toasts, edited, ticks, bridge, deliver, mirror, frames,
    get paused() { return paused; },
    down: (id: number, p: Vec2) => touchDown(c, s, [{ id, x: p.x, y: p.y }], now),
    move: (...t: { id: number; x: number; y: number }[]) => {
      now += 16;
      const r = touchMove(c, s, t, now);
      frames.splice(0).forEach((f) => f());
      if (!opts.lag) deliver();
      return r;
    },
    up: (id: number, p: Vec2) => {
      const r = touchUp(c, s, [{ id, x: p.x, y: p.y }], now);
      sync();
      return r;
    },
    tap: (p: Vec2, after = 1000) => {
      now += after;
      touchDown(c, s, [{ id: 0, ...p }], now);
      touchUp(c, s, [{ id: 0, ...p }], now + 40);
      sync();
    },
    drag: (from: Vec2, to: Vec2, steps = 8) => {
      now += 1000;
      touchDown(c, s, [{ id: 0, x: from.x, y: from.y }], now);
      // Past the slop first, then the real drag: the tool measures from there.
      const first = { x: from.x + 8, y: from.y };
      api.move({ id: 0, ...first });
      for (let i = 1; i <= steps; i++) {
        api.move({ id: 0, x: first.x + ((to.x - first.x) * i) / steps, y: first.y + ((to.y - first.y) * i) / steps });
      }
      const delta = { x: to.x - first.x, y: to.y - first.y };
      api.up(0, to);
      return delta;
    },
    frame: () => currentFrame(m)!,
    info: (id: string) => layerInfo(m.scene.value!, m.compId.value!, id, 0, m.overrides.value, c.measure)!,
    /** Screen position of a layer-space point, live values included. */
    at: (id: string, x = 0, y = 0): Vec2 => {
      const f = currentFrame(m)!;
      const matrix = layerMatrix(f.scene, f.compId, id, f.time, m.overrides.value);
      return compToScreen(f.map, project(planeOf(matrix), x, y));
    },
  };
  return api;
}

const layerNow = <T extends Layer = Layer>(id: string) => store().project!.comps[store().activeCompId!]!.layers[id] as T;
const undoSteps = () => useProjectStore.temporal.getState().pastStates.length;
const near = (a: Vec2, b: Vec2, digits = 1) => {
  expect(a.x).toBeCloseTo(b.x, digits);
  expect(a.y).toBeCloseTo(b.y, digits);
};

beforeEach(() => {
  now = 0;
});

describe('selecting', () => {
  it('taps the topmost layer, cycles down on the same spot, deselects on empty space', () => {
    const t = setup();
    const low = store().addShapeLayer('rectangle');
    const high = store().addShapeLayer('rectangle');
    editor().select(null);
    t.mirror();
    const centre = { x: 180, y: 200 };
    t.tap(centre);
    expect(editor().selectedLayerIds).toEqual([high]);
    t.tap(centre);
    expect(editor().selectedLayerIds).toEqual([low]);
    t.tap(centre);
    expect(editor().selectedLayerIds).toEqual([high]);
    t.tap({ x: 20, y: 20 });
    expect(editor().selectedLayerIds).toEqual([]);
  });

  it('a tap leaves no undo step and no live values', () => {
    const t = setup();
    store().addShapeLayer('rectangle');
    t.mirror();
    const before = undoSteps();
    t.tap({ x: 180, y: 200 });
    expect(undoSteps()).toBe(before);
    expect(t.m.overrides.value).toEqual({});
  });
});

describe('moving', () => {
  it('a child of a turned, scaled parent follows the finger, as one undo step', () => {
    const t = setup();
    const parent = store().addSpecialLayer('null');
    store().setProperties(parent, { 'transform.rotation': 50, 'transform.scaleX': 2, 'transform.scaleY': 0.5, 'transform.x': 90 }, 0);
    const id = store().addShapeLayer('rectangle');
    store().setParent(id, parent);
    store().setProperties(id, { 'transform.x': 30, 'transform.y': -40 }, 0);
    editor().select(id);
    t.mirror();
    const before = undoSteps();
    const start = t.at(id);
    const delta = t.drag({ x: 120, y: 220 }, { x: 190, y: 150 });
    near(t.at(id), { x: start.x + delta.x, y: start.y + delta.y });
    expect(undoSteps()).toBe(before + 1);
    expect(t.m.overrides.value).toEqual({});
    useHistoryStore.getState().undo();
    t.deliver();
    near(t.at(id), start);
  });

  it('grabs an unselected layer directly', () => {
    const t = setup();
    const id = store().addShapeLayer('rectangle');
    editor().select(null);
    t.mirror();
    const start = t.at(id);
    const delta = t.drag({ x: 180, y: 200 }, { x: 230, y: 240 });
    expect(editor().selectedLayerIds).toEqual([id]);
    near(t.at(id), { x: start.x + delta.x, y: start.y + delta.y });
  });

  it('keeps the live value until the scene has the committed one', () => {
    const t = setup({ lag: true });
    const id = store().addShapeLayer('rectangle');
    editor().select(id);
    t.mirror();
    t.deliver();
    const start = t.at(id);
    const delta = t.drag({ x: 180, y: 200 }, { x: 230, y: 240 });
    const end = { x: start.x + delta.x, y: start.y + delta.y };
    // The store has it, the UI thread doesn't: the override must still be there.
    expect(sampleNumber(layerNow(id).transform.x, 0)).not.toBe(0);
    expect(t.m.overrides.value[id]).toBeDefined();
    near(t.at(id), end);
    // An unrelated scene (made before the commit) must not clear it.
    const stale = t.m.scene.value;
    t.m.scene.value = { ...stale! };
    settlePending(t.m);
    expect(t.m.overrides.value[id]).toBeDefined();
    t.deliver();
    expect(t.m.overrides.value).toEqual({});
    expect(t.m.pending.value).toEqual([]);
    near(t.at(id), end);
  });

  it('a quick second gesture carries the first one on', () => {
    const t = setup({ lag: true });
    const id = store().addShapeLayer('rectangle');
    editor().select(id);
    t.mirror();
    t.deliver();
    const start = t.at(id);
    const a = t.drag({ x: 180, y: 200 }, { x: 230, y: 240 });
    const b = t.drag({ x: 222, y: 240 }, { x: 190, y: 300 });
    near(t.at(id), { x: start.x + a.x + b.x, y: start.y + a.y + b.y });
    t.deliver();
    expect(t.m.overrides.value).toEqual({});
    near(t.at(id), { x: start.x + a.x + b.x, y: start.y + a.y + b.y });
  });

  it('gives up on a scene that never comes', () => {
    const t = setup({ lag: true });
    const id = store().addShapeLayer('rectangle');
    editor().select(id);
    t.mirror();
    t.deliver();
    t.drag({ x: 180, y: 200 }, { x: 230, y: 240 });
    expirePending(t.m, t.m.pending.value.map((p) => p.token));
    expect(t.m.overrides.value).toEqual({});
  });

  it('writes a keyframe at the playhead when the position is animated', () => {
    const t = setup();
    const id = store().addShapeLayer('rectangle');
    store().toggleKeyframe(id, ['transform.x', 'transform.y'], 0);
    editor().select(id);
    t.m.time.value = 1.01;
    t.mirror();
    t.drag({ x: 180, y: 200 }, { x: 230, y: 240 });
    const kfs = layerNow(id).transform.x.keyframes;
    expect(kfs).toHaveLength(2);
    expect(kfs[1]!.time).toBeCloseTo(1);
    expect(t.m.overrides.value).toEqual({});
  });

  it('snaps to the centre, ticks once, and lets go again', () => {
    const t = setup();
    const id = store().addShapeLayer('rectangle');
    store().setProperties(id, { 'transform.x': 200, 'transform.y': 333 }, 0);
    editor().select(id);
    useEditorStore.setState({ snapping: true });
    t.mirror();
    const f = t.frame();
    const start = t.at(id);
    const centreX = compToScreen(f.map, { x: 540, y: 0 }).x;
    t.down(0, start);
    t.move({ id: 0, x: start.x - 8, y: start.y });
    t.move({ id: 0, x: centreX - 8 + 4, y: start.y });
    near(t.at(id), { x: centreX, y: start.y });
    expect(t.m.guides.value).toHaveLength(1);
    expect(t.ticks.n).toBe(1);
    t.move({ id: 0, x: centreX - 8 + 3, y: start.y });
    expect(t.ticks.n).toBe(1);
    t.move({ id: 0, x: centreX - 8 - 30, y: start.y });
    near(t.at(id), { x: centreX - 30, y: start.y });
    t.up(0, { x: centreX - 38, y: start.y });
    expect(t.m.guides.value).toEqual([]);
  });

  it('moves several selected layers together, but not a child twice', () => {
    const t = setup();
    const a = store().addShapeLayer('rectangle');
    const b = store().addShapeLayer('rectangle');
    const child = store().addShapeLayer('rectangle');
    store().setProperties(b, { 'transform.x': 300 }, 0);
    store().setParent(child, a);
    editor().selectMany([a, b, child]);
    t.mirror();
    const before = [a, b, child].map((id) => t.at(id));
    const steps = undoSteps();
    const d = t.drag({ x: 180, y: 200 }, { x: 230, y: 240 });
    [a, b, child].forEach((id, i) => near(t.at(id), { x: before[i]!.x + d.x, y: before[i]!.y + d.y }));
    expect(undoSteps()).toBe(steps + 1);
  });

  it('leaves locked layers alone and says why', () => {
    const t = setup();
    const id = store().addShapeLayer('rectangle');
    store().updateLayer(id, { locked: true });
    editor().select(id);
    t.mirror();
    const start = t.at(id);
    t.drag({ x: 180, y: 200 }, { x: 230, y: 240 });
    near(t.at(id), start);
    expect(t.toasts).toEqual(['This layer is locked']);
  });

  it('pauses playback before editing', () => {
    const t = setup();
    const id = store().addShapeLayer('rectangle');
    editor().select(id);
    t.m.isPlaying.value = true;
    t.mirror();
    t.drag({ x: 180, y: 200 }, { x: 230, y: 240 });
    expect(t.paused).toBe(1);
  });

  it('keeps the drag when the system takes the touch away', () => {
    const t = setup();
    const id = store().addShapeLayer('rectangle');
    editor().select(id);
    t.mirror();
    t.down(0, { x: 180, y: 200 });
    t.move({ id: 0, x: 190, y: 200 });
    t.move({ id: 0, x: 240, y: 200 });
    touchCancel(t.c, t.s);
    t.deliver();
    expect(sampleNumber(layerNow(id).transform.x, 0)).toBeGreaterThan(0);
    expect(t.s.phase).toBe('idle');
    expect(t.m.overrides.value).toEqual({});
  });
});

describe('two fingers', () => {
  it('both fingers stay on the same spots of the layer while it moves, scales and turns', () => {
    const t = setup();
    const parent = store().addSpecialLayer('null');
    store().setProperties(parent, { 'transform.rotation': 30, 'transform.x': -80 }, 0);
    const id = store().addShapeLayer('rectangle');
    store().setParent(id, parent);
    editor().select(id);
    t.mirror();
    const f = t.frame();
    const turnedBefore = layerNow(id).transform.rotation.value;
    t.down(0, { x: 150, y: 180 });
    t.down(1, { x: 230, y: 210 });
    t.move({ id: 0, x: 146, y: 180 }, { id: 1, x: 230, y: 210 });
    // From here on the fingers hold these layer points.
    const local = (p: Vec2): Vec2 => {
      const m = layerMatrix(f.scene, f.compId, id, 0, t.m.overrides.value);
      const pl = planeOf(m);
      const target = screenToComp(f.map, p);
      const det = pl[0]! * pl[4]! - pl[1]! * pl[3]!;
      const dx = target.x - pl[2]!;
      const dy = target.y - pl[5]!;
      return { x: (dx * pl[4]! - dy * pl[1]!) / det, y: (dy * pl[0]! - dx * pl[3]!) / det };
    };
    const la = local({ x: 146, y: 180 });
    const lb = local({ x: 230, y: 210 });
    t.move({ id: 0, x: 100, y: 150 }, { id: 1, x: 260, y: 290 });
    near(t.at(id, la.x, la.y), { x: 100, y: 150 }, 0);
    near(t.at(id, lb.x, lb.y), { x: 260, y: 290 }, 0);

    // One finger lifts: no jump, and the other keeps dragging.
    const held = t.at(id);
    t.up(1, { x: 260, y: 290 });
    near(t.at(id), held, 0);
    t.move({ id: 0, x: 120, y: 160 });
    near(t.at(id), { x: held.x + 20, y: held.y + 10 }, 0);
    t.up(0, { x: 120, y: 160 });
    const l = layerNow(id);
    expect(sampleNumber(l.transform.scaleX, 0)).toBeGreaterThan(1.5);
    expect(sampleNumber(l.transform.rotation, 0) - turnedBefore).toBeCloseTo(21.6, 0);
    expect(t.m.overrides.value).toEqual({});
  });

  it('zooms the workspace when nothing is selected, and a double tap resets it', () => {
    const t = setup();
    t.mirror();
    t.down(0, { x: 150, y: 200 });
    t.down(1, { x: 210, y: 200 });
    t.move({ id: 0, x: 145, y: 200 });
    t.move({ id: 0, x: 90, y: 200 }, { id: 1, x: 270, y: 200 });
    t.up(0, { x: 90, y: 200 });
    t.up(1, { x: 270, y: 200 });
    expect(t.m.workspace.value.zoom).toBeGreaterThan(2);
    expect(undoSteps()).toBe(0);
    t.tap({ x: 180, y: 200 });
    t.tap({ x: 180, y: 200 }, 120);
    expect(isAtFit(t.m.workspace.value)).toBe(true);
  });

  it('in the simple look two fingers take the layer under them and never zoom the view', () => {
    const t = setup();
    t.m.look.value = 'simple';
    const pinch = (y: number) => {
      t.down(0, { x: 150, y });
      t.down(1, { x: 210, y });
      t.move({ id: 0, x: 145, y });
      t.move({ id: 0, x: 90, y }, { id: 1, x: 270, y });
      t.up(0, { x: 90, y });
      t.up(1, { x: 270, y });
    };
    t.mirror();
    pinch(200);
    expect(isAtFit(t.m.workspace.value)).toBe(true);

    const id = store().addShapeLayer('rectangle');
    editor().select(null);
    t.mirror();
    pinch(200);
    expect(isAtFit(t.m.workspace.value)).toBe(true);
    expect(editor().selectedLayerIds).toEqual([id]);
    expect(sampleNumber(layerNow(id).transform.scaleX, 0)).toBeGreaterThan(2);
  });
});

describe('gizmo handles', () => {
  const handleAt = (t: ReturnType<typeof setup>, id: string, handle: string) =>
    gizmoOnScreen(t.m, t.frame(), t.info(id)).handles.find((h) => h.id === handle)!;

  it('a corner scales evenly and follows the finger', () => {
    const t = setup();
    const id = store().addShapeLayer('rectangle');
    store().setProperties(id, { 'transform.rotation': 20 }, 0);
    editor().select(id);
    t.mirror();
    const h = handleAt(t, id, 'br');
    const c = t.at(id);
    const goal = { x: c.x + (h.x - c.x) * 1.6, y: c.y + (h.y - c.y) * 1.6 };
    t.down(0, h);
    expect(t.m.hot.value).toBe('handle:br');
    // Handles measure from where the drag was recognised.
    t.move({ id: 0, x: h.x + (h.x - c.x) * 0.1, y: h.y + (h.y - c.y) * 0.1 });
    t.move({ id: 0, ...goal });
    t.up(0, goal);
    const l = layerNow(id).transform;
    expect(l.scaleX.value).toBeCloseTo(l.scaleY.value);
    expect(l.scaleX.value).toBeGreaterThan(1.4);
    expect(l.x.value).toBe(0);
    near(t.at(id), c);
  });

  it('a side scales one axis', () => {
    const t = setup();
    const id = store().addShapeLayer('rectangle');
    editor().select(id);
    t.mirror();
    const h = handleAt(t, id, 'r');
    t.drag(h, { x: h.x + 48, y: h.y });
    const l = layerNow(id).transform;
    expect(l.scaleX.value).toBeGreaterThan(1.3);
    expect(l.scaleY.value).toBe(1);
  });

  it('dragging from outside a corner turns, past a full circle too', () => {
    const t = setup();
    const id = store().addShapeLayer('rectangle');
    editor().select(id);
    t.mirror();
    const corner = handleAt(t, id, 'br');
    const h = { x: corner.x + 20, y: corner.y + 20 };
    const c = t.at(id);
    const r = Math.hypot(h.x - c.x, h.y - c.y);
    const on = (deg: number) => {
      const a = Math.atan2(h.y - c.y, h.x - c.x) + (deg * Math.PI) / 180;
      return { x: c.x + Math.cos(a) * r, y: c.y + Math.sin(a) * r };
    };
    t.down(0, h);
    expect(t.m.hot.value).toBe('handle:rotate');
    for (let deg = 5; deg <= 455; deg += 15) t.move({ id: 0, ...on(deg) });
    t.up(0, on(455));
    expect(layerNow(id).transform.rotation.value).toBeCloseTo(450, 0);
  });

  it('holding the pivot and dragging moves the anchor, not the picture', () => {
    const t = setup();
    const id = store().addShapeLayer('rectangle');
    store().setProperties(id, { 'transform.rotation': 40, 'transform.scaleX': 1.5, 'transform.x': 60 }, 0);
    editor().select(id);
    t.mirror();
    const before = [t.at(id, 100, 100), t.at(id, -100, 30)];
    const pivot = t.at(id);
    t.down(0, pivot);
    now += 400;
    t.move({ id: 0, x: pivot.x + 8, y: pivot.y });
    expect(t.m.hot.value).toBe('handle:pivot');
    t.move({ id: 0, x: pivot.x + 40, y: pivot.y - 25 });
    t.up(0, { x: pivot.x + 40, y: pivot.y - 25 });
    const l = layerNow(id).transform;
    expect(Math.hypot(l.anchorX.value, l.anchorY.value)).toBeGreaterThan(20);
    near(t.at(id, 100, 100), before[0]!, 1);
    near(t.at(id, -100, 30), before[1]!, 1);
  });

  it('a quick drag from the pivot moves the layer', () => {
    const t = setup();
    const id = store().addShapeLayer('rectangle');
    editor().select(id);
    t.mirror();
    t.drag(t.at(id), { x: 240, y: 170 });
    const l = layerNow(id).transform;
    expect(l.anchorX.value).toBe(0);
    expect(l.x.value).toBeGreaterThan(50);
  });

  it.each(['pivot', 'none'] as const)('with gizmo "%s" there are no handles, but the layer still moves', (gizmo) => {
    const t = setup();
    t.m.gizmo.value = gizmo;
    const id = store().addShapeLayer('rectangle');
    editor().select(id);
    t.mirror();
    expect(gizmoOnScreen(t.m, t.frame(), t.info(id))).toMatchObject({ style: gizmo, handles: [] });
    const start = t.at(id);
    // From where a corner handle would be.
    const from = t.at(id, 216, 216);
    const d = t.drag(from, { x: from.x + 40, y: from.y + 20 });
    near(t.at(id), { x: start.x + d.x, y: start.y + d.y }, 0);
  });
});

describe('the simple look of CapCut mode', () => {
  const simple = (t: ReturnType<typeof setup>) => {
    t.m.look.value = 'simple';
    t.m.editsText.value = true;
    t.m.mainTrack.value = store().project!.comps[store().activeCompId!]!.tracks[0]!.id;
  };
  const handle = (t: ReturnType<typeof setup>, id: string, name: string) =>
    gizmoOnScreen(t.m, t.frame(), t.info(id)).handles.find((h) => h.id === name)!;

  it('text gets four corner buttons, other layers no edit button', () => {
    const t = setup();
    simple(t);
    const text = store().addTextLayer();
    const shape = store().addShapeLayer('rectangle');
    t.mirror();
    const ids = (id: string) => gizmoOnScreen(t.m, t.frame(), t.info(id)).handles.map((h) => h.id).sort();
    expect(ids(text)).toEqual(['delete', 'duplicate', 'edit', 'turnScale']);
    expect(ids(shape)).toEqual(['delete', 'duplicate', 'turnScale']);
    t.m.editsText.value = false;
    expect(ids(text)).not.toContain('edit');
  });

  it('buttons act on a tap; one undo step each', () => {
    const t = setup();
    simple(t);
    const id = store().addTextLayer();
    t.mirror();
    t.tap(handle(t, id, 'edit'));
    expect(t.edited).toEqual([id]);
    const steps = undoSteps();
    t.tap(handle(t, id, 'duplicate'));
    expect(undoSteps()).toBe(steps + 1);
    const copy = editor().selectedLayerIds[0]!;
    expect(copy).not.toBe(id);
    t.tap(handle(t, copy, 'delete'));
    expect(layerNow(copy)).toBeUndefined();
    expect(layerNow(id)).toBeDefined();
    expect(editor().selectedLayerIds).toEqual([]);
  });

  it('dragging from a button moves the layer', () => {
    const t = setup();
    simple(t);
    const id = store().addTextLayer();
    t.mirror();
    const start = t.at(id);
    const from = handle(t, id, 'delete');
    t.down(0, from);
    t.move({ id: 0, x: from.x + 5, y: from.y });
    t.move({ id: 0, x: from.x + 45, y: from.y + 30 });
    t.up(0, { x: from.x + 45, y: from.y + 30 });
    near(t.at(id), { x: start.x + 40, y: start.y + 30 }, 0);
    expect(layerNow(id)).toBeDefined();
  });

  it('the corner handle turns and scales around the anchor', () => {
    const t = setup();
    simple(t);
    const id = store().addShapeLayer('rectangle');
    t.mirror();
    const h = handle(t, id, 'turnScale');
    const c = t.at(id);
    const spot = (deg: number, k: number) => {
      const a = Math.atan2(h.y - c.y, h.x - c.x) + (deg * Math.PI) / 180;
      const r = Math.hypot(h.x - c.x, h.y - c.y) * k;
      return { x: c.x + Math.cos(a) * r, y: c.y + Math.sin(a) * r };
    };
    t.down(0, h);
    t.move({ id: 0, ...spot(0, 1.1) });
    t.move({ id: 0, ...spot(40, 2.2) });
    t.up(0, spot(40, 2.2));
    const v = layerNow(id).transform;
    expect(v.scaleX.value).toBeCloseTo(2, 2);
    expect(v.scaleY.value).toBeCloseTo(2, 2);
    expect(v.rotation.value).toBeCloseTo(40, 0);
    near(t.at(id), c);
  });

  it('a main clip has a bare frame while it fills the picture, and a handle once it is smaller', () => {
    const t = setup();
    simple(t);
    store().addAsset({
      id: 'a', kind: 'image', name: 'a', uri: 'file:///a.png', width: 1600, height: 900, duration: 0, hasAudio: false,
      rotation: 0, beats: null,
    });
    const id = store().addMediaLayer('a', { target: 'primary' });
    t.mirror();
    const look = () => gizmoOnScreen(t.m, t.frame(), t.info(id));
    expect(look().style).toBe('clip');
    expect(look().handles).toEqual([]);
    const start = t.at(id);
    const d = t.drag({ x: 180, y: 200 }, { x: 200, y: 240 });
    near(t.at(id), { x: start.x + d.x, y: start.y + d.y }, 0);
    store().setProperties(id, { 'transform.scaleX': 0.5, 'transform.scaleY': 0.5 }, 0);
    t.deliver();
    expect(look().handles.map((h) => h.id)).toEqual(['turnScale']);
    // Zoomed far past the picture, the outline stays on the picture's edge.
    store().setProperties(id, { 'transform.scaleX': 9, 'transform.scaleY': 9, 'transform.x': 0, 'transform.y': 0 }, 0);
    t.deliver();
    const f = t.frame();
    near(look().quad[0], { x: f.map.x, y: f.map.y });
  });
});

describe('camera', () => {
  it('drags the picture with the finger', () => {
    const t = setup();
    const shape = store().addShapeLayer('rectangle');
    const cam = store().addSpecialLayer('camera');
    store().setProperties(cam, { 'transform.rotation': 15 }, 0);
    editor().select(cam);
    t.mirror();
    const start = t.at(shape);
    const d = t.drag({ x: 180, y: 200 }, { x: 240, y: 170 });
    near(t.at(shape), { x: start.x + d.x, y: start.y + d.y }, 0);
    expect(t.m.overrides.value).toEqual({});
  });

  it('pinching zooms, in one undo step', () => {
    const t = setup();
    store().addShapeLayer('rectangle');
    const cam = store().addSpecialLayer('camera');
    editor().select(cam);
    t.mirror();
    const steps = undoSteps();
    t.down(0, { x: 150, y: 200 });
    t.down(1, { x: 210, y: 200 });
    t.move({ id: 0, x: 146, y: 200 });
    t.move({ id: 0, x: 116, y: 200 }, { id: 1, x: 244, y: 200 });
    t.up(0, { x: 116, y: 200 });
    t.up(1, { x: 244, y: 200 });
    expect(layerNow<CameraLayer>(cam).zoom.value).toBeCloseTo(2, 1);
    expect(undoSteps()).toBe(steps + 1);
    expect(t.m.overrides.value).toEqual({});
  });
});

describe('masks', () => {
  function masked(kind: 'rectangle' | 'ellipse') {
    const t = setup();
    const id = store().addShapeLayer('rectangle');
    store().setProperties(id, { 'transform.rotation': 25 }, 0);
    const mask = store().addMask(id, kind);
    editor().select(id);
    editor().setActiveMask(mask);
    t.mirror();
    return { t, id, mask };
  }

  it('moves in the layer’s own space, live through the store, as one undo step', () => {
    const { t, id } = masked('rectangle');
    const steps = undoSteps();
    const centre = () => {
      const m = maskOnScreen(t.m, t.frame(), t.info(id))!;
      return compToScreen(t.frame().map, project(m.plane, 0, 0));
    };
    const start = centre();
    const d = t.drag({ x: 180, y: 200 }, { x: 205, y: 222 });
    near(centre(), { x: start.x + d.x, y: start.y + d.y }, 0);
    expect(undoSteps()).toBe(steps + 1);
    expect(t.m.live.value).toBeNull();
    expect(layerNow(id).transform.x.value).toBe(0);
  });

  it('changes only what the handle is for', () => {
    const { t, id } = masked('rectangle');
    const h = maskOnScreen(t.m, t.frame(), t.info(id))!.handles.find((k) => k.id === 'feather')!;
    const c = t.at(id);
    const out = { x: h.x + (h.x - c.x) * 0.4, y: h.y + (h.y - c.y) * 0.4 };
    t.drag(h, out);
    const m = layerNow(id).masks[0]!;
    expect(m.feather.value).toBeGreaterThan(20);
    expect(m.x.value).toBe(0);
    expect(m.rotation.value).toBe(0);
  });

  it('a tap outside puts the mask away but keeps the layer selected', () => {
    const { t, id } = masked('ellipse');
    t.tap({ x: 20, y: 390 });
    expect(editor().activeMaskId).toBeNull();
    expect(editor().selectedLayerIds).toEqual([id]);
  });

  it('a lasso becomes a closed path mask of the selected layer', () => {
    const t = setup();
    const id = store().addShapeLayer('rectangle');
    store().setProperties(id, { 'transform.rotation': 25, 'transform.x': 40 }, 0);
    editor().select(id);
    editor().setDrawMode('maskPath');
    t.mirror();
    const centre = t.at(id);
    const ring = Array.from({ length: 60 }, (_, i) => {
      const a = (i / 60) * Math.PI * 1.7;
      return { x: centre.x + Math.cos(a) * 40, y: centre.y + Math.sin(a) * 40 };
    });
    now += 500;
    t.down(0, ring[0]!);
    for (const p of ring) t.move({ id: 0, ...p });
    t.up(0, ring[59]!);
    const mask = layerNow(id).masks[0]!;
    expect(mask.kind).toBe('path');
    expect(mask.path!.closed).toBe(true);
    expect(editor().activeMaskId).toBe(mask.id);
    expect(editor().drawMode).toBeNull();
    t.deliver();
    expect(t.m.draft.value).toBeNull();
    // The nodes are on the ring the finger drew.
    const f = t.frame();
    const nodes = nodesOnScreen(mask.path!, t.info(id).plane, f.map);
    for (const n of nodes) expect(Math.abs(Math.hypot(n.x - centre.x, n.y - centre.y) - 40)).toBeLessThan(6);

    // Redrawing replaces that mask instead of adding another.
    editor().setDrawMode('maskPath');
    t.mirror();
    t.down(0, ring[0]!);
    for (const p of ring.slice(0, 40)) t.move({ id: 0, ...p });
    t.up(0, ring[39]!);
    expect(layerNow(id).masks).toHaveLength(1);
  });
});

describe('lasso shapes', () => {
  const draw = (points: Vec2[]) => {
    const t = setup();
    const id = store().addShapeLayer('rectangle');
    editor().setDrawMode('maskPath');
    t.mirror();
    now += 500;
    t.down(0, points[0]!);
    for (const p of points) t.move({ id: 0, ...p });
    t.up(0, points[points.length - 1]!);
    return layerNow(id).masks;
  };

  it('accepts a round one, which takes only two curved nodes', () => {
    const ring = Array.from({ length: 60 }, (_, i) => {
      const a = (i / 60) * Math.PI * 1.95;
      return { x: 180 + Math.cos(a) * 30, y: 200 + Math.sin(a) * 26 };
    });
    expect(draw(ring)).toHaveLength(1);
  });

  it('drops one that encloses nothing', () => {
    expect(draw(Array.from({ length: 30 }, (_, i) => ({ x: 150 + i * 2, y: 200 })))).toHaveLength(0);
    expect(editor().drawMode).toBe('maskPath');
  });
});

describe('drawing', () => {
  it('freehand adds a path layer under the finger, seen through a camera', () => {
    const t = setup();
    const cam = store().addSpecialLayer('camera');
    store().setProperties(cam, { 'transform.x': 150, zoom: 1.5, 'transform.rotation': 20 }, 0);
    editor().select(null);
    editor().setDrawMode('freehand');
    t.mirror();
    const line = Array.from({ length: 30 }, (_, i) => ({ x: 100 + i * 5, y: 150 + i * 3 }));
    now += 500;
    expect(t.down(0, line[0]!)).toBe(true);
    for (const p of line) t.move({ id: 0, ...p });
    t.up(0, line[29]!);
    const id = editor().selectedLayerIds[0]!;
    const layer = layerNow<ShapeLayer>(id);
    expect(layer.shape.kind).toBe('path');
    expect(layer.stroke.enabled).toBe(true);
    const nodes = layer.shape.path!.nodes;
    near(t.at(id, nodes[0]!.x, nodes[0]!.y), line[0]!, 0);
    near(t.at(id, nodes[nodes.length - 1]!.x, nodes[nodes.length - 1]!.y), line[29]!, 0);
    expect(editor().drawMode).toBe('freehand');
    expect(t.m.draft.value).toBeNull();
  });

  it('a tap in freehand mode leaves nothing behind', () => {
    const t = setup();
    editor().setDrawMode('freehand');
    t.mirror();
    t.tap({ x: 100, y: 100 });
    expect(Object.keys(store().project!.comps[store().activeCompId!]!.layers)).toHaveLength(0);
    expect(t.m.draft.value).toBeNull();
  });

  it('the pen places, bends and closes', () => {
    const t = setup();
    editor().setDrawMode('pen');
    t.mirror();
    const spots = [{ x: 120, y: 120 }, { x: 240, y: 130 }, { x: 200, y: 260 }];
    t.tap(spots[0]!);
    t.drag(spots[1]!, { x: spots[1]!.x + 30, y: spots[1]!.y + 20 });
    t.tap(spots[2]!);
    expect(t.m.draft.value!.path.nodes).toHaveLength(3);
    expect(pathStatus(t.c)).toEqual({ selected: 2, count: 3, smooth: false });
    const bent = t.m.draft.value!.path.nodes[1]!;
    expect(bent.outX).toBeCloseTo(-bent.inX);
    expect(Math.hypot(bent.outX, bent.outY)).toBeGreaterThan(20);
    // For the canvas of the other layout, which reads it before it has a size.
    expect(editor().unfinishedPath?.path).toEqual(t.m.draft.value!.path);
    const { view } = t.m;
    const size = view.value;
    view.value = { width: 0, height: 0 };
    expect(pathStatus(t.c).count).toBe(3);
    view.value = size;
    t.tap({ x: 126, y: 116 });
    expect(editor().unfinishedPath).toBeNull();
    const layer = layerNow<ShapeLayer>(editor().selectedLayerIds[0]!);
    expect(layer.shape.path!.closed).toBe(true);
    expect(layer.fill.type).toBe('solid');
    expect(editor().drawMode).toBeNull();
    near(t.at(layer.id, layer.shape.path!.nodes[0]!.x, layer.shape.path!.nodes[0]!.y), spots[0]!, 0);
  });

  it('a second finger turns a pen touch into a zoom without leaving a node', () => {
    const t = setup();
    editor().setDrawMode('pen');
    t.mirror();
    t.tap({ x: 100, y: 100 });
    now += 500;
    t.down(0, { x: 150, y: 200 });
    now += 60;
    t.down(1, { x: 210, y: 200 });
    t.move({ id: 0, x: 90, y: 200 }, { id: 1, x: 270, y: 200 });
    t.up(0, { x: 90, y: 200 });
    t.up(1, { x: 270, y: 200 });
    expect(t.m.draft.value!.path.nodes).toHaveLength(1);
    expect(t.m.workspace.value.zoom).toBeGreaterThan(2);
  });
});

describe('editing nodes', () => {
  function withPath() {
    const t = setup();
    const node = (x: number, y: number) => ({ x, y, inX: 0, inY: 0, outX: 0, outY: 0 });
    const id = store().addShapeLayer('path', { nodes: [node(-300, -300), node(300, -300), node(300, 300)], closed: true });
    store().setProperties(id, { 'transform.rotation': 30 }, 0);
    editor().select(id);
    editor().setDrawMode('editPath');
    t.mirror();
    const nodeAt = (i: number) => {
      const n = layerNow<ShapeLayer>(id).shape.path!.nodes[i]!;
      return t.at(id, n.x, n.y);
    };
    return { t, id, nodeAt, path: () => layerNow<ShapeLayer>(id).shape.path! };
  }

  it('drags a node with the finger; the others stay', () => {
    const { t, nodeAt } = withPath();
    const steps = undoSteps();
    const start = nodeAt(1);
    const other = nodeAt(2);
    const d = t.drag(start, { x: start.x - 40, y: start.y + 25 });
    near(nodeAt(1), { x: start.x + d.x, y: start.y + d.y }, 0);
    near(nodeAt(2), other, 0);
    expect(undoSteps()).toBe(steps + 1);
    expect(t.m.live.value).toBeNull();
  });

  it('adds a node on the line, smooths it by double tap, deletes it from the toolbar', () => {
    const { t, nodeAt, path } = withPath();
    const a = nodeAt(0);
    const b = nodeAt(1);
    const middle = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    t.tap(middle);
    expect(path().nodes).toHaveLength(4);
    expect(t.m.node.value).toBe(1);
    t.tap(middle);
    t.tap(middle, 100);
    expect(Math.hypot(path().nodes[1]!.outX, path().nodes[1]!.outY)).toBeGreaterThan(10);
    expect(pathStatus(t.c)).toEqual({ selected: 1, count: 4, smooth: true });
    runPathCommand(t.c, 'delete');
    t.deliver();
    expect(path().nodes).toHaveLength(3);
  });

  it('keeps at least a line', () => {
    const { t, path } = withPath();
    t.m.node.value = 0;
    runPathCommand(t.c, 'delete');
    t.deliver();
    t.m.node.value = 0;
    runPathCommand(t.c, 'delete');
    t.deliver();
    expect(path().nodes).toHaveLength(2);
  });
});

describe('drawing plane', () => {
  it('matches where a new shape lands', () => {
    const t = setup();
    const id = store().addShapeLayer('rectangle');
    t.mirror();
    const f = t.frame();
    const p = project(worldPlane(f.scene, f.compId, 0, null), 0, 0);
    near(compToScreen(f.map, p), quadCentre([t.at(id, -1, -1), t.at(id, 1, -1), t.at(id, 1, 1), t.at(id, -1, 1)]));
  });
});
