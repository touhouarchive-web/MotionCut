import { useMemo } from 'react';
import { Image, Pressable, StyleSheet, View } from 'react-native';

import { clampedSourceTime } from '@/engine/timeMap';
import type { Layer } from '@/engine/types';
import { useProjectStore } from '@/engine/useProjectStore';
import { useThumbnails } from '@/media/thumbnails';
import { haptics, Icon, Txt } from '@/ui';

import { look } from '../look';
import { useCapCutUi } from '../state/capcutUi';
import { PRIMARY_HEIGHT } from './lanes';

/** Mute and Cover, in front of time 0 of the storyline. They scroll with the film. */
export function MuteButton() {
  const muted = useProjectStore((s) => s.project?.primaryMuted ?? false);
  return (
    <Pressable
      testID="mute-clip-audio"
      accessibilityRole="switch"
      accessibilityLabel="Mute clip audio"
      accessibilityState={{ checked: muted }}
      onPress={() => {
        haptics.tick();
        useProjectStore.getState().setPrimaryMuted(!muted);
      }}
      style={({ pressed }) => [styles.button, pressed && styles.pressed]}
    >
      <Icon name={muted ? 'lucide:volume-off' : 'lucide:volume-2'} size={17} color={look.glyph} />
      <Txt numberOfLines={2} align="center" color={look.glyph} style={styles.caption}>
        {muted ? 'Unmute clip audio' : 'Mute clip audio'}
      </Txt>
    </Pressable>
  );
}

export function CoverButton({ clips }: { clips: Layer[] }) {
  const coverTime = useProjectStore((s) => s.project?.coverTime ?? 0);
  const clip = clips.find((c) => coverTime >= c.start && coverTime < c.start + c.duration) ?? clips[0];
  const media = clip?.type === 'video' || clip?.type === 'image' ? clip : null;
  const imageUri = useProjectStore((s) =>
    media?.type === 'image' ? (s.project?.assets[media.assetId]?.uri ?? null) : null,
  );
  const sourceTime = media?.type === 'video' ? clampedSourceTime(media, Math.max(0, coverTime - media.start)) : null;
  const times = useMemo(() => (sourceTime === null ? [] : [sourceTime]), [sourceTime]);
  const thumbs = useThumbnails(media?.assetId ?? '', times, PRIMARY_HEIGHT);
  const uri = imageUri ?? thumbs[0] ?? null;
  return (
    <Pressable
      testID="cover"
      accessibilityRole="button"
      accessibilityLabel="Cover"
      onPress={() => useCapCutUi.getState().openPanel('cover')}
      style={({ pressed }) => [styles.button, styles.cover, pressed && styles.pressed]}
    >
      {uri ? <Image source={{ uri }} style={StyleSheet.absoluteFill} resizeMode="cover" resizeMethod="resize" /> : null}
      <View style={styles.dim} />
      <Icon name="lucide:pencil-line" size={16} color="#FFFFFF" />
      <Txt align="center" style={styles.caption}>
        Cover
      </Txt>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: { width: PRIMARY_HEIGHT, height: PRIMARY_HEIGHT, alignItems: 'center', justifyContent: 'center', gap: 2 },
  cover: { borderRadius: 7, overflow: 'hidden', backgroundColor: look.field },
  dim: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(20, 20, 20, 0.45)' },
  caption: { fontSize: 9, lineHeight: 11 },
  pressed: { opacity: 0.6 },
});
