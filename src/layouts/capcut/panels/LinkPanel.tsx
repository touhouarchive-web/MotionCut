import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import type { Composition, ID, Layer, MatteMode } from '@/engine/types';
import { useProjectStore } from '@/engine/useProjectStore';
import { Segmented, TileGrid } from '@/ui';

import { LAYER_TYPE_ICON } from '../Dock/dockConfig';
import { useComp, useLayer } from '../state/hooks';
import { clipLabel } from '../Timeline/clipLook';
import { PanelTabs } from './frame';
import { Hint, type PanelProps } from './parts';

type Tab = 'parent' | 'matte';
const MODES: { value: MatteMode; label: string }[] = [
  { value: 'alpha', label: 'Inside' },
  { value: 'alphaInverted', label: 'Outside' },
  { value: 'luma', label: 'Bright' },
  { value: 'lumaInverted', label: 'Dark' },
];

/** Following a layer that follows this one would be a loop. */
export function followsLayer(comp: Composition, candidate: Layer, id: ID): boolean {
  const seen = new Set<ID>();
  let at: Layer | undefined = candidate;
  while (at && !seen.has(at.id)) {
    if (at.id === id) return true;
    seen.add(at.id);
    at = at.parentId ? comp.layers[at.parentId] : undefined;
  }
  return false;
}

export function LinkPanel({ layerId }: PanelProps) {
  const layer = useLayer(layerId);
  const comp = useComp();
  const [tab, setTab] = useState<Tab>('parent');
  if (!layer || !comp) return null;

  const store = useProjectStore.getState();
  const canMatte = layer.type !== 'camera' && layer.type !== 'null';
  const others = Object.values(comp.layers)
    .filter((l) => l.id !== layer.id && l.type !== 'audio')
    .sort((a, b) => a.start - b.start);
  const parents = others.filter((l) => l.type !== 'adjustment' && l.type !== 'camera' && !followsLayer(comp, l, layer.id));
  const mattes = others.filter((l) => l.type !== 'adjustment' && l.type !== 'camera' && l.type !== 'null');
  const list = tab === 'parent' ? parents : mattes;
  const current = tab === 'parent' ? layer.parentId : (layer.matte?.layerId ?? null);

  const pick = (id: ID | null) => {
    if (tab === 'parent') store.setParent(layer.id, id);
    else store.setMatte(layer.id, id ? { layerId: id, mode: layer.matte?.mode ?? 'alpha' } : null);
  };

  return (
    <View style={styles.root}>
      <PanelTabs
        tabs={[
          { value: 'parent', label: 'Move with' },
          ...(canMatte ? [{ value: 'matte' as const, label: 'Show inside' }] : []),
        ]}
        value={tab}
        onChange={setTab}
        tick
      />
      {list.length === 0 ? (
        <Hint icon="lucide:link">Add another layer first, then link this one to it.</Hint>
      ) : (
        <TileGrid
          items={list.map((l) => ({ id: l.id, label: clipLabel(l), icon: LAYER_TYPE_ICON[l.type] }))}
          noneLabel="None"
          selectedId={current}
          onSelect={(choice) => pick(choice?.id ?? null)}
          header={
            <View style={styles.header}>
              <Hint>
                {tab === 'parent'
                  ? 'This layer moves, turns and scales with the one you pick.'
                  : 'This layer shows only where the one you pick is.'}
              </Hint>
              {tab === 'matte' && layer.matte ? (
                <Segmented
                  options={MODES}
                  value={layer.matte.mode}
                  size="sm"
                  onChange={(mode) => layer.matte && store.setMatte(layer.id, { ...layer.matte, mode })}
                />
              ) : null}
            </View>
          }
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({ root: { flex: 1 }, header: { paddingBottom: 12 } });
