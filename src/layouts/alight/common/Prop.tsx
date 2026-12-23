import type { ID, PropertyPath } from '@/engine/types';
import { usePlayback } from '@/media/PlaybackProvider';
import type { ColorPropertyProps, PropertySliderProps } from '@/ui';
import { ColorProperty, PropertySlider, toast } from '@/ui';

import { useAlightUi } from '../state/alightUi';
import { goToSegment } from './keyframes';
import { getLayer } from './project';

/** "Edit curve" of a single property leads to this skin's docked curve editor. */
function useEditCurve(layerId: ID, paths: PropertyPath[], title: string) {
  const { getTime, seek } = usePlayback();
  return () => {
    const layer = getLayer(layerId);
    if (layer && goToSegment(layer, paths, getTime(), seek)) useAlightUi.getState().editCurve({ paths, title, reset: null });
    else toast('Add two keyframes first, then shape the motion between them');
  };
}

/** One animatable number. The panel beside the left rail is narrow, so the slider gets the width under its name. */
export function Prop(props: PropertySliderProps) {
  const { layerId, path, linkedPaths, label } = props;
  const editCurve = useEditCurve(layerId, linkedPaths ? [path, ...linkedPaths] : [path], label);
  return <PropertySlider stacked {...props} onEditCurve={editCurve} />;
}

export function ColorProp(props: ColorPropertyProps) {
  const { layerId, path, label } = props;
  const editCurve = useEditCurve(layerId, [path], label);
  return <ColorProperty {...props} onEditCurve={editCurve} />;
}
