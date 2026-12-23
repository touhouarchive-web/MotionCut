import { beforeEach, describe, expect, it, vi } from 'vitest';

import { useHistoryStore } from '@/engine/historyStore';
import { layersOnTrack } from '@/engine/selectors';
import type { AssetKind, ID, Layer, LayerType, MediaAsset } from '@/engine/types';
import { useEditorStore } from '@/engine/useEditorStore';
import { useProjectStore } from '@/engine/useProjectStore';
import type { Playback } from '@/media/types';

import { useCapCutUi } from '../state/capcutUi';
import { getComp, getLayer } from '../state/hooks';
import { ACTIONS } from './actions';
import { addAdjustmentLayer, addClips, addShape } from './addContent';
import { LAYER_TOOLS, MENUS, MULTI_TOOLS, ROOT_TOOLS, TOOL_IDS, TOOLS, type ToolId } from './dockConfig';
import { toggleKeyframeAtPlayhead } from './keyframes';
import { SHAPE_CHOICES, STICKER_CHOICES } from '../panels/stickers/shapePresets';

const { toast, pickMedia, pickAudio, grabFrame } = vi.hoisted(() => ({
  toast: vi.fn(), pickMedia: vi.fn(), pickAudio: vi.fn(), grabFrame: vi.fn(),
}));
vi.mock('@/ui', () => ({ toast, haptics: { tick: vi.fn(), impact: vi.fn(), success: vi.fn(), warning: vi.fn() } }));
vi.mock('@/media/assets', () => ({ pickMedia, pickAudio, grabFrame }));

let serial = 0;
const asset = (kind: AssetKind, duration = 4, more: Partial<MediaAsset> = {}): MediaAsset => ({
  id: `asset${++serial}`, kind, name: `${kind} ${serial}`, uri: `file:///${serial}`, width: 1080, height: 1920,
  duration: kind === 'image' ? 0 : duration, hasAudio: kind !== 'image', rotation: 0, beats: null, ...more,
});

let time = 0;
const playback = {
  getTime: () => time, seek: (t: number) => { time = t; }, pause: vi.fn(), play: vi.fn(),
} as unknown as Playback;

const store = () => useProjectStore.getState();
const editor = () => useEditorStore.getState();
const run = (id: ToolId) => {
  const { run: how } = TOOLS[id];
  if (how.kind !== 'action') throw new Error(`${id} is not an action`);
  return ACTIONS[how.action](playback);
};
const layers = (): Layer[] => Object.values(getComp()?.layers ?? {});
const primary = () => getComp()!.tracks.find((t) => t.kind === 'primary')!;
const story = () => layersOnTrack(getComp()!, primary().id);
const only = (): Layer => {
  const [id] = editor().selectedLayerIds;
  return getLayer(id)!;
};
function addMedia(kind: AssetKind, target?: 'primary' | 'visual' | 'audio', duration = 4, start?: number): ID {
  const a = asset(kind, duration);
  store().addAsset(a);
  return store().addMediaLayer(a.id, { target, start });
}
function addOf(type: LayerType): ID {
  if (type === 'video' || type === 'image') return addMedia(type, 'primary');
  if (type === 'audio') return addMedia('audio', 'audio');
  if (type === 'text') return store().addTextLayer();
  if (type === 'shape') return store().addShapeLayer('star');
  if (type === 'group') {
    const a = store().addShapeLayer('rectangle');
    const b = store().addShapeLayer('ellipse');
    return store().groupLayers([a, b])!;
  }
  return store().addSpecialLayer(type);
}

beforeEach(() => {
  time = 0;
  vi.clearAllMocks();
  store().newProject({ aspect: '9:16', fps: 30 });
  useCapCutUi.getState().reset();
  useEditorStore.setState({ clipboard: [] });
});

