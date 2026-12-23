import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { layerSize } from '@/engine/timelineOps';
import { activeComp } from '@/engine/selectors';
import type { Layer } from '@/engine/types';
import { useProjectStore } from '@/engine/useProjectStore';
import { usePlayback } from '@/media/PlaybackProvider';
import { Icon, IconButton, useTheme } from '@/ui';
import { useShallow } from 'zustand/react/shallow';

import { changeValue, moveAnchor } from '../common/actions';
import { useLayer } from '../common/project';
import { useRailTarget } from '../Dock/rail';
import { RAIL_WIDTH } from '../screen';
import { CAMERA_MODES, modePaths, PAD_MODES, type PadDef, type PadGroup, type PadMode } from './padModes';
import { TransformPad } from './TransformPad';
import type { SectionProps } from './types';
import { ValueBoxes } from './ValueBoxes';

/** Move & Transform: value boxes over a swipe pad, the modes on the right rail. */
export function TransformSection({ layerId }: SectionProps) {
  const layer = useLayer(layerId);
  const [mode, setMode] = useState<PadMode>('move');
  const [group, setGroup] = useState<PadGroup>(0);
  const [linked, setLinked] = useState(true);
  const modes = layer?.type === 'camera' ? CAMERA_MODES : PAD_MODES;
  const def = modes.find((m) => m.id === mode) ?? modes[0]!;
  const active: PadGroup = group < def.groups.length ? group : 0;
  useRailTarget({
    paths: modePaths(def),
    title: def.title,
    reset: Object.fromEntries(Object.entries(def.rest).map(([key, value]) => [`transform.${key}`, value])),
  });
  if (!layer) return null;
  return (
    <View style={styles.root}>
      <View style={styles.middle}>
        <TransformPad layer={layer} def={def} group={active} linked={linked}>
          <Extras layer={layer} def={def} group={active} linked={linked} onLink={() => setLinked(!linked)} />
        </TransformPad>
        <View style={styles.boxes} pointerEvents="box-none">
          <ValueBoxes layer={layer} def={def} active={active} onActivate={setGroup} linked={linked} />
        </View>
      </View>
      <ModeRail
        modes={modes}
        mode={def.id}
        onPick={(next) => {
          setMode(next);
          setGroup(0);
        }}
      />
    </View>
  );
}

function ModeRail({ modes, mode, onPick }: { modes: PadDef[]; mode: PadMode; onPick: (mode: PadMode) => void }) {
  const theme = useTheme();
  return (
    <View style={[styles.rail, { backgroundColor: theme.surface2 }]} accessibilityRole="tablist">
      {modes.map((item) => {
        const active = item.id === mode;
        return (
          <Pressable
            key={item.id}
            onPress={() => onPick(item.id)}
            style={[styles.mode, active && { backgroundColor: theme.bg }]}
            accessibilityRole="tab"
            accessibilityLabel={item.title}
            accessibilityState={{ selected: active }}
            testID={`alight-pad-${item.id}`}
          >
            {item.icon === null ? <SkewMark color={active ? theme.accent : theme.text} /> : <Icon name={item.icon} size={23} color={active ? theme.accent : theme.text} />}
          </Pressable>
        );
      })}
    </View>
  );
}

/** The icon font has no slanted box. */
function SkewMark({ color }: { color: string }) {
  return (
    <View style={styles.skewBox}>
      <View style={[styles.skewDots, { borderColor: color }]} />
      <View style={[styles.skewed, { borderColor: color }]} />
    </View>
  );
}

type ExtrasProps = { layer: Layer; def: PadDef; group: PadGroup; linked: boolean; onLink: () => void };

