/**
 * Saves a while after the last change, but not later than `maxWait` after the
 * first one, and at once when told to. Never runs two saves at the same time.
 */
export type Autosaver<T> = {
  changed: (value: T) => void;
  /** Saves what is waiting, now. Resolves when it is on disk. */
  flush: () => Promise<void>;
  /** The value is on disk already (saved by someone else). */
  saved: (value: T) => void;
  dispose: () => void;
};

export function createAutosaver<T>(opts: {
  save: (value: T) => Promise<void> | void;
  onError: (error: unknown) => void;
  delay: number;
  maxWait: number;
  /** Wait before trying a failed save again. */
  retry: number;
}): Autosaver<T> {
  let waiting: { value: T } | null = null;
  let last: { value: T } | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let firstChange = 0;
  let running: Promise<void> | null = null;

  const stop = (): void => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
  };

  const schedule = (ms: number): void => {
    stop();
    timer = setTimeout(() => void flush(), ms);
  };

  async function flush(): Promise<void> {
    stop();
    while (running) await running;
    if (!waiting) return;
    const item = waiting;
    waiting = null;
    const work = (async () => {
      try {
        await opts.save(item.value);
        last = item;
      } catch (e) {
        opts.onError(e);
        // Keep it, unless something newer has come in.
        waiting ??= item;
        if (timer === null) schedule(opts.retry);
      }
    })();
    running = work;
    await work;
    running = null;
  }

  return {
    changed(value) {
      if (last && Object.is(last.value, value)) {
        // An undo back to the saved state.
        waiting = null;
        stop();
        return;
      }
      const now = Date.now();
      if (!waiting) firstChange = now;
      waiting = { value };
      schedule(Math.max(0, Math.min(opts.delay, firstChange + opts.maxWait - now)));
    },
    flush,
    saved(value) {
      last = { value };
      if (waiting && Object.is(waiting.value, value)) {
        waiting = null;
        stop();
      }
    },
    dispose() {
      stop();
      waiting = null;
    },
  };
}
