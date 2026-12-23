import { memo, useEffect } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Animated, { interpolateColor, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

import type { ToggleProps } from './props';
import { useTheme } from './theme';
import { tokens } from './tokens';
import { Txt } from './Txt';

const WIDTH = 42;
const KNOB = 18;
const PAD = 3;

export const Toggle = memo(function Toggle({
  value,
  onChange,
  label,
  hint,
  disabled = false,
  testID,
  accessibilityLabel,
}: ToggleProps) {
  const theme = useTheme();
  const on = useSharedValue(value ? 1 : 0);
  useEffect(() => {
    on.value = withTiming(value ? 1 : 0, { duration: tokens.motion.fast });
  }, [value, on]);

  const { track, accent, accentText } = theme;
  const trackStyle = useAnimatedStyle(() => ({
    backgroundColor: interpolateColor(on.value, [0, 1], [track, accent]),
  }));
  const knobStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: on.value * (WIDTH - KNOB - PAD * 2) }],
    backgroundColor: interpolateColor(on.value, [0, 1], ['#FFFFFF', accentText]),
  }));

  return (
    <Pressable
      testID={testID}
      onPress={() => onChange(!value)}
      disabled={disabled}
      accessibilityRole="switch"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityHint={hint}
      accessibilityState={{ checked: value, disabled }}
      style={[styles.root, label ? styles.row : styles.bare, disabled && styles.disabled]}
    >
      {label ? (
        <View style={styles.text}>
          <Txt size="md">{label}</Txt>
          {hint ? (
            <Txt size="sm" dim>
              {hint}
            </Txt>
          ) : null}
        </View>
      ) : null}
      <Animated.View style={[styles.track, trackStyle]}>
        <Animated.View style={[styles.knob, knobStyle]} />
      </Animated.View>
    </Pressable>
  );
});

const styles = StyleSheet.create({
  root: { minHeight: tokens.hit, flexDirection: 'row', alignItems: 'center' },
  row: { justifyContent: 'space-between', gap: tokens.space.md },
  bare: { justifyContent: 'center', minWidth: WIDTH },
  text: { flex: 1, paddingVertical: tokens.space.xs, gap: 2 },
  track: { width: WIDTH, height: KNOB + PAD * 2, borderRadius: tokens.radius.pill, padding: PAD },
  knob: { width: KNOB, height: KNOB, borderRadius: KNOB / 2 },
  disabled: { opacity: 0.4 },
});
