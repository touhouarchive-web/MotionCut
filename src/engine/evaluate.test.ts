import { describe, expect, it } from 'vitest';
import { compileScene } from './compileScene';
import {
  audioGainAt,
  audioGainRamp,
  evaluateLayer,
  evaluateScene,
  hitTest,
  layerMatrix,
  mediaSize,
  positionMatrix,
} from './evaluate';
import type { GainLayer } from './evaluate';
import { EFFECTS } from './effectRegistry';
import { RATES } from './interpolation';
import { DEFAULT_FOCAL_LENGTH, matrixToCorners, projectPoint, unprojectPoint } from './matrix';
import type {
  Animatable,
  Composition,
  Easing,
  ID,
  Keyframe,
  Layer,
  LayerType,
  MediaAsset,
  Project,
  Scene,
  Track,
  Transform,
  TransformKey,
} from './types';

const LINEAR: Easing = { type: 'linear' };
const num = (value: number): Animatable => ({ value, keyframes: [] });
const col = (value: string): Animatable<string> => ({ value, keyframes: [] });
const keys = (...pairs: [number, number, Easing?][]): Animatable => ({
  value: 0,
  keyframes: pairs.map(([time, value, easing], i): Keyframe => ({ id: `k${i}`, time, value, easing: easing ?? LINEAR })),
});
const transform = (v: Partial<Record<TransformKey, number | Animatable>> = {}): Transform => {
  const base = {
    x: 0, y: 0, z: 0, scaleX: 1, scaleY: 1, rotation: 0, rotationX: 0, rotationY: 0,
    anchorX: 0, anchorY: 0, skewX: 0, skewY: 0, opacity: 1, ...v,
  };
  return Object.fromEntries(Object.entries(base).map(([k, x]) => [k, typeof x === 'number' ? num(x) : x])) as Transform;
};
const layer = (type: LayerType, id: ID, trackId: ID, start: number, duration: number, more: object = {}): Layer =>
  ({
    id, type, name: id, trackId, start, duration, visible: true, locked: false, colorTag: '#FFFFFF',
    transform: transform(), parentId: null, blendMode: 'normal', masks: [], matte: null, effects: [],
    animations: { in: null, out: null, combo: null }, transition: null, markers: [], ...more,
  }) as unknown as Layer;
const video = (id: ID, trackId: ID, start: number, duration: number, more: object = {}) =>
  layer('video', id, trackId, start, duration, {
    assetId: 'vid', sourceIn: 5, sourceOut: 5 + duration, speed: { mode: 'constant', rate: 1 }, reversed: false,
    preservePitch: true, volume: num(1), muted: false, fadeIn: 0, fadeOut: 0, fit: 'contain',
    crop: { left: 0, top: 0, right: 0, bottom: 0 }, ...more,
  });
const shape = (id: ID, trackId: ID, size: number, more: object = {}) =>
  layer('shape', id, trackId, 0, 10, {
    shape: {
      kind: 'rectangle', width: num(size), height: num(size), cornerRadius: num(0), points: num(5),
      innerRadius: num(0.5), path: null,
    },
    fill: { type: 'solid', color: col('#FF0000'), color2: col('#0000FF'), angle: num(0) },
    stroke: {
      enabled: false, color: col('#FFFFFF'), width: num(4), cap: 'butt', join: 'miter', trimStart: num(0), trimEnd: num(1),
    },
    ...more,
  });
const camera = (id: ID, trackId: ID, more: object = {}, focal = DEFAULT_FOCAL_LENGTH) =>
  layer('camera', id, trackId, 0, 10, { zoom: num(1), focalLength: num(focal), ...more });
