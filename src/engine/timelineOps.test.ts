import { describe, expect, it } from 'vitest';

import { applyEasing } from './bezierMath';
import {
  anim,
  cloneJson,
  createDemoProject,
  createShapeLayer,
  createSpecialLayer,
  createTextLayer,
} from './factories';
import { sampleNumber } from './interpolation';
import { effectPath, getAnimatable, layerKeyframeTimes, maskPath } from './propertyPath';
import { layerEnd, layerStack, layersOnTrack, trackOf } from './selectors';
import * as ops from './timelineOps';
import { F, FPS, addMedia, difference, get, getAs, look, primaryOf, problems, project, rootOf, spans } from './testKit';
import { SPEED_CURVE_PRESETS } from './timeMap';
import type { StylePart } from './storeTypes';
import type { Easing, ID, Layer, Project, Speed } from './types';

const text = (p: Project, start: number, duration: number, trackId?: ID) =>
  ops.addLayer(p, p.rootCompId, createTextLayer(), { start, duration, trackId });
const shape = (p: Project, start: number, duration: number, trackId?: ID) =>
  ops.addLayer(p, p.rootCompId, createShapeLayer('rectangle'), { start, duration, trackId });
const root = (p: Project) => p.rootCompId;
const names = (p: Project) => layerStack(rootOf(p)).map((r) => r.layer.id);
const ok = (p: Project) => expect(problems(p)).toEqual([]);

/** Three storyline clips A 0-4, B 4-6, C 6-9 with an overlay in each. */
function story() {
  const p = project();
  const a = addMedia(p, 'v10', { target: 'primary', duration: 4 });
  const b = addMedia(p, 'v10', { target: 'primary', duration: 2 });
  const c = addMedia(p, 'img', { target: 'primary', duration: 3 });
  const oa = text(p, 1, 1);
  const ob = text(p, 4.5, 1);
  const oc = text(p, 7, 1);
  const late = text(p, 12, 1);
  return { p, a, b, c, oa, ob, oc, late };
}
const starts = (p: Project, ...ids: ID[]) => ids.map((id) => Math.round(get(p, id).start * 1000) / 1000);

describe('keyframes that belong together', () => {
  const at = (p: Project, id: ID, key: 'x' | 'y' | 'z' | 'anchorX', t: number) => sampleNumber(get(p, id).transform[key], t);
  const set = (p: Project, id: ID, values: Record<string, number>, t: number) => ops.setProperties(p, root(p), id, values, t);

  it('gives an animated Y a keyframe where X gets one, without changing its motion', () => {
    const p = project();
    const id = shape(p, 0, 4);
    set(p, id, { 'transform.y': 0 }, 0);
    ops.toggleKeyframe(p, root(p), id, ['transform.x', 'transform.y'], 0);
    set(p, id, { 'transform.x': 0, 'transform.y': 100 }, 2);
    ops.setSegmentEasing(p, root(p), id, ['transform.x', 'transform.y'], 1, { type: 'bezier', p: [0.6, 0, 0.2, 1] });
    const before = [0.3, 0.8, 1.2, 1.7].map((t) => at(p, id, 'y', t));
    set(p, id, { 'transform.x': 50 }, 1);
    const { x, y, z } = get(p, id).transform;
    expect(x.keyframes.map((k) => k.time)).toEqual([0, 1, 2]);
    expect(y.keyframes.map((k) => k.time)).toEqual([0, 1, 2]);
    expect(z.keyframes).toEqual([]);
    [0.3, 0.8, 1.2, 1.7].forEach((t, i) => expect(at(p, id, 'y', t)).toBeCloseTo(before[i]!, 1));
    ok(p);
  });

  it('does the same for the place and the size of a mask', () => {
    const p = project();
    const id = shape(p, 0, 4);
    const mask = ops.addMask(p, root(p), id, 'rectangle');
    const path = (key: string) => maskPath(mask, key);
    ops.toggleKeyframe(p, root(p), id, ['x', 'y', 'width', 'feather'].map(path), 0);
    set(p, id, { [path('x')]: 40 }, 1);
    const times = (key: string) => getAnimatable(get(p, id), path(key))!.keyframes.map((k) => k.time);
    expect([times('x'), times('y'), times('width'), times('feather')]).toEqual([[0, 1], [0, 1], [0], [0]]);
  });

  it('moves the whole path along with a pivot that has no keyframes', () => {
    const p = project();
    const id = shape(p, 0, 4);
    ops.toggleKeyframe(p, root(p), id, ['transform.x', 'transform.y'], 0);
    set(p, id, { 'transform.x': 300, 'transform.y': 0 }, 2);
    set(p, id, { 'transform.anchorX': 40, 'transform.anchorY': 0, 'transform.x': 190, 'transform.y': 0 }, 1);
    const { x, anchorX } = get(p, id).transform;
    expect(anchorX.value).toBe(40);
    expect(x.keyframes.map((k) => [k.time, k.value])).toEqual([[0, 40], [2, 340]]);
  });

  it('keeps the picture in place at every keyframe of an animated pivot', () => {
    const p = project();
    const id = shape(p, 0, 4);
    ops.toggleKeyframe(p, root(p), id, ['transform.anchorX', 'transform.anchorY'], 0);
    set(p, id, { 'transform.anchorX': 80, 'transform.anchorY': 0, 'transform.x': 80, 'transform.y': 0 }, 2);
    for (const t of [0, 0.7, 2, 3]) expect(at(p, id, 'x', t) - at(p, id, 'anchorX', t)).toBeCloseTo(0);
  });
});

describe('adding layers', () => {
  it('appends to the storyline, else makes a track on top', () => {
    const { p, a, b, c, oa, ob } = story();
    expect(primaryOf(p).map((l) => l.id)).toEqual([a, b, c]);
    expect(spans(primaryOf(p))).toEqual([[0, 4], [4, 6], [6, 9]]);
    expect(get(p, oa).trackId).not.toBe(get(p, ob).trackId);
    ok(p);
  });

  it('inserts at the nearest cut and pushes later clips with their overlays', () => {
    const { p, a, b, c, oa, ob, oc, late } = story();
    const n = addMedia(p, 'img', { target: 'primary', start: 3.4, duration: 1 });
    expect(primaryOf(p).map((l) => l.id)).toEqual([a, n, b, c]);
    expect(starts(p, oa, ob, oc, late)).toEqual([1, 5.5, 8, 12]);
    ok(p);
  });

  it('uses a given track only if the spot is free', () => {
    const p = project();
    const t1 = text(p, 0, 2);
    const lane = get(p, t1).trackId;
    expect(get(p, text(p, 2, 2, lane)).trackId).toBe(lane);
    expect(get(p, text(p, 3, 2, lane)).trackId).not.toBe(lane);
    ok(p);
  });

  it('keeps audio on audio tracks and shares lanes', () => {
    const p = project();
    const m = addMedia(p, 'a20', { start: 0, duration: 5 });
    const n = addMedia(p, 'a20', { start: 6, duration: 5 });
    const o = addMedia(p, 'a20', { start: 8, duration: 5, target: 'primary' });
    expect(get(p, m).trackId).toBe(get(p, n).trackId);
    expect(get(p, o).trackId).not.toBe(get(p, n).trackId);
    expect(rootOf(p).tracks.map((t) => t.kind)).toEqual(['primary', 'audio', 'audio']);
    const sound = addMedia(p, 'v10', { target: 'audio' });
    expect(get(p, sound).type).toBe('audio');
    ok(p);
  });

  it('cannot be longer than the media', () => {
    const p = project();
    expect(get(p, addMedia(p, 'v4', { duration: 9 })).duration).toBe(4);
    ok(p);
  });
});

