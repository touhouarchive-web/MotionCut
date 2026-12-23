import { useCallback, useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { cancelAnimation, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { useEditorStore } from '@/engine/useEditorStore';
import { useLayoutModeStore } from '@/engine/layoutModeStore';
import { AlightMotionLayout } from '@/layouts/alight/AlightMotionLayout';
import { CapCutLayout } from '@/layouts/capcut/CapCutLayout';
import { useAutosave } from '@/media/persistence';
import { PlaybackProvider } from '@/media/PlaybackProvider';
import { ErrorBoundary, type Theme, themeFor, UIHosts, useBackHandler } from '@/ui';

import { ExportScreen } from './export/ExportScreen';
import { ReportErrors } from './lib/ReportErrors';
import { closeEditor, openExport, stepBack } from './navigation';

type Mode = Theme['mode'];

/**
 * One playback clock and one set of stores above two interchangeable layouts.
 * Playhead, playback, selection, zoom, undo history and the open group all live
 * above the layouts, so switching replaces only what is on screen.
 */
export function EditorScreen() {
  return (
    <PlaybackProvider>
      {/* First child: its back handler registers before the layouts', which then win. */}
      <EditorBack />
      <Autosave />
      <LayoutStage />
      <ExportScreen />
      <UIHosts />
    </PlaybackProvider>
  );
}

function Autosave() {
  useAutosave();
  return null;
}

/** Sheets and panels take the back button first. Then it steps out one level at a time. */
function EditorBack() {
  useBackHandler(true, () => {
    const editor = useEditorStore.getState();
    if (editor.fullscreen) editor.toggle('fullscreen');
    else if (editor.drawMode) editor.setDrawMode(null);
    else stepBack();
  });
  return null;
}

const FADE_MS = 130;
const leave = () => void closeEditor();

/**
 * Swaps the layouts with a short cross-fade. Each layout has its own Skia canvas,
 * and a new canvas is empty until its first frame, so the old layout stays
 * underneath until the new one is opaque. Decoded frames live in PlaybackProvider:
 * the second canvas costs no decoder and starts on the frame already on screen.
 */
function LayoutStage() {
  const mode = useLayoutModeStore((s) => s.mode);
  const [{ base, top }, setShown] = useState<{ base: Mode; top: Mode | null }>({ base: mode, top: null });

  // Set during render, so the new layout mounts in the very commit that changes the theme.
  if (top === null && base !== mode) setShown({ base, top: mode });

  const settle = useCallback(() => {
    setShown({ base: useLayoutModeStore.getState().mode, top: null });
  }, []);

  return (
    <View style={[styles.fill, { backgroundColor: themeFor(mode).bg }]}>
      {(top === null ? [base] : [base, top]).map((m) => (
        <LayoutLayer key={m} mode={m} active={m === mode} onTop={m === top} onSettled={settle} />
      ))}
    </View>
  );
}

function LayoutLayer({
  mode,
  active,
  onTop,
  onSettled,
}: {
  mode: Mode;
  active: boolean;
  /** Lies over the other layout and fades in, or back out if the user changed their mind. */
  onTop: boolean;
  onSettled: () => void;
}) {
  const opacity = useSharedValue(onTop ? 0 : 1);

  useEffect(() => {
    if (!onTop) return;
    let second = 0;
    // Two frames give the new canvas time to draw before it starts to show.
    const first = requestAnimationFrame(() => {
      second = requestAnimationFrame(() => {
        opacity.value = withTiming(active ? 1 : 0, { duration: FADE_MS }, (finished) => {
          if (finished) scheduleOnRN(onSettled);
        });
      });
    });
    return () => {
      cancelAnimationFrame(first);
      cancelAnimationFrame(second);
      cancelAnimation(opacity);
    };
  }, [onTop, active, onSettled, opacity]);

  const fade = useAnimatedStyle(() => ({ opacity: opacity.value }));

  return (
    <Animated.View
      style={[StyleSheet.absoluteFill, fade]}
      pointerEvents={active ? 'auto' : 'none'}
      importantForAccessibility={active ? 'auto' : 'no-hide-descendants'}
      accessibilityElementsHidden={!active}
    >
      <ErrorBoundary
        name={mode === 'capcut' ? 'CapCut layout' : 'Alight layout'}
        secondary={{ label: 'Back to projects', onPress: leave }}
      >
        <ReportErrors where={mode}>
          {mode === 'capcut' ? (
            <CapCutLayout onClose={leave} onExport={openExport} />
          ) : (
            <AlightMotionLayout onClose={leave} onExport={openExport} />
          )}
        </ReportErrors>
      </ErrorBoundary>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
});