const track = (id: ID, more: Partial<Track> = {}): Track => ({
  id, kind: 'visual', muted: false, locked: false, hidden: false, ...more,
});
const comp = (id: ID, tracks: Track[], layers: Layer[], width = 1080, height = 1920): Composition => ({
  id, name: id, width, height, background: '#000000', tracks,
  layers: Object.fromEntries(layers.map((l) => [l.id, l])),
});
const VID: MediaAsset = {
  id: 'vid', kind: 'video', name: 'v', uri: 'file:///v.mp4', width: 1920, height: 1080, duration: 60,
  hasAudio: true, rotation: 0, beats: null,
};
const sceneOf = (...comps: Composition[]): Scene => {
  const p: Project = {
    schemaVersion: 1, id: 'p', name: 'Test', createdAt: 0, updatedAt: 0, fps: 30, rootCompId: comps[0]!.id,
    comps: Object.fromEntries(comps.map((c) => [c.id, c])), assets: { vid: VID }, magnetic: true,
    primaryMuted: false, coverTime: 0,
  };
  return compileScene(p);
};
/** One track per layer, bottom → top. */
const stack = (...layers: ((trackId: ID) => Layer)[]) =>
  sceneOf(comp('root', layers.map((_, i) => track(`t${i}`)), layers.map((make, i) => make(`t${i}`))));
const get = (scene: Scene, id: ID, time: number) => evaluateScene(scene, 'root', time, null).find((d) => d.id === id);
const ids = (scene: Scene, time: number) => evaluateScene(scene, 'root', time, null).map((d) => d.id);
const centre = (m: number[]) => {
  const p = projectPoint(m, 0, 0);
  return [p.x, p.y];
};

describe('what is drawn', () => {
  it('only active layers, bottom to top, without camera, audio and null', () => {
    const scene = sceneOf(
      comp('root', [track('t0'), track('t1'), track('t2')], [
        video('a', 't0', 0, 2),
        video('b', 't0', 2, 2),
        shape('s', 't1', 100),
        layer('null', 'n', 't2', 0, 10),
        camera('c', 't2'),
      ]),
    );
    expect(ids(scene, 0)).toEqual(['a', 's']);
    expect(ids(scene, 1.9)).toEqual(['a', 's']);
    expect(ids(scene, 2)).toEqual(['b', 's']);
    // Rounding noise around a cut must neither blank a frame nor show both clips.
    expect(ids(scene, 2 - 1e-9)).toEqual(['b', 's']);
    expect(ids(scene, 5)).toEqual(['s']);
    expect(evaluateScene(scene, 'missing', 0, null)).toEqual([]);
  });

  it('shows the last frame when the playhead rests on the end', () => {
    const scene = sceneOf(comp('root', [track('t0')], [video('a', 't0', 0, 2)]));
    const end = get(scene, 'a', 2)!;
    expect(end.sourceTime).toBeCloseTo(7 - 1 / 60, 6);
    expect(ids(scene, 2.5)).toEqual([]);
  });

  it('gives local time and source time', () => {
    const scene = sceneOf(
      comp('root', [track('t0')], [video('a', 't0', 1, 2, { sourceOut: 9, speed: { mode: 'constant', rate: 2 } })]),
    );
    const d = get(scene, 'a', 2)!;
    expect(d.localTime).toBeCloseTo(1, 12);
    expect(d.sourceTime).toBeCloseTo(7, 12);
  });

  it('resolves values, effects and masks at the layer time', () => {
    const scene = stack((t) =>
      shape('s', t, 100, {
        start: 1,
        effects: [
          { id: 'e1', type: 'gaussianBlur', enabled: true, preset: null, params: { radius: keys([0, 0], [2, 40]) } },
          { id: 'e2', type: 'glow', enabled: false, preset: null, params: { radius: num(4) } },
        ],
        masks: [
          {
            id: 'm1', kind: 'ellipse', mode: 'add', enabled: true, inverted: true, x: keys([0, 0], [2, 10]), y: num(0),
            width: num(50), height: num(60), rotation: num(0), cornerRadius: num(0), feather: num(-3), opacity: num(2), path: null,
          },
        ],
        fill: { type: 'solid', color: col('#00FF00'), color2: col('#0000FF'), angle: num(30) },
      }),
    );
    const d = get(scene, 's', 2)!;
    expect(d.effects).toEqual([{ id: 'e1', type: 'gaussianBlur', preset: null, params: { radius: 20 } }]);
    expect(d.masks[0]).toMatchObject({ id: 'm1', inverted: true, x: 5, feather: 0, opacity: 1 });
    expect(d.values['fill.color']).toBe('#00FF00');
    expect(d.values['shape.width']).toBe(100);
    expect(d.values['anim.wipe']).toBe(1);
    expect([d.width, d.height]).toEqual([100, 100]);
  });

  it('is plain JSON', () => {
    const drawn = evaluateScene(stack((t) => shape('s', t, 10), (t) => video('a', t, 0, 4)), 'root', 1, null);
    expect(JSON.parse(JSON.stringify(drawn))).toEqual(drawn);
  });

  it('nested groups have the size of their composition and their own time', () => {
    const scene = sceneOf(
      comp('root', [track('t0')], [layer('group', 'g', 't0', 2, 3, { compId: 'in', compOffset: 1 })]),
      comp('in', [track('i0')], [shape('s', 'i0', 50)], 400, 300),
    );
    const g = get(scene, 'g', 3)!;
    expect([g.width, g.height, g.sourceTime]).toEqual([400, 300, 2]);
    expect(centre(evaluateScene(scene, 'in', g.sourceTime, null)[0]!.matrix)).toEqual([200, 150]);
  });

  it('evaluates a hidden layer on its own, for mattes', () => {
    const scene = stack((t) => shape('s', t, 100, { visible: false }));
    expect(ids(scene, 1)).toEqual([]);
    expect(evaluateLayer(scene, 'root', 's', 1, null)?.width).toBe(100);
    expect(evaluateLayer(scene, 'root', 's', 50, null)).toBeNull();
    expect(evaluateLayer(scene, 'root', 'zzz', 1, null)).toBeNull();
  });
});

