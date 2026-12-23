import { memo } from 'react';

import type { EasingPanelProps } from '../props';
import { DockedEasing } from './DockedEasing';
import { SheetEasing } from './SheetEasing';
import { useSegmentEasing } from './useSegmentEasing';

/** Curve of the segment around the playhead, applied to all given paths. */
export const EasingPanel = memo(function EasingPanel({
  layerId,
  paths,
  onClose,
  graphHeight = 200,
  scroll = true,
  variant = 'sheet',
}: EasingPanelProps) {
  const segment = useSegmentEasing(layerId, paths);
  if (variant === 'docked') return <DockedEasing segment={segment} />;
  return <SheetEasing segment={segment} layerId={layerId} onClose={onClose} graphHeight={graphHeight} scroll={scroll} />;
});
