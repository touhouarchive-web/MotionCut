import { memo, useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useDerivedValue } from 'react-native-reanimated';

import { sampleColor } from '@/engine/interpolation';
import type { Animatable } from '@/engine/types';
import { usePlayback } from '@/media/PlaybackProvider';

import { closeColorPicker, openColorPicker } from '../hosts/colorPicker';
import { KeyframeButton } from '../KeyframeButton';
import { useAnimatable, useLayerTiming } from '../layerSelect';
import type { ColorPropertyProps } from '../props';
import { tokens } from '../tokens';
import { Txt } from '../Txt';
import { useThrottledValue } from '../usePlayhead';
import { usePropertyWriter } from '../usePropertyWriter';
import { ColorSwatch } from './ColorSwatch';

/** An animatable colour at the playhead: swatch, picker and keyframe button. */
export const ColorProperty = memo(function ColorProperty(props: ColorPropertyProps) {
  const anim = useAnimatable(props.layerId, props.path);
  if (!anim || typeof anim.value !== 'string') return null;
  // A picker must not stay bound to the layer it was opened for.
  return <Row key={`${props.layerId}/${props.path}`} {...props} anim={anim} />;
});

function Row({
  layerId,
  path,
  label,
  alpha = false,
  keyframes = true,
  onPickFromCanvas,
  onEditCurve,
  disabled = false,
  testID,
  anim,
}: ColorPropertyProps & { anim: Animatable<string> }) {
  const { time, getTime } = usePlayback();
  const { start, locked } = useLayerTiming(layerId);
  const writer = usePropertyWriter(layerId, path);
  const blocked = disabled || locked;

  const live = useDerivedValue(() => sampleColor(anim, time.value - start));
  const [shown, setShown] = useState(() => sampleColor(anim, getTime() - start));
  useThrottledValue(live, setShown);

  const pickerId = useRef<number | undefined>(undefined);
  useEffect(
    () => () => {
      if (pickerId.current !== undefined) closeColorPicker(pickerId.current);
    },
    [],
  );
  const open = () => {
    pickerId.current = openColorPicker({
      title: label,
      value: shown,
      alpha,
      onBegin: writer.begin,
      onChange: writer.write,
      onEnd: writer.end,
      onPickFromCanvas,
      onClose: () => {
        pickerId.current = undefined;
      },
    });
  };

  return (
    <View style={styles.row} testID={testID}>
      <Pressable
        onPress={open}
        disabled={blocked}
        accessibilityRole="button"
        accessibilityLabel={`${label}, ${shown}`}
        accessibilityHint="Opens the colour picker"
        accessibilityState={{ disabled: blocked }}
        style={[styles.press, blocked && styles.disabled]}
      >
        <Txt size="sm" dim style={styles.label} numberOfLines={2}>
          {label}
        </Txt>
        <View pointerEvents="none" style={styles.value}>
          <Txt size="sm" dim tabular>
            {shown.toUpperCase()}
          </Txt>
          <ColorSwatch color={shown} />
        </View>
      </Pressable>
      {keyframes ? (
        <KeyframeButton layerId={layerId} paths={[path]} disabled={disabled} onEditCurve={onEditCurve} />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', minHeight: tokens.hit },
  press: { flex: 1, flexDirection: 'row', alignItems: 'center', minHeight: tokens.hit },
  label: { flex: 1 },
  value: { flexDirection: 'row', alignItems: 'center', gap: tokens.space.sm },
  disabled: { opacity: 0.4 },
});
