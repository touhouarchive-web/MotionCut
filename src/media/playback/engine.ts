/**
 * The part of playback that runs once per frame on the UI thread.
 *
 * It owns the clock, tells each decoder ("voice") when to seek, play and pause,
 * and publishes decoded pictures. Opening and closing voices is the JS thread's
 * job (`controller.ts`); it posts changes with the `engine*` functions below.
 *
 * Everything here is a worklet over plain state plus a few injected functions,
 * so the whole thing also runs in tests with fake decoders and a fake clock.
 */
import type { SkImage } from '@shopify/react-native-skia';

import type { FrameEntry, FrameMap } from '../types';
import { clipInRun, clipSourceTime, shownTime, type VideoClip, type VideoRun } from './clips';
import { RESYNC_S, advanceClock } from './clock';
import { planStamp, windowIndexAt, type Window } from './windowPlanner';

/** Audio voices start this long before their clip, already in step with the clock. */
export const AUDIO_LEAD_S = 1;
const AUDIO_RUNUP_S = 0.3;
/** How far ahead decoders are opened. */
export const VIDEO_HORIZON_S = 2.5;
export const AUDIO_HORIZON_S = 4;

/** So that a frame stamped exactly at the wanted time counts as reached. */
const AHEAD_S = 0.002;
/** A seek whose picture takes longer than this gives way to the next one. */
const SEEK_MAX_WAIT_MS = 1000;
/** Pressing play waits this long for the first picture. */
const PLAY_WAIT_MS = 450;
/** Time a paused playhead must rest before sound is lined up. */
const AUDIO_REST_MS = 140;
/** Decoders open on their own threads, but all at once they would still slow the phone down. */
const PREPARE_GAP_MS = 30;
/** A pressed `play()` takes a moment to show in the voice's clock. */
const START_GRACE_MS = 120;
const RESYNC_COOLDOWN_MS = 1000;
/** Moving a running video's clock is invisible; moving a sound's is audible (RESYNC_S). */
const VIDEO_DRIFT_S = 0.045;
/** A decoder goes on to a position this little ahead, instead of starting again at a sync frame. */
const STEP_AHEAD_S = 0.4;
const SILENT_MS = 5000;
/** The frame a decoder announced may reach its texture a moment later, but not this much. */
const ODD_MS = 300;
/** Two frame times this close are the same frame. */
const SAME_S = 5e-4;
/** Frames to wait before deleting GPU objects a recorded drawing may still use. */
const TRASH_TICKS = 4;
/** With nothing left to do for this long, frames are skipped but for a look now and then. */
const IDLE_AFTER_MS = 400;
const IDLE_LOOK_MS = 500;

export type FrameLike = {
  texture: unknown;
  width: number;
  height: number;
  rotation: number;
  /** Its time in the file, seconds. */
  timestamp: number;
};
export type ExtractorLike = {
  prepare: () => void;
  play: () => void;
  pause: () => void;
  seekTo: (seconds: number) => void;
  decodeCompositionFrames: () => Record<string, FrameLike>;
  dispose: () => void;
  readonly currentTime: number;
  readonly isPlaying: boolean;
  /** File time of the frame that belongs to the current position; -1 while it is on its way. */
  readonly frameTime: number;
};

/** Id of the only item in a voice's composition. */
export const VOICE_ITEM = 'v';

export type VoiceSpec = {
  id: number;
  kind: 'video' | 'audio';
  /** Video run id or audio clip id it serves; null = idle. */
  target: string | null;
  /** Usual seconds per frame of the file. */
  frameDuration: number;
};

export type AudioRun = { id: string; start: number; end: number };

type Voice = VoiceSpec & {
  ex: ExtractorLike;
  prepared: boolean;
  preparedAt: number;
  failed: boolean;
  errors: number;
  running: boolean;
  startedAt: number;
  /** Position last asked for (in the voice's own time); -1 = unknown. */
  sought: number;
  soughtAt: number;
  /** The picture for `sought` is in `image`. */
  arrived: boolean;
  /** Since when the decoder has had another frame than it announced; -1 = it doesn't. */
  oddSince: number;
  /** The clip moved under a running voice: line it up precisely once. */
  align: boolean;
  image: SkImage | null;
  /** `image` as it is published; the same object as long as its size stays. */
  entry: FrameEntry | null;
  /** File time of the frame in `image`; -1 = none. */
  seen: number;
  /** Run whose picture `image` holds. */
  imageOf: string | null;
  reported: boolean;
  /** The arrival of its picture tells how long a seek took. */
  timed: boolean;
};

type Still = { entry: FrameEntry; owned: boolean };

