import { memo, useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useDerivedValue } from 'react-native-reanimated';

import { useHistoryStore } from '@/engine/historyStore';
import type { Layer } from '@/engine/types';
import { usePlayback } from '@/media/PlaybackProvider';
import { Icon, IconButton, Txt, useSegmentEasing, useTheme } from '@/ui';
import { timecode } from '@/ui/timeline/layout';
import { LiveText } from '@/ui/timeline/LiveText';
import { isInitialRun } from '@/ui/timeline/refs';

import { useFps } from '../common/project';
import { type RailTarget, useAlightUi } from '../state/alightUi';

type Props = { layer: Layer; height: number };

/** In place of the transport while a curve is open: how far into the segment, and how long it is, between undo and redo. */
export const CurveReadouts = memo(function CurveReadouts({ layer, height }: Props) {
  const theme = useTheme();
  const rail = useAlightUi((s) => s.rail);
  const { canUndo, canRedo, undo, redo } = useHistoryStore();
  return (
    <View style={[styles.row, { height, backgroundColor: theme.surface }]} testID="alight-curve-readouts">
      <IconButton icon="lucide:undo-2" onPress={undo} disabled={!canUndo} accessibilityLabel="Undo" testID="alight-curve-undo" />
      <View style={styles.middle}>{rail ? <Readouts layer={layer} rail={rail} /> : null}</View>
      <IconButton icon="lucide:redo-2" onPress={redo} disabled={!canRedo} accessibilityLabel="Redo" testID="alight-curve-redo" />
    </View>
  );
});

function Readouts({ layer, rail }: { layer: Layer; rail: RailTarget }) {
  const theme = useTheme();
  const fps = useFps();
  const { time, getTime, seek, pause } = usePlayback();
  const { easing, startTime, endTime } = useSegmentEasing(layer.id, rail.paths);
  const setSegment = useAlightUi((s) => s.setSegment);
  const there = easing !== null;
  const from = startTime - layer.start;
  const to = endTime - layer.start;
  useEffect(() => setSegment(there ? { from, to } : null), [from, setSegment, there, to]);
  useEffect(() => () => setSegment(null), [setSegment]);

  const [first] = useState(() => timecode(there ? Math.max(0, getTime() - startTime) : 0, fps, true));
  const since = useDerivedValue(() => {
    if (isInitialRun()) return first;
    return timecode(there ? Math.max(0, time.value - startTime) : 0, fps, true);
  });
  const go = (target: number) => {
    pause();
    seek(target);
  };
  // The other end of the segment from wherever the playhead is.
  const across = () => go(getTime() - startTime < (endTime - startTime) / 2 ? endTime : startTime);
  const length = `+${timecode(there ? endTime - startTime : 0, fps, true)}`;
  return (
    <>
      <Pressable
        onPress={() => go(startTime)}
        disabled={!there}
        style={({ pressed }) => [styles.item, pressed && styles.pressed]}
        accessibilityRole="button"
        accessibilityLabel="Back to the first keyframe"
        testID="alight-curve-start"
      >
        <Icon name="lucide:arrow-left-to-line" size={21} color={theme.text} />
        <LiveText text={since} initial={first} style={[styles.time, { color: theme.text }]} />
      </Pressable>
      <Pressable
        onPress={across}
        disabled={!there}
        style={({ pressed }) => [styles.item, pressed && styles.pressed]}
        accessibilityRole="button"
        accessibilityLabel={`${length} between the two keyframes. Go to the other one`}
        testID="alight-curve-across"
      >
        <Icon name="lucide:arrow-right-left" size={21} color={theme.text} />
        <Txt tabular style={styles.length}>
          {length}
        </Txt>
      </Pressable>
    </>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 6 },
  middle: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 20 },
  item: { minHeight: 40, flexDirection: 'row', alignItems: 'center', gap: 4 },
  pressed: { opacity: 0.6 },
  time: { width: 68, height: 22, fontSize: 15 },
  length: { fontSize: 15, lineHeight: 20 },
});
