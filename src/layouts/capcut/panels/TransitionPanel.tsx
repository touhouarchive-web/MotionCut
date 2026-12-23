import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { ScrollView } from 'react-native-gesture-handler';

import { TRANSITION_GROUPS, TRANSITION_LIST, type TransitionGroup, type TransitionInfo, transitionInfo } from '@/engine/transitionList';
import { useProjectStore } from '@/engine/useProjectStore';
import { TilePicture } from '@/layouts/effects/TilePicture';
import { transitionPicture } from '@/layouts/motionPictures';
import { Button, capcutTheme as theme, formatDuration, haptics, Icon, toast, Txt } from '@/ui';

import { look } from '../look';
import { asOneStep, useComp, useFps, useGesture, useLayer } from '../state/hooks';
import { sortedClips, touchingCuts } from '../Timeline/lanes';
import { PanelTabs, type TabOption } from './frame';
import { FieldSlider, Hint, type PanelProps } from './parts';
import { useDemoPlayback } from './useDemoPlayback';

const TABS: TabOption<TransitionGroup>[] = TRANSITION_GROUPS.map((g) => ({ value: g.id, label: g.label }));
// The same proportions as the other grids of tiles.
const COLUMNS = 4;
const MARGIN = 14;
const RADIUS = 8;

/** Opened from the button on a cut; `layerId` is the clip before it. */
export function TransitionPanel({ layerId }: PanelProps) {
  const layer = useLayer(layerId);
  const comp = useComp();
  const fps = useFps();
  const gesture = useGesture();
  const demo = useDemoPlayback();
  const [group, setGroup] = useState<TransitionGroup>(() => (layer?.transition ? transitionInfo(layer.transition.type).group : 'basic'));
  if (!layer || !comp) return null;

  const cuts = touchingCuts(sortedClips(comp, layer.trackId), fps);
  const cut = cuts.find((c) => c.left.id === layer.id);
  if (!cut) return <Hint>These clips no longer touch, so there is no cut to put a transition on.</Hint>;

  const { setTransition } = useProjectStore.getState();
  const longest = (c: (typeof cuts)[number]) => Math.max(0.1, Math.min(3, c.left.duration, c.right.duration));
  const current = layer.transition;
  const show = (seconds: number) => demo.play(Math.max(0, cut.time - seconds / 2 - 0.25), cut.time + seconds / 2 + 0.25);
  const pick = (choice: TransitionInfo | null) => {
    haptics.tick();
    if (!choice) {
      setTransition(layer.id, null);
      return;
    }
    const duration = Math.min(current?.duration ?? choice.seconds, longest(cut));
    setTransition(layer.id, { type: choice.id, duration });
    show(duration);
  };

  return (
    <View style={styles.root}>
      <View style={styles.top}>
        <FieldSlider
          label="Duration"
          value={Math.min(current?.duration ?? 0.5, longest(cut))}
          min={0.1}
          max={longest(cut)}
          step={0.05}
          disabled={!current}
          format={formatDuration}
          onBegin={gesture.begin}
          onChange={(duration) => current && setTransition(layer.id, { ...current, duration })}
          onEnd={(duration) => {
            gesture.end();
            show(duration);
          }}
        />
      </View>
      <PanelTabs tabs={TABS} value={group} onChange={setGroup} />
      <ScrollView key={group} style={styles.root} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
        <Tiles group={group} selected={current?.type ?? null} onPick={pick} />
      </ScrollView>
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

/** The transitions of one group, each caught halfway, after a tile that takes the transition away. */
function Tiles({ group, selected, onPick }: { group: TransitionGroup; selected: string | null; onPick: (choice: TransitionInfo | null) => void }) {
  const { width } = useWindowDimensions();
  const room = width - MARGIN * 2;
  const face = Math.floor(room / (COLUMNS + (COLUMNS - 1) / 7));
  const gap = (room - face * COLUMNS) / (COLUMNS - 1);
  const choices = useMemo(
    () => TRANSITION_LIST.filter((t) => t.group === group).map((info) => ({ info, picture: transitionPicture(info, face) })),
    [group, face],
  );
  return (
    <View style={[styles.grid, { columnGap: gap }]}>
      <Tile label="None" on={selected === null} face={face} onPress={() => onPick(null)}>
        <View style={[styles.none, { width: face, height: face }]}>
          <Icon name="lucide:ban" size={26} color={look.glyph} />
        </View>
      </Tile>
      {choices.map(({ info, picture }) => (
        <Tile key={info.id} label={info.label} on={selected === info.id} face={face} onPress={() => onPick(info)}>
          <TilePicture request={picture} width={face} height={face} radius={RADIUS} color={look.field} icon={info.icon} iconColor={look.glyph} />
        </Tile>
      ))}
    </View>
  );
}

function Tile({ label, on, face, onPress, children }: { label: string; on: boolean; face: number; onPress: () => void; children: React.ReactNode }) {
  return (
    <Pressable
      testID={`transition-${label}`}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected: on }}
      onPress={onPress}
      style={({ pressed }) => [{ width: face }, pressed && styles.pressed]}
    >
      <View>
        {children}
        {on ? <View pointerEvents="none" style={styles.ring} /> : null}
      </View>
      <Txt numberOfLines={1} align="center" color={on ? theme.text : theme.textDim} style={styles.label}>
        {label}
      </Txt>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  top: { paddingHorizontal: 14, paddingTop: 6 },
  foot: { paddingHorizontal: 14, paddingVertical: 8 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 12, paddingHorizontal: MARGIN, paddingTop: 12, paddingBottom: 12 },
  none: { alignItems: 'center', justifyContent: 'center', borderRadius: RADIUS, backgroundColor: look.field },
  ring: { position: 'absolute', left: -3, top: -3, right: -3, bottom: -3, borderWidth: 1.5, borderColor: '#FFFFFF', borderRadius: RADIUS + 3 },
  label: { fontSize: 11, lineHeight: 14, marginTop: 5 },
  pressed: { opacity: 0.6 },
});
