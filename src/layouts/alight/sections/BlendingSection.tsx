import { useMemo } from 'react';
import { View } from 'react-native';

import type { BlendMode, MatteMode } from '@/engine/types';
import { useProjectStore } from '@/engine/useProjectStore';
import { Chip, Segmented, Txt } from '@/ui';

import { layerIcon, layerTitle, matteCandidates } from '../common/layerInfo';
import { Label, Stack, Wrap } from '../common/parts';
import { Prop } from '../common/Prop';
import { getStackIds, useActiveComp, useLayer } from '../common/project';
import { useRailTarget } from '../Dock/rail';
import type { RailTarget } from '../state/alightUi';
import type { SectionProps } from './types';

const BLEND_GROUPS: { label: string; modes: { id: BlendMode; label: string }[] }[] = [
  { label: 'Basic', modes: [{ id: 'normal', label: 'Normal' }] },
  {
    label: 'Darker',
    modes: [
      { id: 'multiply', label: 'Multiply' },
      { id: 'darken', label: 'Darken' },
      { id: 'colorBurn', label: 'Colour burn' },
    ],
  },
  {
    label: 'Lighter',
    modes: [
      { id: 'screen', label: 'Screen' },
      { id: 'add', label: 'Add' },
      { id: 'lighten', label: 'Lighten' },
      { id: 'colorDodge', label: 'Colour dodge' },
    ],
  },
  {
    label: 'Contrast',
    modes: [
      { id: 'overlay', label: 'Overlay' },
      { id: 'softLight', label: 'Soft light' },
      { id: 'hardLight', label: 'Hard light' },
    ],
  },
  {
    label: 'Compare and colour',
    modes: [
      { id: 'difference', label: 'Difference' },
      { id: 'exclusion', label: 'Exclusion' },
      { id: 'hue', label: 'Hue' },
      { id: 'saturation', label: 'Saturation' },
      { id: 'color', label: 'Colour' },
      { id: 'luminosity', label: 'Luminosity' },
    ],
  },
];

const MATTE_MODES: { value: MatteMode; label: string }[] = [
  { value: 'alpha', label: 'Shape' },
  { value: 'alphaInverted', label: 'Shape, flipped' },
  { value: 'luma', label: 'Brightness' },
  { value: 'lumaInverted', label: 'Darkness' },
];

const OPACITY: RailTarget = { paths: ['transform.opacity'], title: 'Opacity', reset: { 'transform.opacity': 1 } };

export function BlendingSection({ layerId }: SectionProps) {
  const layer = useLayer(layerId);
  const setBlendMode = useProjectStore((s) => s.setBlendMode);
  useRailTarget(OPACITY);
  if (!layer) return null;
  return (
    <Stack>
      <Prop
        layerId={layerId}
        path="transform.opacity"
        label="Opacity"
        min={0}
        max={1}
        step={0.01}
        unit="%"
        displayScale={100}
        defaultValue={1}
      />
      {BLEND_GROUPS.map((group) => (
        <View key={group.label} style={{ gap: 6 }}>
          <Label>{group.label}</Label>
          <Wrap>
            {group.modes.map((mode) => (
              <Chip
                key={mode.id}
                label={mode.label}
                selected={layer.blendMode === mode.id}
                onPress={() => setBlendMode(layerId, mode.id)}
                accessibilityLabel={`Blend mode ${mode.label}`}
              />
            ))}
          </Wrap>
        </View>
      ))}
      <MattePicker layerId={layerId} />
    </Stack>
  );
}

/** Cuts this layer out with the picture of another one. */
function MattePicker({ layerId }: SectionProps) {
  const layer = useLayer(layerId);
  const comp = useActiveComp();
  const setMatte = useProjectStore((s) => s.setMatte);
  const options = useMemo(() => (comp ? matteCandidates(layerId, comp.layers, getStackIds()) : []), [comp, layerId]);
  if (!layer) return null;
  const { matte } = layer;
  const source = matte ? comp?.layers[matte.layerId] : undefined;
  return (
    <View style={{ gap: 8 }}>
      <Label>Cut out with another layer</Label>
      {options.length === 0 ? (
        <Txt dim>Add a second layer to use its shape as a mask here.</Txt>
      ) : (
        <Wrap>
          <Chip label="None" selected={matte === null} onPress={() => setMatte(layerId, null)} />
          {options.map((other) => (
            <Chip
              key={other.id}
              icon={layerIcon(other)}
              label={layerTitle(other)}
              selected={matte?.layerId === other.id}
              onPress={() => setMatte(layerId, { layerId: other.id, mode: matte?.mode ?? 'alpha' })}
              accessibilityLabel={`Cut out with ${layerTitle(other)}`}
            />
          ))}
        </Wrap>
      )}
      {source ? (
        <Txt dim size="sm">
          {source.visible
            ? `Only the part inside “${layerTitle(source)}” shows.`
            : `Only the part inside “${layerTitle(source)}” shows. That layer is hidden itself; its row has a mask in place of the eye. Tap it to show both.`}
        </Txt>
      ) : options.length > 0 ? (
        <Txt dim size="sm">
          The layer you pick hides itself and lends this one its shape.
        </Txt>
      ) : null}
      {matte ? (
        <Segmented
          options={MATTE_MODES}
          value={matte.mode}
          onChange={(mode) => setMatte(layerId, { ...matte, mode })}
          size="sm"
          scroll
          accessibilityLabel="What part of the other layer is kept"
        />
      ) : null}
    </View>
  );
}
