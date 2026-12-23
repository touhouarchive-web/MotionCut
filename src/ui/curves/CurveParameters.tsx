import { memo } from 'react';
import { StyleSheet, View } from 'react-native';

import type { EaseMode, Easing } from '@/engine/types';

import type { SegmentedOption } from '../props';
import { Segmented } from '../Segmented';
import { Slider } from '../Slider';
import { tokens } from '../tokens';
import { Txt } from '../Txt';

const MODES: SegmentedOption<EaseMode>[] = [
  { value: 'in', label: 'In' },
  { value: 'out', label: 'Out' },
  { value: 'inOut', label: 'In & out' },
];

/** Easings without handles, whose shape is set with numbers. */
export type ShapedEasing = Extract<Easing, { type: 'elastic' | 'bounce' | 'steps' }>;

type Props = {
  easing: ShapedEasing;
  onChange: (easing: Easing) => void;
  onBegin?: () => void;
  onEnd?: (easing: Easing) => void;
  /** Only the sliders, in low rows. Default false. */
  dense?: boolean;
};

type Parameter = {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  reset: number;
  logarithmic?: boolean;
  format: (v: number) => string;
  apply: (v: number) => ShapedEasing;
};

/** On the docked graph, which is lighter than a panel. */
const ON_GRAPH = 'rgba(255, 255, 255, 0.75)';

const percent = (v: number) => `${Math.round(v * 100)}%`;

function parametersOf(e: ShapedEasing): Parameter[] {
  switch (e.type) {
    case 'elastic':
      return [
        { label: 'Strength', value: e.amplitude, min: 0, max: 2, step: 0.05, reset: 1, format: percent, apply: (amplitude) => ({ ...e, amplitude }) },
        { label: 'Wave length', value: e.period, min: 0.1, max: 1, step: 0.01, reset: 0.3, format: percent, apply: (period) => ({ ...e, period }) },
      ];
    case 'bounce':
      return [
        { label: 'Bounces', value: e.bounces, min: 1, max: 8, step: 1, reset: 3, format: String, apply: (bounces) => ({ ...e, bounces }) },
        { label: 'Bounce height', value: e.decay, min: 0.05, max: 0.9, step: 0.01, reset: 0.25, format: percent, apply: (decay) => ({ ...e, decay }) },
      ];
    case 'steps':
      return [
        { label: 'Steps', value: e.count, min: 2, max: 60, step: 1, reset: 8, logarithmic: true, format: String, apply: (count) => ({ ...e, count }) },
      ];
  }
}

export const CurveParameters = memo(function CurveParameters({ easing, onChange, onBegin, onEnd, dense = false }: Props) {
  const pickMode = (mode: EaseMode) => {
    if (easing.type === 'steps') return;
    const next = { ...easing, mode };
    onBegin?.();
    onChange(next);
    onEnd?.(next);
  };
  return (
    <View>
      {dense || easing.type === 'steps' ? null : (
        <Segmented options={MODES} value={easing.mode} onChange={pickMode} size="sm" accessibilityLabel="Direction" />
      )}
      {parametersOf(easing).map((p) => (
        <View key={p.label} style={dense ? styles.dense : styles.row}>
          {dense ? (
            <View pointerEvents="none" style={styles.caption}>
              <Txt size="xs" color={ON_GRAPH}>
                {p.label}
              </Txt>
              <Txt size="xs" tabular color={ON_GRAPH}>
                {p.format(p.value)}
              </Txt>
            </View>
          ) : (
            <Txt size="sm" dim numberOfLines={1} style={styles.label}>
              {p.label}
            </Txt>
          )}
          <View style={dense ? styles.lowered : styles.slider}>
            <Slider
              value={p.value}
              min={p.min}
              max={p.max}
              step={p.step}
              defaultValue={p.reset}
              logarithmic={p.logarithmic}
              format={dense ? undefined : p.format}
              trackColor={dense ? 'rgba(255, 255, 255, 0.28)' : undefined}
              onBegin={onBegin}
              onChange={(v) => onChange(p.apply(v))}
              onEnd={(v) => onEnd?.(p.apply(v))}
              accessibilityLabel={p.label}
            />
          </View>
        </View>
      ))}
    </View>
  );
});

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', minHeight: tokens.hit },
  // The caption sits above the track; the slider keeps its 40 dp touch area and reaches into the next row.
  dense: { height: 34, flexDirection: 'row', alignItems: 'flex-end', paddingHorizontal: 7 },
  caption: { position: 'absolute', left: 16, right: 16, top: 0, flexDirection: 'row', justifyContent: 'space-between' },
  label: { width: 84 },
  slider: { flex: 1 },
  lowered: { flex: 1, marginBottom: -8 },
});
