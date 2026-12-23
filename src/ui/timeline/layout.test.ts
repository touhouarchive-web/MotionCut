import { describe, expect, it } from 'vitest';

import {
  cutButton,
  autoScrollSpeed,
  barLevel,
  clampPps,
  closedStart,
  closestKnown,
  decayStep,
  diamondHitWidth,
  filmTiles,
  handleInset,
  HANDLE_HIT,
  layoutRows,
  liveDuration,
  magneticOffset,
  magneticSlot,
  type MagneticTrack,
  MAX_PPS,
  MIN_PPS,
  nearestAcceptingRow,
  nearestIndex,
  needsRelayout,
  overlaps,
  peakBetween,
  rowAt,
  rowFraction,
  rulerLabel,
  rulerRange,
  rulerStep,
  scrollIntoView,
  thinOut,
  thumbTime,
  tickScale,
  timecode,
  trimOffset,
  visibleRows,
  windowIndex,
  windowRange,
} from './layout';

describe('zoom', () => {
  it('stays in range and survives bad input', () => {
    expect(clampPps(1)).toBe(MIN_PPS);
    expect(clampPps(1e9)).toBe(MAX_PPS);
    expect(clampPps(NaN)).toBe(MIN_PPS);
    expect(clampPps(80)).toBe(80);
  });

  it('asks for a new layout before thumbnails look stretched, in both directions', () => {
    expect(needsRelayout(100, 100)).toBe(false);
    expect(needsRelayout(149, 100)).toBe(false);
    expect(needsRelayout(150, 100)).toBe(true);
    expect(needsRelayout(66, 100)).toBe(true);
  });
});

describe('horizontal window', () => {
  const viewport = 400;

  it('always covers the viewport plus a screen each side, at every zoom', () => {
    for (const pps of [4, 37, 80, 600]) {
      for (let t = 0; t < 60; t += 0.37) {
        const { from, to } = windowRange(windowIndex(t, pps, viewport), pps, viewport);
        expect(from).toBeLessThanOrEqual(t - (1.5 * viewport) / pps + 1e-9);
        expect(to).toBeGreaterThanOrEqual(t + (1.5 * viewport) / pps - 1e-9);
      }
    }
  });

  it('still covers the screen when zoomed out as far as the next relayout', () => {
    const { from, to } = windowRange(windowIndex(10, 90, viewport), 90, viewport);
    expect(from).toBeLessThan(10 - viewport / 2 / 60);
    expect(to).toBeGreaterThan(10 + viewport / 2 / 60);
  });

  it('changes at most once per half screen', () => {
    const steps = new Set<number>();
    for (let px = 0; px <= 4000; px++) steps.add(windowIndex(px / 50, 50, viewport));
    expect(steps.size).toBeLessThanOrEqual(4000 / (viewport / 2) + 1);
  });

  it('mounts few of 200 clips', () => {
    const { from, to } = windowRange(windowIndex(300, 80, viewport), 80, viewport);
    const mounted = Array.from({ length: 200 }, (_, i) => i * 3).filter((s) => overlaps(s, s + 3, from, to));
    expect(mounted.length).toBeLessThanOrEqual(8);
    expect(mounted.length).toBeGreaterThan(4);
  });
});

