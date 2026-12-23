import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { EFFECTS } from '@/engine/effectRegistry';
import { effectPath } from '@/engine/propertyPath';
import type { Effect, ID, Layer } from '@/engine/types';
import { useProjectStore } from '@/engine/useProjectStore';
import { usePlayback } from '@/media/PlaybackProvider';
import { Chip, IconButton, Toggle } from '@/ui';

import { look } from '../../look';
import { EffectParams } from '../EffectParams';
import { TitleHeader } from '../frame';
import { PanelBody, Row, TileRow } from '../parts';

/** A filter goes by the one that was picked. */
export function effectLabel({ type, preset }: Pick<Effect, 'type' | 'preset'>): string {
  const { label, presets } = EFFECTS[type];
  return presets?.find((p) => p.id === preset && p.id !== 'none')?.label ?? label;
}

/** All settings of the effects on a layer, one effect at a time. */
export function EffectDetails({ layer, first, onBack }: { layer: Layer; first: ID; onBack: () => void }) {
  const playback = usePlayback();
  const [openId, setOpenId] = useState(first);
  const store = useProjectStore.getState();
  const index = Math.max(0, layer.effects.findIndex((e) => e.id === openId));
  const effect = layer.effects[index];
  const last = layer.effects.length - 1;
  if (!effect) return null;
  const def = EFFECTS[effect.type];

  const reset = () => {
    const values: Record<string, number | string> = {};
    for (const p of def.params) values[effectPath(effect.id, p.key)] = p.default;
    store.setProperties(layer.id, values, playback.getTime());
  };
  const remove = () => {
    const next = layer.effects[index + 1] ?? layer.effects[index - 1];
    store.removeEffect(layer.id, effect.id);
    if (next) setOpenId(next.id);
    else onBack();
  };

  return (
    <View style={styles.root}>
      <TitleHeader
        title={effectLabel(effect)}
        left={<IconButton icon="lucide:chevron-left" color={look.glyph} onPress={onBack} accessibilityLabel="All effects" testID="effect-back" />}
      />
      {last > 0 ? (
        <TileRow>
          {layer.effects.map((e) => (
            <Chip key={e.id} label={effectLabel(e)} selected={e.id === effect.id} onPress={() => setOpenId(e.id)} />
          ))}
        </TileRow>
      ) : null}
      <PanelBody>
        <EffectParams key={effect.id} layerId={layer.id} effect={effect} />
        <Toggle label="On" value={effect.enabled} onChange={(enabled) => store.updateEffect(layer.id, effect.id, { enabled })} />
        <Row wrap>
          <Chip label="Reset" icon="lucide:rotate-ccw" onPress={reset} />
          <Chip label="Remove" icon="lucide:trash-2" onPress={remove} />
          {last > 0 ? (
            <>
              <Chip label="Earlier" icon="lucide:arrow-up" disabled={index <= 0} onPress={() => store.moveEffect(layer.id, effect.id, index - 1)} />
              <Chip label="Later" icon="lucide:arrow-down" disabled={index >= last} onPress={() => store.moveEffect(layer.id, effect.id, index + 1)} />
            </>
          ) : null}
        </Row>
      </PanelBody>
    </View>
  );
}

const styles = StyleSheet.create({ root: { flex: 1 } });
