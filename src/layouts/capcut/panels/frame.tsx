import { type ReactNode, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { ScrollView } from 'react-native-gesture-handler';

import { capcutTheme as theme, IconButton, SearchField, Txt, UnderlineTabs } from '@/ui';

import { useCapCutUi } from '../state/capcutUi';

/** Every change in a panel applies at once; the tick only closes it. */
export function DoneTick() {
  return (
    <IconButton
      icon="lucide:check"
      size={24}
      color="#FFFFFF"
      width={48}
      onPress={() => useCapCutUi.getState().closePanel()}
      accessibilityLabel="Done"
      testID="panel-done"
    />
  );
}

export function TitleHeader({ title, left }: { title: string; left?: ReactNode }) {
  return (
    <View style={styles.row}>
      <View style={styles.side}>{left}</View>
      <Txt size="md" weight="semibold" align="center" numberOfLines={1} style={styles.flex}>
        {title}
      </Txt>
      <DoneTick />
    </View>
  );
}

export function SearchHeader({ value, onChange, placeholder }: { value: string; onChange: (text: string) => void; placeholder: string }) {
  return (
    <SearchField
      value={value}
      onChange={onChange}
      placeholder={placeholder}
      onDone={() => useCapCutUi.getState().closePanel()}
      style={styles.search}
      testID="panel-search"
    />
  );
}

export type TabOption<T extends string> = { value: T; label: string };

/** The panel's main tabs. With `tick` they are its top row as well. */
export function PanelTabs<T extends string>({
  tabs, value, onChange, tick = false,
}: {
  tabs: readonly TabOption<T>[];
  /** null: none, while a search looks through all of them. */
  value: T | null;
  onChange: (value: T) => void;
  tick?: boolean;
}) {
  return (
    <View style={styles.tabs}>
      <UnderlineTabs options={tabs} value={value ?? ('' as T)} onChange={onChange} divider={false} style={styles.flex} />
      {tick ? <DoneTick /> : null}
    </View>
  );
}

/** A second row of tabs: brighter words, no line. */
export function SubTabs<T extends string>({
  tabs, value, onChange,
}: {
  tabs: readonly TabOption<T>[];
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <View>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={styles.subList}
        accessibilityRole="tablist"
      >
        {tabs.map((tab) => {
          const selected = tab.value === value;
          return (
            <Pressable
              key={tab.value}
              onPress={() => onChange(tab.value)}
              accessibilityRole="tab"
              accessibilityLabel={tab.label}
              accessibilityState={{ selected }}
              style={({ pressed }) => [styles.sub, pressed && styles.pressed]}
            >
              <Txt size="md" weight={selected ? 'semibold' : 'regular'} color={selected ? theme.text : theme.textDim}>
                {tab.label}
              </Txt>
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}

/** The tab a tool asked for when it opened the panel, then the one the user picked. */
export function usePanelTab<T extends string>(tabs: readonly TabOption<T>[], fallback: T): [T, (tab: T) => void] {
  const asked = useCapCutUi((s) => s.tab);
  const [first] = useState(fallback);
  const known = tabs.find((t) => t.value === asked)?.value;
  return [known ?? first, (tab) => useCapCutUi.getState().setTab(tab)];
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  row: { height: 44, flexDirection: 'row', alignItems: 'center' },
  side: { width: 48, alignItems: 'center' },
  search: { height: 50, paddingLeft: 14, paddingRight: 6 },
  tabs: { flexDirection: 'row', alignItems: 'center', borderBottomWidth: StyleSheet.hairlineWidth, borderColor: '#3A3A3C' },
  subList: { paddingHorizontal: 6 },
  sub: { height: 40, paddingHorizontal: 9, justifyContent: 'center' },
  pressed: { opacity: 0.6 },
});
