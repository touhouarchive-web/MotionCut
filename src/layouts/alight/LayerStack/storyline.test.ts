import { beforeEach, describe, expect, it } from 'vitest';

import { activeComp, layerStack } from '@/engine/selectors';
import type { ID, MediaAsset } from '@/engine/types';
import { useProjectStore } from '@/engine/useProjectStore';

import { dropTarget } from './stackModel';
import { planDrop, storylineIds } from './storyline';

const store = () => useProjectStore.getState();
const comp = () => activeComp(store())!;
const stack = () => layerStack(comp()).map((row) => row.layer.id);
const video: MediaAsset = {
  id: 'v', kind: 'video', name: 'clip', uri: 'file:///v.mp4', width: 1080, height: 1920,
  duration: 4, hasAudio: true, rotation: 0, beats: null,
};

/** Does to the store what a row drop does in the app. */
function drop(id: ID, slot: number) {
  const target = dropTarget(stack(), id, slot)!;
  const plan = planDrop(comp(), store().project!.magnetic, id, target);
  if (plan.kind === 'time') store().moveLayer(id, plan.time);
  if (plan.kind === 'reorder') store().reorderLayer(id, target.targetId, target.side);
  return plan;
}

describe('dropping rows of a project cut in CapCut mode', () => {
  let a: ID;
  let b: ID;
  let c: ID;
  let title: ID;

  beforeEach(() => {
    store().newProject({ fps: 30 });
    store().addAsset(video);
    [a, b, c] = [1, 2, 3].map((duration) => store().addMediaLayer('v', { target: 'primary', duration })) as [ID, ID, ID];
    title = store().addTextLayer({}, { start: 0 });
  });

  it('shows every clip as a row, the last one highest', () => {
    expect(stack()).toEqual([title, c, b, a]);
  });

  it('reorders magnetic clips in time when they are dropped among each other', () => {
    const plan = drop(a, 1);
    expect(plan).toMatchObject({ kind: 'time', time: 5, after: { id: c } });
    expect(storylineIds(comp())).toEqual([b, c, a]);
    expect(comp().layers[a]!.start).toBeCloseTo(5);
    expect(stack()).toEqual([title, a, c, b]);
  });

  it('puts a clip first when it is dropped at the bottom', () => {
    expect(drop(c, 3)).toMatchObject({ kind: 'time', time: 0, after: null });
    expect(storylineIds(comp())).toEqual([c, a, b]);
  });

  it('pulls a clip off the storyline when it is dropped above another layer, and closes the gap', () => {
    expect(drop(b, 0)).toEqual({ kind: 'reorder' });
    expect(storylineIds(comp())).toEqual([a, c]);
    expect(comp().layers[c]!.start).toBeCloseTo(1);
    expect(stack()[0]).toBe(b);
    expect(stack()).toHaveLength(4);
  });

  it('leaves clips alone when the storyline is not magnetic', () => {
    store().setMagnetic(false);
    const before = JSON.stringify(comp());
    expect(drop(a, 1)).toEqual({ kind: 'nothing' });
    expect(JSON.stringify(comp())).toBe(before);
  });

  it('never loses a layer, wherever a row is dropped', () => {
    const all = [...stack()].sort();
    for (let from = 0; from < all.length; from++) {
      for (let slot = 0; slot < all.length; slot++) {
        const id = stack()[from]!;
        if (dropTarget(stack(), id, slot)) drop(id, slot);
        expect([...stack()].sort()).toEqual(all);
      }
    }
  });
});
