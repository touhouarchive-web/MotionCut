import { describe, expect, it } from 'vitest';

import { createAudioLayer, createVideoLayer } from '@/engine/factories';
import type { AudioLayer, MediaAsset, VideoLayer } from '@/engine/types';

import { EMPTY_INDEX, evict, findBake, parseIndex, putEntry, touchEntry, type CacheEntry } from './cacheIndex';
import { BakeError, createBakeQueue, type JobState } from './queue';
import { audioSpec, constantVolume, videoSpec } from './spec';

const asset: MediaAsset = {
  id: 'a', kind: 'video', name: 'a', uri: 'file:///a.mp4', width: 3840, height: 2160, duration: 30, hasAudio: true, rotation: 0, beats: null,
};

function video(over: Partial<VideoLayer> = {}): VideoLayer {
  return { ...createVideoLayer(asset), sourceIn: 2, sourceOut: 12, duration: 5, speed: { mode: 'constant', rate: 2 }, ...over };
}
function sound(over: Partial<AudioLayer> = {}): AudioLayer {
  return { ...createAudioLayer(asset), sourceIn: 0, sourceOut: 10, duration: 10, ...over };
}

describe('specs', () => {
  it('needs nothing for a plain clip', () => {
    const plain = video({ speed: { mode: 'constant', rate: 1 }, duration: 10 });
    expect(videoSpec(plain, asset, 30)).toBeNull();
    expect(audioSpec(plain, asset)).toBeNull();
    expect(audioSpec(plain, asset, true)).not.toBeNull();
  });

  it('gives the same key for changes that do not touch the result', () => {
    const a = videoSpec(video(), asset, 30)!;
    const b = videoSpec(video({ start: 9, name: 'x', blendMode: 'screen', locked: true, muted: true }), asset, 30)!;
    expect(b.key).toBe(a.key);
    expect(a.maxSide).toBe(1920);
    for (const other of [
      video({ sourceIn: 2.5 }),
      video({ sourceOut: 11 }),
      video({ reversed: true }),
      video({ speed: { mode: 'constant', rate: 2.5 } }),
    ]) expect(videoSpec(other, asset, 30)!.key).not.toBe(a.key);
    expect(videoSpec(video(), asset, 60)!.key).not.toBe(a.key);
  });

  it('bakes sound only when a player could not do it', () => {
    const volume = (value: number) => ({ value, keyframes: [] });
    expect(audioSpec(sound({ volume: volume(0.4) }), asset)).toBeNull();
    expect(audioSpec(sound({ volume: volume(1.6) }), asset)).not.toBeNull();
    expect(audioSpec(sound({ fadeIn: 1 }), asset)).not.toBeNull();
    expect(audioSpec(sound({ reversed: true, volume: volume(0) }), asset)).toBeNull();
    expect(constantVolume(sound({ fadeOut: 2 }))).toBeNull();
    // Volume of a retimed clip is applied while playing, not baked.
    const fast = { speed: { mode: 'constant' as const, rate: 2 }, duration: 5 };
    expect(audioSpec(sound({ ...fast, volume: volume(0.3) }), asset)!.key).toBe(audioSpec(sound({ ...fast, volume: volume(0.9) }), asset)!.key);
  });
});

function entry(over: Partial<CacheEntry> = {}): CacheEntry {
  return { key: 'k', file: 'k.mp4', bytes: 100, used: 1, kind: 'video', family: 'f', from: 2, to: 12, duration: 5, rate: 2, reversed: false, ...over };
}

describe('cache', () => {
  it('reuses a longer bake for the parts of a split clip', () => {
    const index = putEntry(EMPTY_INDEX, entry());
    const right = { key: 'other', family: 'f', sourceIn: 8, sourceOut: 12, duration: 2 };
    expect(findBake(index, right)).toMatchObject({ offset: 3 });
    expect(findBake(putEntry(EMPTY_INDEX, entry({ reversed: true })), { ...right, sourceIn: 2, sourceOut: 8, duration: 3 })).toMatchObject({ offset: 2 });
    expect(findBake(index, { ...right, sourceOut: 13, duration: 2.5 })).toBeNull();
    expect(findBake(index, { ...right, family: null })).toBeNull();
  });

  it('removes the longest unused files, but none that is needed', () => {
    let index = EMPTY_INDEX;
    for (let i = 0; i < 5; i++) index = putEntry(index, entry({ key: `k${i}`, used: i }));
    index = touchEntry(index, 'k1', 99);
    const { index: left, removed } = evict(index, 250, new Set(['k0']));
    expect(removed.map((e) => e.key)).toEqual(['k2', 'k3', 'k4']);
    expect(left.entries.map((e) => e.key).sort()).toEqual(['k0', 'k1']);
  });

  it('survives a damaged index and lost files', () => {
    expect(parseIndex('{oops', () => true).entries).toEqual([]);
    const text = JSON.stringify({ version: 2, entries: [entry({ key: 'a', file: 'a' }), entry({ key: 'b', file: 'b' }), null] });
    expect(parseIndex(text, (f) => f === 'b').entries.map((e) => e.key)).toEqual(['b']);
  });
});