describe('rows', () => {
  const { rows, height } = layoutRows(
    [{ id: 'a', height: 50 }, { id: 'b', height: 30, gap: 10 }, { id: 'c', height: 30, gap: 10 }],
    4,
    20,
  );

  it('stacks heights, gaps and padding', () => {
    expect(rows.map((r) => r.top)).toEqual([4, 64, 104]);
    expect(rows.map((r) => r.index)).toEqual([0, 1, 2]);
    expect(height).toBe(154);
  });

  it('finds the row under a point; gaps go to the nearer row', () => {
    expect(rowAt(rows, 0)).toBe(-1);
    expect(rowAt(rows, 4)).toBe(0);
    expect(rowAt(rows, 58)).toBe(0);
    expect(rowAt(rows, 61)).toBe(1);
    expect(rowAt(rows, 134)).toBe(2);
    expect(rowAt(rows, 135)).toBe(3);
    expect(rowAt([], 10)).toBe(-1);
  });

  it('gives the position inside a row', () => {
    expect(rowFraction(rows, 0, 29)).toBe(0.5);
    expect(rowFraction(rows, 1, 0)).toBe(0);
    expect(rowFraction(rows, -1, 0)).toBe(0);
    expect(rowFraction(rows, 3, 999)).toBe(1);
  });

  it('drops land on the nearest row that takes the layer', () => {
    const lanes = layoutRows([
      { id: 'main', height: 50, accepts: ['video', 'image'] },
      { id: 'audio', height: 30, accepts: ['audio'] },
      { id: 'add', height: 30, accepts: [] },
      { id: 'text', height: 30 },
    ]).rows;
    expect(nearestAcceptingRow(lanes, 1, 'audio', 1)).toBe(1);
    expect(nearestAcceptingRow(lanes, 3, 'audio', 1)).toBe(3);
    expect(nearestAcceptingRow(lanes, 2, 'video', 0)).toBe(3);
    expect(nearestAcceptingRow(lanes, 1, 'video', 3)).toBe(0);
    expect(nearestAcceptingRow(lanes, -1, 'video', 3)).toBe(0);
    expect(nearestAcceptingRow(lanes, 99, 'text', 0)).toBe(3);
    expect(nearestAcceptingRow([{ accepts: [] }], 0, 'text', 0)).toBe(0);
    expect(nearestAcceptingRow([], 0, 'text', 5)).toBe(5);
  });

  it('mounts only rows near the viewport out of 60', () => {
    const many = layoutRows(Array.from({ length: 60 }, (_, i) => ({ id: `${i}`, height: 40 }))).rows;
    expect(visibleRows(many, 0, 200, 200)).toEqual({ first: 0, last: 10 });
    expect(visibleRows(many, 1000, 200, 200)).toEqual({ first: 19, last: 35 });
    expect(visibleRows([], 0, 200, 0)).toEqual({ first: 0, last: -1 });
  });

  it('scrolls the least needed to show a row', () => {
    expect(scrollIntoView(0, 200, 50, 40, 1000)).toBe(0);
    expect(scrollIntoView(0, 200, 300, 40, 1000)).toBe(148);
    expect(scrollIntoView(400, 200, 300, 40, 1000)).toBe(292);
    expect(scrollIntoView(400, 200, 0, 40, 1000)).toBe(0);
    expect(scrollIntoView(0, 200, 990, 40, 830)).toBe(830);
  });
});

describe('fling and auto-scroll', () => {
  it('travels the same distance at any frame rate', () => {
    const travel = (dt: number) => {
      let v = 2000;
      let x = 0;
      for (let t = 0; t < 960; t += dt) {
        const step = decayStep(v, dt);
        v = step.velocity;
        x += step.distance;
      }
      return x;
    };
    expect(travel(8)).toBeCloseTo(travel(16), 6);
    expect(travel(16)).toBeGreaterThan(300);
    expect(decayStep(-500, 16).distance).toBeLessThan(0);
  });

  it('only scrolls near the edges and faster further in', () => {
    expect(autoScrollSpeed(200, 400)).toBe(0);
    expect(autoScrollSpeed(60, 400)).toBe(0);
    expect(autoScrollSpeed(30, 400)).toBeLessThan(0);
    expect(autoScrollSpeed(0, 400)).toBeLessThan(autoScrollSpeed(30, 400));
    expect(autoScrollSpeed(-500, 400)).toBe(autoScrollSpeed(0, 400));
    expect(autoScrollSpeed(390, 400)).toBeGreaterThan(0);
    expect(autoScrollSpeed(5, 0)).toBe(0);
  });
});

describe('nearestIndex', () => {
  it('finds the closest entry of a sorted list', () => {
    expect(nearestIndex([], 3)).toBe(-1);
    expect(nearestIndex([1], 3)).toBe(0);
    expect(nearestIndex([0, 1, 2, 10], 1.4)).toBe(1);
    expect(nearestIndex([0, 1, 2, 10], 1.6)).toBe(2);
    expect(nearestIndex([0, 1, 2, 10], 99)).toBe(3);
    expect(nearestIndex([0, 1, 2, 10], -5)).toBe(0);
  });
});

