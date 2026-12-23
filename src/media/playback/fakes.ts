/**
 * Test helper, not used by the app.
 *
 * A stand-in for the native extractor (as patched) that copies the behaviour that
 * matters: it opens and handles messages late, on its own thread; after a seek it
 * decodes from the previous sync frame, unless the position is just ahead; the
 * picture reaches its texture a moment after it was announced, and the texture is
 * only updated when asked for. One sync frame per second.
 */
import type { SkImage } from '@shopify/react-native-skia';

import type { MediaAsset, Project } from '@/engine/types';

import type { FrameMap } from '../types';
import { createController, type ControllerLimits, type OpenRequest } from './controller';
import {
  VOICE_ITEM,
  createEngineState,
  engineAddVoice,
  engineAssign,
  engineRemoveVoice,
  engineSetStill,
  engineSetTimeline,
  engineTick,
  type EngineCells,
  type EngineEvents,
  type EnginePorts,
  type ExtractorLike,
  type FrameLike,
} from './engine';
import type { VideoSource } from './clips';

export const FPS = 30;
const GOP = FPS;
const DECODE_MS = 4;
/** Opening the file and the codec. */
const START_MS = 60;
/** From posting a message to its effect. */
const MESSAGE_MS = 3;
const TO_TEXTURE_MS = 2;
const AHEAD_FRAMES = 6;

export type FakeImage = { uri: string; at: number; alive: boolean; copy: boolean; dispose: () => void };

export class FakeExtractor implements ExtractorLike {
  prepared = false;
  disposed = false;
  playing = false;
  seeks = 0;
  /** Seeks that made the decoder start again at a sync frame. */
  restarts = 0;
  /** Calls that reached the native side, to see that nothing happens at rest. */
  calls = 0;
  private startedAt = 0;
  private pausePosition = 0;
  private playWhenReady = false;
  private readyAt = Number.POSITIVE_INFINITY;
  private lastAt = 0;
  /** Newest decoded frame, newest one put on the surface, and whether a seek is on its way. */
  private newest = -1;
  private rendered = -1;
  private catchingUp = false;
  private seekSeen = 0;
  private queue: { at: number; frame: number }[] = [];
  private messages: { at: number; run: () => void }[] = [];
  private texture = -1;

  constructor(
    readonly request: OpenRequest,
    private readonly clock: () => number,
    private readonly failWith: string | null,
    private readonly onError: (message: string) => void,
    private readonly speed = 1,
  ) {}

  private post(run: () => void): void {
    this.messages.push({ at: Math.max(this.clock() + MESSAGE_MS, this.messages.at(-1)?.at ?? 0), run });
  }

  private position(at: number): number {
    return this.playing ? Math.max(0, (at - this.startedAt) / 1000) : this.pausePosition;
  }

  /** Runs the playback thread up to now. */
  private work(): void {
    if (this.disposed) throw new Error('used after dispose');
    this.calls++;
    const now = this.clock();
    if (now < this.readyAt) return;
    for (;;) {
      const next = this.messages[0];
      const until = next && next.at <= now ? Math.max(next.at, this.readyAt) : now;
      this.decode(until);
      if (!next || next.at > now) break;
      this.messages.shift();
      this.handledAt = until;
      next.run();
    }
  }
  private handledAt = 0;

  private decode(until: number): void {
    const due = Math.floor(this.position(until) * FPS + 1e-6);
    const steps = Math.floor((until - this.lastAt) / (DECODE_MS * this.speed));
    if (steps > 0) {
      this.newest = Math.min(this.newest + steps, Math.max(this.newest, due + AHEAD_FRAMES));
      this.lastAt = until;
    }
    if (this.newest < 0 || this.newest < this.firstOfGop) return;
    if (this.catchingUp && this.newest < due) return;
    const shown = Math.max(this.catchingUp ? 0 : this.rendered, Math.min(this.newest, due));
    this.catchingUp = false;
    if (shown !== this.rendered) this.queue.push({ at: until + TO_TEXTURE_MS, frame: shown });
    this.rendered = shown;
  }
  private firstOfGop = 0;

