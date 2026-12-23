import type { SharedValue } from 'react-native-reanimated';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { layoutRows, MAGNETIC_GAP, type MagneticTrack } from './layout';
import { beginDrag, dragInfo, endDrag, settle, startFling, stopEverything, stopFling, updateDrag } from './motion';
import type { DragSpec, TimelineRefs } from './refs';
import type { RowLayout } from './types';

vi.mock('react-native-reanimated', () => ({
  Easing: { out: (f: unknown) => f, cubic: null },
  // Animations are over at once.
  withTiming: (to: number) => to,
}));

const frames: ((now: number) => void)[] = [];
let now = 0;
/** Runs `n` frames of 16 ms, or until nothing asks for one. */
function run(n = 1000): number {
  let done = 0;
  while (done < n && frames.length > 0) {
    now += 16;
    for (const f of frames.splice(0)) f(now);
    done += 1;
  }
  return done;
}

const sv = <T,>(value: T) => ({ value }) as SharedValue<T>;
const VIEW = 400;

function makeRefs(more: Partial<TimelineRefs> = {}): TimelineRefs {
  return {
    time: sv(5), isScrubbing: sv(false), pps: sv(100), requestedPps: sv(100), scrollY: sv(0), overscroll: sv(0),
    viewportWidth: sv(VIEW), viewportHeight: sv(300), maxScrollY: sv(0), focused: sv(false), duration: sv(20), fps: sv(30),
    rows: sv<readonly RowLayout[]>(layoutRows([
      { id: 'main', height: 50, trackId: 'main', magnetic: true, accepts: ['video'] },
      { id: 'over', height: 40, trackId: 'over', accepts: ['video', 'text'] },
      { id: 'audio', height: 40, trackId: 'audio', accepts: ['audio'] },
    ]).rows),
    geometry: sv({}), magnetic: sv<MagneticTrack | null>(null), version: sv(0),
    drag: {
      mode: sv('none'), layerId: sv(null), start: sv(0), duration: sv(0), sourceRow: sv(-1), targetRow: sv(-1),
      offsetY: sv(0), insertIndex: sv(-1), snapTime: sv(-1),
    } as TimelineRefs['drag'],
    spec: sv<DragSpec | null>(null), instance: sv(-1), targets: sv<readonly number[]>([]),
    fingerX: sv(0), fingerY: sv(0), firstFingerX: sv(0), firstFingerY: sv(0), liftX: sv(0), ghostX: sv(0),
    compact: sv(0), compactTarget: sv(0), ghostId: sv<string | null>(null), grabX: sv(0), acceptedRow: sv(-1),
    anchor: sv(0), fling: sv<'none' | 'x' | 'y'>('none'), velocity: sv(0), ticking: sv(false), tickTime: sv(-1),
    swallowTap: sv(false), ...more,
  };
}

const spec = (more: Partial<DragSpec>): DragSpec => ({
  mode: 'move', layerId: 'x', layerType: 'text', start: 4, duration: 2, row: 1, barTop: 50, grabX: 50, grabY: 10,
  vertical: true, min: 0, max: 0, snap: true, ...more,
});
/** Viewport x of a composition time. */
const at = (refs: TimelineRefs, t: number) => (t - refs.time.value) * refs.pps.value + VIEW / 2;

beforeEach(() => {
  frames.length = 0;
  vi.stubGlobal('requestAnimationFrame', (f: (t: number) => void) => frames.push(f));
});

describe('moving a clip', () => {
  it('follows the finger in whole frames and stays put at pick-up', () => {
    const refs = makeRefs();
    beginDrag(refs, spec({}), 7, at(refs, 4.5), 60);
    expect(refs.drag.start.value).toBeCloseTo(4);
    expect(refs.drag.offsetY.value).toBe(0);
    refs.fingerX.value += 33.4;
    updateDrag(refs);
    expect(refs.drag.start.value * 30).toBeCloseTo(Math.round(4.334 * 30));
    refs.fingerX.value -= 5000;
    updateDrag(refs);
    expect(refs.drag.start.value).toBe(0);
  });

  it('snaps either edge to targets and to the playhead', () => {
    const refs = makeRefs();
    beginDrag(refs, spec({}), 7, at(refs, 4.5), 60);
    refs.targets.value = [0, 8];
    refs.fingerX.value += 195; // the end would be at 7.95
    updateDrag(refs);
    expect(refs.drag.start.value).toBeCloseTo(6);
    expect(refs.drag.snapTime.value).toBe(8);
    refs.fingerX.value = refs.firstFingerX.value + 96; // the start would be at 4.96, playhead at 5
    updateDrag(refs);
    expect(refs.drag.start.value).toBeCloseTo(5);
    expect(refs.drag.snapTime.value).toBe(5);
  });

  it('does not snap when snapping is off', () => {
    const refs = makeRefs();
    beginDrag(refs, spec({ snap: false }), 7, at(refs, 4.5), 60);
    refs.targets.value = [6.05];
    refs.fingerX.value += 200;
    updateDrag(refs);
    expect(refs.drag.start.value).toBeCloseTo(6);
    expect(refs.drag.snapTime.value).toBe(-1);
  });

  it('reports the row under the finger and the one that takes it', () => {
    const refs = makeRefs();
    beginDrag(refs, spec({}), 7, at(refs, 4.5), 60);
    refs.fingerY.value = 110;
    updateDrag(refs);
    expect(dragInfo(refs, 'x')).toMatchObject({ sourceRowIndex: 1, rowIndex: 2, acceptedRowIndex: 1 });
    refs.fingerY.value = 500;
    updateDrag(refs);
    expect(dragInfo(refs, 'x')).toMatchObject({ rowIndex: 3, rowFraction: 1 });
  });

  it('keeps small vertical wobble out of a move in time', () => {
    const refs = makeRefs();
    beginDrag(refs, spec({}), 7, at(refs, 4.5), 60);
    refs.fingerY.value += 9;
    updateDrag(refs);
    expect(refs.drag.offsetY.value).toBe(0);
  });
});

