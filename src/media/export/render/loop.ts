/**
 * The export's main loop: opens each video just for the time it is on screen,
 * renders frame after frame, and copes with decoders that fail. Pure; the native
 * side is a `RenderBackend`, which tests replace with a fake.
 *
 * Because decoders are opened per clip and not per time window, a clip that is on
 * screen for ten minutes is decoded in one go, and clips that overlap (in a
 * transition, or as layers) simply have their decoders open side by side.
 */
import { nextChange, type RenderPlan, type RenderRun } from './plan';

export type RenderBackend = {
  /** `attempt` > 0 after a failure: start decoding further ahead of the first frame. */
  openRun: (run: RenderRun, fromFrame: number, attempt: number) => Promise<void>;
  closeRun: (id: string) => Promise<void>;
  /** Decodes frames [from, to) of an open run into memory, to be drawn after it is closed. */
  bufferRun: (id: string, from: number, to: number) => Promise<void>;
  dropBuffers: () => Promise<void>;
  loadImage: (assetId: string) => Promise<void>;
  freeImage: (assetId: string) => Promise<void>;
  /** Renders and encodes from `from`, stopping before `to` or after a moment. Returns the next frame. */
  render: (from: number, to: number) => Promise<number>;
  /** The next frame to render; tells how far a failed `render` got. */
  position: () => Promise<number>;
  wait: (ms: number) => Promise<void>;
};

/** A failure that trying again can't fix, such as a full disk or an encoder error. */
export class FatalRenderError extends Error {}

export class CancelledError extends Error {
  constructor() {
    super('Export cancelled');
  }
}

export type LoopOptions = {
  onProgress: (framesDone: number) => void;
  isCancelled: () => boolean;
  /** Videos that may be decoded at the same time to begin with. */
  maxOpen: number;
  /** Decoded pictures that fit in memory when there are more videos than decoders. */
  bufferFrames: number;
  /** Turns a failure into something the user can act on. */
  describeFailure?: (run: RenderRun | null, frame: number, cause: unknown) => Error;
  /** Hears of failures that were overcome, which otherwise only show as a slow export. */
  onTrouble?: (what: string) => void;
};

const textOf = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/** Tries per frame with a single decoder; with several open, their number goes down first. */
const MAX_ATTEMPTS = 3;

export async function runRenderLoop(plan: RenderPlan, backend: RenderBackend, opts: LoopOptions): Promise<void> {
  const open = new Set<string>();
  const images = new Set<string>();
  let maxOpen = Math.max(1, opts.maxOpen);
  let frame = 0;
  let attempt = 0;
  let failedAt = -1;

  const closeAllBut = async (keep: RenderRun[]): Promise<void> => {
    for (const id of [...open]) {
      if (keep.some((r) => r.id === id)) continue;
      open.delete(id);
      await backend.closeRun(id);
    }
  };

  const failed = async (run: RenderRun | null, cause: unknown): Promise<void> => {
    if (cause instanceof FatalRenderError || cause instanceof CancelledError) throw cause;
    const together = open.size;
    await closeAllBut([]);
    await backend.dropBuffers();
    frame = Math.max(frame, await backend.position());
    attempt = failedAt === frame ? attempt + 1 : 1;
    failedAt = frame;
    // Some phones don't refuse a decoder too many, but break one that is running.
    if (attempt > 1 && together > 1) maxOpen = Math.min(maxOpen, together - 1);
    opts.onTrouble?.(`${run?.uri.split('/').pop() ?? 'a video'} at frame ${frame}, ${together} open, try ${attempt}: ${textOf(cause)}`);
    if (attempt >= MAX_ATTEMPTS && together <= 1) throw opts.describeFailure?.(run, frame, cause) ?? cause;
    // Other apps, or our own preview, may just be letting go of a decoder.
    await backend.wait(250 * attempt);
  };

  /** Opens a run. False if it didn't work; the caller starts over then. */
  const tryOpen = async (run: RenderRun): Promise<boolean> => {
    if (open.has(run.id)) return true;
    for (let round = 0; ; round++) {
      try {
        await backend.openRun(run, frame, attempt);
        open.add(run.id);
        return true;
      } catch (e) {
        if (open.size === 0 || e instanceof FatalRenderError) {
          await failed(run, e);
          return false;
        }
        await backend.closeRun(run.id);
        if (round > 0) {
          // Most likely out of decoders: make do with the ones we got.
          maxOpen = open.size;
          opts.onTrouble?.(`only ${maxOpen} videos can be decoded at once: ${textOf(e)}`);
          return false;
        }
        // A decoder that was just closed takes a moment to become free.
        await backend.wait(200);
      }
    }
  };

  while (frame < plan.frameCount) {
    if (opts.isCancelled()) throw new CancelledError();
    const at = frame;
    const until = nextChange(plan, at);
    const needed = plan.runs.filter((r) => r.firstFrame <= at && at < r.endFrame);
    // Longest first: those profit most from a decoder of their own.
    needed.sort((a, b) => b.endFrame - a.endFrame);

    for (const id of [...images]) {
      if (plan.images.some((u) => u.assetId === id && u.endFrame > at && u.firstFrame <= at)) continue;
      images.delete(id);
      await backend.freeImage(id);
    }
    for (const use of plan.images) {
      if (use.firstFrame > at || use.endFrame <= at || images.has(use.assetId)) continue;
      images.add(use.assetId);
      await backend.loadImage(use.assetId);
    }

    const enough = needed.length <= maxOpen;
    const own = enough ? needed : needed.slice(0, maxOpen - 1);
    const sharing = enough ? [] : needed.slice(maxOpen - 1);
    await closeAllBut(own);

    let ready = true;
    for (const run of own) {
      ready = await tryOpen(run);
      if (!ready) break;
    }
    if (!ready) continue;

    let to = until;
    if (sharing.length > 0) {
      // More videos than decoders: one decoder goes round, a few frames each.
      to = Math.min(until, at + Math.max(1, Math.floor(opts.bufferFrames / sharing.length)));
      for (const run of sharing) {
        if (opts.isCancelled()) throw new CancelledError();
        ready = await tryOpen(run);
        if (!ready) break;
        try {
          await backend.bufferRun(run.id, at, to);
        } catch (e) {
          await failed(run, e);
          ready = false;
          break;
        }
        open.delete(run.id);
        await backend.closeRun(run.id);
      }
      if (!ready) {
        await backend.dropBuffers();
        continue;
      }
    }

    try {
      while (frame < to) {
        if (opts.isCancelled()) throw new CancelledError();
        frame = await backend.render(frame, to);
        opts.onProgress(frame);
      }
      attempt = 0;
    } catch (e) {
      await failed(needed[0] ?? null, e);
      continue;
    }
    if (sharing.length > 0) await backend.dropBuffers();
  }
  await closeAllBut([]);
  for (const id of images) await backend.freeImage(id);
}