describe('magnetic track', () => {
  const track: MagneticTrack = {
    row: 0,
    trackId: 't',
    ids: ['a', 'b', 'c', 'd'],
    starts: [0, 2, 6, 7],
    durations: [2, 4, 1, 3],
  };
  const pps = 100;
  const gap = 56;

  it('closes up around the lifted clip', () => {
    expect([0, 1, 2, 3].map((slot) => closedStart(track, 1, slot))).toEqual([0, 2, 3, 6]);
    expect([0, 1, 2, 3, 4].map((slot) => closedStart(track, -1, slot))).toEqual([0, 2, 6, 7, 10]);
  });

  it('keeps every clip in its own slot at pick-up, wherever the finger is', () => {
    track.ids.forEach((_, i) => {
      const holeLeft = track.starts[i]! * pps;
      expect(magneticSlot(track, i, pps, holeLeft)).toBe(i);
    });
  });

  it('moves on when the lifted clip passes the middle of a neighbour', () => {
    expect(magneticSlot(track, 1, pps, 99)).toBe(0);
    expect(magneticSlot(track, 1, pps, 101)).toBe(1);
    expect(magneticSlot(track, 1, pps, 251)).toBe(2);
    expect(magneticSlot(track, 1, pps, 9999)).toBe(3);
    expect(magneticSlot(track, -1, pps, -50)).toBe(0);
  });

  it('draws the others side by side with one hole', () => {
    for (const lifted of [0, 1, 2, 3]) {
      for (const slot of [0, 1, 2, 3]) {
        const width = track.durations[lifted]! * pps;
        const boxes = track.ids
          .map((_, i) => i)
          .filter((i) => i !== lifted)
          .map((i) => {
            const left = track.starts[i]! * pps + magneticOffset(i, lifted, slot, width, gap, 0);
            return { left, right: left + track.durations[i]! * pps };
          });
        const holes = boxes.map((b, k) => b.left - (k === 0 ? 0 : boxes[k - 1]!.right));
        expect(holes.filter((h) => Math.abs(h - gap) < 1e-9).length).toBe(slot === 3 ? 0 : 1);
        expect(holes.every((h) => Math.abs(h) < 1e-9 || Math.abs(h - gap) < 1e-9)).toBe(true);
        if (slot < 3) expect(holes[slot]).toBeCloseTo(gap);
      }
    }
  });

  it('pushes neighbours along while an edge is trimmed', () => {
    expect([0, 1, 2, 3].map((i) => trimOffset(i, 1, 'trimEnd', 0, 40))).toEqual([0, 0, 40, 40]);
    expect([0, 1, 2, 3].map((i) => trimOffset(i, 1, 'trimStart', -30, 0))).toEqual([-30, 0, 0, 0]);
    expect(trimOffset(2, -1, 'trimEnd', 0, 40)).toBe(0);
  });
});

describe('touch areas', () => {
  it('leaves room to tap a clip between two transition buttons', () => {
    for (let width = 1; width < 400; width += 1) {
      const button = cutButton(width);
      if (!button) continue;
      expect(width - button.hit).toBeGreaterThanOrEqual(16);
      expect(button.face).toBeLessThan(width / 3);
    }
    expect([cutButton(20), cutButton(50)?.face, cutButton(144)?.face]).toEqual([null, 10, 22]);
  });


  it('leaves the middle of a short clip free, and gives handles at least 40 dp', () => {
    for (const width of [3, 20, 30, 52, 400]) {
      const inset = handleInset(width);
      expect(width - 2 * inset).toBeGreaterThanOrEqual(Math.min(width, 24) - 1e-9);
      expect(HANDLE_HIT).toBeGreaterThanOrEqual(40);
    }
  });

  it('narrows diamonds that are close together', () => {
    expect(diamondHitWidth(Infinity, Infinity, 10)).toBe(32);
    expect(diamondHitWidth(18, 200, 10)).toBe(18);
    expect(diamondHitWidth(4, 200, 10)).toBe(10);
  });
});

