import { useMemo, useState } from 'react';
import { ScrollView } from 'react-native-gesture-handler';

import { createEffect } from '@/engine/factories';
import { effectPath } from '@/engine/propertyPath';
import type { TextLayer } from '@/engine/types';
import { useProjectStore } from '@/engine/useProjectStore';
import { usePlayback } from '@/media/PlaybackProvider';
import { haptics } from '@/ui';

import { asOneStep } from '../../state/hooks';
import { SubTabs, type TabOption } from '../frame';
import { LiveGrid } from '../live/LiveGrid';
import { type LiveTile, textScene } from '../live/scenes';
import { matchingPreset, PRESET_EFFECTS, presetEffects, presetStyle, TEXT_PRESETS, type TextPreset } from './presets';

type Group = 'all' | TextPreset['group'];
const GROUPS: TabOption<Group>[] = [
  { value: 'all', label: 'All' },
  { value: 'basic', label: 'Basic' },
  { value: 'bold', label: 'Bold' },
  { value: 'glow', label: 'Glow' },
  { value: 'label', label: 'Label' },
  { value: 'script', label: 'Handwritten' },
];

function presetTile(preset: TextPreset): LiveTile {
  return {
    id: preset.id,
    label: '',
    time: 0,
    scene: textScene((layer) => {
      const size = preset.fontFamily === 'Press Start 2P' ? 230 : preset.background ? 330 : 400;
      Object.assign(layer.text, presetStyle(preset, size));
      layer.text.fontSize.value = size;
      layer.effects = presetEffects(preset, size).map(({ type, params }) => {
        const effect = createEffect(type);
        for (const [key, value] of Object.entries(params)) {
          const param = effect.params[key];
          if (param) (param as { value: number | string }).value = value;
        }
        return effect;
      });
    }),
  };
}

export function PresetTab({ layer }: { layer: TextLayer }) {
  const playback = usePlayback();
  const [group, setGroup] = useState<Group>('all');
  const tiles = useMemo(
    () => TEXT_PRESETS.filter((p) => group === 'all' || p.group === group).map(presetTile),
    [group],
  );
  const current = matchingPreset(layer.text, layer.effects);

  const apply = (id: string) => {
    const preset = TEXT_PRESETS.find((p) => p.id === id);
    if (!preset) return;
    haptics.tick();
    const size = layer.text.fontSize.value;
    asOneStep(() => {
      const store = useProjectStore.getState();
      store.updateTextStyle(layer.id, presetStyle(preset, size));
      for (const old of layer.effects) if (PRESET_EFFECTS.includes(old.type)) store.removeEffect(layer.id, old.id);
      for (const { type, params } of presetEffects(preset, size)) {
        const effectId = store.addEffect(layer.id, type);
        const values = Object.fromEntries(Object.entries(params).map(([key, value]) => [effectPath(effectId, key), value]));
        store.setProperties(layer.id, values, playback.getTime());
      }
    });
  };

  return (
    <>
      <SubTabs tabs={GROUPS} value={group} onChange={setGroup} />
      <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
        <LiveGrid tiles={tiles} selected={current ? [current] : []} onPress={apply} framed />
      </ScrollView>
    </>
  );
}
