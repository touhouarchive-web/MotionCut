import { StyleSheet, View } from 'react-native';

import type { TransitionType } from '@/engine/types';
import { useProjectStore } from '@/engine/useProjectStore';
import { usePlayback } from '@/media/PlaybackProvider';
import { Button, formatDuration, haptics, TileGrid, toast } from '@/ui';

import { asOneStep, useComp, useFps, useGesture, useLayer } from '../state/hooks';
import { sortedClips, touchingCuts } from '../Timeline/lanes';
import { FieldSlider, Hint, type PanelProps } from './parts';

const TYPES: { id: TransitionType; label: string; icon: string }[] = [
  { id: 'dissolve', label: 'Dissolve', icon: 'lucide:blend' },
  { id: 'fadeBlack', label: 'Via black', icon: 'lucide:moon' },
  { id: 'fadeWhite', label: 'Via white', icon: 'lucide:sun' },
  { id: 'slideLeft', label: 'Slide left', icon: 'lucide:arrow-left' },
  { id: 'slideRight', label: 'Slide right', icon: 'lucide:arrow-right' },
  { id: 'slideUp', label: 'Slide up', icon: 'lucide:arrow-up' },
  { id: 'slideDown', label: 'Slide down', icon: 'lucide:arrow-down' },
  { id: 'wipeLeft', label: 'Wipe left', icon: 'lucide:arrow-left-to-line' },
  { id: 'wipeRight', label: 'Wipe right', icon: 'lucide:arrow-right-to-line' },
  { id: 'zoomIn', label: 'Zoom in', icon: 'lucide:zoom-in' },
  { id: 'zoomOut', label: 'Zoom out', icon: 'lucide:zoom-out' },
  { id: 'spin', label: 'Spin', icon: 'lucide:rotate-cw' },
  { id: 'blur', label: 'Blur', icon: 'lucide:wind' },
];
const DEFAULT_SECONDS = 0.5;

/** Opened from the button on a cut; `layerId` is the clip before it. */
export function TransitionPanel({ layerId }: PanelProps) {
  const layer = useLayer(layerId);
  const comp = useComp();
  const fps = useFps();
  const gesture = useGesture();
  const playback = usePlayback();
  if (!layer || !comp) return null;

  const cuts = touchingCuts(sortedClips(comp, layer.trackId), fps);
  const cut = cuts.find((c) => c.left.id === layer.id);
  if (!cut) return <Hint>These clips no longer touch, so there is no cut to put a transition on.</Hint>;

  const { setTransition } = useProjectStore.getState();
  const longest = (c: (typeof cuts)[number]) => Math.max(0.1, Math.min(3, c.left.duration, c.right.duration));
  const current = layer.transition;
  const showCut = () => playback.seek(cut.time);

  return (
    <View style={styles.root}>
      <View style={styles.top}>
        <FieldSlider
          label="Duration"
          value={Math.min(current?.duration ?? DEFAULT_SECONDS, longest(cut))}
          min={0.1}
          max={longest(cut)}
          step={0.05}
          disabled={!current}
          format={formatDuration}
          onBegin={gesture.begin}
          onChange={(duration) => current && setTransition(layer.id, { ...current, duration })}
          onEnd={gesture.end}
        />
      </View>
      <TileGrid
        items={TYPES}
        noneLabel="None"
        selectedId={current?.type ?? null}
        onSelect={(choice) => {
          haptics.tick();
          const duration = Math.min(current?.duration ?? DEFAULT_SECONDS, longest(cut));
          setTransition(layer.id, choice ? { type: choice.id, duration } : null);
          if (choice) showCut();
        }}
      />
      {cuts.length > 1 ? (
        <View style={styles.foot}>
          <Button
            full
            label="Use on every cut"
            icon="lucide:copy-check"
            onPress={() => {
              asOneStep(() => {
                for (const c of cuts) {
                  setTransition(c.left.id, current ? { ...current, duration: Math.min(current.duration, longest(c)) } : null);
                }
              });
              toast(current ? `Added to ${cuts.length} cuts` : 'Transitions removed');
            }}
          />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  top: { paddingHorizontal: 14, paddingTop: 6 },
  foot: { paddingHorizontal: 14, paddingVertical: 8 },
});
