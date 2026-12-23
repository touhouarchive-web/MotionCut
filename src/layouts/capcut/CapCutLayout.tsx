import { useCallback, useEffect, useRef, useState } from 'react';
import { type LayoutChangeEvent, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useShallow } from 'zustand/react/shallow';

import { SkiaViewport } from '@/canvas/SkiaViewport';
import { useEditorStore } from '@/engine/useEditorStore';
import { useProjectStore } from '@/engine/useProjectStore';
import type { ID } from '@/engine/types';
import { useBackHandler, useKeyboardHeight, useToastPlace } from '@/ui';

import { BakeErrors } from './BakeErrors';
import { BusyPill } from './BusyPill';
import { ControlBar, CONTROLS_HEIGHT } from './ControlBar';
import { Dock } from './Dock/Dock';
import { panelFits } from './Dock/dockConfig';
import { FormatSheet } from './FormatSheet';
import { FullscreenControls } from './FullscreenControls';
import { look } from './look';
import { PanelHost, usePanelLayerId } from './panels/PanelHost';
import { PANEL_INFO, panelHeight } from './panels/panelInfo';
import { useCapCutUi } from './state/capcutUi';
import { getLayer, useLayer, useSelectedLayer } from './state/hooks';
import { CapCutTimeline } from './Timeline/CapCutTimeline';
import { TopBar } from './TopBar';
import { zones } from './zones';

/** Part of the screen a tall panel takes, and what it leaves for the canvas at least. */
const TALL = 0.66;
const LEAST_CANVAS = 150;
/** Ruler and main track together. A panel shows both of them or neither, never a sliver. */
const STORYLINE_ZONE = 88;
const clearOfStoryline = (wanted: number, room: number) => (room - wanted < STORYLINE_ZONE ? room : wanted);
const editText = (id: ID) => {
  useEditorStore.getState().select(id);
  useCapCutUi.getState().openPanel('text', 'presets');
};

export type CapCutLayoutProps = { onClose: () => void; onExport: () => void };

/**
 * CapCut mode. It holds only what is open on screen; the project, selection,
 * zoom and playhead live in the shared stores, so leaving it loses nothing.
 */
export function CapCutLayout({ onClose, onExport }: CapCutLayoutProps) {
  const insets = useSafeAreaInsets();
  const window = useWindowDimensions();
  const [size, setSize] = useState<{ width: number; height: number }>({ width: window.width, height: window.height });
  const [formatOpen, setFormatOpen] = useState(false);
  const fullscreen = useEditorStore((s) => s.fullscreen);
  const panel = useCapCutUi((s) => s.panel);

  const z = zones(size.height - insets.top - insets.bottom);
  const onLayout = useCallback((e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    setSize((prev) => (prev.width === width && prev.height === height ? prev : { width, height }));
  }, []);

  useEffect(() => {
    useCapCutUi.getState().reset();
    return () => useCapCutUi.getState().reset();
  }, []);
  usePanelsFollowSelection();
  useBackButton();

  const keyboard = useKeyboardHeight();
  const panelLayerId = usePanelLayerId(panel);
  const panelLayer = useLayer(panelLayerId);
  const tall = panel !== null && PANEL_INFO[panel].tall === true;
  const room = z.timeline + z.dock + insets.bottom;
  const canvasTop = insets.top + z.top;
  const height = !panel
    ? 0
    : tall
      ? Math.min(Math.max(size.height * TALL, keyboard + 130), size.height - canvasTop - LEAST_CANVAS)
      : keyboard > 0
        ? Math.min(panelHeight(panel, panelLayer), room, size.height - keyboard - canvasTop - LEAST_CANVAS)
        : clearOfStoryline(panelHeight(panel, panelLayer) + insets.bottom, room);
  const canvasHeight = tall ? size.height - height - canvasTop - 8 : z.canvas - CONTROLS_HEIGHT;

  // At the foot of the picture: down on the panels they would lie over the very controls in use.
  useToastPlace(fullscreen ? null : (tall ? height + 8 : size.height - canvasTop - z.canvas + CONTROLS_HEIGHT) + 10);

  const hidden = fullscreen ? 'no-hide-descendants' : 'auto';
  return (
    <View style={styles.root} onLayout={onLayout}>
      <View style={[styles.flex, { paddingTop: insets.top }]} importantForAccessibility={hidden} accessibilityElementsHidden={fullscreen}>
        <TopBar height={z.top} onClose={onClose} onExport={onExport} onFormat={() => setFormatOpen(true)} formatOpen={formatOpen} />
        <View style={[styles.canvasZone, { height: z.canvas }]}>
          <ControlBar />
        </View>
        <View style={styles.flex}>
          <CapCutTimeline />
        </View>
        <Dock height={z.dock} inset={insets.bottom} />
      </View>

      {/* One canvas for every mode: full screen and tall panels only resize it, so no frame is lost on the way. */}
      <View
        style={
          fullscreen
            ? [StyleSheet.absoluteFill, styles.black]
            : [styles.canvas, { top: canvasTop, height: canvasHeight }]
        }
      >
        <SkiaViewport interactive={!fullscreen} onEditText={editText} />
      </View>

      {fullscreen ? (
        <FullscreenControls />
      ) : (
        <>
          <PanelHost panel={panel} layerId={panelLayerId} height={height} inset={insets.bottom} keyboard={keyboard} />
          <BusyPill top={insets.top + z.top + z.canvas - CONTROLS_HEIGHT - 52} />
          <FormatSheet visible={formatOpen} onClose={() => setFormatOpen(false)} />
        </>
      )}
      <BakeErrors />
    </View>
  );
}