describe('magnetic storyline', () => {
  it('closes the gap on removal; overlays follow their clip, those of the removed clip stay', () => {
    const { p, a, b, c, oa, ob, oc, late } = story();
    ops.removeLayers(p, root(p), [b]);
    expect(spans(primaryOf(p))).toEqual([[0, 4], [4, 7]]);
    expect(starts(p, oa, ob, oc, late)).toEqual([1, 4.5, 5, 12]);
    ok(p);
    ops.removeLayers(p, root(p), [a, c]);
    expect(primaryOf(p)).toEqual([]);
    ok(p);
  });

  it('trims the start in place', () => {
    const { p, a, oa, ob, oc } = story();
    ops.trimLayer(p, root(p), a, 'start', 1);
    const layer = getAs(p, a, 'video');
    expect([layer.start, layer.duration, layer.sourceIn, layer.sourceOut]).toEqual([0, 3, 1, 4]);
    expect(starts(p, oa, ob, oc)).toEqual([1, 3.5, 6]);
    // And back out again, before 0 because the clip keeps its place.
    ops.trimLayer(p, root(p), a, 'start', -5);
    expect(getAs(p, a, 'video').sourceIn).toBe(0);
    expect(spans(primaryOf(p))).toEqual([[0, 4], [4, 6], [6, 9]]);
    expect(starts(p, oa, ob, oc)).toEqual([1, 4.5, 7]);
    ok(p);
  });

  it('trims the end and stops at the end of the media', () => {
    const { p, a, ob } = story();
    ops.trimLayer(p, root(p), a, 'end', 6);
    expect(spans(primaryOf(p))).toEqual([[0, 6], [6, 8], [8, 11]]);
    expect(starts(p, ob)).toEqual([6.5]);
    ops.trimLayer(p, root(p), a, 'end', 60);
    expect(get(p, a).duration).toBe(10);
    ops.trimLayer(p, root(p), a, 'end', -3);
    expect(get(p, a).duration).toBeCloseTo(F, 9);
    ok(p);
  });

  it('reorders past the middle of a neighbour and moves attached overlays along', () => {
    const { p, a, b, c, oa, ob, oc } = story();
    ops.moveLayer(p, root(p), a, 0.9);
    expect(primaryOf(p).map((l) => l.id)).toEqual([a, b, c]);
    ops.moveLayer(p, root(p), a, 1.1);
    expect(primaryOf(p).map((l) => l.id)).toEqual([b, a, c]);
    expect(starts(p, oa, ob, oc)).toEqual([3, 0.5, 7]);
    ops.moveLayer(p, root(p), c, 0);
    expect(primaryOf(p).map((l) => l.id)).toEqual([c, b, a]);
    ok(p);
  });

  it('gives an overlay another track when following makes it collide', () => {
    const p = project();
    const a = addMedia(p, 'img', { target: 'primary', duration: 3 });
    addMedia(p, 'img', { target: 'primary', duration: 3 });
    const stays = text(p, 1, 2);
    const follows = text(p, 3.5, 2, get(p, stays).trackId);
    expect(get(p, follows).trackId).toBe(get(p, stays).trackId);
    ops.removeLayers(p, root(p), [a]);
    expect(starts(p, stays, follows)).toEqual([1, 0.5]);
    expect(get(p, follows).trackId).not.toBe(get(p, stays).trackId);
    ok(p);
  });

  it('changing speed ripples', () => {
    const { p, a, oa, ob, oc } = story();
    ops.setSpeed(p, root(p), a, { mode: 'constant', rate: 2 });
    expect(spans(primaryOf(p))).toEqual([[0, 2], [2, 4], [4, 7]]);
    expect(starts(p, oa, ob, oc)).toEqual([1, 2.5, 5]);
    ok(p);
  });

  it('packs when turned on, leaves things alone when turned off', () => {
    const { p, b, ob } = story();
    ops.setMagnetic(p, false);
    ops.moveLayer(p, root(p), b, 20);
    expect(starts(p, ob)).toEqual([4.5]);
    expect(spans(primaryOf(p))).toEqual([[0, 4], [6, 9], [20, 22]]);
    ok(p);
    ops.setMagnetic(p, true);
    expect(spans(primaryOf(p))).toEqual([[0, 4], [4, 7], [7, 9]]);
    ok(p);
  });

  it('takes a clip out when it is dropped on another track, and in again', () => {
    const { p, b, oa } = story();
    ops.moveLayer(p, root(p), b, 8, get(p, oa).trackId);
    expect(spans(primaryOf(p))).toEqual([[0, 4], [4, 7]]);
    expect(starts(p, b)).toEqual([8]);
    ok(p);
    ops.moveLayer(p, root(p), b, 0.2, primaryOf(p)[0]?.trackId);
    expect(primaryOf(p)[0]?.id).toBe(b);
    ok(p);
  });
});

describe('placement without magnetic', () => {
  it('ripple delete closes up any track', () => {
    const { p, a } = story();
    ops.setMagnetic(p, false);
    ops.removeLayers(p, root(p), [a]);
    expect(spans(primaryOf(p))).toEqual([[4, 6], [6, 9]]);
    const t1 = text(p, 20, 1);
    const lane = get(p, t1).trackId;
    const t2 = text(p, 21, 2, lane);
    const t3 = text(p, 30, 2, lane);
    ops.removeLayers(p, root(p), [t1], true);
    expect(starts(p, t2, t3)).toEqual([20, 29]);
    ok(p);
  });

  it('finds the nearest gap the clip touches', () => {
    const clips = [{ start: 2, duration: 2 }, { start: 5, duration: 5 }];
    expect(ops.findSlot(clips, 0, 2)).toBe(0);
    expect(ops.findSlot(clips, 0.5, 2)).toBe(0);
    expect(ops.findSlot(clips, 3.8, 1)).toBe(4);
    expect(ops.findSlot(clips, 4.5, 1)).toBe(4);
    expect(ops.findSlot(clips, 3.5, 2)).toBe(null);
    expect(ops.findSlot(clips, 6, 1)).toBe(null);
    expect(ops.findSlot(clips, 9.5, 3)).toBe(10);
    expect(ops.findSlot([], 7, 3)).toBe(7);
  });

  it('a clip that does not fit gets its own track right above', () => {
    const p = project();
    const low = text(p, 0, 6);
    const high = shape(p, 0, 6);
    const moving = text(p, 10, 2, get(p, low).trackId);
    expect(get(p, moving).trackId).toBe(get(p, low).trackId);
    ops.moveLayer(p, root(p), moving, 2);
    const order = rootOf(p).tracks.map((t) => t.id);
    expect(order.indexOf(get(p, moving).trackId)).toBe(order.indexOf(get(p, low).trackId) + 1);
    expect(order.indexOf(get(p, high).trackId)).toBe(order.indexOf(get(p, low).trackId) + 2);
    expect(starts(p, moving)).toEqual([2]);
    ok(p);
  });

  it('trimming stops at neighbours', () => {
    const p = project();
    const a = text(p, 0, 2);
    const lane = get(p, a).trackId;
    const b = text(p, 3, 2, lane);
    ops.trimLayer(p, root(p), a, 'end', 9);
    expect(get(p, a).duration).toBe(3);
    ops.trimLayer(p, root(p), a, 'end', 2);
    ops.trimLayer(p, root(p), b, 'start', 0);
    expect(spans([get(p, b)])).toEqual([[2, 5]]);
    ok(p);
  });

  it('refuses kinds that do not belong and drops empty tracks', () => {
    const p = project();
    const m = addMedia(p, 'a20', { duration: 3 });
    const t = text(p, 0, 3);
    ops.moveLayer(p, root(p), m, 1, get(p, t).trackId);
    expect(trackOf(rootOf(p), get(p, m))?.kind).toBe('audio');
    ops.moveLayer(p, root(p), t, 1, get(p, m).trackId);
    expect(trackOf(rootOf(p), get(p, t))?.kind).toBe('visual');
    ops.removeLayers(p, root(p), [m, t]);
    expect(rootOf(p).tracks).toHaveLength(1);
    const cam = ops.addLayer(p, root(p), createSpecialLayer('camera'), {});
    ops.moveLayer(p, root(p), cam, 0, rootOf(p).tracks[0]?.id);
    expect(trackOf(rootOf(p), get(p, cam))?.kind).toBe('visual');
    ok(p);
  });

  it('slowing a clip down never overlaps: it pushes on the storyline and changes track elsewhere', () => {
    const p = project();
    ops.setMagnetic(p, false);
    const a = addMedia(p, 'v4');
    const b = addMedia(p, 'v4');
    ops.setSpeed(p, root(p), a, { mode: 'constant', rate: 0.5 });
    expect(spans([get(p, a), get(p, b)])).toEqual([[0, 8], [8, 12]]);
    const c = addMedia(p, 'v4', { start: 0 });
    const d = text(p, 5, 1, get(p, c).trackId);
    ops.setSpeed(p, root(p), c, { mode: 'constant', rate: 0.5 });
    expect(get(p, c).trackId).not.toBe(get(p, d).trackId);
    expect(starts(p, c, d)).toEqual([0, 5]);
    ok(p);
  });
});

const EASINGS: Easing[] = [
  { type: 'linear' },
  { type: 'hold' },
  { type: 'bezier', p: [0.7, 0, 0.84, 0] },
  { type: 'bezier', p: [0.34, 1.56, 0.64, 1] },
  { type: 'bezier', p: [0.68, -0.6, 0.32, 1.6] },
  { type: 'elastic', mode: 'out', amplitude: 1, period: 0.3 },
  { type: 'elastic', mode: 'in', amplitude: 1, period: 0.3 },
  { type: 'bounce', mode: 'out', bounces: 3, decay: 0.25 },
  { type: 'steps', count: 6 },
];
const SPEEDS: { name: string; speed: Speed }[] = [
  { name: '1x', speed: { mode: 'constant', rate: 1 } },
  { name: '2.5x', speed: { mode: 'constant', rate: 2.5 } },
  ...SPEED_CURVE_PRESETS.map((s) => ({
    name: s.id,
    speed: { mode: 'curve', preset: s.id, points: cloneJson(s.points) } as Speed,
  })),
];

