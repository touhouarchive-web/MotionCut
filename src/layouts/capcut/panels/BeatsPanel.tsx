import { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { useProjectStore } from '@/engine/useProjectStore';
import { detectBeats } from '@/media/beats';
import { usePlayback } from '@/media/PlaybackProvider';
import { Button, haptics, Segmented, toast, Toggle, Txt } from '@/ui';

import { asOneStep, useLayerOf } from '../state/hooks';
import { runExclusive, useCapCutUi } from '../state/capcutUi';
import { Hint, PanelBody, type PanelProps, Row } from './parts';

type Density = 'half' | 'all';

export function BeatsPanel({ layerId }: PanelProps) {
  const layer = useLayerOf(layerId, 'audio', 'video');
  const playback = usePlayback();
  const busy = useCapCutUi((s) => s.busy);
  const [density, setDensity] = useState<Density>('all');
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  if (!layer) return null;

  const store = useProjectStore.getState();
  const count = layer.markers.length;

  const apply = (next: Density) => {
    setDensity(next);
    if (useProjectStore.getState().project?.assets[layer.assetId]?.beats) store.applyBeatMarkers(layer.id, next);
  };
  const detect = () =>
    runExclusive(
      'Finding beats…',
      async () => {
        const known = useProjectStore.getState().project?.assets[layer.assetId]?.beats;
        const beats = known ?? (await detectBeats(layer.assetId));
        // The project may have been closed, or the clip deleted, in the meantime.
        const { project } = useProjectStore.getState();
        if (!project?.assets[layer.assetId]) return;
        if (beats.length === 0) {
          toast('No clear beat found in this audio');
          return;
        }
        asOneStep(() => {
          if (!known) store.updateAsset(layer.assetId, { beats });
          store.applyBeatMarkers(layer.id, density);
        });
        haptics.success();
        if (alive.current) toast('Beats marked');
      },
      (message) => toast(message, { kind: 'error' }),
    );
  const addHere = () => {
    const time = playback.getTime();
    if (time < layer.start || time > layer.start + layer.duration) {
      toast('Move the playhead over the clip first');
      return;
    }
    haptics.tick();
    store.toggleMarker(layer.id, time);
  };

  return (
    <PanelBody gap={10}>
      <Toggle
        label="Mark beats automatically"
        hint={busy === 'Finding beats…' ? 'Listening to the audio…' : 'Clips snap to beat marks'}
        value={count > 0}
        disabled={busy !== null}
        onChange={(on) => {
          if (on) void detect();
          else store.clearMarkers(layer.id);
        }}
      />
      <Segmented
        options={[
          { value: 'half', label: 'Every other beat' },
          { value: 'all', label: 'Every beat' },
        ]}
        value={density}
        onChange={apply}
        accessibilityLabel="Beat density"
      />
      <Row>
        <View style={styles.half}>
          <Button full icon="lucide:plus" label="Mark here" onPress={addHere} />
        </View>
        <View style={styles.half}>
          <Button full variant="ghost" label="Clear" disabled={count === 0} onPress={() => store.clearMarkers(layer.id)} />
        </View>
      </Row>
      {count > 0 ? (
        <Txt size="sm" dim align="center">{`${count} ${count === 1 ? 'mark' : 'marks'} on this clip`}</Txt>
      ) : (
        <Hint>Play the clip and tap “Mark here” in time with the music, or let the app find the beats.</Hint>
      )}
    </PanelBody>
  );
}

const styles = StyleSheet.create({ half: { flex: 1 } });
