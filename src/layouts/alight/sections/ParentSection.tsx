import { useMemo } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import type { ID, Layer } from '@/engine/types';
import { usePlayback } from '@/media/PlaybackProvider';
import { Button, Icon, tokens, Txt, useTheme } from '@/ui';

import { linkParent } from '../common/actions';
import { layerIcon, layerTitle, parentCandidates } from '../common/layerInfo';
import { Empty, Label, Stack } from '../common/parts';
import { getStackIds, useActiveComp, useLayer } from '../common/project';
import { useRailTarget } from '../Dock/rail';
import type { SectionProps } from './types';

export function ParentSection({ layerId }: SectionProps) {
  const layer = useLayer(layerId);
  const comp = useActiveComp();
  const { getTime } = usePlayback();
  useRailTarget(null);
  const options = useMemo(() => (comp ? parentCandidates(layerId, comp.layers, getStackIds()) : []), [comp, layerId]);
  if (!layer || !comp) return null;
  const parent = layer.parentId ? (comp.layers[layer.parentId] ?? null) : null;
  const children = Object.values(comp.layers).filter((l) => l.parentId === layerId);

  const pick = (id: ID | null) => linkParent(layerId, id === layer.parentId ? null : id, getTime());

  return (
    <Stack>
      <Txt dim>The layer follows its parent’s position, scale and rotation, and keeps its own motion on top. Its opacity stays its own.</Txt>
      {parent ? (
        <Button label={`Unlink from “${layerTitle(parent)}”`} icon="lucide:link-2-off" full onPress={() => pick(null)} />
      ) : null}
      {options.length === 0 ? (
        <Empty
          icon="lucide:link-2"
          text={children.length > 0 ? 'All other layers follow this one already.' : 'No other layer can be the parent yet. Add a Null from the + menu to move several layers together.'}
        />
      ) : (
        <View style={styles.list}>
          <Label>Parent layer</Label>
          {options.map((option) => (
            <Choice key={option.id} layer={option} selected={option.id === layer.parentId} onPress={() => pick(option.id)} />
          ))}
        </View>
      )}
      {children.length > 0 ? (
        <Txt dim size="sm">{`Followed by ${children.map((c) => `“${layerTitle(c)}”`).join(', ')}`}</Txt>
      ) : null}
    </Stack>
  );
}

function Choice({ layer, selected, onPress }: { layer: Layer; selected: boolean; onPress: () => void }) {
  const theme = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="radio"
      accessibilityState={{ checked: selected }}
      accessibilityLabel={layerTitle(layer)}
      style={({ pressed }) => [
        styles.choice,
        { borderRadius: theme.radius, backgroundColor: selected ? theme.accentSoft : theme.raised },
        pressed && styles.pressed,
      ]}
    >
      <View style={[styles.tag, { backgroundColor: layer.colorTag }]} />
      <Icon name={layerIcon(layer)} size={18} color={selected ? theme.accent : theme.textDim} />
      <Txt numberOfLines={1} style={styles.name} color={selected ? theme.accent : undefined}>
        {layerTitle(layer)}
      </Txt>
      {selected ? <Icon name="lucide:link-2" size={18} color={theme.accent} /> : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  list: { gap: 6 },
  choice: { flexDirection: 'row', alignItems: 'center', gap: tokens.space.sm, minHeight: 44, paddingRight: tokens.space.md, overflow: 'hidden' },
  tag: { width: 4, alignSelf: 'stretch' },
  name: { flex: 1 },
  pressed: { opacity: 0.7 },
});
