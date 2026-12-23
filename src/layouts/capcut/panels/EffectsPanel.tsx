import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { type LayoutChangeEvent, StyleSheet, View } from 'react-native';

import { EFFECT_CATEGORIES, type EffectCategory } from '@/engine/effectRegistry';
import { LOOK_GROUPS } from '@/engine/effects/looks';
import type { ID, Layer } from '@/engine/types';
import { useEditorStore } from '@/engine/useEditorStore';
import { useProjectStore } from '@/engine/useProjectStore';
import { usePlayback } from '@/media/PlaybackProvider';
import { toast, UnderlineTabs } from '@/ui';

import { type MenuItem, menuItems, searchMenu } from '../../effects/catalog';
import { loadMenu, rememberUse, useMenuStore } from '../../effects/menuStore';
import type { WallHandle } from '../../effects/Wall';
import { addAdjustmentLayer } from '../Dock/addContent';
import { asOneStep, getLayer, useLayer } from '../state/hooks';
import { effectChoices, type Target } from './effectChoices';
import { EffectDetails } from './effects/EffectDetails';
import { useStage } from './effects/stage';
import { type Shelf, Tiles } from './effects/Tiles';
import { knobsOf, stripHeight, TrialStrip } from './effects/TrialStrip';
import { useLoop } from './effects/useLoop';
import { useOneStep } from './effects/useOneStep';
import { WORN_HEIGHT, WornStrip } from './effects/WornStrip';
import { SearchHeader } from './frame';
import { Hint, type PanelProps } from './parts';

type Tab = 'favourites' | 'recent' | 'looks' | EffectCategory;
/** Opens where it was left, as long as the app runs. */
let lastTab: Tab = 'looks';

/**
 * What the last tap put on. The next tap swaps it, so that trying one after the
 * other doesn't pile them up. `madeLayer`: there was no clip for it, so it came
 * with an effect layer.
 */
type Trial = { item: MenuItem; layerId: ID; effects: ID[]; madeLayer: boolean };

function targetOf(layer: Layer | null): Target {
  if (!layer || layer.type === 'adjustment') return 'picture';
  return layer.type === 'video' || layer.type === 'image' ? 'media' : 'cutout';
}

