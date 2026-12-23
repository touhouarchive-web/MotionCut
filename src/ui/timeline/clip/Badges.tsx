import { memo } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { useBakeStatus } from '@/media/bakeStore';
import { formatRate } from '@/ui/format';
import { Icon } from '@/ui/Icon';
import { useTheme } from '@/ui/theme';

import type { BadgeProps } from '../types';

/** "2x", "Curve", and an arrow for reversed clips. Nothing at normal speed. */
export const SpeedBadge = memo(function SpeedBadge({ layer, color = '#FFFFFF' }: BadgeProps) {
  if (layer.type !== 'video' && layer.type !== 'audio') return null;
  const { speed, reversed } = layer;
  const text = speed.mode === 'curve' ? 'Curve' : Math.abs(speed.rate - 1) > 1e-6 ? formatRate(speed.rate) : null;
  if (!text && !reversed) return null;
  return (
    <View style={styles.badge}>
      {reversed ? <Icon name="rewind" size={11} color={color} /> : null}
      {text ? <Icon name="speedometer" size={11} color={color} /> : null}
      {text ? (
        <Text style={[styles.text, { color }]} allowFontScaling={false} numberOfLines={1}>
          {text}
        </Text>
      ) : null}
    </View>
  );
});

/** Progress while a retimed or reversed copy of the clip is being made, and a warning if that failed. */
export const BakeBadge = memo(function BakeBadge({ layer, color = '#FFFFFF' }: BadgeProps) {
  if (layer.type !== 'video' && layer.type !== 'audio') return null;
  return <BakeState layerId={layer.id} color={color} />;
});

function BakeState({ layerId, color }: { layerId: string; color: string }) {
  const theme = useTheme();
  const status = useBakeStatus(layerId);
  if (status.state === 'pending') {
    return (
      <View style={styles.badge} accessibilityLabel="Preparing clip">
        <Icon name="progress-clock" size={11} color={color} />
        <Text style={[styles.text, { color }]} allowFontScaling={false} numberOfLines={1}>
          {`${Math.round(status.progress * 100)}%`}
        </Text>
      </View>
    );
  }
  if (status.state === 'error') {
    return (
      <View style={styles.badge} accessibilityLabel={`Clip couldn't be prepared: ${status.message}`}>
        <Icon name="alert-circle-outline" size={12} color={theme.danger} />
      </View>
    );
  }
  return null;
}

const styles = StyleSheet.create({
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    height: 15,
    paddingHorizontal: 4,
    borderRadius: 4,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
  },
  text: { fontSize: 9, fontWeight: '600', fontVariant: ['tabular-nums'], includeFontPadding: false },
});
