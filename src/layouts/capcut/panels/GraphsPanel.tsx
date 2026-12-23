import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { listAnimatable, getAnimatable } from '@/engine/propertyPath';
import type { PropertyPath } from '@/engine/types';
import { Button, Chip, EasingPanel, toast } from '@/ui';
import { usePlayback } from '@/media/PlaybackProvider';

import { toggleKeyframeAtPlayhead } from '../Dock/keyframes';
import { useLayer } from '../state/hooks';
import { Hint, type PanelProps, TileRow } from './parts';

/** Heading and presets of the easing panel: on a small phone the graph gives way, so that the presets stay in sight. */
const AROUND_GRAPH = 132;

/** Graph of the movement between the two keyframes around the playhead. */
export function GraphsPanel({ layerId }: PanelProps) {
  const layer = useLayer(layerId);
  const playback = usePlayback();
  const [only, setOnly] = useState<PropertyPath | null>(null);
  const [room, setRoom] = useState(0);
  if (!layer) return null;

  const animated = listAnimatable(layer).filter((p) => (getAnimatable(layer, p.path)?.keyframes.length ?? 0) > 0);
  if (!animated.some((p) => (getAnimatable(layer, p.path)?.keyframes.length ?? 0) > 1)) {
    return (
      <View style={styles.empty}>
        <Hint icon="lucide:spline">
          A graph shapes the movement between two keyframes. Add one here, move the playhead, change something, and a
          second one is added for you.
        </Hint>
        <Button
          label={animated.length > 0 ? 'Add or remove keyframe here' : 'Add keyframe here'}
          icon="lucide:diamond-plus"
          onPress={() => {
            if (toggleKeyframeAtPlayhead(layer.id, playback.getTime()) === 'outside') toast('Move the playhead over the clip first');
          }}
        />
      </View>
    );
  }
  const chosen = animated.find((p) => p.path === only) ?? null;
  return (
    <View style={styles.root}>
      <TileRow>
        <Chip label="All" selected={!chosen} onPress={() => setOnly(null)} />
        {animated.map((p) => (
          <Chip key={p.path} label={p.label} selected={chosen?.path === p.path} onPress={() => setOnly(p.path)} />
        ))}
      </TileRow>
      <View style={styles.graph} onLayout={(e) => setRoom(e.nativeEvent.layout.height)}>
        <EasingPanel layerId={layer.id} paths={chosen ? [chosen.path] : animated.map((p) => p.path)} graphHeight={Math.min(170, Math.max(104, room - AROUND_GRAPH))} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, paddingTop: 6 },
  graph: { flex: 1, paddingHorizontal: 14 },
  empty: { flex: 1, padding: 14, alignItems: 'center', gap: 8 },
});
