import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { AccessibilityActionEvent } from 'react-native';
import { StyleSheet, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { useAnimatedReaction, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { haptics } from './haptics';
import type { SliderProps } from './props';
import { clampNumber, coarseStep, fractionToValue, snapToStep, valueToFraction } from './sliderMath';
import { useTheme } from './theme';
import { tokens } from './tokens';
import { Txt } from './Txt';
import { useFrameCoalesced } from './useFrameCoalesced';

const THUMB = 18;
const TRACK = 4;
/** Within this distance of the thumb a drag keeps its offset; further away it jumps. */
const GRAB = 28;
/** The default value attracts the thumb from this many dp. */
const MAGNET = 5;
const DOUBLE_TAP_MS = 280;

export const Slider = memo(function Slider({
  value,
  min,
  max,
  step = 1,
  onChange,
  onBegin,
  onEnd,
  defaultValue,
  bipolar = false,
  format,
  width,
  disabled = false,
  haptics: hapticsOn = true,
  logarithmic = false,
  onChangeUI,
  trackColor,
  liveValue,
  testID,
  accessibilityLabel,
}: SliderProps) {
  const theme = useTheme();
  const [dragValue, setDragValue] = useState<number | null>(null);
  const dragging = dragValue !== null;

  const fraction = useSharedValue(valueToFraction(value, min, max, logarithmic));
  const trackWidth = useSharedValue(0);
  const held = useSharedValue(false);
  const lastValue = useSharedValue(value);
  const lastTap = useSharedValue(0);
  const startX = useSharedValue(0);
  const grab = useSharedValue(0);
  const grow = useSharedValue(1);

  // The thumb follows the prop, except while held or driven from the UI thread.
  const hasLive = liveValue !== undefined;
  useEffect(() => {
    if (!dragging && !hasLive) fraction.value = valueToFraction(value, min, max, logarithmic);
  }, [value, min, max, logarithmic, dragging, hasLive, fraction]);
  useAnimatedReaction(
    () => (liveValue ? liveValue.value : null),
    (v) => {
      if (v !== null && !held.value) fraction.value = valueToFraction(v, min, max, logarithmic);
    },
  );

  const handlers = useRef({ onChange, onBegin, onEnd });
  useEffect(() => {
    handlers.current = { onChange, onBegin, onEnd };
  }, [onChange, onBegin, onEnd]);
  const emit = useCallback((v: number) => handlers.current.onChange(v), []);
  const { push, flush } = useFrameCoalesced(emit);

  const begin = useCallback((v: number) => {
    setDragValue(v);
    handlers.current.onBegin?.();
  }, []);
  // Without a visible number there is nothing to re-render while dragging.
  const showsValue = format !== undefined;
  const change = useCallback(
    (v: number) => {
      if (showsValue) setDragValue(v);
      push(v);
    },
    [push, showsValue],
  );
  const end = useCallback(
    (v: number) => {
      flush();
      handlers.current.onEnd?.(v);
      setDragValue(null);
    },
    [flush],
  );
  const setOnce = useCallback(
    (v: number) => {
      handlers.current.onBegin?.();
      handlers.current.onChange(v);
      handlers.current.onEnd?.(v);
    },
    [],
  );

  const gesture = useMemo(() => {
    const valueAt = (x: number) => {
      'worklet';
      const w = trackWidth.value;
      if (w <= 0) return lastValue.value;
      const f = clampNumber(x / w, 0, 1);
      if (defaultValue !== undefined) {
        const d = valueToFraction(defaultValue, min, max, logarithmic);
        if (Math.abs(f - d) * w < MAGNET) return defaultValue;
      }
      return snapToStep(fractionToValue(f, min, max, logarithmic), min, max, step);
    };
    const feel = (next: number) => {
      'worklet';
      if (hapticsOn && defaultValue !== undefined && next === defaultValue && lastValue.value !== defaultValue) {
        scheduleOnRN(haptics.tick);
      }
    };

    const pan = Gesture.Pan()
      .enabled(!disabled)
      .maxPointers(1)
      .activeOffsetX([-4, 4])
      .failOffsetY([-14, 14])
      .onBegin((e) => {
        startX.value = e.x;
      })
      .onStart(() => {
        const thumbX = fraction.value * trackWidth.value;
        grab.value = Math.abs(startX.value - thumbX) < GRAB ? thumbX - startX.value : 0;
        held.value = true;
        grow.value = withTiming(1.25, { duration: tokens.motion.fast });
        lastValue.value = fractionToValue(fraction.value, min, max, logarithmic);
        scheduleOnRN(begin, snapToStep(lastValue.value, min, max, step));
      })
      .onUpdate((e) => {
        const next = valueAt(e.x + grab.value);
        fraction.value = valueToFraction(next, min, max, logarithmic);
        if (next === lastValue.value) return;
        feel(next);
        lastValue.value = next;
        onChangeUI?.(next);
        scheduleOnRN(change, next);
      })
      .onFinalize(() => {
        if (!held.value) return;
        held.value = false;
        grow.value = withTiming(1, { duration: tokens.motion.fast });
        scheduleOnRN(end, valueAt(fraction.value * trackWidth.value));
      });

    const tap = Gesture.Tap()
      .enabled(!disabled)
      .maxDuration(280)
      .maxDistance(10)
      .onEnd((e, success) => {
        if (!success) return;
        const now = Date.now();
        const double = now - lastTap.value < DOUBLE_TAP_MS && defaultValue !== undefined;
        lastTap.value = double ? 0 : now;
        const next = double ? defaultValue : valueAt(e.x);
        lastValue.value = fractionToValue(fraction.value, min, max, logarithmic);
        feel(next);
        lastValue.value = next;
        fraction.value = withTiming(valueToFraction(next, min, max, logarithmic), { duration: tokens.motion.fast });
        onChangeUI?.(next);
        scheduleOnRN(setOnce, next);
      });

    return Gesture.Race(pan, tap);
  }, [
    disabled, min, max, step, logarithmic, defaultValue, hapticsOn, onChangeUI,
    begin, change, end, setOnce, fraction, grab, grow, held, lastTap, lastValue, startX, trackWidth,
  ]);

  const origin = bipolar ? valueToFraction(clampNumber(defaultValue ?? 0, min, max), min, max, logarithmic) : 0;
  const thumbStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: fraction.value * trackWidth.value - THUMB / 2 }, { scale: grow.value }],
  }));
  const fillStyle = useAnimatedStyle(() => {
    const from = Math.min(origin, fraction.value);
    const span = Math.abs(fraction.value - origin);
    return { transform: [{ translateX: from * trackWidth.value }, { scaleX: Math.max(span, 0.0001) }] };
  });

  const shown = dragValue ?? value;
  const onAction = (e: AccessibilityActionEvent) => {
    const by = coarseStep(min, max, step) * (e.nativeEvent.actionName === 'increment' ? 1 : -1);
    setOnce(snapToStep(value + by, min, max, step));
  };

  return (
    <View style={[styles.root, width !== undefined ? { width } : styles.flex, disabled && styles.disabled]}>
      <GestureDetector gesture={gesture}>
        <View
          testID={testID}
          style={styles.touch}
          collapsable={false}
          onLayout={(e) => {
            trackWidth.value = e.nativeEvent.layout.width;
          }}
          accessible
          accessibilityRole="adjustable"
          accessibilityLabel={accessibilityLabel}
          accessibilityValue={{ text: format ? format(shown) : String(Math.round(shown * 100) / 100) }}
          accessibilityState={{ disabled }}
          accessibilityActions={ACTIONS}
          onAccessibilityAction={onAction}
        >
          <View style={[styles.track, { backgroundColor: trackColor ?? theme.track }]}>
            <Animated.View style={[styles.fill, { backgroundColor: theme.accent }, fillStyle]} />
          </View>
          {defaultValue !== undefined && defaultValue > min && defaultValue < max ? (
            <View
              pointerEvents="none"
              style={[
                styles.tick,
                {
                  backgroundColor: theme.textFaint,
                  left: `${valueToFraction(defaultValue, min, max, logarithmic) * 100}%`,
                },
              ]}
            />
          ) : null}
          <Animated.View pointerEvents="none" style={[styles.thumb, thumbStyle]} />
        </View>
      </GestureDetector>
      {format ? (
        <Txt size="sm" tabular align="right" style={styles.value} numberOfLines={1}>
          {format(shown)}
        </Txt>
      ) : null}
    </View>
  );
});

const ACTIONS = [{ name: 'increment' }, { name: 'decrement' }];

const styles = StyleSheet.create({
  root: { flexDirection: 'row', alignItems: 'center', minHeight: tokens.hit, paddingHorizontal: THUMB / 2 },
  flex: { flex: 1 },
  touch: { flex: 1, height: tokens.hit, justifyContent: 'center' },
  track: { height: TRACK, borderRadius: TRACK / 2, overflow: 'hidden' },
  fill: { position: 'absolute', left: 0, top: 0, bottom: 0, width: '100%', transformOrigin: 'left' },
  tick: { position: 'absolute', width: 2, height: 10, marginLeft: -1, borderRadius: 1, top: tokens.hit / 2 - 5 },
  thumb: {
    position: 'absolute',
    left: 0,
    width: THUMB,
    height: THUMB,
    borderRadius: THUMB / 2,
    backgroundColor: '#FFFFFF',
    boxShadow: [{ offsetX: 0, offsetY: 1, blurRadius: 3, color: 'rgba(0, 0, 0, 0.5)' }],
  },
  value: { width: 48, marginLeft: tokens.space.sm },
  disabled: { opacity: 0.4 },
});