/** Numbers for the log, since the last report. */
type Tally = {
  seeks: number;
  seekMs: number;
  slowestSeekMs: number;
  playFrom: number;
  ticks: number;
  /** Shortest time between two frames of the screen, i.e. its refresh interval. */
  refreshMs: number;
  lateTicks: number;
  worstTickMs: number;
  pictures: number;
  worstLagMs: number;
};

export type EngineState = {
  voices: Voice[];
  runs: Record<string, VideoRun>;
  windows: Window[];
  audio: Record<string, AudioRun>;
  /** Sorted start and end times of audio clips; crossing one asks for a new plan. */
  audioCuts: number[];
  duration: number;
  fps: number;
  lastTs: number;
  clockRunning: boolean;
  playPressedAt: number;
  restTime: number;
  restSince: number;
  lastPrepareAt: number;
  /** Last picture shown per lane: stands in until the next clip's first one arrives. */
  lastOnLane: Record<string, Still>;
  /** Pictures of runs over the decoder limit. */
  stills: Record<string, Still>;
  askedStills: Record<string, boolean>;
  /** What `frames` holds, and the window and time range it is right for. */
  shownKeys: string;
  shownWindow: Window | null;
  shownFrom: number;
  shownUntil: number;
  /** `frames` has to be put together again. */
  dirty: boolean;
  trash: { image: SkImage | null; ex: ExtractorLike | null; ticks: number }[];
  videoStamp: number;
  audioStamp: number;
  plannedAt: number;
  idle: boolean;
  busyAt: number;
  lookedAt: number;
  tally: Tally;
};

/** The part of a Reanimated shared value the engine needs. */
export type Cell<T> = { value: T };
export type EngineCells = {
  time: Cell<number>;
  isPlaying: Cell<boolean>;
  isScrubbing: Cell<boolean>;
  frames: Cell<FrameMap>;
  drawTick: Cell<number>;
};

export type EnginePorts = {
  toImage: (frame: FrameLike, recycle: SkImage | undefined) => SkImage;
  /** Copy that outlives its texture; null if the GPU has no room. */
  copy: (image: SkImage, width: number, height: number) => SkImage | null;
  /** Makes Skia's GPU context current on this thread. */
  restoreContext: () => void;
};

/** Messages to the JS thread. */
export type EngineEvents = {
  replan: (time: number) => void;
  ended: () => void;
  voiceFailed: (voiceId: number, message: string) => void;
  wantStill: (runId: string, time: number) => void;
  /** For the diagnostics log. */
  note: (text: string) => void;
};

function newTally(): Tally {
  'worklet';
  return {
    seeks: 0,
    seekMs: 0,
    slowestSeekMs: 0,
    playFrom: -1,
    ticks: 0,
    refreshMs: 1000,
    lateTicks: 0,
    worstTickMs: 0,
    pictures: 0,
    worstLagMs: 0,
  };
}

export function createEngineState(): EngineState {
  'worklet';
  return {
    voices: [],
    runs: {},
    windows: [],
    audio: {},
    audioCuts: [],
    duration: 0,
    fps: 30,
    lastTs: -1,
    clockRunning: false,
    playPressedAt: -1,
    restTime: -1,
    restSince: 0,
    lastPrepareAt: -1e9,
    lastOnLane: {},
    stills: {},
    askedStills: {},
    shownKeys: '',
    shownWindow: null,
    shownFrom: 0,
    shownUntil: 0,
    dirty: true,
    trash: [],
    videoStamp: -1,
    audioStamp: -1,
    plannedAt: -1e9,
    idle: false,
    busyAt: 0,
    lookedAt: 0,
    tally: newTally(),
  };
}

function messageOf(e: unknown): string {
  'worklet';
  if (e && typeof e === 'object' && 'message' in e) return String((e as { message: unknown }).message);
  return String(e);
}

// ───────────────────────────── Changes from the JS thread ─────────────────────────────

export type EngineTimeline = Pick<EngineState, 'runs' | 'windows' | 'audio' | 'audioCuts' | 'duration' | 'fps'>;

/** Something changed: put the published pictures together again, and stop idling. */
function touch(s: EngineState): void {
  'worklet';
  s.dirty = true;
  s.idle = false;
}

function dropStill(s: EngineState, still: Still | undefined): void {
  'worklet';
  if (still?.owned) s.trash.push({ image: still.entry.image, ex: null, ticks: TRASH_TICKS });
}