describe('ruler', () => {
  it('keeps labels readable and ticks apart at every zoom and frame rate', () => {
    for (const fps of [24, 25, 30, 50, 60]) {
      for (let pps = MIN_PPS; pps <= MAX_PPS; pps *= 1.07) {
        const { major, parts } = rulerStep(pps, fps);
        expect(major * pps).toBeGreaterThanOrEqual(64);
        expect((major * pps) / parts).toBeGreaterThanOrEqual(7);
        // Labels fall on whole frames.
        expect(Math.abs(major * fps - Math.round(major * fps))).toBeLessThan(1e-9);
      }
    }
  });

  it('goes from frames to seconds to minutes', () => {
    expect(rulerStep(600, 30).major).toBeLessThan(1);
    expect(rulerStep(80, 30).major).toBe(1);
    expect(rulerStep(4, 30).major).toBe(30);
  });

  it('has three kinds of ticks that nest and never crowd', () => {
    for (const fps of [24, 25, 30, 50, 60]) {
      for (let pps = MIN_PPS; pps <= MAX_PPS; pps *= 1.07) {
        const { short, medium, long } = tickScale(pps, fps);
        expect(short * pps).toBeGreaterThanOrEqual(3.2);
        expect(short * medium * pps).toBeGreaterThanOrEqual(34);
        expect(medium).toBeGreaterThanOrEqual(2);
        expect(long % medium).toBe(0);
        expect(long / medium).toBeGreaterThanOrEqual(2);
        expect(Math.abs(short * fps - Math.round(short * fps))).toBeLessThan(1e-9);
      }
    }
    // The reference: at 100 px/s and 60 fps, two frames, half a second, a second.
    const { short, medium, long } = tickScale(100, 60);
    expect([short * 60, short * medium, short * long].map((v) => +v.toFixed(6))).toEqual([2, 0.5, 1]);
  });

  it('labels only what exists', () => {
    expect(rulerRange(-5, 12, 100, 5)).toEqual({ first: 0, last: 2 });
    expect(rulerRange(40, 80, 61, 5)).toEqual({ first: 8, last: 12 });
  });

  it('writes times', () => {
    expect(rulerLabel(0, 30)).toBe('00:00');
    expect(rulerLabel(75, 30)).toBe('01:15');
    expect(rulerLabel(3600, 30)).toBe('1:00:00');
    expect(rulerLabel(1 + 10 / 30, 30)).toBe('10f');
    expect(timecode(3.4, 30, true)).toBe('00:03:12');
    expect(timecode(3.4, 30, false)).toBe('00:03');
    expect(timecode(-1, 30, true)).toBe('00:00:00');
    expect(timecode(3661.5, 30, true)).toBe('1:01:01:15');
    expect(liveDuration(3.24)).toBe('3.2s');
    expect(liveDuration(59.96)).toBe('1:00.0');
    expect(liveDuration(65.43)).toBe('1:05.4');
  });
});

describe('film strip', () => {
  it('covers the range without gaps and keeps tiles in place while scrolling', () => {
    const tiles = filmTiles(1, 5, 80, 60);
    expect(tiles[0]!.x).toBeLessThanOrEqual(80);
    expect(tiles.at(-1)!.x + 60).toBeGreaterThanOrEqual(400);
    tiles.forEach((t, i) => expect(t.x).toBe(tiles[0]!.x + i * 60));
    const later = filmTiles(2, 6, 80, 60);
    const shared = later.find((t) => t.key === tiles.at(-1)!.key);
    expect(shared).toEqual(tiles.at(-1));
  });

  it('reaches before the start when there is spare media', () => {
    expect(filmTiles(-1, 1, 80, 40)[0]!.x).toBe(-80);
  });

  it('gives nothing for an empty range', () => {
    expect(filmTiles(2, 2, 80, 60)).toEqual([]);
    expect(filmTiles(0, 1, 0, 60)).toEqual([]);
  });

  it('asks for few different thumbnails while zooming', () => {
    const asked = new Set<number>();
    for (let pps = 40; pps < 80; pps += 1) {
      for (const tile of filmTiles(0, 10, pps, 50)) asked.add(thumbTime(tile.localTime, 50 / pps, 10));
    }
    expect(asked.size).toBeLessThanOrEqual(24);
    expect(Math.max(...asked)).toBeLessThan(10);
    expect(thumbTime(-3, 1, 10)).toBe(0);
  });

  it('shows the closest thumbnail that exists', () => {
    expect(closestKnown([], 3)).toBeNull();
    expect(closestKnown([0, 4, 8], 5)).toBe(4);
  });
});

describe('waveform', () => {
  const peaks = [0.1, 0.9, 0.3, 0.2];
  it('takes the loudest bucket, also backwards and outside the file', () => {
    expect(peakBetween(peaks, 2, 0, 0.5)).toBe(0.1);
    expect(peakBetween(peaks, 2, 0, 2)).toBe(0.9);
    expect(peakBetween(peaks, 2, 2, 1)).toBe(0.3);
    expect(peakBetween(peaks, 2, 50, 60)).toBe(0);
    expect(peakBetween(peaks, 2, -9, -5)).toBe(0);
    expect(peakBetween([], 2, 0, 1)).toBe(0);
  });

  it('follows volume and fades', () => {
    expect(barLevel(1, 1, 5, 10, 0, 0)).toBe(1);
    expect(barLevel(1, 0, 5, 10, 0, 0)).toBe(0);
    expect(barLevel(0.5, 10, 5, 10, 0, 0)).toBe(1);
    expect(barLevel(1, 1, 0, 10, 1, 0)).toBe(0);
    expect(barLevel(1, 1, 10, 10, 0, 2)).toBe(0);
    expect(barLevel(1, 1, 0.5, 10, 1, 0)).toBeLessThan(1);
  });

  it('thins out crowded times', () => {
    expect(thinOut([0, 0.1, 0.2, 1, 5], 0, 2, 0.15)).toEqual([0, 0.2, 1]);
  });
});
