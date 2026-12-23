import { isAvailableAsync, shareAsync } from 'expo-sharing';
import { type ReactNode, useEffect, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { saveToGallery } from '@/media/export/gallery';
import type { ExportSettings } from '@/media/types';
import { Button, haptics, Icon, toast, tokens, Txt, useTheme } from '@/ui';

import { copyText } from '../lib/clipboard';
import { diagnosticsText } from '../lib/diagnostics';
import { recordError } from '../lib/errorLog';
import { fileSize } from './fileSize';
import { formatBytes, settingsLabel } from './exportMath';
import { readClosingMessage } from './galleryNote';
import { ProjectPreview } from './ProjectPreview';
import type { PreviewImage } from './usePreviewImage';

export function ExportFinished({
  uri,
  settings,
  message,
  image,
  onClose,
}: {
  uri: string;
  settings: ExportSettings;
  /** The exporter's closing message, if anything went differently than asked. */
  message: string | null;
  image: PreviewImage;
  onClose: () => void;
}) {
  const theme = useTheme();
  const closing = readClosingMessage(message);
  const [saved, setSaved] = useState(closing.saved);
  const [canShare, setCanShare] = useState(false);
  const [busy, setBusy] = useState<'share' | 'save' | null>(null);
  const size = fileSize(uri);

  useEffect(() => {
    isAvailableAsync().then(setCanShare, () => setCanShare(false));
  }, []);

  const share = async () => {
    setBusy('share');
    try {
      await shareAsync(uri, { mimeType: 'video/mp4', dialogTitle: 'Share video' });
    } catch (error) {
      recordError(error, 'share');
      toast('Sharing did not open', { kind: 'error' });
    } finally {
      setBusy(null);
    }
  };

  const save = async () => {
    setBusy('save');
    try {
      await saveToGallery(uri);
      haptics.success();
      setSaved(true);
      // Also takes the place of an earlier "could not save" message.
      toast('Saved to gallery', { kind: 'success' });
    } catch (error) {
      recordError(error, 'gallery');
      toast(error instanceof Error ? error.message : 'The gallery did not take the video', { kind: 'error' });
    } finally {
      setBusy(null);
    }
  };

  return (
    <Page testID="export-done">
      <ProjectPreview image={image} />
      <View style={styles.message}>
        <View style={[styles.badge, { backgroundColor: saved ? theme.accentSoft : theme.surface2 }]}>
          <Icon
            name={saved ? 'lucide:check' : 'lucide:triangle-alert'}
            size={26}
            color={saved ? theme.accent : theme.danger}
          />
        </View>
        <Txt size="xl" weight="bold" align="center">
          {saved ? 'Saved to gallery' : 'Finished, but not saved'}
        </Txt>
        {saved ? null : (
          <Txt size="md" align="center">
            {canShare
              ? 'The video could not be put in your gallery. Save it again, or share it somewhere else.'
              : 'The video could not be put in your gallery. Try saving it again.'}
          </Txt>
        )}
        {closing.note ? (
          <Txt size="sm" align="center">
            {closing.note}
          </Txt>
        ) : null}
        <Txt size="sm" dim align="center">
          {settingsLabel(settings)}
          {size === null ? '' : ` · ${formatBytes(size)}`}
        </Txt>
      </View>
      <View style={styles.actions}>
        {saved ? null : (
          <Button
            label="Save to gallery"
            icon="lucide:download"
            variant="primary"
            full
            loading={busy === 'save'}
            disabled={busy !== null}
            onPress={() => void save()}
            testID="export-save-again"
          />
        )}
        {canShare ? (
          <Button
            label="Share"
            icon="lucide:share-2"
            variant={saved ? 'primary' : 'secondary'}
            full
            loading={busy === 'share'}
            disabled={busy !== null}
            onPress={() => void share()}
            testID="export-share"
          />
        ) : null}
        <Button
          label="Back to editing"
          variant={saved ? 'secondary' : 'ghost'}
          full
          onPress={onClose}
          testID="export-close"
        />
      </View>
    </Page>
  );
}

export function ExportFailed({
  message,
  onRetry,
  onClose,
}: {
  message: string;
  onRetry: () => void;
  onClose: () => void;
}) {
  const theme = useTheme();
  // The exporter writes a sentence for people first, then a blank line and the technical text.
  const [summary = message, ...rest] = message.split('\n\n');
  const technical = rest.join('\n\n');
  return (
    <Page testID="export-failed" centered>
      <View style={styles.message}>
        <View style={[styles.badge, { backgroundColor: theme.surface2 }]}>
          <Icon name="lucide:triangle-alert" size={26} color={theme.danger} />
        </View>
        <Txt size="xl" weight="bold">
          Export failed
        </Txt>
        <Txt size="md" align="center">
          {summary}
        </Txt>
        <Txt size="sm" dim align="center">
          Your project is safe.
        </Txt>
      </View>
      {technical ? (
        <ScrollView
          style={[styles.details, { backgroundColor: theme.surface2, borderColor: theme.line }]}
          contentContainerStyle={styles.detailsInner}
        >
          <Txt size="sm" color={theme.textDim}>
            {technical}
          </Txt>
        </ScrollView>
      ) : null}
      <View style={styles.actions}>
        <Button label="Try again" variant="primary" full onPress={onRetry} testID="export-retry" />
        <Button
          label="Copy details"
          icon="lucide:copy"
          variant="secondary"
          full
          onPress={() => copyText(diagnosticsText())}
          testID="export-copy"
        />
        <Button label="Back to editing" variant="ghost" full onPress={onClose} />
      </View>
    </Page>
  );
}

function Page({ children, testID, centered = false }: { children: ReactNode; testID: string; centered?: boolean }) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <Animated.View
      entering={FadeIn.duration(160)}
      accessibilityViewIsModal
      testID={testID}
      style={[
        StyleSheet.absoluteFill,
        styles.page,
        centered && styles.centered,
        { backgroundColor: theme.bg, paddingTop: insets.top + 24, paddingBottom: insets.bottom + 24 },
      ]}
    >
      {children}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  page: { alignItems: 'center', justifyContent: 'flex-end', paddingHorizontal: tokens.space.xl },
  centered: { justifyContent: 'center' },
  message: { alignItems: 'center', gap: tokens.space.sm, marginBottom: tokens.space.xl },
  badge: { width: 52, height: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center' },
  details: {
    alignSelf: 'stretch',
    flexGrow: 0,
    maxHeight: 180,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    marginBottom: tokens.space.xl,
  },
  detailsInner: { padding: tokens.space.md },
  actions: { alignSelf: 'stretch', gap: tokens.space.sm },
});