describe('media size', () => {
  const crop = { left: 0, top: 0, right: 0, bottom: 0 };
  it('contain, cover, fill', () => {
    expect(mediaSize(VID, 'contain', crop, 1080, 1920)).toEqual({ width: 1080, height: 607.5 });
    const cover = mediaSize(VID, 'cover', crop, 1080, 1920);
    expect(cover.width).toBeCloseTo(3413.333, 3);
    expect(cover.height).toBeCloseTo(1920, 9);
    expect(mediaSize(VID, 'fill', crop, 1080, 1920)).toEqual({ width: 1080, height: 1920 });
  });
  it('fits what is left after cropping', () => {
    // The middle 1/3.16 of a 16:9 frame is 9:16 and fills a portrait canvas.
    const keep = (1080 * 9) / 16 / 1920;
    const s = mediaSize(VID, 'contain', { ...crop, left: (1 - keep) / 2, right: (1 - keep) / 2 }, 1080, 1920);
    expect(s.width).toBeCloseTo(1080, 6);
    expect(s.height).toBeCloseTo(1920, 6);
  });
  it('falls back to the frame when the asset is missing', () => {
    expect(mediaSize(undefined, 'contain', crop, 1080, 1920)).toEqual({ width: 1080, height: 1920 });
  });
});

describe('placement', () => {
  it('a plain layer is pixel-aligned at the centre', () => {
    const d = get(stack((t) => shape('s', t, 100)), 's', 0)!;
    expect(matrixToCorners(d.matrix, 100, 100)).toEqual([
      { x: 490, y: 910 }, { x: 590, y: 910 }, { x: 590, y: 1010 }, { x: 490, y: 1010 },
    ]);
  });

  it('children follow a rotated, scaled parent, measured from its centre', () => {
    const scene = stack(
      (t) => layer('null', 'p', t, 0, 10, { transform: transform({ x: 100, y: 50, rotation: 90, scaleX: 2, scaleY: 2 }) }),
      (t) => shape('s', t, 100, { parentId: 'p', transform: transform({ x: 30 }) }),
    );
    // 30 to the parent's right = 60 down on screen.
    const [x, y] = centre(get(scene, 's', 0)!.matrix);
    expect(x).toBeCloseTo(540 + 100, 9);
    expect(y).toBeCloseTo(960 + 50 + 60, 9);
  });

  it('does not inherit opacity, works with a hidden parent and samples it at its own time', () => {
    const scene = stack(
      (t) => shape('p', t, 10, { start: 2, visible: false, transform: transform({ x: keys([0, 0], [1, 100]), opacity: 0.2 }) }),
      (t) => shape('s', t, 100, { parentId: 'p' }),
    );
    const d = get(scene, 's', 2.5)!;
    expect(d.opacity).toBe(1);
    expect(centre(d.matrix)[0]).toBeCloseTo(590, 9);
    expect(centre(get(scene, 's', 0)!.matrix)[0]).toBeCloseTo(540, 9);
  });

  it('survives parenting loops', () => {
    const scene = stack(
      (t) => shape('a', t, 100, { parentId: 'b', transform: transform({ x: 1 }) }),
      (t) => shape('b', t, 100, { parentId: 'a', transform: transform({ x: 10 }) }),
      (t) => shape('c', t, 100, { parentId: 'c', transform: transform({ x: 5 }) }),
      (t) => shape('d', t, 100, { parentId: 'gone', transform: transform({ x: 7 }) }),
    );
    expect(evaluateScene(scene, 'root', 0, null).map((d) => centre(d.matrix)[0])).toEqual([551, 551, 545, 547]);
  });

  it('live overrides win over keyframes, also on parents', () => {
    const scene = stack(
      (t) => layer('null', 'p', t, 0, 10),
      (t) => shape('s', t, 100, { parentId: 'p', transform: transform({ x: keys([0, 5], [1, 9]) }) }),
    );
    const d = evaluateScene(scene, 'root', 0.5, { s: { x: 40, opacity: 0.5 }, p: { x: 100 } })[0]!;
    expect(centre(d.matrix)[0]).toBeCloseTo(540 + 140, 9);
    expect(d.opacity).toBe(0.5);
  });
});

