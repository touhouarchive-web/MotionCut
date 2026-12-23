import { EFFECTS } from '@/engine/effectRegistry';
import { effectPath } from '@/engine/propertyPath';
import type { Effect, ID } from '@/engine/types';
import { ColorProperty, PropertySlider } from '@/ui';

/** The controls of one effect, straight from the registry. */
export function EffectParams({ layerId, effect }: { layerId: ID; effect: Effect }) {
  return EFFECTS[effect.type].params.map((p) =>
    p.kind === 'color' ? (
      <ColorProperty key={p.key} layerId={layerId} path={effectPath(effect.id, p.key)} label={p.label} disabled={!effect.enabled} />
    ) : (
      <PropertySlider
        key={p.key}
        layerId={layerId}
        path={effectPath(effect.id, p.key)}
        label={p.label}
        min={p.min}
        max={p.max}
        step={p.step}
        unit={p.unit}
        defaultValue={p.default}
        bipolar={p.min < 0}
        disabled={!effect.enabled}
      />
    ),
  );
}
