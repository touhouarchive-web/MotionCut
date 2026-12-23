import { memo, useCallback, useMemo } from 'react';
import { StyleSheet, View, type AccessibilityActionEvent } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { activeComp } from '@/engine/selectors';
import { useEditorStore } from '@/engine/useEditorStore';
import { useProjectStore } from '@/engine/useProjectStore';
import { Icon } from '@/ui/Icon';
import { useTheme } from '@/ui/theme';

import { useHost } from '../context';
import { cutButton } from '../layout';
import { isInitialRun } from '../refs';
import type { TransitionButtonProps } from '../types';
import { useClipMounted, useLayoutPps } from '../windowStore';

const ACTIVATE = [{ name: 'activate' as const }];

/** Sits on the cut after `layer`. Render it after the clips of the row. Hidden while clips are moved. */
export const TransitionButton = memo(function TransitionButton(props: TransitionButtonProps) {
  const { layer } = props;
  const { window } = useHost();
  const end = layer.start + layer.duration;
  const mounted = useClipMounted(window, null, end, 0);
  const pps = useLayoutPps(window);
  if (!mounted || !cutButton(layer.duration * pps)) return null;
  return <Button {...props} layoutPps={pps} />;
});

function Button({ layer, height, onPress, top = 0, layoutPps }: TransitionButtonProps & { layoutPps: number }) {
  const theme = useTheme();
  const { refs } = useHost();
  const { pps, geometry, swallowTap } = refs;
  const { mode } = refs.drag;
  const { id, start, duration, trackId } = layer;

  const next = useProjectStore((s) =>
    Object.values(activeComp(s)?.layers ?? {}).find(
      (l) => l.trackId === trackId && Math.abs(l.start - start - duration) < 1e-3,
    ),
  );
  // It would lie on the trim handle of a selected clip that ends or starts at this cut.
  const covered = useEditorStore((s) => s.selectedLayerIds.some((other) => other === id || other === next?.id));

  const look = cutButton(Math.min(duration, next?.duration ?? duration) * layoutPps);
  const hit = look?.hit ?? 0;

  const press = useCallback(() => onPress(layer), [onPress, layer]);
  const tap = useMemo(
    () =>
      Gesture.Tap()
        .maxDuration(400)
        .onEnd((_e, success) => {
          'worklet';
          if (success && !swallowTap.value && mode.value === 'none') scheduleOnRN(press);
        }),
    [press, swallowTap, mode],
  );
  const onAccessibilityAction = useCallback(
    (e: AccessibilityActionEvent) => {
      if (e.nativeEvent.actionName === 'activate') press();
    },
    [press],
  );

  const style = useAnimatedStyle(() => {
    if (isInitialRun()) return { opacity: 1, transform: [{ translateX: (start + duration) * layoutPps - hit / 2 }] };
    const placed = geometry.value[id];
    const end = placed ? placed[0] + placed[1] : start + duration;
    return {
      opacity: mode.value === 'none' || mode.value === 'keyframe' ? 1 : 0,
      transform: [{ translateX: end * pps.value - hit / 2 }],
    };
  });

  if (covered || !look) return null;
  const size = look.face;
  const dot = size < 16;
  const active = layer.transition !== null;
  return (
    <GestureDetector gesture={tap}>
      <Animated.View
        style={[styles.hit, { top, height, width: hit }, style]}
        collapsable={false}
        accessible
        accessibilityRole="button"
        accessibilityLabel={active ? 'Edit transition' : 'Add transition'}
        accessibilityActions={ACTIVATE}
        onAccessibilityAction={onAccessibilityAction}
      >
        <View
          style={[
            styles.face,
            { width: size, height: size, borderRadius: size * (dot ? 0.5 : 0.27), backgroundColor: active ? theme.accent : '#FFFFFF' },
          ]}
        >
          {dot ? null : active ? <Icon name="transition" size={size * 0.7} color={theme.accentText} /> : <View style={styles.cut} />}
        </View>
      </Animated.View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  hit: { position: 'absolute', left: 0, alignItems: 'center', justifyContent: 'center', zIndex: 3 },
  face: { alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: 'rgba(0, 0, 0, 0.5)' },
  cut: { width: 2, height: '46%', borderRadius: 1, backgroundColor: '#1A1A1A' },
});