describe('camera', () => {
  const content = [
    (t: ID) => shape('flat', t, 100, { transform: transform({ x: 200, y: -300, rotation: 20 }) }),
    (t: ID) => shape('deep', t, 100, { transform: transform({ x: 100, z: -400, rotationY: 30 }) }),
  ];
  it('a new camera changes nothing, whatever its lens for flat layers', () => {
    const without = stack(...content);
    const withCamera = stack(...content, (t) => camera('c', t));
    for (const id of ['flat', 'deep']) {
      const a = get(without, id, 1)!.matrix;
      get(withCamera, id, 1)!.matrix.forEach((v, i) => expect(v).toBeCloseTo(a[i]!, 12));
    }
    const other = matrixToCorners(get(stack(...content, (t) => camera('c', t, {}, 400)), 'flat', 1)!.matrix, 100, 100);
    matrixToCorners(get(without, 'flat', 1)!.matrix, 100, 100).forEach((p, i) => {
      expect(other[i]!.x).toBeCloseTo(p.x, 9);
      expect(other[i]!.y).toBeCloseTo(p.y, 9);
    });
  });

  it('uses the topmost ACTIVE camera and ignores hidden ones', () => {
    const at = (time: number, hidden = false) =>
      centre(
        get(
          stack(
            (t) => shape('s', t, 100),
            (t) => camera('low', t, { transform: transform({ x: 10 }) }),
            (t) => camera('high', t, { start: 5, visible: !hidden, transform: transform({ x: 100 }) }),
          ),
          's',
          time,
        )!.matrix,
      )[0];
    expect(at(1)).toBeCloseTo(530, 9);
    expect(at(6)).toBeCloseTo(440, 9);
    expect(at(6, true)).toBeCloseTo(530, 9);
  });

  it('follows its parent and leaves adjustment layers alone', () => {
    const scene = stack(
      (t) => layer('null', 'rig', t, 0, 10, { transform: transform({ x: 50 }) }),
      (t) => shape('s', t, 100),
      (t) => layer('adjustment', 'adj', t, 0, 10),
      (t) => camera('c', t, { parentId: 'rig', transform: transform({ x: 25 }), zoom: num(2) }),
    );
    expect(centre(get(scene, 's', 0)!.matrix)[0]).toBeCloseTo(540 - 150, 9);
    const adj = get(scene, 'adj', 0)!;
    expect(centre(adj.matrix)).toEqual([540, 960]);
    expect([adj.width, adj.height]).toEqual([1080, 1920]);
  });

  it('does not draw what is behind it', () => {
    const scene = stack((t) => shape('s', t, 100, { transform: transform({ z: 5000 }) }));
    expect(ids(scene, 0)).toEqual([]);
  });
});

