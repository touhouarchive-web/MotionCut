import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import {
  cancelAnimation,
  Easing as Timing,
  useDerivedValue,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import type { SharedValue } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { easingToSvgSamples } from '@/engine/bezierMath';
import type { BezierTuple, Easing } from '@/engine/types';

import { haptics } from '../haptics';
import type { CurveEditorProps } from '../props';
import { useTheme } from '../theme';
import { tokens } from '../tokens';
import { Txt } from '../Txt';
import { useFrameCoalesced } from '../useFrameCoalesced';
import type { Plot, YRange } from './curveGeometry';
import {
  dragHandle, handlesOf, LINEAR_HANDLES, nearestPoint, rangeForBezier, rangeForSamples, ROOMY, TIGHT, toPlotX, toPlotY,
} from './curveGeometry';
import { CurveGraph, RUNNER } from './CurveGraph';
import { CurveParameters } from './CurveParameters';
import { DockedGraph } from './DockedGraph';

const PAD = 16;
/** A touch this close to a handle grabs it; anything else is left to the scroll view. */
const REACH = 52;
const PREVIEW_MS = 1100;

type Props = CurveEditorProps & {
  /**
   * Draws the docked graph instead: no ball, notes or parameters, and a dashed
   * line at this position in the segment (0..1, negative for none).
   */
  playhead?: Readonly<SharedValue<number>>;
};

/** Interactive cubic-bezier graph; the other easings are shown without handles. */
export const CurveEditor = memo(function CurveEditor({
  easing,
  onChange,
  onBegin,
  onEnd,
  height = 200,
  preview: previewOn = true,
  parameters: parametersOn = true,
  playhead,
}: Props) {
  const theme = useTheme();
  const docked = playhead !== undefined;
  const preview = previewOn && !docked;
  const parameters = parametersOn && !docked;
  const rest = docked ? TIGHT : ROOMY;
  const [width, setWidth] = useState(0);
  const plot = useMemo<Plot>(
    () => {
      const top = docked ? 12 : 8;
      return { x: PAD, y: top, width: Math.max(1, width - PAD * 2), height: Math.max(1, height - top * 2 - (preview ? RUNNER : 0)) };
    },
    [width, height, preview, docked],
  );

  const target = handlesOf(easing);
  const editable = target !== null;
  const samples = useMemo(() => (editable ? null : easingToSvgSamples(easing, 160)), [easing, editable]);
  const sampledRange = useMemo(() => (samples ? rangeForSamples(samples, rest) : null), [samples, rest]);

  const handles = useSharedValue<number[]>([...(target ?? LINEAR_HANDLES)]);
  const range = useDerivedValue<YRange>(() => sampledRange ?? rangeForBezier(handles.value, rest));
  const activeHandle = useSharedValue(-1);
  const progress = useSharedValue(-1);

  // Outside changes (presets, undo, another segment) glide in; our own echo is skipped.
  const echoed = useRef(JSON.stringify(easing));
  const dragging = useRef(false);
  useEffect(() => {
    const key = JSON.stringify(easing);
    if (key === echoed.current || dragging.current) return;
    echoed.current = key;
    const next = handlesOf(easing);
    if (next) handles.value = withTiming([...next], { duration: tokens.motion.base });
  }, [easing, handles]);

  useEffect(() => {
    if (!preview) {
      cancelAnimation(progress);
      progress.value = -1;
      return;
    }
    progress.value = 0;
    progress.value = withRepeat(
      withSequence(
        withTiming(1, { duration: PREVIEW_MS, easing: Timing.linear }),
        withDelay(450, withTiming(0, { duration: 0 })),
        withDelay(250, withTiming(0, { duration: 0 })),
      ),
      -1,
    );
    return () => cancelAnimation(progress);
  }, [preview, progress]);

  const callbacks = useRef({ onChange, onBegin, onEnd });
  useEffect(() => {
    callbacks.current = { onChange, onBegin, onEnd };
  }, [onChange, onBegin, onEnd]);
  const emit = useCallback((p: BezierTuple) => {
    const next: Easing = { type: 'bezier', p };
    echoed.current = JSON.stringify(next);
    callbacks.current.onChange(next);
  }, []);
  const { push, flush } = useFrameCoalesced(emit);
  const begin = useCallback(() => {
    dragging.current = true;
    callbacks.current.onBegin?.();
  }, []);
  const end = useCallback(
    (p: BezierTuple) => {
      flush();
      dragging.current = false;
      callbacks.current.onEnd?.({ type: 'bezier', p });
    },
    [flush],
  );

  const from = useSharedValue<number[]>([]);
  const fromRange = useSharedValue<YRange>({ lo: 0, hi: 1 });
  const moved = useSharedValue(false);
  /** Where the finger landed: the gesture counts only from where it was recognised, a little further on. */
  const downX = useSharedValue(0);
  const downY = useSharedValue(0);
  const gesture = useMemo(() => {
    return Gesture.Pan()
      .enabled(editable)
      .minDistance(2)
      .maxPointers(1)
      .shouldCancelWhenOutside(false)
      .onTouchesDown((e, manager) => {
        const touch = e.allTouches[0];
        if (!touch || activeHandle.value >= 0) return;
        const p = handles.value;
        const r = range.value;
        const hit = nearestPoint(
          [
            { x: toPlotX(plot, p[0] ?? 0), y: toPlotY(plot, r, p[1] ?? 0) },
            { x: toPlotX(plot, p[2] ?? 1), y: toPlotY(plot, r, p[3] ?? 1) },
          ],
          touch.x,
          touch.y,
          REACH,
        );
        if (hit < 0) {
          manager.fail();
          return;
        }
        activeHandle.value = hit;
        downX.value = touch.x;
        downY.value = touch.y;
      })
      .onStart(() => {
        from.value = [...handles.value];
        fromRange.value = range.value;
        moved.value = true;
        scheduleOnRN(begin);
      })
      .onUpdate((e) => {
        if (activeHandle.value < 0) return;
        const at = activeHandle.value * 2;
        const next = dragHandle({
          from: from.value,
          handle: activeHandle.value,
          dx: e.x - downX.value,
          dy: e.y - downY.value,
          plot,
          range: fromRange.value,
        });
        const before = handles.value[at + 1];
        const now = next[at + 1];
        if (now !== before && (now === 0 || now === 1)) scheduleOnRN(haptics.tick);
        handles.value = next;
        scheduleOnRN(push, next);
      })
      .onFinalize(() => {
        activeHandle.value = -1;
        if (!moved.value) return;
        moved.value = false;
        scheduleOnRN(end, handles.value as BezierTuple);
      });
  }, [editable, plot, activeHandle, handles, range, from, fromRange, moved, downX, downY, begin, push, end]);

  return (
    <View>
      <GestureDetector gesture={gesture}>
        <View
          collapsable={false}
          style={{ height }}
          onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
          accessible
          accessibilityRole="image"
          accessibilityLabel={describe(easing)}
        >
          {width > 0 && playhead ? (
            <DockedGraph
              plot={plot}
              height={height}
              theme={theme}
              handles={handles}
              samples={samples}
              range={range}
              activeHandle={activeHandle}
              playhead={playhead}
            />
          ) : null}
          {width > 0 && !docked ? (
            <CurveGraph
              easing={easing}
              plot={plot}
              width={width}
              height={height}
              theme={theme}
              handles={handles}
              samples={samples}
              range={range}
              activeHandle={activeHandle}
              progress={progress}
              runner={preview}
            />
          ) : null}
        </View>
      </GestureDetector>
      {easing.type === 'hold' && !docked ? (
        <Txt size="sm" dim align="center" style={styles.note}>
          The value stays put, then jumps at the next keyframe.
        </Txt>
      ) : null}
      {parameters && (easing.type === 'elastic' || easing.type === 'bounce' || easing.type === 'steps') ? (
        <View style={styles.parameters}>
          <CurveParameters easing={easing} onChange={onChange} onBegin={onBegin} onEnd={onEnd} />
        </View>
      ) : null}
    </View>
  );
});

function describe(easing: Easing): string {
  switch (easing.type) {
    case 'linear':
      return 'Curve graph, linear. Drag a handle to bend it.';
    case 'hold':
      return 'Curve graph, hold';
    case 'bezier':
      return `Curve graph, ${easing.p.map((v) => v.toFixed(2)).join(', ')}. Drag a handle, or use the number fields.`;
    case 'steps':
      return `Curve graph, ${easing.count} steps`;
    default:
      return `Curve graph, ${easing.type}`;
  }
}

const styles = StyleSheet.create({
  note: { paddingTop: tokens.space.sm },
  parameters: { paddingTop: tokens.space.sm },
});
