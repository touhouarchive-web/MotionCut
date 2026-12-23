import { describe, expect, it } from 'vitest';

import { logDraw, logFrame, logLine, newPace, newPaceLog, paceDraws, paceFrame, paceRests, QUALITY } from './previewPace';
import type { Pace } from './previewPace';

const VSYNC = 1000 / 60;

/**
 * A phone: a frame takes `cost(quality)` ms, and the next one starts at the
 * first beat of the screen after that. Pictures come at `fps`.
 */
function play(p: Pace, seconds: number, cost: (quality: number, t: number) => number, fps = 60, from = 0) {
  let ts = from;
  let picture = -1;
  let drawn = 0;
  let changes = 0;
  const steps: string[] = [];
  while (ts < from + seconds * 1000) {
    if (paceFrame(p, ts, fps <= 30)) {
      changes++;
      steps.push(`${QUALITY[p.level]}${p.half ? ' half' : ''}`);
    }
    const now = Math.floor((ts / 1000) * fps + 1e-6);
    let busy = 1;
    if (now !== picture && paceDraws(p, ts)) {
      picture = now;
      p.drawnAt = ts;
      drawn++;
      busy = cost(QUALITY[p.level]!, (ts - from) / 1000);
    }
    ts += Math.max(1, Math.ceil(busy / VSYNC - 1e-6)) * VSYNC;
  }
  return { fps: drawn / seconds, changes, steps, end: ts };
}

describe('preview pace', () => {
  it('leaves a phone that keeps up alone', () => {
    const p = newPace();
    const run = play(p, 10, () => 9);
    expect(run.changes).toBe(0);
    expect(run.fps).toBeCloseTo(60, 0);
  });

  it('ignores a hiccup now and then', () => {
    const p = newPace();
    let next = 0.5;
    const run = play(p, 10, (_, t) => {
      if (t < next) return 9;
      next += 1;
      return 120;
    });
    expect(run.changes).toBe(0);
  });

  it('lowers the resolution until frames are in time, within a second, and stays there', () => {
    const p = newPace();
    // 5 ms that don't depend on pixels, 30 that do.
    const run = play(p, 1, (q) => 5 + 30 * q * q);
    expect(QUALITY[p.level]).toBe(0.5);
    expect(p.half).toBe(false);
    const later = play(p, 20, (q) => 5 + 30 * q * q, 60, run.end);
    expect(later.fps).toBeGreaterThan(55);
    // It tries the next better one now and then, more and more rarely.
    expect(later.changes).toBeLessThanOrEqual(8);
  });

  it('goes back up when the heavy part is over', () => {
    const p = newPace();
    const run = play(p, 2, (q) => 5 + 60 * q * q);
    expect(p.level).toBeGreaterThan(0);
    play(p, 40, () => 6, 60, run.end);
    expect(p.level).toBe(0);
    expect(p.half).toBe(false);
  });

  it('settles for a steady 30 when pixels are not what takes the time', () => {
    const p = newPace();
    const run = play(p, 3, () => 24);
    expect(p.half).toBe(true);
    expect(QUALITY[p.level]).toBeGreaterThanOrEqual(0.75);
    const later = play(p, 5, () => 24, 60, run.end);
    expect(later.fps).toBeGreaterThan(28);
    expect(later.changes).toBe(0);
  });

  it('is content with every picture of a 30 fps project, but frees the screen if half the resolution does it', () => {
    const p = newPace();
    const run = play(p, 6, (q) => 4 + 28 * q * q, 30);
    expect(run.fps).toBeCloseTo(30, 0);
    expect(QUALITY[p.level]).toBeGreaterThanOrEqual(0.5);
    const q = newPace();
    play(q, 6, () => 30, 30);
    expect(QUALITY[q.level]).toBeGreaterThanOrEqual(0.5);
    expect(q.half).toBe(false);
  });

  it('drops two steps at once when it is very slow', () => {
    const p = newPace();
    play(p, 0.7, (q) => 110 * q * q);
    expect(p.level).toBeGreaterThanOrEqual(2);
  });

  it('does not count the time at rest', () => {
    const p = newPace();
    for (let i = 0; i < 30; i++) {
      const from = i * 5000;
      play(p, 0.3, () => 5, 60, from);
      paceRests(p);
    }
    expect(p.level).toBe(0);
  });

  it('reports playback every few seconds and at the end', () => {
    const p = newPace();
    const log = newPaceLog();
    const lines: string[] = [];
    let ts = 0;
    const tick = (ended: boolean) => {
      logFrame(log, p, ts, ts === 0 ? 0 : 20);
      logDraw(log, 4);
      const line = logLine(log, p, ts, ended, 605, 1075, 12);
      if (line) lines.push(line);
      ts += 20;
    };
    for (let i = 0; i < 300; i++) tick(false);
    p.level = 1;
    for (let i = 0; i < 100; i++) tick(false);
    tick(true);
    expect(lines).toHaveLength(2);
    expect(lines[0]).toContain('605x1075, 12 layers: frames 20.0 ms');
    expect(lines[0]).toContain('effects at 100%');
    expect(lines[1]).toMatch(/75% for \d+% of the time/);
    expect(logLine(log, p, ts, true, 1, 1, 0)).toBe('');
  });
});
