import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import type { FilterGroup } from '@/engine/effectRegistry';
import { effectPath } from '@/engine/propertyPath';
import { useProjectStore } from '@/engine/useProjectStore';
import { usePlayback } from '@/media/PlaybackProvider';
import { PropertySlider, UnderlineTabs } from '@/ui';

import { FILTER_GROUPS, FILTER_ITEMS, type MenuItem, menuItems, searchMenu } from '../../effects/catalog';
import { loadMenu, rememberUse, useMenuStore } from '../../effects/menuStore';
import { addAdjustmentLayer } from '../Dock/addContent';
import { look } from '../look';
import { asOneStep, useLayer } from '../state/hooks';
import { useStage } from './effects/stage';
import { type Shelf, Tiles } from './effects/Tiles';
import { useOneStep } from './effects/useOneStep';
import { SearchHeader } from './frame';
import { Hint, type PanelProps } from './parts';

type Tab = 'favourites' | 'recent' | 'all' | FilterGroup;
const GROUPS = FILTER_GROUPS.map((g) => ({ ...g, items: FILTER_ITEMS.filter((item) => item.group === g.id) })).filter((g) => g.items.length > 0);
const TABS: { value: Tab; label?: string; icon?: string; accessibilityLabel?: string }[] = [
  { value: 'favourites', icon: 'lucide:heart', accessibilityLabel: 'Favourites' },
  { value: 'recent', icon: 'lucide:clock', accessibilityLabel: 'Used lately' },
  { value: 'all', label: 'All' },
  ...GROUPS.map((g) => ({ value: g.id, label: g.label })),
];
const STRENGTH = 48;

export function FiltersPanel({ layerId }: PanelProps) {
  const layer = useLayer(layerId);
  const playback = usePlayback();
  const { begin } = useOneStep();
  const [tab, setTab] = useState<Tab>('all');
  const [search, setSearch] = useState('');
  const stage = useStage(layer);
  useEffect(() => void loadMenu(), []);
  const loaded = useMenuStore((s) => s.loaded);

  const effect = layer?.effects.find((e) => e.type === 'filter') ?? null;
  const current = effect?.enabled && effect.preset && effect.preset !== 'none' ? `filter:${effect.preset}` : null;
  const selected = useMemo(() => (current ? [current] : []), [current]);

  const shelves = useMemo<Shelf[]>(() => {
    if (search.trim()) return [{ label: null, items: searchMenu(FILTER_ITEMS, search) }];
    // As they were when the tab opened: tiles must not move under the finger.
    const { favourites, recent } = useMenuStore.getState();
    const saved = (ids: string[]) => [{ label: null, items: menuItems(ids).filter((item) => item.kind === 'filter') }];
    if (tab === 'favourites') return saved(favourites);
    if (tab === 'recent') return saved(recent);
    return tab === 'all' ? GROUPS : [{ label: null, items: GROUPS.find((g) => g.id === tab)?.items ?? [] }];
    // `loaded`: the saved lists have arrived.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, search, loaded]);
  const empty = shelves.every((s) => s.items.length === 0);

  const latest = useRef({ layer, effect });
  latest.current = { layer, effect };
  const pick = useCallback(
    (item: MenuItem) => {
      const { layer: target, effect: worn } = latest.current;
      const store = useProjectStore.getState();
      const preset = item.steps[0]?.preset ?? null;
      begin();
      // The one that is there changes its look and keeps its strength and keyframes.
      if (target && worn) store.updateEffect(target.id, worn.id, { preset, enabled: true });
      else asOneStep(() => void store.addEffect(target?.id ?? addAdjustmentLayer(playback, 'filter'), 'filter', preset));
      void rememberUse(item.id);
    },
    [begin, playback],
  );
  const pickNone = useCallback(() => {
    const { layer: target, effect: worn } = latest.current;
    if (!target || !worn) return;
    begin();
    useProjectStore.getState().removeEffect(target.id, worn.id);
  }, [begin]);

  return (
    <View style={styles.root}>
      <SearchHeader value={search} onChange={setSearch} placeholder={`Search ${FILTER_ITEMS.length} filters`} />
      <View style={styles.tabs}>
        <UnderlineTabs
          options={TABS}
          value={search.trim() ? ('' as Tab) : tab}
          onChange={(next) => {
            setSearch('');
            setTab(next);
          }}
          divider={false}
        />
      </View>
      <View style={styles.root}>
        {empty ? (
          <Hint icon={!search && tab === 'favourites' ? 'lucide:heart' : undefined}>
            {search ? 'No filter matches that.' : tab === 'favourites' ? 'Hold a tile to keep it here.' : 'What you use shows up here.'}
          </Hint>
        ) : (
          <Tiles
            key={search ? 'search' : tab}
            shelves={shelves}
            onNone={search ? undefined : pickNone}
            onPress={pick}
            selected={selected}
            stage={stage}
            covered={layer && effect ? STRENGTH : 0}
          />
        )}
        {layer && effect ? (
          <View style={styles.strip}>
            <PropertySlider
              layerId={layer.id} path={effectPath(effect.id, 'intensity')} label="Strength" min={0} max={100} step={1} unit="%" defaultValue={80}
            />
          </View>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  tabs: { borderBottomWidth: StyleSheet.hairlineWidth, borderColor: '#3A3A3C' },
  strip: {
    position: 'absolute', left: 0, right: 0, bottom: 0, height: STRENGTH, justifyContent: 'center', paddingHorizontal: 14,
    backgroundColor: look.panel, borderTopWidth: StyleSheet.hairlineWidth, borderColor: '#444548',
  },
});