describe('splitting', () => {
  for (const easing of EASINGS) {
    it(`leaves the motion as it was: ${easing.type} ${JSON.stringify(easing).slice(0, 60)}`, () => {
      for (const at of [1.2, 1.5, 2, 2.4333, 2.9]) {
        const p = project();
        const id = shape(p, 1, 3);
        const layer = getAs(p, id, 'shape');
        layer.transform.x.keyframes = [
          { id: 'k1', time: 0.1, value: 0, easing },
          { id: 'k2', time: 1.9, value: 1000, easing: { type: 'linear' } },
          { id: 'k3', time: 2.5, value: 400, easing: { type: 'linear' } },
        ];
        layer.fill.color.keyframes = [
          { id: 'c1', time: 0.5, value: '#FF0000', easing: { type: 'linear' } },
          { id: 'c2', time: 2, value: '#0000FF', easing: { type: 'linear' } },
        ];
        const x = (time: number) => {
          const l = Object.values(rootOf(p).layers).find((c) => time >= c.start - 1e-9 && time < layerEnd(c) - 1e-9);
          return l ? sampleNumber(l.transform.x, time - l.start) : NaN;
        };
        const times = Array.from({ length: 89 }, (_, i) => 1 + i * F);
        const before = times.map(x);
        const right = ops.splitLayer(p, root(p), id, at);
        expect(right).not.toBeNull();
        times.forEach((t, i) => expect(Math.abs(x(t) - (before[i] as number)), `${at} at ${t}`).toBeLessThan(25));
        if (easing.type !== 'elastic' && easing.type !== 'bounce') {
          times.forEach((t, i) => expect(Math.abs(x(t) - (before[i] as number)), `${at} at ${t}`).toBeLessThan(15.1));
        }
        ok(p);
      }
    });
  }

  it('keeps every jump of a stepped move on its frame, wherever the cut is', () => {
    for (const count of [2, 5, 9, 27, 60]) {
      for (let cut = 4; cut < 80; cut += 3) {
        const p = project();
        const id = shape(p, 0, 3);
        get(p, id).transform.x.keyframes = [
          { id: 'k1', time: 3 * F, value: 0, easing: { type: 'steps', count } },
          { id: 'k2', time: 57 * F, value: 1000, easing: { type: 'linear' } },
        ];
        const x = (i: number) => {
          const l = Object.values(rootOf(p).layers).find((c) => i * F >= c.start - 1e-9 && i * F < layerEnd(c) - 1e-9);
          return l ? sampleNumber(l.transform.x, i * F - l.start) : NaN;
        };
        const before = Array.from({ length: 89 }, (_, i) => x(i));
        ops.splitLayer(p, root(p), id, cut * F);
        ok(p);
        // A jump may come one frame early or late where a wait shorter than a frame was left out.
        for (let i = 1; i < 88; i++) {
          const name = `${count} steps, cut ${cut}, frame ${i}`;
          expect(x(i), name).toBeGreaterThan((before[i - 1] as number) - 1e-6);
          expect(x(i), name).toBeLessThan((before[i + 1] as number) + 1e-6);
        }
        for (const l of Object.values(rootOf(p).layers)) {
          const times = l.transform.x.keyframes.map((k) => k.time);
          for (let i = 1; i < times.length; i++) expect((times[i] as number) - (times[i - 1] as number)).toBeGreaterThan(0.5 * F);
        }
      }
    }
  });

  it('is exact for linear, hold and ordinary beziers', () => {
    const p = project();
    const id = shape(p, 0, 3);
    get(p, id).transform.rotation.keyframes = [
      { id: 'k1', time: 0, value: 0, easing: { type: 'bezier', p: [0.42, 0, 0.58, 1] } },
      { id: 'k2', time: 2.7, value: 90, easing: { type: 'linear' } },
    ];
    const before = Array.from({ length: 89 }, (_, i) => look(p, i * F));
    ops.splitLayer(p, root(p), id, 1);
    expect(get(p, id).transform.rotation.keyframes).toHaveLength(2);
    expect(Math.max(...before.map((b, i) => difference(b, look(p, i * F))))).toBeLessThan(1e-6);
  });

  for (const { name, speed } of SPEEDS) {
    for (const reversed of [false, true]) {
      it(`shows the same source frames: ${name}${reversed ? ' reversed' : ''}`, () => {
        const p = project();
        const id = addMedia(p, 'v10');
        ops.trimLayer(p, root(p), id, 'start', 1);
        ops.trimLayer(p, root(p), id, 'end', 7);
        ops.setSpeed(p, root(p), id, speed);
        ops.setReversed(p, root(p), id, reversed);
        const total = get(p, id).duration;
        const frames = Math.floor(total * FPS - 0.5);
        const source = (i: number) => look(p, i * F)[0]?.sourceTime ?? NaN;
        const before = Array.from({ length: frames }, (_, i) => source(i));
        const first = ops.splitLayer(p, root(p), id, Math.floor(frames * 0.35) * F);
        const second = ops.splitLayer(p, root(p), first as ID, Math.floor(frames * 0.7) * F);
        expect(second).not.toBeNull();
        expect(primaryOf(p).reduce((sum, l) => sum + l.duration, 0)).toBeCloseTo(total, 6);
        // The evaluator keeps 1/120 s away from a clip's end, which is where a reversed half begins.
        const tolerance = speed.mode === 'curve' ? 0.03 : reversed ? 0.0084 : 1e-6;
        before.forEach((s, i) => expect(Math.abs(source(i) - s), `frame ${i}`).toBeLessThan(tolerance));
        ok(p);
      });
    }
  }

  it('deals out fades, animations, markers, transition and dependants', () => {
    const p = project();
    const id = addMedia(p, 'v10', { target: 'primary', duration: 6 });
    addMedia(p, 'img');
    const child = text(p, 4, 1);
    ops.setParent(p, root(p), child, id);
    ops.updateLayer(p, root(p), id, { fadeIn: 1, fadeOut: 0.5 });
    ops.setClipAnimation(p, root(p), id, 'in', { preset: 'fadeIn', duration: 0.5 });
    ops.setClipAnimation(p, root(p), id, 'out', { preset: 'fadeOut', duration: 0.5 });
    ops.setTransition(p, root(p), id, { type: 'dissolve', duration: 1 });
    ops.applyBeatMarkers(p, root(p), id, 'all');
    const fx = ops.addEffect(p, root(p), id, 'glow');
    const right = ops.splitLayer(p, root(p), id, 2) as ID;
    const [l, r] = [getAs(p, id, 'video'), getAs(p, right, 'video')];
    expect([l.fadeIn, l.fadeOut, r.fadeIn, r.fadeOut]).toEqual([1, 0, 0, 0.5]);
    expect([l.animations.in?.preset, l.animations.out, r.animations.in, r.animations.out?.preset]).toEqual(['fadeIn', null, null, 'fadeOut']);
    expect([l.transition, r.transition?.type]).toEqual([null, 'dissolve']);
    expect(l.markers).toEqual([0.5, 1, 1.5]);
    expect(r.markers).toEqual([0, 0.5, 1, 1.5, 2]);
    expect(r.effects[0]?.id).not.toBe(fx);
    expect(get(p, child).parentId).toBe(right);
    ok(p);
  });

  it('gives each half of a group its own contents', () => {
    const p = project();
    const g = ops.groupLayers(p, root(p), [text(p, 0, 4), shape(p, 1, 4)]) as ID;
    const right = ops.splitLayer(p, root(p), g, 2) as ID;
    expect(getAs(p, right, 'group').compOffset).toBe(2);
    expect(getAs(p, right, 'group').compId).not.toBe(getAs(p, g, 'group').compId);
    ok(p);
  });

  it('refuses the edges', () => {
    const p = project();
    const id = text(p, 1, 2);
    for (const t of [0, 1, 3, 4]) expect(ops.splitLayer(p, root(p), id, t)).toBeNull();
    expect(ops.splitLayer(p, root(p), id, 1 + F)).not.toBeNull();
  });
});

