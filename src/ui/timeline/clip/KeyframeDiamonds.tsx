import { memo, useCallback, useMemo } from 'react';
import { StyleSheet, View, type AccessibilityActionEvent } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useDerivedValue, useSharedValue, type SharedValue } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { findKeyframeAt, getAnimatable, layerKeyframeTimes, listAnimatable } from '@/engine/propertyPath';
import type { Layer, PropertyPath } from '@/engine/types';
import { useEditorStore } from '@/engine/useEditorStore';
import { useProjectStore } from '@/engine/useProjectStore';
import { usePlayback } from '@/media/PlaybackProvider';
import { haptics } from '@/ui/haptics';
import { useTheme } from '@/ui/theme';

import { useHost } from '../context';
import { clamp, diamondHitWidth, nearestIndex, SNAP_DISTANCE, snapToFrame, thinOut } from '../layout';
import { isInitialRun } from '../refs';
import { useLook } from '../looks';
import type { KeyframeDiamondsProps } from '../types';
import { useClipWindow, useLayoutPps } from '../windowStore';
import { useClipContext } from './context';

const ACTIVATE = [{ name: 'activate' as const }];

function keyframeTimes(layer: Layer, paths: readonly PropertyPath[] | undefined, fps: number): number[] {
  if (!paths) return layerKeyframeTimes(layer);
  const all = paths.flatMap((path) => (getAnimatable(layer, path)?.keyframes ?? []).map((k) => k.time));
  return thinOut(all.sort((a, b) => a - b), -Infinity, Infinity, 0.5 / fps);
}

/** Remembers which keyframe was picked, so that "delete keyframe" and the easing panel know what is meant. */
function selectKeyframeAt(layer: Layer, time: number, paths: readonly PropertyPath[] | undefined, fps: number): void {
  for (const path of paths ?? listAnimatable(layer).map((p) => p.path)) {
    const animatable = getAnimatable(layer, path);
    const keyframe = animatable?.keyframes[findKeyframeAt(animatable, time, fps)];
    if (keyframe) {
      useEditorStore.getState().selectKeyframe({ layerId: layer.id, path, keyframeId: keyframe.id });
      return;
    }
  }
}

function moveKeyframes(
  layer: Layer,
  from: number,
  to: number,
  paths: readonly PropertyPath[] | undefined,
  fps: number,
): void {
  const store = useProjectStore.getState();
  store.beginGesture();
  try {
    if (!paths) store.moveKeyframesAt(layer.id, from, to);
    else {
      for (const path of paths) {
        const animatable = getAnimatable(layer, path);
        const keyframe = animatable?.keyframes[findKeyframeAt(animatable, from, fps)];
        if (keyframe) store.moveKeyframe(layer.id, path, keyframe.id, to);
      }
    }
  } finally {
    store.endGesture();
  }
}

/**
 * One diamond per moment that has a keyframe. x = 0 is the clip's start, so it
 * goes into a ClipBar (`overlay`) or into a lane that starts where the clip
 * starts. On a ClipBar the diamonds react to touch only while it is selected;
 * otherwise scrolling would keep picking them up.
 */
