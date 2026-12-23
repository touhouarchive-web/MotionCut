/**
 * One bake at a time. `setWanted` replaces the to-do list whenever the project
 * changes: a running bake nobody wants any more is cancelled. `require` adds
 * jobs that must finish (an export waits for them) whatever the list says.
 */
export type JobState =
  | { state: 'pending'; progress: number }
  | { state: 'ready' }
  | { state: 'error'; message: string };

export type QueueDeps<S extends { key: string }> = {
  run: (spec: S, onProgress: (p: number) => void, signal: AbortSignal) => Promise<void>;
  isReady: (spec: S) => boolean;
  onState: (key: string, state: JobState | null) => void;
};

export type BakeQueue<S extends { key: string }> = {
  setWanted: (specs: S[]) => void;
  /** Cancels and forgets jobs that aren't in `keys`, without starting any new ones. */
  keepOnly: (keys: ReadonlySet<string>) => void;
  require: (specs: S[], onProgress?: (p: number) => void, signal?: AbortSignal) => Promise<void>;
  /** Lets failed bakes run again. */
  retryFailed: () => void;
  isIdle: () => boolean;
};

type Waiter<S> = {
  specs: S[];
  onProgress: ((p: number) => void) | undefined;
  resolve: () => void;
  reject: (e: Error) => void;
};

/** A failure whose message is meant for the user. */
export class BakeError extends Error {}

export function abortError(): Error {
  const e = new Error('Cancelled');
  e.name = 'AbortError';
  return e;
}

export function createBakeQueue<S extends { key: string }>(deps: QueueDeps<S>): BakeQueue<S> {
  let wanted: S[] = [];
  let waiters: Waiter<S>[] = [];
  let running: { spec: S; abort: AbortController; progress: number } | null = null;
  const failed = new Map<string, string>();
  const announced = new Set<string>();

  const done = (spec: S): boolean => deps.isReady(spec);

  function needed(): S[] {
    const list = [...waiters.flatMap((w) => w.specs), ...wanted];
    const seen = new Set<string>();
    return list.filter((s) => !seen.has(s.key) && seen.add(s.key));
  }

  function announce(): void {
    const keys = new Set<string>();
    for (const spec of needed()) {
      keys.add(spec.key);
      const message = failed.get(spec.key);
      if (done(spec)) deps.onState(spec.key, { state: 'ready' });
      else if (message !== undefined) deps.onState(spec.key, { state: 'error', message });
      else deps.onState(spec.key, { state: 'pending', progress: running?.spec.key === spec.key ? running.progress : 0 });
      announced.add(spec.key);
    }
    for (const key of announced) {
      if (keys.has(key)) continue;
      announced.delete(key);
      deps.onState(key, null);
    }
  }

  function checkWaiters(): void {
    const open: Waiter<S>[] = [];
    for (const waiter of waiters) {
      const bad = waiter.specs.find((s) => !done(s) && failed.has(s.key));
      if (bad) {
        waiter.reject(new Error(failed.get(bad.key)));
        continue;
      }
      const ready = waiter.specs.filter(done).length;
      const part = running && waiter.specs.some((s) => s.key === running!.spec.key) ? running.progress : 0;
      waiter.onProgress?.(waiter.specs.length === 0 ? 1 : Math.min(1, (ready + part) / waiter.specs.length));
      if (ready === waiter.specs.length) waiter.resolve();
      else open.push(waiter);
    }
    waiters = open;
  }

  function pump(): void {
    if (running) return;
    const next = needed().find((s) => !done(s) && !failed.has(s.key));
    if (!next) return;
    const job = { spec: next, abort: new AbortController(), progress: 0 };
    running = job;
    announce();
    deps
      .run(
        next,
        (p) => {
          if (running !== job) return;
          job.progress = Math.max(job.progress, Math.min(1, p));
          deps.onState(next.key, { state: 'pending', progress: job.progress });
          checkWaiters();
        },
        job.abort.signal,
      )
      .then(
        () => undefined,
        (e: unknown) => {
          if (job.abort.signal.aborted) return;
          failed.set(next.key, e instanceof BakeError ? e.message : 'This clip could not be processed on this phone.');
        },
      )
      .then(() => {
        running = null;
        announce();
        checkWaiters();
        pump();
      });
  }

  function dropUnneeded(): void {
    if (running && !needed().some((s) => s.key === running!.spec.key)) running.abort.abort();
  }

  return {
    setWanted(specs) {
      wanted = specs;
      dropUnneeded();
      announce();
      pump();
    },
    keepOnly(keys) {
      const left = wanted.filter((s) => keys.has(s.key));
      if (left.length === wanted.length) return;
      wanted = left;
      dropUnneeded();
      announce();
    },
    require(specs, onProgress, signal) {
      if (signal?.aborted) return Promise.reject(abortError());
      for (const spec of specs) failed.delete(spec.key);
      return new Promise<void>((resolve, reject) => {
        const waiter: Waiter<S> = { specs, onProgress, resolve, reject };
        waiters.push(waiter);
        signal?.addEventListener('abort', () => {
          if (!waiters.includes(waiter)) return;
          waiters = waiters.filter((w) => w !== waiter);
          reject(abortError());
          dropUnneeded();
          announce();
        });
        checkWaiters();
        announce();
        pump();
      });
    },
    retryFailed() {
      if (failed.size === 0) return;
      failed.clear();
      announce();
      pump();
    },
    isIdle: () => running === null,
  };
}
