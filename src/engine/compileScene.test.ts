import { produce } from 'immer';
import { describe, expect, it } from 'vitest';
import { compileScene } from './compileScene';
import type { Animatable, Composition, ID, Layer, LayerType, Project, Track, Transform } from './types';

const num = (value: number): Animatable => ({ value, keyframes: [] });
const transform = (): Transform => ({
  x: num(0), y: num(0), z: num(0), scaleX: num(1), scaleY: num(1), rotation: num(0), rotationX: num(0),
  rotationY: num(0), anchorX: num(0), anchorY: num(0), skewX: num(0), skewY: num(0), opacity: num(1),
});
const layer = (type: LayerType, id: ID, trackId: ID, start: number, duration: number, more: object = {}): Layer =>
  ({
    id, type, name: id, trackId, start, duration, visible: true, locked: false, colorTag: '#FFFFFF',
    transform: transform(), parentId: null, blendMode: 'normal', masks: [], matte: null, effects: [],
    animations: { in: null, out: null, combo: null }, transition: null, markers: [], ...more,
  }) as unknown as Layer;
const track = (id: ID, more: Partial<Track> = {}): Track => ({
  id, kind: 'visual', muted: false, locked: false, hidden: false, ...more,
});
const comp = (id: ID, tracks: Track[], layers: Layer[]): Composition => ({
  id, name: id, width: 1080, height: 1920, background: '#000000', tracks,
  layers: Object.fromEntries(layers.map((l) => [l.id, l])),
});
const project = (...comps: Composition[]): Project => ({
  schemaVersion: 1, id: 'p', name: 'Test', createdAt: 0, updatedAt: 0, fps: 30, rootCompId: comps[0]!.id,
  comps: Object.fromEntries(comps.map((c) => [c.id, c])), assets: {}, magnetic: true, primaryMuted: false, coverTime: 0,
});

describe('order and visibility', () => {
  it('goes by track from the bottom up, then by start', () => {
    const p = project(
      comp('root', [track('t0'), track('t1'), track('t2')], [
        layer('text', 'top', 't2', 0, 1),
        layer('image', 'b', 't0', 2, 2),
        layer('image', 'a', 't0', 0, 2),
        layer('camera', 'cam', 't1', 0, 1),
        layer('audio', 'snd', 't1', 1, 9),
        layer('null', 'nul', 't1', 0, 1),
      ]),
    );
    const c = compileScene(p).comps.root!;
    expect(c.order).toEqual(['a', 'b', 'cam', 'top']);
    expect(c.duration).toBe(10);
    // Nothing hidden: the same object, so nothing is copied twice.
    expect(c.layers).toBe(p.comps.root!.layers);
    expect(c.parents).toBe(p.comps.root!.layers);
  });

  it('drops hidden layers and tracks, but keeps them for parenting and mattes', () => {
    const p = project(
      comp('root', [track('t0'), track('t1', { hidden: true })], [
        layer('image', 'a', 't0', 0, 2),
        layer('image', 'b', 't0', 2, 2, { visible: false }),
        layer('image', 'c', 't1', 0, 2),
      ]),
    );
    const c = compileScene(p).comps.root!;
    expect(c.order).toEqual(['a']);
    expect(Object.keys(c.layers)).toEqual(['a']);
    expect(Object.keys(c.parents).sort()).toEqual(['a', 'b', 'c']);
  });

  it('carries a track lock over to its layers', () => {
    const p = project(comp('root', [track('t0', { locked: true })], [layer('image', 'a', 't0', 0, 2)]));
    expect(compileScene(p).comps.root!.layers.a!.locked).toBe(true);
    expect(p.comps.root!.layers.a!.locked).toBe(false);
  });

  it('an empty composition lasts one frame', () => {
    expect(compileScene(project(comp('root', [track('t0')], []))).duration).toBeCloseTo(1 / 30, 12);
  });
});

