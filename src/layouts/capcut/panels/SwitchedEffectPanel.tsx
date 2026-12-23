import { effectPath } from '@/engine/propertyPath';
import type { EffectType } from '@/engine/types';
import { useProjectStore } from '@/engine/useProjectStore';
import { usePlayback } from '@/media/PlaybackProvider';
import { Chip, Toggle } from '@/ui';

import { useLayer } from '../state/hooks';
import { EffectParams } from './EffectParams';
import { PanelBody, type PanelProps, Row } from './parts';

/** One effect with a tool of its own: a switch, and its controls while it is on. */
function SwitchedEffect({ layerId, type, label, hint }: PanelProps & { type: EffectType; label: string; hint: string }) {
  const layer = useLayer(layerId);
  const playback = usePlayback();
  if (!layer) return null;
  const store = useProjectStore.getState();
  const effect = layer.effects.find((e) => e.type === type) ?? null;
  const on = effect?.enabled ?? false;
  return (
    <PanelBody>
      <Toggle
        label={label}
        hint={hint}
        value={on}
        onChange={(enabled) => {
          if (effect) store.updateEffect(layer.id, effect.id, { enabled });
          else store.addEffect(layer.id, type);
        }}
      />
      {effect && on && type === 'chromaKey' ? (
        <Row wrap>
          {[['Green screen', '#00FF00'], ['Blue screen', '#0000FF']].map(([name = '', color = '']) => (
            <Chip
              key={color}
              label={name}
              onPress={() => store.setProperty(layer.id, effectPath(effect.id, 'color'), color, playback.getTime())}
            />
          ))}
        </Row>
      ) : null}
      {effect && on ? <EffectParams layerId={layer.id} effect={effect} /> : null}
    </PanelBody>
  );
}

export function ChromaPanel({ layerId }: PanelProps) {
  return <SwitchedEffect layerId={layerId} type="chromaKey" label="Remove a colour" hint="Cuts out a green or blue backdrop" />;
}

export function MotionBlurPanel({ layerId }: PanelProps) {
  return <SwitchedEffect layerId={layerId} type="directionalBlur" label="Motion blur" hint="Smears the picture in one direction" />;
}
