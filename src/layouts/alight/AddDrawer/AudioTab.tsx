import { useMemo } from 'react';
import { ActivityIndicator, FlatList, Pressable, StyleSheet, View } from 'react-native';

import type { MediaAsset } from '@/engine/types';
import { useProjectStore } from '@/engine/useProjectStore';
import { formatDuration, Icon, Txt, useTheme } from '@/ui';

import type { TabProps } from './AddDrawer';
import { useImport } from './useImport';

/** A sound file from the phone, then the sounds this project already has. */
export function AudioTab(_: TabProps) {
  const theme = useTheme();
  const { audio, reuse } = useImport();
  const assets = useProjectStore((s) => s.project?.assets);
  const sounds = useMemo(() => Object.values(assets ?? {}).filter((a) => a.kind === 'audio').reverse(), [assets]);
  return (
    <FlatList
      data={sounds}
      keyExtractor={(asset) => asset.id}
      ListHeaderComponent={
        <Row icon="lucide:folder-open" title="Import a sound file" note="MP3, M4A, WAV and more" busy={audio.busy} onPress={audio.run} testID="alight-import-audio" />
      }
      renderItem={({ item }: { item: MediaAsset }) => (
        <Row icon="lucide:music" title={item.name} note={formatDuration(item.duration)} disabled={reuse.busy} onPress={() => reuse.run(item)} testID={`alight-asset-${item.id}`} />
      )}
      ListFooterComponent={
        <Txt dim size="sm" style={styles.note}>
          To use the sound of a video, add the video and choose Extract audio in its “...” menu.
        </Txt>
      }
      style={{ backgroundColor: theme.surface2 }}
    />
  );
}

type RowProps = { icon: string; title: string; note: string; busy?: boolean; disabled?: boolean; onPress: () => void; testID: string };

function Row({ icon, title, note, busy = false, disabled = false, onPress, testID }: RowProps) {
  const theme = useTheme();
  return (
    <Pressable
      onPress={onPress}
      disabled={busy || disabled}
      style={({ pressed }) => [styles.row, { borderBottomColor: '#191B27' }, pressed && { backgroundColor: theme.raised }]}
      accessibilityRole="button"
      testID={testID}
    >
      <View style={styles.icon}>{busy ? <ActivityIndicator color={theme.accent} /> : <Icon name={icon} size={20} color={theme.text} />}</View>
      <View style={styles.text}>
        <Txt numberOfLines={1}>{title}</Txt>
        <Txt size="xs" dim tabular>
          {note}
        </Txt>
      </View>
      <Icon name="lucide:plus" size={18} color={theme.textDim} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 50, paddingHorizontal: 14, borderBottomWidth: 1 },
  icon: { width: 28, alignItems: 'center' },
  text: { flex: 1, minWidth: 0 },
  note: { padding: 14 },
});
