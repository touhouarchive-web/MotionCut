import { StyleSheet, View } from 'react-native';

import { ASPECT_RATIOS, aspectOf } from '@/engine/factories';
import { useProjectStore } from '@/engine/useProjectStore';
import { capcutTheme as theme, haptics } from '@/ui';

import { useComp } from '../state/hooks';
import { Hint, Tile, TileRow } from './parts';

export function RatioGlyph({ w, h, active, box = 30 }: { w: number; h: number; active: boolean; box?: number }) {
  const scale = box / Math.max(w, h);
  return (
    <View
      style={[
        styles.glyph,
        { width: Math.max(10, w * scale), height: Math.max(10, h * scale), borderColor: active ? theme.accent : theme.textDim },
      ]}
    />
  );
}

export function RatioPanel() {
  const comp = useComp();
  if (!comp) return null;
  const current = aspectOf(comp.width, comp.height);
  return (
    <View style={styles.root}>
      <TileRow>
        {ASPECT_RATIOS.map((ratio) => (
          <Tile
            key={ratio.id}
            label={ratio.label}
            selected={ratio.id === current}
            onPress={() => {
              haptics.tick();
              useProjectStore.getState().setAspectRatio(ratio.id);
            }}
          >
            <RatioGlyph w={ratio.w} h={ratio.h} active={ratio.id === current} />
          </Tile>
        ))}
      </TileRow>
      <Hint>{`Canvas ${comp.width} × ${comp.height}`}</Hint>
    </View>
  );
}

const styles = StyleSheet.create({ root: { paddingTop: 6 }, glyph: { borderWidth: 2, borderRadius: 3 } });
