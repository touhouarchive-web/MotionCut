import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { Easing, SlideInDown, SlideOutDown } from 'react-native-reanimated';

import type { ID } from '@/engine/types';
import { useEditorStore } from '@/engine/useEditorStore';
import { ErrorBoundary } from '@/ui';

import type { PanelId } from '../Dock/dockConfig';
import { look } from '../look';
import { DOUBLE_TAP_MS, useCapCutUi } from '../state/capcutUi';
import { TitleHeader } from './frame';
import { PANEL_INFO } from './panelInfo';
import { PANELS } from './registry';

const CURVE = Easing.bezier(0.2, 0, 0, 1);

/** The layer a panel works on: the selected one, or for a transition the clip before the cut. */
export function usePanelLayerId(panel: PanelId | null): ID | null {
  const transitionFor = useCapCutUi((s) => s.transitionFor);
  const selected = useEditorStore((s) => (s.selectedLayerIds.length === 1 ? (s.selectedLayerIds[0] ?? null) : null));
  return panel === 'transition' ? transitionFor : selected;
}

/** The open panel. `height` includes `inset`, the system's gesture bar. */
export function PanelHost({
  panel, layerId, height, inset, keyboard,
}: {
  panel: PanelId | null;
  layerId: ID | null;
  height: number;
  inset: number;
  /** What the keyboard covers. A tall panel keeps its place behind it, a low one moves up. */
  keyboard: number;
}) {
  const [settled, setSettled] = useState<PanelId | null>(null);
  useEffect(() => {
    if (!panel) {
      setSettled(null);
      return;
    }
    // Counted from the first frame it is on screen: a panel full of live tiles takes a while to get there.
    let timer: ReturnType<typeof setTimeout> | undefined;
    const frame = requestAnimationFrame(() => {
      timer = setTimeout(() => setSettled(panel), DOUBLE_TAP_MS);
    });
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(timer);
    };
  }, [panel]);

  if (!panel) return null;
  const info = PANEL_INFO[panel];
  const Body = PANELS[panel];
  const covered = info.tall ? Math.max(keyboard, inset) : keyboard > 0 ? 0 : inset;
  // These may create the layer they edit, in the middle of a drag: they must survive it.
  const bodyKey = panel === 'effects' || panel === 'filters' || panel === 'adjust' ? 'look' : (layerId ?? 'project');

  return (
    <Animated.View
      key={panel}
      pointerEvents={settled === panel ? 'auto' : 'box-only'}
      entering={SlideInDown.duration(190).easing(CURVE)}
      exiting={SlideOutDown.duration(150).easing(CURVE)}
      style={[styles.panel, { height, bottom: info.tall ? 0 : keyboard, paddingBottom: covered }]}
    >
      {info.ownHeader ? null : <TitleHeader title={info.title} />}
      <View style={styles.body}>
        <ErrorBoundary
          name={info.title}
          resetKey={`${panel}:${layerId ?? ''}`}
          secondary={{ label: 'Close', onPress: () => useCapCutUi.getState().closePanel() }}
        >
          <Body key={bodyKey} layerId={layerId} />
        </ErrorBoundary>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  panel: {
    position: 'absolute',
    left: 0,
    right: 0,
    backgroundColor: look.panel,
    borderTopLeftRadius: 12,
    borderTopRightRadius: 12,
    overflow: 'hidden',
    elevation: 12,
  },
  body: { flex: 1 },
});