/** Small buttons in the lower corners of the pad: quick steps that a swipe can't hit exactly. */
function Extras({ layer, def, group, linked, onLink }: ExtrasProps) {
  const { getTime } = usePlayback();
  const change = (path: string, by: (v: number) => number) => changeValue(layer.id, path, by, getTime());
  if (def.id === 'scale') {
    return (
      <View style={styles.extras}>
        <IconButton icon="lucide:flip-horizontal-2" size={20} onPress={() => change('transform.scaleX', (v) => -v)} accessibilityLabel="Flip sideways" />
        <IconButton icon={linked ? 'lucide:link-2' : 'lucide:link-2-off'} size={20} active={linked} onPress={onLink} accessibilityLabel={linked ? 'Change width and height separately' : 'Keep the proportions'} testID="alight-scale-link" />
        <IconButton icon="lucide:flip-vertical-2" size={20} onPress={() => change('transform.scaleY', (v) => -v)} accessibilityLabel="Flip upside down" />
      </View>
    );
  }
  // The dial has the middle, so its buttons stand in the corners.
  if (def.id === 'rotate' && group === 0) {
    return (
      <View style={[styles.extras, styles.corners]}>
        <IconButton icon="lucide:rotate-ccw" size={20} onPress={() => change('transform.rotation', (v) => v - 90)} accessibilityLabel="Turn 90 degrees left" />
        <IconButton icon="lucide:rotate-cw" size={20} onPress={() => change('transform.rotation', (v) => v + 90)} accessibilityLabel="Turn 90 degrees right" />
      </View>
    );
  }
  if (def.id === 'pivot') return <PivotGrid layer={layer} />;
  return null;
}

const NO_SIZE = { width: 0, height: 0 };
const SPOTS = [-0.5, 0, 0.5];
const COLUMNS = ['left', 'centre', 'right'];
const ROWS = ['Top', 'Middle', 'Bottom'];

/** Corners, sides and middle of the layer, to put the pivot on exactly. */
function PivotGrid({ layer }: { layer: Layer }) {
  const theme = useTheme();
  const { getTime } = usePlayback();
  const size = useProjectStore(
    useShallow((s) => {
      const comp = activeComp(s);
      const own = comp?.layers[layer.id];
      return s.project && comp && own ? layerSize(s.project, comp, own) : NO_SIZE;
    }),
  );
  return (
    <View style={styles.pivots}>
      {SPOTS.flatMap((fy, row) =>
        SPOTS.map((fx, column) => (
          <Pressable
            key={`${row}${column}`}
            style={styles.pivot}
            onPress={() => moveAnchor(layer.id, size.width * fx, size.height * fy, getTime())}
            accessibilityRole="button"
            accessibilityLabel={`Pivot at ${ROWS[row]!.toLowerCase()} ${COLUMNS[column]}`}
            testID={`alight-pivot-${row}${column}`}
          >
            <View style={[styles.pivotDot, { borderColor: theme.textDim }]} />
          </Pressable>
        )),
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, flexDirection: 'row' },
  middle: { flex: 1, minWidth: 0 },
  boxes: { position: 'absolute', left: 0, right: 0, top: 6, alignItems: 'center' },
  rail: { width: RAIL_WIDTH, borderLeftWidth: 1, borderLeftColor: '#171923', padding: 3 },
  mode: { flex: 1, borderRadius: 6, alignItems: 'center', justifyContent: 'center' },
  skewBox: { width: 25, height: 19 },
  skewDots: { position: 'absolute', left: 1, top: 1, width: 17, height: 17, borderWidth: 1, borderStyle: 'dotted', opacity: 0.8 },
  skewed: { position: 'absolute', left: 5, top: 1, width: 15, height: 17, borderWidth: 1.8, borderRadius: 1, transform: [{ skewX: '-18deg' }] },
  extras: { position: 'absolute', left: 0, right: 0, bottom: 2, flexDirection: 'row', justifyContent: 'center', gap: 14 },
  corners: { justifyContent: 'space-between', paddingHorizontal: 14, bottom: 8 },
  pivots: { position: 'absolute', alignSelf: 'center', bottom: 4, width: 120, flexDirection: 'row', flexWrap: 'wrap' },
  pivot: { width: 40, height: 30, alignItems: 'center', justifyContent: 'center' },
  pivotDot: { width: 9, height: 9, borderRadius: 5, borderWidth: 1.5 },
});
