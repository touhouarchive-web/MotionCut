import { useMemo, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { ScrollView } from 'react-native-gesture-handler';

import { EFFECTS, type EffectCategory, type EffectDefinition } from '@/engine/effectRegistry';
import { createEffect } from '@/engine/factories';
import { effectPath } from '@/engine/propertyPath';
import type { Effect, EffectType, ID, Layer } from '@/engine/types';
import { useProjectStore } from '@/engine/useProjectStore';
import { usePlayback } from '@/media/PlaybackProvider';
import { Chip, haptics, IconButton, Toggle } from '@/ui';

import { addAdjustmentLayer } from '../Dock/addContent';
import { look } from '../look';
import { asOneStep, getLayer, useLayer } from '../state/hooks';
import { effectChoices } from './effectChoices';
import { EffectParams } from './EffectParams';
import { PanelTabs, SearchHeader, type TabOption, TitleHeader } from './frame';
import { LiveGrid } from './live/LiveGrid';
import { type LiveTile, pictureScene } from './live/scenes';
import { useSample } from './live/useSample';
import { Hint, PanelBody, type PanelProps, Row } from './parts';

type Tab = 'all' | EffectCategory;
const TABS: TabOption<Tab>[] = [
  { value: 'all', label: 'All' },
  { value: 'blur', label: 'Blur' },
  { value: 'stylize', label: 'Style' },
  { value: 'distort', label: 'Distort' },
  { value: 'edge', label: 'Edge' },
];

const NONE = 'none';

export function EffectsPanel({ layerId }: PanelProps) {
  const layer = useLayer(layerId);
  const playback = usePlayback();
  const [tab, setTab] = useState<Tab>('all');
  const [search, setSearch] = useState('');
  const [openId, setOpenId] = useState<ID | null>(null);
  /**
   * What the last tap added. The next tap swaps it, so that trying one effect
   * after the other doesn't pile them up. Effects from earlier stay.
   */
  const trying = useRef<{ layer: ID; effect: ID } | null>(null);
  const sample = useSample(layer);

  const wholePicture = !layer || layer.type === 'adjustment';
  const choices = useMemo(() => effectChoices(wholePicture), [wholePicture]);
  const width = sample?.width() ?? 1;
  const height = sample?.height() ?? 1;
  const tiles = useMemo(() => {
    const words = search.trim().toLowerCase();
    const shown = choices.filter((e) => (words ? e.label.toLowerCase().includes(words) : tab === 'all' || e.category === tab));
    const none: LiveTile = { id: NONE, label: 'None', scene: null, time: 0 };
    return [...(words ? [] : [none]), ...shown.map((def) => effectTile(def, width, height))];
  }, [choices, tab, search, width, height]);

  const applied = layer ? layer.effects.filter((e) => choices.some((c) => c.type === e.type)) : [];
  const open = layer?.effects.find((e) => e.id === openId) ?? null;
  if (layer && open) return <EffectSettings layer={layer} effect={open} onBack={() => setOpenId(null)} />;

  const press = (id: string) => {
    haptics.tick();
    const store = useProjectStore.getState();
    if (id === NONE) {
      if (layer) asOneStep(() => applied.forEach((e) => store.removeEffect(layer.id, e.id)));
      trying.current = null;
      return;
    }
    const there = applied.find((e) => e.type === id);
    if (there) {
      setOpenId(there.id);
      return;
    }
    asOneStep(() => {
      const target = layer?.id ?? addAdjustmentLayer(playback, 'effect');
      const last = trying.current;
      if (last?.layer === target && getLayer(target)?.effects.some((e) => e.id === last.effect)) {
        store.removeEffect(target, last.effect);
      }
      trying.current = { layer: target, effect: store.addEffect(target, id as EffectType) };
    });
  };

  return (
    <View style={styles.root}>
      <SearchHeader value={search} onChange={setSearch} placeholder="Search effects" />
      <PanelTabs
        tabs={TABS.filter((t) => t.value === 'all' || choices.some((e) => e.category === t.value))}
        value={search ? null : tab}
        onChange={(next) => {
          setSearch('');
          setTab(next);
        }}
      />
      <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
        {tiles.length > 0 ? (
          <LiveGrid
            tiles={tiles}
            selected={applied.length > 0 ? applied.map((e) => e.type) : [NONE]}
            onPress={press}
            sample={sample}
            editable
          />
        ) : (
          <Hint>No effect has that name.</Hint>
        )}
      </ScrollView>
    </View>
  );
}

function effectTile(def: EffectDefinition, width: number, height: number): LiveTile {
  return {
    id: def.type,
    label: SHORT[def.type] ?? def.label,
    // Off zero, where moving effects such as the glitch may be at rest.
    time: 0.37,
    scene: pictureScene(
      { width, height },
      (layer) => {
        layer.effects = [createEffect(def.type)];
      },
      def.category === 'edge',
    ),
  };
}

/** Names that would be cut under a tile. */
const SHORT: Partial<Record<EffectType, string>> = { chromaticAberration: 'Colour split', gaussianBlur: 'Blur', directionalBlur: 'Motion blur' };

function EffectSettings({ layer, effect, onBack }: { layer: Layer; effect: Effect; onBack: () => void }) {
  const playback = usePlayback();
  const def = EFFECTS[effect.type];
  const store = useProjectStore.getState();
  const index = layer.effects.findIndex((e) => e.id === effect.id);
  const last = layer.effects.length - 1;

  const reset = () => {
    const values: Record<string, number | string> = {};
    for (const p of def.params) values[effectPath(effect.id, p.key)] = p.default;
    store.setProperties(layer.id, values, playback.getTime());
  };

  return (
    <View style={styles.root}>
      <TitleHeader
        title={def.label}
        left={<IconButton icon="lucide:chevron-left" color={look.glyph} onPress={onBack} accessibilityLabel="All effects" />}
      />
      <PanelBody>
        <EffectParams layerId={layer.id} effect={effect} />
        <Toggle label="On" value={effect.enabled} onChange={(enabled) => store.updateEffect(layer.id, effect.id, { enabled })} />
        <Row wrap>
          <Chip label="Reset" icon="lucide:rotate-ccw" onPress={reset} />
          <Chip
            label="Remove"
            icon="lucide:trash-2"
            onPress={() => {
              store.removeEffect(layer.id, effect.id);
              onBack();
            }}
          />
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
