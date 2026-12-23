import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createAudioLayer, createImageLayer, createProject, createTextLayer } from '@/engine/factories';
import type { MediaAsset, Project } from '@/engine/types';
import { makeMp4 } from './export/audio/testMedia';
import { fake, File } from './export/files/fakeFileSystem';
import type { RenderBackend } from './export/render/loop';
import type { ExportProgress, ExportSettings } from './types';

type Options = { outPath: string; width: number; height: number; encoderName: string };

const calls = {
  opened: [] as Options[],
  closed: 0,
  saved: [] as string[],
  bakes: 0,
  released: 0,
  restored: 0,
  /** Error for the n-th render, if any. */
  renderErrors: [] as (string | null)[],
  delay: 0,
  galleryError: null as string | null,
  brokenPhotos: [] as string[],
  converted: [] as string[],
  /** What the encoder leaves behind; null = as many frames as were rendered. */
  file: null as Uint8Array | null,
};

vi.mock('expo-file-system', () => import('./export/files/fakeFileSystem'));
vi.mock('expo-keep-awake', () => ({ activateKeepAwakeAsync: async () => {}, deactivateKeepAwake: async () => {} }));
vi.mock('@/canvas/fonts', () => ({ loadFontMap: async () => ({}) }));
vi.mock('@shopify/react-native-skia', () => ({ Skia: {} }));
vi.mock('./native/audio', () => ({ probeAudioDuration: async () => null }));
vi.mock('./playback/stills', () => ({
  loadStill: async (uri: string) => {
    if (calls.brokenPhotos.includes(uri)) throw new Error('This image format is not supported.');
    return { dispose() {} };
  },
}));
vi.mock('./playback/suspend', () => ({
  releasePreviewDecoders: () => {
    calls.released++;
    return () => void calls.restored++;
  },
}));
vi.mock('./bakeStore', () => ({
  ensureBaked: async (_p: Project, onProgress: (p: number) => void) => {
    calls.bakes++;
    onProgress(1);
  },
  resolveVideo: () => null,
  resolveSound: (layer: { sourceIn: number; sourceOut: number }, asset: MediaAsset) => ({ uri: asset.uri, srcIn: layer.sourceIn, srcOut: layer.sourceOut, volume: 1 }),
  convertSound: (uri: string) => calls.converted.push(uri) > 0,
}));
vi.mock('./export/gallery', () => ({
  saveToGallery: async (uri: string) => {
    if (calls.galleryError) throw new Error(calls.galleryError);
    calls.saved.push(uri);
  },
}));
vi.mock('./native/skiaVideo', () => ({
  skiaVideo: {},
  skiaVideoLoadError: () => null,
  encoderConfigs: (width: number, height: number, frameRate: number, bitRate: number) => [
    { encoderName: 'hw', hardwareAccelerated: true, width, height, frameRate: Math.min(30, frameRate), bitRate },
  ],
}));
vi.mock('./export/render/session', async () => {
  const { FatalRenderError } = await import('./export/render/loop');
  return {
    decodeLimit: () => 4096,
    bufferCapacity: () => 8,
    openSession: async (_config: unknown, options: Options, _audio: unknown, deps: { loadImage: (id: string) => Promise<unknown> }) => {
      calls.opened.push(options);
      const error = calls.renderErrors.shift() ?? null;
      let next = 0;
      const nothing = async () => {};
      const backend: RenderBackend = {
        openRun: nothing, closeRun: nothing, bufferRun: nothing, dropBuffers: nothing, freeImage: nothing, wait: nothing,
        loadImage: async (id) => void (await deps.loadImage(id)),
        position: async () => next,
        render: async (from, to) => {
          if (calls.delay) await new Promise((r) => setTimeout(r, calls.delay));
          next = Math.min(to, from + 10);
          if (error && next >= 30) throw new FatalRenderError(error);
          return next;
        },
      };
      return {
        backend,
        finish: async () => {
          const video = { width: options.width, height: options.height, rotation: 0, fps: 30, frames: next };
          new File(`file://${options.outPath}`).write(calls.file ?? makeMp4({ video }).bytes);
          return { frames: next, decodeMs: 0, drawMs: 0, encodeMs: 0, slowestMs: 0, slowestFrame: 0, late: 0, unread: 0 };
        },
        close: async () => void calls.closed++,
      };
    },
  };
});

