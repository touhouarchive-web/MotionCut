import { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { ScrollView } from 'react-native-gesture-handler';

import { FILTER_PRESETS } from '@/engine/effectRegistry';
import { createEffect } from '@/engine/factories';
import { effectPath } from '@/engine/propertyPath';
import { useProjectStore } from '@/engine/useProjectStore';
import { usePlayback } from '@/media/PlaybackProvider';
import { haptics, PropertySlider } from '@/ui';

import { addAdjustmentLayer } from '../Dock/addContent';
import { asOneStep, useLayer } from '../state/hooks';
import { PanelTabs, SearchHeader, type TabOption } from './frame';
import { LiveGrid } from './live/LiveGrid';
import { type LiveTile, pictureScene } from './live/scenes';
import { useSample } from './live/useSample';
import { Hint, type PanelProps } from './parts';

type Tab = 'all' | 'colour' | 'film' | 'mono';
const TABS: TabOption<Tab>[] = [
  { value: 'all', label: 'All' },
  { value: 'colour', label: 'Colour' },
  { value: 'film', label: 'Film' },
  { value: 'mono', label: 'Mono' },
];
const GROUP: Record<string, Tab> = {
  vivid: 'colour', tealOrange: 'colour', dream: 'colour', night: 'colour', cyber: 'colour', warmFilm: 'film', coolFilm: 'film',
  faded: 'film', sepia: 'mono', noir: 'mono', silver: 'mono',
};
const NONE = 'none';

export function FiltersPanel({ layerId }: PanelProps) {
  const layer = useLayer(layerId);
  const playback = usePlayback();
  const [tab, setTab] = useState<Tab>('all');
  const [search, setSearch] = useState('');
  const sample = useSample(layer);
  const effect = layer?.effects.find((e) => e.type === 'filter') ?? null;
  const current = effect?.enabled ? (effect.preset ?? NONE) : NONE;

  const width = sample?.width() ?? 1;
  const height = sample?.height() ?? 1;
  const tiles = useMemo(() => {
    const words = search.trim().toLowerCase();
    return FILTER_PRESETS.filter((f) =>
      words ? f.id !== NONE && f.label.toLowerCase().includes(words) : f.id === NONE || tab === 'all' || GROUP[f.id] === tab,
    ).map((f): LiveTile => ({
      id: f.id,
      label: f.label,
      time: 0,
      scene:
        f.id === NONE
          ? null
          : pictureScene({ width, height }, (l) => {
              l.effects = [createEffect('filter', f.id)];
            }),
    }));
  }, [tab, search, width, height]);

  const pick = (preset: string) => {
    haptics.tick();
    const store = useProjectStore.getState();
    if (layer && effect) {
      if (preset === NONE) store.removeEffect(layer.id, effect.id);
      else store.updateEffect(layer.id, effect.id, { preset, enabled: true });
      return;
    }
    if (preset === NONE) return;
    asOneStep(() => {
      store.addEffect(layer?.id ?? addAdjustmentLayer(playback, 'filter'), 'filter', preset);
    });
  };

  return (
    <View style={styles.root}>
      <SearchHeader value={search} onChange={setSearch} placeholder="Search filters" />
      <PanelTabs
        tabs={TABS}
        value={search ? null : tab}
        onChange={(next) => {
          setSearch('');
          setTab(next);
        }}
      />
      {layer && effect ? (
        <View style={styles.slider}>
          <PropertySlider
            layerId={layer.id} path={effectPath(effect.id, 'intensity')} label="Strength" min={0} max={100} step={1} unit="%" defaultValue={80}
          />
        </View>
      ) : null}
      <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
        {tiles.length > 0 ? (
          <LiveGrid tiles={tiles} selected={[current]} onPress={pick} sample={sample} />
        ) : (
          <Hint>No filter has that name.</Hint>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({ root: { flex: 1 }, slider: { paddingHorizontal: 14, paddingTop: 4 } });
