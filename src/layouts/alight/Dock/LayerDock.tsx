import { memo, useState } from 'react';
import { type NativeScrollEvent, type NativeSyntheticEvent, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import type { Layer } from '@/engine/types';
import { usePlayback } from '@/media/PlaybackProvider';
import { haptics, Icon, toast, Txt, useTheme } from '@/ui';

import { isLocked, openGroup, splitAt, toggleLocked, toggleMuted, trimTo } from '../common/actions';
import { useAsset } from '../common/project';
import { useGuarded } from '../common/useGuarded';
import { useAlightUi } from '../state/alightUi';
import { DOCK, type DockPage, type DockSlot, hasSpeed, SECTIONS } from './sections';

const BUTTON = '#282D40';
/** Measured in px of a 550 px high panel; everything scales with the panel. */
const DESIGN = { height: 550, top: 34, quick: 104, afterQuick: 24, tile: 157, between: 17, bottom: 48 };

/** State B: the button grid of the selected layer. */
export const LayerDock = memo(function LayerDock({ layer, height, width }: { layer: Layer; height: number; width: number }) {
  const theme = useTheme();
  const pages = DOCK[layer.type];
  const [page, setPage] = useState(0);
  const unit = height / DESIGN.height;
  const side = Math.round(width * 0.056);
  const shown = Math.min(page, pages.length - 1);
  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const next = Math.round(e.nativeEvent.contentOffset.x / width);
    if (next !== page) setPage(next);
  };
  return (
    <View style={{ height, backgroundColor: theme.surface2 }} testID="alight-dock">
      <ScrollView
        horizontal
        pagingEnabled
        scrollEnabled={pages.length > 1}
        showsHorizontalScrollIndicator={false}
        onScroll={onScroll}
        scrollEventThrottle={32}
      >
        {pages.map((rows, index) => (
          <View key={index} style={{ width, paddingHorizontal: side, paddingTop: DESIGN.top * unit }}>
            {index === 0 ? <QuickRow layer={layer} height={DESIGN.quick * unit} gap={DESIGN.between * unit} marginBottom={DESIGN.afterQuick * unit} /> : null}
            <Page rows={rows} layer={layer} tileHeight={DESIGN.tile * unit} gap={DESIGN.between * unit} />
          </View>
        ))}
      </ScrollView>
      {pages.length > 1 ? (
        <View style={styles.dots} pointerEvents="none">
          {pages.map((_, i) => (
            <View key={i} style={[styles.dot, { backgroundColor: i === shown ? theme.text : theme.textFaint }]} />
          ))}
        </View>
      ) : null}
    </View>
  );
});

function Page({ rows, layer, tileHeight, gap }: { rows: DockPage; layer: Layer; tileHeight: number; gap: number }) {
  return rows.map((slots, i) => (
    <View key={i} style={[styles.row, { gap, marginBottom: gap, height: tileHeight }]}>
      {slots.map((slot, k) => (
        <SlotTile key={k} slot={slot} layer={layer} height={tileHeight} />
      ))}
    </View>
  ));
}

function SlotTile({ slot, layer, height }: { slot: DockSlot; layer: Layer; height: number }) {
  const theme = useTheme();
  const openSection = useAlightUi((s) => s.openSection);
  const { title, icon } = slot.kind === 'openGroup' ? slot : SECTIONS[slot.id];
  const off = slot.kind === 'off';
  const onPress = () => {
    if (slot.kind === 'off') toast(slot.reason);
    else if (slot.kind === 'openGroup') openGroup(layer.id);
    else openSection(slot.id);
  };
  return (
    <Pressable
      onPress={onPress}
      testID={slot.kind === 'openGroup' ? 'alight-open-group' : `alight-tile-${slot.id}`}
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityHint={off ? slot.reason : undefined}
      accessibilityState={{ disabled: off }}
      style={({ pressed }) => [styles.tile, styles.button, { height }, pressed && styles.pressed]}
    >
      <Icon name={icon} size={Math.min(24, height * 0.42)} color={off ? '#4C5063' : theme.text} />
      <Txt color={off ? '#4C5063' : '#8A8FA3'} align="center" numberOfLines={2} style={styles.caption}>
        {title}
      </Txt>
    </Pressable>
  );
}

type QuickProps = { layer: Layer; height: number; gap: number; marginBottom: number };

