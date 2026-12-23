import { StyleSheet, View } from 'react-native';

import type { EffectType } from '@/engine/types';
import { useProjectStore } from '@/engine/useProjectStore';
import { Toggle, tokens, useTheme } from '@/ui';

import { Stack } from '../common/parts';
import { useLayer } from '../common/project';
import { useRailTarget } from '../Dock/rail';
import { EffectParams, effectTarget } from './EffectParams';
import type { SectionProps } from './types';

const EDGES: { type: EffectType; label: string; hint: string }[] = [
  { type: 'border', label: 'Border', hint: 'An outline around the visible edge' },
  { type: 'dropShadow', label: 'Shadow', hint: 'A soft shadow behind the layer' },
];

/** The border and drop shadow effects as two switches. */
export function BorderShadowSection({ layerId }: SectionProps) {
  const layer = useLayer(layerId);
  // The rail acts on what is switched on: the border first.
  const shown = EDGES.map((e) => layer?.effects.find((fx) => fx.type === e.type && fx.enabled)).find((fx) => fx !== undefined);
  useRailTarget(shown ? effectTarget(shown) : null);
  return (
    <Stack>
      {EDGES.map((edge) => (
        <Edge key={edge.type} layerId={layerId} {...edge} />
      ))}
    </Stack>
  );
}

function Edge({ layerId, type, label, hint }: SectionProps & (typeof EDGES)[number]) {
  const theme = useTheme();
  const layer = useLayer(layerId);
  const addEffect = useProjectStore((s) => s.addEffect);
  const updateEffect = useProjectStore((s) => s.updateEffect);
  const effect = layer?.effects.find((e) => e.type === type) ?? null;
  const on = effect?.enabled ?? false;
  return (
    <View style={[styles.card, { backgroundColor: theme.raised, borderRadius: theme.radius }]}>
      <Toggle
        label={label}
        hint={hint}
        value={on}
        onChange={(next) => {
          if (effect) updateEffect(layerId, effect.id, { enabled: next });
          else if (next) addEffect(layerId, type);
        }}
      />
      {effect && on ? <EffectParams layerId={layerId} effect={effect} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { padding: tokens.space.md, gap: tokens.space.sm },
});