describe('clip animations about an edge', () => {
  it('leave that edge where it is', () => {
    const at = (preset: string, time: number, y: number) => {
      const clip = video('v', 't0', 0, 4, { animations: { in: { preset, duration: 1 }, out: null, combo: null } });
      const scene = sceneOf(comp('root', [track('t0')], [clip]));
      const d = get(scene, 'v', time)!;
      return { d, p: projectPoint(d.matrix, 0, (y * d.height) / 2) };
    };
    const rest = at('unfoldIn', 2, -1);
    for (const time of [0.1, 0.3, 0.6]) {
      const moving = at('unfoldIn', time, -1);
      expect(moving.p.x).toBeCloseTo(rest.p.x, 3);
      expect(moving.p.y).toBeCloseTo(rest.p.y, 3);
      expect(moving.d.matrix).not.toEqual(rest.d.matrix);
    }
  });
});

describe('transitions', () => {
  const scene = sceneOf(
    comp('root', [track('t0')], [
      video('a', 't0', 0, 2, { transition: { type: 'wipeLeft', duration: 1 }, animations: { in: null, out: { preset: 'fadeOut', duration: 1 }, combo: null } }),
      video('b', 't0', 2, 2, { animations: { in: { preset: 'fadeIn', duration: 1 }, out: null, combo: null } }),
    ]),
  );
  it('overlap both clips and run from 0 to 1 across the cut', () => {
    expect(ids(scene, 1.49)).toEqual(['a']);
    expect(ids(scene, 1.5)).toEqual(['a', 'b']);
    expect(ids(scene, 2.49)).toEqual(['a', 'b']);
    expect(ids(scene, 2.5)).toEqual(['b']);
    for (const [time, progress] of [[1.5, 0], [1.75, 0.25], [2, 0.5], [2.4, 0.9]] as const) {
      const [a, b] = evaluateScene(scene, 'root', time, null);
      expect(a!.transition).toMatchObject({ type: 'wipeLeft', role: 'out' });
      expect(b!.transition).toMatchObject({ type: 'wipeLeft', role: 'in' });
      expect(a!.transition!.progress).toBeCloseTo(progress, 9);
      expect(b!.transition!.progress).toBeCloseTo(progress, 9);
    }
    expect(get(scene, 'a', 1)!.transition).toBeNull();
    expect(get(scene, 'b', 3)!.transition).toBeNull();
  });
  it('hold the edge frame beyond the cut', () => {
    expect(get(scene, 'a', 2.3)!.sourceTime).toBeCloseTo(7 - 1 / 120, 9);
    expect(get(scene, 'b', 1.7)!.sourceTime).toBe(5);
  });
  it('replace the clip animations on that side', () => {
    expect(get(scene, 'a', 1.9)!.opacity).toBe(1);
    expect(get(scene, 'b', 2.1)!.opacity).toBe(1);
  });
});

describe('clip animations in the picture', () => {
  const animated = (preset: string, more: object = {}) =>
    stack((t) => shape('s', t, 100, { animations: { in: { preset, duration: 1 }, out: null, combo: null }, ...more }));
  it('slide by a whole frame, even inside a shrunken parent', () => {
    const scene = stack(
      (t) => layer('null', 'p', t, 0, 10, { transform: transform({ scaleX: 0.1, scaleY: 0.1, rotation: 45 }) }),
      (t) => shape('s', t, 100, { parentId: 'p', animations: { in: { preset: 'slideRightIn', duration: 1 }, out: null, combo: null } }),
    );
    expect(centre(get(scene, 's', 0)!.matrix)[0]).toBeCloseTo(540 - 1080, 6);
    expect(centre(get(scene, 's', 1)!.matrix)[0]).toBeCloseTo(540, 9);
  });
  it('blur arrives as an effect and wipe as a value', () => {
    const blur = get(animated('blurIn'), 's', 0.2)!;
    expect(blur.effects.map((e) => [e.id, e.type])).toEqual([['anim.blur', 'gaussianBlur']]);
    expect(Number(blur.effects[0]!.params.radius)).toBeGreaterThan(10);
    expect(get(animated('blurIn'), 's', 2)!.effects).toEqual([]);
    expect(get(animated('wipeIn'), 's', 0.5)!.values['anim.wipe']).toBeCloseTo(0.5, 9);
  });
  it('multiply with the layer opacity', () => {
    expect(get(animated('fadeIn', { transform: transform({ opacity: 0.5 }) }), 's', 0.5)!.opacity).toBeCloseTo(0.25, 9);
  });
});

