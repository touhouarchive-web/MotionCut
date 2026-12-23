import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { ANIMATION_PRESETS } from '@/engine/animationPresets';
import { nextClip } from '@/engine/selectors';
import type { ClipAnimationSlot, Layer, TransitionType } from '@/engine/types';
import { useProjectStore } from '@/engine/useProjectStore';
import { usePlayback } from '@/media/PlaybackProvider';
import { Segmented, Slider, tokens, Txt } from '@/ui';

import { TRANSITIONS } from '../common/layerInfo';
import { Label, Stack, Tile } from '../common/parts';
import { getLayer, useActiveComp, useFps, useLayer } from '../common/project';
import { useRailTarget } from '../Dock/rail';
import type { SectionProps } from './types';

type Tab = ClipAnimationSlot | 'transition';
const SLOTS: { value: Tab; label: string }[] = [
  { value: 'in', label: 'In' },
  { value: 'out', label: 'Out' },
  { value: 'combo', label: 'Loop' },
];
const seconds = (v: number) => `${v.toFixed(1)} s`;

export function AnimationsSection({ layerId }: SectionProps) {
  const layer = useLayer(layerId);
  useRailTarget(null);
  const next = useNextClip(layer);
  const [tab, setTab] = useState<Tab>('in');
  if (!layer) return null;
  const tabs = next ? [...SLOTS, { value: 'transition' as const, label: 'To next clip' }] : SLOTS;
  const shown = tab === 'transition' && !next ? 'in' : tab;
  return (
    <Stack>
      <Segmented options={tabs} value={shown} onChange={setTab} size="sm" accessibilityLabel="When the animation runs" />
      {shown === 'transition' && next ? <TransitionTab layer={layer} next={next} /> : null}
      {shown !== 'transition' ? <PresetTab key={shown} layer={layer} slot={shown} /> : null}
    </Stack>
  );
}

function PresetTab({ layer, slot }: { layer: Layer; slot: ClipAnimationSlot }) {
  const { setClipAnimation, beginGesture, endGesture } = useProjectStore.getState();
  const { seek, play } = usePlayback();
  const current = layer.animations[slot];
  const longest = Math.max(0.1, Math.min(slot === 'combo' ? 5 : layer.duration, 10));
  const presets = ANIMATION_PRESETS.filter((p) => p.slot === slot);

  const pick = (preset: string, duration: number) => {
    setClipAnimation(layer.id, slot, { preset, duration: Math.min(longest, current?.duration ?? duration) });
    // Show it at once: from where the animation starts.
    const now = getLayer(layer.id) ?? layer;
    seek(slot === 'out' ? now.start + Math.max(0, now.duration - (now.animations.out?.duration ?? duration) - 0.2) : now.start);
    play();
  };

  return (
    <View style={styles.group}>
      {current ? (
        <View>
          <Label>{slot === 'combo' ? 'Length of one loop' : 'Length'}</Label>
          <Slider
            value={Math.min(current.duration, longest)}
            min={0.1}
            max={longest}
            step={0.1}
            format={seconds}
            onBegin={beginGesture}
            onChange={(duration) => setClipAnimation(layer.id, slot, { preset: current.preset, duration })}
            onEnd={endGesture}
            accessibilityLabel="Animation length"
          />
        </View>
      ) : null}
      <View style={styles.grid}>
        <Tile width="25%" height={64} icon="lucide:ban" label="None" selected={!current} onPress={() => setClipAnimation(layer.id, slot, null)} />
        {presets.map((p) => (
          <Tile key={p.id} width="25%" height={64} icon={p.icon} label={p.label} selected={current?.preset === p.id} onPress={() => pick(p.id, p.defaultDuration)} />
        ))}
      </View>
    </View>
  );
}

function useNextClip(layer: Layer | null): Layer | null {
  const comp = useActiveComp();
  const fps = useFps();
  return layer && comp && layer.type !== 'audio' ? nextClip(comp, layer, fps) : null;
}

function TransitionTab({ layer, next }: { layer: Layer; next: Layer }) {
  const { setTransition, beginGesture, endGesture } = useProjectStore.getState();
  const { seek, play } = usePlayback();
  const { transition } = layer;
  const longest = Math.max(0.1, Math.min(3, layer.duration, next.duration));
  const pick = (type: TransitionType) => {
    const duration = Math.min(longest, transition?.duration ?? 0.6);
    setTransition(layer.id, { type, duration });
    seek(Math.max(0, layer.start + layer.duration - duration / 2 - 0.3));
    play();
  };
  return (
    <View style={styles.group}>
      <Txt dim>Blends this clip into the one after it on the same track.</Txt>
      {transition ? (
        <Slider
          value={Math.min(transition.duration, longest)}
          min={0.1}
          max={longest}
          step={0.1}
          format={seconds}
          onBegin={beginGesture}
          onChange={(duration) => setTransition(layer.id, { type: transition.type, duration })}
          onEnd={endGesture}
          accessibilityLabel="Transition length"
        />
      ) : null}
      <View style={styles.grid}>
        <Tile width="25%" height={64} icon="lucide:ban" label="None" selected={!transition} onPress={() => setTransition(layer.id, null)} />
        {TRANSITIONS.map((t) => (
          <Tile key={t.id} width="25%" height={64} icon={t.icon} label={t.label} selected={transition?.type === t.id} onPress={() => pick(t.id)} />
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  group: { gap: tokens.space.md },
  grid: { flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -tokens.space.xs },
});
