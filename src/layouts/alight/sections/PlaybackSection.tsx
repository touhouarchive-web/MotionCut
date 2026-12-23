import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { clampedSourceTime } from '@/engine/timeMap';
import type { VideoLayer } from '@/engine/types';
import { useProjectStore } from '@/engine/useProjectStore';
import { grabFrame } from '@/media/assets';
import { usePlayback } from '@/media/PlaybackProvider';
import { Button, NumberField, toast, Toggle, tokens } from '@/ui';

import { asOneStep, canSplit, detachAudio } from '../common/actions';
import { Label, Stack, Wrap } from '../common/parts';
import { getLayer, useAsset, useLayer } from '../common/project';
import { useGuarded } from '../common/useGuarded';
import { useRailTarget } from '../Dock/rail';
import type { SectionProps } from './types';

/** Backwards, a held frame, and the sound as a layer of its own. */
export function PlaybackSection({ layerId }: SectionProps) {
  const layer = useLayer(layerId);
  const setReversed = useProjectStore((s) => s.setReversed);
  useRailTarget(null);
  if (layer?.type !== 'video' && layer?.type !== 'audio') return null;
  const hint = layer.type === 'video' ? 'Plays the clip backwards. A copy is prepared in the background.' : 'Plays the sound backwards';
  return (
    <Stack>
      <Toggle label="Reverse" hint={hint} value={layer.reversed} onChange={(on) => setReversed(layerId, on)} />
      {layer.type === 'video' ? <VideoTools layer={layer} /> : null}
    </Stack>
  );
}

function VideoTools({ layer }: { layer: VideoLayer }) {
  const asset = useAsset(layer.assetId);
  const { getTime, pause } = usePlayback();
  const [length, setLength] = useState(2);
  const freeze = useGuarded(async () => {
    pause();
    const time = getTime();
    if (!asset || !canSplit(layer, time)) {
      toast('Move the playhead inside the clip to freeze that frame');
      return;
    }
    try {
      const still = await grabFrame(asset, clampedSourceTime(layer, time - layer.start));
      if (!getLayer(layer.id)) return;
      const id = asOneStep(() => {
        useProjectStore.getState().addAsset(still);
        return useProjectStore.getState().insertFreezeFrame(layer.id, time, still.id, length);
      });
      toast(id ? `Frame held for ${length} s` : 'The frame can’t be frozen here', { kind: id ? 'success' : 'error' });
    } catch (error) {
      toast(error instanceof Error ? error.message : 'The frame could not be read', { kind: 'error' });
    }
  });
  return (
    <>
      <View style={styles.group}>
        <Label>Freeze frame</Label>
        <View style={styles.freeze}>
          <NumberField value={length} min={0.1} max={30} step={0.5} decimals={1} unit="s" stepper onChange={setLength} accessibilityLabel="Length of the still" />
          <Button label="Freeze at playhead" icon="lucide:snowflake" size="sm" loading={freeze.busy} onPress={freeze.run} />
        </View>
      </View>
      {asset?.hasAudio ? (
        <Wrap>
          <Button label="Extract audio" icon="lucide:audio-lines" size="sm" onPress={() => detachAudio(layer.id)} />
        </Wrap>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  group: { gap: tokens.space.sm },
  freeze: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: tokens.space.md },
});
