import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { ScrollView } from 'react-native-gesture-handler';

import { usePlayback } from '@/media/PlaybackProvider';
import { haptics, Icon } from '@/ui';

import { addEmoji, addShape } from '../../Dock/addContent';
import { useCapCutUi } from '../../state/capcutUi';
import { PanelTabs, SearchHeader, type TabOption, usePanelTab } from '../frame';
import { Hint } from '../parts';
import { EMOJI, type EmojiGroup } from './emoji';
import { SHAPE_CHOICES, type ShapeChoice, STICKER_CHOICES } from './shapePresets';

type Tab = EmojiGroup | 'shapes';
const TABS: TabOption<Tab>[] = [
  { value: 'faces', label: 'Faces' },
  { value: 'hands', label: 'Hands' },
  { value: 'love', label: 'Love' },
  { value: 'party', label: 'Party' },
  { value: 'shapes', label: 'Shapes' },
  { value: 'nature', label: 'Nature' },
  { value: 'food', label: 'Food' },
  { value: 'things', label: 'Things' },
];
const SHAPES: ShapeChoice[] = [...STICKER_CHOICES, ...SHAPE_CHOICES];
const COLUMNS = 6;
const MARGIN = 14;

type Cell = { key: string; name: string; emoji?: string; shape?: ShapeChoice };

export function StickersPanel() {
  const playback = usePlayback();
  const { width } = useWindowDimensions();
  const [tab, setTab] = usePanelTab(TABS, 'faces');
  const [search, setSearch] = useState('');
  const size = Math.floor((width - MARGIN * 2) / COLUMNS);

  const cells = useMemo((): Cell[] => {
    const words = search.trim().toLowerCase();
    const emoji = EMOJI.filter((e) => (words ? e.name.includes(words) : e.group === tab));
    const shapes = SHAPES.filter((s) => (words ? s.name.toLowerCase().includes(words) : tab === 'shapes'));
    return [
      ...emoji.map((e) => ({ key: e.char, name: e.name, emoji: e.char })),
      ...shapes.map((s) => ({ key: s.name, name: s.name, shape: s })),
    ];
  }, [tab, search]);

  const add = (cell: Cell) => {
    haptics.tick();
    playback.pause();
    if (cell.emoji) addEmoji(playback, cell.emoji);
    else if (cell.shape) addShape(playback, cell.shape);
    // Its tools take the panel's place, with the new sticker selected.
    useCapCutUi.getState().openMenu(null);
  };

  return (
    <View style={styles.root}>
      <SearchHeader value={search} onChange={setSearch} placeholder="Search stickers" />
      <PanelTabs
        tabs={TABS}
        value={search ? null : tab}
        onChange={(next) => {
          setSearch('');
          setTab(next);
        }}
      />
      <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} contentContainerStyle={styles.grid}>
        {cells.length === 0 ? <Hint>No sticker has that name.</Hint> : null}
        {cells.map((cell) => (
          <Pressable
            key={cell.key}
            accessibilityRole="button"
            accessibilityLabel={cell.name}
            onPress={() => add(cell)}
            style={({ pressed }) => [styles.cell, { width: size, height: size }, pressed && styles.pressed]}
          >
            {cell.emoji ? (
              <Text allowFontScaling={false} style={styles.emoji}>
                {cell.emoji}
              </Text>
            ) : cell.shape ? (
              <Icon name={cell.shape.icon} size={34} color={cell.shape.fill} />
            ) : null}
          </Pressable>
        ))}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', paddingHorizontal: MARGIN, paddingVertical: 8 },
  cell: { alignItems: 'center', justifyContent: 'center' },
  emoji: { fontSize: 32, lineHeight: 42 },
  pressed: { opacity: 0.5, transform: [{ scale: 0.9 }] },
});
