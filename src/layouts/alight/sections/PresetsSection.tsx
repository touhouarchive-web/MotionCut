import { useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { confirm, Icon, IconButton, tokens, Txt, useTheme } from '@/ui';

import { applyPreset, saveAsPreset, wearsPreset } from '../common/actions';
import { Label, Stack } from '../common/parts';
import { useLayer } from '../common/project';
import { useGuarded } from '../common/useGuarded';
import { useRailTarget } from '../Dock/rail';
import { presetShot } from '../Effects/samples';
import { type PlacedShot, ShotGrid } from '../Pictures/ShotGrid';
import { usePresetStore } from '../presets/presetStore';
import { BUILT_IN_PRESETS, type StylePreset } from '../presets/stylePresets';
import type { SectionProps } from './types';

const COLUMNS = 4;
const TILE = 58;
const PITCH = TILE + 26;

/** Looks to put on the layer: saved ones first, then ours. */
export function PresetsSection({ layerId }: SectionProps) {
  const layer = useLayer(layerId);
  const theme = useTheme();
  const own = usePresetStore((s) => s.presets);
  const [deleting, setDeleting] = useState(false);
  const save = useGuarded(() => saveAsPreset(layerId));
  useRailTarget(null);
  useEffect(() => void usePresetStore.getState().load(), []);
  if (!layer) return null;
  const wearing = [...(own ?? []), ...BUILT_IN_PRESETS].find((p) => wearsPreset(layer, p))?.id ?? null;
  const pressOwn = async (preset: StylePreset) => {
    if (!deleting) {
      applyPreset(layerId, preset);
      return;
    }
    const ok = await confirm({ title: `Delete “${preset.name}”?`, message: 'Layers that use this look keep it.', confirmLabel: 'Delete', destructive: true });
    if (ok) await usePresetStore.getState().remove(preset.id);
  };
  return (
    <Stack gap={tokens.space.sm}>
      <Pressable
        onPress={() => save.run()}
        style={({ pressed }) => [styles.save, { backgroundColor: theme.raised }, pressed && styles.pressed]}
        accessibilityRole="button"
        testID="alight-save-preset"
      >
        <Icon name="lucide:star" size={17} color={theme.text} />
        <Txt>Save this layer’s look</Txt>
      </Pressable>
      {own && own.length > 0 ? (
        <>
          <Label
            right={
              <IconButton
                icon={deleting ? 'lucide:check' : 'lucide:trash-2'}
                size={17}
                active={deleting}
                onPress={() => setDeleting(!deleting)}
                accessibilityLabel={deleting ? 'Done deleting' : 'Delete presets'}
                testID="alight-delete-presets"
              />
            }
          >
            {deleting ? 'Tap one to delete it' : 'Yours'}
          </Label>
          <PresetGrid presets={own} selected={wearing} deleting={deleting} onPress={(p) => void pressOwn(p)} />
        </>
      ) : null}
      <Label>Ready-made</Label>
      <PresetGrid presets={BUILT_IN_PRESETS} selected={wearing} onPress={(p) => applyPreset(layerId, p)} />
    </Stack>
  );
}

type GridProps = { presets: StylePreset[]; selected: string | null; deleting?: boolean; onPress: (preset: StylePreset) => void };

function PresetGrid({ presets, selected, deleting = false, onPress }: GridProps) {
  const theme = useTheme();
  const [width, setWidth] = useState(0);
  const cell = width / COLUMNS;
  const height = Math.ceil(presets.length / COLUMNS) * PITCH;
  const shots = useMemo<PlacedShot[]>(
    () =>
      presets.flatMap((preset, i) => {
        const shot = width > 0 ? presetShot(preset) : null;
        return shot ? [{ shot, x: (i % COLUMNS) * cell + (cell - TILE) / 2, y: Math.floor(i / COLUMNS) * PITCH, width: TILE, height: TILE }] : [];
      }),
    [cell, presets, width],
  );
  return (
    <View style={{ height }} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
      <ShotGrid shots={shots} width={width} height={height} gradual />
      {presets.map((preset, i) => {
        const pictured = presetShot(preset) !== null;
        const on = preset.id === selected;
        return (
          <Pressable
            key={preset.id}
            onPress={() => onPress(preset)}
            style={({ pressed }) => [styles.tile, { width: cell, height: PITCH, left: (i % COLUMNS) * cell, top: Math.floor(i / COLUMNS) * PITCH }, pressed && styles.pressed]}
            accessibilityRole="button"
            accessibilityState={{ selected: on }}
            accessibilityLabel={deleting ? `Delete ${preset.name}` : preset.name}
            testID={`alight-preset-${preset.id}`}
          >
            <View style={[styles.face, !pictured && { backgroundColor: theme.raised }, on && { borderColor: theme.accent }]}>
              {deleting ? (
                <View style={styles.bin}>
                  <Icon name="lucide:trash-2" size={20} color="#FFFFFF" />
                </View>
              ) : pictured ? null : (
                <Icon name="lucide:square-play" size={22} color={theme.textDim} />
              )}
            </View>
            <Txt size="xs" align="center" numberOfLines={1} color={on ? theme.accent : theme.textDim}>
              {preset.name}
            </Txt>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  save: { height: 40, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, borderRadius: 4 },
  pressed: { opacity: 0.6 },
  tile: { position: 'absolute', alignItems: 'center', gap: 4 },
  face: { width: TILE, height: TILE, borderRadius: 5, borderWidth: 1.5, borderColor: 'transparent', alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  bin: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(160, 30, 50, 0.72)' },
});