/** Speed, the three cuts at the playhead as one segment, and mute. */
function QuickRow({ layer, height, gap, marginBottom }: QuickProps) {
  const theme = useTheme();
  const { getTime } = usePlayback();
  const openSection = useAlightUi((s) => s.openSection);
  const asset = useAsset('assetId' in layer ? layer.assetId : null);
  const locked = isLocked(layer);
  const sounding = layer.type === 'audio' || (layer.type === 'video' && (asset?.hasAudio ?? true));
  const muted = (layer.type === 'audio' || layer.type === 'video') && layer.muted;
  const split = useGuarded(() => splitAt([layer.id], getTime()));
  const speed = hasSpeed(layer.type);
  const trim = (edge: 'start' | 'end') => trimTo([layer.id], edge, getTime());

  if (locked) {
    return (
      <Pressable
        onPress={() => toggleLocked(layer.id)}
        style={({ pressed }) => [styles.unlock, styles.button, { height, marginBottom }, pressed && styles.pressed]}
        accessibilityRole="button"
        testID="alight-unlock"
      >
        <Icon name="lucide:lock" size={18} color={theme.accent} />
        <Txt>This layer is locked. Tap to unlock it.</Txt>
      </Pressable>
    );
  }
  return (
    <View style={[styles.row, { height, gap, marginBottom }]}>
      <Pressable
        onPress={() => (speed ? openSection('speed') : toast('Only video and sound have a speed'))}
        style={({ pressed }) => [styles.single, styles.button, pressed && styles.pressed]}
        accessibilityRole="button"
        accessibilityLabel="Speed"
        accessibilityState={{ disabled: !speed }}
        testID="alight-tile-speed"
      >
        <Icon name={SECTIONS.speed.icon} size={23} color={speed ? theme.text : '#4C5063'} />
      </Pressable>
      <View style={[styles.segment, styles.button]}>
        <CutButton cut="start" onPress={() => trim('start')} label="Cut away everything before the playhead" testID="alight-trim-start" />
        <View style={styles.divider} />
        <CutButton cut="split" onPress={split.run} label="Split at the playhead" testID="alight-split" />
        <View style={styles.divider} />
        <CutButton cut="end" onPress={() => trim('end')} label="Cut away everything after the playhead" testID="alight-trim-end" />
      </View>
      <Pressable
        onPress={() => (sounding ? toggleMuted(layer.id) : toast('This layer makes no sound'))}
        onLongPress={
          sounding
            ? () => {
                haptics.impact();
                openSection('sound');
              }
            : undefined
        }
        style={({ pressed }) => [styles.single, styles.button, pressed && styles.pressed]}
        accessibilityRole="button"
        accessibilityLabel={muted ? 'Unmute' : 'Mute'}
        accessibilityHint={sounding ? 'Hold for volume and fades' : 'This layer makes no sound'}
        accessibilityState={{ disabled: !sounding, selected: muted }}
        testID="alight-mute"
      >
        <Icon name={muted || !sounding ? 'lucide:volume-x' : 'lucide:volume-2'} size={23} color={!sounding ? '#4C5063' : muted ? theme.accent : theme.text} />
        {sounding ? <View style={[styles.holdMark, { borderBottomColor: theme.textFaint }]} /> : null}
      </Pressable>
    </View>
  );
}

/** Two brackets around the playhead; the side that is cut away is dashed. */
function CutButton({ cut, onPress, label, testID }: { cut: 'start' | 'split' | 'end'; onPress: () => void; label: string; testID: string }) {
  const theme = useTheme();
  const part = (side: 'left' | 'right') => {
    const removed = (cut === 'start' && side === 'left') || (cut === 'end' && side === 'right');
    return (
      <View
        style={[
          styles.bracket,
          side === 'left' ? styles.bracketLeft : styles.bracketRight,
          { borderColor: theme.text, borderStyle: removed ? 'dashed' : 'solid', opacity: removed ? 0.75 : 1 },
        ]}
      />
    );
  };
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.cut, pressed && styles.pressed]} accessibilityRole="button" accessibilityLabel={label} testID={testID}>
      {part('left')}
      <View style={[styles.cutLine, { backgroundColor: theme.text }]} />
      {part('right')}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row' },
  button: { backgroundColor: BUTTON, borderRadius: 6 },
  tile: { flex: 1, minWidth: 0, alignItems: 'center', justifyContent: 'center', gap: 4, paddingHorizontal: 3 },
  caption: { fontSize: 10.5, lineHeight: 12.5 },
  pressed: { opacity: 0.6 },
  single: { width: '19.2%', alignItems: 'center', justifyContent: 'center' },
  segment: { flex: 1, flexDirection: 'row' },
  divider: { width: 1, backgroundColor: '#1B1E2B' },
  cut: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 3 },
  bracket: { width: 9, height: 13, borderWidth: 1.5 },
  bracketLeft: { borderLeftWidth: 0, borderTopRightRadius: 3, borderBottomRightRadius: 3 },
  bracketRight: { borderRightWidth: 0, borderTopLeftRadius: 3, borderBottomLeftRadius: 3 },
  cutLine: { width: 1.5, height: 21, borderRadius: 1 },
  holdMark: {
    position: 'absolute',
    left: 5,
    bottom: 5,
    width: 0,
    height: 0,
    borderRightWidth: 4,
    borderBottomWidth: 4,
    borderRightColor: 'transparent',
  },
  unlock: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  dots: { position: 'absolute', left: 0, right: 0, bottom: 5, flexDirection: 'row', justifyContent: 'center', gap: 6 },
  dot: { width: 4.5, height: 4.5, borderRadius: 2.5 },
});