describe('transitions', () => {
  const withTransition = (duration: number, bStart = 2, bDuration = 3) =>
    compileScene(
      project(
        comp('root', [track('t0')], [
          layer('image', 'a', 't0', 0, 2, { transition: { type: 'dissolve', duration } }),
          layer('image', 'b', 't0', bStart, bDuration),
        ]),
      ),
    ).comps.root!.ranges;

  it('widen both clips by half', () => {
    expect(withTransition(1)).toEqual({ a: { start: 0, end: 2.5 }, b: { start: 1.5, end: 5 } });
  });
  it('are no longer than the shorter clip', () => {
    expect(withTransition(9, 2, 0.4)).toEqual({ a: { start: 0, end: 2.2 }, b: { start: 1.8, end: 2.4 } });
  });
  it('need the clips to touch', () => {
    expect(withTransition(1, 2.5)).toEqual({ a: { start: 0, end: 2 }, b: { start: 2.5, end: 5.5 } });
  });
  it('do nothing on the last clip or next to a hidden one', () => {
    const p = project(
      comp('root', [track('t0')], [
        layer('image', 'a', 't0', 0, 2, { transition: { type: 'dissolve', duration: 1 } }),
        layer('image', 'b', 't0', 2, 2, { visible: false, transition: { type: 'dissolve', duration: 1 } }),
      ]),
    );
    expect(compileScene(p).comps.root!.ranges).toEqual({ a: { start: 0, end: 2 }, b: { start: 2, end: 4 } });
  });
});

describe('reuse', () => {
  const base = project(
    comp('root', [track('t0', { locked: true })], [layer('group', 'g', 't0', 0, 2, { compId: 'inner', compOffset: 0 })]),
    comp('inner', [track('i0')], [layer('image', 'x', 'i0', 0, 2)]),
  );

  it('keeps unchanged compositions by reference', () => {
    const before = compileScene(base);
    const after = compileScene(
      produce(base, (d) => {
        d.comps.root!.layers.g!.start = 1;
      }),
    );
    expect(after).not.toBe(before);
    expect(after.comps.inner).toBe(before.comps.inner);
    expect(after.comps.root).not.toBe(before.comps.root);
  });

  it('returns the same scene when nothing visible changed', () => {
    const before = compileScene(base);
    expect(compileScene(base)).toBe(before);
    expect(
      compileScene(
        produce(base, (d) => {
          d.name = 'Renamed';
          d.comps.root!.name = 'Renamed too';
          d.coverTime = 1;
        }),
      ),
    ).toBe(before);
  });

  it('reacts to tracks, size, background and fps', () => {
    const before = compileScene(base).comps.root!;
    const change = (f: (d: Project) => void) => compileScene(produce(base, f)).comps.root!;
    expect(change((d) => void (d.comps.root!.tracks[0]!.hidden = true)).order).toEqual([]);
    expect(change((d) => void (d.comps.root!.width = 720)).width).toBe(720);
    expect(change((d) => void (d.comps.root!.background = '#FFFFFF')).background).toBe('#FFFFFF');
    expect(change((d) => void (d.fps = 60))).not.toBe(before);
  });

  it('keeps locked copies stable while other layers change', () => {
    const before = compileScene(base).comps.root!.layers.g;
    const after = compileScene(
      produce(base, (d) => {
        d.comps.root!.layers.n = { ...d.comps.root!.layers.g!, id: 'n', start: 5 };
      }),
    ).comps.root!.layers.g;
    expect(after).toBe(before);
  });
});

it('leaves out a group that contains itself', () => {
  const p = project(
    comp('root', [track('t0')], [layer('group', 'g', 't0', 0, 2, { compId: 'inner', compOffset: 0 })]),
    comp('inner', [track('i0')], [
      layer('image', 'x', 'i0', 0, 2),
      layer('group', 'loop', 'i0', 2, 2, { compId: 'inner', compOffset: 0 }),
      layer('group', 'back', 'i0', 4, 2, { compId: 'root', compOffset: 0 }),
    ]),
  );
  const scene = compileScene(p);
  expect(scene.comps.root!.order).toEqual(['g']);
  expect(scene.comps.inner!.order).toEqual(['x']);
});

it('is plain JSON', () => {
  const p = project(comp('root', [track('t0')], [layer('image', 'a', 't0', 0, 2)]));
  const scene = compileScene(p);
  expect(JSON.parse(JSON.stringify(scene))).toEqual(scene);
});
