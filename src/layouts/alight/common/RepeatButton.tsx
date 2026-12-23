import { useCallback, useEffect, useRef } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { Icon, tokens, useTheme } from '@/ui';

type Props = {
  icon: string;
  /** One tap. */
  onPress: () => void;
  /** Runs again and again while held. Default: the same as a tap. */
  onHold?: () => void;
  accessibilityLabel: string;
  accessibilityHint?: string;
  size?: number;
  /** Fixed width; without it the button takes its share of the row. */
  width?: number;
  color?: string;
  /** Only looks unavailable; holding may still work. */
  dim?: boolean;
  testID?: string;
};

const FIRST_DELAY = 320;
const INTERVAL = 70;

/** A button that repeats while it is held down. */
export function RepeatButton({ icon, onPress, onHold = onPress, accessibilityLabel, accessibilityHint, size = 24, width, color, dim = false, testID }: Props) {
  const theme = useTheme();
  const latest = useRef({ onPress, onHold });
  useEffect(() => {
    latest.current = { onPress, onHold };
  }, [onPress, onHold]);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const repeated = useRef(false);

  const stop = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  }, []);
  useEffect(() => stop, [stop]);

  const repeat = useCallback(function again() {
    repeated.current = true;
    latest.current.onHold();
    timer.current = setTimeout(again, INTERVAL);
  }, []);

  return (
    <Pressable
      testID={testID}
      onPressIn={() => {
        repeated.current = false;
        stop();
        timer.current = setTimeout(repeat, FIRST_DELAY);
      }}
      onPressOut={stop}
      // `onPress` also serves screen readers, which never send onPressIn.
      onPress={() => {
        if (!repeated.current) latest.current.onPress();
      }}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityHint={accessibilityHint}
      style={({ pressed }) => [styles.button, width === undefined ? styles.share : { width }, pressed && styles.pressed]}
    >
      <View>
        <Icon name={icon} size={size} color={dim ? theme.textFaint : (color ?? theme.text)} />
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: { height: tokens.hit, alignItems: 'center', justifyContent: 'center' },
  share: { flex: 1 },
  pressed: { opacity: 0.5 },
});
