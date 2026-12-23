import { describe, expect, it } from 'vitest';

import { compileScene } from '@/engine/compileScene';
import { createAudioLayer, createGroupLayer, createProject, createTextLayer, createTrack, createVideoLayer } from '@/engine/factories';
import type { Composition, Layer, MediaAsset, Project, VideoLayer } from '@/engine/types';

import { engineDrain } from './engine';
import { FPS, asset, createBench, type Bench } from './fakes';

type Piece = { asset: MediaAsset; start: number; duration: number; srcIn?: number; track?: number; id?: string };

function projectOf(pieces: Piece[], edit?: (layers: VideoLayer[], comp: Composition) => void): Project {
  const project = { ...createProject({ fps: FPS }), id: 'p' };
  const comp = project.comps[project.rootCompId]!;
  const layers: VideoLayer[] = [];
  for (const [i, piece] of pieces.entries()) {
    const at = piece.track ?? 0;
    while (comp.tracks.length <= at) comp.tracks.push(createTrack('visual'));
    const layer: VideoLayer = {
      ...createVideoLayer(piece.asset, FPS),
      id: piece.id ?? `c${i}`,
      trackId: comp.tracks[at]!.id,
      start: piece.start,
      duration: piece.duration,
      sourceIn: piece.srcIn ?? 0,
      sourceOut: (piece.srcIn ?? 0) + piece.duration,
      speed: { mode: 'constant', rate: 1 },
    };
    project.assets[piece.asset.id] = piece.asset;
    comp.layers[layer.id] = layer;
    layers.push(layer);
  }
  edit?.(layers, comp);
  return project;
}

function load(bench: Bench, project: Project, compId = project.rootCompId): void {
  bench.controller.setTimeline({ project, scene: compileScene(project), compId }, bench.cells.time.value);
}

const A = asset('a');
const B = asset('b');

