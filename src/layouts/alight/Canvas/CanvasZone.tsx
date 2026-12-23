import { memo } from 'react';
import { StyleSheet, View } from 'react-native';

import { SkiaViewport } from '@/canvas/SkiaViewport';
import { useEditorStore } from '@/engine/useEditorStore';
import { ErrorBoundary, IconButton, useTheme } from '@/ui';

import { useAlightUi } from '../state/alightUi';

/** Zone 2: the canvas from edge to edge. Its view options are in the transport's last menu. */
export const CanvasZone = memo(function CanvasZone() {
  const theme = useTheme();
  const fullscreen = useEditorStore((s) => s.fullscreen);
  const toggle = useEditorStore((s) => s.toggle);
  const openSection = useAlightUi((s) => s.openSection);
  // The transform pad moves the layer, so only its pivot is marked then.
  const pivotOnly = useAlightUi((s) => s.section === 'transform');
  return (
    <View style={[styles.root, { backgroundColor: theme.bg }]}>
      <ErrorBoundary name="Canvas">
        <SkiaViewport interactive={!fullscreen} gizmo={pivotOnly ? 'pivot' : 'full'} onEditText={() => openSection('editText')} />
      </ErrorBoundary>
      {fullscreen ? (
        <View style={styles.exit}>
          <IconButton icon="lucide:minimize" size={22} variant="soft" onPress={() => toggle('fullscreen')} accessibilityLabel="Leave full screen" testID="alight-fullscreen-exit" />
        </View>
      ) : null}
    </View>
  );
});

const styles = StyleSheet.create({
  root: { flex: 1, overflow: 'hidden' },
  exit: { position: 'absolute', right: 8, top: 8 },
});