  prepare(): void {
    this.prepared = true;
    this.readyAt = this.clock() + START_MS;
    this.lastAt = this.readyAt;
    if (this.failWith !== null) this.onError(this.failWith);
  }

  play(): void {
    this.post(() => {
      if (this.playing) return;
      this.playing = true;
      this.startedAt = this.handledAt - this.pausePosition * 1000;
    });
  }

  pause(): void {
    this.post(() => {
      if (!this.playing) return;
      this.pausePosition = this.position(this.handledAt);
      this.playing = false;
    });
  }

  seekTo(seconds: number): void {
    this.seeks++;
    const seek = this.seeks;
    this.post(() => {
      const target = Math.floor(seconds * FPS + 1e-6);
      if (this.playing) this.startedAt = this.handledAt - seconds * 1000;
      else this.pausePosition = seconds;
      const goesOn = this.rendered >= 0 && target >= this.rendered && target <= this.newest + FPS / 2;
      if (!goesOn) {
        this.restarts++;
        this.firstOfGop = Math.floor(target / GOP) * GOP;
        this.newest = this.firstOfGop - 1;
        this.lastAt = this.handledAt;
      }
      this.catchingUp = true;
      this.seekSeen = seek;
    });
  }

  get frameTime(): number {
    if (this.request.kind === 'audio' || !this.prepared) return -1;
    this.work();
    return this.catchingUp || this.seekSeen !== this.seeks || this.rendered < 0 ? -1 : this.rendered / FPS;
  }

  get currentTime(): number {
    if (this.prepared) this.work();
    return this.position(this.clock());
  }

  get isPlaying(): boolean {
    if (this.prepared) this.work();
    return this.playing;
  }

  decodeCompositionFrames(): Record<string, FrameLike> {
    if (this.request.kind === 'audio' || !this.prepared) return {};
    this.work();
    while (this.queue[0] && this.queue[0].at <= this.clock()) this.texture = this.queue.shift()!.frame;
    if (this.texture < 0) return {};
    const at = this.texture / FPS;
    return { [VOICE_ITEM]: { texture: { uri: this.request.uri, at }, width: 64, height: 36, rotation: 0, timestamp: at } };
  }

  dispose(): void {
    this.disposed = true;
  }
}

export function asset(id: string, over: Partial<MediaAsset> = {}): MediaAsset {
  return {
    id,
    kind: 'video',
    name: id,
    uri: `file:///${id}.mp4`,
    width: 1920,
    height: 1080,
    duration: 60,
    hasAudio: true,
    rotation: 0,
    beats: null,
    ...over,
  };
}

export type Bench = ReturnType<typeof createBench>;

