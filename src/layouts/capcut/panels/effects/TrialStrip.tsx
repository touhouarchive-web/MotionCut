import { StyleSheet, View } from 'react-native';

import { EFFECTS } from '@/engine/effectRegistry';
import { effectPath } from '@/engine/propertyPath';
import type { Effect, ID } from '@/engine/types';
import { ColorProperty, IconButton, PropertySlider } from '@/ui';

import type { MenuItem } from '../../../effects/catalog';
import { look } from '../../look';

const ROW = 40;
const PAD = 5;
export const stripHeight = (knobs: number) => Math.max(2, knobs) * ROW + PAD * 2;

export type Knob = { effect: Effect; key: string; label: string };

/** Where the first settings aren't the ones to start with. */
const QUICK: Record<string, string[]> = { chillShake: ['horizontal', 'vertical', 'bpm'] };

/** The settings that matter most: named by a look, else the first ones of the effect. */
export function knobsOf(item: MenuItem, effects: readonly Effect[], limit: number): Knob[] {
  if (item.look) {
    return item.look.knobs.slice(0, limit).flatMap(([step, key, label]) => (effects[step]?.params[key] ? [{ effect: effects[step]!, key, label }] : []));
  }
  const effect = effects[0];
  if (!effect) return [];
  const { params } = EFFECTS[effect.type];
  const quick = QUICK[effect.type]?.flatMap((key) => params.find((p) => p.key === key) ?? []) ?? params;
  return quick.slice(0, QUICK[effect.type] ? 3 : limit).map((p) => ({ effect, key: p.key, label: p.label }));
}

/** Under the tiles while something is being tried: its main settings, and what else can be done with it. */
export function TrialStrip({ layerId, knobs, onMore, onKeep }: { layerId: ID; knobs: Knob[]; onMore: () => void; onKeep: () => void }) {
  return (
    <View style={styles.strip} testID="effect-strip">
      <View style={styles.sliders}>
        {knobs.map(({ effect, key, label }) => {
          const param = EFFECTS[effect.type].params.find((p) => p.key === key);
          if (!param) return null;
          const path = effectPath(effect.id, key);
          return param.kind === 'color' ? (
            <ColorProperty key={path} layerId={layerId} path={path} label={label} />
          ) : (
            <PropertySlider
              key={path} layerId={layerId} path={path} label={label} min={param.min} max={param.max} step={param.step} unit={param.unit}
              defaultValue={param.default} bipolar={param.min < 0}
            />
          );
        })}
      </View>
      <View style={styles.side}>
        <IconButton icon="lucide:sliders-horizontal" size={19} color={look.glyph} onPress={onMore} accessibilityLabel="All settings" testID="effect-more" />
        <IconButton icon="lucide:layers-plus" size={19} color={look.glyph} onPress={onKeep} accessibilityLabel="Keep it and add another" testID="effect-stack" />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  strip: {
    position: 'absolute', left: 0, right: 0, bottom: 0, flexDirection: 'row', alignItems: 'center', paddingVertical: PAD, paddingLeft: 14,
    backgroundColor: look.panel, borderTopWidth: StyleSheet.hairlineWidth, borderColor: '#444548',
  },
  sliders: { flex: 1, justifyContent: 'center' },
  side: { width: 44, marginLeft: 2, alignItems: 'center', borderLeftWidth: StyleSheet.hairlineWidth, borderColor: '#444548' },
});
