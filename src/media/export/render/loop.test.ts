import { describe, expect, it } from 'vitest';
import type { VideoClip } from '../../playback/clips';
import { CancelledError, FatalRenderError, runRenderLoop, type LoopOptions, type RenderBackend } from './loop';
import { nextChange, type ImageUse, type RenderPlan, type RenderRun } from './plan';

const FPS = 30;

function run(id: string, firstFrame: number, endFrame: number): RenderRun {
  const from = firstFrame / FPS;
  const to = endFrame / FPS;
  return { id, clips: [{ keys: [id] } as VideoClip], uri: `file:///${id}.mp4`, from, to, z: 0, firstFrame, endFrame, fileFrom: 0, fileTo: to - from };
}

function plan(frameCount: number, runs: RenderRun[], images: ImageUse[] = []): RenderPlan {
  return { fps: FPS, frameCount, runs, images };
}

type FakeOptions = {
  decoders?: number;
  batch?: number;
  failOpen?: (id: string, attempt: number) => boolean;
  failRenderAt?: Map<number, Error>;
};

/** Keeps the rules of the real thing: only so many decoders, frames strictly in order, videos open or buffered. */
function fakeBackend(p: RenderPlan, opts: FakeOptions = {}) {
  const decoders = opts.decoders ?? 16;
  const open = new Set<string>();
  const buffers = new Map<string, [number, number]>();
  const images = new Set<string>();
  const frames: { frame: number; videos: string[] }[] = [];
  const opened: string[] = [];
  let peakOpen = 0;
  let next = 0;
  let waited = 0;
  const backend: RenderBackend = {
    openRun: async (r, _from, attempt) => {
      if (open.has(r.id)) throw new Error('opened twice');
      if (opts.failOpen?.(r.id, attempt)) throw new Error('broken file');
      if (open.size >= decoders) throw new Error('0xfffffff4 no more decoders');
      open.add(r.id);
      opened.push(r.id);
      peakOpen = Math.max(peakOpen, open.size);
    },
    closeRun: async (id) => {
      open.delete(id);
    },
    bufferRun: async (id, from, to) => {
      if (!open.has(id)) throw new Error('not open');
      buffers.set(id, [from, to]);
    },
    dropBuffers: async () => buffers.clear(),
    loadImage: async (id) => {
      images.add(id);
    },
    freeImage: async (id) => {
      images.delete(id);
    },
    render: async (from, to) => {
      if (from !== next) throw new Error(`expected frame ${next}, got ${from}`);
      const end = Math.min(to, from + (opts.batch ?? 7));
      for (; next < end; next++) {
        const error = opts.failRenderAt?.get(next);
        if (error) {
          opts.failRenderAt!.delete(next);
          throw error;
        }
        const f = next;
        const wanted = p.runs.filter((r) => r.firstFrame <= f && f < r.endFrame).map((r) => r.id);
        for (const id of wanted) {
          const buffer = buffers.get(id);
          if (!open.has(id) && !(buffer && buffer[0] <= f && f < buffer[1])) throw new Error(`no picture of ${id} at ${f}`);
        }
        for (const u of p.images) {
          if (u.firstFrame <= f && f < u.endFrame && !images.has(u.assetId)) throw new Error(`image ${u.assetId} missing`);
        }
        frames.push({ frame: f, videos: wanted });
      }
      return next;
    },
    position: async () => next,
    wait: async (ms) => {
      waited += ms;
    },
  };
  return { backend, frames, opened, open, images, buffers, peak: () => peakOpen, waited: () => waited };
}

const options = (over: Partial<LoopOptions> = {}): LoopOptions => ({
  onProgress: () => {},
  isCancelled: () => false,
  maxOpen: 16,
  bufferFrames: 24,
  ...over,
});

function expectAllFrames(fake: ReturnType<typeof fakeBackend>, count: number): void {
  expect(fake.frames.map((f) => f.frame)).toEqual(Array.from({ length: count }, (_, i) => i));
  expect(fake.open.size).toBe(0);
  expect(fake.buffers.size).toBe(0);
  expect(fake.images.size).toBe(0);
}