/** Keeps the open menu or panel in step with what is selected. */
function usePanelsFollowSelection(): void {
  const layer = useSelectedLayer();
  const count = useEditorStore((s) => s.selectedLayerIds.length);
  const id = layer?.id ?? null;
  const type = layer?.type ?? null;
  useEffect(() => {
    const ui = useCapCutUi.getState();
    if (ui.panel === 'transition' ? !getLayer(ui.transitionFor) : ui.panel !== null && !panelFits(ui.panel, getLayer(id))) {
      ui.closePanel();
    }
    // Selecting a clip leaves the menu; going back from the clip then lands on the main bar.
    if (count > 0 && ui.menu !== null) useCapCutUi.setState({ menu: null });
  }, [id, type, count]);

  // A panel or menu that opens ends the drawing, or its bar would stay on the canvas behind everything else.
  const { panel, menu } = useCapCutUi(useShallow((s) => ({ panel: s.panel, menu: s.menu })));
  useEffect(() => {
    if (panel !== null || menu !== null) useEditorStore.getState().setDrawMode(null);
  }, [panel, menu]);

  // Drawing a mask on the canvas closes the mask panel; it comes back when the drawing is done.
  const drawMode = useEditorStore((s) => s.drawMode);
  const masking = useRef<ID | null>(null);
  useEffect(() => {
    if (drawMode === 'maskPath') {
      masking.current = id;
      return;
    }
    const ui = useCapCutUi.getState();
    if (masking.current !== null && masking.current === id && ui.panel === null) ui.openPanel('mask');
    masking.current = null;
  }, [drawMode, id]);
}

/** Android back: closes the innermost thing that is open, and leaves the project only from the main bar. */
function useBackButton(): void {
  const editorBusy = useEditorStore((s) => s.fullscreen || s.drawMode !== null || s.selectedLayerIds.length > 0);
  const uiBusy = useCapCutUi((s) => s.panel !== null || s.menu !== null || s.multi);
  const inGroup = useProjectStore((s) => s.project !== null && s.activeCompId !== s.project.rootCompId);
  useBackHandler(editorBusy || uiBusy || inGroup, () => {
    const editor = useEditorStore.getState();
    const ui = useCapCutUi.getState();
    if (editor.fullscreen) editor.toggle('fullscreen');
    else if (editor.drawMode) editor.setDrawMode(null);
    else if (ui.panel) ui.closePanel();
    else if (ui.multi) {
      ui.setMulti(false);
      editor.select(null);
    } else if (editor.selectedLayerIds.length > 0) editor.select(null);
    else if (ui.menu) ui.openMenu(null);
    else useProjectStore.getState().closeComp();
  });
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: look.canvas, overflow: 'hidden' },
  flex: { flex: 1 },
  canvasZone: { justifyContent: 'flex-end' },
  canvas: { position: 'absolute', left: 0, right: 0 },
  black: { backgroundColor: '#000000' },
});