const { startExport, isExporting } = await import('./exporter');

const SETTINGS: ExportSettings = { resolution: 1080, fps: 30, quality: 'medium' };

function project(): Project {
  const p = createProject({ name: 'My film' });
  const root = p.comps[p.rootCompId]!;
  const text = { ...createTextLayer(), trackId: root.tracks[0]!.id, start: 0, duration: 4 };
  root.layers[text.id] = text;
  p.assets.s = { id: 's', kind: 'audio', name: 'song', uri: 'file:///x/song.ogg', width: 0, height: 0, duration: 9, hasAudio: true, rotation: 0, beats: null };
  return p;
}

async function run(settings = SETTINGS, p = project()) {
  const seen: ExportProgress[] = [];
  const result = await startExport(p, settings, (x) => seen.push(x)).done.then(
    (uri) => ({ uri, error: null }),
    (error: Error) => ({ uri: null, error }),
  );
  return { ...result, seen };
}

beforeEach(() => {
  fake.reset();
  Object.assign(calls, { opened: [], closed: 0, saved: [], bakes: 0, released: 0, restored: 0, renderErrors: [], delay: 0, galleryError: null, brokenPhotos: [], converted: [], file: null });
});

function addAsset(p: Project, id: string, kind: MediaAsset['kind'], bytes: Uint8Array | null): MediaAsset {
  const uri = `file:///data/files/${id}`;
  if (bytes) new File(uri).write(bytes);
  const asset: MediaAsset = { id, kind, name: id, uri, width: 100, height: 100, duration: kind === 'image' ? 0 : 9, hasAudio: kind !== 'image', rotation: 0, beats: null };
  p.assets[id] = asset;
  const root = p.comps[p.rootCompId]!;
  const layer = kind === 'image' ? createImageLayer(asset) : createAudioLayer(asset);
  root.layers[layer.id] = { ...layer, trackId: root.tracks[0]!.id, start: 0, duration: 3 };
  return asset;
}

