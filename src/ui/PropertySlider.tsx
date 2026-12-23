import { memo, useCallback, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useDerivedValue } from 'react-native-reanimated';
import { scheduleOnUI } from 'react-native-worklets';

import { sampleNumber } from '@/engine/interpolation';
import { usePlayback } from '@/media/PlaybackProvider';

import { decimalsFor, formatValue } from './format';
import { promptNumber } from './hosts/promptNumber';
import { KeyframeButton } from './KeyframeButton';
import { useAnimatable, useAnimatables, useLayerTiming } from './layerSelect';
import type { TransformValues } from './overrides';
import { releaseOverrides, transformKeyOf, writeOverrides } from './overrides';
import type { PropertySliderProps } from './props';
import { Slider } from './Slider';
import { linkedValue } from './sliderMath';
import { useTheme } from './theme';
import { tokens } from './tokens';
import { Txt } from './Txt';
import { useThrottledValue } from './usePlayhead';
import { usePropertyWriter } from './usePropertyWriter';

const NO_PATHS: string[] = [];

/** One animatable number at the playhead. */
export const PropertySlider = memo(function PropertySlider(props: PropertySliderProps) {
  const anim = useAnimatable(props.layerId, props.path);
  if (!anim || typeof anim.value !== 'number') return null;
  return <Row {...props} />;
});

function Row({
  layerId,
  path,
  label,
  min,
  max,
  step = 1,
  unit = '',
  defaultValue,
  displayScale = 1,
  bipolar = false,
  linkedPaths = NO_PATHS,
  keyframes = true,
  allowBeyondRange = false,
  stacked = false,
  onEditCurve,
  disabled = false,
  testID,
}: PropertySliderProps) {
  const theme = useTheme();
  const { time, overrides, drawTick, scene, activeCompId, getTime } = usePlayback();
  const [anim] = useAnimatables(layerId, [path]);
  const linked = useAnimatables(layerId, linkedPaths);
  const { start, locked } = useLayerTiming(layerId);
  const writer = usePropertyWriter(layerId, path, linkedPaths);

  const key = transformKeyOf(path);
  const linkedKey = linkedPaths.join();
  const linkedKeys = linkedPaths.map(transformKeyOf);
  /** Every written property can be previewed on the UI thread. */
  const onUI = key !== null && linkedKeys.every((k) => k !== null);

  const live = useDerivedValue(() => {
    const held = key !== null ? overrides.value[layerId]?.[key] : undefined;
    if (held !== undefined) return held;
    return anim ? sampleNumber(anim, time.value - start) : 0;
  });
  const [shown, setShown] = useState(() => (anim ? sampleNumber(anim, getTime() - start) : 0));
  useThrottledValue(live, setShown);

  const preview = useCallback(
    (value: number) => {
      'worklet';
      if (key === null || !anim) return;
      const local = time.value - start;
      const from = sampleNumber(anim, local);
      const values: TransformValues = { [key]: value };
      for (let i = 0; i < linkedKeys.length; i++) {
        const k = linkedKeys[i];
        const other = linked[i];
        if (k && other) values[k] = linkedValue(from, sampleNumber(other, local), value);
      }
      writeOverrides(overrides, drawTick, layerId, values);
    },
    // `linkedKeys` is rebuilt every render but only changes with linkedPaths.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [anim, linked, key, linkedKey, start, layerId, time, overrides, drawTick],
  );

  const paths = useMemo(() => (linkedKey === '' ? [path] : [path, ...linkedKey.split(',')]), [path, linkedKey]);

  const lastWritten = useRef<number | null>(null);
  const onChange = useCallback(
    (value: number) => {
      if (!onUI) writer.write(value);
      else lastWritten.current = value;
    },
    [onUI, writer],
  );
  const onEnd = useCallback(
    (value: number) => {
      if (onUI && lastWritten.current !== null) {
        const written = writer.write(value);
        const values: TransformValues = {};
        for (const [p, v] of Object.entries(written)) {
          const k = transformKeyOf(p);
          if (k && typeof v === 'number') values[k] = v;
        }
        scheduleOnUI(releaseOverrides, { overrides, drawTick, scene, activeCompId, time }, layerId, values);
      }
      lastWritten.current = null;
      writer.end();
      setShown(value);
    },
    [onUI, writer, overrides, drawTick, scene, activeCompId, time, layerId],
  );

  const decimals = decimalsFor(step, displayScale);
  const text = formatValue(shown, { displayScale, unit, decimals });
  const blocked = disabled || locked;

  const typeValue = async () => {
    const next = await promptNumber({
      title: label,
      value: shown,
      min: allowBeyondRange ? undefined : min,
      max: allowBeyondRange ? undefined : max,
      unit,
      displayScale,
      decimals,
    });
    if (next === null) return;
    writer.commit(next);
    setShown(next);
  };

  return (
    <View style={[styles.row, stacked && styles.stacked]} testID={testID}>
      <View style={stacked ? styles.above : styles.beside}>
        <Txt size="sm" dim numberOfLines={stacked ? 1 : 2} style={stacked ? styles.labelAbove : styles.label}>
          {label}
        </Txt>
        <Slider
          value={shown}
          liveValue={live}
          min={min}
          max={max}
          step={step}
          defaultValue={defaultValue}
          bipolar={bipolar}
          disabled={blocked}
          onBegin={writer.begin}
          onChange={onChange}
          onChangeUI={onUI ? preview : undefined}
          onEnd={onEnd}
          accessibilityLabel={label}
        />
      </View>
      <Pressable
        onPress={() => void typeValue()}
        disabled={blocked}
        accessibilityRole="button"
        accessibilityLabel={`${label}, ${text}`}
        accessibilityHint="Type an exact value"
        style={({ pressed }) => [
          styles.value,
          stacked && styles.valueLow,
          { backgroundColor: pressed ? theme.raisedHi : theme.raised, borderRadius: Math.min(theme.radius, 8) },
          blocked && styles.blocked,
        ]}
        hitSlop={VALUE_SLOP}
      >
        <Txt size="sm" tabular align="center" numberOfLines={1}>
          {text}
        </Txt>
      </Pressable>
      {keyframes ? (
        <KeyframeButton
          layerId={layerId}
          paths={paths}
          disabled={disabled}
          onEditCurve={onEditCurve}
        />
      ) : (
        <View style={styles.noKeyframe} />
      )}
    </View>
  );
}

const VALUE_SLOP = { top: 7, bottom: 7 };

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', minHeight: tokens.hit },
  label: { width: 72, paddingRight: 6 },
  /** The number and the diamond stay level with the track. */
  stacked: { alignItems: 'flex-end' },
  above: { flex: 1, minWidth: 0 },
  beside: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center' },
  labelAbove: { height: 15, lineHeight: 15, marginBottom: -8, paddingLeft: 9 },
  valueLow: { marginBottom: (tokens.hit - 26) / 2 },
  value: { width: 52, height: 26, alignItems: 'center', justifyContent: 'center', marginLeft: 2 },
  blocked: { opacity: 0.4 },
  noKeyframe: { width: tokens.space.sm },
});
