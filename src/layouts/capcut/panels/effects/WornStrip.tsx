import { StyleSheet, View } from 'react-native';

import type { Effect, ID } from '@/engine/types';
import { Chip, Txt } from '@/ui';

import { look } from '../../look';
import { TileRow } from '../parts';
import { effectLabel } from './EffectDetails';

export const WORN_HEIGHT = 46;

/** Under the tiles: the effects the clip already has. A tap opens their settings. */
export function WornStrip({ effects, onOpen }: { effects: readonly Effect[]; onOpen: (id: ID) => void }) {
  return (
    <View style={styles.strip} testID="effect-worn">
      <Txt size="sm" dim style={styles.label}>
        In use
      </Txt>
      <View style={styles.chips}>
        <TileRow inset={6}>
          {effects.map((e) => (
            <Chip key={e.id} label={effectLabel(e)} icon={e.enabled ? undefined : 'lucide:eye-off'} onPress={() => onOpen(e.id)} />
          ))}
        </TileRow>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  strip: {
    position: 'absolute', left: 0, right: 0, bottom: 0, height: WORN_HEIGHT, flexDirection: 'row', alignItems: 'center',
    backgroundColor: look.panel, borderTopWidth: StyleSheet.hairlineWidth, borderColor: '#444548',
  },
  label: { paddingLeft: 14, paddingRight: 4 },
  chips: { flex: 1 },
});
