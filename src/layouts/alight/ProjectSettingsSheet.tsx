import { memo } from 'react';
import { StyleSheet, View } from 'react-native';
import { useShallow } from 'zustand/react/shallow';

import type { AspectRatioId } from '@/engine/types';
import { useEditorStore } from '@/engine/useEditorStore';
import { useProjectStore } from '@/engine/useProjectStore';
import { Button, Chip, ColorField, NumberField, Segmented, Sheet, Toggle, tokens, Txt } from '@/ui';

import { Label, Wrap } from './common/parts';
import { useActiveComp } from './common/project';
import { useAlightUi } from './state/alightUi';

const RATIOS: { id: AspectRatioId; value: number }[] = [
  { id: '9:16', value: 9 / 16 },
  { id: '16:9', value: 16 / 9 },
  { id: '1:1', value: 1 },
  { id: '4:5', value: 4 / 5 },
  { id: '4:3', value: 4 / 3 },
  { id: '3:4', value: 3 / 4 },
  { id: '21:9', value: 21 / 9 },
];
const FPS = ['24', '25', '30', '50', '60'].map((value) => ({ value, label: value }));
const SHORT_SIDES = [720, 1080, 1440, 2160];
const MIN_SIDE = 64;
const MAX_SIDE = 4096;

const even = (n: number) => Math.min(MAX_SIDE, Math.max(MIN_SIDE, Math.round(n / 2) * 2));

export const ProjectSettingsSheet = memo(function ProjectSettingsSheet({ height }: { height: number }) {
  const visible = useAlightUi((s) => s.settingsOpen);
  const setOpen = useAlightUi((s) => s.setSettingsOpen);
  return (
    <Sheet visible={visible} onClose={() => setOpen(false)} title="Project settings" height={height} testID="alight-settings-sheet">
      <Settings />
    </Sheet>
  );
});

function Settings() {
  const comp = useActiveComp();
  const { fps, magnetic, inGroup } = useProjectStore(
    useShallow((s) => ({
      fps: s.project?.fps ?? 30,
      magnetic: s.project?.magnetic ?? false,
      inGroup: s.project !== null && s.activeCompId !== s.project.rootCompId,
    })),
  );
  const actions = useProjectStore(
    useShallow((s) => ({
      setAspectRatio: s.setAspectRatio,
      setCanvasSize: s.setCanvasSize,
      setFps: s.setFps,
      setBackground: s.setBackground,
      setMagnetic: s.setMagnetic,
      beginGesture: s.beginGesture,
      endGesture: s.endGesture,
    })),
  );
  const snapping = useEditorStore((s) => s.snapping);
  const toggle = useEditorStore((s) => s.toggle);
  if (!comp) return null;

  const { width, height } = comp;
  const ratio = width / height;
  const shortSide = Math.min(width, height);
  const setShortSide = (side: number) => {
    const scale = side / shortSide;
    actions.setCanvasSize(even(width * scale), even(height * scale));
  };

  return (
    <View style={styles.root}>
      <Label>Canvas ratio</Label>
      <Wrap>
        {RATIOS.map((r) => (
          <Chip
            key={r.id}
            label={r.id}
            selected={Math.abs(ratio - r.value) < 0.01}
            onPress={() => actions.setAspectRatio(r.id)}
            accessibilityLabel={`Canvas ratio ${r.id.replace(':', ' to ')}`}
          />
        ))}
      </Wrap>

      <Label>Canvas size</Label>
      <Wrap>
        {SHORT_SIDES.map((side) => (
          <Chip key={side} label={side === 2160 ? '4K' : `${side}p`} selected={shortSide === side} onPress={() => setShortSide(side)} />
        ))}
      </Wrap>
      <View style={styles.fields}>
        <NumberField
          label="Width"
          value={width}
          min={MIN_SIDE}
          max={MAX_SIDE}
          step={2}
          unit="px"
          onChange={(w) => actions.setCanvasSize(even(w), height)}
        />
        <NumberField
          label="Height"
          value={height}
          min={MIN_SIDE}
          max={MAX_SIDE}
          step={2}
          unit="px"
          onChange={(h) => actions.setCanvasSize(width, even(h))}
        />
        <Button label="Swap" icon="lucide:arrow-left-right" size="sm" onPress={() => actions.setCanvasSize(height, width)} />
      </View>

      <Label>Frame rate</Label>
      <Segmented options={FPS} value={String(fps)} onChange={(v) => actions.setFps(Number(v))} accessibilityLabel="Frames per second" />

      {comp.background === 'transparent' ? (
        <View style={styles.background}>
          <Txt dim>This group has a transparent background.</Txt>
          <Button label="Add colour" size="sm" onPress={() => actions.setBackground('#000000')} />
        </View>
      ) : (
        <View>
          <ColorField
            label={inGroup ? 'Group background' : 'Background colour'}
            value={comp.background}
            onBegin={actions.beginGesture}
            onChange={actions.setBackground}
            onEnd={actions.endGesture}
          />
          {inGroup ? (
            <Button label="Make transparent" size="sm" variant="ghost" onPress={() => actions.setBackground('transparent')} />
          ) : null}
        </View>
      )}

      <Toggle
        label="Magnetic storyline"
        hint="Clips on the main track close up gaps"
        value={magnetic}
        onChange={actions.setMagnetic}
      />
      <Toggle
        label="Snapping"
        hint="Layers and keyframes stick to edges, markers and the playhead"
        value={snapping}
        onChange={() => toggle('snapping')}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { gap: tokens.space.md, paddingBottom: tokens.space.xl },
  fields: { flexDirection: 'row', alignItems: 'flex-end', flexWrap: 'wrap', gap: tokens.space.md },
  background: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: tokens.space.md },
});
