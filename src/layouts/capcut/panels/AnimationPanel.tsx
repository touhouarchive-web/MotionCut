import { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { ScrollView } from 'react-native-gesture-handler';

import { ANIMATION_GROUPS, ANIMATION_PRESETS, type AnimationGroup } from '@/engine/animationPresets';
import type { ClipAnimationSlot, Layer } from '@/engine/types';
import { useProjectStore } from '@/engine/useProjectStore';
import { formatDuration, haptics } from '@/ui';

import { useGesture, useLayer } from '../state/hooks';
import { PanelTabs, SubTabs, type TabOption, usePanelTab } from './frame';
import { LiveGrid } from './live/LiveGrid';
import { type LiveTile, pictureScene, SCENE_SECONDS, textScene } from './live/scenes';
import { useSample } from './live/useSample';
import { FieldSlider, type PanelProps } from './parts';
import { useDemoPlayback } from './useDemoPlayback';

const SLOTS: TabOption<ClipAnimationSlot>[] = [
  { value: 'in', label: 'In' },
  { value: 'out', label: 'Out' },
  { value: 'combo', label: 'Combo' },
];
const NONE = 'none';
/** Part of the way through: the move is well under way and the picture still easy to make out. */
const MOMENT: Record<ClipAnimationSlot, number> = { in: 0.3, out: 0.62, combo: 0.2 };
const GROUPS: TabOption<AnimationGroup>[] = ANIMATION_GROUPS.map((g) => ({ value: g.id, label: g.label }));
const groupOf = (preset: string | undefined): AnimationGroup => ANIMATION_PRESETS.find((p) => p.id === preset)?.group ?? 'basic';

export function AnimationPanel({ layerId }: PanelProps) {
  const layer = useLayer(layerId);
  const used = SLOTS.find((s) => layer?.animations[s.value])?.value ?? 'in';
  const [slot, setSlot] = usePanelTab(SLOTS, used);
  if (!layer) return null;
  return (
    <View style={styles.root}>
      <PanelTabs tabs={SLOTS} value={slot} onChange={setSlot} tick />
      <AnimationChoices key={slot} layer={layer} slot={slot} />
    </View>
  );
}

/** Every move of one kind, caught mid-way on the clip's own picture or on letters. */
export function AnimationChoices({ layer, slot }: { layer: Layer; slot: ClipAnimationSlot }) {
  const gesture = useGesture();
  const demo = useDemoPlayback();
  const sample = useSample(layer);
  const words = layer.type === 'text';
  const width = sample?.width() ?? 1;
  const height = sample?.height() ?? 1;
  const groups = GROUPS.filter((g) => ANIMATION_PRESETS.some((p) => p.slot === slot && p.group === g.value));
  const [chosen, setGroup] = useState(() => groupOf(layer.animations[slot]?.preset));
  // A caller may show another slot in the same place, and not every slot has every group.
  const group = groups.some((g) => g.value === chosen) ? chosen : (groups[0]?.value ?? 'basic');

  const tiles = useMemo(() => {
    const moves = ANIMATION_PRESETS.filter((p) => p.slot === slot && p.group === group).map((preset): LiveTile => {
      const seconds = slot === 'combo' ? preset.defaultDuration : 1;
      const dress = (l: Layer) => {
        l.animations[slot] = { preset: preset.id, duration: seconds };
      };
      const at = MOMENT[slot] * seconds;
      return {
        id: preset.id,
        label: preset.label,
        time: slot === 'out' ? SCENE_SECONDS - seconds + at : at,
        scene: words ? textScene(dress) : pictureScene({ width, height }, dress, true),
      };
    });
    return [{ id: NONE, label: 'None', scene: null, time: 0 }, ...moves];
  }, [slot, group, words, width, height]);

  const current = layer.animations[slot];
  const otherEnd = slot === 'in' ? layer.animations.out : slot === 'out' ? layer.animations.in : null;
  const longest = Math.max(0.1, layer.duration - (otherEnd?.duration ?? 0));
  const { setClipAnimation } = useProjectStore.getState();

  /** Plays the part of the clip that just changed. */
  const show = (seconds: number) => {
    const end = layer.start + layer.duration;
    if (slot === 'out') demo.play(Math.max(layer.start, end - seconds - 0.15), end);
    else demo.play(layer.start, Math.min(end, layer.start + seconds + 0.25));
  };
  const pick = (id: string) => {
    haptics.tick();
    if (id === NONE) {
      setClipAnimation(layer.id, slot, null);
      return;
    }
    const usual = ANIMATION_PRESETS.find((p) => p.id === id)?.defaultDuration ?? 0.5;
    const seconds = Math.min(current?.duration ?? usual, longest);
    setClipAnimation(layer.id, slot, { preset: id, duration: seconds });
    show(seconds);
  };

  return (
    <View style={styles.root}>
      <SubTabs tabs={groups} value={group} onChange={setGroup} />
      <ScrollView key={group} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
        <LiveGrid tiles={tiles} selected={[current?.preset ?? NONE]} onPress={pick} sample={sample} framed={words} />
      </ScrollView>
      {current ? (
        <View style={styles.length}>
          <FieldSlider
            label={slot === 'combo' ? 'Loop length' : 'Duration'}
            value={Math.min(current.duration, longest)}
            min={0.1}
            max={longest}
            step={0.05}
            format={formatDuration}
            onBegin={gesture.begin}
            onChange={(duration) => setClipAnimation(layer.id, slot, { ...current, duration })}
            onEnd={(duration) => {
              gesture.end();
              show(duration);
            }}
          />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  length: { paddingHorizontal: 14, borderTopWidth: StyleSheet.hairlineWidth, borderColor: '#3A3A3C' },
});