export function engineSetTimeline(s: EngineState, next: EngineTimeline): void {
  'worklet';
  for (let i = 0; i < s.voices.length; i++) {
    const v = s.voices[i]!;
    if (v.target === null) continue;
    if (v.kind === 'audio') {
      const a = s.audio[v.target];
      const b = next.audio[v.target];
      if (a && b && a.start !== b.start) v.align = true;
    } else {
      const a = s.runs[v.target]?.clips[0];
      const b = next.runs[v.target]?.clips[0];
      if (a && b && a.origin - a.srcIn !== b.origin - b.srcIn) v.align = true;
    }
  }
  for (const id in s.stills) {
    if (!next.runs[id]) {
      dropStill(s, s.stills[id]);
      delete s.stills[id];
    }
  }
  s.runs = next.runs;
  s.windows = next.windows;
  s.audio = next.audio;
  s.audioCuts = next.audioCuts;
  s.duration = next.duration;
  s.fps = next.fps;
  s.askedStills = {};
  s.videoStamp = -1;
  s.audioStamp = -1;
  touch(s);
}

export function engineAddVoice(s: EngineState, spec: VoiceSpec, ex: ExtractorLike): void {
  'worklet';
  s.voices.push({
    ...spec,
    ex,
    prepared: false,
    preparedAt: 0,
    failed: false,
    errors: 0,
    running: false,
    startedAt: 0,
    sought: -1,
    soughtAt: 0,
    arrived: false,
    oddSince: -1,
    align: false,
    image: null,
    entry: null,
    seen: -1,
    imageOf: null,
    reported: false,
    timed: false,
  });
  touch(s);
}

function pauseVoice(v: Voice): void {
  'worklet';
  if (!v.running) return;
  v.sought = v.ex.currentTime;
  v.ex.pause();
  v.running = false;
}

export function engineAssign(s: EngineState, targets: { voiceId: number; target: string | null }[]): void {
  'worklet';
  for (let i = 0; i < targets.length; i++) {
    const change = targets[i]!;
    for (let k = 0; k < s.voices.length; k++) {
      const v = s.voices[k]!;
      if (v.id !== change.voiceId || v.target === change.target) continue;
      // Stopped first, so that it is lined up with its new clip before it runs again.
      pauseVoice(v);
      v.target = change.target;
      v.arrived = false;
      // The seek for its new clip doesn't have to wait for the last one.
      v.soughtAt = s.lastTs - SEEK_MAX_WAIT_MS;
      v.timed = false;
      const lane = change.target === null ? undefined : s.runs[change.target]?.clips[0]?.lane;
      // Its texture is about to show another clip: no longer a stand-in elsewhere.
      if (lane !== undefined && v.image) {
        for (const other in s.lastOnLane) {
          if (other !== lane && s.lastOnLane[other]!.entry.image === v.image) delete s.lastOnLane[other];
        }
      }
    }
  }
  touch(s);
}

/** Closes a voice. Pictures of it that are on screen are replaced by copies first. */
export function engineRemoveVoice(s: EngineState, cells: EngineCells, ports: EnginePorts, voiceId: number): void {
  'worklet';
  let at = 0;
  while (at < s.voices.length && s.voices[at]!.id !== voiceId) at++;
  if (at === s.voices.length) return;
  const v = s.voices[at]!;
  s.voices.splice(at, 1);
  touch(s);
  if (v.image && v.entry) {
    const frames = cells.frames.value;
    let used = false;
    for (const lane in s.lastOnLane) if (s.lastOnLane[lane]!.entry.image === v.image) used = true;
    for (const key in frames) if (frames[key]!.image === v.image) used = true;
    let entry: FrameEntry | null = null;
    if (used) {
      try {
        const image = ports.copy(v.image, v.entry.width, v.entry.height);
        if (image) entry = { ...v.entry, image };
      } catch {
        // No room on the GPU: the picture goes away with its decoder.
      }
    }
    for (const lane in s.lastOnLane) {
      if (s.lastOnLane[lane]!.entry.image !== v.image) continue;
      if (entry) s.lastOnLane[lane] = { entry, owned: true };
      else delete s.lastOnLane[lane];
    }
    const next: FrameMap = {};
    let changed = false;
    for (const key in frames) {
      if (frames[key]!.image !== v.image) {
        next[key] = frames[key]!;
        continue;
      }
      changed = true;
      if (entry) next[key] = entry;
    }
    if (changed) {
      cells.frames.value = next;
      cells.drawTick.value = cells.drawTick.value + 1;
      s.shownKeys = '';
    }
  }
  try {
    if (v.running) v.ex.pause();
  } catch {
    // It is being closed anyway.
  }
  s.trash.push({ image: v.image, ex: v.ex, ticks: TRASH_TICKS });
}

