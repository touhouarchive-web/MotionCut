import { Pressable, StyleSheet, View } from 'react-native';

import { alightTheme, capcutTheme, type Theme, tokens, Txt, useTheme } from '@/ui';

type Mode = Theme['mode'];

const CHOICES: { mode: Mode; title: string; hint: string }[] = [
  { mode: 'capcut', title: 'CapCut UI', hint: 'Clips on tracks' },
  { mode: 'alight_motion', title: 'Alight UI', hint: 'Layers and keyframes' },
];

/** Picks an editing interface from two small schematics of the real layouts. */
export function InterfaceChoice({ value, onChange }: { value: Mode; onChange: (mode: Mode) => void }) {
  const theme = useTheme();
  return (
    <View style={styles.row} accessibilityRole="radiogroup" accessibilityLabel="Editing interface">
      {CHOICES.map(({ mode, title, hint }) => {
        const selected = value === mode;
        const own = mode === 'capcut' ? capcutTheme : alightTheme;
        return (
          <Pressable
            key={mode}
            testID={`interface-${mode}`}
            accessibilityRole="radio"
            accessibilityState={{ checked: selected }}
            accessibilityLabel={`${title}. ${hint}`}
            onPress={() => onChange(mode)}
            style={[
              styles.card,
              { backgroundColor: theme.raised, borderColor: selected ? own.accent : 'transparent' },
            ]}
          >
            {mode === 'capcut' ? <TracksSketch /> : <LayersSketch />}
            <View style={styles.text}>
              <Txt size="md" weight="semibold" color={selected ? own.accent : theme.text}>
                {title}
              </Txt>
              <Txt size="sm" dim numberOfLines={2}>
                {hint}
              </Txt>
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}

function Bar({ left, width, color }: { left: number; width: number; color: string }) {
  return <View style={[styles.bar, { left, width, backgroundColor: color }]} />;
}

function TracksSketch() {
  const c = capcutTheme;
  return (
    <View style={[styles.sketch, { backgroundColor: c.bg }]}>
      <View style={[styles.screen, { backgroundColor: c.raised }]} />
      <View style={styles.lane}>
        <Bar left={6} width={17} color={c.clip.video} />
        <Bar left={24} width={22} color={c.clip.video} />
      </View>
      <View style={styles.lane}>
        <Bar left={18} width={16} color={c.clip.text} />
      </View>
      <View style={styles.lane}>
        <Bar left={8} width={34} color={c.clip.audio} />
      </View>
      <View style={[styles.head, { backgroundColor: c.playhead }]} />
    </View>
  );
}

function LayersSketch() {
  const c = alightTheme;
  const rows = [
    { left: 20, width: 18, color: c.clip.text },
    { left: 15, width: 26, color: c.clip.shape },
    { left: 15, width: 32, color: c.clip.video },
  ];
  return (
    <View style={[styles.sketch, { backgroundColor: c.bg }]}>
      <View style={[styles.screen, { backgroundColor: c.raised }]} />
      {rows.map((row) => (
        <View key={row.color} style={styles.lane}>
          <Bar left={5} width={6} color={c.textFaint} />
          <Bar {...row} />
        </View>
      ))}
      <View style={[styles.fab, { backgroundColor: c.accent }]} />
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: tokens.space.sm },
  card: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 10,
    borderRadius: 12,
    borderWidth: 1.5,
  },
  text: { flex: 1, gap: 2 },
  sketch: { width: 52, height: 72, borderRadius: 7, overflow: 'hidden', paddingTop: 5 },
  screen: { alignSelf: 'center', width: 19, height: 30, borderRadius: 2, marginBottom: 5 },
  lane: { height: 8 },
  bar: { position: 'absolute', height: 6, borderRadius: 1.5 },
  head: { position: 'absolute', left: 26, top: 38, width: 1, height: 28 },
  fab: { position: 'absolute', right: 5, bottom: 5, width: 11, height: 11, borderRadius: 6 },
});