describe('the magnetic track', () => {
  const track: MagneticTrack = {
    row: 0, trackId: 'main', ids: ['a', 'b', 'c'], starts: [0, 2, 62], durations: [2, 60, 3],
  };
  const lift = spec({ layerId: 'b', layerType: 'video', start: 2, duration: 60, row: 0, barTop: 0 });

  it('opens the hole under the finger, even in the middle of a very long clip', () => {
    const refs = makeRefs({ magnetic: sv<MagneticTrack | null>(track), time: sv(30), duration: sv(65) });
    const finger = at(refs, 31);
    beginDrag(refs, { ...lift, grabX: 2900 }, 7, finger, 20);
    expect(refs.drag.insertIndex.value).toBe(1);
    expect(refs.compact.value).toBe(1);
    const holeLeft = refs.anchor.value + refs.drag.start.value * 100;
    const fingerContent = finger - VIEW / 2 + 3000;
    expect(holeLeft).toBeCloseTo(fingerContent - MAGNETIC_GAP / 2);
    expect(refs.ghostX.value).toBeCloseTo(holeLeft);
  });

  it('changes places as the finger moves, and drops at the start of the slot', () => {
    const refs = makeRefs({ magnetic: sv<MagneticTrack | null>(track), time: sv(30), duration: sv(65) });
    beginDrag(refs, { ...lift, grabX: 2900 }, 7, at(refs, 31), 20);
    refs.fingerX.value -= 110;
    updateDrag(refs);
    expect(dragInfo(refs, 'b')).toMatchObject({ insertIndex: 0, start: 0 });
    refs.fingerX.value += 110 + 160;
    updateDrag(refs);
    expect(dragInfo(refs, 'b')).toMatchObject({ insertIndex: 2, start: 5 });
  });

  it('gives the clip its full width back on an ordinary row', () => {
    const refs = makeRefs({ magnetic: sv<MagneticTrack | null>(track) });
    beginDrag(refs, { ...lift, layerId: 'c', start: 62, duration: 3 }, 7, 200, 20);
    refs.fingerY.value = 70;
    updateDrag(refs);
    expect(refs.compact.value).toBe(0);
    expect(refs.drag.insertIndex.value).toBe(-1);
    expect(dragInfo(refs, 'c').acceptedRowIndex).toBe(1);
  });
});

describe('trimming', () => {
  const trim = (more: Partial<DragSpec>) => spec({ mode: 'trimEnd', grabX: 0, min: 4.1, max: 7, ...more });

  it('moves one edge within the limits', () => {
    const refs = makeRefs();
    beginDrag(refs, trim({}), 7, at(refs, 6), 0);
    refs.fingerX.value += 50;
    updateDrag(refs);
    expect(refs.drag.duration.value).toBeCloseTo(2.5);
    expect(refs.drag.start.value).toBe(4);
    refs.fingerX.value += 900;
    updateDrag(refs);
    expect(refs.drag.duration.value).toBeCloseTo(3);
    refs.fingerX.value -= 5000;
    updateDrag(refs);
    expect(refs.drag.duration.value).toBeCloseTo(0.1);
  });

  it('keeps the end in place while the start moves', () => {
    const refs = makeRefs();
    beginDrag(refs, trim({ mode: 'trimStart', min: 3, max: 5.9 }), 7, at(refs, 4), 0);
    refs.fingerX.value += 70;
    updateDrag(refs);
    expect(refs.drag.start.value).toBeCloseTo(4.7);
    expect(refs.drag.start.value + refs.drag.duration.value).toBeCloseTo(6);
  });

  it('ignores snap targets beyond the limit', () => {
    const refs = makeRefs();
    beginDrag(refs, trim({}), 7, at(refs, 6), 0);
    refs.targets.value = [7.05];
    refs.fingerX.value += 102;
    updateDrag(refs);
    expect(refs.drag.duration.value).toBeCloseTo(3);
    expect(refs.drag.snapTime.value).toBe(-1);
  });
});

