import { StyleSheet, View } from 'react-native';

import type { Crop, ImageLayer, MediaFit, VideoLayer } from '@/engine/types';
import { useProjectStore } from '@/engine/useProjectStore';
import { pickMedia } from '@/media/assets';
import { Button, Segmented, Slider, toast, tokens, Txt } from '@/ui';

import { asOneStep } from '../common/actions';
import { Label, Spread, Stack } from '../common/parts';
import { getLayer, useAsset, useLayer } from '../common/project';
import { useGuarded } from '../common/useGuarded';
import { useRailTarget } from '../Dock/rail';
import type { SectionProps } from './types';

const FITS: { value: MediaFit; label: string }[] = [
  { value: 'contain', label: 'Fit' },
  { value: 'cover', label: 'Fill' },
  { value: 'fill', label: 'Stretch' },
];
const NO_CROP: Crop = { left: 0, top: 0, right: 0, bottom: 0 };
/** Keeps a sliver of the picture when opposite edges are pulled together. */
const MIN_LEFT_OVER = 0.05;

type Pictured = VideoLayer | ImageLayer;

/** Size on the canvas, crop, and another file in place of this one. */
export function CropSection({ layerId }: SectionProps) {
  const layer = useLayer(layerId);
  useRailTarget(null);
  if (layer?.type !== 'video' && layer?.type !== 'image') return null;
  return <Controls layer={layer} />;
}

function Controls({ layer }: { layer: Pictured }) {
  const updateLayer = useProjectStore((s) => s.updateLayer);
  const setCrop = useProjectStore((s) => s.setCrop);
  const { crop } = layer;
  const cropped = crop.left + crop.top + crop.right + crop.bottom > 0;
  return (
    <Stack gap={tokens.space.sm}>
      <Segmented options={FITS} value={layer.fit} onChange={(fit) => updateLayer<Pictured>(layer.id, { fit })} size="sm" accessibilityLabel="How the picture fills the canvas" />
      <Label right={cropped ? <Button label="Reset" size="sm" variant="ghost" onPress={() => setCrop(layer.id, NO_CROP)} accessibilityLabel="Reset crop" /> : undefined}>
        Crop
      </Label>
      <CropEdge layer={layer} edge="left" opposite="right" label="Left" />
      <CropEdge layer={layer} edge="right" opposite="left" label="Right" />
      <CropEdge layer={layer} edge="top" opposite="bottom" label="Top" />
      <CropEdge layer={layer} edge="bottom" opposite="top" label="Bottom" />
      <ReplaceMedia layer={layer} />
    </Stack>
  );
}

function ReplaceMedia({ layer }: { layer: Pictured }) {
  const asset = useAsset(layer.assetId);
  const replace = useGuarded(async () => {
    try {
      const [picked] = await pickMedia([layer.type], false);
      if (!picked || !getLayer(layer.id)) return;
      asOneStep(() => {
        useProjectStore.getState().addAsset(picked);
        useProjectStore.getState().replaceMedia(layer.id, picked.id);
      });
      toast('Media replaced. Your edits were kept.', { kind: 'success' });
    } catch (error) {
      toast(error instanceof Error ? error.message : 'The file could not be opened', { kind: 'error' });
    }
  });
  return (
    <Spread>
      <Txt dim size="sm" numberOfLines={1} style={styles.shrink}>
        {asset ? `${asset.name} · ${asset.width}×${asset.height}` : 'Missing file'}
      </Txt>
      <Button label="Replace" icon="lucide:arrow-left-right" size="sm" loading={replace.busy} onPress={replace.run} />
    </Spread>
  );
}

type Edge = keyof Crop;
const percent = (v: number) => `${Math.round(v * 100)}%`;

function CropEdge({ layer, edge, opposite, label }: { layer: Pictured; edge: Edge; opposite: Edge; label: string }) {
  const { setCrop, beginGesture, endGesture } = useProjectStore.getState();
  const max = Math.max(0.01, 1 - MIN_LEFT_OVER - layer.crop[opposite]);
  return (
    <View style={styles.edge}>
      <Txt size="sm" dim style={styles.edgeLabel}>
        {label}
      </Txt>
      <View style={styles.fill}>
        <Slider
          value={Math.min(layer.crop[edge], max)}
          min={0}
          max={max}
          step={0.005}
          defaultValue={0}
          format={percent}
          onBegin={beginGesture}
          onChange={(value) => {
            const now = getLayer(layer.id);
            if (now && 'crop' in now) setCrop(layer.id, { ...now.crop, [edge]: value });
          }}
          onEnd={endGesture}
          accessibilityLabel={`Crop ${label.toLowerCase()}`}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  shrink: { flexShrink: 1 },
  edge: { flexDirection: 'row', alignItems: 'center', gap: tokens.space.sm },
  edgeLabel: { width: 48 },
  fill: { flex: 1 },
});