function emptyTrash(s: EngineState, now: boolean): void {
  'worklet';
  if (s.trash.length === 0) return;
  const keep: EngineState['trash'] = [];
  for (let i = 0; i < s.trash.length; i++) {
    const item = s.trash[i]!;
    if (item.ticks > 0 && !now) {
      item.ticks--;
      keep.push(item);
      continue;
    }
    try {
      item.image?.dispose();
    } catch {
      // Already gone.
    }
    try {
      item.ex?.dispose();
    } catch {
      // Already gone.
    }
  }
  s.trash = keep;
}

/** Lets go of closed decoders at once. In the background no more frames come that would do it. */
export function engineDrain(s: EngineState): void {
  'worklet';
  emptyTrash(s, true);
}

/** Closes everything at once, when the editor goes away. */
export function engineShutdown(s: EngineState): void {
  'worklet';
  for (let i = 0; i < s.voices.length; i++) s.trash.push({ image: s.voices[i]!.image, ex: s.voices[i]!.ex, ticks: 0 });
  s.voices = [];
  for (const lane in s.lastOnLane) dropStill(s, s.lastOnLane[lane]);
  for (const id in s.stills) dropStill(s, s.stills[id]);
  s.lastOnLane = {};
  s.stills = {};
  emptyTrash(s, true);
}

/** A still picture for a run that has no decoder. The engine owns it from now on. */
export function engineSetStill(s: EngineState, runId: string, entry: FrameEntry): void {
  'worklet';
  touch(s);
  if (!s.runs[runId]) {
    s.trash.push({ image: entry.image, ex: null, ticks: 0 });
    return;
  }
  dropStill(s, s.stills[runId]);
  s.stills[runId] = { entry, owned: true };
  s.shownKeys = '';
}

/** Forgets every picture, for a new project. Voices must have been removed before. */
export function engineClear(s: EngineState, cells: EngineCells): void {
  'worklet';
  for (const lane in s.lastOnLane) dropStill(s, s.lastOnLane[lane]);
  for (const id in s.stills) dropStill(s, s.stills[id]);
  s.lastOnLane = {};
  s.stills = {};
  s.askedStills = {};
  s.shownKeys = '';
  s.videoStamp = -1;
  s.audioStamp = -1;
  touch(s);
  cells.frames.value = {};
  cells.drawTick.value = cells.drawTick.value + 1;
}

// ───────────────────────────── Per frame ─────────────────────────────

function isShown(s: EngineState, v: Voice, t: number): boolean {
  'worklet';
  if (v.target === null) return false;
  if (v.kind === 'audio') {
    const clip = s.audio[v.target];
    return clip !== undefined && t >= clip.start && t < clip.end;
  }
  const run = s.runs[v.target];
  return run !== undefined && t >= run.from - 1e-4 && t < run.to;
}

function seekVoice(v: Voice, position: number, ts: number): void {
  'worklet';
  // A file opens at its first frame, so a new voice needs no seek to get there.
  if (v.prepared || v.sought >= 0 || position > 0.02) v.ex.seekTo(position);
  v.sought = position;
  v.soughtAt = ts;
  v.arrived = false;
  v.oddSince = -1;
  v.timed = true;
}

/** Opens at most one waiting decoder, what is on screen first. */
function prepareNext(s: EngineState, ports: EnginePorts, events: EngineEvents, t: number, ts: number): void {
  'worklet';
  if (ts - s.lastPrepareAt < PREPARE_GAP_MS) return;
  // The phone's decoder count includes ones that are about to close.
  for (let i = 0; i < s.trash.length; i++) if (s.trash[i]!.ex) return;
  let next: Voice | null = null;
  for (let i = 0; i < s.voices.length; i++) {
    const v = s.voices[i]!;
    if (v.prepared || v.failed || v.target === null) continue;
    if (next === null || (isShown(s, v, t) && !isShown(s, next, t))) next = v;
  }
  if (next === null) return;
  s.lastPrepareAt = ts;
  try {
    // The decoder's GPU context shares textures with the one that is current now.
    ports.restoreContext();
    next.ex.prepare();
    next.prepared = true;
    next.preparedAt = ts;
    next.soughtAt = ts;
  } catch (e) {
    next.failed = true;
    events.voiceFailed(next.id, messageOf(e));
  }
}

/** Composition time that a running voice is at, or null. Sound leads if there is any. */
function leaderTime(s: EngineState, t: number, ts: number): number | null {
  'worklet';
  let video: number | null = null;
  for (let i = 0; i < s.voices.length; i++) {
    const v = s.voices[i]!;
    if (!v.running || v.target === null || ts - v.startedAt < START_GRACE_MS || ts - v.soughtAt < START_GRACE_MS) continue;
    if (!isShown(s, v, t) || !v.ex.isPlaying) continue;
    if (v.kind === 'audio') return s.audio[v.target]!.start + (v.ex.currentTime - AUDIO_LEAD_S);
    if (video !== null) continue;
    const clip = clipInRun(s.runs[v.target]!, t);
    if (!clip.retime && t >= clip.start && t < clip.end) video = clip.origin + (v.ex.currentTime - clip.srcIn);
  }
  return video;
}

