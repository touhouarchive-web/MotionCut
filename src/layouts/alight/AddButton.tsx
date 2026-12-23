import { memo } from 'react';
import { Pressable, StyleSheet } from 'react-native';
import Animated, { ZoomIn, ZoomOut } from 'react-native-reanimated';

import { Icon, useTheme } from '@/ui';

import { useAlightUi } from './state/alightUi';

const SIZE = 45;
const MARGIN = 13;

/** The round + in the lower right corner while no layer is selected. */
export const AddButton = memo(function AddButton({ bottomInset }: { bottomInset: number }) {
  const theme = useTheme();
  const openAdd = useAlightUi((s) => s.openAdd);
  return (
    <Animated.View style={[styles.place, { bottom: bottomInset + MARGIN }]} entering={ZoomIn.duration(150)} exiting={ZoomOut.duration(120)}>
      <Pressable
        onPress={() => openAdd()}
        style={({ pressed }) => [styles.button, { borderColor: theme.accent }, pressed && styles.pressed]}
        accessibilityRole="button"
        accessibilityLabel="Add a layer"
        testID="alight-add"
      >
        <Icon name="lucide:plus" size={27} color={theme.accent} />
      </Pressable>
    </Animated.View>
  );
});

const styles = StyleSheet.create({
  place: { position: 'absolute', right: MARGIN, zIndex: 5 },
  button: { width: SIZE, height: SIZE, borderRadius: SIZE / 2, borderWidth: 1.5, backgroundColor: '#1E2432', alignItems: 'center', justifyContent: 'center' },
  pressed: { backgroundColor: '#2B3347' },
});
