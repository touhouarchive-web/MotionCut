import { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import { ScrollView } from 'react-native-gesture-handler';

import { FONT_FAMILIES } from '@/canvas/fonts';
import type { TextLayer } from '@/engine/types';
import { useProjectStore } from '@/engine/useProjectStore';
import { Chip, haptics, PropertySlider } from '@/ui';

import { useComp } from '../../state/hooks';
import { LiveGrid } from '../live/LiveGrid';
import { type LiveTile, textScene } from '../live/scenes';
import { Row } from '../parts';

export function FontTab({ layer }: { layer: TextLayer }) {
  const comp = useComp();
  const tiles = useMemo(
    () =>
      FONT_FAMILIES.map((font): LiveTile => ({
        id: font.id,
        label: font.label,
        time: 0,
        scene: textScene((l) => {
          l.text.fontFamily = font.id;
          l.text.fontSize.value = font.id === 'Press Start 2P' ? 240 : 420;
        }),
      })),
    [],
  );
  const { id, text } = layer;
  const { updateTextStyle } = useProjectStore.getState();
  const short = comp ? Math.min(comp.width, comp.height) : 1080;
  return (
    <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
      <View style={styles.top}>
        <PropertySlider
          layerId={id} path="text.fontSize" label="Size" min={8} max={Math.round(short * 0.5)} step={1} unit="px" allowBeyondRange
        />
        <Row>
          <Chip label="Bold" icon="lucide:bold" selected={text.bold} onPress={() => updateTextStyle(id, { bold: !text.bold })} />
          <Chip label="Italic" icon="lucide:italic" selected={text.italic} onPress={() => updateTextStyle(id, { italic: !text.italic })} />
        </Row>
      </View>
      <LiveGrid
        framed
        tiles={tiles}
        selected={[text.fontFamily]}
        onPress={(fontFamily) => {
          haptics.tick();
          updateTextStyle(id, { fontFamily });
        }}
      />
    </ScrollView>
  );
}

const styles = StyleSheet.create({ top: { paddingHorizontal: 14, paddingTop: 6, gap: 6 } });
