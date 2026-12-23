import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FatalRenderError } from './loop';
import { watch, type WatchOptions } from './watch';

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

function setup(over: Partial<WatchOptions> = {}) {
  const calls = { interrupted: 0, dead: 0 };
  let resolve!: (v: string) => void;
  let reject!: (e: Error) => void;
  const work = new Promise<string>((a, b) => {
    resolve = a;
    reject = b;
  });
  const result = watch(work, {
    stuckMs: 20000,
    isCancelled: () => false,
    interrupt: () => void calls.interrupted++,
    onDead: () => void calls.dead++,
    ...over,
  }).then(
    (value) => ({ value, error: null }),
    (error: Error) => ({ value: null, error }),
  );
  return { calls, resolve, reject, result };
}

describe('watch', () => {
  it('passes results and errors on, and stops its timer', async () => {
    const good = setup();
    good.resolve('ok');
    expect((await good.result).value).toBe('ok');
    const bad = setup();
    bad.reject(new Error('codec died'));
    expect((await bad.result).error!.message).toBe('codec died');
    expect(vi.getTimerCount()).toBe(0);
  });

  it('interrupts work that hangs, and explains the error that follows', async () => {
    const { calls, reject, result } = setup({ interrupt: () => reject(new Error('CancellationException')) });
    await vi.advanceTimersByTimeAsync(20500);
    expect((await result).error!.message).toBe('The video took too long to decode.');
    expect(calls.dead).toBe(0);
  });

  it('does not wait that long after a cancel', async () => {
    let cancelled = false;
    const { calls } = setup({ isCancelled: () => cancelled });
    await vi.advanceTimersByTimeAsync(5000);
    expect(calls.interrupted).toBe(0);
    cancelled = true;
    await vi.advanceTimersByTimeAsync(2000);
    expect(calls.interrupted).toBe(1);
  });

  it('gives up on a thread that never comes back', async () => {
    const { calls, result } = setup();
    await vi.advanceTimersByTimeAsync(40000);
    const { error } = await result;
    expect(error).toBeInstanceOf(FatalRenderError);
    expect(error!.message).toMatch(/open it again/);
    expect(calls).toEqual({ interrupted: 1, dead: 1 });
    expect(vi.getTimerCount()).toBe(0);
  });
});
