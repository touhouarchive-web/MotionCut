import { type ReactNode, useEffect, useState } from 'react';
import { StyleSheet, TextInput, View } from 'react-native';

import type { AspectRatioId } from '@/engine/types';
import { Button, IconButton, NumberField, Sheet, type Theme, tokens, Txt, useTheme } from '@/ui';

import { BackgroundChoice, backgroundName } from './BackgroundChoice';
import { InterfaceChoice } from './InterfaceChoice';
import {
  canvasSize,
  FPS_OPTIONS,
  MAX_SIDE,
  MIN_SIDE,
  type RatioId,
  RESOLUTION_OPTIONS,
  type Size,
} from './newProjectOptions';
import { RatioTiles } from './RatioTiles';
import { SelectField } from './SelectField';

export type NewProjectChoice = {
  name: string;
  /** undefined for a typed size. */
  aspect: AspectRatioId | undefined;
  size: Size;
  fps: number;
  background: string;
  mode: Theme['mode'];
};

type Props = {
  visible: boolean;
  suggestedName: string;
  defaultMode: Theme['mode'];
  onClose: () => void;
  onCreate: (choice: NewProjectChoice) => void;
};

const FPS = FPS_OPTIONS.map((value) => ({ value, label: `${value} fps` }));

export function NewProjectSheet({ visible, suggestedName, defaultMode, onClose, onCreate }: Props) {
  const theme = useTheme();
  const [name, setName] = useState(suggestedName);
  const [ratio, setRatio] = useState<RatioId>('9:16');
  const [shortSide, setShortSide] = useState(1080);
  const [custom, setCustom] = useState<Size>({ width: 1080, height: 1080 });
  const [fps, setFps] = useState(30);
  const [background, setBackground] = useState('#000000');
  const [mode, setMode] = useState(defaultMode);

  useEffect(() => {
    if (!visible) return;
    setName(suggestedName);
    setMode(defaultMode);
  }, [visible, suggestedName, defaultMode]);

  const size = canvasSize(ratio, shortSide, custom);
  const sizeText = `${size.width} × ${size.height}`;

  const pickRatio = (next: RatioId) => {
    // Typing starts from the size that was showing.
    if (next === 'custom' && ratio !== 'custom') setCustom(size);
    setRatio(next);
  };
  const create = () =>
    onCreate({
      name: name.trim() || suggestedName,
      aspect: ratio === 'custom' ? undefined : ratio,
      size,
      fps,
      background,
      mode,
    });

  return (
    <Sheet visible={visible} onClose={onClose} title="New project" height={0.82} dim testID="new-project-sheet">
      <View style={styles.body}>
        <View style={[styles.name, { borderBottomColor: theme.textFaint }]}>
          <TextInput
            testID="project-name"
            value={name}
            onChangeText={setName}
            placeholder={suggestedName}
            placeholderTextColor={theme.textFaint}
            selectionColor={theme.accent}
            maxLength={60}
            returnKeyType="done"
            accessibilityLabel="Project name"
            style={[styles.input, { color: theme.text }]}
          />
          {name.length > 0 ? (
            <IconButton
              icon="lucide:circle-x"
              size={20}
              color={theme.textDim}
              onPress={() => setName('')}
              accessibilityLabel="Clear the name"
              testID="clear-name"
            />
          ) : null}
        </View>

        <RatioTiles value={ratio} onChange={pickRatio} />

        {ratio === 'custom' ? (
          <Row label="Canvas size" detail="Width and height">
            <View style={styles.sides}>
              <NumberField
                value={custom.width}
                min={MIN_SIDE}
                max={MAX_SIDE}
                step={2}
                width={78}
                onChange={(width) => setCustom((c) => ({ ...c, width }))}
                accessibilityLabel="Width"
                testID="custom-width"
              />
              <Txt dim>×</Txt>
              <NumberField
                value={custom.height}
                min={MIN_SIDE}
                max={MAX_SIDE}
                step={2}
                width={78}
                onChange={(height) => setCustom((c) => ({ ...c, height }))}
                accessibilityLabel="Height"
                testID="custom-height"
              />
            </View>
          </Row>
        ) : (
          <Row label="Resolution" detail={sizeText}>
            <SelectField
              label="Resolution"
              value={shortSide}
              options={RESOLUTION_OPTIONS}
              onChange={setShortSide}
              testID="resolution"
            />
          </Row>
        )}

        <Row label="Frame rate">
          <SelectField label="Frame rate" value={fps} options={FPS} onChange={setFps} testID="frame-rate" />
        </Row>

        <Row label="Background" detail={backgroundName(background)}>
          <BackgroundChoice value={background} onChange={setBackground} />
        </Row>

        <View style={styles.interface}>
          <Txt size="lg">Start in</Txt>
          <InterfaceChoice value={mode} onChange={setMode} />
        </View>

        <Button label="Create project" variant="primary" full onPress={create} testID="create-project" />
      </View>
    </Sheet>
  );
}

function Row({ label, detail, children }: { label: string; detail?: string; children: ReactNode }) {
  return (
    <View style={styles.row}>
      <View style={styles.rowLabel}>
        <Txt size="lg">{label}</Txt>
        {detail ? (
          <Txt size="sm" dim tabular>
            {detail}
          </Txt>
        ) : null}
      </View>
      <View style={styles.rowControl}>{children}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  body: { gap: tokens.space.lg, paddingBottom: tokens.space.lg },
  name: { flexDirection: 'row', alignItems: 'center', height: 44, borderBottomWidth: 1 },
  input: { flex: 1, height: 44, paddingHorizontal: 2, paddingVertical: 0, fontSize: 17 },
  row: { flexDirection: 'row', alignItems: 'center', gap: tokens.space.md },
  rowLabel: { flex: 1, gap: 1 },
  rowControl: { width: 196 },
  sides: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  interface: { gap: tokens.space.sm },
});
