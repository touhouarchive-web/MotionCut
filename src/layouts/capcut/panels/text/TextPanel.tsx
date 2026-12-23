import { useCallback, useEffect, useRef, useState } from 'react';
import { Keyboard, StyleSheet, TextInput, View } from 'react-native';

import type { ClipAnimationSlot, ID } from '@/engine/types';
import { useProjectStore } from '@/engine/useProjectStore';
import { capcutTheme as theme } from '@/ui';

import { look } from '../../look';
import { getLayer, useGesture, useLayerOf } from '../../state/hooks';
import { AnimationChoices } from '../AnimationPanel';
import { DoneTick, PanelTabs, SubTabs, type TabOption, usePanelTab } from '../frame';
import type { PanelProps } from '../parts';
import { FontTab } from './FontTab';
import { PresetTab } from './PresetTab';
import { StyleTab } from './StyleTab';

type Tab = 'presets' | 'font' | 'style' | 'animation';
const TABS: TabOption<Tab>[] = [
  { value: 'presets', label: 'Presets' },
  { value: 'font', label: 'Font' },
  { value: 'style', label: 'Style' },
  { value: 'animation', label: 'Animation' },
];
const SLOTS: TabOption<ClipAnimationSlot>[] = [
  { value: 'in', label: 'In' },
  { value: 'out', label: 'Out' },
  { value: 'combo', label: 'Combo' },
];
/** What new texts say until something is typed; typing replaces it. */
const PLACEHOLDERS = new Set(['Your text', 'Title', 'Subtitle', 'Caption']);

/** Everything about one text: its words, and below them how it looks and moves. */
export function TextPanel({ layerId }: PanelProps) {
  const layer = useLayerOf(layerId, 'text');
  const [tab, setTab] = usePanelTab(TABS, 'presets');
  const [slot, setSlot] = useState<ClipAnimationSlot>('in');
  if (!layer) return null;
  return (
    <View style={styles.root}>
      <WordsField layerId={layer.id} content={layer.text.content} focus={tab === 'presets'} />
      <PanelTabs
        tabs={TABS}
        value={tab}
        onChange={(next) => {
          // The choices are behind the keyboard while it is up.
          Keyboard.dismiss();
          setTab(next);
        }}
      />
      {tab === 'presets' ? <PresetTab layer={layer} /> : null}
      {tab === 'font' ? <FontTab layer={layer} /> : null}
      {tab === 'style' ? <StyleTab layer={layer} /> : null}
      {tab === 'animation' ? (
        <>
          <SubTabs tabs={SLOTS} value={slot} onChange={setSlot} />
          <AnimationChoices layer={layer} slot={slot} />
        </>
      ) : null}
    </View>
  );
}

/** A text without words can't be seen or found on the canvas, so it goes when its field does. */
function removeIfEmpty(id: ID): void {
  const layer = getLayer(id);
  if (layer?.type === 'text' && layer.text.content.trim() === '') useProjectStore.getState().removeLayers([id]);
}

function WordsField({ layerId, content, focus }: { layerId: string; content: string; focus: boolean }) {
  // Stands before the gesture, whose own clean-up closes the undo step of the typing.
  useEffect(() => () => removeIfEmpty(layerId), [layerId]);
  const gesture = useGesture();
  const input = useRef<TextInput>(null);
  /** Until it has worked once: after that the keyboard is the user's to close. */
  const wantsFocus = useRef(focus);
  const fresh = PLACEHOLDERS.has(content);
  const [draft, setDraft] = useState(fresh ? '' : content);

  // Undo while typing changes the text from outside.
  const known = useRef(content);
  useEffect(() => {
    if (content === known.current) return;
    known.current = content;
    setDraft(PLACEHOLDERS.has(content) ? '' : content);
  }, [content]);

  // A field that is still sliding in may refuse the focus, longer so on a busy phone: ask again.
  useEffect(() => {
    const timers = [200, 450, 900, 1600].map((delay) =>
      setTimeout(() => {
        if (wantsFocus.current && !input.current?.isFocused()) input.current?.focus();
      }, delay),
    );
    return () => timers.forEach(clearTimeout);
  }, []);

  const change = useCallback(
    (text: string) => {
      known.current = text;
      setDraft(text);
      useProjectStore.getState().updateTextStyle(layerId, { content: text });
    },
    [layerId],
  );

  return (
    <View style={styles.top}>
      <TextInput
        ref={input}
        value={draft}
        onChangeText={change}
        // Everything typed in one go is one undo step.
        onFocus={() => {
          wantsFocus.current = false;
          gesture.begin();
        }}
        onBlur={gesture.end}
        multiline
        placeholder="Enter text"
        placeholderTextColor={theme.textFaint}
        selectionColor={theme.accent}
        cursorColor={theme.accent}
        style={styles.input}
        accessibilityLabel="Text"
        testID="text-input"
      />
      <DoneTick />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  top: { flexDirection: 'row', alignItems: 'center', paddingLeft: 14, paddingTop: 9, paddingBottom: 3, gap: 2 },
  input: {
    flex: 1,
    minHeight: 36,
    // Three lines, then the field scrolls.
    maxHeight: 72,
    paddingHorizontal: 11,
    paddingVertical: 8,
    borderRadius: 8,
    backgroundColor: look.field,
    color: theme.text,
    fontSize: 14,
    lineHeight: 19,
  },
});
