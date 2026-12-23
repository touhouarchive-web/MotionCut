import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { useDerivedValue, useSharedValue } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { useShallow } from 'zustand/react/shallow';

import { retimedDuration, speedAt, timelineToSource } from '@/engine/timeMap';
import type { TimedLayer } from '@/engine/timeMap';
import type { ID, Speed, SpeedPoint } from '@/engine/types';
import { useProjectStore } from '@/engine/useProjectStore';
import { usePlayback } from '@/media/PlaybackProvider';

import { Button } from '../Button';
import { formatDuration, formatRate } from '../format';
import { haptics } from '../haptics';
import { selectLayer } from '../layerSelect';
import type { SpeedCurveEditorProps } from '../props';
import { useTheme } from '../theme';
import { tokens } from '../tokens';
import { Txt } from '../Txt';
import { useFrameCoalesced } from '../useFrameCoalesced';
import { useThrottledValue } from '../usePlayhead';
import type { Plot } from './curveGeometry';
import { nearestPoint, toPlotX } from './curveGeometry';
import { SpeedGraph } from './SpeedGraph';
import {
  canAddPoint, flatPoints, innerPointNear, insertPoint, MAX_GRAPH_RATE, MIN_GRAPH_RATE, movePoint, RATE_LINES,
  rateToY, roundRate, yToRate,
} from './speedGeometry';
import { SpeedPresets } from './SpeedPresets';

const REACH = 40;
/** Room for the rate labels. */
const LEFT = 42;
const LABELLED: readonly number[] = [10, 2, 1, 0.5, 0.1];

type Timing = TimedLayer & { start: number };

function useTiming(layerId: ID | undefined): Timing | null {
  return useProjectStore(
    useShallow((s) => {
      const layer = layerId ? selectLayer(s, layerId) : null;
      if (!layer || (layer.type !== 'video' && layer.type !== 'audio')) return null;
      const { start, duration, sourceIn, sourceOut, speed, reversed } = layer;
      return { start, duration, sourceIn, sourceOut, speed, reversed };
    }),
  );
}