describe('trimming', () => {
  it('keeps the picture under the rest of the clip', () => {
    for (const { speed } of SPEEDS) {
      for (const reversed of [false, true]) {
        const p = project();
        ops.setMagnetic(p, false);
        const id = addMedia(p, 'v10', { start: 50 });
        ops.setSpeed(p, root(p), id, speed);
        ops.setReversed(p, root(p), id, reversed);
        ops.toggleKeyframe(p, root(p), id, ['transform.x'], 50);
        ops.setProperties(p, root(p), id, { 'transform.x': 500 }, 51.5);
        const total = get(p, id).duration;
        const t0 = 50 + Math.floor(total * 0.3 * FPS) * F;
        const t1 = 50 + Math.floor(total * 0.8 * FPS) * F;
        const times = Array.from({ length: 12 }, (_, i) => t0 + ((t1 - t0) * (i + 0.2)) / 12);
        const before = times.map((t) => look(p, t));
        ops.trimLayer(p, root(p), id, 'start', t0);
        ops.trimLayer(p, root(p), id, 'end', t1);
        expect(spans([get(p, id)])[0]?.[0]).toBeCloseTo(t0, 3);
        expect(get(p, id).duration).toBeCloseTo(t1 - t0, 6);
        times.forEach((t, i) => expect(difference(before[i], look(p, t))).toBeLessThan(0.03));
        ok(p);
        // Out again as far as it goes: all the media is back.
        ops.trimLayer(p, root(p), id, 'start', 0);
        ops.trimLayer(p, root(p), id, 'end', 500);
        const layer = getAs(p, id, 'video');
        expect(layer.sourceIn).toBeLessThan(0.4);
        expect(layer.sourceOut).toBeGreaterThan(9.6);
        ok(p);
      }
    }
  });

  it('moves keyframes and markers with the picture, and does not lose keyframes', () => {
    const p = project();
    const id = text(p, 2, 4);
    ops.toggleKeyframe(p, root(p), id, ['transform.x'], 2);
    ops.setProperties(p, root(p), id, { 'transform.x': 300 }, 5);
    ops.toggleMarker(p, root(p), id, 4);
    const before = look(p, 4.5);
    ops.trimLayer(p, root(p), id, 'start', 3);
    expect(get(p, id).markers).toEqual([1]);
    expect(get(p, id).transform.x.keyframes.map((k) => k.time)).toEqual([-1, 2]);
    expect(layerKeyframeTimes(get(p, id))).toEqual([2]);
    expect(difference(before, look(p, 4.5))).toBeLessThan(1e-9);
    ops.trimLayer(p, root(p), id, 'start', 2);
    expect(get(p, id).transform.x.keyframes.map((k) => k.time)).toEqual([0, 3]);
  });

  it('a group can not start before its contents', () => {
    const p = project();
    const g = ops.groupLayers(p, root(p), [text(p, 3, 4)]) as ID;
    ops.trimLayer(p, root(p), g, 'start', 1);
    expect(starts(p, g)).toEqual([3]);
    ops.trimLayer(p, root(p), g, 'start', 4);
    expect(getAs(p, g, 'group').compOffset).toBe(1);
    ops.trimLayer(p, root(p), g, 'start', 3.5);
    expect(getAs(p, g, 'group').compOffset).toBe(0.5);
    ok(p);
  });
});

describe('speed and direction', () => {
  it('thins out a keyframe on every frame when speeding up, and keeps the motion', () => {
    for (const rate of [1.5, 2, 3, 4, 8]) {
      const p = project();
      const id = addMedia(p, 'v10', { target: 'primary', duration: 4 });
      ops.toggleKeyframe(p, root(p), id, ['transform.x'], 0);
      for (let i = 1; i <= 30; i += 1) ops.setProperties(p, root(p), id, { 'transform.x': i * 10 }, i * F);
      ops.setSpeed(p, root(p), id, { mode: 'constant', rate });
      const x = getAnimatable(get(p, id), 'transform.x')!;
      const times = x.keyframes.map((k) => k.time);
      times.slice(1).forEach((t, i) => expect(t - times[i]!).toBeGreaterThanOrEqual(0.5 * F - 1e-9));
      expect(times.length).toBeGreaterThan(30 / rate / 2);
      expect(x.keyframes.at(-1)!.value).toBe(300);
      for (let t = 1 / rate; t > 0; t -= 0.01) expect(Math.abs(Number(sampleNumber(x as never, t)) - t * rate * 300)).toBeLessThan(10 * rate);
    }
  });

  it('rescales keyframes and markers and comes back to where it was', () => {
    const p = project();
    const id = addMedia(p, 'v10', { target: 'primary', duration: 5 });
    ops.toggleKeyframe(p, root(p), id, ['transform.x'], 1);
    ops.setProperties(p, root(p), id, { 'transform.x': 10 }, 4);
    ops.applyBeatMarkers(p, root(p), id, 'all');
    const before = cloneJson(get(p, id));
    ops.setSpeed(p, root(p), id, { mode: 'constant', rate: 3 });
    expect(get(p, id).duration).toBeCloseTo(5 / 3, 9);
    expect(get(p, id).transform.x.keyframes[1]?.time).toBeCloseTo(4 / 3, 9);
    expect(get(p, id).markers[0]).toBeCloseTo(0.5 / 3, 9);
    ops.setSpeed(p, root(p), id, { mode: 'constant', rate: 1 });
    expect(difference(before, get(p, id))).toBeLessThan(1e-9);
    ok(p);
  });

  it('keeps beat markers on the beat in reverse and on a curve', () => {
    const p = project();
    const id = addMedia(p, 'v10', { target: 'primary', duration: 5 });
    ops.applyBeatMarkers(p, root(p), id, 'half');
    ops.setSpeed(p, root(p), id, SPEEDS[3]?.speed as Speed);
    ops.setReversed(p, root(p), id, true);
    const layer = getAs(p, id, 'video');
    const beats = layer.markers.map((m) => look(p, layer.start + m)[0]?.sourceTime as number).sort((a, b) => a - b);
    [0.5, 1.5, 2.5, 3.5].forEach((b, i) => expect(beats[i]).toBeCloseTo(b, 4));
    ok(p);
  });

  it('never gets shorter than a frame', () => {
    const p = project();
    const id = addMedia(p, 'v10', { target: 'primary', duration: 0.1 });
    ops.setSpeed(p, root(p), id, { mode: 'constant', rate: 100 });
    expect(get(p, id).duration).toBeCloseTo(F, 9);
    ok(p);
  });
});

describe('media edits', () => {
  it('names a replaced clip after its new file, unless the user named it', () => {
    const { p, a, b } = story();
    ops.updateLayer(p, root(p), b, { name: 'Opening shot' });
    const [copy] = ops.duplicateLayers(p, root(p), [a]);
    for (const id of [a, b, copy!]) ops.replaceMedia(p, root(p), id, 'img');
    const file = p.assets.img!.name;
    expect([a, b, copy!].map((id) => get(p, id).name)).toEqual([file, 'Opening shot', file]);
  });

  it('freeze frame: the still looks like the clip at that moment and pushes the rest', () => {
    const { p, a, b, oa, ob } = story();
    ops.toggleKeyframe(p, root(p), a, ['transform.scaleX', 'transform.opacity'], 0);
    ops.setProperties(p, root(p), a, { 'transform.scaleX': 3, 'transform.opacity': 0 }, 4);
    const text2 = text(p, 2.5, 0.5);
    const before = look(p, 2)[0];
    const still = ops.insertFreezeFrame(p, root(p), a, 2, 'img', 1.5) as ID;
    expect(primaryOf(p).map((l) => l.type)).toEqual(['video', 'image', 'video', 'video', 'image']);
    expect(spans(primaryOf(p)).slice(0, 4)).toEqual([[0, 2], [2, 3.5], [3.5, 5.5], [5.5, 7.5]]);
    expect(difference(before?.matrix, look(p, 3)[0]?.matrix)).toBeLessThan(1e-9);
    expect(get(p, still).transform.opacity.value).toBeCloseTo(0.5, 9);
    expect(starts(p, oa, ob, text2)).toEqual([1, 6, 4]);
    expect(get(p, b).start).toBeCloseTo(5.5, 9);
    ok(p);
    // At the very start it goes in front.
    ops.insertFreezeFrame(p, root(p), a, 0, 'img', 1);
    expect(primaryOf(p)[1]?.id).toBe(a);
    ok(p);
  });

  it('freeze frame on another track pushes only what is in the way', () => {
    const p = project();
    const v = addMedia(p, 'v4', { start: 1 });
    const lane = get(p, v).trackId;
    const near = text(p, 6, 1, lane);
    const far = text(p, 20, 1, lane);
    ops.insertFreezeFrame(p, root(p), v, 3, 'img', 2);
    expect(spans(layersOnTrack(rootOf(p), lane))).toEqual([[1, 3], [3, 5], [5, 7], [7, 8], [20, 21]]);
    expect(starts(p, near, far)).toEqual([7, 20]);
    ok(p);
  });

  it('extracts audio in sync', () => {
    const { p, b, c } = story();
    ops.setSpeed(p, root(p), b, { mode: 'constant', rate: 2 });
    const id = ops.extractAudio(p, root(p), b) as ID;
    const audio = getAs(p, id, 'audio');
    expect([audio.start, audio.duration, audio.sourceOut]).toEqual([4, 1, 2]);
    expect(getAs(p, b, 'video').muted).toBe(true);
    expect(ops.extractAudio(p, root(p), c)).toBeNull();
    ok(p);
  });

  it('replaces media, also with another kind', () => {
    const { p, a, b, c } = story();
    ops.replaceMedia(p, root(p), a, 'v4');
    expect(get(p, a).duration).toBe(4);
    ops.replaceMedia(p, root(p), b, 'img');
    expect([get(p, b).type, get(p, b).duration]).toEqual(['image', 2]);
    ops.replaceMedia(p, root(p), c, 'v10');
    expect([get(p, c).type, get(p, c).duration]).toEqual(['video', 3]);
    ops.replaceMedia(p, root(p), a, 'a20');
    expect(getAs(p, a, 'video').assetId).toBe('v4');
    ok(p);
    ops.trimLayer(p, root(p), a, 'end', 4);
    const long = addMedia(p, 'v10', { target: 'primary' });
    ops.replaceMedia(p, root(p), long, 'v4');
    expect(get(p, long).duration).toBe(4);
    ok(p);
  });

  it('transitions need a neighbour and fit into both clips', () => {
    const { p, a, b, c } = story();
    ops.setTransition(p, root(p), a, { type: 'spin', duration: 9 });
    expect(get(p, a).transition).toEqual({ type: 'spin', duration: 2 });
    ops.setTransition(p, root(p), c, { type: 'spin', duration: 1 });
    expect(get(p, c).transition).toBeNull();
    ops.trimLayer(p, root(p), b, 'end', 5);
    expect(get(p, a).transition?.duration).toBeCloseTo(1, 9);
    ops.removeLayers(p, root(p), [b, c]);
    expect(get(p, a).transition).toBeNull();
    ok(p);
  });

  it('in and out animations share the clip', () => {
    const p = project();
    const id = text(p, 0, 2);
    ops.setClipAnimation(p, root(p), id, 'in', { preset: 'fadeIn', duration: 1.5 });
    ops.setClipAnimation(p, root(p), id, 'out', { preset: 'fadeOut', duration: 1 });
    expect([get(p, id).animations.in?.duration, get(p, id).animations.out?.duration]).toEqual([1, 1]);
    ops.trimLayer(p, root(p), id, 'end', 1);
    expect([get(p, id).animations.in?.duration, get(p, id).animations.out?.duration]).toEqual([0.5, 0.5]);
  });
});

