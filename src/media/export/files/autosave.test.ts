import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAutosaver } from './autosave';

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

function setup(save?: (v: number) => Promise<void>) {
  const saved: number[] = [];
  const errors: unknown[] = [];
  const saver = createAutosaver<number>({
    save: save ?? (async (v) => void saved.push(v)),
    onError: (e) => errors.push(e),
    delay: 800,
    maxWait: 5000,
    retry: 3000,
  });
  return { saver, saved, errors };
}

describe('createAutosaver', () => {
  it('saves once, after the changes stop', async () => {
    const { saver, saved } = setup();
    for (let i = 1; i <= 5; i++) {
      saver.changed(i);
      await vi.advanceTimersByTimeAsync(300);
    }
    expect(saved).toEqual([]);
    await vi.advanceTimersByTimeAsync(800);
    expect(saved).toEqual([5]);
  });

  it('does not wait forever while changes keep coming', async () => {
    const { saver, saved } = setup();
    for (let i = 1; i <= 60; i++) {
      saver.changed(i);
      await vi.advanceTimersByTimeAsync(100);
    }
    expect(saved.length).toBeGreaterThanOrEqual(1);
  });

  it('saves at once on flush and not a second time', async () => {
    const { saver, saved } = setup();
    saver.changed(1);
    await saver.flush();
    expect(saved).toEqual([1]);
    await vi.advanceTimersByTimeAsync(10000);
    expect(saved).toEqual([1]);
    await saver.flush();
    expect(saved).toEqual([1]);
  });

  it('skips a value that was saved elsewhere or undone back to the saved one', async () => {
    const { saver, saved } = setup();
    saver.changed(1);
    saver.saved(1);
    await vi.advanceTimersByTimeAsync(2000);
    saver.changed(2);
    saver.changed(1);
    await vi.advanceTimersByTimeAsync(2000);
    expect(saved).toEqual([]);
  });

  it('never overlaps saves and keeps the newest value', async () => {
    let active = 0;
    let most = 0;
    const saved: number[] = [];
    const { saver } = setup(async (v) => {
      most = Math.max(most, ++active);
      await new Promise((r) => setTimeout(r, 1000));
      saved.push(v);
      active--;
    });
    saver.changed(1);
    await vi.advanceTimersByTimeAsync(900);
    saver.changed(2);
    saver.changed(3);
    await vi.advanceTimersByTimeAsync(5000);
    expect(saved).toEqual([1, 3]);
    expect(most).toBe(1);
  });

  it('tries again after a failure', async () => {
    let fail = true;
    const saved: number[] = [];
    const { saver, errors } = setup(async (v) => {
      if (fail) throw new Error('disk full');
      saved.push(v);
    });
    saver.changed(7);
    await vi.advanceTimersByTimeAsync(900);
    expect(errors).toHaveLength(1);
    fail = false;
    await vi.advanceTimersByTimeAsync(3100);
    expect(saved).toEqual([7]);
  });
});
