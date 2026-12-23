/**
 * Connects the playback controller to the native side: opens real extractors
 * and runs the engine's frame loop on the UI thread. One session exists while
 * the editor is open.
 */
import type { SkImage } from '@shopify/react-native-skia';
import { Platform } from 'react-native';
import { scheduleOnRN, scheduleOnUI } from 'react-native-worklets';

import type { ID } from '@/engine/types';
import { toast } from '@/ui/hosts/toast';

import { convertSound, forgetBake, resolveSound, resolveVideo } from '../bakeStore';
import { fileIndex } from '../export/files/videoIndex';
import { toPath } from '../native/paths';
import {
  copyToGpu,
  createFramesExtractor,
  decodeSize,
  frameToImage,
  grabFrame,
  makeSkiaContextCurrent,
  skiaVideo,
  skiaVideoLoadError,
  videoDecoderLimit,
  type VideoFrame,
} from '../native/skiaVideo';
import type { FrameEntry } from '../types';
import { clipSourceTime, type VideoClip } from './clips';
import { createController, type OpenRequest, type PlaybackController } from './controller';
import {
  VOICE_ITEM,
  createEngineState,
  engineAddVoice,
  engineAssign,
  engineClear,
  engineDrain,
  engineRemoveVoice,
  engineSetStill,
  engineSetTimeline,
  engineShutdown,
  engineTick,
  type EngineCells,
  type EngineEvents,
  type EnginePorts,
  type EngineState,
  type EngineTimeline,
  type ExtractorLike,
  type FrameLike,
  type VoiceSpec,
} from './engine';
import { errorText, mediaLog } from './log';
import { decodeImage } from './stills';

/** Previews are decoded at most this large; the longest side of a 1080p video. */
const PREVIEW_MAX_SIDE = 1920;
const VIDEO_VOICES = 6;
const SIMULTANEOUS = 4;
const STILL_SIDE = 960;

type Host = { __mcPlayback?: { token: number; state: EngineState; errors: number } | null };

// ───────────── Worklets ─────────────

const ports: EnginePorts = {
  toImage: (frame: FrameLike, recycle: SkImage | undefined) => {
    'worklet';
    return frameToImage(frame as VideoFrame, recycle);
  },
  copy: (image: SkImage, width: number, height: number) => {
    'worklet';
    makeSkiaContextCurrent();
    return copyToGpu(image, width, height);
  },
  restoreContext: () => {
    'worklet';
    makeSkiaContextCurrent();
  },
};

function currentState(token: number): EngineState | null {
  'worklet';
  const host = (globalThis as unknown as Host).__mcPlayback;
  return host && host.token === token ? host.state : null;
}