describe('keyframes', () => {
  const setup = () => {
    const p = project();
    const id = text(p, 1, 4);
    const x = () => get(p, id).transform.x;
    return { p, id, x };
  };

  it('writes the static value until there is a keyframe', () => {
    const { p, id, x } = setup();
    ops.setProperties(p, root(p), id, { 'transform.x': 50 }, 2);
    expect(x()).toEqual({ value: 50, keyframes: [] });
    ops.toggleKeyframe(p, root(p), id, ['transform.x'], 2);
    ops.setProperties(p, root(p), id, { 'transform.x': 80 }, 2.01);
    expect(x().keyframes.map((k) => [k.time, k.value])).toEqual([[1, 80]]);
    ops.setProperties(p, root(p), id, { 'transform.x': 90 }, 3);
    ops.setProperties(p, root(p), id, { 'transform.x': 10 }, 0);
    expect(x().keyframes.map((k) => [k.time, k.value])).toEqual([[0, 10], [1, 80], [2, 90]]);
    ok(p);
  });

  it('rejects wrong types and clamps', () => {
    const { p, id } = setup();
    ops.setProperties(p, root(p), id, { 'transform.x': 'red', 'text.color': 5, 'transform.y': NaN, 'no.such': 1, 'transform.opacity': 7, 'text.color ': '#fff' }, 1);
    const l = getAs(p, id, 'text');
    expect([l.transform.x.value, l.transform.y.value, l.text.color.value, l.transform.opacity.value]).toEqual([0, 0, '#FFFFFF', 1]);
  });

  it('toggling in the middle does not change the motion', () => {
    const { p, id, x } = setup();
    ops.toggleKeyframe(p, root(p), id, ['transform.x', 'transform.y'], 1);
    ops.setProperties(p, root(p), id, { 'transform.x': 100 }, 4);
    ops.setSegmentEasing(p, root(p), id, ['transform.x', 'transform.y'], 2, { type: 'bezier', p: [0.7, 0, 0.2, 1] });
    const times = Array.from({ length: 30 }, (_, i) => i * 0.1);
    const before = times.map((t) => sampleNumber(x(), t));
    ops.toggleKeyframe(p, root(p), id, ['transform.x', 'transform.y'], 2);
    expect(x().keyframes).toHaveLength(3);
    times.forEach((t, i) => expect(sampleNumber(x(), t)).toBeCloseTo(before[i] as number, 6));
    // Every path has one there now, so the next tap removes them.
    ops.toggleKeyframe(p, root(p), id, ['transform.x', 'transform.y'], 2);
    expect(x().keyframes).toHaveLength(2);
    ok(p);
  });

  it('a moved keyframe replaces the one it lands on', () => {
    const { p, id, x } = setup();
    ops.toggleKeyframe(p, root(p), id, ['transform.x'], 1);
    ops.setProperties(p, root(p), id, { 'transform.x': 1 }, 2);
    ops.setProperties(p, root(p), id, { 'transform.x': 2 }, 3);
    const [k0, k1] = x().keyframes;
    ops.moveKeyframe(p, root(p), id, 'transform.x', k0?.id as ID, 1.01);
    expect(x().keyframes.map((k) => k.id)).toEqual([k0?.id, expect.anything()]);
    expect(x().keyframes.some((k) => k.id === k1?.id)).toBe(false);
    ops.moveKeyframe(p, root(p), id, 'transform.x', k0?.id as ID, 99);
    expect(x().keyframes.at(-1)?.time).toBe(4);
    ops.moveKeyframesAt(p, root(p), id, 4, -5);
    expect(x().keyframes[0]?.id).toBe(k0?.id);
    ok(p);
  });

  it('the last one leaves its value; clearing keeps the first', () => {
    const { p, id, x } = setup();
    ops.toggleKeyframe(p, root(p), id, ['transform.x'], 1);
    ops.setProperties(p, root(p), id, { 'transform.x': 70 }, 1);
    ops.removeKeyframe(p, root(p), id, 'transform.x', x().keyframes[0]?.id as ID);
    expect(x()).toEqual({ value: 70, keyframes: [] });
    ops.toggleKeyframe(p, root(p), id, ['transform.x'], 1);
    ops.setProperties(p, root(p), id, { 'transform.x': 5 }, 3);
    ops.clearKeyframes(p, root(p), id, ['transform.x']);
    expect(x()).toEqual({ value: 70, keyframes: [] });
  });

  it('reaches effects, masks and text', () => {
    const { p, id } = setup();
    const m = ops.addMask(p, root(p), id, 'ellipse');
    ops.setProperties(p, root(p), id, { [maskPath(m, 'feather')]: 12, 'text.fontSize': 40 }, 1);
    expect(getAnimatable(get(p, id), maskPath(m, 'feather'))?.value).toBe(12);
    expect(getAs(p, id, 'text').text.fontSize.value).toBe(40);
  });
});

describe('stacking order', () => {
  const four = () => {
    const p = project();
    const main = addMedia(p, 'img', { target: 'primary', duration: 3 });
    const a = text(p, 0, 2);
    const b = text(p, 2, 2, get(p, a).trackId);
    const c = shape(p, 0, 4);
    return { p, main, a, b, c };
  };

  it('lists later clips of a track above earlier ones', () => {
    const { p, main, a, b, c } = four();
    expect(names(p)).toEqual([c, b, a, main]);
  });

  it('puts a layer between two clips of one track', () => {
    const { p, main, a, b, c } = four();
    ops.reorderLayer(p, root(p), c, a, 'above');
    expect(names(p)).toEqual([b, c, a, main]);
    ok(p);
    ops.reorderLayer(p, root(p), a, b, 'above');
    expect(names(p)).toEqual([a, b, c, main]);
    ops.reorderLayer(p, root(p), a, c, 'below');
    expect(names(p)).toEqual([b, c, a, main]);
    ok(p);
  });

  it('never moves in time when only the order changes', () => {
    const { p, a, b, c } = four();
    const before = cloneJson([a, b, c].map((id) => get(p, id).start));
    ops.reorderLayer(p, root(p), b, c, 'above');
    ops.nudgeLayer(p, root(p), a, 'up');
    ops.nudgeLayer(p, root(p), c, 'down');
    expect([a, b, c].map((id) => get(p, id).start)).toEqual(before);
    ok(p);
  });

  it('nudges by one track and stops at the ends', () => {
    const { p, main, a, c } = four();
    ops.nudgeLayer(p, root(p), c, 'down');
    expect(names(p)[2]).toBe(c);
    const order = names(p);
    ops.nudgeLayer(p, root(p), c, 'down');
    expect(names(p)).toEqual(order);
    ops.nudgeLayer(p, root(p), a, 'up');
    ops.nudgeLayer(p, root(p), a, 'up');
    expect(names(p)[0]).toBe(a);
    expect(names(p).at(-1)).toBe(main);
    ok(p);
  });

  it('a layer dropped below the storyline becomes the background', () => {
    const { p, main, c } = four();
    const second = addMedia(p, 'img', { target: 'primary', duration: 2 });
    ops.reorderLayer(p, root(p), c, main, 'below');
    expect(names(p).at(-1)).toBe(c);
    expect(primaryOf(p)).toEqual([]);
    expect(spans([get(p, main), get(p, second)])).toEqual([[0, 3], [3, 5]]);
    ok(p);
  });
});

