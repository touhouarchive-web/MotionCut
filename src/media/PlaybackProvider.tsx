import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';
import { useAnimatedReaction, useSharedValue, type SharedValue } from 'react-native-reanimated';
import { scheduleOnRN, scheduleOnUI } from 'react-native-worklets';

import { compileScene } from '@/engine/compileScene';
import type { ProjectState } from '@/engine/storeTypes';
import type { ID, LiveOverrides, Project, Scene } from '@/engine/types';
import { isGestureActive, useProjectStore } from '@/engine/useProjectStore';
import { toast } from '@/ui/hosts/toast';

import { dropStaleBakes, retryFailedBakes, syncBakes, useBakeJobs } from './bakeStore';
import { isExporting, whenNotExporting } from './export/exportState';
import { timeInComp } from './playback/compTime';
import { createImageLibrary } from './playback/imageLibrary';
import { errorText, mediaLog } from './playback/log';
import { createSession } from './playback/session';
import { loadStill } from './playback/stills';
import { registerPreview, setPreviewPlaying } from './playback/suspend';
import type { FrameMap, ImageMap, Playback } from './types';

const PlaybackContext = createContext<Playback | null>(null);

/** Retimed copies are started once edits have paused this long and no finger is dragging. */
const BAKE_DELAY_MS = 450;
const GESTURE_POLL_MS = 200;
/** The canvas may still draw a removed image for a moment. */
const IMAGE_RELEASE_MS = 2000;

export function usePlayback(): Playback {
  const playback = useContext(PlaybackContext);
  if (!playback) throw new Error('usePlayback() needs a <PlaybackProvider> above it.');
  return playback;
}

function uiPlay(time: SharedValue<number>, isPlaying: SharedValue<boolean>, duration: number): void {
  'worklet';
  if (time.value >= duration - 1e-3) time.value = 0;
  isPlaying.value = true;
}

/** Start of the frame that is showing at `time`. */
function frameStart(time: number, fps: number): number {
  'worklet';
  return Math.floor(time * fps + 1e-3) / fps;
}

function uiPause(
  time: SharedValue<number>,
  isPlaying: SharedValue<boolean>,
  fps: number,
  duration: number,
  request: number,
  applied: (request: number) => void,
): void {
  'worklet';
  if (isPlaying.value) {
    isPlaying.value = false;
    // Rest on the frame that is showing, where edits will land.
    if (time.value < duration) time.value = frameStart(time.value, fps);
  }
  scheduleOnRN(applied, request);
}

function uiSeek(time: SharedValue<number>, value: number, request: number, applied: (request: number) => void): void {
  'worklet';
  time.value = value;
  scheduleOnRN(applied, request);
}

function uiLimitTime(time: SharedValue<number>, duration: number): void {
  'worklet';
  if (time.value > duration) time.value = duration;
}

function uiRedraw(drawTick: SharedValue<number>): void {
  'worklet';
  drawTick.value = drawTick.value + 1;
}

type Current = { project: Project; scene: Scene; compId: ID; duration: number; empty: boolean };

