import { Fragment } from 'react';
import { View } from 'react-native';

import { EFFECTS } from '@/engine/effectRegistry';
import { effectPath } from '@/engine/propertyPath';
import type { Effect, ID } from '@/engine/types';
import { useProjectStore } from '@/engine/useProjectStore';
import { Chip, tokens } from '@/ui';

import { Label, Wrap } from '../common/parts';
import { ColorProp, Prop } from '../common/Prop';
import type { RailTarget } from '../state/alightUi';

/** A filter goes by the look that was picked for it. */
export function effectName({ type, preset }: Effect): string {
  const { label, presets } = EFFECTS[type];
  return presets?.find((p) => p.id === preset && p.id !== 'none')?.label ?? label;
}

/** What the left rail acts on while an effect is open: all of its parameters. */
export function effectTarget(effect: Effect): RailTarget {
  const { params } = EFFECTS[effect.type];
  return {
    paths: params.map((p) => effectPath(effect.id, p.key)),
    title: effectName(effect),
    reset: Object.fromEntries(params.map((p) => [effectPath(effect.id, p.key), p.default])),
  };
}

/** Preset and parameter controls of one effect, straight from the registry. */
export function EffectParams({ layerId, effect }: { layerId: ID; effect: Effect }) {
  const updateEffect = useProjectStore((s) => s.updateEffect);
  const def = EFFECTS[effect.type];
  return (
    <View style={{ gap: tokens.space.xxs }}>
      {def.params.map((param) => (
        <Fragment key={param.key}>
          {param.kind === 'color' ? (
            <ColorProp layerId={layerId} path={effectPath(effect.id, param.key)} label={param.label} />
          ) : (
            <Prop
              layerId={layerId}
              path={effectPath(effect.id, param.key)}
              label={param.label}
              min={param.min}
              max={param.max}
              step={param.step}
              unit={param.unit}
              defaultValue={param.default}
              bipolar={param.min < 0}
            />
          )}
        </Fragment>
      ))}
      {def.presets ? (
        <>
          <Label>Look</Label>
          <Wrap>
            {def.presets.map((preset) => (
              <Chip
                key={preset.id}
                label={preset.label}
                selected={(effect.preset ?? 'none') === preset.id}
                onPress={() => updateEffect(layerId, effect.id, { preset: preset.id })}
              />
            ))}
          </Wrap>
        </>
      ) : null}
    </View>
  );
}
