import { useContext, useRef } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Animated, { FadeIn, FadeOut, LinearTransition } from 'react-native-reanimated';

import type { Effect, ID } from '@/engine/types';
import { useProjectStore } from '@/engine/useProjectStore';
import { Icon, IconButton, tokens, Txt, useTheme } from '@/ui';

import { Stack } from '../common/parts';
import { useLayer } from '../common/project';
import { useRailTarget } from '../Dock/rail';
import { SectionPanel } from '../Dock/sectionPanel';
import { useAlightUi } from '../state/alightUi';
import { effectName, EffectParams, effectTarget } from './EffectParams';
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
  const { scrollTo } = useContext(SectionPanel);
  /** The effects that were here before; the one that is added comes into view. */
  const known = useRef(new Set(layer?.effects.map((e) => e.id)));
  if (!layer) return null;
  const onCardLayout = (id: ID, y: number) => {
    if (known.current.has(id)) return;
    // The card before it folds up in the same moment, which moves this one once more.
    setTimeout(() => known.current.add(id), 300);
    scrollTo(y);
  };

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
        <Animated.View key={effect.id} onLayout={(e) => onCardLayout(effect.id, e.nativeEvent.layout.y)} layout={MOVE} entering={FadeIn.duration(150)} exiting={FadeOut.duration(120)}>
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
  const name = effectName(effect);
  return (
    <View style={[styles.card, { backgroundColor: theme.raised, borderRadius: theme.radius }]}>
      <View style={styles.head}>
        <IconButton
          icon={effect.enabled ? 'lucide:eye' : 'lucide:eye-off'}
          size={20}
          color={effect.enabled ? theme.text : theme.textFaint}
          onPress={() => updateEffect(layerId, effect.id, { enabled: !effect.enabled })}
          accessibilityLabel={`${effect.enabled ? 'Turn off' : 'Turn on'} ${name}`}
        />
        <Pressable
          style={styles.name}
          onPress={onToggle}
          accessibilityRole="button"
          accessibilityState={{ expanded: open }}
          accessibilityLabel={`${name} settings`}
        >
          <Txt weight="medium" numberOfLines={2} color={effect.enabled ? theme.text : theme.textFaint} style={styles.shrink}>
            {name}
          </Txt>
          <Icon name={open ? 'lucide:chevron-up' : 'lucide:chevron-down'} size={18} color={theme.textDim} />
        </Pressable>
        {count > 1 ? (
          <>
            <IconButton icon="lucide:arrow-up" size={18} disabled={index === 0} onPress={() => moveEffect(layerId, effect.id, index - 1)} accessibilityLabel={`Run ${name} earlier`} />
            <IconButton icon="lucide:arrow-down" size={18} disabled={index === count - 1} onPress={() => moveEffect(layerId, effect.id, index + 1)} accessibilityLabel={`Run ${name} later`} />
          </>
        ) : null}
        <IconButton icon="lucide:trash-2" size={18} color={theme.danger} onPress={() => removeEffect(layerId, effect.id)} accessibilityLabel={`Delete ${name}`} />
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
  // The sliders need every dp they can get.
  body: { paddingLeft: tokens.space.sm, paddingBottom: tokens.space.md, gap: tokens.space.sm },
  add: { height: 40, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, borderRadius: 4 },
  pressed: { opacity: 0.6 },
  note: { paddingTop: tokens.space.sm },
});
