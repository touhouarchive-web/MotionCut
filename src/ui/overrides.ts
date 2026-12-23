import type { SharedValue } from 'react-native-reanimated';

import { sampleNumber } from '@/engine/interpolation';
import type { ID, LiveOverrides, PropertyPath, Scene, TransformKey } from '@/engine/types';

const TRANSFORM_KEYS: Record<TransformKey, true> = {
  x: true, y: true, z: true, scaleX: true, scaleY: true, rotation: true, rotationX: true,
  rotationY: true, anchorX: true, anchorY: true, skewX: true, skewY: true, opacity: true,
};

/** 'transform.x' -> 'x'; null for properties that can't be previewed on the UI thread. */
export function transformKeyOf(path: PropertyPath): TransformKey | null {
  if (!path.startsWith('transform.')) return null;
  const key = path.slice('transform.'.length);
  return Object.prototype.hasOwnProperty.call(TRANSFORM_KEYS, key) ? (key as TransformKey) : null;
}

export type TransformValues = Partial<Record<TransformKey, number>>;

export function writeOverrides(
  overrides: SharedValue<LiveOverrides>,
  drawTick: SharedValue<number>,
  layerId: ID,
  values: TransformValues,
): void {
  'worklet';
  const all = overrides.value;
  overrides.value = { ...all, [layerId]: { ...all[layerId], ...values } };
  drawTick.value += 1;
}

export type ReleaseTarget = {
  overrides: SharedValue<LiveOverrides>;
  drawTick: SharedValue<number>;
  scene: SharedValue<Scene | null>;
  activeCompId: SharedValue<ID | null>;
  time: SharedValue<number>;
};

/**
 * Drops overrides once the compiled scene shows the committed values, so the
 * canvas never flashes the old ones between the store write and the recompile.
 */
export function releaseOverrides(target: ReleaseTarget, layerId: ID, values: TransformValues): void {
  'worklet';
  const { overrides, drawTick, scene, activeCompId, time } = target;
  const keys = Object.keys(values) as TransformKey[];
  let tries = 30;

  const isSettled = () => {
    const comp = scene.value?.comps[activeCompId.value ?? ''];
    const layer = comp?.layers[layerId] ?? comp?.parents[layerId];
    if (!layer) return true;
    for (const key of keys) {
      const shown = sampleNumber(layer.transform[key], time.value - layer.start);
      if (Math.abs(shown - (values[key] ?? 0)) > 1e-4) return false;
    }
    return true;
  };
  const step = () => {
    if (tries-- > 0 && !isSettled()) {
      requestAnimationFrame(step);
      return;
    }
    const own = overrides.value[layerId];
    if (!own) return;
    const kept: TransformValues = {};
    let any = false;
    for (const key of Object.keys(own) as TransformKey[]) {
      // A newer drag has already replaced this value: leave it alone.
      if (keys.includes(key) && own[key] === values[key]) continue;
      kept[key] = own[key];
      any = true;
    }
    const next: LiveOverrides = {};
    for (const id of Object.keys(overrides.value)) {
      const entry = overrides.value[id];
      if (id !== layerId && entry) next[id] = entry;
    }
    if (any) next[layerId] = kept;
    overrides.value = next;
    drawTick.value += 1;
  };
  step();
}
