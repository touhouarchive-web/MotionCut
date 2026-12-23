import { memo, useMemo } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import type { Layer } from '@/engine/types';
import { usePlayback } from '@/media/PlaybackProvider';
import { capcutTheme as theme, Icon, Txt } from '@/ui';
import { BeforeStart, type ClipDragInfo, TimelineRow, TransitionButton } from '@/ui/timeline';

import { addClips } from '../Dock/addContent';
import { useCapCutUi } from '../state/capcutUi';
import { useFps } from '../state/hooks';
import { Clip } from './Clip';
import { CoverButton, MuteButton } from './StartButtons';
import { BEFORE_START, type LaneRow, touchingCuts } from './lanes';

type Props = {
  row: Extract<LaneRow, { type: 'primary' }>;
  onPressClip: (layer: Layer) => void;
  onDrop: (info: ClipDragInfo) => boolean;
};

const openTransition = (layer: Layer) => useCapCutUi.getState().openTransition(layer.id);

/** The storyline: film strips edge to edge, with a transition button on every cut. */
export const PrimaryRow = memo(function PrimaryRow({ row, onPressClip, onDrop }: Props) {
  const fps = useFps();
  const cuts = useMemo(() => touchingCuts(row.layers, fps), [row.layers, fps]);
  return (
    <TimelineRow id={row.key}>
      {row.layers.length === 0 ? (
        <EmptyStoryline height={row.height} />
      ) : (
        <BeforeStart gap={BEFORE_START}>
          <MuteButton />
          <CoverButton clips={row.layers} />
        </BeforeStart>
      )}
      {row.layers.map((layer) => (
        <Clip key={layer.id} layer={layer} height={row.height} radius={0} onPress={onPressClip} onDrop={onDrop} />
      ))}
      {cuts.map((cut) => (
        <TransitionButton key={cut.left.id} layer={cut.left} height={row.height} onPress={openTransition} />
      ))}
    </TimelineRow>
  );
});

function EmptyStoryline({ height }: { height: number }) {
  const playback = usePlayback();
  return (
    <Pressable
      testID="add-first-clip"
      accessibilityRole="button"
      accessibilityLabel="Add videos and photos"
      onPress={() => void addClips(playback)}
      style={({ pressed }) => [styles.empty, { height }, pressed && styles.pressed]}
    >
      <View style={styles.plus}>
        <Icon name="lucide:plus" size={18} color={theme.accentText} />
      </View>
      <Txt size="sm" weight="medium">
        Add videos and photos
      </Txt>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  empty: {
    position: 'absolute',
    left: 0,
    top: 0,
    width: 210,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
    borderRadius: 6,
    backgroundColor: theme.surface2,
  },
  plus: { width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.accent },
  pressed: { opacity: 0.65 },
});