describe('dock actions', () => {
  it('implements every action in the tool table', () => {
    for (const id of TOOL_IDS) {
      const { run: how } = TOOLS[id];
      if (how.kind === 'action') expect(ACTIONS[how.action], id).toBeTypeOf('function');
    }
  });

  const TYPES: LayerType[] = ['video', 'image', 'audio', 'text', 'shape', 'adjustment', 'null', 'camera', 'group'];
  it.each(TYPES)('runs every action of a %s layer without breaking the project', async (type) => {
    pickMedia.mockImplementation(async () => [asset('image')]);
    pickAudio.mockImplementation(async () => asset('audio'));
    grabFrame.mockImplementation(async () => asset('image'));
    for (const id of LAYER_TOOLS[type].flat()) {
      if (TOOLS[id].run.kind !== 'action') continue;
      store().newProject({ fps: 30 });
      addMedia('video', 'primary');
      const layer = getLayer(addOf(type))!;
      editor().select(layer.id);
      time = layer.start + 1;
      await run(id);
      expect(store().project, id).not.toBeNull();
      expect(useCapCutUi.getState().busy, id).toBeNull();
      const comp = getComp()!;
      expect(Object.values(comp.layers).every((l) => comp.tracks.some((t) => t.id === l.trackId)), id).toBe(true);
    }
  });

  it('does nothing harmful with an empty project or no selection', async () => {
    pickMedia.mockResolvedValue([]);
    pickAudio.mockResolvedValue(null);
    const all = new Set<ToolId>([...ROOT_TOOLS.flat(), ...Object.values(MENUS).flatMap((m) => m.tools.flat()), ...MULTI_TOOLS.flat(), ...Object.values(LAYER_TOOLS).flat(2)]);
    for (const id of all) {
      if (TOOLS[id].run.kind !== 'action') continue;
      editor().select(null);
      await run(id);
      editor().setDrawMode(null);
    }
    expect(store().project).not.toBeNull();
  });

  it('splits at the playhead, or explains why it can’t', async () => {
    const id = addMedia('video', 'primary');
    time = 1.5;
    await run('split');
    expect(story().map((l) => l.duration)).toEqual([1.5, 2.5]);
    expect(only().id).toBe(story()[1]?.id);
    editor().select(id);
    time = 3;
    await run('split');
    expect(story()).toHaveLength(2);
    expect(toast).toHaveBeenCalledWith('Move the playhead over the clip to split it');
  });

  it('closes the gap when a storyline clip is deleted, and offers undo', async () => {
    const first = addMedia('video', 'primary');
    addMedia('image', 'primary');
    editor().select(first);
    await run('delete');
    expect(story().map((l) => l.start)).toEqual([0]);
    const options = toast.mock.calls.at(-1)?.[1] as { action: { onPress: () => void } };
    options.action.onPress();
    expect(story()).toHaveLength(2);
  });

  it('won’t delete a locked clip, and unlocks one locked through its lane', async () => {
    const id = store().addTextLayer();
    store().updateTrack(getLayer(id)!.trackId, { locked: true });
    await run('delete');
    expect(getLayer(id)).not.toBeNull();
    await run('lock');
    await run('delete');
    expect(getLayer(id)).toBeNull();
  });

  it('shows a clip again that was hidden through its lane', async () => {
    const id = store().addTextLayer();
    store().updateTrack(getLayer(id)!.trackId, { hidden: true });
    await run('visible');
    expect(getLayer(id)!.visible).toBe(true);
    expect(getComp()!.tracks.every((t) => !t.hidden)).toBe(true);
    await run('visible');
    expect(getLayer(id)!.visible).toBe(false);
  });

  it('moves a clip to an overlay lane and back', async () => {
    const id = addMedia('video', 'primary');
    await run('moveToOverlay');
    expect(story()).toHaveLength(0);
    expect(getComp()!.tracks.find((t) => t.id === getLayer(id)!.trackId)?.kind).toBe('visual');
    editor().select(id);
    await run('moveToMain');
    expect(story().map((l) => l.id)).toEqual([id]);
  });

  it('freezes a frame in the middle of a clip as one undo step', async () => {
    addMedia('video', 'primary');
    grabFrame.mockResolvedValue(asset('image'));
    time = 2;
    await run('freeze');
    expect(grabFrame.mock.calls[0]?.[1]).toBeCloseTo(2, 3);
    expect(story().map((l) => [l.type, l.start, l.duration])).toEqual([['video', 0, 2], ['image', 2, 3], ['video', 5, 2]]);
    useHistoryStore.getState().undo();
    expect(story().map((l) => l.duration)).toEqual([4]);
  });

  it('extracts audio, and says so when there is none', async () => {
    const id = addMedia('video', 'primary');
    await run('extractAudio');
    expect(layers().map((l) => l.type).sort()).toEqual(['audio', 'video']);
    editor().select(id);
    const mute = asset('video', 4, { hasAudio: false });
    store().addAsset(mute);
    store().addMediaLayer(mute.id, { target: 'primary' });
    await run('extractAudio');
    expect(toast).toHaveBeenLastCalledWith('This clip has no sound');
  });

  it('toggles a keyframe for the whole instant', () => {
    const id = store().addShapeLayer('star');
    expect(toggleKeyframeAtPlayhead(id, 1)).toBe('added');
    expect(getLayer(id)!.transform.x.keyframes).toHaveLength(1);
    store().setProperty(id, 'transform.x', 200, 2);
    expect(toggleKeyframeAtPlayhead(id, 2)).toBe('removed');
    expect(getLayer(id)!.transform.x.keyframes).toHaveLength(1);
    expect(toggleKeyframeAtPlayhead(id, 60)).toBe('outside');
  });

  it('groups several clips, and with a mask needs two', async () => {
    const a = store().addShapeLayer('rectangle');
    const b = store().addShapeLayer('star');
    editor().selectMany([a, b]);
    useCapCutUi.getState().setMulti(true);
    await run('groupMask');
    expect(only().type).toBe('group');
    expect(useCapCutUi.getState().multi).toBe(false);
    await run('openGroup');
    expect(store().activeCompId).not.toBe(store().project!.rootCompId);
    expect(layers()).toHaveLength(2);
  });
});

