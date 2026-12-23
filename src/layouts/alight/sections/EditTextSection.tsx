import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { FONT_FAMILIES } from '@/canvas/fonts';
import type { TextAlign, TextLayer } from '@/engine/types';
import { Button, Chip, IconButton, NumberField, promptText, Segmented, Toggle, tokens, Txt, useTheme } from '@/ui';

import { Label, Stack, Wrap } from '../common/parts';
import { Prop } from '../common/Prop';
import { getLayer, useCompSize, useLayerOf } from '../common/project';
import { useGuarded } from '../common/useGuarded';
import { useRailTarget } from '../Dock/rail';
import type { RailTarget } from '../state/alightUi';
import { TEXT_COLOUR, TextColourControls, useTextPatch } from './TextControls';
import type { SectionProps } from './types';

type Tab = 'text' | 'spacing' | 'colour';
const TABS: { value: Tab; label: string }[] = [
  { value: 'text', label: 'Text' },
  { value: 'spacing', label: 'Spacing' },
  { value: 'colour', label: 'Colour' },
];
const ALIGN: { value: TextAlign; icon: string; accessibilityLabel: string }[] = [
  { value: 'left', icon: 'lucide:text-align-start', accessibilityLabel: 'Align left' },
  { value: 'center', icon: 'lucide:text-align-center', accessibilityLabel: 'Align centre' },
  { value: 'right', icon: 'lucide:text-align-end', accessibilityLabel: 'Align right' },
];
const TARGETS: Record<Tab, RailTarget> = {
  text: { paths: ['text.fontSize'], title: 'Text size', reset: null },
  spacing: { paths: ['text.letterSpacing'], title: 'Letter spacing', reset: { 'text.letterSpacing': 0 } },
  colour: TEXT_COLOUR,
};

export function EditTextSection({ layerId }: SectionProps) {
  const layer = useLayerOf(layerId, 'text');
  const [tab, setTab] = useState<Tab>('text');
  useRailTarget(TARGETS[tab]);
  if (!layer) return null;
  return (
    <Stack>
      <Content layer={layer} />
      <Segmented options={TABS} value={tab} onChange={setTab} size="sm" accessibilityLabel="Text settings" />
      {tab === 'text' ? <Typeface layer={layer} /> : null}
      {tab === 'spacing' ? <Spacing layer={layer} /> : null}
      {tab === 'colour' ? <TextColourControls layer={layer} /> : null}
    </Stack>
  );
}

function Content({ layer }: { layer: TextLayer }) {
  const theme = useTheme();
  const patch = useTextPatch(layer.id);
  const edit = useGuarded(async () => {
    const content = await promptText({
      title: 'Edit text',
      initialValue: layer.text.content,
      multiline: true,
      confirmLabel: 'Done',
      maxLength: 2000,
    });
    if (content !== null && getLayer(layer.id)) patch({ content });
  });
  return (
    <Pressable
      onPress={edit.run}
      accessibilityRole="button"
      accessibilityLabel={`Text: ${layer.text.content}`}
      accessibilityHint="Opens the keyboard to change the words"
      style={({ pressed }) => [
        styles.content,
        { backgroundColor: theme.raised, borderRadius: theme.radius },
        pressed && styles.pressed,
      ]}
    >
      <Txt size="lg" numberOfLines={2} style={styles.words}>
        {layer.text.content || 'Tap to write'}
      </Txt>
      <Txt size="sm" color={theme.accent} weight="semibold">
        Edit
      </Txt>
    </Pressable>
  );
}

function Typeface({ layer }: { layer: TextLayer }) {
  const patch = useTextPatch(layer.id);
  const { text } = layer;
  return (
    <View style={styles.group}>
      <Wrap>
        {FONT_FAMILIES.map((font) => (
          <Chip key={font.id} label={font.label} selected={text.fontFamily === font.id} onPress={() => patch({ fontFamily: font.id })} accessibilityLabel={`Font ${font.label}`} />
        ))}
      </Wrap>
      <View style={styles.row}>
        <IconButton icon="lucide:bold" active={text.bold} variant="soft" onPress={() => patch({ bold: !text.bold })} accessibilityLabel="Bold" />
        <IconButton icon="lucide:italic" active={text.italic} variant="soft" onPress={() => patch({ italic: !text.italic })} accessibilityLabel="Italic" />
        <Segmented options={ALIGN} value={text.align} onChange={(align) => patch({ align })} style={styles.align} accessibilityLabel="Alignment" />
      </View>
      <Prop layerId={layer.id} path="text.fontSize" label="Size" min={8} max={400} step={1} unit="px" defaultValue={96} allowBeyondRange />
    </View>
  );
}

function Spacing({ layer }: { layer: TextLayer }) {
  const patch = useTextPatch(layer.id);
  const { width } = useCompSize();
  const { boxWidth, lineHeight } = layer.text;
  return (
    <View style={styles.group}>
      <Prop layerId={layer.id} path="text.letterSpacing" label="Letter spacing" min={-20} max={100} step={0.5} unit="px" defaultValue={0} bipolar allowBeyondRange />
      <NumberField label="Line height" value={lineHeight} min={0.5} max={4} step={0.05} unit="%" displayScale={100} stepper onChange={(value) => patch({ lineHeight: value })} />
      <Toggle
        label="Wrap lines"
        hint="Breaks long text at a fixed width"
        value={boxWidth !== null}
        onChange={(on) => patch({ boxWidth: on ? Math.round(width * 0.8) : null })}
      />
      {boxWidth === null ? null : (
        <>
          <Label>Box width</Label>
          <View style={styles.row}>
            <NumberField value={boxWidth} min={20} max={width * 4} step={10} unit="px" stepper onChange={(value) => patch({ boxWidth: value })} accessibilityLabel="Box width" />
            <Button label="Canvas width" size="sm" variant="ghost" onPress={() => patch({ boxWidth: width })} />
          </View>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  group: { gap: tokens.space.md },
  content: { flexDirection: 'row', alignItems: 'center', gap: tokens.space.md, minHeight: 48, paddingHorizontal: tokens.space.md, paddingVertical: tokens.space.sm },
  words: { flex: 1 },
  pressed: { opacity: 0.7 },
  row: { flexDirection: 'row', alignItems: 'center', gap: tokens.space.sm },
  align: { flex: 1 },
});
