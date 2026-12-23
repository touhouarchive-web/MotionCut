import { StyleSheet, View } from 'react-native';

import { useProjectStore } from '@/engine/useProjectStore';
import { usePlayback } from '@/media/PlaybackProvider';
import { Button, formatTimecode, toast } from '@/ui';

import { useFps } from '../state/hooks';
import { Hint } from './parts';

export function CoverPanel() {
  const playback = usePlayback();
  const fps = useFps();
  const coverTime = useProjectStore((s) => s.project?.coverTime ?? 0);
  return (
    <View style={styles.root}>
      <Hint icon="lucide:image">Drag the timeline to the frame you like. The cover is the picture shown for this project.</Hint>
      <Button
        full
        variant="primary"
        label="Use this frame"
        onPress={() => {
          useProjectStore.getState().setCoverTime(playback.getTime());
          toast('Cover updated', { kind: 'success' });
        }}
      />
      <Button full variant="ghost" label={`Go to current cover, ${formatTimecode(coverTime, fps)}`} onPress={() => playback.seek(coverTime)} />
    </View>
  );
}

const styles = StyleSheet.create({ root: { paddingHorizontal: 14, gap: 8 } });
