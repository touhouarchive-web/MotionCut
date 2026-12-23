import { View } from 'react-native';

import type { Layer } from '@/engine/types';
import { useProjectStore } from '@/engine/useProjectStore';
import { toast, Toggle, tokens } from '@/ui';

import { Label, Stack } from '../common/parts';
import { useLayer } from '../common/project';
import { useRailTarget } from '../Dock/rail';
import type { RailTarget } from '../state/alightUi';
import { EffectParams, effectTarget } from './EffectParams';
import { FillControls, fillTarget, StrokeControls, strokeTarget } from './FillControls';
import { TEXT_COLOUR, TextColourControls } from './TextControls';
import type { SectionProps } from './types';

const adjustmentOf = (layer: Layer) => layer.effects.find((e) => e.type === 'colorAdjust') ?? null;

function targetOf(layer: Layer): RailTarget | null {
  if (layer.type === 'text') return TEXT_COLOUR;
  if (layer.type === 'shape') return fillTarget(layer) ?? strokeTarget(layer);
  const adjustment = adjustmentOf(layer);
  return adjustment?.enabled ? effectTarget(adjustment) : null;
}

/** The colours of a shape or a text layer; for anything with a picture, its brightness, contrast and so on. */
export function FillSection({ layerId }: SectionProps) {
  const layer = useLayer(layerId);
  useRailTarget(layer && targetOf(layer));
  if (!layer) return null;
  if (layer.type === 'text') {
    return (
      <Stack>
        <TextColourControls layer={layer} />
      </Stack>
    );
  }
  if (layer.type === 'shape') {
    return (
      <Stack>
        <View style={{ gap: tokens.space.sm }}>
          <Label>Fill</Label>
          <FillControls layer={layer} />
        </View>
        <StrokeControls layer={layer} detailed={false} />
      </Stack>
    );
  }
  return <Adjustment layer={layer} />;
}

/** The colour adjust effect as part of the layer; it also stands in the list under Effects. */
function Adjustment({ layer }: { layer: Layer }) {
  const { addEffect, updateEffect } = useProjectStore.getState();
  const effect = adjustmentOf(layer);
  const toggle = (on: boolean) => {
    if (effect) updateEffect(layer.id, effect.id, { enabled: on });
    else if (on && !addEffect(layer.id, 'colorAdjust')) toast('Unlock the layer first');
  };
  return (
    <Stack gap={tokens.space.sm}>
      <Toggle
        label="Adjust colours"
        hint={layer.type === 'adjustment' ? 'Changes every layer below this one' : 'Brightness, contrast, warmth and more'}
        value={effect?.enabled ?? false}
        onChange={toggle}
      />
      {effect?.enabled ? <EffectParams layerId={layer.id} effect={effect} /> : null}
    </Stack>
  );
}