describe('playing', () => {
  it('shows the right frame of each clip across a cut, with no empty frame', () => {
    const bench = createBench();
    load(bench, projectOf([
      { asset: A, start: 0, duration: 4, srcIn: 10 },
      { asset: B, start: 4, duration: 4, srcIn: 20.4 },
    ]));
    bench.run(600);
    expect(bench.shown('c0')?.at).toBeCloseTo(10, 1);
    bench.cells.isPlaying.value = true;
    let worst = 0;
    let missing = 0;
    let last = 0;
    bench.run(7000, () => {
      const t = bench.cells.time.value;
      expect(t).toBeGreaterThanOrEqual(last);
      last = t;
      const key = t < 4 ? 'c0' : 'c1';
      const shown = bench.shown(key);
      if (!shown) {
        missing++;
        return;
      }
      expect(shown.uri).toBe(t < 4 ? A.uri : B.uri);
      worst = Math.max(worst, Math.abs(shown.at - (t < 4 ? 10 + t : 20.4 + t - 4)));
    });
    expect(missing).toBe(0);
    expect(worst).toBeLessThan(2.5 / FPS);
    expect(last).toBeGreaterThan(6.8);
  });

  it('opens the next file before its cut and keeps the decoder count low', () => {
    const bench = createBench();
    const files = Array.from({ length: 12 }, (_, i) => asset(`f${i}`));
    load(bench, projectOf(files.map((f, i) => ({ asset: f, start: i * 2, duration: 2 }))));
    bench.run(400);
    bench.cells.isPlaying.value = true;
    let peak = 0;
    bench.run(24500, () => {
      peak = Math.max(peak, bench.openNow());
    });
    expect(peak).toBeLessThanOrEqual(6);
    expect(bench.video().length).toBe(12);
    expect(bench.endedCount()).toBe(1);
    expect(bench.cells.isPlaying.value).toBe(false);
    expect(bench.cells.time.value).toBe(24);
  });

  it('reuses decoders for jump cuts in one recording', () => {
    const bench = createBench();
    load(bench, projectOf(Array.from({ length: 8 }, (_, i) => ({ asset: A, start: i * 1.5, duration: 1.5, srcIn: 5 + i * 4.3 }))));
    bench.run(400);
    bench.cells.isPlaying.value = true;
    let worst = 0;
    bench.run(11500, () => {
      const t = bench.cells.time.value;
      const i = Math.min(7, Math.floor(t / 1.5 + 1e-6));
      const shown = bench.shown(`c${i}`);
      expect(shown).not.toBeNull();
      worst = Math.max(worst, Math.abs(shown!.at - (5 + i * 4.3 + t - i * 1.5)));
    });
    expect(bench.video().length).toBeLessThanOrEqual(3);
    expect(worst).toBeLessThan(0.1);
  });

  it('plays straight through a split without a second decoder or a seek', () => {
    const bench = createBench();
    load(bench, projectOf([
      { asset: A, start: 0, duration: 3, srcIn: 2 },
      { asset: A, start: 3, duration: 3, srcIn: 5 },
    ]));
    bench.run(400);
    const before = bench.video()[0]!.seeks;
    bench.cells.isPlaying.value = true;
    bench.run(5500, () => {
      const t = bench.cells.time.value;
      expect(bench.shown(t < 3 ? 'c0' : 'c1')?.at).toBeGreaterThan(1.9 + t - 0.1);
    });
    expect(bench.video().length).toBe(1);
    expect(bench.audio().length).toBe(1);
    expect(bench.video()[0]!.seeks - before).toBeLessThanOrEqual(1);
  });

  it('splitting, moving and recolouring a clip never reopens its file', () => {
    const bench = createBench();
    const whole = projectOf([{ asset: A, start: 0, duration: 6, srcIn: 1 }]);
    load(bench, whole);
    bench.run(500);
    load(bench, projectOf([
      { asset: A, start: 0, duration: 2, srcIn: 1 },
      { asset: A, start: 2, duration: 4, srcIn: 3 },
    ], (layers) => {
      layers[0]!.transform.x.value = 200;
      layers[1]!.blendMode = 'screen';
    }));
    bench.run(500);
    load(bench, projectOf([{ asset: A, start: 0.5, duration: 1, srcIn: 1.5 }]));
    bench.run(500);
    expect(bench.video().length).toBe(1);
  });

  it('keeps sound and picture together', () => {
    const bench = createBench();
    const project = projectOf([{ asset: { ...A, hasAudio: false }, start: 0, duration: 10 }]);
    const comp = project.comps[project.rootCompId]!;
    const track = createTrack('audio');
    comp.tracks.push(track);
    const music = asset('m', { kind: 'audio' });
    project.assets.m = music;
    comp.layers.m = { ...createAudioLayer(music, FPS), id: 'm', trackId: track.id, start: 1, duration: 8, sourceIn: 3, sourceOut: 11 };
    load(bench, project);
    bench.run(500);
    bench.cells.isPlaying.value = true;
    bench.run(6000);
    const voice = bench.audio()[0]!;
    expect(voice.request).toMatchObject({ startTime: 3, duration: 8, compositionStartTime: 1 });
    // Voice time 1 s is the clip's start.
    expect(Math.abs(voice.currentTime - 1 - (bench.cells.time.value - 1))).toBeLessThan(0.03);
    expect(bench.audio().length).toBe(1);
  });

  it('survives a stalled UI thread', () => {
    const bench = createBench();
    load(bench, projectOf([{ asset: A, start: 0, duration: 20 }]));
    bench.run(500);
    bench.cells.isPlaying.value = true;
    bench.run(1000);
    bench.frame(700);
    bench.run(200);
    const t = bench.cells.time.value;
    expect(Math.abs(bench.shown('c0')!.at - t)).toBeLessThan(0.08);
    expect(t).toBeGreaterThan(1.7);
  });

  it('follows a tap on the ruler while playing', () => {
    const bench = createBench();
    load(bench, projectOf([{ asset: A, start: 0, duration: 40 }]));
    bench.run(500);
    bench.cells.isPlaying.value = true;
    bench.run(1000);
    bench.cells.time.value = 25.5;
    bench.run(700);
    expect(bench.cells.time.value).toBeGreaterThan(26);
    expect(Math.abs(bench.shown('c0')!.at - bench.cells.time.value)).toBeLessThan(0.1);
  });
});

