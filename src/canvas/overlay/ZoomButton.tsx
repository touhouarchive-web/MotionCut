import { memo, useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { useSharedValue, withTiming } from 'react-native-reanimated';

import { Icon, tokens } from '@/ui';

import { currentFrame } from './frame';
import type { OverlayModel } from './model';
import { clampWorkspace, FIT_VIEW, pinchWorkspace, type WorkspaceView } from './viewportMath';

/** dp of drag that double the zoom. */
const DOUBLING = 70;

/**
 * Two fingers transform the selected layer, so the workspace gets its own
 * control: drag up or right to zoom in, down or left to zoom out, tap to fit.
 */
export const ZoomButton = memo(function ZoomButton({ m }: { m: OverlayModel }) {
  const base = useSharedValue<WorkspaceView>(FIT_VIEW);
  const gesture = useMemo(() => {
    const drag = Gesture.Pan()
      .minDistance(4)
      .hitSlop(tokens.space.sm)
      .onStart(() => {
        'worklet';
        base.value = m.workspace.value;
      })
      .onUpdate((e) => {
        'worklet';
        const f = currentFrame(m);
        if (f === null) return;
        const view = m.view.value;
        const middle = { x: view.width / 2, y: view.height / 2 };
        const factor = Math.pow(2, (e.translationX - e.translationY) / DOUBLING);
        m.workspace.value = clampWorkspace(pinchWorkspace(base.value, view, middle, middle, factor), view, f.comp);
      });
    const fit = Gesture.Tap()
      .hitSlop(tokens.space.sm)
      .onEnd((_e, success) => {
        'worklet';
        if (success) m.workspace.value = withTiming(FIT_VIEW, { duration: 180 }) as unknown as WorkspaceView;
      });
    return Gesture.Exclusive(drag, fit);
  }, [m, base]);

  return (
    <GestureDetector gesture={gesture}>
      <View
        style={styles.button}
        accessible
        accessibilityRole="button"
        accessibilityLabel="Zoom the canvas"
        accessibilityHint="Drag to zoom, tap to fit"
        testID="canvas-zoom"
      >
        <Icon name="lucide:zoom-in" size={18} color="#FFFFFF" />
      </View>
    </GestureDetector>
  );
});

const styles = StyleSheet.create({
  button: {
    position: 'absolute',
    left: tokens.space.lg,
    top: tokens.space.lg,
    width: 28,
    height: 28,
    borderRadius: tokens.radius.xs,
    alignItems: 'center',
    justifyContent: 'center',
    // Also keeps its touches from reaching the canvas underneath.
    backgroundColor: '#282D40',
  },
});
