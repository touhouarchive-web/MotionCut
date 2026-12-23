/**
 * JS-thread half of playback: turns the project into clips and windows, and
 * opens, reassigns and closes decoders as the playhead moves. The other half,
 * `engine.ts`, drives them per frame on the UI thread.
 *
 * No native imports: the provider injects them, tests inject fakes.
 */
import type { ID, Project, Scene } from '@/engine/types';

import type { FrameEntry } from '../types';
import {
  buildRuns,
  collectAudioClips,
  collectVideoClips,
  type AudioResolver,
  type AudioClip,
  type VideoClip,
  type VideoResolver,
  type VideoRun,
} from './clips';
import {
  AUDIO_HORIZON_S,
  AUDIO_LEAD_S,
  VIDEO_HORIZON_S,
  VOICE_ITEM,
  type AudioRun,
  type EngineTimeline,
  type ExtractorLike,
  type VoiceSpec,
} from './engine';
import { buildWindows, planVoices, type VoiceInfo, type Window } from './windowPlanner';

/** One file opened for playing; becomes a one-item composition. */
export type OpenRequest = {
  kind: 'video' | 'audio';
  uri: string;
  /** Decoded size, coded orientation. Undefined = the file's own size. */
  resolution: { width: number; height: number } | undefined;
  compositionStartTime: number;
  startTime: number;
  duration: number;
  volume: number;
  /** Long enough that the extractor never thinks it has reached the end. */
  compositionDuration: number;
};

export type OpenVoice = {
  ex: ExtractorLike;
  /** Unsubscribes from errors. Called on the JS thread, before the voice is closed. */
  off: () => void;
};

export type ControllerDeps = {
  resolveVideo: VideoResolver;
  resolveAudio: AudioResolver;
  open: (request: OpenRequest, onError: (message: string) => void) => OpenVoice;
  resolutionFor: (clip: VideoClip) => { width: number; height: number } | undefined;
  /** Seconds per frame of the file. */
  frameDuration: (clip: VideoClip) => number;
  // Posted to the UI thread, in this order of calls.
  setTimeline: (timeline: EngineTimeline) => void;
  addVoice: (spec: VoiceSpec, ex: ExtractorLike) => void;
  assign: (targets: { voiceId: number; target: string | null }[]) => void;
  removeVoice: (voiceId: number) => void;
  setStill: (runId: string, entry: FrameEntry) => void;
  grabStill: (clip: VideoClip, time: number) => Promise<FrameEntry | null>;
  /** A video file that can't be shown, or sound that can't be played. */
  onBroken: (kind: 'video' | 'audio', assetId: ID | null, uri: string, message: string) => void;
  /** Sound failed to play as it is; true = a converted copy will be tried. */
  onAudioTrouble: (uri: string) => boolean;
  log: (level: 'i' | 'w' | 'e', text: string) => void;
  defer: (fn: () => void, ms: number) => () => void;
};

/**
 * Android keeps about ten uncompressed frames for every open decoder, at the
 * video's full size: some 30 MB in 1080p, but 120 MB in 4K. So fewer decoders
 * for larger videos: six in 1080p, three in 4K.
 */
const OPEN_PIXELS = 3 * 3840 * 2160;

export type ControllerLimits = {
  /** Videos decoded at the same instant. */
  simultaneous: number;
  /** Video decoders open at once: playing + pre-rolled + idle. */
  videoVoices: number;
  audioVoices: number;
};

export const DEFAULT_LIMITS: ControllerLimits = { simultaneous: 4, videoVoices: 6, audioVoices: 12 };

const MAX_AUDIBLE = 8;
const AUDIO_SETTLE_MS = 180;
const RETRY_MS = 350;
/** Errors that fewer decoders won't cure. */
const isAboutFile = (message: string): boolean => /No video track|mime type|setDataSource|instantiate extractor|FileNotFound|ENOENT/i.test(message);
const FAILURES_UNTIL_BROKEN = 3;
/** Native objects post events for a moment after closing; keep them alive that long. */
const GRAVE_MS = 10000;

type VoiceRecord = VoiceInfo & { kind: 'video' | 'audio'; uri: string; assetId: ID | null; open: OpenVoice };

