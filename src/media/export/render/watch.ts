/** Waiting for the export thread, which can't be interrupted from outside. Pure. */
import { FatalRenderError } from './loop';

export type WatchOptions = {
  /** Without a sign of life for this long, `interrupt` is called. */
  stuckMs: number;
  /** Gets a blocked call to return, if anything can. */
  interrupt: () => void;
  /** After a cancel there is no point in waiting that long. */
  isCancelled: () => boolean;
  /** The thread didn't come back even then. */
  onDead: () => void;
};

const TICK_MS = 500;
const CANCEL_MS = 1500;
const DEAD_MS = 12000;

/** The thread hangs inside the phone's own code. Nothing that runs on it will ever finish. */
export class DeadThreadError extends FatalRenderError {
  constructor() {
    super("The phone's video hardware stopped answering. Close MotionCut completely, open it again and export once more.");
  }
}

/**
 * Time is counted in ticks, not by the clock: Android freezes an app in the
 * background, and coming back after a minute doesn't mean that anything is stuck.
 */
export function watch<T>(work: Promise<T>, opts: WatchOptions): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let waited = 0;
    let cancelledFor = 0;
    let interruptedAt = -1;
    const timer = setInterval(() => {
      waited += TICK_MS;
      if (interruptedAt < 0) {
        if (opts.isCancelled()) cancelledFor += TICK_MS;
        if (waited < opts.stuckMs && cancelledFor < CANCEL_MS) return;
        interruptedAt = waited;
        opts.interrupt();
      } else if (waited - interruptedAt >= DEAD_MS) {
        clearInterval(timer);
        opts.onDead();
        reject(new DeadThreadError());
      }
    }, TICK_MS);
    work.then(
      (value) => {
        clearInterval(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearInterval(timer);
        reject(interruptedAt < 0 ? error : new Error('The video took too long to decode.'));
      },
    );
  });
}