/** Is the frame for a file position in the voice's picture already? */
function isShowing(v: Voice, position: number): boolean {
  'worklet';
  return (
    v.arrived && v.imageOf === v.target && v.seen >= 0 && v.seen <= position && position < v.seen + 0.98 * v.frameDuration
  );
}

function runVideo(v: Voice, position: number, ts: number): void {
  'worklet';
  const wanted = position + AHEAD_S;
  if (!v.prepared) {
    // Open the file where it is needed, not at its start.
    if (v.sought < 0 || Math.abs(v.sought - wanted) > 0.2) seekVoice(v, wanted, ts);
    return;
  }
  if (!v.running) {
    if (v.sought >= 0 && !v.arrived && ts - v.soughtAt < SEEK_MAX_WAIT_MS) return;
    const behind = wanted - v.sought;
    // These are cheap: the decoder has the frame, or gets there without starting again.
    const near = v.arrived && ((behind > 0 && behind < STEP_AHEAD_S) || isShowing(v, wanted));
    if (v.sought < 0 || Math.abs(behind) > (near ? 0.008 : 0.05)) {
      seekVoice(v, wanted, ts);
      // It starts when the picture is there; until then the clock runs on without it.
      if (!near) return;
    }
    v.ex.play();
    v.running = true;
    v.startedAt = ts;
    v.align = false;
    return;
  }
  if (ts - v.startedAt < START_GRACE_MS || !v.ex.isPlaying) return;
  const drift = Math.abs(v.ex.currentTime - wanted);
  if ((v.align && drift > 0.02) || (drift > VIDEO_DRIFT_S && ts - v.soughtAt > RESYNC_COOLDOWN_MS)) seekVoice(v, wanted, ts);
  v.align = false;
}

function runAudio(v: Voice, position: number, ts: number): void {
  'worklet';
  if (!v.prepared) {
    if (v.sought < 0 || Math.abs(v.sought - position) > 0.2) seekVoice(v, position, ts);
    return;
  }
  if (!v.running) {
    if (v.sought < 0 || Math.abs(v.sought - position) > 0.03) seekVoice(v, position, ts);
    v.ex.play();
    v.running = true;
    v.startedAt = ts;
    v.align = false;
    return;
  }
  if (ts - v.startedAt < START_GRACE_MS || !v.ex.isPlaying) return;
  const drift = Math.abs(v.ex.currentTime - position);
  if ((v.align && drift > 0.02) || (drift > RESYNC_S && ts - v.soughtAt > RESYNC_COOLDOWN_MS)) seekVoice(v, position, ts);
  v.align = false;
}

function driveVideo(s: EngineState, v: Voice, t: number, moving: boolean, ts: number): void {
  'worklet';
  const run = v.target === null ? undefined : s.runs[v.target];
  if (!run) {
    pauseVoice(v);
    return;
  }
  const clip: VideoClip = clipInRun(run, t);
  const position = clipSourceTime(clip, t);
  const lastClip = run.clips[run.clips.length - 1]!;
  if (moving && !clip.retime && t >= run.clips[0]!.start - 1e-4 && t < lastClip.end) {
    runVideo(v, position, ts);
    return;
  }
  pauseVoice(v);
  const wanted = position + AHEAD_S;
  const off = Math.abs(v.sought - wanted);
  if (v.sought >= 0 && off < 0.001) return;
  // Past its end the picture just stays; no need to be exact while playing.
  if (v.sought >= 0 && off <= 0.06 && moving && !clip.retime && t >= lastClip.end) return;
  if (isShowing(v, wanted)) return;
  // Latest wins: the next seek waits until the last one has had its picture shown.
  const visible = t >= run.from - 1e-4 && t < run.to;
  if (v.prepared && v.sought >= 0 && !v.arrived && ts - v.soughtAt < (visible ? SEEK_MAX_WAIT_MS : 100)) return;
  seekVoice(v, wanted, ts);
}

