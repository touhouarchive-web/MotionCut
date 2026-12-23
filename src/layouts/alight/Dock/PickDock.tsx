import { memo } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Animated, { SlideInDown, SlideOutDown } from 'react-native-reanimated';

import { Icon, Txt, useTheme } from '@/ui';

import { copy, duplicate, group } from '../common/actions';
import { useSelectedIds } from '../common/project';
import { useGuarded } from '../common/useGuarded';

export const PICK_DOCK = 54;

/** What several picked layers are mostly picked for. The rest is in the "..." menu above. */
export const PickDock = memo(function PickDock({ bottomInset }: { bottomInset: number }) {
  const theme = useTheme();
  const ids = useSelectedIds();
  const none = ids.length === 0;
  const run = useGuarded((action: () => void) => action());
  return (
    <Animated.View
      style={[styles.root, { height: PICK_DOCK + bottomInset, paddingBottom: bottomInset, backgroundColor: theme.surface2 }]}
      entering={SlideInDown.duration(170)}
      exiting={SlideOutDown.duration(140)}
      testID="alight-pick-dock"
    >
      <Action icon="lucide:group" label="Group" disabled={none} onPress={() => run.run(() => group(ids, false))} testID="alight-group" />
      <Action icon="lucide:combine" label="Group & mask" disabled={ids.length < 2} onPress={() => run.run(() => group(ids, true))} testID="alight-group-mask" />
      <Action icon="lucide:copy-plus" label="Duplicate" disabled={none} onPress={() => run.run(() => duplicate(ids))} testID="alight-duplicate" />
      <Action icon="lucide:copy" label="Copy" disabled={none} onPress={() => run.run(() => copy(ids))} testID="alight-copy" />
    </Animated.View>
  );
});

function Action({ icon, label, disabled, onPress, testID }: { icon: string; label: string; disabled: boolean; onPress: () => void; testID: string }) {
  const theme = useTheme();
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [styles.action, pressed && styles.pressed]}
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      testID={testID}
    >
      <View>
        <Icon name={icon} size={22} color={disabled ? '#4C5063' : theme.text} />
      </View>
      <Txt size="xs" numberOfLines={1} color={disabled ? '#4C5063' : theme.textDim}>
        {label}
      </Txt>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { position: 'absolute', left: 0, right: 0, bottom: 0, flexDirection: 'row', zIndex: 8 },
  action: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 3 },
  pressed: { opacity: 0.55 },
});
