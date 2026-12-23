import { useEffect, useRef, useState } from 'react';
import { StyleSheet, TextInput, View } from 'react-native';

import { Button } from '../Button';
import type { TextPromptOptions } from '../props';
import { useTheme } from '../theme';
import { tokens } from '../tokens';
import { Txt } from '../Txt';
import { DialogFrame } from './DialogFrame';

type Props = {
  options: TextPromptOptions;
  /** Shown at the right end of the field. */
  suffix?: string;
  onSubmit: (text: string) => void;
  onCancel: () => void;
};

export function PromptCard({ options, suffix, onSubmit, onCancel }: Props) {
  const theme = useTheme();
  const {
    title, message, initialValue = '', placeholder, confirmLabel = 'OK', multiline = false,
    maxLength, allowEmpty = false, keyboardType = 'default', selectAll = false,
    validate,
  } = options;
  const [text, setText] = useState(initialValue);
  const [touched, setTouched] = useState(false);
  const input = useRef<TextInput>(null);

  // autoFocus alone often leaves the Android keyboard closed while the card animates in.
  useEffect(() => {
    const timer = setTimeout(() => input.current?.focus(), 80);
    return () => clearTimeout(timer);
  }, []);

  const problem = validate?.(text) ?? (!allowEmpty && text.trim() === '' ? 'Type something first' : null);
  const submit = () => {
    if (problem) setTouched(true);
    else onSubmit(text);
  };

  return (
    <DialogFrame placement="center" onDismiss={onCancel} label={title}>
      <View style={styles.body}>
        <Txt size="lg" weight="semibold">
          {title}
        </Txt>
        {message ? <Txt dim>{message}</Txt> : null}
        <View
          style={[
            styles.field,
            { backgroundColor: theme.bg, borderRadius: theme.radius, borderColor: touched && problem ? theme.danger : theme.line },
          ]}
        >
          <TextInput
            ref={input}
            value={text}
            onChangeText={setText}
            placeholder={placeholder}
            placeholderTextColor={theme.textFaint}
            multiline={multiline}
            maxLength={maxLength}
            keyboardType={keyboardType}
            keyboardAppearance="dark"
            selectTextOnFocus={selectAll}
            selectionColor={theme.accent}
            cursorColor={theme.accent}
            submitBehavior={multiline ? 'newline' : 'submit'}
            returnKeyType={multiline ? undefined : 'done'}
            onSubmitEditing={multiline ? undefined : submit}
            accessibilityLabel={title}
            testID="prompt-input"
            style={[styles.input, multiline && styles.multiline, { color: theme.text }]}
          />
          {suffix ? <Txt dim>{suffix}</Txt> : null}
        </View>
        {touched && problem ? (
          <Txt size="sm" color={theme.danger}>
            {problem}
          </Txt>
        ) : null}
        <View style={styles.row}>
          <Button label="Cancel" onPress={onCancel} style={styles.button} />
          <Button label={confirmLabel} variant="primary" onPress={submit} style={styles.button} testID="prompt-ok" />
        </View>
      </View>
    </DialogFrame>
  );
}

const styles = StyleSheet.create({
  body: { padding: tokens.space.lg, gap: tokens.space.sm },
  field: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, paddingHorizontal: tokens.space.md },
  input: { flex: 1, minHeight: 44, fontSize: tokens.font.lg, paddingVertical: tokens.space.sm, outlineWidth: 0 },
  multiline: { minHeight: 88, maxHeight: 160, textAlignVertical: 'top' },
  row: { flexDirection: 'row', gap: tokens.space.sm, marginTop: tokens.space.xs },
  button: { flex: 1 },
});
