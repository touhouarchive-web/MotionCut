import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { ANIMATION_GROUPS, ANIMATION_PRESETS } from '@/engine/animationPresets';
import { nextClip } from '@/engine/selectors';
import { TRANSITION_GROUPS, TRANSITION_LIST, type TransitionInfo } from '@/engine/transitionList';
import type { ClipAnimationSlot, Layer } from '@/engine/types';
import { useProjectStore } from '@/engine/useProjectStore';
import type { PictureRequest } from '@/layouts/effects/pictures/pictures';
import { TilePicture } from '@/layouts/effects/TilePicture';
import { animationPicture, transitionPicture } from '@/layouts/motionPictures';
import { usePlayback } from '@/media/PlaybackProvider';
import { Segmented, Slider, tokens, UnderlineTabs, useTheme } from '@/ui';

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
/** Plays a stretch once and returns to where the playhead was, unless someone took over meanwhile. */
function useShowOnce(): (from: number, length: number) => void {
  const { seek, play, pause, getTime, isPlaying } = usePlayback();
  const running = useRef<{ timer: ReturnType<typeof setTimeout>; back: number } | null>(null);
  useEffect(() => () => clearTimeout(running.current?.timer), []);
  return useCallback(
    (from, length) => {
      const back = running.current?.back ?? getTime();
      clearTimeout(running.current?.timer);
      seek(from);
      play();
      const timer = setTimeout(() => {
        running.current = null;
        const now = getTime();
        if (!isPlaying.value || now < from || now > from + length + 1) return;
        pause();
        seek(back);
      }, length * 1000);
      running.current = { timer, back };
    },
    [getTime, isPlaying, pause, play, seek],
  );
}

const seconds = (v: number) => `${v.toFixed(1)} s`;

export function AnimationsSection({ layerId }: SectionProps) {
  const layer = useLayer(layerId);
  useRailTarget(null);
  const next = useNextClip(layer);
  const [tab, setTab] = useState<Tab>('in');
  if (!layer) return null;
  const tabs = next ? [...SLOTS, { value: 'transition' as const, label: 'Next clip' }] : SLOTS;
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
  const showOnce = useShowOnce();
  const current = layer.animations[slot];
  const longest = Math.max(0.1, Math.min(slot === 'combo' ? 5 : layer.duration, 10));
  const presets = useMemo(() => ANIMATION_PRESETS.filter((p) => p.slot === slot), [slot]);

  const pick = (preset: string, duration: number) => {
    setClipAnimation(layer.id, slot, { preset, duration: Math.min(longest, current?.duration ?? duration) });
    // Show it at once: from where the animation starts.
    const now = getLayer(layer.id) ?? layer;
    const length = now.animations[slot]?.duration ?? duration;
    if (slot === 'out') showOnce(now.start + Math.max(0, now.duration - length - 0.2), length + 0.2);
    else showOnce(now.start, slot === 'in' ? Math.min(now.duration, length + 0.5) : Math.min(now.duration, Math.max(2, length * 2)));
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
      <MoveGrid
        groups={ANIMATION_GROUPS}
        moves={presets}
        selected={current?.preset ?? null}
        picture={animationPicture}
        onNone={() => setClipAnimation(layer.id, slot, null)}
        onPick={(p) => pick(p.id, p.defaultDuration)}
      />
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
  const showOnce = useShowOnce();
  const { transition } = layer;
  const longest = Math.max(0.1, Math.min(3, layer.duration, next.duration));
  const pick = (choice: TransitionInfo) => {
    const duration = Math.min(longest, transition?.duration ?? choice.seconds);
    setTransition(layer.id, { type: choice.id, duration });
    showOnce(Math.max(0, layer.start + layer.duration - duration / 2 - 0.3), duration + 0.6);
  };
  return (
    <View style={styles.group}>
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
      <MoveGrid
        groups={TRANSITION_GROUPS}
        moves={TRANSITION_LIST}
        selected={transition?.type ?? null}
        picture={transitionPicture}
        onNone={() => setTransition(layer.id, null)}
        onPick={pick}
      />
    </View>
  );
}

type Move = { id: string; label: string; icon: string; group: string };
const COLUMNS = 4;

/** Moves in groups, each with a picture of itself halfway. */
function MoveGrid<T extends Move>({ groups, moves, selected, picture, onNone, onPick }: {
  groups: readonly { id: string; label: string }[];
  moves: readonly T[];
  selected: string | null;
  picture: (move: T, side: number) => PictureRequest;
  onNone: () => void;
  onPick: (move: T) => void;
}) {
  const theme = useTheme();
  const [width, setWidth] = useState(0);
  const [group, setGroup] = useState(() => moves.find((m) => m.id === selected)?.group ?? 'basic');
  // The tile's own padding and frame, on both sides.
  const side = Math.floor(width / COLUMNS - tokens.space.xs * 2 - 10);
  const shown = useMemo(
    () => (side > 0 ? moves.filter((m) => m.group === group).map((move) => ({ move, request: picture(move, side) })) : []),
    [group, moves, picture, side],
  );
  const tabs = useMemo(
    () => groups.filter((g) => moves.some((m) => m.group === g.id)).map((g) => ({ value: g.id, label: g.label })),
    [groups, moves],
  );
  return (
    <View style={styles.group}>
      <UnderlineTabs options={tabs} value={group} onChange={setGroup} inset={tokens.space.sm} accessibilityLabel="Kind of move" />
      <View style={styles.grid} onLayout={(e) => setWidth(Math.round(e.nativeEvent.layout.width))}>
        {side > 0 ? <Tile width="25%" height={side + 32} icon="lucide:ban" label="None" selected={selected === null} onPress={onNone} /> : null}
        {shown.map(({ move, request }) => (
          <Tile
            key={move.id}
            width="25%"
            height={side + 32}
            label={move.label}
            selected={selected === move.id}
            onPress={() => onPick(move)}
            picture={
              <TilePicture request={request} width={side} height={side} radius={5} color={theme.bg} icon={move.icon} iconColor={theme.textDim} />
            }
          />
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  group: { gap: tokens.space.md },
  grid: { flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -tokens.space.xs },
});
