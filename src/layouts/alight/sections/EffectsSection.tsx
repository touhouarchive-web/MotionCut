import { Pressable, StyleSheet, View } from 'react-native';
import Animated, { FadeIn, FadeOut, LinearTransition } from 'react-native-reanimated';

import { EFFECTS } from '@/engine/effectRegistry';
import type { Effect, ID } from '@/engine/types';
import { useProjectStore } from '@/engine/useProjectStore';
import { Icon, IconButton, tokens, Txt, useTheme } from '@/ui';

import { Stack } from '../common/parts';
import { useLayer } from '../common/project';
import { useRailTarget } from '../Dock/rail';
import { useAlightUi } from '../state/alightUi';
import { EffectParams, effectTarget } from './EffectParams';
import type { SectionProps } from './types';

const MOVE = LinearTransition.duration(180);

export function EffectsSection({ layerId }: SectionProps) {
  const layer = useLayer(layerId);
  const theme = useTheme();
  const openId = useAlightUi((s) => s.effectId);
  const setOpen = useAlightUi((s) => s.setEffect);
  const setBrowser = useAlightUi((s) => s.setBrowser);
  const open = layer?.effects.find((e) => e.id === openId) ?? null;
  useRailTarget(open && effectTarget(open));
  if (!layer) return null;

  return (
    <Stack gap={tokens.space.sm}>
      <Pressable
        onPress={() => setBrowser(true)}
        style={({ pressed }) => [styles.add, { backgroundColor: theme.raised }, pressed && styles.pressed]}
        accessibilityRole="button"
        testID="alight-add-effect"
      >
        <Icon name="lucide:plus" size={18} color={theme.text} />
        <Txt>Add effect</Txt>
      </Pressable>
      {layer.effects.length === 0 && layer.type === 'adjustment' ? (
        <Txt dim size="sm" align="center" style={styles.note}>
          Effects here change every layer below this one.
        </Txt>
      ) : null}
      {layer.effects.map((effect, index) => (
        <Animated.View key={effect.id} layout={MOVE} entering={FadeIn.duration(150)} exiting={FadeOut.duration(120)}>
          <EffectRow
            layerId={layerId}
            effect={effect}
            index={index}
            count={layer.effects.length}
            open={openId === effect.id}
            onToggle={() => setOpen(openId === effect.id ? null : effect.id)}
          />
        </Animated.View>
      ))}
    </Stack>
  );
}

type RowProps = { layerId: ID; effect: Effect; index: number; count: number; open: boolean; onToggle: () => void };

function EffectRow({ layerId, effect, index, count, open, onToggle }: RowProps) {
  const theme = useTheme();
  const updateEffect = useProjectStore((s) => s.updateEffect);
  const removeEffect = useProjectStore((s) => s.removeEffect);
  const moveEffect = useProjectStore((s) => s.moveEffect);
  const def = EFFECTS[effect.type];
  return (
    <View style={[styles.card, { backgroundColor: theme.raised, borderRadius: theme.radius }]}>
      <View style={styles.head}>
        <IconButton
          icon={effect.enabled ? 'lucide:eye' : 'lucide:eye-off'}
          size={20}
          color={effect.enabled ? theme.text : theme.textFaint}
          onPress={() => updateEffect(layerId, effect.id, { enabled: !effect.enabled })}
          accessibilityLabel={`${effect.enabled ? 'Turn off' : 'Turn on'} ${def.label}`}
        />
        <Pressable
          style={styles.name}
          onPress={onToggle}
          accessibilityRole="button"
          accessibilityState={{ expanded: open }}
          accessibilityLabel={`${def.label} settings`}
        >
          <Icon name={def.icon} size={18} color={effect.enabled ? theme.accent : theme.textFaint} />
          <Txt weight="medium" numberOfLines={1} color={effect.enabled ? theme.text : theme.textFaint} style={styles.shrink}>
            {def.label}
          </Txt>
          <Icon name={open ? 'lucide:chevron-up' : 'lucide:chevron-down'} size={18} color={theme.textDim} />
        </Pressable>
        <IconButton icon="lucide:arrow-up" size={18} disabled={index === 0} onPress={() => moveEffect(layerId, effect.id, index - 1)} accessibilityLabel={`Run ${def.label} earlier`} />
        <IconButton icon="lucide:arrow-down" size={18} disabled={index === count - 1} onPress={() => moveEffect(layerId, effect.id, index + 1)} accessibilityLabel={`Run ${def.label} later`} />
        <IconButton icon="lucide:trash-2" size={18} color={theme.danger} onPress={() => removeEffect(layerId, effect.id)} accessibilityLabel={`Delete ${def.label}`} />
      </View>
      {open ? (
        <View style={styles.body}>
          <EffectParams layerId={layerId} effect={effect} />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { overflow: 'hidden' },
  head: { flexDirection: 'row', alignItems: 'center', minHeight: 44 },
  name: { flex: 1, minWidth: 0, minHeight: tokens.hit, flexDirection: 'row', alignItems: 'center', gap: 6 },
  shrink: { flexShrink: 1 },
  body: { paddingHorizontal: tokens.space.md, paddingBottom: tokens.space.md, gap: tokens.space.sm },
  add: { height: 40, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, borderRadius: 4 },
  pressed: { opacity: 0.6 },
  note: { paddingTop: tokens.space.sm },
});