function driveAudio(s: EngineState, v: Voice, t: number, moving: boolean, rested: boolean, ts: number): void {
  'worklet';
  const clip = v.target === null ? undefined : s.audio[v.target];
  if (!clip) {
    pauseVoice(v);
    return;
  }
  const position = AUDIO_LEAD_S + (t - clip.start);
  if (moving && t >= clip.start - AUDIO_RUNUP_S && t < clip.end) {
    runAudio(v, Math.max(0, position), ts);
    return;
  }
  pauseVoice(v);
  if (moving && t >= clip.end) return;
  if (!moving && !rested) return;
  const parked = Math.max(AUDIO_LEAD_S - AUDIO_RUNUP_S, position);
  if (t < clip.end && (v.sought < 0 || Math.abs(v.sought - parked) > 0.004)) seekVoice(v, parked, ts);
}

function voiceFor(s: EngineState, runId: string): Voice | null {
  'worklet';
  for (let i = 0; i < s.voices.length; i++) {
    const v = s.voices[i]!;
    if (v.kind === 'video' && v.target === runId && !v.failed) return v;
  }
  return null;
}

function failVoice(v: Voice, events: EngineEvents, message: string): void {
  'worklet';
  v.failed = true;
  events.voiceFailed(v.id, message);
}

/**
 * Takes the decoder's current picture if it is a new one. true when the texture
 * behind `image` has changed; other changes set `s.dirty`.
 */
function pullFrame(s: EngineState, v: Voice, ports: EnginePorts, events: EngineEvents, ts: number): boolean {
  'worklet';
  let changed = false;
  try {
    const due = v.ex.frameTime;
    if (due < 0) {
      if (ts - Math.max(v.preparedAt, v.soughtAt) > SILENT_MS) failVoice(v, events, 'no picture was decoded');
      return false;
    }
    if (Math.abs(v.seen - due) > SAME_S) {
      const frame = v.ex.decodeCompositionFrames()[VOICE_ITEM];
      if (frame && (v.image === null || Math.abs(frame.timestamp - v.seen) > SAME_S)) {
        const image = ports.toImage(frame, v.image ?? undefined);
        if (image !== v.image || v.entry === null || v.entry.width !== frame.width || v.entry.height !== frame.height) {
          v.image = image;
          v.entry = { image, width: frame.width, height: frame.height, rotation: 0 };
          s.dirty = true;
        }
        v.seen = frame.timestamp;
        changed = true;
        s.tally.pictures++;
      }
      v.errors = 0;
      // While running a newer one may have come in between. At rest it has to be the one:
      // right after a seek, a frame from before it can still be on its way.
      const right = v.running ? v.seen >= due - SAME_S && v.seen < due + 0.2 : Math.abs(v.seen - due) <= SAME_S;
      if (!right) {
        if (v.oddSince < 0) v.oddSince = ts;
        if (v.image === null && ts - v.oddSince > SILENT_MS) failVoice(v, events, 'no picture arrived');
        if (v.image === null || ts - v.oddSince < ODD_MS) return changed;
      }
    }
    v.oddSince = -1;
    if (!v.arrived) {
      v.arrived = true;
      const took = ts - v.soughtAt;
      if (!v.reported) {
        v.reported = true;
        events.note(`decoder ${v.id}: first picture after ${Math.round(took)} ms`);
      } else if (v.timed) {
        s.tally.seeks++;
        s.tally.seekMs += took;
        s.tally.slowestSeekMs = Math.max(s.tally.slowestSeekMs, took);
      }
    }
    if (v.imageOf !== v.target) {
      v.imageOf = v.target;
      s.dirty = true;
    }
  } catch (e) {
    v.errors++;
    try {
      ports.restoreContext();
    } catch {
      // Reported by the canvas.
    }
    if (v.errors >= 3) failVoice(v, events, messageOf(e));
  }
  return changed;
}

function differ(a: FrameMap, b: FrameMap): boolean {
  'worklet';
  for (const key in a) if (a[key] !== b[key]) return true;
  return false;
}