describe('scrubbing', () => {
  it('ends on the exact frame and never flashes an earlier one', () => {
    const bench = createBench();
    load(bench, projectOf([{ asset: A, start: 0, duration: 50 }]));
    bench.run(500);
    bench.cells.isScrubbing.value = true;
    let i = 0;
    let last = 0;
    bench.run(2000, () => {
      bench.cells.time.value = 5 + (i++ / 120) * 7.7;
      const shown = bench.shown('c0')!.at;
      expect(shown).toBeGreaterThanOrEqual(last - 1e-6);
      last = shown;
    });
    // It kept showing pictures on the way, not only at the end.
    expect(last).toBeGreaterThan(9);
    bench.cells.time.value = 33.7;
    bench.cells.isScrubbing.value = false;
    bench.run(900);
    expect(bench.shown('c0')!.at).toBeCloseTo(33.7, 3);
  });

  it('waits for the decoder instead of flooding it with seeks', () => {
    const bench = createBench();
    load(bench, projectOf([{ asset: A, start: 0, duration: 50 }]));
    bench.run(500);
    const voice = bench.video()[0]!;
    const before = voice.seeks;
    bench.cells.isScrubbing.value = true;
    let i = 0;
    bench.run(2000, () => void (bench.cells.time.value = 40 - (i++ / 120) * 20));
    const seeks = voice.seeks - before;
    expect(seeks).toBeGreaterThan(8);
    expect(seeks).toBeLessThan(40);
  });

  it('keeps the last picture when jumping to a clip that is not open yet', () => {
    const bench = createBench();
    load(bench, projectOf([
      { asset: A, start: 0, duration: 10 },
      { asset: B, start: 10, duration: 10, srcIn: 4 },
    ]));
    bench.run(500);
    bench.cells.time.value = 15;
    let empty = 0;
    bench.run(100, () => void (empty += bench.shown('c1') ? 0 : 1));
    expect(empty).toBe(0);
    bench.run(700);
    expect(bench.shown('c1')).toMatchObject({ uri: B.uri });
    expect(bench.shown('c1')!.at).toBeCloseTo(9, 3);
  });

  it('chases a retimed clip that has no baked file yet', () => {
    const bench = createBench();
    load(bench, projectOf([{ asset: A, start: 0, duration: 5 }], (layers) => {
      Object.assign(layers[0]!, { sourceIn: 10, sourceOut: 20, speed: { mode: 'constant', rate: 2 } });
    }));
    bench.run(500);
    bench.cells.isPlaying.value = true;
    const seen = new Set<number>();
    let worst = 0;
    bench.run(4000, () => {
      const at = bench.shown('c0')!.at;
      seen.add(at);
      if (bench.cells.time.value > 0.5) worst = Math.max(worst, Math.abs(at - (10 + 2 * bench.cells.time.value)));
    });
    expect(seen.size).toBeGreaterThan(15);
    expect(worst).toBeLessThan(1);
  });
});