describe('gizmo helpers', () => {
  const scene = stack(
    (t) => layer('null', 'p', t, 0, 10, { transform: transform({ x: 80, rotation: 30, scaleX: 2, scaleY: 0.5 }) }),
    (t) => shape('s', t, 100, { parentId: 'p', transform: transform({ x: 30, y: 12, z: 60, rotation: 15, anchorX: 20 }) }),
    (t) => camera('c', t, { transform: transform({ x: 40, rotationY: 15, z: -200 }) }),
  );
  it('layerMatrix equals the drawn matrix', () => {
    expect(layerMatrix(scene, 'root', 's', 1, null)).toEqual(get(scene, 's', 1)!.matrix);
    expect(layerMatrix(scene, 'root', 'nope', 1, null)[3]).toBe(540);
  });
  it('positionMatrix turns a screen point into transform.x / y', () => {
    // The layer's anchor sits on its position, so projecting one must hit the other.
    const drawn = projectPoint(layerMatrix(scene, 'root', 's', 1, null), 20, 0);
    const pos = unprojectPoint(positionMatrix(scene, 'root', 's', 1, null), drawn.x, drawn.y)!;
    expect(pos.x).toBeCloseTo(30, 6);
    expect(pos.y).toBeCloseTo(12, 6);
  });
});

describe('hitTest', () => {
  const none = () => null;
  const at = (scene: Scene, x: number, y: number, sizeOf: Parameters<typeof hitTest>[4] = none) =>
    hitTest(scene, 'root', 0, { x, y }, sizeOf);
  it('finds the topmost layer and respects rotation', () => {
    const scene = stack(
      (t) => shape('big', t, 600),
      (t) => shape('small', t, 200, { transform: transform({ rotation: 45 }) }),
      (t) => layer('adjustment', 'adj', t, 0, 10),
    );
    expect(at(scene, 540, 960)).toBe('small');
    expect(at(scene, 540 + 135, 960)).toBe('small');
    expect(at(scene, 540 + 95, 960 + 95)).toBe('big');
    expect(at(scene, 10, 10)).toBeNull();
  });
  it('skips locked, hidden and see-through layers', () => {
    for (const more of [{ locked: true }, { visible: false }, { transform: transform({ opacity: 0 }) }]) {
      const scene = stack((t) => shape('under', t, 600), (t) => shape('over', t, 200, more));
      expect(at(scene, 540, 960)).toBe('under');
    }
    const lockedTrack = sceneOf(comp('root', [track('t0', { locked: true })], [shape('s', 't0', 500)]));
    expect(at(lockedTrack, 540, 960)).toBeNull();
  });
  it('asks for text sizes and gives thin layers a finger-sized target', () => {
    const text = stack((t) =>
      layer('text', 'txt', t, 0, 10, {
        text: {
          content: 'Hi', fontFamily: 'Inter', fontSize: num(90), bold: false, italic: false, color: col('#FFFFFF'),
          align: 'center', letterSpacing: num(0), strokeColor: col('#000000'), strokeWidth: num(0), lineHeight: 1.2,
          background: { enabled: false, color: '#000000', radius: 0, padding: 0 }, boxWidth: null,
        },
      }),
    );
    expect(at(text, 640, 960)).toBeNull();
    expect(at(text, 640, 960, () => ({ width: 300, height: 90 }))).toBe('txt');
    const line = stack((t) =>
      shape('line', t, 0, {
        shape: {
          kind: 'path', width: num(0), height: num(0), cornerRadius: num(0), points: num(0), innerRadius: num(0),
          path: {
            closed: false,
            nodes: [
              { x: -200, y: 0, inX: 0, inY: 0, outX: 0, outY: 0 },
              { x: 200, y: 0, inX: 0, inY: 0, outX: 0, outY: 0 },
            ],
          },
        },
      }),
    );
    expect(at(line, 700, 975)).toBe('line');
    expect(at(line, 700, 1020)).toBeNull();
  });
});

