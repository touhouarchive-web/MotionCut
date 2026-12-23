import { memo } from 'react';
import { StyleSheet, TextInput, type StyleProp, type TextStyle } from 'react-native';
import Animated, { useAnimatedProps, type SharedValue } from 'react-native-reanimated';

const AnimatedInput = Animated.createAnimatedComponent(TextInput);

/**
 * Text that changes on the UI thread. A read-only TextInput is the one text
 * view whose content is an ordinary prop, so Reanimated can set it per frame.
 * It doesn't resize with its content: give it a width.
 */
export const LiveText = memo(function LiveText({
  text,
  initial,
  style,
}: {
  text: SharedValue<string>;
  initial: string;
  style?: StyleProp<TextStyle>;
}) {
  const animatedProps = useAnimatedProps(() => ({ text: text.value, defaultValue: text.value }) as object);
  return (
    <AnimatedInput
      style={[styles.text, style]}
      animatedProps={animatedProps}
      defaultValue={initial}
      editable={false}
      multiline={false}
      caretHidden
      contextMenuHidden
      focusable={false}
      pointerEvents="none"
      underlineColorAndroid="transparent"
      allowFontScaling={false}
      accessible={false}
      importantForAccessibility="no-hide-descendants"
    />
  );
});

const styles = StyleSheet.create({
  text: { padding: 0, margin: 0, borderWidth: 0, includeFontPadding: false, fontVariant: ['tabular-nums'] },
});
