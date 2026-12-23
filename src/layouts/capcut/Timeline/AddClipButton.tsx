import { memo, useMemo } from 'react';
import { ActivityIndicator, Pressable, StyleSheet } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useDerivedValue, withTiming } from 'react-native-reanimated';

import { useEditorStore } from '@/engine/useEditorStore';
import { usePlayback } from '@/media/PlaybackProvider';
import { Icon } from '@/ui';
import { useTimeline } from '@/ui/timeline';

import { addClips } from '../Dock/addContent';
import { useCapCutUi } from '../state/capcutUi';
import { ADD_MARGIN, ADD_SIZE, ADD_SLOP, addButtonShift } from './addButtonPlace';
import type { LaneRow } from './lanes';

const GLIDE = { duration: 120, easing: Easing.out(Easing.quad) };

/** The white "+" at the right edge, over the storyline. It steps aside for the trim handles of a selected clip. */
export const AddClipButton = memo(function AddClipButton({ rows }: { rows: LaneRow[] }) {
  const { rows: layout, pps, viewportWidth, drag } = useTimeline();
  const playback = usePlayback();
  const { time } = playback;
  /** The clip that shows trim handles, as in Clip.tsx. */
  const selected = useEditorStore((s) => (s.selectedLayerIds.length === 1 ? s.selectedLayerIds[0] : undefined));
  const picking = useCapCutUi((s) => s.multi);
  const busy = useCapCutUi((s) => s.busy !== null);
  const primary = rows.find((r) => r.type === 'primary');
  // A group has no storyline; "+" then sits beside its first lane of pictures, not on the "Add audio" row.
  const beside = primary ?? rows.find((r) => r.type === 'lane' && r.family !== 'audio') ?? rows[0];
  const place = layout.find((r) => r.id === beside?.key);

  const trimmable = useMemo(
    () =>
      beside === undefined || beside.type === 'add' || beside.track.locked || picking
        ? []
        : beside.layers
            .filter((l) => !l.locked && l.id === selected)
            .map((l) => ({ start: l.start, end: l.start + l.duration })),
    [beside, selected, picking],
  );
  const shift = useDerivedValue(() => {
    if (trimmable.length === 0) return 0;
    const zero = viewportWidth / 2 - time.value * pps.value;
    const bars = trimmable.map((c) => ({ from: zero + c.start * pps.value, to: zero + c.end * pps.value }));
    return addButtonShift(viewportWidth, bars);
  });
  const { mode } = drag;
  const aside = useAnimatedStyle(() => ({
    // Out of the way while an edge or a clip is on the move.
    opacity: mode.value === 'none' || mode.value === 'keyframe' ? 1 : 0,
    transform: [{ translateX: withTiming(shift.value, GLIDE) }],
  }));
  // An empty storyline offers the same thing in words.
  if (!place || primary?.layers.length === 0) return null;
  return (
    <Animated.View style={[StyleSheet.absoluteFill, aside]} pointerEvents="box-none">
      <Pressable
        testID="add-clip"
        accessibilityRole="button"
        accessibilityLabel="Add clip"
        accessibilityState={{ busy, disabled: busy }}
        disabled={busy}
        hitSlop={ADD_SLOP}
        onPress={() => void addClips(playback)}
        style={({ pressed }) => [styles.add, { top: place.top + (place.height - ADD_SIZE) / 2 }, pressed && styles.pressed]}
      >
        {busy ? <ActivityIndicator size="small" color="#111111" /> : <Icon name="lucide:plus" size={18} color="#111111" />}
      </Pressable>
    </Animated.View>
  );
});

const styles = StyleSheet.create({
  add: {
    position: 'absolute',
    right: ADD_MARGIN,
    width: ADD_SIZE,
    height: ADD_SIZE,
    borderRadius: 5,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: { opacity: 0.65 },
});