describe('startExport', () => {
  it('goes on without a photo that cannot be read, and says so', async () => {
    const p = project();
    calls.brokenPhotos = [addAsset(p, 'beach', 'image', new Uint8Array(9)).uri];
    addAsset(p, 'sunset', 'image', new Uint8Array(9));
    const { uri, seen } = await run(SETTINGS, p);
    expect(uri).not.toBeNull();
    const text = '“beach” could not be read and is not in the video.';
    // The export screen keeps what comes while rendering, whatever else is reported in between.
    expect(seen.filter((s) => s.phase === 'rendering').pop()!.message).toBe(text);
    expect(seen[seen.length - 1]).toMatchObject({ phase: 'done', message: text });
  });

  it('names missing files before it does anything else', async () => {
    const p = project();
    addAsset(p, 'song', 'audio', null);
    expect((await run(SETTINGS, p)).error!.message).toBe('“song” is missing from this project. Replace or delete it, then export again.');
    addAsset(p, 'beach', 'image', null);
    expect((await run(SETTINGS, p)).error!.message).toMatch(/^Files are missing from this project: “song”, “beach”\./);
    expect([calls.bakes, calls.opened.length]).toEqual([0, 0]);
  });

  it('notices when the end of the file could not be written', async () => {
    const { bytes } = makeMp4({ video: { width: 1080, height: 1920, rotation: 0, fps: 30, frames: 120 } });
    calls.file = bytes.subarray(0, 200);
    const { error } = await run();
    expect(error!.message).toMatch(/end of the video could not be written/);
    expect(calls.saved).toEqual([]);
    expect([...fake.files.keys()].filter((f) => f.endsWith('.mp4'))).toEqual([]);

    calls.file = makeMp4({ video: { width: 1080, height: 1920, rotation: 0, fps: 30, frames: 60 } }).bytes;
    expect((await run()).error!.message).toMatch(/left out part of the video/);
  });

  it('keeps a finished video that the gallery refuses', async () => {
    calls.galleryError = 'insert() returned null';
    const { uri, seen } = await run();
    expect(new File(uri!).exists).toBe(true);
    expect(seen.filter((s) => s.phase === 'rendering').pop()!.message).toMatch(/Use Share/);
    expect(seen[seen.length - 1]).toMatchObject({ phase: 'done', uri });
  });

  it('mixes surround sound down itself, because the encoder would drop the voices', async () => {
    const p = project();
    const { bytes } = makeMp4({ audio: { packets: 20 } });
    // The AAC configuration: 2 channels → 6.
    const at = bytes.findIndex((b, i) => b === 5 && bytes[i + 1] === 2 && bytes[i + 2] === 0x11 && bytes[i + 3] === 0x90);
    const surround = bytes.slice();
    surround[at + 3] = 0xb0;
    addAsset(p, 'stereo.m4a', 'audio', bytes);
    const film = addAsset(p, 'film.m4a', 'audio', surround);
    await run(SETTINGS, p);
    expect(calls.converted).toEqual([film.uri]);
  });

  it('renders, saves to the gallery and returns a file to share', async () => {
    const { uri, seen } = await run();
    expect(uri).toMatch(/^file:\/\/\/data\/cache\/exports\/My_film_\d{8}_\d{6}\.mp4$/);
    expect(calls.saved).toEqual([uri]);
    expect(new File(uri!).exists).toBe(true);
    expect(calls.opened[0]).toMatchObject({ width: 1080, height: 1920, encoderName: 'hw' });
    expect(seen[0]).toMatchObject({ phase: 'preparing', progress: 0 });
    expect(seen[seen.length - 1]).toMatchObject({ phase: 'done', progress: 1, uri });
    expect(seen.every((s, i) => i === 0 || s.progress >= seen[i - 1]!.progress)).toBe(true);
    expect([calls.released, calls.restored, calls.closed, isExporting()]).toEqual([1, 1, 1, false]);
  });

  it('says when the phone needs other settings', async () => {
    const { seen } = await run({ ...SETTINGS, fps: 60 });
    expect(seen.find((s) => s.phase === 'rendering')?.message).toMatch(/1080p at 30 fps/);
  });

  it('stops when cancelled and leaves no file behind', async () => {
    calls.delay = 5;
    const seen: string[] = [];
    const job = startExport(project(), SETTINGS, (p) => {
      seen.push(p.phase);
      if (p.phase === 'rendering') job.cancel();
    });
    await expect(job.done).rejects.toThrow('cancelled');
    expect(seen[seen.length - 1]).toBe('cancelled');
    expect(calls.saved).toEqual([]);
    expect([...fake.files.keys()].filter((f) => f.endsWith('.mp4'))).toEqual([]);
    expect([calls.closed, calls.restored, isExporting()]).toEqual([1, 1, false]);
  });

  it('allows one export at a time', async () => {
    const first = startExport(project(), SETTINGS, () => {});
    await expect(startExport(project(), SETTINGS, () => {}).done).rejects.toThrow('still running');
    await first.done;
  });

  it('tries once more with converted sound when a sound cannot be mixed', async () => {
    calls.renderErrors = ['java.lang.RuntimeException: Could not encode composition audio'];
    const { uri, seen } = await run();
    expect(uri).not.toBeNull();
    expect(calls.opened).toHaveLength(2);
    expect(calls.bakes).toBe(2);
    expect(seen.every((s, i) => i === 0 || s.progress >= seen[i - 1]!.progress)).toBe(true);
  });

  it('explains failures and cleans up', async () => {
    calls.renderErrors = ['java.lang.RuntimeException: eglSwapBuffer failed'];
    const { error, seen } = await run();
    expect(error!.message).toMatch(/video encoder stopped/);
    expect(seen[seen.length - 1]).toMatchObject({ phase: 'error', message: error!.message });
    expect([...fake.files.keys()].filter((f) => f.endsWith('.mp4'))).toEqual([]);

    fake.state.free = 20e6;
    expect((await run()).error!.message).toMatch(/free storage/);
    expect((await run(SETTINGS, createProject())).error!.message).toMatch(/nothing to export/);
  });
});