describe('limits and failures', () => {
  it('decodes only the topmost videos and shows a still for the rest', async () => {
    const bench = createBench();
    load(bench, projectOf(Array.from({ length: 6 }, (_, i) => ({ asset: asset(`p${i}`), start: 0, duration: 5, srcIn: 1, track: i }))));
    bench.run(700);
    await Promise.resolve();
    await Promise.resolve();
    bench.run(100);
    expect(bench.openNow()).toBe(4);
    for (let i = 2; i < 6; i++) expect(bench.shown(`c${i}`)).toMatchObject({ copy: false, uri: `file:///p${i}.mp4` });
    for (let i = 0; i < 2; i++) expect(bench.shown(`c${i}`)).toMatchObject({ copy: true, uri: `file:///p${i}.mp4` });
  });

  it('lowers the limit when the phone refuses another decoder', () => {
    let open = 0;
    const bench = createBench({ fail: (r) => (r.kind === 'video' && ++open > 3 ? 'Failed to allocate component instance' : null) });
    load(bench, projectOf(Array.from({ length: 4 }, (_, i) => ({ asset: asset(`q${i}`), start: 0, duration: 5, track: i }))));
    bench.run(1500);
    expect(bench.controller.stats().limits.videoVoices).toBe(3);
    expect(bench.broken).toEqual([]);
    expect(bench.shown('c3')).not.toBeNull();
  });

  it('gives up on a broken file, says so once, and leaves the layer empty', () => {
    const bench = createBench({ fail: (r) => (r.uri === B.uri && r.kind === 'video' ? 'No video track' : null) });
    load(bench, projectOf([{ asset: B, start: 0, duration: 5 }]));
    bench.run(4000);
    expect(bench.broken).toEqual([`video:${B.uri}`]);
    expect(bench.shown('c0')).toBeNull();
  });

  it('keeps pictures on screen while decoders are released, and restores them', () => {
    const bench = createBench();
    load(bench, projectOf([{ asset: A, start: 0, duration: 5, srcIn: 3 }]));
    bench.run(500);
    const resume = bench.controller.suspend();
    bench.run(200);
    expect(bench.openNow()).toBe(0);
    expect(bench.shown('c0')).toMatchObject({ copy: true, alive: true, at: 3 });
    resume();
    bench.run(600);
    expect(bench.openNow()).toBe(1);
    expect(bench.shown('c0')).toMatchObject({ copy: false, at: 3 });
  });

  it('never publishes a picture that has been deleted', () => {
    const bench = createBench({ limits: { simultaneous: 2, videoVoices: 2, audioVoices: 4 } });
    const files = Array.from({ length: 9 }, (_, i) => asset(`g${i}`));
    load(bench, projectOf(files.map((f, i) => ({ asset: f, start: i, duration: 1 }))));
    bench.run(300);
    let i = 0;
    bench.run(6000, () => {
      if (i++ % 23 === 0) bench.cells.time.value = (i * 0.37) % 9;
      for (const entry of Object.values(bench.cells.frames.value)) {
        expect((entry.image as unknown as { alive: boolean }).alive).toBe(true);
      }
    });
    expect(bench.openNow()).toBeLessThanOrEqual(2);
  });
});

describe('at rest', () => {
  it('leaves decoders and canvas alone', () => {
    const bench = createBench();
    load(bench, projectOf([{ asset: A, start: 0, duration: 5, srcIn: 1 }]));
    bench.run(1500);
    const calls = bench.opened.map((e) => e.calls);
    const drawn = bench.cells.drawTick.value;
    bench.run(2000, undefined, 1000 / 120);
    expect(bench.cells.drawTick.value).toBe(drawn);
    // A look every half second.
    bench.opened.forEach((e, i) => expect(e.calls - calls[i]!).toBeLessThan(12));
  });

  it('draws a 30 fps video thirty times a second on a 120 Hz screen', () => {
    const bench = createBench();
    load(bench, projectOf([{ asset: A, start: 0, duration: 20, srcIn: 1 }]));
    bench.run(500);
    bench.cells.isPlaying.value = true;
    bench.run(500, undefined, 1000 / 120);
    const drawn = bench.cells.drawTick.value;
    bench.run(2000, undefined, 1000 / 120);
    expect(Math.abs(bench.cells.drawTick.value - drawn - 60)).toBeLessThanOrEqual(2);
  });

  it('pauses and steps forward without starting the decoder again', () => {
    const bench = createBench();
    load(bench, projectOf([{ asset: A, start: 0, duration: 20, srcIn: 1 }]));
    bench.run(500);
    bench.cells.isPlaying.value = true;
    bench.run(1730);
    const voice = bench.video()[0]!;
    const before = voice.restarts;
    bench.cells.isPlaying.value = false;
    bench.cells.time.value = Math.floor(bench.cells.time.value * FPS + 1e-3) / FPS;
    bench.run(600);
    expect(bench.shown('c0')!.at).toBeCloseTo(1 + bench.cells.time.value, 3);
    for (let i = 0; i < 5; i++) {
      bench.cells.time.value += 1 / FPS;
      bench.run(80);
      expect(bench.shown('c0')!.at).toBeCloseTo(1 + bench.cells.time.value, 3);
    }
    bench.cells.isPlaying.value = true;
    bench.run(500);
    // One is allowed: the decoder may have been a frame ahead when it was paused.
    expect(voice.restarts - before).toBeLessThanOrEqual(1);
  });

  it('closes decoders in the background, where no more frames come', () => {
    const bench = createBench();
    load(bench, projectOf([{ asset: A, start: 0, duration: 5 }]));
    bench.cells.isPlaying.value = true;
    bench.run(900);
    const audio = bench.audio()[0]!;
    expect(audio.playing).toBe(true);
    bench.controller.suspend();
    engineDrain(bench.state);
    expect(bench.opened.every((e) => e.disposed)).toBe(true);
  });

  it('closes the decoders of a project that was left', () => {
    const bench = createBench();
    load(bench, projectOf([{ asset: A, start: 0, duration: 5 }]));
    bench.run(500);
    bench.controller.setTimeline(null, 0);
    bench.run(200);
    expect(bench.opened.every((e) => e.disposed)).toBe(true);
  });
});

