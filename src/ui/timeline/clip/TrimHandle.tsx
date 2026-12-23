import { memo, useCallback, useMemo } from 'react';
import { StyleSheet, View, type AccessibilityActionEvent } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { activeComp, layerAt } from '@/engine/selectors';
import type { Layer } from '@/engine/types';
import { useEditorStore } from '@/engine/useEditorStore';
import { useProjectStore } from '@/engine/useProjectStore';
import { haptics } from '@/ui/haptics';
import { Icon } from '@/ui/Icon';

import { useHost, type DragHandlers } from '../context';
import { HANDLE_HIT, handleInset } from '../layout';
import { beginDrag, dragInfo, endDrag, updateDrag } from '../motion';
import type { TrimLimits } from '../trim';
import type { ClipDragInfo } from '../types';
import type { ClipGeometry } from './useClipGeometry';

/** Between a tab and the bar, dp. */
const TAB_GAP = 2;
const STEPS = [{ name: 'increment' as const }, { name: 'decrement' as const }];

type Props = {
  edge: 'start' | 'end';
  layer: Layer;
  geometry: ClipGeometry;
  limits: TrimLimits;
  height: number;
  color: string;
  gripColor: string;
  kind: 'solid' | 'tab';
  /** Visible width; the touch area is HANDLE_HIT wide whatever this is. */
  size: number;
  radius: number;
  snap: boolean;
  handlers: DragHandlers;
};

/**
 * The grip stands outside the bar, so a short clip stays visible and tappable
 * between its handles. The touch area is HANDLE_HIT wide and reaches into the
 * bar as far as the bar can spare.
 */
export const TrimHandle = memo(function TrimHandle({
  edge,
  layer,
  geometry,
  limits,
  height,
  color,
  gripColor,
  kind,
  size,
  radius,
  snap,
  handlers,
}: Props) {
  const { refs, dragBegan, dragEnded } = useHost();
  const { x, width, instance, lifted } = geometry;
  const fromAbsolute = useSharedValue(0);
  const fromFinger = useSharedValue(0);
  const atStart = edge === 'start';
  const { id, type, trackId, start, duration } = layer;
  const range = atStart ? limits.start : limits.end;
  const { min, max } = range;

  const began = useCallback(
    (info: ClipDragInfo) => {
      haptics.tick();
      dragBegan(layer, handlers, info);
    },
    [dragBegan, layer, handlers],
  );
  /** The touch area lies over the neighbour's end: a tap there is meant for the neighbour. */
  const passTap = useCallback(
    (time: number) => {
      const comp = activeComp(useProjectStore.getState());
      const below = comp ? layerAt(comp, trackId, time) : null;
      if (below && below.id !== id) useEditorStore.getState().select(below.id);
    },
    [id, trackId],
  );
  const gesture = useMemo(() => {
    const tap = Gesture.Tap()
      .maxDuration(300)
      .onEnd((e, success) => {
        'worklet';
        if (!success || refs.swallowTap.value) return;
        const inset = handleInset(width.value);
        const edgeX = x.value + (atStart ? 0 : width.value);
        scheduleOnRN(passTap, (edgeX + e.x - (atStart ? HANDLE_HIT - inset : inset)) / refs.pps.value);
      });
    const trim = Gesture.Pan()
      .maxPointers(1)
      .activeOffsetX([-4, 4])
      .onStart((e) => {
        'worklet';
        if (refs.drag.mode.value !== 'none') return;
        const p = refs.pps.value;
        const inset = handleInset(width.value);
        // Where the finger is from the edge it holds, so the edge doesn't jump to the finger.
        const grabX = e.x - (atStart ? HANDLE_HIT - inset : inset);
        const edgeX = x.value + (atStart ? 0 : width.value);
        const finger = edgeX + grabX - refs.time.value * p - refs.overscroll.value + refs.viewportWidth.value / 2;
        fromAbsolute.value = e.absoluteX;
        fromFinger.value = finger;
        beginDrag(
          refs,
          {
            mode: atStart ? 'trimStart' : 'trimEnd',
            layerId: id,
            layerType: type,
            start,
            duration,
            row: -1,
            barTop: 0,
            grabX,
            grabY: 0,
            vertical: false,
            min,
            max,
            snap,
          },
          instance,
          finger,
          0,
        );
        scheduleOnRN(began, dragInfo(refs, id));
      })
      .onUpdate((e) => {
        'worklet';
        if (refs.instance.value !== instance || !refs.spec.value) return;
        refs.fingerX.value = fromFinger.value + e.absoluteX - fromAbsolute.value;
        updateDrag(refs);
      })
      .onFinalize((_e, success) => {
        'worklet';
        if (refs.instance.value !== instance || !refs.spec.value) return;
        const info = dragInfo(refs, id);
        const time = atStart ? info.start : info.start + info.duration;
        endDrag(refs);
        scheduleOnRN(dragEnded, id, success ? { mode: atStart ? 'trimStart' : 'trimEnd', time, info } : null);
      });
    return Gesture.Race(trim, tap);
    // Shared values never change identity.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refs, id, type, start, duration, instance, atStart, min, max, snap, began, dragEnded, passTap]);

  const onAccessibilityAction = useCallback(
    (e: AccessibilityActionEvent) => {
      const { project, trimLayer } = useProjectStore.getState();
      const step = (e.nativeEvent.actionName === 'increment' ? 1 : -1) / (project?.fps ?? 30);
      (handlers.onTrim ?? trimLayer)(id, edge, (atStart ? start : start + duration) + step);
    },
    [handlers, id, edge, atStart, start, duration],
  );

  const place = useAnimatedStyle(() => {
    const inset = handleInset(width.value);
    return {
      opacity: lifted.value ? 0 : 1,
      transform: [{ translateX: atStart ? inset - HANDLE_HIT : width.value - inset }],
    };
  });
  const tab = kind === 'tab';
  const apart = tab ? TAB_GAP : 0;
  const grip = useAnimatedStyle(() => {
    const inset = handleInset(width.value);
    return { transform: [{ translateX: atStart ? HANDLE_HIT - inset - size - apart : inset + apart }] };
  });
  const outer = tab ? height / 2 : radius;
  const inner = tab ? 3 : 0;

  return (
    <GestureDetector gesture={gesture}>
      <Animated.View
        style={[styles.hit, { height }, place]}
        collapsable={false}
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel={atStart ? 'Trim start' : 'Trim end'}
        accessibilityHint="Swipe up or down to move it by one frame"
        accessibilityActions={STEPS}
        onAccessibilityAction={onAccessibilityAction}
      >
        <Animated.View
          style={[
            styles.grip,
            { height, width: size, backgroundColor: color },
            {
              borderTopLeftRadius: atStart ? outer : inner,
              borderBottomLeftRadius: atStart ? outer : inner,
              borderTopRightRadius: atStart ? inner : outer,
              borderBottomRightRadius: atStart ? inner : outer,
            },
            grip,
          ]}
        >
          {tab ? (
            <Icon name={atStart ? 'lucide:chevron-left' : 'lucide:chevron-right'} size={18} color={gripColor} />
          ) : (
            <View style={[styles.mark, { backgroundColor: gripColor }]} />
          )}
        </Animated.View>
      </Animated.View>
    </GestureDetector>
  );
});

const styles = StyleSheet.create({
  hit: { position: 'absolute', left: 0, top: 0, width: HANDLE_HIT },
  grip: { position: 'absolute', left: 0, top: 0, alignItems: 'center', justifyContent: 'center' },
  mark: { width: 2.5, height: '28%', borderRadius: 1.25 },
});
