import type { BlendMode } from '@/engine/types';
import { useProjectStore } from '@/engine/useProjectStore';
import { Chip, PropertySlider } from '@/ui';

import { useLayer } from '../state/hooks';
import { Heading, PanelBody, type PanelProps, Row } from './parts';

const MODES: { id: BlendMode; label: string }[] = [
  { id: 'normal', label: 'Normal' },
  { id: 'multiply', label: 'Multiply' },
  { id: 'screen', label: 'Screen' },
  { id: 'overlay', label: 'Overlay' },
  { id: 'add', label: 'Add' },
  { id: 'difference', label: 'Difference' },
  { id: 'darken', label: 'Darken' },
  { id: 'lighten', label: 'Lighten' },
  { id: 'colorDodge', label: 'Colour dodge' },
  { id: 'colorBurn', label: 'Colour burn' },
  { id: 'hardLight', label: 'Hard light' },
  { id: 'softLight', label: 'Soft light' },
  { id: 'exclusion', label: 'Exclusion' },
  { id: 'hue', label: 'Hue' },
  { id: 'saturation', label: 'Saturation' },
  { id: 'color', label: 'Colour' },
  { id: 'luminosity', label: 'Luminosity' },
];

export function BlendPanel({ layerId }: PanelProps) {
  const layer = useLayer(layerId);
  if (!layer) return null;
  return (
    <PanelBody>
      <PropertySlider
        layerId={layer.id}
        path="transform.opacity"
        label="Opacity"
        min={0}
        max={1}
        step={0.01}
        displayScale={100}
        unit="%"
        defaultValue={1}
      />
      <Heading>Blend mode</Heading>
      <Row wrap>
        {MODES.map((mode) => (
          <Chip
            key={mode.id}
            label={mode.label}
            selected={layer.blendMode === mode.id}
            onPress={() => useProjectStore.getState().setBlendMode(layer.id, mode.id)}
          />
        ))}
      </Row>
    </PanelBody>
  );
}
