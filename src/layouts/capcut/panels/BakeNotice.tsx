import { ActivityIndicator, StyleSheet, View } from 'react-native';

import type { ID } from '@/engine/types';
import { retryFailedBakes, useBakeStatus } from '@/media/bakeStore';
import { Button, capcutTheme as theme, Icon, Txt } from '@/ui';

/** Progress of the retimed copy of a sped-up, slowed or reversed clip. */
export function BakeNotice({ layerId }: { layerId: ID }) {
  const status = useBakeStatus(layerId);
  if (status.state !== 'pending' && status.state !== 'error') return null;
  const failed = status.state === 'error';
  return (
    <View style={styles.root} accessibilityLiveRegion="polite">
      {failed ? (
        <Icon name="alert-circle-outline" size={18} color={theme.danger} />
      ) : (
        <ActivityIndicator size="small" color={theme.accent} />
      )}
      <Txt size="sm" color={failed ? theme.danger : theme.textDim} style={styles.text}>
        {failed ? status.message : `Preparing smooth playback ${Math.round(status.progress * 100)}%`}
      </Txt>
      {failed ? <Button size="sm" label="Try again" onPress={retryFailedBakes} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 36 },
  text: { flex: 1 },
});
