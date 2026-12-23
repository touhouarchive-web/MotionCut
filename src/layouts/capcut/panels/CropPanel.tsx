import { useMemo, useState } from 'react';
import { Image, type LayoutChangeEvent, StyleSheet, View } from 'react-native';

import { clampedSourceTime } from '@/engine/timeMap';
import type { Crop, ImageLayer, MediaAsset, VideoLayer } from '@/engine/types';
import { useProjectStore } from '@/engine/useProjectStore';
import { usePlayback } from '@/media/PlaybackProvider';
import { useThumbnails } from '@/media/thumbnails';
import { Chip } from '@/ui';

import { useComp, useLayerOf } from '../state/hooks';
import { CropBox } from './CropBox';
import { fitCropRatio, NO_CROP, unitRatio } from './cropMath';
import { type PanelProps, TileRow } from './parts';

const RATIOS: { id: string; label: string; ratio: number }[] = [
  { id: '1:1', label: '1:1', ratio: 1 },
  { id: '9:16', label: '9:16', ratio: 9 / 16 },
  { id: '16:9', label: '16:9', ratio: 16 / 9 },
  { id: '4:5', label: '4:5', ratio: 4 / 5 },
  { id: '3:4', label: '3:4', ratio: 3 / 4 },
  { id: '4:3', label: '4:3', ratio: 4 / 3 },
];

export function CropPanel({ layerId }: PanelProps) {
  const layer = useLayerOf(layerId, 'video', 'image');
  const asset = useProjectStore((s) => (layer && s.project?.assets[layer.assetId]) || null);
  const comp = useComp();
  const [locked, setLocked] = useState<string>('free');
  if (!layer || !asset || !comp) return null;

  const width = asset.width || 1;
  const height = asset.height || 1;
  const choices = [{ id: 'canvas', label: 'Canvas', ratio: comp.width / comp.height }, ...RATIOS];
  const lock = choices.find((r) => r.id === locked);
  const ratio = lock ? unitRatio(lock.ratio, width, height) : null;
  const set = (crop: Crop) => useProjectStore.getState().setCrop(layer.id, crop);
  const uncropped = layer.crop.left + layer.crop.right + layer.crop.top + layer.crop.bottom < 1e-4;

  return (
    <View style={styles.root}>
      <CropStage layer={layer} asset={asset} ratio={ratio} />
      <TileRow>
        <Chip
          label="Reset"
          icon="lucide:rotate-ccw"
          disabled={uncropped}
          onPress={() => {
            setLocked('free');
            set(NO_CROP);
          }}
        />
        <Chip label="Free" selected={locked === 'free'} onPress={() => setLocked('free')} />
        {choices.map((r) => (
          <Chip
            key={r.id}
            label={r.label}
            selected={locked === r.id}
            onPress={() => {
              setLocked(r.id);
              set(fitCropRatio(layer.crop, unitRatio(r.ratio, width, height)));
            }}
          />
        ))}
      </TileRow>
    </View>
  );
}

const MARGIN = 14;

function CropStage({ layer, asset, ratio }: { layer: VideoLayer | ImageLayer; asset: MediaAsset; ratio: number | null }) {
  const playback = usePlayback();
  const [box, setBox] = useState({ width: 0, height: 0 });
  // The frame that is on screen when the panel opens; it doesn't follow playback.
  const times = useMemo(
    () => (layer.type === 'video' ? [clampedSourceTime(layer, playback.getTime() - layer.start)] : []),
    [layer.id, layer.type], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const thumbs = useThumbnails(asset.id, times, 360);
  const uri = layer.type === 'image' ? asset.uri : (thumbs[0] ?? null);

  const w = Math.max(0, box.width - MARGIN * 2);
  const h = Math.max(0, box.height - MARGIN * 2);
  const scale = Math.min(w / (asset.width || 1), h / (asset.height || 1));
  const picture = { width: Math.floor((asset.width || 1) * scale), height: Math.floor((asset.height || 1) * scale) };

  return (
    <View
      style={styles.stage}
      onLayout={(e: LayoutChangeEvent) =>
        setBox({ width: e.nativeEvent.layout.width, height: e.nativeEvent.layout.height })
      }
    >
      {picture.width > 0 && picture.height > 0 ? (
        <View style={picture}>
          {uri ? <Image source={{ uri }} style={StyleSheet.absoluteFill} resizeMode="stretch" /> : <View style={styles.blank} />}
          <CropBox layerId={layer.id} crop={layer.crop} ratio={ratio} width={picture.width} height={picture.height} />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, paddingBottom: 6 },
  stage: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  blank: { ...StyleSheet.absoluteFill, backgroundColor: '#2A2A2A' },
});
