import type { ErrorInfo } from 'react';
import { setStringAsync } from 'expo-clipboard';
import { Component } from 'react';
import { Platform, ScrollView, StyleSheet, View } from 'react-native';

import { Button } from './Button';
import { Icon } from './Icon';
import type { ErrorBoundaryProps } from './props';
import { useTheme } from './theme';
import { tokens } from './tokens';
import { Txt } from './Txt';

type State = { error: Error | null; componentStack: string; copied: boolean };

export class ErrorBoundary extends Component<ErrorBoundaryProps, State> {
  override state: State = { error: null, componentStack: '', copied: false };

  static getDerivedStateFromError(thrown: unknown): Partial<State> {
    return { error: thrown instanceof Error ? thrown : new Error(String(thrown)), copied: false };
  }

  override componentDidCatch(_error: Error, info: ErrorInfo) {
    this.setState({ componentStack: info.componentStack ?? '' });
  }

  override componentDidUpdate(prev: ErrorBoundaryProps) {
    if (this.state.error && prev.resetKey !== this.props.resetKey) this.clear();
  }

  private clear = () => this.setState({ error: null, componentStack: '', copied: false });

  private retry = () => {
    this.props.onReset?.();
    this.clear();
  };

  private copy = () => {
    const { error, componentStack } = this.state;
    const details = [
      `MotionCut: ${this.props.name ?? 'app'}`,
      `${Platform.OS} ${String(Platform.Version)}`,
      error?.stack ?? error?.message ?? '',
      componentStack,
    ].join('\n');
    setStringAsync(details).then(() => this.setState({ copied: true })).catch(() => undefined);
  };

  override render() {
    const { error, copied } = this.state;
    if (!error) return this.props.children;
    return (
      <Fallback
        name={this.props.name}
        message={error.message}
        copied={copied}
        onRetry={this.retry}
        onCopy={this.copy}
        secondary={this.props.secondary}
      />
    );
  }
}

type FallbackProps = {
  name?: string;
  message: string;
  copied: boolean;
  onRetry: () => void;
  onCopy: () => void;
  secondary?: { label: string; onPress: () => void };
};

function Fallback({ name, message, copied, onRetry, onCopy, secondary }: FallbackProps) {
  const theme = useTheme();
  return (
    <ScrollView
      style={{ backgroundColor: theme.bg }}
      contentContainerStyle={styles.root}
      accessibilityRole="alert"
    >
      <Icon name="lucide:circle-alert" size={32} color={theme.danger} />
      <Txt size="lg" weight="semibold" align="center">
        {name ? `${name} stopped working` : 'Something went wrong'}
      </Txt>
      <Txt dim align="center" numberOfLines={6}>
        {message}
      </Txt>
      <View style={styles.buttons}>
        <Button label="Try again" variant="primary" onPress={onRetry} />
        <Button label={copied ? 'Copied' : 'Copy details'} icon="lucide:copy" onPress={onCopy} />
        {secondary ? <Button label={secondary.label} onPress={secondary.onPress} /> : null}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', gap: tokens.space.md, padding: tokens.space.xl },
  buttons: { gap: tokens.space.sm, alignSelf: 'stretch', maxWidth: 320, width: '100%', marginHorizontal: 'auto' },
});
