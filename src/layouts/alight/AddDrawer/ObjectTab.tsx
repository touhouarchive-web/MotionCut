import { useMemo } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import type { LayerType } from '@/engine/types';
import { useEditorStore } from '@/engine/useEditorStore';
import { useProjectStore } from '@/engine/useProjectStore';
import { usePlayback } from '@/media/PlaybackProvider';
import { haptics, Icon, toast, Txt, useTheme } from '@/ui';

import { useGuarded } from '../common/useGuarded';
import { shoot, type Shot } from '../Pictures/scene';
import { type PlacedShot, ShotGrid } from '../Pictures/ShotGrid';
import { useAlightUi } from '../state/alightUi';
import type { TabProps } from './AddDrawer';
import { buildElement, ELEMENTS, insertElement } from './elements';

const COLUMNS = 4;
const GAP = 8;
const LABEL = 20;

type ObjectType = Extract<LayerType, 'null' | 'camera' | 'adjustment'>;
type ObjectChoice = { type: ObjectType; label: string; icon: string; hint: string };
const OBJECTS: ObjectChoice[] = [
  { type: 'null', label: 'Null', icon: 'lucide:crosshair', hint: 'An invisible handle that moves other layers' },
  { type: 'camera', label: 'Camera', icon: 'lucide:camera', hint: 'Pan, zoom and tilt over all layers in 3D' },
  { type: 'adjustment', label: 'Adjustment', icon: 'lucide:sliders-horizontal', hint: 'Effects for everything below it' },
];

const SIDE = 1080;
/** Moment (share of its length), zoom and shift that fill the tile. */
type CloseUp = [at: number, scale: number, y: number];
const NORMAL: CloseUp = [0.5, 1.5, 0];
const CLOSE_UP: Record<string, CloseUp> = {
  lowerThird: [0.5, 1.35, -335],
  countdown: [0.5, 2.2, 0],
  burst: [0.3, 1.7, 0],
  arrow: [0.5, 1.7, 0],
  progress: [0.5, 1.2, 0],
  viewfinder: [0.5, 0.92, 0],
};
let shots: Shot[] | null = null;
/** Each element at a moment that shows it best. */
const elementShots = () =>
  (shots ??= ELEMENTS.map((element) =>
    shoot(
      { width: SIDE, height: SIDE, background: '#343A54' },
      (group) => {
        const [, scale, y] = CLOSE_UP[element.id] ?? NORMAL;
        const all = group(buildElement(element, { width: SIDE, height: SIDE }, 30));
        all.transform.scaleX.value = all.transform.scaleY.value = scale;
        all.transform.y.value = y * scale;
        return [all];
      },
      element.duration * (CLOSE_UP[element.id] ?? NORMAL)[0],
    ),
  ));

/** Helpers without a picture of their own, then animated elements made of ordinary layers. */
export function ObjectTab({ width }: TabProps) {
  const theme = useTheme();
  const { getTime, seek, play } = usePlayback();
  const { closeAdd, openSection } = useAlightUi.getState();
  const cell = (width - GAP) / COLUMNS;
  const side = Math.round(cell - GAP);
  const pitch = side + LABEL + 4;
  const place = (i: number) => ({ x: GAP + (i % COLUMNS) * cell, y: GAP + Math.floor(i / COLUMNS) * pitch });
  const placed = useMemo<PlacedShot[]>(
    () => elementShots().map((shot, i) => ({ shot, ...place(i + OBJECTS.length), width: side, height: side })),
    // `place` only depends on the width.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [side],
  );

  const addObject = useGuarded(({ type, label }: ObjectChoice) => {
    if (!useProjectStore.getState().addSpecialLayer(type, { start: getTime() })) {
      toast(`The ${label.toLowerCase()} could not be added here`, { kind: 'error' });
      return;
    }
    closeAdd();
    haptics.tick();
    if (type === 'adjustment') openSection('effects');
    if (type === 'null') toast('Make it the parent of other layers to move them together');
    if (type === 'camera') toast('The camera moves the view. Give layers a depth to see them shift.');
  });
  const addElement = useGuarded((id: string) => {
    const time = getTime();
    const group = insertElement(id, time);
    if (!group) {
      toast('The element could not be added', { kind: 'error' });
      return;
    }
    useEditorStore.getState().select(group);
    closeAdd();
    haptics.success();
    seek(time);
    play();
  });

  const count = OBJECTS.length + ELEMENTS.length;
  const height = GAP + Math.ceil(count / COLUMNS) * pitch;
  const tile = (i: number, key: string, label: string, hint: string, onPress: () => void, icon?: string) => {
    const { x, y } = place(i);
    return (
      <Pressable
        key={key}
        onPress={onPress}
        style={({ pressed }) => [styles.tile, { left: x, top: y, width: side, height: side + LABEL }, pressed && styles.pressed]}
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityHint={hint}
        testID={key}
      >
        <View style={[styles.face, { height: side }, icon !== undefined && { backgroundColor: theme.raised }]}>
          {icon ? <Icon name={icon} size={26} color={theme.text} /> : null}
        </View>
        <Txt size="xs" align="center" numberOfLines={1} color={theme.textDim} style={styles.label}>
          {label}
        </Txt>
      </Pressable>
    );
  };
  return (
    <ScrollView showsVerticalScrollIndicator={false}>
      <View style={{ width, height }}>
        <ShotGrid shots={placed} width={width} height={height} gradual />
        {OBJECTS.map((o, i) => tile(i, `alight-object-${o.type}`, o.label, o.hint, () => addObject.run(o), o.icon))}
        {ELEMENTS.map((e, i) => tile(i + OBJECTS.length, `alight-element-${e.id}`, e.label, e.hint, () => addElement.run(e.id)))}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  tile: { position: 'absolute' },
  face: { borderRadius: 5, alignItems: 'center', justifyContent: 'center' },
  label: { marginTop: 4 },
  pressed: { opacity: 0.6 },
});
