import { memo } from 'react';
import { StyleSheet, View } from 'react-native';

import { useTimeWindow } from './context';
import type { BeforeStartProps } from './types';

/**
 * Buttons in front of time 0. They are laid out, not moved by a transform, so
 * that ordinary Pressables in them receive touches on Android; the scroll and
 * pinch of the surface work on them like everywhere else.
 */
export const BeforeStart = memo(function BeforeStart({ children, gap = 24, style }: BeforeStartProps) {
  const { from } = useTimeWindow();
  // The mounted window reaches a screen further than the eye: past it, nothing before 0 can be seen.
  if (from > 0) return null;
  return (
    <View style={[styles.lead, { marginRight: gap }, style]} pointerEvents="box-none">
      {children}
    </View>
  );
});

const styles = StyleSheet.create({
  lead: { position: 'absolute', right: '100%', top: 0, bottom: 0, flexDirection: 'row', alignItems: 'center', gap: 8 },
});