export const KeyframeDiamonds = memo(function KeyframeDiamonds({
  layer,
  height,
  paths,
  size = 10,
  align,
  color = '#FFFFFF',
  activeColor,
  interactive = true,
  onSelect,
}: KeyframeDiamondsProps) {
  const theme = useTheme();
  const look = useLook();
  const clip = useClipContext();
  const atBottom = clip !== null && (align ?? look.diamonds) === 'bottom';
  const segment = clip?.segment ?? null;
  const { refs, window } = useHost();
  const { seek } = usePlayback();
  const fps = useProjectStore((s) => s.project?.fps ?? 30);
  const layoutPps = useLayoutPps(window);
  const { from, to } = useClipWindow(window, layer.id, layer.start, layer.duration, { tight: true });

  // `paths` is usually a new array on every render; only its contents count.
  const pathKey = paths?.join('|');
  const times = useMemo(
    () => thinOut(keyframeTimes(layer, paths, fps), from, to, 4 / layoutPps),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [layer, pathKey, fps, from, to, layoutPps],
  );

  const { start } = layer;
  const { time } = refs;
  const active = useDerivedValue(() => {
    if (isInitialRun()) return -1;
    const local = time.value - start;
    const i = nearestIndex(times, local);
    return i >= 0 && Math.abs(times[i]! - local) < 0.5 / fps ? i : -1;
  });

  const touch = interactive && (clip ? clip.selected : true);
  const movable = touch && !layer.locked && !(clip?.locked ?? false);
  const select = useCallback(
    (at: number) => {
      selectKeyframeAt(layer, at, paths, fps);
      if (onSelect) onSelect(at);
      else seek(layer.start + at);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [layer, pathKey, fps, onSelect, seek],
  );
  const move = useCallback(
    (a: number, b: number) => moveKeyframes(layer, a, b, paths, fps),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [layer, pathKey, fps],
  );

  if (times.length === 0) return null;
  const frame = 1 / fps;
  return (
    <View style={[styles.row, { height }]} pointerEvents={touch ? 'box-none' : 'none'}>
      {times.map((t, i) => {
        const before = times[i - 1];
        const after = times[i + 1];
        const gapBefore = before === undefined ? Infinity : (t - before) * layoutPps;
        const gapAfter = after === undefined ? Infinity : (after - t) * layoutPps;
        return (
          <Diamond
            key={t}
            time={t}
            index={i}
            active={active}
            shift={clip?.contentShift}
            min={before === undefined ? 0 : before + frame}
            max={after === undefined ? layer.duration : after - frame}
            layerStart={start}
            fps={fps}
            layoutPps={layoutPps}
            size={size}
            hitWidth={diamondHitWidth(gapBefore, gapAfter, size)}
            height={height}
            atBottom={atBottom}
            marked={segment !== null && (Math.abs(t - segment.from) < 0.5 / fps || Math.abs(t - segment.to) < 0.5 / fps)}
            color={color}
            activeColor={activeColor ?? theme.keyframe}
            touch={touch}
            movable={movable}
            onSelect={select}
            onMove={move}
          />
        );
      })}
    </View>
  );
});

type DiamondProps = {
  time: number;
  index: number;
  active: SharedValue<number>;
  shift: SharedValue<number> | undefined;
  min: number;
  max: number;
  layerStart: number;
  fps: number;
  layoutPps: number;
  size: number;
  hitWidth: number;
  height: number;
  atBottom: boolean;
  /** At an end of the highlighted segment. */
  marked: boolean;
  color: string;
  activeColor: string;
  touch: boolean;
  movable: boolean;
  onSelect: (time: number) => void;
  onMove: (from: number, to: number) => void;
};

const Diamond = memo(function Diamond(props: DiamondProps) {
  const { time, index, active, shift, min, max, layerStart, fps, layoutPps } = props;
  const { size, hitWidth, height, atBottom, marked, color, activeColor, touch, movable, onSelect, onMove } = props;
  const { refs } = useHost();
  const { pps, time: playhead, swallowTap } = refs;
  const { mode, snapTime } = refs.drag;
  /** Where it is dragged to, seconds from its own time. */
  const offset = useSharedValue(0);
  const held = useSharedValue(false);

  const commit = useCallback(
    (to: number) => {
      onMove(time, to);
      // If the edit went through, a diamond with a new time has replaced this one.
      setTimeout(() => {
        offset.value = 0;
      }, 0);
    },
    [onMove, time, offset],
  );

  const gesture = useMemo(() => {
    const tap = Gesture.Tap()
      .enabled(touch)
      .maxDuration(400)
      .onEnd((_e, success) => {
        'worklet';
        if (success && !swallowTap.value) scheduleOnRN(onSelect, time);
      });
    const pan = Gesture.Pan()
      .enabled(movable)
      .maxPointers(1)
      .activeOffsetX([-4, 4])
      .onStart(() => {
        'worklet';
        if (mode.value !== 'none') return;
        held.value = true;
        mode.value = 'keyframe';
        scheduleOnRN(haptics.impact);
      })
      .onUpdate((e) => {
        'worklet';
        if (!held.value) return;
        const wanted = time + e.translationX / pps.value;
        const target = playhead.value - layerStart;
        const snapped = Math.abs(target - wanted) <= SNAP_DISTANCE / pps.value && target >= min && target <= max;
        // Frames are counted on the composition's clock, like the engine does.
        const at = snapToFrame(layerStart + (snapped ? target : wanted), fps) - layerStart;
        offset.value = clamp(at, min, Math.max(min, max)) - time;
        snapTime.value = snapped ? playhead.value : -1;
      })
      .onFinalize((_e, success) => {
        'worklet';
        if (!held.value) return;
        held.value = false;
        mode.value = 'none';
        snapTime.value = -1;
        if (success && Math.abs(offset.value) > 0.25 / fps) scheduleOnRN(commit, time + offset.value);
        else offset.value = 0;
      });
    return Gesture.Race(pan, tap);
    // Shared values never change identity.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [touch, movable, time, layerStart, min, max, fps, onSelect, commit]);

  const place = useAnimatedStyle(() => ({
    transform: [
      {
        translateX: isInitialRun()
          ? time * layoutPps - hitWidth / 2
          : (time + offset.value) * pps.value + (shift ? shift.value : 0) - hitWidth / 2,
      },
    ],
  }));
  const look = useAnimatedStyle(() => {
    const on = marked || (!isInitialRun() && (held.value || active.value === index));
    return {
      backgroundColor: on ? activeColor : color,
      transform: [{ rotate: '45deg' }, { scale: on ? 1.25 : 1 }],
    };
  });

  const onAccessibilityAction = useCallback(
    (e: AccessibilityActionEvent) => {
      if (e.nativeEvent.actionName === 'activate') onSelect(time);
    },
    [onSelect, time],
  );

  return (
    <GestureDetector gesture={gesture}>
      <Animated.View
        style={[styles.hit, { width: hitWidth, height }, atBottom && styles.bottom, place]}
        collapsable={false}
        accessible={touch}
        accessibilityRole="button"
        accessibilityLabel={`Keyframe at ${time.toFixed(2)} seconds`}
        accessibilityActions={ACTIVATE}
        onAccessibilityAction={onAccessibilityAction}
      >
        <Animated.View style={[styles.diamond, { width: size, height: size }, look]} />
      </Animated.View>
    </GestureDetector>
  );
});

const styles = StyleSheet.create({
  row: { position: 'absolute', left: 0, top: 0, width: 1 },
  hit: { position: 'absolute', left: 0, top: 0, alignItems: 'center', justifyContent: 'center' },
  bottom: { justifyContent: 'flex-end', paddingBottom: 4 },
  diamond: { borderRadius: 1.5, borderWidth: 1, borderColor: 'rgba(0, 0, 0, 0.65)' },
});
