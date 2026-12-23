import { memo, useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { ScrollView } from 'react-native-gesture-handler';
import { useDerivedValue } from 'react-native-reanimated';

import type { Easing } from '@/engine/types';
import { usePlayback } from '@/media/PlaybackProvider';

import { IconButton } from '../IconButton';
import type { SegmentEasing } from '../props';
import type { Theme } from '../theme';
import { useTheme } from '../theme';
import { Txt } from '../Txt';
import { CurveEditor } from './CurveEditor';
import { CurveParameters } from './CurveParameters';
import { EasingThumb } from './EasingThumb';
import type { Family } from './families';
import {
  FAMILY_DEFAULT, FAMILY_PRESETS, familyLabel, familyOf, neighbourPreset, presetIndex,
} from './families';
import { NoSegment } from './NoSegment';

const TYPES: { id: Family; label: string; name: string; sample: Easing }[] = [
  { id: 'bezier', label: 'Bezier', name: 'Bezier curve', sample: { type: 'bezier', p: [0.65, 0, 0.35, 1] } },
  { id: 'spring', label: 'Bounce', name: 'Bounce and elastic', sample: { type: 'bounce', mode: 'out', bounces: 3, decay: 0.3 } },
  { id: 'steps', label: 'Steps', name: 'Steps', sample: { type: 'steps', count: 4 } },
];
const COLUMN = 54;
const ITEM = 44;

/** Graph, preset column and type column, side by side, filling the parent. */
export const DockedEasing = memo(function DockedEasing({ segment }: { segment: SegmentEasing }) {
  const theme = useTheme();
  const { time } = usePlayback();
  const { easing, startTime, endTime, begin, write, end, setEasing, locked } = segment;
  const [graphHeight, setGraphHeight] = useState(0);

  const playhead = useDerivedValue(() => {
    const x = (time.value - startTime) / (endTime - startTime);
    return x >= 0 && x <= 1 ? x : -1;
  });

  // Going back to a type finds the curve that was left there.
  const last = useRef<Record<Family, Easing>>({ ...FAMILY_DEFAULT });
  const family = easing ? familyOf(easing) : 'bezier';
  useEffect(() => {
    if (easing) last.current[familyOf(easing)] = easing;
  }, [easing]);
  const pickFamily = useCallback((next: Family) => setEasing(last.current[next]), [setEasing]);

  const idle = !easing || locked;
  return (
    <View style={styles.root} pointerEvents={locked ? 'none' : 'auto'}>
      <View style={[styles.graph, { backgroundColor: theme.graph }]}>
        {easing ? (
          <>
            <View style={styles.canvas} onLayout={(e) => setGraphHeight(e.nativeEvent.layout.height)}>
              {graphHeight > 0 ? (
                <CurveEditor
                  easing={easing}
                  height={graphHeight}
                  playhead={playhead}
                  onBegin={begin}
                  onChange={write}
                  onEnd={end}
                />
              ) : null}
            </View>
            {easing.type === 'elastic' || easing.type === 'bounce' || easing.type === 'steps' ? (
              <CurveParameters dense easing={easing} onBegin={begin} onChange={write} onEnd={end} />
            ) : null}
            <View style={styles.bar}>
              <IconButton
                icon="lucide:chevron-left"
                size={20}
                accessibilityLabel="Previous curve"
                onPress={() => setEasing(neighbourPreset(easing, -1))}
              />
              <Txt size="sm" align="center" numberOfLines={1} color="rgba(255, 255, 255, 0.75)" style={styles.name}>
                {familyLabel(easing)}
              </Txt>
              <IconButton
                icon="lucide:chevron-right"
                size={20}
                accessibilityLabel="Next curve"
                onPress={() => setEasing(neighbourPreset(easing, 1))}
              />
            </View>
          </>
        ) : (
          <ScrollView contentContainerStyle={styles.gap} showsVerticalScrollIndicator={false}>
            <NoSegment compact segment={segment} />
          </ScrollView>
        )}
      </View>
      <PresetColumn family={family} easing={easing} idle={idle} theme={theme} onPick={setEasing} />
      <View style={[styles.types, { backgroundColor: theme.surface2 }]}>
        {TYPES.map((type) => {
          const active = easing !== null && type.id === family;
          const color = active ? theme.accent : theme.textDim;
          return (
            <Pressable
              key={type.id}
              testID={`curve-type-${type.id}`}
              disabled={idle}
              onPress={() => {
                if (!active) pickFamily(type.id);
              }}
              accessibilityRole="tab"
              accessibilityLabel={type.name}
              accessibilityState={{ selected: active, disabled: idle }}
              style={[styles.type, active && { backgroundColor: theme.bg }, idle && styles.idle]}
            >
              <EasingThumb easing={type.sample} width={30} height={24} color={color} />
              <Txt size="xs" color={color} numberOfLines={1}>
                {type.label}
              </Txt>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
});

type ColumnProps = {
  family: Family;
  easing: Easing | null;
  idle: boolean;
  theme: Theme;
  onPick: (easing: Easing) => void;
};

function PresetColumn({ family, easing, idle, theme, onPick }: ColumnProps) {
  const list = useRef<ScrollView>(null);
  const selected = easing ? presetIndex(easing) : -1;
  // Keeps the current preset in view when it is reached with the arrows.
  useEffect(() => {
    if (selected >= 0) list.current?.scrollTo({ y: selected < 4 ? 0 : (selected - 1.5) * ITEM, animated: true });
  }, [selected, family]);

  return (
    <ScrollView
      ref={list}
      showsVerticalScrollIndicator={false}
      style={[styles.presets, { backgroundColor: theme.line }]}
    >
      {FAMILY_PRESETS[family].map((preset, i) => {
        const active = i === selected;
        return (
          <Pressable
            key={preset.id}
            testID={`curve-${preset.id}`}
            disabled={idle}
            onPress={() => onPick(preset.easing)}
            accessibilityRole="button"
            accessibilityLabel={`${preset.label} curve`}
            accessibilityState={{ selected: active, disabled: idle }}
            style={({ pressed }) => [styles.preset, pressed && styles.pressed, idle && styles.idle]}
          >
            <EasingThumb easing={preset.easing} width={32} height={26} color={active ? theme.accent : theme.text} />
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, flexDirection: 'row' },
  graph: { flex: 1, minWidth: 0 },
  canvas: { flex: 1 },
  bar: { height: 34, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  name: { flex: 1 },
  gap: { flexGrow: 1, justifyContent: 'center' },
  presets: { flexGrow: 0, flexShrink: 0, width: COLUMN },
  preset: { height: ITEM, alignItems: 'center', justifyContent: 'center' },
  types: { width: COLUMN + 6, paddingHorizontal: 4, paddingVertical: 4, gap: 2 },
  type: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 2, borderRadius: 8 },
  idle: { opacity: 0.35 },
  pressed: { opacity: 0.6 },
});
