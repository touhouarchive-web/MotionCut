import { memo } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';

import { usePlayback } from '@/media/PlaybackProvider';
import { Icon } from '@/ui';
import { useTimeline } from '@/ui/timeline';

import { addClips } from '../Dock/addContent';
import { useCapCutUi } from '../state/capcutUi';
import type { LaneRow } from './lanes';

const SIZE = 28;

/** The white "+" that stays at the right edge, over the storyline. */
export const AddClipButton = memo(function AddClipButton({ rows }: { rows: LaneRow[] }) {
  const { rows: layout } = useTimeline();
  const playback = usePlayback();
  const busy = useCapCutUi((s) => s.busy !== null);
  const primary = rows.find((r) => r.type === 'primary');
  // A group has no storyline; "+" then sits beside its first lane of pictures, not on the "Add audio" row.
  const beside = primary ?? rows.find((r) => r.type === 'lane' && r.family !== 'audio') ?? rows[0];
  const place = layout.find((r) => r.id === beside?.key);
  // An empty storyline offers the same thing in words.
  if (!place || primary?.layers.length === 0) return null;
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
      <Pressable
        testID="add-clip"
        accessibilityRole="button"
        accessibilityLabel="Add clip"
        accessibilityState={{ busy, disabled: busy }}
        disabled={busy}
        hitSlop={8}
        onPress={() => void addClips(playback)}
        style={({ pressed }) => [styles.add, { top: place.top + (place.height - SIZE) / 2 }, pressed && styles.pressed]}
      >
        {busy ? <ActivityIndicator size="small" color="#111111" /> : <Icon name="lucide:plus" size={18} color="#111111" />}
      </Pressable>
    </View>
  );
});

const styles = StyleSheet.create({
  add: {
    position: 'absolute',
    right: 10,
    width: SIZE,
    height: SIZE,
    borderRadius: 5,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: { opacity: 0.65 },
});