/** Puts `frames` together, if anything but the content of the pictures has changed. */
function publish(
  s: EngineState,
  cells: EngineCells,
  ports: EnginePorts,
  events: EngineEvents,
  t: number,
  changed: boolean,
): void {
  'worklet';
  const w = s.windows[windowIndexAt(s.windows, t)];
  const current = w && w.start <= t + 1e-4 ? w : null;
  if (!s.dirty && current === s.shownWindow && t >= s.shownFrom && t < s.shownUntil) {
    if (changed) cells.drawTick.value = cells.drawTick.value + 1;
    return;
  }
  s.dirty = false;
  s.shownWindow = current;
  s.shownFrom = -Infinity;
  s.shownUntil = Infinity;
  const next: FrameMap = {};
  let keys = '';
  const count = current ? current.live.length + current.held.length : 0;
  for (let i = 0; current && i < count; i++) {
    const live = i < current.live.length;
    const runId = live ? current.live[i]! : current.held[i - current.live.length]!;
    const run = s.runs[runId];
    if (!run) continue;
    const clip = clipInRun(run, t);
    const at = run.clips.indexOf(clip);
    // The same margin as in clipInRun: a split changes the keys.
    if (at > 0) s.shownFrom = Math.max(s.shownFrom, clip.from - 1e-4);
    if (at < run.clips.length - 1) s.shownUntil = Math.min(s.shownUntil, run.clips[at + 1]!.from - 1e-4);
    const v = live ? voiceFor(s, runId) : null;
    let entry: FrameEntry | null = null;
    let tag = 's';
    if (v && v.entry && v.imageOf === runId) {
      entry = v.entry;
      tag = `${v.id}`;
      const before = s.lastOnLane[clip.lane];
      if (before?.entry !== entry) {
        dropStill(s, before);
        s.lastOnLane[clip.lane] = { entry, owned: false };
      }
      if (s.stills[runId]) {
        dropStill(s, s.stills[runId]);
        delete s.stills[runId];
      }
    } else {
      // No picture of its own yet: its still, or what this lane showed last.
      let still = s.stills[runId];
      if (!still && !live) {
        const shown = cells.frames.value[clip.keys[0]!];
        const image = shown ? ports.copy(shown.image, shown.width, shown.height) : null;
        if (shown && image) {
          still = { entry: { image, width: shown.width, height: shown.height, rotation: 0 }, owned: true };
          s.stills[runId] = still;
        } else if (!s.askedStills[runId]) {
          s.askedStills[runId] = true;
          events.wantStill(runId, t);
        }
      }
      entry = still?.entry ?? s.lastOnLane[clip.lane]?.entry ?? null;
    }
    if (!entry) continue;
    for (let k = 0; k < clip.keys.length; k++) next[clip.keys[k]!] = entry;
    keys += `${clip.keys[0]!}:${tag};`;
  }
  if (keys !== s.shownKeys || differ(next, cells.frames.value)) {
    s.shownKeys = keys;
    cells.frames.value = next;
  } else if (!changed) {
    return;
  }
  cells.drawTick.value = cells.drawTick.value + 1;
}