export function EffectsPanel({ layerId }: PanelProps) {
  const layer = useLayer(layerId);
  const playback = usePlayback();
  const loop = useLoop();
  const { begin, end } = useOneStep();
  const [tab, setTab] = useState<Tab>(lastTab);
  const [search, setSearch] = useState('');
  const [details, setDetails] = useState<ID | null>(null);
  const [tried, setTried] = useState<Trial | null>(null);
  const [room, setRoom] = useState(0);
  const wall = useRef<WallHandle>(null);
  const stage = useStage(layer);
  useEffect(() => void loadMenu(), []);

  const { effects, looks, filters } = effectChoices(targetOf(layer));
  // Undo, or another clip, ends the trial.
  const worn = tried && layer?.id === tried.layerId ? layer.effects.filter((e) => tried.effects.includes(e.id)) : [];
  const trial = tried && worn.length > 0 ? tried : null;

  const loaded = useMenuStore((s) => s.loaded);
  const forText = layer?.type === 'text';
  const shelves = useMemo<Shelf[]>(() => {
    const all = [...effects, ...looks, ...filters];
    if (search.trim()) return [{ label: null, items: searchMenu(all, search) }];
    // As they were when the tab opened: tiles must not move under the finger.
    const { favourites, recent } = useMenuStore.getState();
    const saved = (ids: string[]) => [{ label: null, items: menuItems(ids).filter((item) => all.includes(item)) }];
    if (tab === 'favourites') return saved(favourites);
    if (tab === 'recent') return saved(recent);
    if (tab === 'looks') {
      const groups = LOOK_GROUPS.map((g) => ({ id: g.id, label: g.label, items: looks.filter((item) => item.group === g.id) })).filter((g) => g.items.length > 0);
      return forText ? [...groups.filter((g) => g.id === 'text'), ...groups.filter((g) => g.id !== 'text')] : groups;
    }
    return [{ label: null, items: effects.filter((item) => item.group === tab) }];
    // `loaded`: the saved lists have arrived.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, search, effects, looks, filters, forText, loaded]);
  const empty = shelves.every((s) => s.items.length === 0);

  const tabs = useMemo(
    () => [
      { value: 'favourites' as Tab, icon: 'lucide:heart', accessibilityLabel: 'Favourites' },
      { value: 'recent' as Tab, icon: 'lucide:clock', accessibilityLabel: 'Used lately' },
      { value: 'looks' as Tab, label: 'Looks' },
      ...EFFECT_CATEGORIES.filter((c) => effects.some((item) => item.group === c.id)).map((c) => ({ value: c.id as Tab, label: c.short })),
    ],
    [effects],
  );

  const knobs = trial ? knobsOf(trial.item, worn, room >= 268 ? 3 : 2) : [];
  const covered = trial ? stripHeight(knobs.length) : layer && layer.effects.length > 0 ? WORN_HEIGHT : 0;

  const latest = useRef({ layer, trial, covered });
  latest.current = { layer, trial, covered };

  const press = useCallback(
    (item: MenuItem) => {
      const { layer: target, trial: before } = latest.current;
      if (before?.item.id === item.id) {
        setDetails(before.effects[0] ?? null);
        return;
      }
      const store = useProjectStore.getState();
      begin();
      const next = asOneStep((): Trial => {
        const madeLayer = before?.madeLayer ?? !target;
        const id = target?.id ?? addAdjustmentLayer(playback, 'effect');
        return { item, layerId: id, effects: store.applyEffects(id, item.steps, before?.effects), madeLayer };
      });
      if (next.effects.length === 0) {
        toast('This clip is locked', { kind: 'error' });
        return;
      }
      setTried(next);
      void rememberUse(item.id);
      const now = getLayer(next.layerId);
      if (now) loop(now);
    },
    [begin, loop, playback],
  );
  const pressNone = useCallback(() => {
    const { layer: target, trial: before } = latest.current;
    if (!target) return;
    const store = useProjectStore.getState();
    begin();
    if (before?.madeLayer) {
      store.removeLayers([target.id]);
      useEditorStore.getState().select(null);
    } else {
      // First what is being tried goes, then, with another tap, what the clip had.
      store.applyEffects(target.id, [], before ? before.effects : target.effects.map((e) => e.id));
    }
    setTried(null);
  }, [begin]);

  const keep = () => {
    end();
    setTried(null);
    toast('Kept. The next one goes on top.');
  };

  // The strip covers the lower tiles; the one that was tapped has to stay in sight.
  const triedId = trial?.item.id;
  useEffect(() => {
    if (!triedId) return;
    let row = 0;
    for (const [i, { label, items }] of shelves.entries()) {
      if (label !== null) row++;
      const at = items.findIndex((item) => item.id === triedId);
      const shift = i === 0 && !search ? 1 : 0;
      if (at >= 0) {
        wall.current?.reveal(row + Math.floor((at + shift) / 4), latest.current.covered);
        return;
      }
      row += Math.ceil((items.length + shift) / 4);
    }
    // Only a new trial moves the list.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [triedId]);

  const selected = useMemo(
    () => [...(trial ? [trial.item.id] : []), ...(layer?.effects ?? []).filter((e) => !trial?.effects.includes(e.id)).map((e) => (e.type === 'filter' ? `filter:${e.preset}` : e.type))],
    [layer?.effects, trial],
  );

  if (layer && details && layer.effects.some((e) => e.id === details)) {
    return <EffectDetails layer={layer} first={details} onBack={() => setDetails(null)} />;
  }
  return (
    <View style={styles.root}>
      <SearchHeader value={search} onChange={setSearch} placeholder={`Search ${effects.length + looks.length + filters.length} effects and looks`} />
      <View style={styles.tabs}>
        <UnderlineTabs
          options={tabs}
          value={search.trim() ? ('' as Tab) : tab}
          onChange={(next) => {
            setSearch('');
            setTab(next);
            lastTab = next;
          }}
          divider={false}
        />
      </View>
      <View style={styles.root} onLayout={(e: LayoutChangeEvent) => setRoom(e.nativeEvent.layout.height)}>
        {empty ? (
          <Hint icon={search ? undefined : tab === 'favourites' ? 'lucide:heart' : undefined}>
            {search ? 'Nothing matches that.' : tab === 'favourites' ? 'Hold a tile to keep it here.' : 'What you use shows up here.'}
          </Hint>
        ) : (
          <Tiles
            ref={wall}
            key={search ? 'search' : tab}
            shelves={shelves}
            onNone={search ? undefined : pressNone}
            onPress={press}
            selected={selected}
            tuned={triedId}
            stage={stage}
            covered={covered}
          />
        )}
        {trial ? (
          <TrialStrip layerId={trial.layerId} knobs={knobs} onMore={() => setDetails(trial.effects[0] ?? null)} onKeep={keep} />
        ) : layer && layer.effects.length > 0 ? (
          <WornStrip effects={layer.effects} onOpen={setDetails} />
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  tabs: { borderBottomWidth: StyleSheet.hairlineWidth, borderColor: '#3A3A3C' },
});
