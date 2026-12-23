import { memo } from 'react';
import { StyleSheet, View } from 'react-native';

import { useTheme } from '@/ui/theme';

import { useHost } from '../context';
import { thinOut } from '../layout';
import type { MarkerDotsProps } from '../types';
import { useClipWindow } from '../windowStore';
import { ZoomLayer } from './ZoomLayer';

/** Beats and user markers of a clip. */
export const MarkerDots = memo(function MarkerDots({ layer, color, size = 4, align = 'bottom' }: MarkerDotsProps) {
  const theme = useTheme();
  const { window } = useHost();
  const { from, to } = useClipWindow(window, layer.id, layer.start, layer.duration, { tight: true });
  if (layer.markers.length === 0) return null;
  return (
    <ZoomLayer>
      {(pps) =>
        thinOut(layer.markers, from, to, (size + 1) / pps).map((t) => (
          <View
            key={t}
            style={[
              styles.dot,
              align === 'top' ? styles.top : styles.bottom,
              {
                left: t * pps - size / 2,
                width: size,
                height: size,
                borderRadius: size / 2,
                backgroundColor: color ?? theme.accent,
              },
            ]}
          />
        ))
      }
    </ZoomLayer>
  );
});

const styles = StyleSheet.create({
  dot: { position: 'absolute' },
  top: { top: 2 },
  bottom: { bottom: 2 },
});
