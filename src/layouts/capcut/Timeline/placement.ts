import type { ID } from '@/engine/types';
import { useProjectStore } from '@/engine/useProjectStore';

import { getLayer } from '../state/hooks';

/** No track has this id, and the engine then makes a new one: in front for pictures, beside the others for sound. */
const NEW_LANE = 'new-lane';

/** Moves a clip to a lane of its own. False if it is locked or gone. */
export function moveToNewLane(id: ID, start: number): boolean {
  const before = getLayer(id)?.trackId;
  useProjectStore.getState().moveLayer(id, start, NEW_LANE);
  const after = getLayer(id)?.trackId;
  return after !== undefined && after !== before;
}