describe('parents and mattes', () => {
  const pair = () => {
    const p = project();
    const child = shape(p, 0, 4);
    const parent = shape(p, 0, 4);
    ops.setProperties(p, root(p), child, { 'transform.x': 100, 'transform.y': 40, 'transform.rotation': 370, 'transform.scaleX': -2, 'transform.anchorX': 15 }, 0);
    ops.setProperties(p, root(p), parent, { 'transform.x': -50, 'transform.rotation': 30, 'transform.scaleX': 1.5, 'transform.scaleY': 1.5 }, 0);
    return { p, child, parent };
  };

  it('linking and unlinking still layers does not move them', () => {
    const { p, child, parent } = pair();
    const before = look(p, 1);
    ops.setParent(p, root(p), child, parent);
    expect(get(p, child).parentId).toBe(parent);
    expect(difference(before, look(p, 1))).toBeLessThan(1e-3);
    expect(get(p, child).transform.rotation.value).toBeCloseTo(340, 3);
    ops.setParent(p, root(p), child, null);
    expect(difference(before, look(p, 1))).toBeLessThan(1e-3);
    ops.setParent(p, root(p), child, parent);
    ops.removeLayers(p, root(p), [parent]);
    expect(difference(before[0], look(p, 1)[0])).toBeLessThan(1e-3);
    ok(p);
  });

  it('is a plain link when something moves', () => {
    const { p, child, parent } = pair();
    ops.toggleKeyframe(p, root(p), parent, ['transform.x'], 0);
    const values = cloneJson(get(p, child).transform);
    ops.setParent(p, root(p), child, parent);
    expect(get(p, child).transform).toEqual(values);
  });

  it('rejects loops', () => {
    const { p, child, parent } = pair();
    ops.setParent(p, root(p), child, parent);
    ops.setParent(p, root(p), parent, child);
    ops.setParent(p, root(p), parent, parent);
    expect(get(p, parent).parentId).toBeNull();
    ops.setMatte(p, root(p), child, { layerId: parent, mode: 'luma' });
    ops.setMatte(p, root(p), parent, { layerId: child, mode: 'alpha' });
    expect(get(p, parent).matte).toBeNull();
    ok(p);
  });

  it('hides a matte source while it is used', () => {
    const { p, child, parent } = pair();
    ops.setMatte(p, root(p), child, { layerId: parent, mode: 'alpha' });
    expect(get(p, parent).visible).toBe(false);
    ops.setMatte(p, root(p), child, null);
    expect(get(p, parent).visible).toBe(true);
    ops.setMatte(p, root(p), child, { layerId: parent, mode: 'alpha' });
    ops.removeLayers(p, root(p), [child]);
    expect(get(p, parent).visible).toBe(true);
  });
});

describe('groups', () => {
  it('looks the same grouped and ungrouped', () => {
    const p = project();
    const outer = shape(p, 0, 6);
    const a = text(p, 1, 3);
    const b = shape(p, 2, 3);
    const other = shape(p, 0, 6);
    ops.setProperties(p, root(p), outer, { 'transform.x': 200, 'transform.rotation': 20 }, 0);
    ops.setProperties(p, root(p), a, { 'transform.x': -90 }, 0);
    ops.setParent(p, root(p), a, outer);
    ops.setParent(p, root(p), b, a);
    const before = look(p, 2.5);
    const g = ops.groupLayers(p, root(p), [a, b]) as ID;
    expect(spans([get(p, g)])).toEqual([[1, 5]]);
    expect(get(p, g).parentId).toBe(outer);
    expect(names(p)).toEqual([other, g, outer]);
    ok(p);
    const back = ops.ungroupLayer(p, root(p), g);
    expect(new Set(back)).toEqual(new Set([a, b]));
    expect(difference(before, look(p, 2.5))).toBeLessThan(1e-3);
    expect(Object.keys(p.comps)).toHaveLength(1);
    ok(p);
  });

  it('keeps the place in the storyline, and gives it back', () => {
    const { p, a, b, c, ob, oc } = story();
    const g = ops.groupLayers(p, root(p), [b, ob]) as ID;
    expect(primaryOf(p).map((l) => l.id)).toEqual([a, g, c]);
    expect(spans(primaryOf(p))).toEqual([[0, 4], [4, 6], [6, 9]]);
    expect(starts(p, oc)).toEqual([7]);
    ok(p);
    ops.ungroupLayer(p, root(p), g);
    expect(primaryOf(p).map((l) => l.id)).toEqual([a, b, c]);
    expect(starts(p, ob, oc)).toEqual([4.5, 7]);
    ok(p);
  });

  it('Group & Mask: the top layer cuts out the others and is hidden once', () => {
    const p = project();
    const low = addMedia(p, 'v10', { start: 0 });
    const mid = shape(p, 0, 5);
    const top = text(p, 0, 5);
    const g = ops.groupLayers(p, root(p), [top, low, mid], { mask: true }) as ID;
    const inner = getAs(p, g, 'group').compId;
    expect(get(p, low, inner).matte).toEqual({ layerId: top, mode: 'alpha' });
    expect(get(p, mid, inner).matte?.layerId).toBe(top);
    expect([get(p, top, inner).visible, get(p, low, inner).visible, get(p, top, inner).matte]).toEqual([false, true, null]);
    ok(p);
  });

  it('brings matte sources along and refuses audio alone', () => {
    const p = project();
    const m = shape(p, 0, 5);
    const x = shape(p, 0, 5);
    ops.setMatte(p, root(p), x, { layerId: m, mode: 'alpha' });
    const g = ops.groupLayers(p, root(p), [x]) as ID;
    expect(Object.keys(p.comps[getAs(p, g, 'group').compId]?.layers ?? {})).toHaveLength(2);
    expect(ops.groupLayers(p, root(p), [addMedia(p, 'a20', {})])).toBeNull();
    ok(p);
  });

  it('ungroups a moved, trimmed, dressed group through a null layer', () => {
    const p = project();
    const a = text(p, 0, 4);
    const b = shape(p, 1, 4);
    const g = ops.groupLayers(p, root(p), [a, b]) as ID;
    ops.setProperties(p, root(p), g, { 'transform.x': 120, 'transform.rotation': 45, 'transform.opacity': 0.5 }, 0);
    ops.addEffect(p, root(p), g, 'gaussianBlur');
    ops.trimLayer(p, root(p), g, 'start', 2);
    ops.moveLayer(p, root(p), g, 6);
    const ids = ops.ungroupLayer(p, root(p), g);
    expect(spans(ids.map((id) => get(p, id)))).toEqual([[6, 8], [6, 9]]);
    const carrier = Object.values(rootOf(p).layers).find((l) => l.type === 'null');
    expect(ids.map((id) => get(p, id).parentId)).toEqual([carrier?.id, carrier?.id]);
    expect(ids.map((id) => [get(p, id).transform.opacity.value, get(p, id).effects.length])).toEqual([[0.5, 1], [0.5, 1]]);
    ok(p);
  });

  it('nests, copies deeply and cleans up', () => {
    const p = project();
    const inner = ops.groupLayers(p, root(p), [text(p, 0, 2)]) as ID;
    const outer = ops.groupLayers(p, root(p), [inner, shape(p, 0, 2)]) as ID;
    expect(Object.keys(p.comps)).toHaveLength(3);
    const [copy] = ops.duplicateLayers(p, root(p), [outer]);
    expect(Object.keys(p.comps)).toHaveLength(5);
    ok(p);
    ops.removeLayers(p, root(p), [outer, copy as ID]);
    expect(Object.keys(p.comps)).toHaveLength(1);
    ok(p);
  });
});

describe('pasting into another project', () => {
  const bring = (from: Project, to: Project, layers: Layer[]) => {
    to.assets = Object.fromEntries(ops.assetsOf(layers, from).map((a) => [a.id, a]));
  };

  it('puts storyline clips into the storyline there, and the rest above it', () => {
    const { p: from, a, b, oa } = story();
    const to = project();
    const layers = cloneJson([a, b, oa].map((id) => get(from, id)));
    bring(from, to, layers);
    const ids = ops.pasteLayers(to, root(to), layers, 0, from);
    expect(ids).toHaveLength(3);
    expect(primaryOf(to).map((l) => [l.name, l.start])).toEqual([[get(from, a).name, 0], [get(from, b).name, 4]]);
    expect(rootOf(to).tracks.filter((t) => t.kind === 'visual')).toHaveLength(1);
    ok(to);
  });

  it('finds the media inside groups, and brings the group’s contents', () => {
    const { p: from, a, b } = story();
    const inner = ops.groupLayers(from, root(from), [a, b])!;
    const outer = ops.groupLayers(from, root(from), [inner])!;
    const to = project();
    const layers = cloneJson([get(from, outer)]);
    expect(ops.assetsOf(layers, from).map((x) => x.id)).toEqual(['v10']);
    bring(from, to, layers);
    expect(ops.pasteLayers(to, root(to), layers, 0, from)).toHaveLength(1);
    expect(Object.values(to.comps).flatMap((c) => Object.values(c.layers)).filter((l) => l.type === 'video')).toHaveLength(2);
    ok(to);
  });

  it('uses a file that is there already under the id it has there, and leaves out what is missing', () => {
    const { p: from, a, c } = story();
    const to = project();
    to.assets = { mine: { ...from.assets.v10!, id: 'mine' } };
    const layers = cloneJson([a, c].map((id) => get(from, id)));
    const ids = ops.pasteLayers(to, root(to), layers, 0, from, { v10: 'mine' });
    expect(ids.map((id) => getAs(to, id, 'video').assetId)).toEqual(['mine']);
    ok(to);
  });

  it('fits keyframes to a lower frame rate', () => {
    const from = project();
    from.fps = 60;
    const id = shape(from, 0, 2);
    for (let i = 0; i < 12; i += 1) ops.toggleKeyframe(from, root(from), id, ['transform.x'], i / 60);
    const to = project();
    to.fps = 24;
    const [copy] = ops.pasteLayers(to, root(to), cloneJson([get(from, id)]), 0, from);
    const times = getAnimatable(get(to, copy!), 'transform.x')!.keyframes.map((k) => k.time);
    expect(times.length).toBeGreaterThan(2);
    times.slice(1).forEach((t, i) => expect(t - times[i]!).toBeGreaterThanOrEqual(0.5 / 24));
    ok(to);
  });
});