export function PlaybackProvider({ children }: { children: ReactNode }) {
  const time = useSharedValue(0);
  const isPlaying = useSharedValue(false);
  const isScrubbing = useSharedValue(false);
  const scene = useSharedValue<Scene | null>(null);
  const activeCompId = useSharedValue<ID | null>(null);
  const frames = useSharedValue<FrameMap>({});
  const images = useSharedValue<ImageMap>({});
  const overrides = useSharedValue<LiveOverrides>({});
  const drawTick = useSharedValue(0);

  const [playing, setPlaying] = useState(false);
  const [duration, setDuration] = useState(0);

  const current = useRef<Current | null>(null);
  /**
   * The last seek or pause that the UI thread hasn't confirmed yet. Until then
   * `time` still has the old value there. `time` is null for a pause.
   */
  const pending = useRef<{ request: number; time: number | null } | null>(null);
  const requests = useRef(0);
  const applied = useCallback((request: number) => {
    if (pending.current?.request === request) pending.current = null;
  }, []);

  const writeTime = useCallback(
    (value: number) => {
      const request = ++requests.current;
      pending.current = { request, time: value };
      scheduleOnUI(uiSeek, time, value, request, applied);
    },
    [applied, time],
  );

  const getTime = useCallback((): number => {
    if (!pending.current) return time.value;
    return pending.current.time ?? frameStart(time.value, current.current?.scene.fps ?? 30);
  }, [time]);

  /** Known at once, unlike the state: two quick taps have to start and stop. */
  const playingNow = useRef(false);
  const markPlaying = useCallback((now: boolean) => {
    playingNow.current = now;
    setPreviewPlaying(now);
    setPlaying(now);
  }, []);

  const play = useCallback(() => {
    const now = current.current;
    if (!now || now.empty) return;
    markPlaying(true);
    scheduleOnUI(uiPlay, time, isPlaying, now.duration);
  }, [isPlaying, markPlaying, time]);

  const pause = useCallback(() => {
    const request = ++requests.current;
    // A seek just before it stays the better answer to "where are we?".
    if (playingNow.current && !pending.current) pending.current = { request, time: null };
    markPlaying(false);
    scheduleOnUI(uiPause, time, isPlaying, current.current?.scene.fps ?? 30, current.current?.duration ?? 0, request, applied);
  }, [applied, isPlaying, markPlaying, time]);

  useEffect(() => {
    if (!playing) return;
    void activateKeepAwakeAsync('playback').catch(() => undefined);
    return () => void deactivateKeepAwake('playback').catch(() => undefined);
  }, [playing]);

  const toggle = useCallback(() => (playingNow.current ? pause() : play()), [pause, play]);

  const seek = useCallback(
    (to: number) => {
      const now = current.current;
      if (!now || !Number.isFinite(to)) return;
      const snapped = Math.round(to * now.scene.fps) / now.scene.fps;
      writeTime(Math.min(now.duration, Math.max(0, snapped)));
    },
    [writeTime],
  );

  const stepFrames = useCallback(
    (n: number) => {
      const now = current.current;
      if (!now) return;
      const from = getTime();
      if (playingNow.current) pause();
      seek((Math.floor(from * now.scene.fps + 1e-3) + n) / now.scene.fps);
    },
    [getTime, pause, seek],
  );

  // The UI thread stops playback at the end of the timeline.
  useAnimatedReaction(
    () => isPlaying.value,
    (now, before) => {
      if (before !== null && now !== before) scheduleOnRN(markPlaying, now);
    },
  );

  useEffect(() => {
    const created = createSession({
      cells: { time, isPlaying, isScrubbing, frames, drawTick },
      onEnded: () => markPlaying(false),
      assetName: (id) => current.current?.project.assets[id]?.name ?? null,
    });

    let bakeTimer: ReturnType<typeof setTimeout> | null = null;
    const startBakes = () => {
      bakeTimer = null;
      if (isGestureActive()) bakeTimer = setTimeout(startBakes, GESTURE_POLL_MS);
      else syncBakes(current.current?.project ?? null);
    };
    const bakeSoon = () => {
      if (bakeTimer) clearTimeout(bakeTimer);
      bakeTimer = setTimeout(startBakes, BAKE_DELAY_MS);
      if (current.current) dropStaleBakes(current.current.project);
    };

    const library = createImageLibrary({
      load: loadStill,
      publish: (map) => {
        images.value = map;
        scheduleOnUI(uiRedraw, drawTick);
      },
      release: (image) => void setTimeout(() => image.dispose(), IMAGE_RELEASE_MS),
      onError: (id, e) => {
        const name = current.current?.project.assets[id]?.name ?? 'An image';
        mediaLog('e', 'image', `${name}: ${errorText(e)}`);
        toast(`“${name}” can’t be opened`);
      },
    });

    let group: ID | null = null;
    let lastCompiled: { project: Project; compId: ID } | null = null;

    const apply = (state: Pick<ProjectState, 'project' | 'activeCompId'>) => {
      const before = current.current;
      const project = state.project;
      if (!project) {
        if (!before) return;
        current.current = null;
        lastCompiled = null;
        group = null;
        pause();
        scene.value = null;
        activeCompId.value = null;
        overrides.value = {};
        setDuration(0);
        library.sync(null);
        bakeSoon();
        created.controller.setTimeline(null, 0);
        created.clear();
        return;
      }
      const wantedComp = state.activeCompId && project.comps[state.activeCompId] ? state.activeCompId : project.rootCompId;
      if (lastCompiled?.project === project && lastCompiled.compId === wantedComp) return;
      const compiled = compileScene(project);
      lastCompiled = { project, compId: wantedComp };
      const empty = Object.keys(project.comps[wantedComp]?.layers ?? {}).length === 0;
      // A scene is never shorter than a frame. With nothing in it the playhead still has only 0 to stand on.
      const length = empty ? 0 : (compiled.comps[wantedComp]?.duration ?? 0);
      const sameProject = before?.project.id === project.id;

      if (!sameProject) {
        if (before) pause();
        group = null;
        overrides.value = {};
        created.controller.setTimeline(null, 0);
        created.controller.forgetFailures();
        created.clear();
        writeTime(0);
      } else if (before && before.compId !== wantedComp) {
        const from = getTime();
        pause();
        const moved = timeInComp(compiled, before.compId, wantedComp, from, group);
        group = moved.group;
        overrides.value = {};
        writeTime(Math.min(length, moved.time));
      } else if (before && length < before.duration) {
        scheduleOnUI(uiLimitTime, time, length);
      }

      current.current = {
        project,
        scene: compiled,
        compId: wantedComp,
        duration: length,
        empty,
      };
      if (before?.scene !== compiled) scene.value = compiled;
      if (before?.compId !== wantedComp) activeCompId.value = wantedComp;
      scheduleOnUI(uiRedraw, drawTick);
      setDuration(length);
      // Only after a jump do we know for sure where the playhead is.
      created.controller.setTimeline({ project, scene: compiled, compId: wantedComp }, pending.current?.time ?? null);
      library.sync(project);
      bakeSoon();
    };

    const unsubscribeStore = useProjectStore.subscribe(apply);
    apply(useProjectStore.getState());

    // A finished (or lost) baked file changes what the players should open.
    const unsubscribeBakes = useBakeJobs.subscribe((state, previous) => {
      const now = current.current;
      if (state.filesVersion === previous.filesVersion || !now) return;
      created.controller.setTimeline({ project: now.project, scene: now.scene, compId: now.compId }, null);
      bakeSoon();
    });

    // An export needs the phone's few decoders for itself.
    const unregister = registerPreview(() => {
      pause();
      mediaLog('i', 'player', 'decoders released for other work');
      return created.controller.suspend();
    });
    if (isExporting()) void whenNotExporting().then(created.controller.suspend());

    let resume: (() => void) | null = null;
    const appState = AppState.addEventListener('change', (next) => {
      if (next === 'background' && !resume) {
        pause();
        resume = created.controller.suspend();
        created.drain();
        mediaLog('i', 'player', 'in background, decoders released');
      } else if (next === 'active' && resume) {
        resume();
        resume = null;
        // Android may have taken the encoder away while we were gone.
        retryFailedBakes();
        mediaLog('i', 'player', 'back in front');
      }
    });

    return () => {
      unsubscribeStore();
      unsubscribeBakes();
      unregister();
      appState.remove();
      if (bakeTimer) clearTimeout(bakeTimer);
      syncBakes(null);
      created.dispose();
      setPreviewPlaying(false);
      current.current = null;
      images.value = {};
      frames.value = {};
      library.dispose();
    };
  }, [
    activeCompId, drawTick, frames, getTime, images, isPlaying, isScrubbing, markPlaying, overrides, pause, scene, time,
    writeTime,
  ]);

  const value = useMemo<Playback>(
    () => ({
      time,
      isPlaying,
      playing,
      duration,
      isScrubbing,
      scene,
      activeCompId,
      frames,
      images,
      overrides,
      drawTick,
      play,
      pause,
      toggle,
      seek,
      stepFrames,
      getTime,
    }),
    [
      time, isPlaying, playing, duration, isScrubbing, scene, activeCompId, frames, images, overrides, drawTick,
      play, pause, toggle, seek, stepFrames, getTime,
    ],
  );

  return <PlaybackContext.Provider value={value}>{children}</PlaybackContext.Provider>;
}