describe('runRenderLoop', () => {
  it('renders every frame once and opens each clip once, with only the needed decoders', async () => {
    // 100 clips in a row, with a transition between every pair: 2 at a time at most.
    const runs = Array.from({ length: 100 }, (_, i) => run(`c${i}`, Math.max(0, i * 30 - 5), i * 30 + 35));
    const p = plan(3005, runs);
    const fake = fakeBackend(p, { decoders: 2 });
    await runRenderLoop(p, fake.backend, options());
    expectAllFrames(fake, 3005);
    expect(fake.opened).toHaveLength(100);
    expect(fake.peak()).toBe(2);
    expect(fake.waited()).toBe(0);
  });

  it('keeps a long clip open while short ones come and go', async () => {
    const p = plan(600, [run('long', 0, 600), run('a', 50, 100), run('b', 100, 150), run('c', 400, 401)]);
    const fake = fakeBackend(p);
    await runRenderLoop(p, fake.backend, options());
    expectAllFrames(fake, 600);
    expect(fake.opened).toEqual(['long', 'a', 'b', 'c']);
  });

  it('loads images only while they are needed', async () => {
    const p = plan(100, [], [{ assetId: 'x', firstFrame: 0, endFrame: 40 }, { assetId: 'y', firstFrame: 30, endFrame: 90 }]);
    const fake = fakeBackend(p);
    await runRenderLoop(p, fake.backend, options());
    expectAllFrames(fake, 100);
  });

  it('shares decoders when there are more videos on screen than the phone can decode', async () => {
    const runs = [run('a', 0, 100), run('b', 0, 100), run('c', 10, 80), run('d', 20, 90), run('e', 20, 25)];
    const p = plan(120, runs);
    for (const decoders of [1, 2, 3, 4]) {
      const fake = fakeBackend(p, { decoders });
      await runRenderLoop(p, fake.backend, options());
      expectAllFrames(fake, 120);
      expect(fake.peak()).toBeLessThanOrEqual(decoders);
      expect(fake.frames[22]!.videos.sort()).toEqual(['a', 'b', 'c', 'd', 'e']);
    }
  });

  it('honours a known limit from the start', async () => {
    const p = plan(60, [run('a', 0, 60), run('b', 0, 60), run('c', 0, 60)]);
    const fake = fakeBackend(p, { decoders: 16 });
    await runRenderLoop(p, fake.backend, options({ maxOpen: 2 }));
    expectAllFrames(fake, 60);
    expect(fake.peak()).toBe(2);
  });

  it('carries on after a decoder fails in the middle, without repeating a frame', async () => {
    const p = plan(200, [run('a', 0, 200), run('b', 100, 200)]);
    const failRenderAt = new Map([[37, new Error('codec died')], [150, new Error('codec died')]]);
    const fake = fakeBackend(p, { failRenderAt });
    const troubles: string[] = [];
    await runRenderLoop(p, fake.backend, options({ onTrouble: (what) => troubles.push(what) }));
    expectAllFrames(fake, 200);
    expect(fake.waited()).toBeGreaterThan(0);
    expect(troubles).toEqual(['a.mp4 at frame 37, 1 open, try 1: codec died', 'a.mp4 at frame 150, 2 open, try 1: codec died']);
  });

  it('opens fewer videos when having many open breaks them', async () => {
    const p = plan(60, ['a', 'b', 'c', 'd'].map((id) => run(id, 0, 60)));
    const fake = fakeBackend(p);
    const render = fake.backend.render;
    fake.backend.render = (from, to) => (fake.open.size > 2 ? Promise.reject(new Error('reclaimed')) : render(from, to));
    await runRenderLoop(p, fake.backend, options());
    expectAllFrames(fake, 60);
  });

  it('tries a stubborn file again further ahead, then names it', async () => {
    const p = plan(60, [run('good', 0, 30), run('bad', 30, 60)]);
    const second = fakeBackend(p, { failOpen: (id, attempt) => id === 'bad' && attempt === 0 });
    await runRenderLoop(p, second.backend, options());
    expectAllFrames(second, 60);

    const never = fakeBackend(p, { failOpen: (id) => id === 'bad' });
    const describeFailure = (r: RenderRun | null, frame: number) => new Error(`${r?.id} at ${frame}`);
    await expect(runRenderLoop(p, never.backend, options({ describeFailure }))).rejects.toThrow('bad at 30');
  });

  it('gives up at once on errors that trying again cannot fix', async () => {
    const p = plan(60, [run('a', 0, 60)]);
    const fake = fakeBackend(p, { failRenderAt: new Map([[10, new FatalRenderError('disk full')]]) });
    await expect(runRenderLoop(p, fake.backend, options())).rejects.toThrow('disk full');
    expect(fake.waited()).toBe(0);
  });

  it('stops soon after being cancelled', async () => {
    const p = plan(10000, [run('a', 0, 10000)]);
    const fake = fakeBackend(p);
    let done = 0;
    const job = runRenderLoop(p, fake.backend, options({ onProgress: (n) => (done = n), isCancelled: () => done >= 70 }));
    await expect(job).rejects.toBeInstanceOf(CancelledError);
    expect(fake.frames.length).toBe(70);
  });

  it('reports progress that only grows and ends at the last frame', async () => {
    const seen: number[] = [];
    const p = plan(95, [run('a', 10, 50)]);
    await runRenderLoop(p, fakeBackend(p).backend, options({ onProgress: (n) => seen.push(n) }));
    expect(seen.every((v, i) => i === 0 || v > seen[i - 1]!)).toBe(true);
    expect(seen[seen.length - 1]).toBe(95);
  });
});

describe('nextChange', () => {
  it('stops at every start and end', () => {
    const p = plan(100, [run('a', 10, 50), run('b', 40, 100)], [{ assetId: 'x', firstFrame: 45, endFrame: 60 }]);
    const stops: number[] = [];
    for (let f = 0; f < 100; f = nextChange(p, f)) stops.push(f);
    expect(stops).toEqual([0, 10, 40, 45, 50, 60]);
  });
});
