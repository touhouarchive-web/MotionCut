import { describe, expect, it } from 'vitest';

import type { Composition, Layer, LayerType, Track, TrackKind } from '@/engine/types';

import { buildRows, clipForEdit, cutTimes, laneFor, nearestCut, touchingCuts } from './lanes';

const track = (id: string, kind: TrackKind): Track => ({ id, kind, muted: false, locked: false, hidden: false });
const clip = (id: string, trackId: string, start: number, duration: number, type: LayerType = 'video') =>
  ({ id, trackId, start, duration, type }) as Layer;
const comp = (tracks: Track[], layers: Layer[]): Composition => ({
  id: 'c', name: 'c', width: 1080, height: 1920, background: '#000000', tracks,
  layers: Object.fromEntries(layers.map((l) => [l.id, l])),
});

describe('timeline rows', () => {
  it('offers audio and text on an empty project, unless a menu is open', () => {
    const rows = buildRows(comp([track('p', 'primary')], []));
    expect(rows.map((r) => r.key)).toEqual(['p', 'add-audio', 'add-text']);
    expect(buildRows(comp([track('p', 'primary')], []), false).map((r) => r.key)).toEqual(['p']);
  });

  it('puts audio after the primary track, then visual lanes from back to front', () => {
    const c = comp(
      [track('p', 'primary'), track('v1', 'visual'), track('a', 'audio'), track('v2', 'visual')],
      [
        clip('m', 'p', 0, 4), clip('o', 'v1', 0, 2, 'image'), clip('t', 'v2', 1, 2, 'text'),
        clip('s', 'a', 0, 4, 'audio'),
      ],
    );
    const rows = buildRows(c);
    expect(rows.map((r) => r.key)).toEqual(['p', 'a', 'v1', 'v2']);
    expect(rows.map((r) => (r.type === 'lane' ? r.family : r.type))).toEqual(['primary', 'audio', 'overlay', 'text']);
  });

  it('shows every layer exactly once, whatever its type', () => {
    const types: LayerType[] = ['image', 'text', 'shape', 'adjustment', 'null', 'camera', 'group'];
    const layers = types.map((t, i) => clip(`l${i}`, `v${i}`, 0, 2, t));
    const c = comp([track('p', 'primary'), ...types.map((_, i) => track(`v${i}`, 'visual'))], layers);
    const shown = buildRows(c).flatMap((r) => (r.type === 'add' ? [] : r.layers.map((l) => l.id)));
    expect(shown.sort()).toEqual(layers.map((l) => l.id).sort());
  });

  it('handles a group, which has no primary track', () => {
    const rows = buildRows(comp([track('v', 'visual')], [clip('x', 'v', 0, 1, 'shape')]));
    expect(rows.map((r) => r.key)).toEqual(['add-audio', 'v', 'add-text']);
  });
});

describe('cuts', () => {
  const clips = [clip('a', 'p', 0, 3), clip('b', 'p', 3, 2), clip('c', 'p', 6, 1)];
  it('lists edit points', () => {
    expect(cutTimes(clips)).toEqual([0, 3, 5, 7]);
    expect(cutTimes([])).toEqual([0]);
  });
  it('finds the edit point nearest the playhead', () => {
    expect(nearestCut(clips, 1.2)).toBe(0);
    expect(nearestCut(clips, 2.9)).toBe(3);
    expect(nearestCut(clips, 99)).toBe(7);
    expect(nearestCut([], 4)).toBe(0);
  });
  it('offers transitions only where clips touch', () => {
    expect(touchingCuts(clips, 30).map((c) => [c.left.id, c.right.id])).toEqual([['a', 'b']]);
  });
});

describe('laneFor', () => {
  const c = comp(
    [track('p', 'primary'), track('v1', 'visual'), track('v2', 'visual'), track('a', 'audio')],
    [clip('o', 'v1', 0, 2, 'image'), clip('t', 'v2', 0, 2, 'text'), clip('s', 'a', 0, 3, 'audio')],
  );
  it('reuses the front lane of the same family when it is free there', () => {
    expect(laneFor(c, 'text', 2, 3)).toBe('v2');
    expect(laneFor(c, 'text', 1, 3)).toBeUndefined();
  });
  it('never places a clip behind the front lane', () => {
    expect(laneFor(c, 'overlay', 5, 1)).toBeUndefined();
  });
});

describe('clipForEdit', () => {
  const c = comp(
    [track('p', 'primary'), track('v', 'visual')],
    [clip('a', 'p', 0, 3), clip('b', 'p', 3, 2), clip('o', 'v', 6, 2, 'shape')],
  );
  it('prefers the primary clip, then overlays, then the nearest clip', () => {
    expect(clipForEdit(c, 3)?.id).toBe('b');
    expect(clipForEdit(c, 7)?.id).toBe('o');
    expect(clipForEdit(c, 5.5)?.id).toBe('b');
    expect(clipForEdit(comp([track('p', 'primary')], []), 0)).toBeNull();
  });
});
