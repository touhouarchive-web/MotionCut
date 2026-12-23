import { beforeEach, describe, expect, it } from 'vitest';

import { activeComp } from '@/engine/selectors';
import type { ID } from '@/engine/types';
import { useProjectStore } from '@/engine/useProjectStore';

import { goToSegment, visibleSegments, visibleTimes } from './keyframes';

const store = () => useProjectStore.getState();
const X = 'transform.x';

describe('keyframes inside a trimmed clip', () => {
  let id: ID;
  const layer = () => activeComp(store())!.layers[id]!;

  beforeEach(() => {
    store().newProject({ fps: 30 });
    id = store().addShapeLayer('rectangle', null, { start: 0, duration: 6 });
    store().toggleKeyframe(id, [X], 1);
    store().setProperty(id, X, 100, 3);
    store().setProperty(id, X, 0, 5);
  });

  it('sees every segment of an untrimmed clip', () => {
    expect(visibleTimes(layer(), X)).toHaveLength(3);
    expect(visibleSegments(layer(), X).map((s) => [s.index, s.start, s.end])).toEqual([[0, 1, 3], [1, 3, 5]]);
  });

  it('cuts segments at the edges and leaves out what is outside', () => {
    store().trimLayer(id, 'end', 4);
    expect(visibleTimes(layer(), X)).toHaveLength(2);
    const segments = visibleSegments(layer(), X);
    expect(segments).toHaveLength(2);
    expect(segments[1]!.end).toBeCloseTo(4);
    store().trimLayer(id, 'end', 2);
    expect(visibleTimes(layer(), X)).toHaveLength(1);
    expect(visibleSegments(layer(), X)).toHaveLength(1);
  });

  it('still counts a property that moves between two hidden keyframes', () => {
    store().trimLayer(id, 'start', 1.5);
    store().trimLayer(id, 'end', 2.5);
    expect(visibleTimes(layer(), X)).toHaveLength(0);
    expect(visibleSegments(layer(), X)).toHaveLength(1);
  });

  it('forgets a property whose keyframes are all outside', () => {
    store().trimLayer(id, 'end', 0.5);
    expect(visibleTimes(layer(), X)).toHaveLength(0);
    expect(visibleSegments(layer(), X)).toHaveLength(0);
  });

  it('takes the playhead to the nearest segment, and only if it is outside of all', () => {
    const at: number[] = [];
    const seek = (t: number) => void at.push(t);
    expect(goToSegment(layer(), [X], 2, seek)).toBe(true);
    expect(at).toEqual([]);
    expect(goToSegment(layer(), ['transform.y', X], 5.5, seek)).toBe(true);
    expect(at).toEqual([4]);
    expect(goToSegment(layer(), ['transform.y'], 2, seek)).toBe(false);
  });
});
