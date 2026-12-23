import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { FadeIn, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { ExportProgress, ExportSettings } from '@/media/types';
import { Button, tokens, Txt, useTheme } from '@/ui';

import { ProjectPreview } from './ProjectPreview';
import { settingsLabel, timeLeft } from './exportMath';
import type { PreviewImage } from './usePreviewImage';

const PHASES: Record<ExportProgress['phase'], string> = {
  preparing: 'Preparing clips',
  rendering: 'Rendering',
  saving: 'Saving to your gallery',
  done: 'Done',
  error: 'Stopped',
  cancelled: 'Stopping',
};

/** Covers the editor completely, so nothing behind it can be tapped while frames render. */
export function ExportProgressView({
  settings,
  startedAt,
  progress,
  image,
  onCancel,
}: {
  settings: ExportSettings;
  startedAt: number;
  progress: ExportProgress;
  image: PreviewImage;
  onCancel: () => void;
}) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const done = useSharedValue(0);
  const percent = Math.floor(progress.progress * 100);
  const remaining = progress.phase === 'rendering' ? timeLeft(progress.progress, Date.now() - startedAt) : null;

  useEffect(() => {
    done.value = withTiming(progress.progress, { duration: 180 });
  }, [progress.progress, done]);

  const bar = useAnimatedStyle(() => ({ transform: [{ scaleX: Math.max(0.001, done.value) }] }));

  return (
    <Animated.View
      entering={FadeIn.duration(160)}
      style={[
        StyleSheet.absoluteFill,
        styles.page,
        { backgroundColor: theme.bg, paddingTop: insets.top + 24, paddingBottom: insets.bottom + 24 },
      ]}
      accessibilityViewIsModal
      testID="export-progress"
    >
      <Txt size="lg" weight="semibold">
        Exporting
      </Txt>
      <Txt size="sm" dim style={styles.settings}>
        {settingsLabel(settings)}
      </Txt>
      <ProjectPreview image={image} />
      <View style={styles.status}>
        <Txt weight="bold" tabular style={styles.percent}>
          {percent}%
        </Txt>
        <View
          style={[styles.track, { backgroundColor: theme.track }]}
          accessibilityRole="progressbar"
          accessibilityLabel="Export progress"
          accessibilityValue={{ min: 0, max: 100, now: percent }}
        >
          <Animated.View style={[styles.fill, { backgroundColor: theme.accent }, bar]} />
        </View>
        <Txt size="md" dim align="center">
          {PHASES[progress.phase]}
          {remaining ? `. ${remaining}` : ''}
        </Txt>
        <Txt size="sm" color={theme.textFaint} align="center">
          {progress.phase === 'rendering' && progress.message
            ? progress.message
            : 'Keep MotionCut open until it finishes.'}
        </Txt>
      </View>
      <Button
        label="Cancel"
        variant="secondary"
        full
        onPress={onCancel}
        disabled={progress.phase === 'cancelled'}
        testID="export-cancel"
      />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  page: { alignItems: 'center', paddingHorizontal: tokens.space.xl },
  settings: { marginTop: 2 },
  status: { alignSelf: 'stretch', alignItems: 'center', gap: 10, marginBottom: tokens.space.xl },
  percent: { fontSize: 44, lineHeight: 50 },
  track: { alignSelf: 'stretch', height: 6, borderRadius: 3, overflow: 'hidden' },
  fill: { height: 6, borderRadius: 3, transformOrigin: 'left' },
});