function startLoop(token: number, cells: EngineCells, ports: EnginePorts, events: EngineEvents, onError: (m: string) => void): void {
  'worklet';
  const g = globalThis as unknown as Host;
  if (g.__mcPlayback) engineShutdown(g.__mcPlayback.state);
  g.__mcPlayback = { token, state: createEngineState(), errors: 0 };
  // No directive of its own: a worklet can't capture itself while it is being created.
  const loop = (ts: number): void => {
    const host = (globalThis as unknown as Host).__mcPlayback;
    if (!host || host.token !== token) return;
    try {
      engineTick(host.state, cells, ports, events, ts);
    } catch (e) {
      // One message now and then, not sixty a second.
      if (host.errors++ % 120 === 0) {
        scheduleOnRN(onError, e && typeof e === 'object' && 'message' in e ? String((e as { message: unknown }).message) : String(e));
      }
    }
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
}

function stopLoop(token: number): void {
  'worklet';
  const g = globalThis as unknown as Host;
  if (!g.__mcPlayback || g.__mcPlayback.token !== token) return;
  engineShutdown(g.__mcPlayback.state);
  g.__mcPlayback = null;
}

function uiSetTimeline(token: number, timeline: EngineTimeline): void {
  'worklet';
  const s = currentState(token);
  if (s) engineSetTimeline(s, timeline);
}

function uiAddVoice(token: number, spec: VoiceSpec, ex: ExtractorLike): void {
  'worklet';
  const s = currentState(token);
  if (s) engineAddVoice(s, spec, ex);
  else ex.dispose();
}

function uiAssign(token: number, targets: { voiceId: number; target: string | null }[]): void {
  'worklet';
  const s = currentState(token);
  if (s) engineAssign(s, targets);
}

function uiRemoveVoice(token: number, cells: EngineCells, ports: EnginePorts, voiceId: number): void {
  'worklet';
  const s = currentState(token);
  if (s) engineRemoveVoice(s, cells, ports, voiceId);
}

function uiDrain(token: number): void {
  'worklet';
  const s = currentState(token);
  if (s) engineDrain(s);
}

function uiSetStill(token: number, runId: string, entry: FrameEntry): void {
  'worklet';
  const s = currentState(token);
  if (s) engineSetStill(s, runId, entry);
  else entry.image.dispose();
}

function uiClear(token: number, cells: EngineCells): void {
  'worklet';
  const s = currentState(token);
  if (s) engineClear(s, cells);
}

// ───────────── JS thread ─────────────

const described = new Set<string>();

function frameDurationOf(clip: VideoClip): number {
  const video = fileIndex(clip.uri)?.video;
  if (!described.has(clip.uri)) {
    described.add(clip.uri);
    const name = clip.uri.split('/').pop();
    const syncs = video?.syncTimes ?? [];
    const gap = syncs.length > 1 ? (syncs[syncs.length - 1]! - syncs[0]!) / (syncs.length - 1) : 0;
    mediaLog(
      'i',
      'video',
      video
        ? `${name}: ${video.codec} ${video.fps.toFixed(2)} fps, sync frame every ${gap.toFixed(2)} s, ${clip.width}x${clip.height} rotated ${clip.rotation}${video.hdr ? `, HDR ${video.hdr}` : ''}`
        : `${name}: no MP4 index`,
    );
  }
  return video && video.fps > 0 ? Math.min(0.2, Math.max(1 / 240, 1 / video.fps)) : 1 / 30;
}

function openExtractor(request: OpenRequest, onError: (message: string) => void) {
  const base = {
    id: VOICE_ITEM,
    path: toPath(request.uri),
    compositionStartTime: request.compositionStartTime,
    startTime: request.startTime,
    duration: request.duration,
  };
  const ex = createFramesExtractor({
    duration: request.compositionDuration,
    items: [
      request.kind === 'audio'
        ? { ...base, kind: 'audio', volume: request.volume }
        : { ...base, ...(request.resolution ? { resolution: request.resolution } : null) },
    ],
  });
  const off = ex.on('error', (e: unknown) => onError(errorText(e)));
  return { ex, off };
}

export type SessionOptions = {
  cells: EngineCells;
  onEnded: () => void;
  assetName: (id: ID) => string | null;
};

export type PlaybackSession = {
  controller: PlaybackController;
  /** Drops all pictures, for another project. */
  clear: () => void;
  /** After `controller.suspend()`: closes the decoders now, though no more frames may be drawn. */
  drain: () => void;
  dispose: () => void;
};

let nextToken = 1;

export function createSession(options: SessionOptions): PlaybackSession {
  const token = nextToken++;
  const { cells } = options;
  const voices = videoDecoderLimit(VIDEO_VOICES);
  const rebaked = new Set<string>();

  const controller = createController(
    {
      resolveVideo,
      resolveAudio: resolveSound,
      open: openExtractor,
      resolutionFor: (clip) => decodeSize(clip, PREVIEW_MAX_SIDE),
      frameDuration: frameDurationOf,
      setTimeline: (timeline) => scheduleOnUI(uiSetTimeline, token, timeline),
      addVoice: (spec, ex) => scheduleOnUI(uiAddVoice, token, spec, ex),
      assign: (targets) => scheduleOnUI(uiAssign, token, targets),
      removeVoice: (id) => scheduleOnUI(uiRemoveVoice, token, cells, ports, id),
      setStill: (runId, entry) => scheduleOnUI(uiSetStill, token, runId, entry),
      grabStill: async (clip, time) => {
        const frame = await grabFrame(clip.uri, clipSourceTime(clip, time), { maxSide: STILL_SIDE, source: clip, quality: 85 });
        const image = await decodeImage(frame.bytes, STILL_SIDE);
        return { image, width: image.width(), height: image.height(), rotation: 0 };
      },
      onBroken: (kind, assetId, uri, message) => {
        mediaLog('e', kind, `gave up on ${uri.split('/').pop()}: ${message}`);
        // Android may have cleared our cache folder: bake again, but only once.
        if (!rebaked.has(uri) && forgetBake(uri)) {
          rebaked.add(uri);
          controller.forgetFailures(uri);
          return;
        }
        const name = assetId ? options.assetName(assetId) : null;
        const what = name ? `“${name}”` : kind === 'video' ? 'A video' : 'A sound';
        toast(kind === 'video' ? `${what} can’t be shown on this phone` : `${what} can’t be played on this phone`);
      },
      onAudioTrouble: convertSound,
      log: (level, text) => mediaLog(level, 'player', text),
      defer: (fn, ms) => {
        const timer = setTimeout(fn, ms);
        return () => clearTimeout(timer);
      },
    },
    { videoVoices: voices, simultaneous: Math.max(1, Math.min(SIMULTANEOUS, voices - 1)), audioVoices: 12 },
  );

  const replan = (time: number): void => {
    if (skiaVideo) controller.plan(time);
  };
  const ended = options.onEnded;
  const failed = controller.voiceFailed;
  const wantStill = (runId: string, time: number): void => {
    if (skiaVideo) controller.wantStill(runId, time);
  };
  const onError = (message: string): void => mediaLog('e', 'engine', message);
  const note = (text: string): void => mediaLog('i', 'engine', text);
  const events: EngineEvents = {
    replan: (time) => {
      'worklet';
      scheduleOnRN(replan, time);
    },
    ended: () => {
      'worklet';
      scheduleOnRN(ended);
    },
    voiceFailed: (id, message) => {
      'worklet';
      scheduleOnRN(failed, id, message);
    },
    wantStill: (runId, time) => {
      'worklet';
      scheduleOnRN(wantStill, runId, time);
    },
    note: (text) => {
      'worklet';
      scheduleOnRN(note, text);
    },
  };

  if (skiaVideo) {
    mediaLog('i', 'player', `session started, up to ${voices} decoders`);
  } else {
    // In the browser, or if the native library is missing: a clock and stills only.
    controller.suspend();
    mediaLog('e', 'player', skiaVideoLoadError() ?? 'no video engine');
    if (Platform.OS !== 'web') toast('The video engine could not start. Clips will stay empty.');
  }
  scheduleOnUI(startLoop, token, cells, ports, events, onError);

  return {
    controller,
    clear: () => scheduleOnUI(uiClear, token, cells),
    drain: () => scheduleOnUI(uiDrain, token),
    dispose: () => {
      controller.dispose();
      scheduleOnUI(stopLoop, token);
    },
  };
}