describe('audio gain', () => {
  const sound = (more: Partial<GainLayer> = {}): GainLayer => ({
    duration: 10, volume: num(1), muted: false, fadeIn: 0, fadeOut: 0, ...more,
  });
  it('multiplies volume, fades and mute', () => {
    const l = sound({ volume: keys([0, 1], [10, 0]), fadeIn: 2, fadeOut: 2 });
    expect(audioGainAt(l, 0)).toBe(0);
    expect(audioGainAt(l, 1)).toBeCloseTo(0.45, 12);
    expect(audioGainAt(l, 5)).toBeCloseTo(0.5, 12);
    expect(audioGainAt(l, 9)).toBeCloseTo(0.05, 12);
    expect(audioGainAt(l, -1)).toBe(0);
    expect(audioGainAt(l, 11)).toBe(0);
    expect(audioGainAt(sound({ muted: true }), 5)).toBe(0);
  });
  it('shortens fades that do not fit', () => {
    const l = sound({ duration: 2, fadeIn: 3, fadeOut: 1 });
    expect(audioGainAt(l, 1.5)).toBeCloseTo(1, 12);
    expect(audioGainAt(l, 0.75)).toBeCloseTo(0.5, 12);
  });

  const follow = (points: { time: number; gain: number }[], t: number) => {
    let i = points.length - 1;
    while (i > 0 && points[i]!.time > t) i--;
    const a = points[i]!;
    const b = points[i + 1] ?? a;
    return b.time > a.time ? a.gain + ((b.gain - a.gain) * (t - a.time)) / (b.time - a.time) : a.gain;
  };
  it('ramps follow the curve closely with few points', () => {
    expect(audioGainRamp(sound())).toEqual([{ time: 0, gain: 1 }, { time: 10, gain: 1 }]);
    expect(audioGainRamp(sound({ muted: true })).every((p) => p.gain === 0)).toBe(true);
    const cases = [
      sound({ fadeIn: 1, fadeOut: 3 }),
      sound({ volume: keys([1, 0.2, { type: 'bezier', p: [0.87, 0, 0.13, 1] }], [4, 1.5], [6, 0]), fadeIn: 2 }),
      sound({ volume: keys([1, 0, { type: 'elastic', mode: 'out', amplitude: 1, period: 0.3 }], [6, 1]) }),
      sound({ volume: keys([1, 0, { type: 'bounce', mode: 'out', bounces: 3, decay: 0.25 }], [6, 1]) }),
      sound({ volume: keys([2, 1, { type: 'hold' }], [4, 0.1, { type: 'hold' }], [6, 0.8]) }),
    ];
    for (const l of cases) {
      const points = audioGainRamp(l);
      expect(points.length).toBeLessThan(120);
      expect(points[0]!.time).toBe(0);
      expect(points[points.length - 1]!.time).toBe(10);
      for (let i = 1; i < points.length; i++) expect(points[i]!.time).toBeGreaterThanOrEqual(points[i - 1]!.time);
      for (let i = 1; i < 2000; i++) {
        const t = i / 200 + 1e-4;
        expect(Math.abs(follow(points, Math.min(t, 10)) - audioGainAt(l, Math.min(t, 10)))).toBeLessThan(0.03);
      }
    }
  });
});

