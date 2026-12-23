import { memo, type ReactNode, useCallback, useMemo, useState } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useDerivedValue, useSharedValue } from 'react-native-reanimated';
import { scheduleOnRN, scheduleOnUI } from 'react-native-worklets';

import { transformAt } from '@/engine/evaluate';
import type { TransformValues } from '@/engine/matrix';
import type { Layer, PropertyPath, TransformKey } from '@/engine/types';
import { useProjectStore } from '@/engine/useProjectStore';
import { usePlayback } from '@/media/PlaybackProvider';
import { haptics, releaseOverrides, toast, Txt, useTheme, writeOverrides } from '@/ui';
import { isInitialRun } from '@/ui/timeline/refs';

import { isLocked } from '../common/actions';
import { useCompSize } from '../common/project';
import { dialTurn, type PadDef, type PadGroup, swipe } from './padModes';

type Props = { layer: Layer; def: PadDef; group: PadGroup; linked: boolean; children?: ReactNode };

const DIAL = 96;
/** So close to the middle of the dial a finger has no clear angle, dp. */
const HUB = 10;

/**
 * The swipe area. The picture follows the finger on the UI thread through
 * `playback.overrides`; the store gets one change, and one undo step, on release.
 */
export const TransformPad = memo(function TransformPad({ layer, def, group, linked, children }: Props) {
  const theme = useTheme();
  const { overrides, drawTick, scene, activeCompId, time, getTime, pause } = usePlayback();
  const canvas = useCompSize();
  const screen = useWindowDimensions();
  // Canvas px per dp on screen, for a canvas that is fitted into the zone above.
  const pxPerDp = Math.max(canvas.width / screen.width, canvas.height / (screen.height * 0.52));

  const base = useSharedValue<TransformValues | null>(null);
  const last = useSharedValue<Partial<Record<TransformKey, number>> | null>(null);
  const angle = useSharedValue(0);
  /** Where the finger landed. The gesture itself only counts from where it was recognised. */
  const landed = useSharedValue({ x: 0, y: 0 });
  const travel = useSharedValue({ x: 0, y: 0 });
  const centre = useSharedValue({ x: 0, y: 0 });
  const usesDial = def.id === 'rotate' && group === 0;
  const { id: mode } = def;
  const locked = isLocked(layer);

  const explain = useCallback(() => toast('Unlock the layer first'), []);
  const commit = useCallback(
    (values: Partial<Record<TransformKey, number>>) => {
      const byPath: Record<PropertyPath, number> = {};
      for (const [key, value] of Object.entries(values)) byPath[`transform.${key}`] = value;
      useProjectStore.getState().setProperties(layer.id, byPath, getTime());
      scheduleOnUI(releaseOverrides, { overrides, drawTick, scene, activeCompId, time }, layer.id, values);
    },
    [activeCompId, drawTick, getTime, layer.id, overrides, scene, time],
  );

  const gesture = useMemo(
    () =>
      Gesture.Pan()
        .minDistance(2)
        .maxPointers(1)
        .onBegin((e) => {
          landed.value = { x: e.x, y: e.y };
        })
        .onStart((e) => {
          if (locked) {
            scheduleOnRN(explain);
            return;
          }
          scheduleOnRN(pause);
          base.value = transformAt(layer, time.value - layer.start, overrides.value);
          last.value = null;
          const from = landed.value;
          travel.value = { x: e.x - from.x, y: e.y - from.y };
          angle.value = Math.atan2(from.y - centre.value.y, from.x - centre.value.x);
        })
        .onUpdate((e) => {
          const from = base.value;
          if (from === null) return;
          let values: Partial<Record<TransformKey, number>>;
          if (usesDial) {
            const dx = e.x - centre.value.x;
            const dy = e.y - centre.value.y;
            const now = Math.atan2(dy, dx);
            // Across the hub the angle flips to the other side, which is no turn.
            const rotation = Math.hypot(dx, dy) < HUB ? from.rotation : dialTurn(from.rotation, angle.value, now);
            base.value = { ...from, rotation };
            angle.value = now;
            // Within two degrees of an upright angle it holds.
            const upright = Math.round(rotation / 45) * 45;
            values = { rotation: Math.abs(rotation - upright) < 2 ? upright : rotation };
            const before = last.value?.rotation;
            if (values.rotation === upright && before !== upright) scheduleOnRN(haptics.tick);
          } else {
            values = swipe(mode, group, from, travel.value.x + e.translationX, travel.value.y + e.translationY, pxPerDp, linked);
          }
          last.value = values;
          writeOverrides(overrides, drawTick, layer.id, values);
        })
        .onFinalize(() => {
          const values = last.value;
          base.value = null;
          last.value = null;
          if (values !== null) scheduleOnRN(commit, values);
        }),
    [angle, base, centre, commit, drawTick, explain, group, landed, last, layer, linked, locked, mode, overrides, pause, pxPerDp, time, travel, usesDial],
  );

  return (
    <GestureDetector gesture={gesture}>
      <View
        style={[styles.pad, { backgroundColor: '#272B3C' }]}
        collapsable={false}
        onLayout={(e) => {
          const { width, height } = e.nativeEvent.layout;
          centre.value = { x: width / 2, y: height / 2 + 14 };
        }}
        accessible={false}
        testID="alight-pad"
      >
        <Corner style={styles.topLeft} />
        <Corner style={styles.topRight} />
        <Corner style={styles.bottomLeft} />
        <Corner style={styles.bottomRight} />
        {usesDial ? (
          <Dial layer={layer} />
        ) : (
          <View style={[styles.hint, def.id === 'pivot' && styles.hintAbove]} pointerEvents="none">
            <Txt size="md" color="#878B9D" align="center">
              {def.hints[group] ?? def.hints[0]}
            </Txt>
          </View>
        )}
        {children}
      </View>
    </GestureDetector>
  );
});