describe('copies', () => {
  it('counts on when a copy is copied', () => {
    const p = project();
    const a = shape(p, 0, 2);
    const [b] = ops.duplicateLayers(p, root(p), [a]);
    const [c] = ops.duplicateLayers(p, root(p), [b!]);
    const { name } = get(p, a);
    expect([get(p, b!).name, get(p, c!).name]).toEqual([`${name} 2`, `${name} 3`]);
  });

  it('duplicates after itself on the storyline, above elsewhere, with links between copies', () => {
    const { p, a, b, oa } = story();
    ops.setTransition(p, root(p), a, { type: 'blur', duration: 1 });
    const [copy] = ops.duplicateLayers(p, root(p), [a]);
    expect(primaryOf(p).slice(0, 3).map((l) => l.id)).toEqual([a, copy, b]);
    expect([get(p, a).transition, get(p, copy as ID).transition?.type]).toEqual([null, 'blur']);
    const child = shape(p, 1, 1);
    ops.setParent(p, root(p), child, oa);
    const ids = ops.duplicateLayers(p, root(p), [child, oa]);
    const copies = ids.map((id) => get(p, id));
    const newChild = copies.find((l) => l.type === 'shape');
    expect(newChild?.parentId).toBe(copies.find((l) => l.type === 'text')?.id);
    expect(newChild?.start).toBe(1);
    ok(p);
  });

  it('pastes at a time, keeps the arrangement, and drops what is missing', () => {
    const { p, a, b, oa, ob } = story();
    const clip = cloneJson([oa, ob].map((id) => get(p, id)));
    const ids = ops.pasteLayers(p, root(p), clip, 20);
    expect(starts(p, ...ids)).toEqual([20, 23.5]);
    const main = ops.pasteLayers(p, root(p), cloneJson([a, b].map((id) => get(p, id))), 6);
    expect(primaryOf(p).slice(2, 4).map((l) => l.id)).toEqual(main);
    ok(p);
    const alien = { ...cloneJson(getAs(p, a, 'video')), assetId: 'elsewhere' };
    expect(ops.pasteLayers(p, root(p), [alien], 0)).toEqual([]);
    ok(p);
  });

  it('keeps what is in front in front, in whatever order it was picked', () => {
    const p = project();
    const back = shape(p, 1, 2);
    const front = shape(p, 0, 2);
    const ids = ops.pasteLayers(p, root(p), cloneJson([front, back].map((id) => get(p, id))), 5);
    const byStart = (start: number) => ids.find((id) => Math.abs(get(p, id).start - start) < 1e-6)!;
    expect(names(p).slice(0, 2)).toEqual([byStart(5), byStart(6)]);
    ok(p);
  });

  it('pastes a group that was cut, and scales for another resolution', () => {
    const p = project();
    const g = ops.groupLayers(p, root(p), [shape(p, 0, 2)]) as ID;
    ops.setProperties(p, root(p), g, { 'transform.x': 100 }, 0);
    const copied = cloneJson(p);
    const layer = get(copied, g);
    ops.removeLayers(p, root(p), [g]);
    ops.setCanvasSize(p, 2160, 3840);
    const [id] = ops.pasteLayers(p, root(p), [layer], 1, copied);
    const comp = p.comps[getAs(p, id as ID, 'group').compId];
    expect([comp?.width, get(p, id as ID).transform.x.value]).toEqual([2160, 200]);
    const inner = Object.values(comp?.layers ?? {})[0];
    expect(inner?.type === 'shape' && inner.shape.width.value).toBe(864);
    ok(p);
  });
});

describe('pasting a look', () => {
  const ALL: StylePart[] = ['fill', 'stroke', 'text', 'effects', 'blending', 'transform', 'animations', 'masks'];
  const dressed = () => {
    const p = project();
    const from = shape(p, 0, 6);
    const to = shape(p, 1, 2);
    ops.setProperties(p, root(p), from, { 'fill.color': '#112233', 'stroke.width': 20, 'transform.x': 50, 'transform.opacity': 0.5, 'shape.width': 800 }, 0);
    ops.updateLayer(p, root(p), from, { blendMode: 'screen' });
    ops.toggleKeyframe(p, root(p), from, ['transform.x', 'fill.color'], 0);
    ops.setProperties(p, root(p), from, { 'transform.x': 500, 'fill.color': '#FFFFFF' }, 5);
    ops.addEffect(p, root(p), from, 'gaussianBlur');
    ops.toggleKeyframe(p, root(p), from, [effectPath(get(p, from).effects[0]?.id ?? '', 'radius')], 1);
    ops.addMask(p, root(p), from, 'ellipse');
    ops.setClipAnimation(p, root(p), from, 'in', { preset: 'fadeIn', duration: 3 });
    ops.setClipAnimation(p, root(p), from, 'combo', { preset: 'pulseLoop', duration: 4 });
    ops.addEffect(p, root(p), to, 'glow');
    return { p, from, to };
  };
  const paste = (p: Project, ids: ID[], from: ID, parts: StylePart[]) =>
    ops.pasteStyle(p, root(p), ids, cloneJson(get(p, from)), parts);

  it.each(ALL)('changes only what belongs to the part: %s', (part) => {
    const { p, from, to } = dressed();
    const before = cloneJson(getAs(p, to, 'shape'));
    paste(p, [to], from, [part]);
    const after = getAs(p, to, 'shape');
    const changed = Object.keys(after).filter((k) => difference(before[k as 'id'], after[k as 'id']) !== 0);
    const expected: Record<StylePart, string[]> = {
      fill: ['fill'], stroke: ['stroke'], text: [], effects: ['effects'], blending: ['transform', 'blendMode'],
      transform: ['transform'], animations: ['animations'], masks: ['masks'],
    };
    expect(changed.sort()).toEqual(expected[part].sort());
    if (part === 'blending') expect([after.transform.opacity.value, after.transform.x.value]).toEqual([0.5, 0]);
    if (part === 'transform') expect([after.transform.opacity.value, after.transform.x.keyframes.length]).toEqual([1, 2]);
    ok(p);
  });

  it('brings keyframes, also those past the end, and shares nothing with the original', () => {
    const { p, from, to } = dressed();
    const other = shape(p, 0, 9);
    paste(p, [to, other, to], from, ALL);
    const [a, b, c] = [from, to, other].map((id) => getAs(p, id, 'shape'));
    if (!a || !b || !c) throw new Error('missing');
    expect(b.transform.x.keyframes.map((k) => [k.time, k.value])).toEqual([[0, 50], [5, 500]]);
    expect(b.effects.map((e) => e.type)).toEqual(['gaussianBlur']);
    expect(b.effects[0]?.params.radius?.keyframes).toHaveLength(1);
    expect(b.animations).toEqual({ in: { preset: 'fadeIn', duration: 2 }, out: null, combo: { preset: 'pulseLoop', duration: 4 } });
    const idsOf = (l: Layer) => [...JSON.stringify([l.effects, l.masks, l.transform, l.type === 'shape' && l.fill]).matchAll(/"id":"([^"]+)"/g)].map((m) => m[1]);
    const every = [a, b, c].flatMap(idsOf);
    expect(new Set(every).size).toBe(every.length);
    ok(p);
  });

  it('fits masks to the target', () => {
    const { p, from, to } = dressed();
    const m = get(p, from).masks[0]?.id ?? '';
    ops.setProperties(p, root(p), from, { [maskPath(m, 'x')]: 100, [maskPath(m, 'width')]: 400, [maskPath(m, 'height')]: 216 }, 0);
    // 800 x 432 onto 432 x 432.
    paste(p, [to], from, ['masks']);
    const mask = get(p, to).masks[0];
    expect([mask?.x.value, mask?.width.value, mask?.height.value]).toEqual([54, 216, 216]);
    ops.setProperties(p, root(p), from, { [maskPath(m, 'rotation')]: 90 }, 0);
    paste(p, [to], from, ['masks']);
    expect(get(p, to).masks[0]?.width.value).toBeCloseTo(400, 9);
    expect(get(p, to).masks[0]?.height.value).toBeCloseTo(216 * 0.54, 9);
    ok(p);
  });

  it('text takes the style and keeps its words', () => {
    const p = project();
    const from = ops.addLayer(p, root(p), createTextLayer({ content: 'from', bold: true, boxWidth: 300 }), {});
    const to = ops.addLayer(p, root(p), createTextLayer({ content: 'to' }), {});
    paste(p, [to], from, ['text']);
    const { text: style } = getAs(p, to, 'text');
    expect([style.content, style.bold, style.boxWidth]).toEqual(['to', true, 300]);
  });

  it('never touches links or matte sources', () => {
    const { p, from, to } = dressed();
    const other = shape(p, 0, 3);
    ops.setParent(p, root(p), from, other);
    ops.setMatte(p, root(p), from, { layerId: other, mode: 'alpha' });
    paste(p, [to], from, ALL);
    expect([get(p, to).parentId, get(p, to).matte, get(p, to).visible]).toEqual([null, null, true]);
    ok(p);
  });

  it('skips what either side cannot have, and locked layers', () => {
    const { p, from, to } = dressed();
    const words = text(p, 0, 2);
    const sound = addMedia(p, 'a20', {});
    const helper = ops.addLayer(p, root(p), createSpecialLayer('null'), {});
    const [soundBefore, toBefore] = [cloneJson(get(p, sound)), cloneJson(get(p, to))];
    paste(p, [words, sound, helper], from, ALL);
    expect(get(p, words).effects).toHaveLength(1);
    expect(getAs(p, words, 'text').text.color.value).toBe('#FFFFFF');
    expect(get(p, sound)).toEqual(soundBefore);
    expect([get(p, helper).effects.length, get(p, helper).transform.x.keyframes.length]).toEqual([0, 2]);
    // A null has no effects to give, so it doesn't take the target's away.
    paste(p, [to], helper, ['effects', 'masks', 'blending', 'animations']);
    expect(get(p, to)).toEqual(toBefore);
    ops.updateLayer(p, root(p), to, { locked: true });
    paste(p, [to], from, ALL);
    expect(get(p, to)).toEqual({ ...toBefore, locked: true });
    ok(p);
  });

  it('a second time changes nothing, ids included', () => {
    const { p, from, to } = dressed();
    paste(p, [to], from, ALL);
    const once = cloneJson(p);
    paste(p, [to, from], from, ALL);
    expect(p).toEqual(once);
  });

  it('presets look the same at every resolution', () => {
    const { p, from } = dressed();
    ops.setCanvasSize(p, 2160, 3840);
    const preset = ops.presetFrom(p, get(p, from));
    expect(preset.id).not.toBe(from);
    expect(preset.type === 'shape' && preset.stroke.width.value).toBe(20);
    const to = shape(p, 0, 3);
    ops.pasteStyle(p, root(p), [to], preset, ALL, null);
    expect(getAs(p, to, 'shape').stroke.width.value).toBe(40);
    expect(get(p, to).transform.x.keyframes[1]?.value).toBe(1000);
    expect(get(p, to).effects[0]?.params.radius?.value).toBe(40);
    const small = project();
    const there = shape(small, 0, 3);
    ops.pasteStyle(small, root(small), [there], preset, ALL, null);
    expect(getAs(small, there, 'shape').stroke.width.value).toBe(20);
    // Both targets are 432 px wide, so the fitted masks are equal too.
    expect(get(p, to).masks[0]?.width.value).toBeCloseTo(get(small, there).masks[0]?.width.value ?? 0, 9);
    ok(p);
    ok(small);
  });
});

