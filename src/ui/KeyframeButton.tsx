import { memo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useDerivedValue } from 'react-native-reanimated';

import type { AnyAnimatable } from '@/engine/propertyPath';
import { findKeyframeAt } from '@/engine/propertyPath';
import { useProjectStore } from '@/engine/useProjectStore';
import { usePlayback } from '@/media/PlaybackProvider';

import { haptics } from './haptics';
import { showMenu } from './hosts/showMenu';
import { neighbourKeyframes } from './keyframeTimes';
import { useAnimatables, useLayerTiming } from './layerSelect';
import type { KeyframeButtonProps } from './props';
import { useTheme } from './theme';
import { tokens } from './tokens';
import { useThrottledValue } from './usePlayhead';

const OUTSIDE = 0;
const EMPTY = 1;
const HERE = 2;

function playheadState(anims: AnyAnimatable[], local: number, duration: number, fps: number): number {
  'worklet';
  for (let i = 0; i < anims.length; i++) {
    const a = anims[i];
    if (a && findKeyframeAt(a, local, fps) < 0) {
      const slack = 0.5 / fps;
      return local < -slack || local > duration + slack ? OUTSIDE : EMPTY;
    }
  }
  return anims.length > 0 ? HERE : OUTSIDE;
}

export const KeyframeButton = memo(function KeyframeButton({
  layerId,
  paths,
  size = 12,
  disabled = false,
  onEditCurve,
  testID,
}: KeyframeButtonProps) {
  const theme = useTheme();
  const { time, getTime, seek } = usePlayback();
  const anims = useAnimatables(layerId, paths);
  const { start, duration, fps, locked } = useLayerTiming(layerId);

  const live = useDerivedValue(() => playheadState(anims, time.value - start, duration, fps));
  const [state, setState] = useState(() => playheadState(anims, getTime() - start, duration, fps));
  useThrottledValue(live, setState, 80);

  const animated = anims.some((a) => a.keyframes.length > 0);
  const here = state === HERE;
  const blocked = disabled || locked || anims.length === 0;
  // Removing or stepping away stays possible when the playhead is past the clip.
  const canToggle = !blocked && (state !== OUTSIDE || here);

  const toggle = () => {
    haptics.impact();
    useProjectStore.getState().toggleKeyframe(layerId, paths, getTime());
  };

  const openMenu = () => {
    haptics.impact();
    const { previous, next } = neighbourKeyframes(anims, start, getTime(), fps);
    showMenu({
      title: 'Keyframes',
      items: [
        {
          id: 'toggle',
          icon: here ? 'lucide:diamond-minus' : 'lucide:diamond-plus',
          label: here ? 'Remove keyframe here' : 'Add keyframe here',
          disabled: !canToggle,
          onPress: toggle,
        },
        {
          id: 'previous',
          icon: 'lucide:chevron-first',
          label: 'Previous keyframe',
          disabled: previous === null,
          onPress: () => previous !== null && seek(previous),
        },
        {
          id: 'next',
          icon: 'lucide:chevron-last',
          label: 'Next keyframe',
          disabled: next === null,
          onPress: () => next !== null && seek(next),
        },
        ...(onEditCurve
          ? [{ id: 'curve', icon: 'lucide:spline', label: 'Edit curve', disabled: !animated, onPress: onEditCurve }]
          : []),
        {
          id: 'clear',
          icon: 'lucide:trash-2',
          label: 'Clear all keyframes',
          destructive: true,
          disabled: !animated || locked,
          onPress: () => useProjectStore.getState().clearKeyframes(layerId, paths),
        },
      ],
    });
  };

  const color = here ? theme.keyframe : animated ? theme.accent : theme.textDim;
  return (
    <Pressable
      testID={testID}
      onPress={canToggle ? toggle : openMenu}
      onLongPress={openMenu}
      disabled={blocked}
      accessibilityRole="button"
      accessibilityLabel={here ? 'Remove keyframe' : 'Add keyframe'}
      accessibilityHint="Long-press for more"
      accessibilityState={{ selected: here, disabled: blocked }}
      style={({ pressed }) => [styles.root, (blocked || state === OUTSIDE) && styles.faint, pressed && styles.pressed]}
    >
      <View
        style={[
          styles.diamond,
          {
            width: size,
            height: size,
            borderColor: color,
            backgroundColor: here ? color : animated ? theme.accentSoft : 'transparent',
          },
        ]}
      />
    </Pressable>
  );
});

const styles = StyleSheet.create({
  root: { width: tokens.hit, height: tokens.hit, alignItems: 'center', justifyContent: 'center' },
  diamond: { borderWidth: 1.6, borderRadius: 2, transform: [{ rotate: '45deg' }] },
  faint: { opacity: 0.45 },
  pressed: { opacity: 0.6 },
});
