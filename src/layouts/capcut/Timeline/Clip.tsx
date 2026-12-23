import { memo } from 'react';

import type { Layer } from '@/engine/types';
import { useEditorStore } from '@/engine/useEditorStore';
import {
  BakeBadge, ClipBar, type ClipDragInfo, FilmStrip, KeyframeDiamonds, MarkerDots, SpeedBadge, WaveformStrip,
} from '@/ui/timeline';

import { LAYER_TYPE_ICON } from '../Dock/dockConfig';
import { useCapCutUi } from '../state/capcutUi';
import { clipColor, clipLabel } from './clipLook';

export type ClipProps = {
  layer: Layer;
  height: number;
  radius?: number;
  onPress: (layer: Layer) => void;
  onDrop: (info: ClipDragInfo) => boolean;
};

/** One clip on any lane. Every layer type has a look here, including those usually made in the other skin. */
export const Clip = memo(function Clip({ layer, height, radius, onPress, onDrop }: ClipProps) {
  const selected = useEditorStore((s) => s.selectedLayerIds.includes(layer.id));
  // While clips are being picked, a tap near a handle would be taken for the clip under it.
  const single = useEditorStore((s) => s.selectedLayerIds.length < 2);
  const picking = useCapCutUi((s) => s.multi);
  const pictures = layer.type === 'video' || layer.type === 'image';
  const timed = layer.type === 'video' || layer.type === 'audio';
  const icon = !layer.visible
    ? 'lucide:eye-off'
    : layer.locked
      ? 'lucide:lock'
      : pictures
        ? null
        : LAYER_TYPE_ICON[layer.type];
  return (
    <ClipBar
      layer={layer}
      height={height}
      radius={radius}
      color={clipColor(layer)}
      selected={selected}
      trimmable={single && !picking}
      onPress={onPress}
      onDrop={onDrop}
      // Pictures speak for themselves; only a hidden or locked one carries a mark.
      showLabel={!pictures || icon !== null}
      label={pictures ? null : clipLabel(layer)}
      icon={icon}
      badges={
        timed ? (
          <>
            <SpeedBadge layer={layer} />
            <BakeBadge layer={layer} />
          </>
        ) : undefined
      }
      overlay={<KeyframeDiamonds layer={layer} height={height} />}
      testID={`clip-${layer.id}`}
    >
      {pictures ? <FilmStrip layer={layer} height={height} /> : null}
      {layer.type === 'audio' ? <WaveformStrip layer={layer} height={height} /> : null}
      {/* Yellow, because the accent gets lost on the blue of a sound clip. */}
      <MarkerDots layer={layer} color="#FFD23F" size={5} />
    </ClipBar>
  );
});
