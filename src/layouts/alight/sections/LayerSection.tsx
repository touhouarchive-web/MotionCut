import { Pressable, StyleSheet, View } from 'react-native';

import type { Layer } from '@/engine/types';
import { useProjectStore } from '@/engine/useProjectStore';
import { formatDuration, Icon, tokens, Txt } from '@/ui';

import { isLocked, nudge, rename, storylineState, toggleLocked, toggleStoryline, toggleVisible } from '../common/actions';
import { COLOR_TAGS, typeLabel } from '../common/layerInfo';
import { Label, Stack, Tile } from '../common/parts';
import { useLayer } from '../common/project';
import { useRailTarget } from '../Dock/rail';
import type { SectionProps } from './types';

/** The layer as a whole: name, place in the stack, visibility and colour tag. */
export function LayerSection({ layerId }: SectionProps) {
  const layer = useLayer(layerId);
  const updateLayer = useProjectStore((s) => s.updateLayer);
  useRailTarget(null);
  if (!layer) return null;
  const locked = isLocked(layer);
  return (
    <Stack>
      <Txt dim size="sm" tabular>
        {`${typeLabel(layer.type)} · starts at ${formatDuration(layer.start)} · lasts ${formatDuration(layer.duration)}`}
      </Txt>
      <View style={styles.grid}>
        <Tile width="25%" height={60} icon="lucide:text-cursor-input" label="Rename" onPress={() => void rename(layerId)} />
        <Tile width="25%" height={60} icon={layer.visible ? 'lucide:eye-off' : 'lucide:eye'} label={layer.visible ? 'Hide' : 'Show'} onPress={() => toggleVisible(layerId)} />
        <Tile width="25%" height={60} icon={locked ? 'lucide:lock-open' : 'lucide:lock'} label={locked ? 'Unlock' : 'Lock'} onPress={() => toggleLocked(layerId)} />
        <Tile width="25%" height={60} icon="lucide:arrow-up" label="Forward" accessibilityLabel="Bring forward" disabled={locked} onPress={() => nudge(layerId, 'up')} />
        <Tile width="25%" height={60} icon="lucide:arrow-down" label="Backward" accessibilityLabel="Send backward" disabled={locked} onPress={() => nudge(layerId, 'down')} />
        <StorylineTile layer={layer} locked={locked} />
      </View>
      <Label>Colour tag</Label>
      <View style={styles.tags}>
        {COLOR_TAGS.map((tag) => (
          <Swatch
            key={tag.value}
            color={tag.value}
            label={tag.label}
            selected={layer.colorTag.toUpperCase() === tag.value}
            onPress={() => updateLayer(layerId, { colorTag: tag.value })}
          />
        ))}
      </View>
    </Stack>
  );
}

function StorylineTile({ layer, locked }: { layer: Layer; locked: boolean }) {
  const state = storylineState(layer);
  if (state === 'none') return null;
  return (
    <Tile
      width="50%"
      height={60}
      icon="lucide:magnet"
      label={state === 'on' ? 'Leave main storyline' : 'Join main storyline'}
      disabled={locked}
      onPress={() => toggleStoryline(layer.id)}
      accessibilityHint={state === 'on' ? 'Makes the clip a free layer' : 'Puts the clip on the main track'}
    />
  );
}

function Swatch({ color, label, selected, onPress }: { color: string; label: string; selected: boolean; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      style={styles.swatch}
      accessibilityRole="radio"
      accessibilityState={{ checked: selected }}
      accessibilityLabel={`${label} tag`}
    >
      <View style={[styles.dot, { backgroundColor: color }]}>
        {selected ? <Icon name="lucide:check" size={16} color="#101216" /> : null}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -tokens.space.xs, marginTop: -tokens.space.xs },
  tags: { flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -6 },
  swatch: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  dot: { width: 26, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
});
