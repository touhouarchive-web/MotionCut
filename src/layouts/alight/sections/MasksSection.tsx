import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { useLayoutModeStore } from '@/engine/layoutModeStore';
import { maskPath } from '@/engine/propertyPath';
import type { ID, Layer, Mask, MaskKind, MaskMode } from '@/engine/types';
import { useEditorStore } from '@/engine/useEditorStore';
import { useProjectStore } from '@/engine/useProjectStore';
import { Button, Icon, IconButton, Segmented, toast, Toggle, tokens, Txt, useTheme } from '@/ui';

import { Empty, Label, Stack, Tile, Wrap } from '../common/parts';
import { Prop } from '../common/Prop';
import { useCompSize, useLayer } from '../common/project';
import { useRailTarget } from '../Dock/rail';
import type { RailTarget } from '../state/alightUi';
import type { SectionProps } from './types';

const KINDS: { kind: MaskKind; label: string; icon: string }[] = [
  { kind: 'rectangle', label: 'Rectangle', icon: 'lucide:rectangle-horizontal' },
  { kind: 'ellipse', label: 'Ellipse', icon: 'lucide:ellipse' },
  { kind: 'linear', label: 'Split', icon: 'lucide:separator-vertical' },
  { kind: 'mirror', label: 'Band', icon: 'lucide:separator-horizontal' },
  { kind: 'star', label: 'Star', icon: 'lucide:star' },
  { kind: 'heart', label: 'Heart', icon: 'lucide:heart' },
];
const DRAWN = { label: 'Draw', icon: 'lucide:pencil' };
const MODES: { value: MaskMode; label: string }[] = [
  { value: 'add', label: 'Add' },
  { value: 'subtract', label: 'Cut away' },
  { value: 'intersect', label: 'Overlap' },
];

const kindInfo = (kind: MaskKind) => KINDS.find((k) => k.kind === kind) ?? { ...DRAWN, label: 'Drawn mask' };

const PLACE = ['x', 'y', 'width', 'height', 'rotation', 'feather', 'opacity'];
const targetOf = (mask: Mask): RailTarget => ({ paths: PLACE.map((key) => maskPath(mask.id, key)), title: 'Mask', reset: null });

export function MasksSection({ layerId }: SectionProps) {
  const layer = useLayer(layerId);
  const addMask = useProjectStore((s) => s.addMask);
  const activeMaskId = useEditorStore((s) => s.activeMaskId);
  const setActiveMask = useEditorStore((s) => s.setActiveMask);
  const setDrawMode = useEditorStore((s) => s.setDrawMode);
  const drawing = useEditorStore((s) => s.drawMode === 'maskPath');
  const [adding, setAdding] = useState(false);
  const active = layer?.masks.find((m) => m.id === activeMaskId) ?? null;
  useRailTarget(active && targetOf(active));

  // The canvas shows handles for the active mask only while this section is open.
  const firstId = layer?.masks[0]?.id ?? null;
  useEffect(() => {
    const { activeMaskId: current, drawMode } = useEditorStore.getState();
    if (current === null && firstId !== null && drawMode !== 'maskPath') setActiveMask(firstId);
  }, [firstId, setActiveMask]);
  useEffect(
    () => () => {
      const editor = useEditorStore.getState();
      // The other layout goes on with the drawing.
      if (editor.drawMode === 'maskPath' && useLayoutModeStore.getState().mode !== 'alight_motion') return;
      editor.setActiveMask(null);
      if (editor.drawMode === 'maskPath') editor.setDrawMode(null);
    },
    [],
  );
  if (!layer) return null;

  const picking = adding || layer.masks.length === 0;
  const add = (kind: MaskKind) => {
    const id = addMask(layerId, kind);
    if (!id) {
      toast('This layer is locked or can’t have a mask', { kind: 'error' });
      return;
    }
    setActiveMask(id);
    setAdding(false);
  };

  return (
    <Stack>
      {layer.masks.length > 0 ? (
        <View style={styles.list}>
          {layer.masks.map((mask, i) => (
            <MaskRow key={mask.id} layerId={layerId} mask={mask} index={i} active={mask.id === activeMaskId} />
          ))}
          {picking ? null : <Button label="Add mask" icon="lucide:plus" size="sm" onPress={() => setAdding(true)} />}
        </View>
      ) : null}
      {picking ? (
        <View>
          <Label>Show only a part of this layer</Label>
          <View style={styles.grid}>
            {KINDS.map((k) => (
              <Tile key={k.kind} width="25%" icon={k.icon} label={k.label} onPress={() => add(k.kind)} />
            ))}
            <Tile
              width="25%"
              icon={DRAWN.icon}
              label={drawing ? 'Drawing…' : DRAWN.label}
              selected={drawing}
              accessibilityHint="Draw the mask’s outline on the canvas"
              onPress={() => {
                setAdding(false);
                setActiveMask(null);
                setDrawMode(drawing ? null : 'maskPath');
              }}
            />
          </View>
        </View>
      ) : null}
      {drawing ? <Empty icon="lucide:pencil" text="Draw around the part to keep, on the canvas above." /> : null}
      {active && !drawing ? <MaskControls layer={layer} mask={active} /> : null}
    </Stack>
  );
}

