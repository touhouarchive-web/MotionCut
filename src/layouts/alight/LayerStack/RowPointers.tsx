import { memo } from 'react';
import { Pressable, StyleSheet } from 'react-native';
import Animated, { type SharedValue, useAnimatedStyle, useDerivedValue } from 'react-native-reanimated';

import type { Layer } from '@/engine/types';
import { useEditorStore } from '@/engine/useEditorStore';
import { usePlayback } from '@/media/PlaybackProvider';
import { Icon, Txt, useTheme } from '@/ui';
import { useTimeline } from '@/ui/timeline';
import { isInitialRun } from '@/ui/timeline/refs';

import { layerTitle } from '../common/layerInfo';
import { useAlightUi } from '../state/alightUi';
import { useStackRowStyle } from './reorder';
import { ROW_HEIGHT } from '../screen';
import { PILL_WIDTH, TRIM_TAB } from './RowPill';

/** Less of the bar than this counts as "not in view" on the right, px. */
const PEEK = 14;
/** A keyframe or a trim tab at the end of a bar still shows beside the pill. */
const KEYFRAME = 6;

/**
 * A project cut in CapCut mode has many rows whose clip is somewhere else in
 * time. Instead of an empty row it shows the clip's name at the edge it lies
 * behind; a tap goes there.
 */
export const RowPointer = memo(function RowPointer({ layer, top, selected }: { layer: Layer; top: number; selected: boolean }) {
  const { time } = usePlayback();
  const { pps, viewportWidth } = useTimeline();
  const place = useStackRowStyle(layer.id, top);
  const { start, duration } = layer;
  /** -1: the clip is to the left of the view, 1: to the right, 0: in view. */
  const side = useDerivedValue<number>(() => {
    if (isInitialRun()) return 0;
    const centre = viewportWidth / 2;
    const left = centre + (start - time.value) * pps.value;
    const right = left + duration * pps.value;
    const beyond = selected ? TRIM_TAB : KEYFRAME;
    return right + beyond < PILL_WIDTH ? -1 : left - (selected ? TRIM_TAB : 0) > viewportWidth - PEEK ? 1 : 0;
  });
  return (
    <Animated.View style={[styles.row, place]} pointerEvents="box-none">
      <Pointer layer={layer} side={side} at={-1} />
      <Pointer layer={layer} side={side} at={1} />
    </Animated.View>
  );
});

function Pointer({ layer, side, at }: { layer: Layer; side: SharedValue<number>; at: -1 | 1 }) {
  const theme = useTheme();
  const { seek } = usePlayback();
  const { fps } = useTimeline();
  const style = useAnimatedStyle(() => ({ display: !isInitialRun() && side.value === at ? 'flex' : 'none' }));
  const title = layerTitle(layer);
  const go = () => {
    seek(at === 1 ? layer.start : layer.start + layer.duration - 1 / fps);
    useEditorStore.getState().select(layer.id, useAlightUi.getState().picking);
  };
  return (
    <Animated.View style={[styles.side, at === 1 ? styles.right : styles.left, style]}>
      <Pressable
        onPress={go}
        style={({ pressed }) => [styles.button, { backgroundColor: theme.surface }, pressed && styles.pressed]}
        accessibilityRole="button"
        accessibilityLabel={`Go to ${title}, ${at === 1 ? 'later' : 'earlier'}`}
      >
        {at === -1 ? <Icon name="lucide:chevron-left" size={14} color={theme.textFaint} /> : null}
        <Txt size="sm" color={theme.textFaint} numberOfLines={1} style={styles.name}>
          {title}
        </Txt>
        {at === 1 ? <Icon name="lucide:chevron-right" size={14} color={theme.textFaint} /> : null}
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  row: { position: 'absolute', left: 0, right: 0, top: 0, height: ROW_HEIGHT },
  side: { position: 'absolute', top: 0, bottom: 0, maxWidth: '40%' },
  left: { left: PILL_WIDTH + 3 },
  right: { right: 2 },
  button: { flex: 1, minWidth: 40, flexDirection: 'row', alignItems: 'center', gap: 2 },
  pressed: { opacity: 0.5 },
  name: { flexShrink: 1 },
});