export type PlaybackController = ReturnType<typeof createController>;

export function createController(deps: ControllerDeps, initial: ControllerLimits = DEFAULT_LIMITS) {
  let limits = initial;
  /** `limits`, or less for the size of the videos in the timeline. */
  let allowed = initial;
  let project: Project | null = null;
  let scene: Scene | null = null;
  let compId: ID | null = null;
  let runs = new Map<string, VideoRun>();
  let windows: Window[] = [];
  let audioClips = new Map<string, AudioClip>();
  let audioWindows: Window[] = [];
  let lastTime = 0;
  let nextVoiceId = 1;
  let useCount = 0;
  let suspended = 0;
  let cancelAudioPlan: (() => void) | null = null;
  let cancelRetry: (() => void) | null = null;
  const voices = new Map<number, VoiceRecord>();
  const failures = new Map<string, number>();
  const broken = new Set<string>();
  /** Limits from before a file's failures lowered them. If the file was to blame, they come back. */
  const lowered = new Map<string, ControllerLimits>();
  const graves = new Set<OpenVoice>();

  const videoSignature = (runId: string): string | null => {
    const clip = runs.get(runId)?.clips[0];
    if (!clip) return null;
    const size = deps.resolutionFor(clip);
    return `v|${clip.uri}|${size ? `${size.width}x${size.height}` : 'full'}`;
  };
  const audioSignature = (id: string): string | null => {
    const clip = audioClips.get(id);
    if (!clip) return null;
    return `a|${clip.uri}|${clip.srcIn.toFixed(4)}|${clip.srcOut.toFixed(4)}|${clip.volume.toFixed(3)}`;
  };

  function allowFor(clips: VideoClip[]): ControllerLimits {
    const largest = clips.reduce((most, c) => Math.max(most, c.width * c.height), 1);
    const videoVoices = Math.min(limits.videoVoices, Math.max(2, Math.floor(OPEN_PIXELS / largest)));
    return { ...limits, videoVoices, simultaneous: Math.min(limits.simultaneous, Math.max(1, videoVoices - 1)) };
  }

  function rebuild(): void {
    if (!project || !scene || !compId) {
      runs = new Map();
      windows = [];
      audioClips = new Map();
      audioWindows = [];
    } else {
      const clips = collectVideoClips(scene, compId, deps.resolveVideo).filter((c) => !broken.has(`v|${c.uri}`));
      const list = buildRuns(clips);
      runs = new Map(list.map((run) => [run.id, run]));
      allowed = allowFor(clips);
      windows = buildWindows(list, allowed.simultaneous);
      audioClips = new Map();
      for (const clip of collectAudioClips(project, compId, deps.resolveAudio)) {
        if (broken.has(`a|${clip.uri}`)) continue;
        const base = clip.layerIds[0]!;
        // The same layer can sound twice, through two copies of its group.
        let id = base;
        for (let n = 2; audioClips.has(id); n++) id = `${base}#${n}`;
        audioClips.set(id, clip);
      }
      audioWindows = buildWindows(
        [...audioClips].map(([id, clip], i) => ({ id, from: clip.start, to: clip.end, z: i })),
        MAX_AUDIBLE,
      );
    }
    const audio: Record<string, AudioRun> = {};
    const cuts: number[] = [];
    for (const [id, clip] of audioClips) {
      audio[id] = { id, start: clip.start, end: clip.end };
      cuts.push(clip.start, clip.end);
    }
    const comp = scene && compId ? scene.comps[compId] : undefined;
    deps.setTimeline({
      runs: Object.fromEntries(runs),
      windows,
      audio,
      audioCuts: cuts.sort((a, b) => a - b),
      duration: comp?.duration ?? 0,
      fps: scene?.fps ?? 30,
    });
  }

  function close(voice: VoiceRecord): void {
    voices.delete(voice.id);
    voice.open.off();
    deps.removeVoice(voice.id);
    graves.add(voice.open);
    deps.defer(() => graves.delete(voice.open), GRAVE_MS);
  }

  function openVoice(kind: 'video' | 'audio', runId: string, signature: string): void {
    const id = nextVoiceId++;
    let request: OpenRequest;
    let assetId: ID | null = null;
    let frameDuration = 1 / 30;
    if (kind === 'video') {
      const clip = runs.get(runId)!.clips[0]!;
      assetId = clip.assetId;
      frameDuration = deps.frameDuration(clip);
      const duration = Math.max(clip.fileDuration, clip.srcOut) + 5;
      request = {
        kind,
        uri: clip.uri,
        resolution: deps.resolutionFor(clip),
        compositionStartTime: 0,
        startTime: 0,
        duration,
        volume: 0,
        compositionDuration: duration + 3600,
      };
    } else {
      const clip = audioClips.get(runId)!;
      const duration = clip.srcOut - clip.srcIn;
      request = {
        kind,
        uri: clip.uri,
        resolution: undefined,
        compositionStartTime: AUDIO_LEAD_S,
        startTime: clip.srcIn,
        duration,
        volume: clip.volume,
        compositionDuration: AUDIO_LEAD_S + duration + 3600,
      };
    }
    try {
      const open = deps.open(request, (message) => fail(id, message));
      voices.set(id, { id, kind, signature, runId, lastUsed: ++useCount, uri: request.uri, assetId, open });
      deps.addVoice({ id, kind, target: runId, frameDuration }, open.ex);
      const count = [...voices.values()].filter((v) => v.kind === kind).length;
      deps.log('i', `${kind} decoder ${id} opens ${request.uri.split('/').pop() ?? ''}, ${count} open`);
    } catch (e) {
      noteFailure(kind, signature, request.uri, assetId, e instanceof Error ? e.message : String(e));
    }
  }

  function planKind(kind: 'video' | 'audio', time: number): void {
    const mine = [...voices.values()].filter((v) => v.kind === kind);
    const plan = planVoices({
      windows: kind === 'video' ? windows : audioWindows,
      signatureOf: kind === 'video' ? videoSignature : audioSignature,
      time,
      horizon: kind === 'video' ? VIDEO_HORIZON_S : AUDIO_HORIZON_S,
      voices: mine,
      maxVoices: kind === 'video' ? allowed.videoVoices : allowed.audioVoices,
    });
    for (const id of plan.dispose) {
      const voice = voices.get(id);
      if (voice) close(voice);
    }
    const moved: { voiceId: number; target: string | null }[] = [];
    for (const { voiceId, runId } of plan.assign) {
      const voice = voices.get(voiceId);
      if (!voice) continue;
      if (runId !== null) voice.lastUsed = ++useCount;
      if (voice.runId === runId) continue;
      voice.runId = runId;
      moved.push({ voiceId, target: runId });
    }
    if (moved.length > 0) deps.assign(moved);
    for (const { runId, signature } of plan.create) openVoice(kind, runId, signature);
  }

  function closeAll(): void {
    for (const voice of [...voices.values()]) close(voice);
  }

  function plan(time: number): void {
    lastTime = time;
    if (suspended > 0) return;
    planKind('video', time);
    if (!cancelAudioPlan) planKind('audio', time);
  }

  /** A volume slider changes the sound many times a second; reopen players once it rests. */
  function planAudioSoon(): void {
    cancelAudioPlan?.();
    cancelAudioPlan = deps.defer(() => {
      cancelAudioPlan = null;
      if (suspended === 0) planKind('audio', lastTime);
    }, AUDIO_SETTLE_MS);
  }

  function noteFailure(kind: 'video' | 'audio', signature: string, uri: string, assetId: ID | null, message: string): void {
    const count = (failures.get(signature) ?? 0) + 1;
    failures.set(signature, count);
    deps.log('w', `${kind} failed (${count}): ${message} ${uri.split('/').pop() ?? ''}`);
    if (kind === 'audio') {
      if (deps.onAudioTrouble(uri)) return;
      if (count >= FAILURES_UNTIL_BROKEN) markBroken(kind, uri, assetId, message);
    } else {
      const open = [...voices.values()].filter((v) => v.kind === 'video').length;
      // The usual reason on phones: too many decoders. Try again with fewer.
      if (open >= 2 && limits.videoVoices > 2 && !isAboutFile(message)) {
        if (!lowered.has(signature)) lowered.set(signature, limits);
        const videoVoices = Math.max(2, Math.min(limits.videoVoices - 1, open));
        limits = { ...limits, videoVoices, simultaneous: Math.min(limits.simultaneous, Math.max(1, videoVoices - 1)) };
        deps.log('w', `decoder limit lowered to ${limits.videoVoices} (${limits.simultaneous} at once)`);
        rebuild();
      } else if (count >= FAILURES_UNTIL_BROKEN) {
        limits = lowered.get(signature) ?? limits;
        lowered.delete(signature);
        markBroken(kind, uri, assetId, message);
      }
    }
    cancelRetry?.();
    cancelRetry = deps.defer(() => {
      cancelRetry = null;
      plan(lastTime);
    }, RETRY_MS * count);
  }

  function markBroken(kind: 'video' | 'audio', uri: string, assetId: ID | null, message: string): void {
    const key = `${kind === 'video' ? 'v' : 'a'}|${uri}`;
    if (broken.has(key)) return;
    broken.add(key);
    rebuild();
    deps.onBroken(kind, assetId, uri, message);
  }

  function fail(voiceId: number, message: string): void {
    const voice = voices.get(voiceId);
    if (!voice) return;
    close(voice);
    noteFailure(voice.kind, voice.signature, voice.uri, voice.assetId, message);
  }

  return {
    /**
     * Call after every change of project, scene, open composition or baked files.
     * `time` is the playhead if it is known for sure; with null the engine asks for
     * a plan itself, a frame later. A plan for a wrong time would take decoders
     * away from the clip that is playing.
     */
    setTimeline(next: { project: Project; scene: Scene; compId: ID } | null, time: number | null): void {
      // Another project's decoders would only take up memory.
      if (project && next?.project.id !== project.id) closeAll();
      project = next?.project ?? null;
      scene = next?.scene ?? null;
      compId = next?.compId ?? null;
      rebuild();
      planAudioSoon();
      if (time !== null) plan(time);
    },
    plan,
    voiceFailed: fail,
    wantStill(runId: string, time: number): void {
      const run = runs.get(runId);
      if (!run) return;
      const clip = run.clips.find((c) => time < c.to) ?? run.clips[run.clips.length - 1]!;
      void deps.grabStill(clip, time).then(
        (entry) => {
          if (entry && runs.has(runId)) deps.setStill(runId, entry);
        },
        (e: unknown) => {
          const message = e instanceof Error ? e.message : String(e);
          deps.log('w', `still failed: ${message}`);
          // Its decoder failed too, and that was taken for a lack of decoders. It wasn't.
          const signature = videoSignature(runId);
          const before = signature === null ? undefined : lowered.get(signature);
          if (!before || signature === null) return;
          limits = before;
          lowered.delete(signature);
          markBroken('video', clip.uri, clip.assetId, message);
          plan(lastTime);
        },
      );
    },
    /** Closes every decoder until the returned function is called. Pictures on screen stay. */
    suspend(): () => void {
      suspended++;
      closeAll();
      let released = false;
      return () => {
        if (released) return;
        released = true;
        suspended--;
        if (suspended === 0) plan(lastTime);
      };
    },
    /** Gives one file another chance, or all of them. */
    forgetFailures(uri?: string): void {
      const about = (key: string) => uri === undefined || key.includes(`|${uri}`);
      for (const key of [...failures.keys()]) if (about(key)) failures.delete(key);
      for (const key of [...broken]) if (about(key)) broken.delete(key);
    },
    dispose(): void {
      cancelAudioPlan?.();
      cancelRetry?.();
      cancelAudioPlan = null;
      cancelRetry = null;
      suspended = Number.POSITIVE_INFINITY;
      closeAll();
    },
    stats(): { video: number; audio: number; limits: ControllerLimits } {
      const all = [...voices.values()];
      return {
        video: all.filter((v) => v.kind === 'video').length,
        audio: all.filter((v) => v.kind === 'audio').length,
        limits: allowed,
      };
    },
  };
}

export { VOICE_ITEM };