function MaskRow({ layerId, mask, index, active }: { layerId: ID; mask: Mask; index: number; active: boolean }) {
  const theme = useTheme();
  const { updateMask, removeMask } = useProjectStore.getState();
  const setActiveMask = useEditorStore((s) => s.setActiveMask);
  const info = kindInfo(mask.kind);
  const name = `${info.label} ${index + 1}`;
  return (
    <View
      style={[
        styles.row,
        { borderRadius: theme.radius, backgroundColor: active ? theme.accentSoft : theme.raised },
      ]}
    >
      <IconButton
        icon={mask.enabled ? 'lucide:eye' : 'lucide:eye-off'}
        size={18}
        color={mask.enabled ? theme.text : theme.textFaint}
        onPress={() => updateMask(layerId, mask.id, { enabled: !mask.enabled })}
        accessibilityLabel={`${mask.enabled ? 'Turn off' : 'Turn on'} ${name}`}
      />
      <Pressable
        style={styles.name}
        onPress={() => setActiveMask(active ? null : mask.id)}
        accessibilityRole="button"
        accessibilityState={{ selected: active }}
        accessibilityLabel={name}
        accessibilityHint="Shows its handles on the canvas"
      >
        <Icon name={info.icon} size={18} color={active ? theme.accent : theme.textDim} />
        <Txt weight="medium" color={active ? theme.accent : undefined}>
          {name}
        </Txt>
      </Pressable>
      <IconButton
        icon="lucide:trash-2"
        size={18}
        color={theme.danger}
        onPress={() => {
          if (active) setActiveMask(null);
          removeMask(layerId, mask.id);
        }}
        accessibilityLabel={`Delete ${name}`}
      />
    </View>
  );
}

function MaskControls({ layer, mask }: { layer: Layer; mask: Mask }) {
  const { width, height } = useCompSize();
  const updateMask = useProjectStore((s) => s.updateMask);
  const setDrawMode = useEditorStore((s) => s.setDrawMode);
  const at = (key: string) => maskPath(mask.id, key);
  const id = layer.id;
  const hasWidth = mask.kind !== 'linear' && mask.kind !== 'mirror' && mask.kind !== 'path';
  const hasHeight = hasWidth || mask.kind === 'mirror';
  return (
    <View style={styles.list}>
      <Segmented options={MODES} value={mask.mode} onChange={(mode) => updateMask(id, mask.id, { mode })} size="sm" accessibilityLabel="How this mask joins the others" />
      <Toggle label="Invert" value={mask.inverted} onChange={(inverted) => updateMask(id, mask.id, { inverted })} />
      <Prop layerId={id} path={at('feather')} label="Feather" min={0} max={300} step={1} unit="px" defaultValue={0} allowBeyondRange />
      <Prop layerId={id} path={at('opacity')} label="Strength" min={0} max={1} step={0.01} unit="%" displayScale={100} defaultValue={1} />
      <Prop layerId={id} path={at('x')} label="X" min={-width} max={width} step={1} unit="px" defaultValue={0} bipolar allowBeyondRange />
      <Prop layerId={id} path={at('y')} label="Y" min={-height} max={height} step={1} unit="px" defaultValue={0} bipolar allowBeyondRange />
      {hasWidth ? <Prop layerId={id} path={at('width')} label="Width" min={1} max={width * 1.5} step={1} unit="px" allowBeyondRange /> : null}
      {hasHeight ? <Prop layerId={id} path={at('height')} label="Height" min={1} max={height * 1.5} step={1} unit="px" allowBeyondRange /> : null}
      <Prop layerId={id} path={at('rotation')} label="Rotation" min={-180} max={180} step={0.5} unit="°" defaultValue={0} bipolar allowBeyondRange />
      {mask.kind === 'rectangle' ? (
        <Prop layerId={id} path={at('cornerRadius')} label="Corners" min={0} max={Math.min(width, height) / 2} step={1} unit="px" defaultValue={0} />
      ) : null}
      {mask.kind === 'path' ? (
        <Wrap>
          <Button label="Redraw" icon="lucide:pencil" size="sm" onPress={() => setDrawMode('maskPath')} />
        </Wrap>
      ) : (
        <Txt dim size="sm">
          Drag the handles on the canvas to place it.
        </Txt>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  list: { gap: tokens.space.sm },
  grid: { flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -tokens.space.xs, marginTop: tokens.space.xs },
  row: { flexDirection: 'row', alignItems: 'center', minHeight: 42 },
  name: { flex: 1, minHeight: tokens.hit, flexDirection: 'row', alignItems: 'center', gap: tokens.space.sm },
});