describe('the clock', () => {
  for (const [fps, hz] of [[24, 60], [30, 90], [60, 120], [60, 60]] as const) {
    it(`runs in real time without any media (${fps} fps on ${hz} Hz)`, () => {
      const bench = createBench();
      const project = { ...createProject({ fps }), id: 'p' };
      const comp = project.comps[project.rootCompId]!;
      comp.layers.t = { ...createTextLayer({}, 3), id: 't', trackId: comp.tracks[0]!.id, start: 0, duration: 3 } as Layer;
      load(bench, project);
      bench.run(300, undefined, 1000 / hz);
      bench.cells.isPlaying.value = true;
      const started = bench.now();
      let endedAt = 0;
      bench.run(4000, () => {
        if (endedAt === 0 && !bench.cells.isPlaying.value) endedAt = bench.now();
      }, 1000 / hz);
      expect(Math.abs(endedAt - started - 3000)).toBeLessThan(3 * (1000 / hz));
      expect(bench.endedCount()).toBe(1);
      expect(bench.cells.time.value).toBe(3);
    });
  }

  it('waits for the first picture when it starts over from the end', () => {
    const bench = createBench();
    load(bench, projectOf([{ asset: A, start: 0, duration: 8, srcIn: 3.4 }, { asset: B, start: 8, duration: 8, srcIn: 2 }]));
    bench.cells.time.value = 16;
    bench.run(800);
    expect(bench.shown('c1')!.at).toBeCloseTo(9.967, 2);
    // What play() does at the end.
    bench.cells.time.value = 0;
    bench.cells.isPlaying.value = true;
    let first: number | null = null;
    bench.run(1500, () => {
      const t = bench.cells.time.value;
      const shown = bench.shown('c0');
      if (t > 0 && first === null) first = shown?.uri === A.uri ? shown.at : -1;
      if (t > 0) expect(Math.abs(shown!.at - 3.4 - t)).toBeLessThan(0.08);
    });
    expect(first).toBeCloseTo(3.4, 1);
    expect(bench.cells.time.value).toBeGreaterThan(1);
  });

  it('runs on through a gap, and lines up a clip whose decoder was late', () => {
    const bench = createBench();
    load(bench, projectOf([
      { asset: A, start: 0, duration: 2 },
      { asset: B, start: 4, duration: 30, srcIn: 1.7 },
    ]));
    bench.run(500);
    bench.cells.isPlaying.value = true;
    bench.run(2500);
    expect(bench.shown('c0')).toBeNull();
    // Into the middle of a clip that isn't open yet.
    bench.cells.time.value = 20.3;
    bench.run(1500);
    const off: number[] = [];
    bench.run(1000, () => {
      const t = bench.cells.time.value;
      off.push(bench.shown('c1')!.at - (1.7 + t - 4));
      const sound = bench.audio().find((e) => e.request.uri === B.uri)!;
      off.push(sound.currentTime - 1 - (t - 4));
    });
    expect(Math.max(...off.map(Math.abs))).toBeLessThan(0.08);
  });

  it('asks for a plan itself when nobody knows the time', () => {
    const bench = createBench();
    const project = projectOf([{ asset: A, start: 0, duration: 2 }, { asset: B, start: 10, duration: 30, srcIn: 1 }]);
    bench.cells.time.value = 15;
    bench.controller.setTimeline({ project, scene: compileScene(project), compId: project.rootCompId }, null);
    expect(bench.opened).toHaveLength(0);
    bench.run(300);
    expect(bench.video().map((e) => e.request.uri)).toEqual([B.uri]);
    expect(bench.shown('c1')!.at).toBeCloseTo(6, 3);
  });
});

