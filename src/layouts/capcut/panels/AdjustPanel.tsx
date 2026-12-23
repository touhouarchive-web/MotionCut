import { useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { EFFECTS, type NumberParam } from '@/engine/effectRegistry';
import { effectPath, getAnimatable } from '@/engine/propertyPath';
import type { ID } from '@/engine/types';
import { useProjectStore } from '@/engine/useProjectStore';
import { usePlayback } from '@/media/PlaybackProvider';
import { Chip, PropertySlider } from '@/ui';

import { addAdjustmentLayer } from '../Dock/addContent';
import { useGesture, useLayer } from '../state/hooks';
import { FieldSlider, type PanelProps, Row, Tile, TileRow } from './parts';

const ICONS: Record<string, string> = {
  brightness: 'lucide:sun',
  contrast: 'lucide:contrast',
  saturation: 'lucide:droplets',
  exposure: 'lucide:aperture',
  temperature: 'lucide:thermometer',
  tint: 'lucide:pipette',
  hue: 'lucide:palette',
  highlights: 'lucide:sunrise',
  shadows: 'lucide:moon',
  fade: 'lucide:cloud-fog',
};
const PARAMS = EFFECTS.colorAdjust.params.filter((p): p is NumberParam => p.kind !== 'color');

export function AdjustPanel({ layerId }: PanelProps) {
  const layer = useLayer(layerId);
  const playback = usePlayback();
  const gesture = useGesture();
  const [key, setKey] = useState(PARAMS[0]?.key ?? 'brightness');
  /** The layer and effect made by the drag in progress. */
  const made = useRef<{ layer: ID; effect: ID } | null>(null);
  const [draft, setDraft] = useState<number | null>(null);

  const effect = layer?.effects.find((e) => e.type === 'colorAdjust') ?? null;
  const param = PARAMS.find((p) => p.key === key) ?? PARAMS[0];
  if (!param) return null;

  const isSet = (k: string, def: number) => {
    const a = effect && layer ? getAnimatable(layer, effectPath(effect.id, k)) : null;
    return a !== null && (a.keyframes.length > 0 || a.value !== def);
  };
  const store = useProjectStore.getState();

  // Nothing to edit yet: the first touch creates the effect (and, with no
  // selection, the adjustment layer). The plain slider keeps the gesture until
  // the finger lifts; from then on the property slider takes over.
  const starting = !effect || draft !== null;
  const begin = () => {
    gesture.begin();
    const target = layer?.id ?? addAdjustmentLayer(playback, 'adjust');
    made.current = { layer: target, effect: store.addEffect(target, 'colorAdjust') };
    setDraft(param.default);
  };
  const change = (value: number) => {
    const at = made.current;
    if (!at) return;
    setDraft(value);
    store.setProperty(at.layer, effectPath(at.effect, param.key), value, playback.getTime());
  };
  const end = () => {
    gesture.end();
    made.current = null;
    setDraft(null);
  };

  const reset = () => {
    if (layer && effect) store.removeEffect(layer.id, effect.id);
  };

  return (
    <View style={styles.root}>
      <View style={styles.slider}>
        {starting || !layer || !effect ? (
          <FieldSlider
            label={param.label}
            value={draft ?? param.default}
            min={param.min}
            max={param.max}
            step={param.step}
            defaultValue={param.default}
            bipolar={param.min < 0}
            format={(v) => `${Math.round(v)}${param.unit}`}
            onBegin={begin}
            onChange={change}
            onEnd={end}
          />
        ) : (
          <PropertySlider
            key={param.key}
            layerId={layer.id}
            path={effectPath(effect.id, param.key)}
            label={param.label}
            min={param.min}
            max={param.max}
            step={param.step}
            unit={param.unit}
            defaultValue={param.default}
            bipolar={param.min < 0}
          />
        )}
      </View>
      <TileRow>
        {PARAMS.map((p) => (
          <Tile
            key={p.key}
            icon={ICONS[p.key] ?? 'lucide:sliders-horizontal'}
            label={p.label}
            selected={p.key === param.key}
            badge={isSet(p.key, p.default) ? '•' : undefined}
            onPress={() => setKey(p.key)}
          />
        ))}
      </TileRow>
      <View style={styles.foot}>
        <Row>
          <Chip label="Reset all" icon="lucide:rotate-ccw" disabled={!effect} onPress={reset} />
          {effect ? (
            <Chip
              label={effect.enabled ? 'Hide changes' : 'Show changes'}
              icon={effect.enabled ? 'lucide:eye' : 'lucide:eye-off'}
              onPress={() => layer && store.updateEffect(layer.id, effect.id, { enabled: !effect.enabled })}
            />
          ) : null}
        </Row>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, paddingTop: 8 },
  slider: { paddingHorizontal: 14 },
  foot: { paddingHorizontal: 14, paddingTop: 6 },
});