describe('auto-scroll', () => {
  it('starts only after a move towards the edge, carries the clip along, and stops with the drag', () => {
    const refs = makeRefs();
    beginDrag(refs, spec({ grabX: 0 }), 7, 390, 60);
    const start = refs.drag.start.value;
    run(5);
    expect(refs.time.value).toBe(5);
    refs.firstFingerX.value = 300;
    run(10);
    expect(refs.time.value).toBeGreaterThan(5);
    expect(refs.isScrubbing.value).toBe(true);
    expect(refs.drag.start.value - start).toBeCloseTo(refs.time.value - 5, 1);
    endDrag(refs);
    expect(refs.isScrubbing.value).toBe(false);
    expect(run()).toBeLessThan(3);
    expect(refs.ticking.value).toBe(false);
  });

  it('goes on past the end without moving the playhead there, and comes back', () => {
    const refs = makeRefs({ time: sv(20) });
    beginDrag(refs, spec({ start: 19, grabX: 0 }), 7, 200, 60);
    refs.fingerX.value = 395;
    run(30);
    expect(refs.time.value).toBe(20);
    expect(refs.overscroll.value).toBeGreaterThan(100);
    expect(refs.drag.start.value).toBeGreaterThan(22);
    endDrag(refs);
    const looking = 20 + refs.overscroll.value / 100;
    settle(refs, { x: [22, 2] }, null);
    expect(refs.overscroll.value).toBe(0);
    // The composition is 24 s long now, so the view can stay at the dropped clip.
    expect(refs.time.value).toBeCloseTo(Math.min(24, looking), 1);
  });

  it('returns to the end if the clip did not stay out there', () => {
    const refs = makeRefs({ time: sv(20), overscroll: sv(300) });
    settle(refs, { x: [18, 2] }, null);
    expect(refs.overscroll.value).toBe(0);
    expect(refs.time.value).toBe(20);
  });
});

describe('letting go', () => {
  it('holds the picture until the committed geometry arrives, then resets everything', () => {
    const refs = makeRefs();
    beginDrag(refs, spec({}), 7, at(refs, 4.5), 60);
    refs.fingerX.value += 60;
    updateDrag(refs);
    endDrag(refs);
    expect(refs.drag.mode.value).toBe('move');
    expect(refs.drag.start.value).toBeCloseTo(4.6);
    settle(refs, { x: [4.6, 2] }, null);
    expect(refs.drag.mode.value).toBe('none');
    expect(refs.drag.layerId.value).toBeNull();
    expect(refs.geometry.value).toEqual({ x: [4.6, 2] });
    expect(refs.version.value).toBe(1);
  });

  it('leaves nothing running when the timeline goes away', () => {
    const refs = makeRefs({ isScrubbing: sv(true) });
    beginDrag(refs, spec({}), 7, 395, 60);
    startFling(refs, 'x', 3000);
    stopEverything(refs);
    expect(run()).toBeLessThan(3);
    expect(refs.isScrubbing.value).toBe(false);
  });

  it('does not end a drag when geometry changes under it', () => {
    const refs = makeRefs();
    beginDrag(refs, spec({}), 7, at(refs, 4.5), 60);
    settle(refs, {}, null);
    expect(refs.drag.mode.value).toBe('move');
  });
});

describe('fling', () => {
  it('glides, stops on a whole frame and releases the decoder', () => {
    const refs = makeRefs({ isScrubbing: sv(true) });
    startFling(refs, 'x', 800);
    expect(run()).toBeLessThan(300);
    expect(refs.time.value).toBeGreaterThan(5.5);
    expect(refs.time.value * 30).toBeCloseTo(Math.round(refs.time.value * 30));
    expect(refs.isScrubbing.value).toBe(false);
  });

  it('ends at the first and last frame', () => {
    const refs = makeRefs({ isScrubbing: sv(true) });
    startFling(refs, 'x', -9000);
    run();
    expect(refs.time.value).toBe(0);
    startFling(refs, 'x', 90000);
    run();
    expect(refs.time.value).toBe(20);
  });

  it('scrolls rows within their range', () => {
    const refs = makeRefs({ maxScrollY: sv(120) });
    startFling(refs, 'y', 4000);
    run();
    expect(refs.scrollY.value).toBe(120);
    expect(refs.time.value).toBe(5);
  });

  it('can be caught', () => {
    const refs = makeRefs();
    startFling(refs, 'x', 2000);
    run(3);
    expect(stopFling(refs)).toBe(true);
    expect(stopFling(refs)).toBe(false);
    const caught = refs.time.value;
    run();
    expect(refs.time.value).toBe(caught);
  });
});
