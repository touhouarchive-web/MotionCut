import { StyleSheet, View } from 'react-native';
import { useShallow } from 'zustand/react/shallow';

import { ASPECT_RATIOS, aspectOf } from '@/engine/factories';
import { useProjectStore } from '@/engine/useProjectStore';
import { Segmented, Sheet, Txt } from '@/ui';

import { FRAME_RATES, resized, RESOLUTIONS } from './formatOptions';
import { Heading, Tile, TileRow } from './panels/parts';
import { RatioGlyph } from './panels/RatioPanel';

/**
 * Resolution, frame rate and shape of the whole project. The export screen
 * proposes the canvas's own resolution and frame rate, so this sets that too.
 */
export function FormatSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  return (
    <Sheet visible={visible} onClose={onClose} title="Canvas format" height={400} dim testID="format-sheet">
      <Format />
    </Sheet>
  );
}

function Format() {
  const { width, height, fps } = useProjectStore(
    useShallow((s) => {
      const root = s.project?.comps[s.project.rootCompId];
      return { width: root?.width ?? 1080, height: root?.height ?? 1920, fps: s.project?.fps ?? 30 };
    }),
  );
  const { setCanvasSize, setAspectRatio, setFps } = useProjectStore.getState();
  const side = Math.min(width, height);
  const aspect = aspectOf(width, height);
  const hint = RESOLUTIONS.find((r) => r.side === side)?.hint;

  return (
    <View style={styles.root}>
      <Heading>Resolution</Heading>
      <Segmented
        options={RESOLUTIONS.map((r) => ({ value: String(r.side), label: r.label }))}
        value={String(side)}
        onChange={(value) => {
          const next = resized(width, height, Number(value));
          setCanvasSize(next.width, next.height);
        }}
        accessibilityLabel="Resolution"
      />
      <Heading>Frame rate</Heading>
      <Segmented
        options={FRAME_RATES.map((rate) => ({ value: String(rate), label: String(rate) }))}
        value={String(fps)}
        onChange={(value) => setFps(Number(value))}
        accessibilityLabel="Frames per second"
      />
      <Heading>Ratio</Heading>
      <TileRow inset={0}>
        {ASPECT_RATIOS.map((ratio) => (
          <Tile key={ratio.id} label={ratio.label} selected={aspect === ratio.id} onPress={() => setAspectRatio(ratio.id)}>
            <RatioGlyph w={ratio.w} h={ratio.h} active={aspect === ratio.id} />
          </Tile>
        ))}
      </TileRow>
      <Txt size="sm" dim align="center">
        {`${width} × ${height}${hint ? ` · ${hint}` : ''}`}
      </Txt>
    </View>
  );
}

const styles = StyleSheet.create({ root: { gap: 6 } });