describe('locks', () => {
  it('a locked layer or track is left alone, but follows the storyline', () => {
    const { p, b, ob } = story();
    ops.updateLayer(p, root(p), ob, { locked: true });
    const before = cloneJson(get(p, ob));
    ops.moveLayer(p, root(p), ob, 0);
    ops.trimLayer(p, root(p), ob, 'end', 5);
    ops.setProperties(p, root(p), ob, { 'transform.x': 9 }, 5);
    ops.removeLayers(p, root(p), [ob]);
    ops.updateLayer(p, root(p), ob, { blendMode: 'add' });
    expect(ops.splitLayer(p, root(p), ob, 5)).toBeNull();
    expect(get(p, ob)).toEqual(before);
    ops.moveLayer(p, root(p), b, 0);
    expect(starts(p, ob)).toEqual([0.5]);
    ops.updateLayer(p, root(p), ob, { locked: false });
    expect(get(p, ob).locked).toBe(false);
  });
});

describe('canvas', () => {
  /** The demo project plus everything it lacks that is measured in pixels. */
  const rich = () => {
    const p = createDemoProject();
    const id = ops.addLayer(p, root(p), createTextLayer({ boxWidth: 700, background: { enabled: true, color: '#112233', radius: 12, padding: 20 } }), { start: 0, duration: 8 });
    ops.setProperties(p, root(p), id, { 'text.strokeWidth': 6, 'transform.anchorX': 30 }, 0);
    ops.toggleKeyframe(p, root(p), id, ['transform.x', 'text.fontSize'], 0);
    ops.setProperties(p, root(p), id, { 'transform.x': 300, 'text.fontSize': 200 }, 4);
    const drawn = { closed: true, nodes: [0, 1, 2].map((i) => ({ x: i * 50, y: i * i * 30, inX: -5, inY: 3, outX: 5, outY: -3 })) };
    ops.addMask(p, root(p), id, 'path', drawn);
    for (const type of ['gaussianBlur', 'dropShadow', 'border', 'wave', 'pixelate', 'vignette'] as const) ops.addEffect(p, root(p), id, type);
    const g = ops.groupLayers(p, root(p), [id]) as ID;
    ops.groupLayers(p, root(p), [g, shape(p, 0, 8)]);
    return p;
  };
  const relative = (p: Project, t: number, scale: number) =>
    look(p, t).map((d) => ({ type: d.type, opacity: d.opacity, size: d.size.map((v) => v / scale), x: (d.matrix[3] ?? 0) / scale, y: (d.matrix[7] ?? 0) / scale, a: d.matrix.slice(0, 2), b: d.matrix.slice(4, 6) }));

  it('another resolution of the same ratio scales everything measured in pixels', () => {
    const p = rich();
    ok(p);
    const original = cloneJson(p);
    const before = [0.5, 2, 5, 7].map((t) => relative(p, t, 1));
    ops.setCanvasSize(p, 2160, 3840);
    ok(p);
    expect(Object.values(p.comps).every((c) => c.width === 2160 && c.height === 3840)).toBe(true);
    [0.5, 2, 5, 7].forEach((t, i) => expect(difference(before[i], relative(p, t, 2))).toBeLessThan(1e-6));
    const inner = Object.values(p.comps).flatMap((c) => Object.values(c.layers)).find((l) => l.type === 'text' && l.text.boxWidth !== null);
    expect(inner?.type === 'text' && [inner.text.boxWidth, inner.text.background.padding, inner.text.strokeWidth.value, inner.text.fontSize.keyframes[1]?.value]).toEqual([1400, 40, 12, 400]);
    const params = (type: string) => inner?.effects.find((e) => e.type === type)?.params;
    expect([params('gaussianBlur')?.radius?.value, params('dropShadow')?.angle?.value, params('dropShadow')?.opacity?.value, params('vignette')?.size?.value]).toEqual([40, 45, 60, 50]);
    expect(inner?.masks[0]?.path?.nodes[1]).toEqual({ x: 100, y: 60, inX: -10, inY: 6, outX: 10, outY: -6 });
    ops.setCanvasSize(p, 1080, 1920);
    expect(difference(original, p)).toBeLessThan(1e-9);
    ops.setCanvasSize(p, 720, 1280);
    ops.setCanvasSize(p, 1080, 1920);
    expect(difference(original, p)).toBeLessThan(1e-9);
  });

  it('a new ratio keeps the short side and the size of the contents', () => {
    const p = rich();
    const before = cloneJson(p);
    ops.setAspectRatio(p, '16:9');
    expect(Object.values(p.comps).map((c) => [c.width, c.height])).toEqual(Object.values(p.comps).map(() => [1920, 1080]));
    ops.setAspectRatio(p, '1:1');
    expect(rootOf(p).width).toBe(1080);
    expect(rootOf(p).layers).toEqual(rootOf(before).layers);
    ops.setAspectRatio(p, '4:5');
    expect([rootOf(p).width, rootOf(p).height]).toEqual([1080, 1350]);
    ok(p);
  });

  it('new effects are as strong at 4K as at 1080p', () => {
    const p = project();
    ops.setCanvasSize(p, 2160, 3840);
    const id = shape(p, 0, 2);
    ops.addEffect(p, root(p), id, 'gaussianBlur');
    expect(get(p, id).effects[0]?.params.radius).toEqual(anim(40));
  });
});

it('elastic really is a hard case for one keyframe', () => {
  // Guards the reason for easingParts: a single curve can't follow the wobble.
  const e: Easing = { type: 'elastic', mode: 'out', amplitude: 1, period: 0.3 };
  expect(Math.max(...[0.1, 0.2, 0.3, 0.4].map((t) => applyEasing(e, t)))).toBeGreaterThan(1.05);
});