describe('adding content', () => {
  it('inserts picked clips at the nearest cut, in order, as one undo step', async () => {
    addMedia('video', 'primary');
    addMedia('video', 'primary');
    time = 3.6;
    const picked = [asset('image'), asset('video', 2)];
    pickMedia.mockResolvedValue(picked);
    await addClips(playback);
    expect(story().map((l) => ('assetId' in l ? l.assetId : ''))).toEqual([
      expect.any(String), picked[0]!.id, picked[1]!.id, expect.any(String),
    ]);
    expect(story().map((l) => l.start)).toEqual([0, 4, 7, 9]);
    expect(time).toBe(4);
    // Not the last one, which may be far outside the screen.
    expect(editor().selectedLayerIds).toEqual([]);
    useHistoryStore.getState().undo();
    expect(story()).toHaveLength(2);
    expect(Object.keys(store().project!.assets)).toHaveLength(2);
  });

  it('ignores a second tap while an import runs, and reports a failure', async () => {
    let finish: (assets: MediaAsset[]) => void = () => {};
    pickMedia.mockImplementation(() => new Promise((resolve) => { finish = resolve; }));
    const first = addClips(playback);
    const second = addClips(playback);
    expect(pickMedia).toHaveBeenCalledTimes(1);
    finish([asset('image')]);
    await Promise.all([first, second]);
    expect(story()).toHaveLength(1);

    pickMedia.mockRejectedValue(new Error('Storage is full'));
    await addClips(playback);
    expect(toast).toHaveBeenLastCalledWith('Storage is full', { kind: 'error' });
    expect(useCapCutUi.getState().busy).toBeNull();
  });

  it('says so when a layer can’t go further forward or back', async () => {
    addMedia('image', 'primary');
    addMedia('image', 'visual');
    toast.mockClear();
    await run('forward');
    expect(toast).toHaveBeenCalledTimes(1);
    await run('backward');
    expect(toast).toHaveBeenCalledTimes(2);
  });

  it('puts an overlay on its own lane, smaller than the frame', async () => {
    addMedia('video', 'primary');
    time = 1;
    pickMedia.mockResolvedValue([asset('image')]);
    await run('addOverlay');
    const layer = only();
    expect(getComp()!.tracks.find((t) => t.id === layer.trackId)?.kind).toBe('visual');
    expect(layer.start).toBe(1);
    expect(layer.transform.scaleX.value).toBeLessThan(1);
  });

  it('shares one lane between titles that don’t overlap, and opens the keyboard', async () => {
    await run('addText');
    expect(useCapCutUi.getState().panel).toBe('text');
    time = 3;
    await run('captions');
    const texts = layers().filter((l) => l.type === 'text');
    expect(new Set(texts.map((l) => l.trackId)).size).toBe(1);
    time = 1;
    await run('title');
    expect(new Set(layers().map((l) => l.trackId)).size).toBe(2);
  });

  it('takes only the sound of a video file', async () => {
    pickMedia.mockResolvedValue([asset('video')]);
    await run('extractFromVideo');
    expect(only().type).toBe('audio');
    pickMedia.mockResolvedValue([asset('video', 4, { hasAudio: false })]);
    await run('extractFromVideo');
    expect(layers()).toHaveLength(1);
    expect(toast).toHaveBeenLastCalledWith('That video has no sound', { kind: 'error' });
  });

  it('covers the project with a filter, and 3 s with an effect', () => {
    addMedia('video', 'primary', 10);
    time = 5;
    const filter = getLayer(addAdjustmentLayer(playback, 'filter'))!;
    expect([filter.start, filter.duration]).toEqual([0, 10]);
    const effect = getLayer(addAdjustmentLayer(playback, 'effect'))!;
    expect([effect.start, effect.duration]).toEqual([5, 3]);
  });

  it('adds every shape and sticker at a sensible size', () => {
    for (const choice of [...SHAPE_CHOICES, ...STICKER_CHOICES]) {
      const layer = getLayer(addShape(playback, choice));
      if (layer?.type !== 'shape') throw new Error(choice.name);
      expect(layer.shape.width.value, choice.name).toBeGreaterThan(90);
      expect(layer.shape.width.value, choice.name).toBeLessThan(1080);
      expect(Math.abs(layer.transform.x.value), choice.name).toBeLessThan(60);
      expect(layer.fill.type === 'none', choice.name).toBe(choice.outline === true);
      expect(layer.stroke.enabled, choice.name).toBe(choice.outline === true);
    }
  });

  it('copies and pastes', async () => {
    store().addShapeLayer('star');
    await run('copy');
    time = 5;
    await run('paste');
    expect(layers().map((l) => l.start).sort()).toEqual([0, 5]);
  });
});
