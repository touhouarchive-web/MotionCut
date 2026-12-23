import { memo } from 'react';

import type { Layer } from '@/engine/types';
import { type ClipDragInfo, TimelineRow } from '@/ui/timeline';

import { Clip } from './Clip';
import type { LaneRow } from './lanes';

type LaneProps = {
  row: Extract<LaneRow, { type: 'lane' }>;
  onPressClip: (layer: Layer) => void;
  onDrop: (info: ClipDragInfo) => boolean;
};

export const LaneClips = memo(function LaneClips({ row, onPressClip, onDrop }: LaneProps) {
  const off = row.track.hidden || row.track.muted;
  return (
    <TimelineRow id={row.key} style={off ? { opacity: 0.4 } : undefined}>
      {row.layers.map((layer) => (
        <Clip key={layer.id} layer={layer} height={row.height} onPress={onPressClip} onDrop={onDrop} />
      ))}
    </TimelineRow>
  );
});
