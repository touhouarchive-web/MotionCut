import { memo, useRef } from 'react';
import { StyleSheet, TextInput, View } from 'react-native';

import { Icon } from './Icon';
import { IconButton } from './IconButton';
import type { SearchFieldProps } from './props';
import { useTheme } from './theme';
import { tokens } from './tokens';

export const SearchField = memo(function SearchField({
  value,
  onChange,
  placeholder = 'Search',
  icon = 'lucide:search',
  onDone,
  onSubmit,
  autoFocus = false,
  maxLength,
  style,
  testID,
  accessibilityLabel,
}: SearchFieldProps) {
  const theme = useTheme();
  const input = useRef<TextInput>(null);
  return (
    <View style={[styles.row, style]}>
      <View style={[styles.field, { backgroundColor: theme.raised }]}>
        {icon ? <Icon name={icon} size={20} color={theme.textDim} /> : null}
        <TextInput
          ref={input}
          testID={testID}
          value={value}
          onChangeText={onChange}
          placeholder={placeholder}
          placeholderTextColor={theme.textDim}
          autoFocus={autoFocus}
          maxLength={maxLength}
          autoCorrect={false}
          keyboardAppearance="dark"
          selectionColor={theme.accent}
          cursorColor={theme.accent}
          returnKeyType={icon === null ? 'done' : 'search'}
          onSubmitEditing={onSubmit}
          accessibilityLabel={accessibilityLabel ?? placeholder}
          style={[styles.input, { color: theme.text }]}
        />
        {value !== '' ? (
          <IconButton
            icon="lucide:x"
            size={18}
            color={theme.textDim}
            accessibilityLabel="Clear"
            style={styles.clear}
            onPress={() => {
              onChange('');
              input.current?.focus();
            }}
          />
        ) : null}
      </View>
      {onDone ? <IconButton icon="lucide:check" size={26} accessibilityLabel="Done" onPress={onDone} /> : null}
    </View>
  );
});

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: tokens.space.sm },
  field: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: tokens.space.sm,
    height: 36,
    borderRadius: 8,
    paddingLeft: tokens.space.md,
  },
  // 40 dp tall, reaching a little past the field.
  input: { flex: 1, minWidth: 0, height: 40, padding: 0, paddingRight: tokens.space.md, fontSize: tokens.font.lg, outlineWidth: 0 },
  clear: { marginLeft: -tokens.space.md },
});
