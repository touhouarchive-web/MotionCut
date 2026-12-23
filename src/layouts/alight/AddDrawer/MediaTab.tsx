import { useMemo, useState } from 'react';
import { ActivityIndicator, FlatList, Image, Pressable, StyleSheet, View } from 'react-native';

import type { MediaAsset } from '@/engine/types';
import { useProjectStore } from '@/engine/useProjectStore';
import { useThumbnails } from '@/media/thumbnails';
import { formatDuration, Icon, Txt, useTheme } from '@/ui';

import { typeIcon } from '../common/layerInfo';
import type { TabProps } from './AddDrawer';
import { useImport } from './useImport';

const COLUMNS = 4;
type Kind = 'video' | 'image';
type Filter = { label: string; kinds: Kind[] };
const FILTERS: [Filter, Filter, Filter] = [
  { label: 'All', kinds: ['video', 'image'] },
  { label: 'Videos', kinds: ['video'] },
  { label: 'Photos', kinds: ['image'] },
];
type Cell = MediaAsset | 'browse';

/** The phone's gallery behind the first cell, then everything this project already has. */
export function MediaTab({ width }: TabProps) {
  const theme = useTheme();
  const { media, reuse } = useImport();
  const [filter, setFilter] = useState(0);
  const { label, kinds } = FILTERS[filter] ?? FILTERS[0];
  const assets = useProjectStore((s) => s.project?.assets);
  const cells = useMemo<Cell[]>(
    () => ['browse', ...Object.values(assets ?? {}).filter((a) => kinds.includes(a.kind as Kind)).reverse()],
    [assets, kinds],
  );
  const side = width / COLUMNS;
  return (
    <View style={styles.fill}>
      <FlatList
        data={cells}
        numColumns={COLUMNS}
        keyExtractor={(cell) => (cell === 'browse' ? cell : cell.id)}
        extraData={`${media.busy}${filter}${width}`}
        renderItem={({ item }) =>
          item === 'browse' ? (
            <View style={[styles.browse, { width: side, height: side }]}>
              <Pressable
                onPress={() => media.run(kinds)}
                disabled={media.busy}
                style={({ pressed }) => [styles.half, pressed && styles.pressed]}
                accessibilityRole="button"
                accessibilityLabel={`Pick from the gallery: ${label.toLowerCase()}`}
                testID="alight-import-media"
              >
                {media.busy ? <ActivityIndicator color={theme.accent} /> : <Icon name="lucide:image-plus" size={24} color={theme.text} />}
              </Pressable>
              <Pressable
                onPress={() => setFilter((filter + 1) % FILTERS.length)}
                style={({ pressed }) => [styles.half, pressed && styles.pressed]}
                accessibilityRole="button"
                accessibilityLabel={`Showing ${label.toLowerCase()}. Change`}
                testID="alight-media-filter"
              >
                <Txt size="sm">{label}</Txt>
                <View style={styles.corner} />
              </Pressable>
            </View>
          ) : (
            <Thumb asset={item} side={side} disabled={reuse.busy} onPress={() => reuse.run(item)} />
          )
        }
      />
      {cells.length === 1 ? (
        <View style={[styles.hint, { left: side, height: side }]} pointerEvents="none">
          <Txt dim size="sm">
            Pick photos and videos from your phone. What you use in this project shows up here again.
          </Txt>
        </View>
      ) : null}
    </View>
  );
}

type ThumbProps = { asset: MediaAsset; side: number; disabled: boolean; onPress: () => void };

function Thumb({ asset, side, disabled, onPress }: ThumbProps) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [{ width: side, height: side }, pressed && styles.pressed]}
      accessibilityRole="button"
      accessibilityLabel={`Add ${asset.name}`}
      testID={`alight-asset-${asset.id}`}
    >
      {asset.kind === 'video' ? <VideoThumb asset={asset} side={side} /> : <Image source={{ uri: asset.uri }} style={styles.picture} />}
      {asset.kind === 'video' ? (
        <View style={styles.length}>
          <Txt size="xs" tabular color="#FFFFFF">
            {formatDuration(asset.duration)}
          </Txt>
        </View>
      ) : null}
    </Pressable>
  );
}

const FIRST_FRAME = [0.1];
function VideoThumb({ asset, side }: { asset: MediaAsset; side: number }) {
  const theme = useTheme();
  const [uri] = useThumbnails(asset.id, FIRST_FRAME, Math.round(side));
  if (uri) return <Image source={{ uri }} style={styles.picture} />;
  return (
    <View style={[styles.picture, styles.centre, { backgroundColor: theme.raised }]}>
      <Icon name={typeIcon('video')} size={22} color={theme.textDim} />
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  browse: { padding: 4, gap: 4 },
  half: { flex: 1, borderRadius: 4, alignItems: 'center', justifyContent: 'center', backgroundColor: '#1B1E2B' },
  corner: { position: 'absolute', right: 3, top: 3, width: 0, height: 0, borderTopWidth: 5, borderLeftWidth: 5, borderTopColor: '#5B6076', borderLeftColor: 'transparent' },
  pressed: { opacity: 0.6 },
  picture: { width: '100%', height: '100%' },
  centre: { alignItems: 'center', justifyContent: 'center' },
  length: { position: 'absolute', right: 3, bottom: 3, paddingHorizontal: 4, borderRadius: 3, backgroundColor: 'rgba(0, 0, 0, 0.6)' },
  hint: { position: 'absolute', right: 0, top: 0, justifyContent: 'center', paddingHorizontal: 12 },
});