describe('effects whose speed has keyframes', () => {
  const HOLD: Easing = { type: 'hold' };
  const EASE: Easing = { type: 'bezier', p: [0.42, 0, 0.58, 1] };
  /** Where an effect stands that goes `speed` rounds a second: time × speed, as the packs reckon it. */
  const rounds = (key: string, a: Animatable) => {
    const scene = stack((t) => shape('s', t, 100, { effects: [{ id: 'e', type: 'spin', enabled: true, preset: null, params: { [key]: a, blur: num(50) } }] }));
    return (time: number) => {
      const v = get(scene, 's', time)!.effects[0]!.params[key] as number;
      return key === 'every' ? time / v : time * v;
    };
  };

  it('goes on from where it is when the speed changes', () => {
    const at = rounds('speed', keys([0, 1], [2, 3]));
    expect(at(1)).toBeCloseTo(1.5, 6);
    expect(at(2)).toBeCloseTo(4, 6);
    // Three rounds a second from here, not 3 × the time so far.
    expect(at(3)).toBeCloseTo(7, 6);
    expect(at(7)).toBeCloseTo(19, 6);
  });

  it('stands still at speed 0 and comes back at a negative one', () => {
    const at = rounds('speed', keys([1, 2], [2, 0], [4, 0], [5, -1]));
    expect(at(0.5)).toBeCloseTo(1, 6);
    expect(at(2)).toBeCloseTo(3, 6);
    expect(at(3.3)).toBeCloseTo(3, 6);
    expect(at(5)).toBeCloseTo(2.5, 6);
    expect(at(6)).toBeCloseTo(1.5, 6);
  });

  it('never jumps, whatever the easing', () => {
    for (const easing of [LINEAR, EASE, HOLD]) {
      for (const key of ['speed', 'rate', 'bpm', 'every']) {
        const at = rounds(key, keys([0.5, 2, easing], [1.5, 8, easing], [3, 1, easing]));
        let last = at(0);
        for (let t = 0.02; t < 6; t += 0.02) {
          const now = at(t);
          expect(now - last, `${key} ${t}`).toBeGreaterThan(0);
          expect(now - last, `${key} ${t}`).toBeLessThan(0.02 * 8.2);
          last = now;
        }
      }
    }
  });

  it('counts from the start of the layer when keyframes lie before it', () => {
    const at = rounds('speed', keys([-2, 1], [2, 5]));
    expect(at(0)).toBe(0);
    expect(at(1)).toBeCloseTo(3.5, 6);
  });

  it('leaves speeds without keyframes, and everything else, alone', () => {
    const scene = stack((t) => shape('s', t, 100, { effects: [{ id: 'e', type: 'spin', enabled: true, preset: null, params: { speed: num(2), blur: keys([0, 0], [2, 100]) } }] }));
    expect(get(scene, 's', 1)!.effects[0]!.params).toEqual({ speed: 2, blur: 50 });
    expect(get(scene, 's', 5)!.effects[0]!.params).toEqual({ speed: 2, blur: 100 });
  });

  it('knows every speed there is by its name', () => {
    for (const { type, params } of Object.values(EFFECTS)) {
      for (const p of params) if (/speed|per (second|minute)|a second|frequency|seconds apart/i.test(p.label)) expect(RATES[p.key], `${type}.${p.key}`).toBeDefined();
    }
  });
});

describe('speed', () => {
  it('evaluates 40 layers with 10 keyframed properties each well inside a frame', () => {
    const e: Easing = { type: 'bezier', p: [0.42, 0, 0.58, 1] };
    const animated = (a: number, b: number) =>
      keys(...Array.from({ length: 12 }, (_, i): [number, number, Easing] => [i * 0.8, i % 2 ? a : b, e]));
    const make = (i: number) => (t: ID) =>
      shape(`s${i}`, t, 100, {
        parentId: i % 4 === 3 ? `s${i - 1}` : null,
        transform: transform({
          x: animated(0, 300), y: animated(-100, 100), scaleX: animated(1, 2), scaleY: animated(1, 2),
          rotation: animated(0, 360), opacity: animated(0.2, 1),
        }),
        effects: [
          { id: 'e', type: 'glow', enabled: true, preset: null, params: { radius: animated(0, 50), intensity: animated(0, 100) } },
        ],
        fill: { type: 'solid', color: { value: '#FF0000', keyframes: [] }, color2: col('#0000FF'), angle: animated(0, 90) },
        animations: { in: { preset: 'popIn', duration: 1 }, out: null, combo: { preset: 'pulseLoop', duration: 1 } },
      });
    const scene = stack(...Array.from({ length: 40 }, (_, i) => make(i)));
    const frames = 1500;
    for (let i = 0; i < 300; i++) evaluateScene(scene, 'root', (i / 300) * 9, null);
    const t0 = performance.now();
    let drawn = 0;
    for (let i = 0; i < frames; i++) drawn += evaluateScene(scene, 'root', (i / frames) * 9, null).length;
    const perFrame = (performance.now() - t0) / frames;
    if (process.env.BENCH) console.log(`evaluateScene, 40 layers: ${perFrame.toFixed(3)} ms per frame`);
    expect(drawn).toBe(frames * 40);
    // About 0.1-0.2 ms on a desktop core; the limit leaves room for a busy CI machine.
    expect(perFrame).toBeLessThan(1.5);
  });
});