function countPassed(cuts: number[], t: number): number {
  'worklet';
  let lo = 0;
  let hi = cuts.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (cuts[mid]! <= t) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** Asks the JS thread for new decoders when the clips near the playhead change. */
function requestPlan(s: EngineState, events: EngineEvents, t: number, ts: number): void {
  'worklet';
  if (ts - s.plannedAt < 60) return;
  const video = planStamp(s.windows, t, VIDEO_HORIZON_S);
  const audio = countPassed(s.audioCuts, t) * 4096 + countPassed(s.audioCuts, t + AUDIO_HORIZON_S);
  if (video === s.videoStamp && audio === s.audioStamp) return;
  s.videoStamp = video;
  s.audioStamp = audio;
  s.plannedAt = ts;
  events.replan(t);
}

/** Does a lane still show this voice's picture, while its next clip has none of its own? */
function isStandIn(s: EngineState, v: Voice): boolean {
  'worklet';
  if (v.entry === null) return false;
  for (const lane in s.lastOnLane) if (s.lastOnLane[lane]!.entry === v.entry) return true;
  return false;
}

/** Is a picture at the playhead still on its way? */
function waitingForPicture(s: EngineState, t: number): boolean {
  'worklet';
  // None at all: this browser or phone has no decoders, and waiting won't help.
  if (s.voices.length === 0) return false;
  const w = s.windows[windowIndexAt(s.windows, t)];
  if (!w || w.start > t + 1e-4) return false;
  for (let i = 0; i < w.live.length; i++) {
    // Without a voice: the playhead jumped here, and one is about to be opened.
    const v = voiceFor(s, w.live[i]!);
    if (!v || !v.arrived) return true;
  }
  return false;
}

/** Counts what a viewer would notice: screen frames that came late, pictures that lag behind. */
function measure(s: EngineState, t: number, frameMs: number): void {
  'worklet';
  const y = s.tally;
  y.ticks++;
  if (frameMs > 4 && frameMs < y.refreshMs) y.refreshMs = frameMs;
  if (y.ticks > 5 && frameMs > 1.7 * y.refreshMs) y.lateTicks++;
  if (frameMs > y.worstTickMs) y.worstTickMs = frameMs;
  for (let i = 0; i < s.voices.length; i++) {
    const v = s.voices[i]!;
    if (v.kind !== 'video' || !v.running || !v.arrived || !isShown(s, v, t)) continue;
    const lag = (v.ex.currentTime - v.seen - v.frameDuration) * 1000;
    if (lag > y.worstLagMs) y.worstLagMs = lag;
  }
}

function report(s: EngineState, events: EngineEvents, t: number): void {
  'worklet';
  const y = s.tally;
  if (y.playFrom >= 0 && y.ticks > 5) {
    events.note(
      `played ${y.playFrom.toFixed(1)}-${t.toFixed(1)} s: ${y.ticks} screen frames of ${y.refreshMs.toFixed(1)} ms, ` +
        `${y.lateTicks} late (worst ${Math.round(y.worstTickMs)} ms), ${y.pictures} pictures, ` +
        `furthest behind ${Math.round(y.worstLagMs)} ms`,
    );
  }
  if (y.seeks > 0) {
    events.note(`${y.seeks} seeks, ${Math.round(y.seekMs / y.seeks)} ms on average, slowest ${Math.round(y.slowestSeekMs)} ms`);
  }
  s.tally = newTally();
}

/** One frame. `ts` is the frame's timestamp in milliseconds. */
export function engineTick(
  s: EngineState,
  cells: EngineCells,
  ports: EnginePorts,
  events: EngineEvents,
  ts: number,
): void {
  'worklet';
  const frameSeconds = s.lastTs < 0 ? 0 : Math.max(0, ts - s.lastTs) / 1000;
  s.lastTs = ts;
  const scrubbing = cells.isScrubbing.value;
  const playing = cells.isPlaying.value && !scrubbing;
  let time = cells.time.value;
  if (s.idle && !playing && !scrubbing && time === s.restTime && ts - s.lookedAt < IDLE_LOOK_MS) return;
  s.idle = false;
  s.lookedAt = ts;
  emptyTrash(s, false);

  let moving = false;
  if (!playing) {
    s.playPressedAt = -1;
    if (s.clockRunning) {
      s.clockRunning = false;
      report(s, events, time);
    }
  } else if (!s.clockRunning) {
    if (s.playPressedAt < 0) s.playPressedAt = ts;
    // Starting before the first picture is there would skip the clip's opening.
    const waited = ts - s.playPressedAt;
    if (waited >= PLAY_WAIT_MS || !waitingForPicture(s, shownTime(time, s.duration, s.fps))) {
      if (waited > 100) events.note(`play waited ${Math.round(waited)} ms for the picture`);
      s.clockRunning = true;
      s.tally = newTally();
      s.tally.playFrom = time;
      moving = true;
    }
  } else {
    moving = true;
    // Someone moved the playhead while it was running: every voice follows now.
    if (s.restTime >= 0 && Math.abs(time - s.restTime) > 0.2) for (let i = 0; i < s.voices.length; i++) s.voices[i]!.align = true;
    time = advanceClock(time, frameSeconds, leaderTime(s, time, ts));
    if (time >= s.duration) {
      time = s.duration;
      moving = false;
      s.clockRunning = false;
      cells.isPlaying.value = false;
      report(s, events, time);
      events.ended();
    }
    cells.time.value = time;
  }

  if (moving || time !== s.restTime) {
    s.restTime = time;
    s.restSince = ts;
  }
  const t = shownTime(time, s.duration, s.fps);
  const rested = !scrubbing && ts - s.restSince >= AUDIO_REST_MS;

  for (let i = 0; i < s.voices.length; i++) {
    const v = s.voices[i]!;
    if (v.failed) continue;
    if (v.kind === 'video') driveVideo(s, v, t, moving, ts);
    else driveAudio(s, v, t, moving, rested, ts);
  }
  prepareNext(s, ports, events, t, ts);

  let changed = false;
  let busy = playing || scrubbing || !rested || s.trash.length > 0;
  for (let i = 0; i < s.voices.length; i++) {
    const v = s.voices[i]!;
    if (v.failed || v.target === null) continue;
    if (!v.prepared) {
      busy = true;
      continue;
    }
    if (v.kind !== 'video') continue;
    const visible = isShown(s, v, t);
    if (visible) {
      if (pullFrame(s, v, ports, events, ts)) changed = true;
    } else if (v.arrived || isStandIn(s, v)) {
      continue;
    } else {
      // It starts soon: with its first picture taken now, the cut costs nothing.
      pullFrame(s, v, ports, events, ts);
    }
    if (!v.arrived) busy = true;
  }
  publish(s, cells, ports, events, t, changed);
  requestPlan(s, events, t, ts);
  if (moving) measure(s, t, frameSeconds * 1000);

  if (busy || changed) s.busyAt = ts;
  else if (ts - s.busyAt > IDLE_AFTER_MS) {
    s.idle = true;
    if (s.tally.seeks > 0) report(s, events, time);
  }
}
