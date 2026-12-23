import { memo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useDerivedValue } from 'react-native-reanimated';

import { transformAt } from '@/engine/evaluate';
import type { Layer, TransformKey } from '@/engine/types';
import { useProjectStore } from '@/engine/useProjectStore';
import { usePlayback } from '@/media/PlaybackProvider';
import { parseNumber, promptText, toast, tokens, Txt, useTheme } from '@/ui';
import { LiveText } from '@/ui/timeline/LiveText';
import { isInitialRun } from '@/ui/timeline/refs';

import { isLocked, moveAnchor } from '../common/actions';
import { getLayer, useCompSize } from '../common/project';
import { fromShown, type PadBox, type PadDef, type PadGroup, shownText, toShown, unitOf } from './padModes';

type Props = {
  layer: Layer;
  def: PadDef;
  /** The group that a swipe changes; its numbers have the accent colour. */
  active: PadGroup;
  onActivate: (group: PadGroup) => void;
  linked: boolean;
};

const BOX = '#333750';
const BOX_HEIGHT = 25;

/** The numbers over the pad. They follow the playhead and the finger; a tap types one. */
export const ValueBoxes = memo(function ValueBoxes({ layer, def, active, onActivate, linked }: Props) {
  return (
    <View style={styles.row} pointerEvents="box-none">
      {def.groups.map((boxes, index) => (
        <View key={`${def.id}:${index}`} style={styles.group}>
          <View style={styles.back} />
          {boxes.map((box) => (
            <ValueBox key={box.key} layer={layer} box={box} active={index === active} linked={linked} onActivate={() => onActivate(index as PadGroup)} />
          ))}
        </View>
      ))}
    </View>
  );
});

type BoxProps = { layer: Layer; box: PadBox; active: boolean; linked: boolean; onActivate: () => void };

function ValueBox({ layer, box, active, linked, onActivate }: BoxProps) {
  const theme = useTheme();
  const { time, overrides, getTime } = usePlayback();
  const canvas = useCompSize();
  const { key, label, name } = box;
  const read = (at: number) => shownText(toShown(key, transformAt(layer, at - layer.start, null)[key], canvas));
  const [first] = useState(() => read(getTime()));
  const text = useDerivedValue(() => {
    if (isInitialRun()) return first;
    return shownText(toShown(key, transformAt(layer, time.value - layer.start, overrides.value)[key], canvas));
  });

  const type = async () => {
    if (isLocked(layer)) {
      toast('Unlock the layer first');
      return;
    }
    const answer = await promptText({
      title: name,
      initialValue: read(getTime()),
      message: unitOf(key) === 'px' ? 'In pixels' : unitOf(key) === '%' ? 'In percent' : 'In degrees',
      keyboardType: 'numbers-and-punctuation',
      selectAll: true,
      confirmLabel: 'Set',
    });
    const shown = answer === null ? null : parseNumber(answer);
    const now = getLayer(layer.id);
    if (shown === null || !now) {
      if (answer !== null && shown === null) toast('That isn’t a number');
      return;
    }
    const at = getTime();
    const value = fromShown(key, shown, canvas);
    if (key === 'anchorX' || key === 'anchorY') {
      const old = transformAt(now, at - now.start, null);
      moveAnchor(layer.id, key === 'anchorX' ? value : old.anchorX, key === 'anchorY' ? value : old.anchorY, at);
      return;
    }
    const values: Record<string, number> = { [`transform.${key}`]: value };
    if (linked && (key === 'scaleX' || key === 'scaleY')) {
      const other: TransformKey = key === 'scaleX' ? 'scaleY' : 'scaleX';
      const old = transformAt(now, at - now.start, null);
      values[`transform.${other}`] = old[key] === 0 ? value : (old[other] / old[key]) * value;
    }
    useProjectStore.getState().setProperties(layer.id, values, at);
  };

  return (
    <Pressable
      onPress={() => (active ? void type() : onActivate())}
      onLongPress={() => void type()}
      style={({ pressed }) => [styles.cell, pressed && styles.pressed]}
      accessibilityRole="button"
      accessibilityLabel={name}
      accessibilityHint={active ? 'Type a value' : 'Swipe on the pad to change it'}
      testID={`alight-value-${key}`}
    >
      <View style={styles.box}>
        <LiveText text={text} initial={first} style={[styles.number, { color: active ? theme.accent : theme.text }]} />
      </View>
      <Txt size="xs" color={theme.textDim} align="center" style={styles.label}>
        {label}
      </Txt>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: 7 },
  group: { flexDirection: 'row' },
  back: { position: 'absolute', left: 0, right: 0, top: 0, height: BOX_HEIGHT, borderRadius: 5, backgroundColor: BOX },
  cell: { width: 62, minHeight: tokens.hit },
  pressed: { opacity: 0.6 },
  box: { height: BOX_HEIGHT, alignItems: 'center', justifyContent: 'center' },
  number: { width: 60, height: 18, fontSize: 12, textAlign: 'center' },
  label: { marginTop: 1, fontSize: 9.5, lineHeight: 13 },
});
