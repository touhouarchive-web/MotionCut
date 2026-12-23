import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { maskPath } from '@/engine/propertyPath';
import type { Mask, MaskKind, MaskMode } from '@/engine/types';
import { useEditorStore } from '@/engine/useEditorStore';
import { useProjectStore } from '@/engine/useProjectStore';
import { usePlayback } from '@/media/PlaybackProvider';
import { Chip, IconButton, PropertySlider, Segmented, Toggle } from '@/ui';

import { useComp, useLayer } from '../state/hooks';
import { useCapCutUi } from '../state/capcutUi';
import { Hint, PanelBody, type PanelProps, Tile, TileRow } from './parts';

const KINDS: { kind: MaskKind; label: string; icon: string }[] = [
  { kind: 'linear', label: 'Split', icon: 'lucide:square-split-vertical' },
  { kind: 'mirror', label: 'Band', icon: 'lucide:rows-3' },
  { kind: 'ellipse', label: 'Ellipse', icon: 'lucide:circle' },
  { kind: 'rectangle', label: 'Rectangle', icon: 'lucide:rectangle-horizontal' },
  { kind: 'star', label: 'Star', icon: 'lucide:star' },
  { kind: 'heart', label: 'Heart', icon: 'lucide:heart' },
];
const MODES: { value: MaskMode; label: string }[] = [
  { value: 'add', label: 'Add' },
  { value: 'subtract', label: 'Subtract' },
  { value: 'intersect', label: 'Overlap' },
];
const labelOf = (kind: MaskKind) => KINDS.find((k) => k.kind === kind)?.label ?? 'Drawn';

export function MaskPanel({ layerId }: PanelProps) {
  const layer = useLayer(layerId);
  const comp = useComp();
  const playback = usePlayback();
  const activeId = useEditorStore((s) => s.activeMaskId);
  const setActive = useEditorStore((s) => s.setActiveMask);
  const [chosen, setChosen] = useState<string | null>(null);

  const masks = layer?.masks ?? [];
  const mask = masks.find((m) => m.id === (activeId ?? chosen)) ?? masks[masks.length - 1] ?? null;
  const maskId = mask?.id ?? null;

  // The canvas shows handles for the mask that is open here, and only while it is open.
  useEffect(() => {
    setActive(maskId);
    if (maskId) setChosen(maskId);
  }, [maskId, setActive]);
  useEffect(() => () => useEditorStore.getState().setActiveMask(null), []);

  if (!layer || !comp) return null;
  const store = useProjectStore.getState();

  const pick = (kind: MaskKind) => {
    if (mask && mask.kind !== 'path') store.updateMask(layer.id, mask.id, { kind });
    else setChosen(store.addMask(layer.id, kind));
  };
  const drawOwn = () => {
    playback.pause();
    // The panel gives way to the canvas while drawing.
    useCapCutUi.getState().closePanel();
    useEditorStore.getState().setDrawMode('maskPath');
  };

  return (
    <View style={styles.root}>
      <TileRow>
        <Tile
          icon="lucide:ban"
          label="None"
          selected={!mask}
          onPress={() => mask && store.removeMask(layer.id, mask.id)}
        />
        {KINDS.map((k) => (
          <Tile key={k.kind} icon={k.icon} label={k.label} selected={mask?.kind === k.kind} onPress={() => pick(k.kind)} />
        ))}
        <Tile icon="lucide:pen-tool" label="Draw" selected={mask?.kind === 'path'} onPress={drawOwn} />
      </TileRow>
      {mask ? (
        <MaskSettings
          key={mask.id}
          layerId={layer.id}
          mask={mask}
          masks={masks}
          width={comp.width}
          height={comp.height}
          onPick={(id) => {
            setChosen(id);
            setActive(id);
          }}
          onAdd={() => {
            const id = store.addMask(layer.id, 'ellipse');
            setChosen(id);
            setActive(id);
          }}
        />
      ) : (
        <Hint icon="lucide:venetian-mask">Pick a shape to show only part of this layer.</Hint>
      )}
    </View>
  );
}

function MaskSettings({
  layerId, mask, masks, width, height, onPick, onAdd,
}: {
  layerId: string;
  mask: Mask;
  masks: Mask[];
  width: number;
  height: number;
  onPick: (id: string) => void;
  onAdd: () => void;
}) {
  const store = useProjectStore.getState();
  const path = (key: string) => maskPath(mask.id, key);
  const band = mask.kind === 'linear' || mask.kind === 'mirror';
  return (
    <PanelBody>
      <View style={styles.masks}>
        {masks.length > 1
          ? masks.map((m, i) => (
              <Chip key={m.id} label={`${i + 1} ${labelOf(m.kind)}`} selected={m.id === mask.id} onPress={() => onPick(m.id)} />
            ))
          : null}
        <Chip label="Add mask" icon="lucide:plus" onPress={onAdd} />
        <View style={styles.grow} />
        <IconButton
          icon={mask.enabled ? 'lucide:eye' : 'lucide:eye-off'}
          size={20}
          accessibilityLabel={mask.enabled ? 'Turn mask off' : 'Turn mask on'}
          onPress={() => store.updateMask(layerId, mask.id, { enabled: !mask.enabled })}
        />
        <IconButton
          icon="lucide:trash-2" size={20} accessibilityLabel="Remove mask"
          onPress={() => store.removeMask(layerId, mask.id)}
        />
      </View>
      {masks.length > 1 ? (
        <Segmented options={MODES} value={mask.mode} size="sm" onChange={(mode) => store.updateMask(layerId, mask.id, { mode })} />
      ) : null}
      <PropertySlider layerId={layerId} path={path('feather')} label="Feather" min={0} max={300} step={1} unit="px" defaultValue={0} />
      <Toggle label="Invert" value={mask.inverted} onChange={(inverted) => store.updateMask(layerId, mask.id, { inverted })} />
      <PropertySlider
        layerId={layerId} path={path('x')} label="Position X" min={-width / 2} max={width / 2} step={1} unit="px"
        defaultValue={0} bipolar allowBeyondRange
      />
      <PropertySlider
        layerId={layerId} path={path('y')} label="Position Y" min={-height / 2} max={height / 2} step={1} unit="px"
        defaultValue={0} bipolar allowBeyondRange
      />
      {mask.kind === 'linear' ? null : (
        <PropertySlider
          layerId={layerId} path={path('height')} label={band ? 'Band height' : 'Height'} min={1} max={height} step={1} unit="px" allowBeyondRange
        />
      )}
      {band ? null : (
        <PropertySlider layerId={layerId} path={path('width')} label="Width" min={1} max={width} step={1} unit="px" allowBeyondRange />
      )}
      <PropertySlider
        layerId={layerId} path={path('rotation')} label="Rotation" min={-180} max={180} step={1} unit="°" defaultValue={0} bipolar
      />
      {mask.kind === 'rectangle' ? (
        <PropertySlider
          layerId={layerId} path={path('cornerRadius')} label="Corners" min={0} max={Math.round(Math.min(width, height) / 2)}
          step={1} unit="px" defaultValue={0}
        />
      ) : null}
      <PropertySlider
        layerId={layerId} path={path('opacity')} label="Opacity" min={0} max={1} step={0.01} displayScale={100} unit="%" defaultValue={1}
      />
    </PanelBody>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, paddingTop: 6 },
  masks: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  grow: { flex: 1 },
});