/** Speed ramp: playback rate over the clip, on a log scale from 0.1x to 10x. */
export const SpeedCurveEditor = memo(function SpeedCurveEditor({
  speed,
  onChange,
  onBegin,
  onEnd,
  layerId,
  sourceSpan,
  height = 190,
  compact = false,
}: SpeedCurveEditorProps) {
  const theme = useTheme();
  const { time, getTime } = usePlayback();
  const timing = useTiming(layerId);
  const [width, setWidth] = useState(0);
  const plot = useMemo<Plot>(
    () => {
      const top = compact ? 27 : 14;
      return { x: LEFT, y: top, width: Math.max(1, width - LEFT - 16), height: height - top - (compact ? 10 : 14) };
    },
    [width, height, compact],
  );

  // The points being shown. Only this component moves them; `speed` is followed when it changes outside.
  const [curve, setCurve] = useState<{ preset: string | null; points: SpeedPoint[] }>(() => asCurve(speed));
  const points = useSharedValue<SpeedPoint[]>(curve.points);
  const echoed = useRef(JSON.stringify(speed));
  const dragging = useRef(false);
  useEffect(() => {
    const key = JSON.stringify(speed);
    if (key === echoed.current || dragging.current) return;
    echoed.current = key;
    const next = asCurve(speed);
    setCurve(next);
    points.value = next.points;
  }, [speed, points]);

  const callbacks = useRef({ onChange, onBegin, onEnd });
  useEffect(() => {
    callbacks.current = { onChange, onBegin, onEnd };
  }, [onChange, onBegin, onEnd]);
  const send = useCallback((next: { preset: string | null; points: SpeedPoint[] }): Speed => {
    const out: Speed = { mode: 'curve', ...next };
    echoed.current = JSON.stringify(out);
    setCurve(next);
    callbacks.current.onChange(out);
    return out;
  }, []);
  /** A whole edit in one go: presets, add, remove. */
  const commit = (next: { preset: string | null; points: SpeedPoint[] }) => {
    points.value = next.points;
    callbacks.current.onBegin?.();
    callbacks.current.onEnd?.(send(next));
  };

  const emit = useCallback((next: SpeedPoint[]) => void send({ preset: null, points: next }), [send]);
  const { push, flush } = useFrameCoalesced(emit);
  const begin = useCallback(() => {
    dragging.current = true;
    callbacks.current.onBegin?.();
  }, []);
  const end = useCallback(
    (next: SpeedPoint[]) => {
      flush();
      dragging.current = false;
      callbacks.current.onEnd?.({ mode: 'curve', preset: null, points: next });
    },
    [flush],
  );

  const selected = useSharedValue(-1);
  const [selectedIndex, setSelectedIndex] = useState(-1);
  useThrottledValue(selected, setSelectedIndex, 30);

  const grabX = useSharedValue(0);
  const grabY = useSharedValue(0);
  const moved = useSharedValue(false);
  const gesture = useMemo(() => {
    return Gesture.Pan()
      .minDistance(2)
      .maxPointers(1)
      .shouldCancelWhenOutside(false)
      .onTouchesDown((e, manager) => {
        const touch = e.allTouches[0];
        if (!touch || moved.value) return;
        const spots: { x: number; y: number }[] = [];
        for (let i = 0; i < points.value.length; i++) {
          const p = points.value[i];
          if (p) spots.push({ x: toPlotX(plot, p.x), y: rateToY(plot, p.rate) });
        }
        const hit = nearestPoint(spots, touch.x, touch.y, REACH);
        selected.value = hit;
        const spot = spots[hit];
        if (!spot) {
          manager.fail();
          return;
        }
        // From the finger to the point it holds.
        grabX.value = spot.x - touch.x;
        grabY.value = spot.y - touch.y;
      })
      .onStart(() => {
        moved.value = true;
        scheduleOnRN(begin);
      })
      .onUpdate((e) => {
        const i = selected.value;
        const before = points.value[i];
        if (!before) return;
        const y = grabY.value + e.y;
        // Normal speed attracts: it is the value people look for most.
        const atNormal = Math.abs(y - rateToY(plot, 1)) < 5;
        const rate = atNormal ? 1 : roundRate(yToRate(plot, y));
        if (rate === 1 && before.rate !== 1) scheduleOnRN(haptics.tick);
        const x = (grabX.value + e.x - plot.x) / plot.width;
        const next = movePoint(points.value, i, x, rate);
        points.value = next;
        scheduleOnRN(push, next);
      })
      .onFinalize(() => {
        if (!moved.value) return;
        moved.value = false;
        scheduleOnRN(end, points.value);
      });
  }, [plot, points, selected, grabX, grabY, moved, begin, push, end]);

  const playhead = useDerivedValue(() => {
    if (!timing) return -1;
    const local = time.value - timing.start;
    const span = timing.sourceOut - timing.sourceIn;
    if (local < 0 || local > timing.duration || !(span > 0)) return -1;
    return Math.min(1, Math.max(0, (timelineToSource(timing, local) - timing.sourceIn) / span));
  });
  // Rounded: the buttons only care about 1% steps.
  const coarse = useDerivedValue(() => Math.round(playhead.value * 100) / 100);
  const [headX, setHeadX] = useState(-1);
  useThrottledValue(coarse, setHeadX);

  const readPlayhead = () => {
    if (!timing) return -1;
    const span = timing.sourceOut - timing.sourceIn;
    const local = getTime() - timing.start;
    return span > 0 && local >= 0 && local <= timing.duration
      ? (timelineToSource(timing, local) - timing.sourceIn) / span
      : -1;
  };
  const addHere = () => {
    const x = readPlayhead();
    if (!canAddPoint(curve.points, x)) return;
    const point = { x: Math.round(x * 1e4) / 1e4, rate: roundRate(clampRate(speedAt({ mode: 'curve', ...curve }, x))) };
    const next = insertPoint(curve.points, point);
    haptics.impact();
    selected.value = next.indexOf(point);
    commit({ preset: null, points: next });
  };
  const inner = (i: number) => i > 0 && i < curve.points.length - 1;
  const removable = inner(selectedIndex) ? selectedIndex : innerPointNear(curve.points, headX);
  const removePoint = () => {
    if (removable < 0) return;
    haptics.impact();
    selected.value = -1;
    commit({ preset: null, points: curve.points.filter((_, i) => i !== removable) });
  };

  const span = sourceSpan ?? (timing ? timing.sourceOut - timing.sourceIn : null);
  const point = curve.points[selectedIndex];

  return (
    <View style={styles.stack}>
      <View style={[styles.info, compact && styles.infoOver]} pointerEvents="none">
        <Txt size="sm" dim tabular numberOfLines={1} style={styles.grow}>
          {point ? `Point ${selectedIndex + 1}: ${formatRate(point.rate)}` : 'Up is faster, down is slower'}
        </Txt>
        {span !== null ? (
          <Txt size="sm" tabular accessibilityLabel={`Length ${formatDuration(span)}, becomes ${formatDuration(retimedDuration(span, { mode: 'curve', ...curve }))}`}>
            {`${formatDuration(span)} → ${formatDuration(retimedDuration(span, { mode: 'curve', ...curve }))}`}
          </Txt>
        ) : null}
      </View>
      <GestureDetector gesture={gesture}>
        <View
          collapsable={false}
          style={{ height }}
          onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
          accessible
          accessibilityRole="image"
          accessibilityLabel={`Speed curve, ${curve.points.map((p) => formatRate(p.rate)).join(', ')}`}
        >
          {width > 0 ? (
            <SpeedGraph
              plot={plot}
              width={width}
              height={height}
              theme={theme}
              points={points}
              selected={selected}
              playhead={playhead}
            />
          ) : null}
          {RATE_LINES.filter((r) => LABELLED.includes(r)).map((rate) => (
            <View key={rate} pointerEvents="none" style={[styles.rate, { top: rateToY(plot, rate) - 7 }]}>
              <Txt size="xs" tabular align="right" color={rate === 1 ? theme.text : theme.textDim}>
                {formatRate(rate)}
              </Txt>
            </View>
          ))}
        </View>
      </GestureDetector>
      <View style={styles.actions}>
        {layerId ? (
          <Button
            size="sm"
            icon="lucide:plus"
            label="Add at playhead"
            disabled={!canAddPoint(curve.points, headX)}
            onPress={addHere}
            style={styles.action}
          />
        ) : null}
        <Button
          size="sm"
          icon="lucide:minus"
          label="Remove point"
          disabled={removable < 0}
          onPress={removePoint}
          style={styles.action}
        />
      </View>
      <SpeedPresets
        active={speed.mode === 'curve' ? curve.preset : null}
        onPick={(preset) => {
          selected.value = -1;
          commit({ preset: preset.id, points: preset.points.map((p) => ({ ...p })) });
        }}
        onReset={() => {
          selected.value = -1;
          commit({ preset: null, points: flatPoints(1) });
        }}
      />
    </View>
  );
});

function asCurve(speed: Speed): { preset: string | null; points: SpeedPoint[] } {
  return speed.mode === 'curve' && speed.points.length > 1
    ? { preset: speed.preset, points: speed.points }
    : { preset: null, points: flatPoints(speed.mode === 'constant' ? speed.rate : 1) };
}

function clampRate(rate: number): number {
  return Math.min(MAX_GRAPH_RATE, Math.max(MIN_GRAPH_RATE, rate));
}

const styles = StyleSheet.create({
  stack: { gap: tokens.space.sm },
  info: { flexDirection: 'row', alignItems: 'center', gap: tokens.space.sm, minHeight: 20 },
  infoOver: { position: 'absolute', left: LEFT, right: 16, top: 2, zIndex: 1 },
  grow: { flex: 1 },
  rate: { position: 'absolute', left: 0, width: 28 },
  actions: { flexDirection: 'row', gap: tokens.space.sm },
  action: { flex: 1 },
});