function bench() {
  const ready = new Set<string>();
  const states = new Map<string, JobState | null>();
  const runs: { key: string; signal: AbortSignal; finish: () => void; fail: (m: string) => void; progress: (p: number) => void }[] = [];
  const queue = createBakeQueue<{ key: string }>({
    isReady: (s) => ready.has(s.key),
    onState: (key, state) => void states.set(key, state),
    run: (spec, progress, signal) =>
      new Promise<void>((resolve, reject) => {
        signal.addEventListener('abort', () => reject(new Error('aborted')));
        runs.push({
          key: spec.key, signal, progress,
          finish: () => { ready.add(spec.key); resolve(); },
          fail: (m) => reject(new BakeError(m)),
        });
      }),
  });
  return { queue, states, runs, ready };
}
const turn = () => new Promise((r) => setTimeout(r, 0));

describe('bake queue', () => {
  it('runs one at a time and cancels what nobody wants any more', async () => {
    const { queue, states, runs } = bench();
    queue.setWanted([{ key: 'a' }, { key: 'b' }]);
    expect(runs.map((r) => r.key)).toEqual(['a']);
    expect(states.get('b')).toEqual({ state: 'pending', progress: 0 });
    queue.setWanted([{ key: 'c' }, { key: 'b' }]);
    expect(runs[0]!.signal.aborted).toBe(true);
    await turn();
    expect(runs.map((r) => r.key)).toEqual(['a', 'c']);
    expect(states.get('a')).toBeNull();
    runs[1]!.finish();
    await turn();
    expect(states.get('c')).toEqual({ state: 'ready' });
    expect(runs[2]!.key).toBe('b');
  });

  it('drops superseded jobs at once while their replacement is still being chosen', async () => {
    const { queue, states, runs } = bench();
    queue.setWanted([{ key: 'old' }, { key: 'other' }]);
    queue.keepOnly(new Set(['other', 'new']));
    expect(runs[0]!.signal.aborted).toBe(true);
    await turn();
    expect(states.get('old')).toBeNull();
    expect(runs.map((r) => r.key)).toEqual(['old', 'other']);
  });

  it('does not repeat a failed bake until asked', async () => {
    const { queue, states, runs } = bench();
    queue.setWanted([{ key: 'a' }]);
    runs[0]!.fail('bad file');
    await turn();
    queue.setWanted([{ key: 'a' }]);
    await turn();
    expect(states.get('a')).toEqual({ state: 'error', message: 'bad file' });
    expect(runs.length).toBe(1);
    const wait = queue.require([{ key: 'a' }]);
    await turn();
    expect(runs.length).toBe(2);
    runs[1]!.fail('still bad');
    await expect(wait).rejects.toThrow('still bad');
  });

  it('hides technical messages from the user', async () => {
    const states = new Map<string, JobState | null>();
    const queue = createBakeQueue<{ key: string }>({
      isReady: () => false,
      onState: (key, state) => void states.set(key, state),
      run: () => Promise.reject(new Error('java.lang.IllegalStateException')),
    });
    queue.setWanted([{ key: 'a' }]);
    await turn();
    expect(JSON.stringify(states.get('a'))).not.toContain('java');
  });

  it('an export keeps its bakes running and gets progress', async () => {
    const { queue, runs } = bench();
    const seen: number[] = [];
    const wait = queue.require([{ key: 'a' }, { key: 'b' }], (p) => seen.push(p));
    queue.setWanted([]);
    expect(runs[0]!.signal.aborted).toBe(false);
    runs[0]!.progress(0.5);
    runs[0]!.finish();
    await turn();
    runs[1]!.finish();
    await wait;
    expect(seen).toContain(0.25);
    expect(seen[seen.length - 1]).toBe(1);
  });

  it('cancelling the export stops its bake', async () => {
    const { queue, runs } = bench();
    const abort = new AbortController();
    const wait = queue.require([{ key: 'a' }], undefined, abort.signal);
    abort.abort();
    await expect(wait).rejects.toMatchObject({ name: 'AbortError' });
    expect(runs[0]!.signal.aborted).toBe(true);
  });
});
