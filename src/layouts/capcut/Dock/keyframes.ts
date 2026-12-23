import { findKeyframeAt, getAnimatable, listAnimatable } from '@/engine/propertyPath';
import type { ID, Layer, PropertyPath } from '@/engine/types';
import { useProjectStore } from '@/engine/useProjectStore';

import { getLayer } from '../state/hooks';

const MOVEMENT: PropertyPath[] = [
  'transform.x', 'transform.y', 'transform.scaleX', 'transform.scaleY', 'transform.rotation', 'transform.opacity',
];
const CAMERA: PropertyPath[] = [
  'transform.x', 'transform.y', 'transform.z', 'transform.rotation', 'transform.rotationX', 'transform.rotationY', 'zoom',
];

/** Every property with a keyframe within half a frame of `localTime`. */
export function keyframedAt(layer: Layer, localTime: number, fps: number): PropertyPath[] {
  return listAnimatable(layer)
    .map((p) => p.path)
    .filter((path) => {
      const a = getAnimatable(layer, path);
      return a !== null && findKeyframeAt(a, localTime, fps) >= 0;
    });
}

/** What one tap on "Keyframe" records: the movement, plus whatever is animated already. */
export function pathsToRecord(layer: Layer): PropertyPath[] {
  const base = layer.type === 'audio' ? ['volume'] : layer.type === 'camera' ? CAMERA : MOVEMENT;
  const animated = listAnimatable(layer)
    .map((p) => p.path)
    .filter((path) => (getAnimatable(layer, path)?.keyframes.length ?? 0) > 0);
  return [...new Set([...base, ...animated])];
}

/** The diamond on the timeline stands for the whole instant, so removing it clears all of it. */
export function toggleKeyframeAtPlayhead(id: ID, time: number): 'added' | 'removed' | 'outside' {
  const layer = getLayer(id);
  const { project, toggleKeyframe } = useProjectStore.getState();
  if (!layer || !project) return 'outside';
  const local = time - layer.start;
  if (local < -1e-3 || local > layer.duration + 1e-3) return 'outside';
  const here = keyframedAt(layer, local, project.fps);
  toggleKeyframe(id, here.length > 0 ? here : pathsToRecord(layer), time);
  return here.length > 0 ? 'removed' : 'added';
}