export function createBench(
  opts: { limits?: ControllerLimits; fail?: (request: OpenRequest) => string | null; slowness?: number; unreadable?: string[] } = {},
) {
  let ms = 1000;
  const opened: FakeExtractor[] = [];
  const timers: { at: number; fn: () => void; dead: boolean }[] = [];
  const log: string[] = [];
  const notes: string[] = [];
  const broken: string[] = [];
  const state = createEngineState();
  const cells: EngineCells = {
    time: { value: 0 },
    isPlaying: { value: false },
    isScrubbing: { value: false },
    frames: { value: {} as FrameMap },
    drawTick: { value: 0 },
  };
  const image = (uri: string, at: number, copy: boolean): FakeImage => {
    const self: FakeImage = { uri, at, copy, alive: true, dispose: () => void (self.alive = false) };
    return self;
  };
  const ports: EnginePorts = {
    toImage: (frame, recycle) => {
      const tex = frame.texture as { uri: string; at: number };
      if (recycle) return Object.assign(recycle as unknown as FakeImage, { at: tex.at, uri: tex.uri }) as unknown as SkImage;
      return image(tex.uri, tex.at, false) as unknown as SkImage;
    },
    copy: (img) => {
      const from = img as unknown as FakeImage;
      return image(from.uri, from.at, true) as unknown as SkImage;
    },
    restoreContext: () => undefined,
  };
  let ended = 0;
  const jsQueue: (() => void)[] = [];
  const events: EngineEvents = {
    replan: (t) => jsQueue.push(() => controller.plan(t)),
    ended: () => void ended++,
    voiceFailed: (id, message) => jsQueue.push(() => controller.voiceFailed(id, message)),
    wantStill: (id, t) => jsQueue.push(() => controller.wantStill(id, t)),
    note: (text) => void notes.push(text),
  };
  const controller = createController(
    {
      resolveVideo: (layer, a): VideoSource => ({
        uri: a.uri,
        srcIn: layer.sourceIn,
        srcOut: layer.sourceOut,
        fileDuration: a.duration,
        width: a.width,
        height: a.height,
        rotation: a.rotation,
        retime: layer.reversed || (layer.speed.mode === 'constant' && layer.speed.rate !== 1) ? layer : null,
      }),
      resolveAudio: (layer, a) => ({ uri: a.uri, srcIn: layer.sourceIn, srcOut: layer.sourceOut, volume: layer.volume.value }),
      open: (request, onError) => {
        const failWith = opts.fail?.(request) ?? null;
        const ex = new FakeExtractor(request, () => ms, failWith, (m) => jsQueue.push(() => onError(m)), opts.slowness);
        opened.push(ex);
        return { ex, off: () => undefined };
      },
      resolutionFor: () => undefined,
      frameDuration: () => 1 / FPS,
      setTimeline: (t) => engineSetTimeline(state, t),
      addVoice: (spec, ex) => engineAddVoice(state, spec, ex),
      assign: (targets) => engineAssign(state, targets),
      removeVoice: (id) => engineRemoveVoice(state, cells, ports, id),
      setStill: (runId, entry) => engineSetStill(state, runId, entry),
      grabStill: async (clip, t) => {
        if (opts.unreadable?.includes(clip.uri)) throw new Error('unreadable');
        return { image: image(clip.uri, t, true) as unknown as SkImage, width: 64, height: 36, rotation: 0 };
      },
      onBroken: (kind, _id, uri) => void broken.push(`${kind}:${uri}`),
      onAudioTrouble: () => false,
      log: (level, text) => void log.push(`${level} ${text}`),
      defer: (fn, wait) => {
        const timer = { at: ms + wait, fn, dead: false };
        timers.push(timer);
        return () => void (timer.dead = true);
      },
    },
    opts.limits,
  );

  function frame(stepMs = 1000 / 60): void {
    ms += stepMs;
    for (const timer of timers.splice(0)) {
      if (timer.dead) continue;
      if (timer.at <= ms) timer.fn();
      else timers.push(timer);
    }
    for (const job of jsQueue.splice(0)) job();
    engineTick(state, cells, ports, events, ms);
  }

  return {
    state,
    cells,
    controller,
    opened,
    log,
    notes,
    broken,
    endedCount: () => ended,
    now: () => ms,
    frame,
    run(durationMs: number, each?: () => void, stepMs = 1000 / 60): void {
      const end = ms + durationMs;
      while (ms < end) {
        frame(stepMs);
        each?.();
      }
    },
    /** What the canvas would show for a layer. */
    shown(key: string): FakeImage | null {
      return (cells.frames.value[key]?.image as unknown as FakeImage | undefined) ?? null;
    },
    video: () => opened.filter((e) => e.request.kind === 'video'),
    audio: () => opened.filter((e) => e.request.kind === 'audio'),
    openNow: () => opened.filter((e) => e.prepared && !e.disposed && e.request.kind === 'video').length,
  };
}

export function withAssets(project: Project, ...assets: MediaAsset[]): Project {
  return { ...project, assets: Object.fromEntries(assets.map((a) => [a.id, a])) };
}