describe('slow phones', () => {
  it('still shows pictures while scrubbing backwards', () => {
    const bench = createBench({ slowness: 4 });
    load(bench, projectOf([{ asset: A, start: 0, duration: 50 }]));
    bench.cells.time.value = 40;
    bench.run(1500);
    bench.cells.isScrubbing.value = true;
    const seen = new Set<number>();
    let i = 0;
    bench.run(4000, () => {
      bench.cells.time.value = 40 - (i++ / 240) * 12;
      seen.add(bench.shown('c0')!.at);
    });
    expect(seen.size).toBeGreaterThan(8);
    bench.cells.isScrubbing.value = false;
    bench.run(1200);
    expect(bench.shown('c0')!.at).toBeCloseTo(Math.floor(bench.cells.time.value * FPS + 0.06) / FPS, 2);
  });

  it('never shows one clip of a recording as another', () => {
    const bench = createBench({ limits: { simultaneous: 1, videoVoices: 2, audioVoices: 4 }, slowness: 3 });
    load(bench, projectOf(Array.from({ length: 6 }, (_, i) => ({ asset: A, start: i, duration: 1, srcIn: 3 + i * 5.5 }))));
    bench.run(800);
    let i = 0;
    let own = 0;
    bench.run(9000, () => {
      if (i++ % 31 === 0) bench.cells.time.value = ((i * 0.41) % 6);
      const clip = Math.min(5, Math.floor(bench.cells.time.value));
      const voice = bench.state.voices.find((v) => v.kind === 'video' && v.target === `c${clip}`);
      if (!voice || voice.imageOf !== `c${clip}`) return;
      own++;
      const from = 3 + clip * 5.5;
      expect(voice.seen).toBeGreaterThan(from - 0.05);
      expect(voice.seen).toBeLessThan(from + 1.05);
    });
    expect(own).toBeGreaterThan(100);
  });
});

describe('memory', () => {
  it('opens fewer decoders for 4K', () => {
    const bench = createBench();
    const big = (id: string) => asset(id, { width: 3840, height: 2160 });
    load(bench, projectOf(Array.from({ length: 8 }, (_, i) => ({ asset: big(`k${i}`), start: i * 0.5, duration: 0.5 }))));
    let peak = 0;
    bench.run(600, () => void (peak = Math.max(peak, bench.openNow())));
    expect(peak).toBe(3);
    expect(bench.controller.stats().limits.simultaneous).toBe(2);
  });

  it('gives the decoders back when the file was to blame, not their number', async () => {
    const bench = createBench({
      fail: (r) => (r.uri === 'file:///bad.mp4' && r.kind === 'video' ? 'configure failed' : null),
      unreadable: ['file:///bad.mp4'],
    });
    load(bench, projectOf([asset('bad'), asset('x'), asset('y')].map((a, i) => ({ asset: a, start: 0, duration: 5, track: i }))));
    for (let i = 0; i < 30; i++) {
      bench.run(300);
      await Promise.resolve();
      await Promise.resolve();
    }
    expect(bench.broken).toEqual(['video:file:///bad.mp4']);
    expect(bench.controller.stats().limits.videoVoices).toBe(6);
    expect(bench.shown('c1')).not.toBeNull();
  });
});

describe('groups', () => {
  it('publishes nested videos under group/layer and shifts them in time', () => {
    const bench = createBench();
    const project = projectOf([{ asset: A, start: 1, duration: 4, srcIn: 2, id: 'inner' }]);
    const inner = project.comps[project.rootCompId]!;
    const outer: Composition = { ...inner, id: 'outer', tracks: [createTrack('primary')], layers: {} };
    const group = { ...createGroupLayer(inner.id, 3), id: 'g', trackId: outer.tracks[0]!.id, start: 10, compOffset: 0.5 } as Layer;
    outer.layers.g = group;
    project.comps.outer = outer;
    project.rootCompId = 'outer';
    bench.cells.time.value = 11;
    load(bench, project);
    bench.run(600);
    // Outer 11 s = inner 1.5 s = 0.5 s into the clip.
    expect(bench.shown('g/inner')?.at).toBeCloseTo(2.5, 3);
    bench.cells.time.value = 10.2;
    bench.run(400);
    expect(bench.shown('g/inner')).toBeNull();
  });
});
