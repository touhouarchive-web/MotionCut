import { StyleSheet, View } from 'react-native';

import { useProjectStore } from '@/engine/useProjectStore';
import { usePlayback } from '@/media/PlaybackProvider';
import { Button, Chip, formatTimecode, haptics, IconButton, toast, Txt, usePlayheadValue } from '@/ui';

import { useFps, useLayer } from '../state/hooks';
import { Hint, PanelBody, type PanelProps, Row } from './parts';

export function MarkersPanel({ layerId }: PanelProps) {
  const layer = useLayer(layerId);
  const fps = useFps();
  const playback = usePlayback();
  const half = 0.5 / fps;
  const start = layer?.start ?? 0;
  const markers = layer?.markers ?? [];
  const here = usePlayheadValue((t) => markers.some((m) => Math.abs(m + start - t) <= half));
  if (!layer) return null;

  const { toggleMarker, clearMarkers } = useProjectStore.getState();
  const inside = (t: number) => t >= layer.start - half && t <= layer.start + layer.duration + half;
  const toggle = () => {
    const time = playback.getTime();
    if (!inside(time)) {
      toast('Move the playhead over the clip first');
      return;
    }
    haptics.tick();
    toggleMarker(layer.id, time);
  };
  const jump = (direction: 1 | -1) => {
    const now = playback.getTime() - layer.start;
    const next = direction === 1 ? markers.find((m) => m > now + half) : markers.findLast((m) => m < now - half);
    if (next !== undefined) playback.seek(layer.start + next);
  };

  return (
    <PanelBody gap={10}>
      <Row>
        <IconButton icon="lucide:chevron-first" onPress={() => jump(-1)} disabled={markers.length === 0} accessibilityLabel="Previous marker" />
        <View style={styles.main}>
          <Button
            full
            variant={here ? 'secondary' : 'primary'}
            icon={here ? 'lucide:map-pin-off' : 'lucide:map-pin-plus'}
            label={here ? 'Remove marker' : 'Add marker'}
            onPress={toggle}
          />
        </View>
        <IconButton icon="lucide:chevron-last" onPress={() => jump(1)} disabled={markers.length === 0} accessibilityLabel="Next marker" />
      </Row>
      {markers.length === 0 ? (
        <Hint icon="lucide:map-pin">Markers show on the clip, and other clips snap to them.</Hint>
      ) : (
        <>
          <Row wrap>
            {markers.slice(0, 60).map((m) => (
              <Chip key={m} label={formatTimecode(layer.start + m, fps)} onPress={() => playback.seek(layer.start + m)} />
            ))}
          </Row>
          {markers.length > 60 ? (
            <Txt size="sm" dim align="center">{`and ${markers.length - 60} more`}</Txt>
          ) : null}
          <Button variant="ghost" icon="lucide:x" label="Clear all" onPress={() => clearMarkers(layer.id)} />
        </>
      )}
    </PanelBody>
  );
}

const styles = StyleSheet.create({ main: { flex: 1 } });