const Corner = ({ style }: { style: object }) => <View pointerEvents="none" style={[styles.corner, style]} />;

/** A knob on a ring that shows the layer's rotation. Turning anywhere around it works. */
function Dial({ layer }: { layer: Layer }) {
  const theme = useTheme();
  const { time, overrides, getTime } = usePlayback();
  const [first] = useState(() => transformAt(layer, getTime() - layer.start, null).rotation);
  const rotation = useDerivedValue(() => (isInitialRun() ? first : transformAt(layer, time.value - layer.start, overrides.value).rotation));
  const turn = useAnimatedStyle(() => ({ transform: [{ rotate: `${rotation.value}deg` }] }));
  return (
    <View style={styles.dialBox} pointerEvents="none">
      <View style={[styles.dial, { borderColor: '#444A66' }]}>
        {Array.from({ length: 24 }, (_, i) => (
          <View key={i} style={[styles.tickArm, { transform: [{ rotate: `${i * 15}deg` }] }]}>
            <View style={[styles.tick, { height: i % 6 === 0 ? 8 : 4, backgroundColor: i % 6 === 0 ? theme.textDim : '#444A66' }]} />
          </View>
        ))}
        <Animated.View style={[styles.tickArm, turn]}>
          <View style={[styles.needle, { backgroundColor: theme.accent }]} />
          <View style={[styles.knob, { backgroundColor: theme.accent }]} />
        </Animated.View>
        <View style={[styles.hub, { backgroundColor: theme.text }]} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  pad: { flex: 1, overflow: 'hidden' },
  corner: { position: 'absolute', width: 11, height: 11, borderColor: '#8C90A2' },
  topLeft: { left: 8, top: 8, borderLeftWidth: 1.5, borderTopWidth: 1.5 },
  topRight: { right: 8, top: 8, borderRightWidth: 1.5, borderTopWidth: 1.5 },
  bottomLeft: { left: 8, bottom: 8, borderLeftWidth: 1.5, borderBottomWidth: 1.5 },
  bottomRight: { right: 8, bottom: 8, borderRightWidth: 1.5, borderBottomWidth: 1.5 },
  hint: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 26, paddingTop: 14 },
  hintAbove: { bottom: 'auto', top: 46, height: 24, paddingTop: 0 },
  dialBox: { ...StyleSheet.absoluteFill, top: 28, alignItems: 'center', justifyContent: 'center' },
  dial: { width: DIAL, height: DIAL, borderRadius: DIAL / 2, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  tickArm: { position: 'absolute', width: DIAL - 6, height: DIAL - 6, alignItems: 'center' },
  tick: { width: 1.2, borderRadius: 1 },
  needle: { position: 'absolute', top: 6, width: 1.6, height: DIAL / 2 - 9 },
  knob: { position: 'absolute', top: -3, width: 13, height: 13, borderRadius: 7 },
  hub: { width: 5, height: 5, borderRadius: 3 },
});
