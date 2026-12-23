import { useCallback, useEffect, useState } from 'react';
import { type LayoutChangeEvent, StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated, { FadeIn, FadeOut, SlideInDown, SlideOutDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { groupOf } from '@/engine/selectors';
import { useEditorStore } from '@/engine/useEditorStore';
import { useProjectStore } from '@/engine/useProjectStore';
import { ErrorBoundary, useBackHandler, useTheme, useToastPlace } from '@/ui';

import { AddButton } from './AddButton';
import { AddDrawer } from './AddDrawer/AddDrawer';
import { CanvasZone } from './Canvas/CanvasZone';
import { Scrubber } from './Canvas/Scrubber';
import { Transport } from './Canvas/Transport';
import { useLayer, useSelectedIds } from './common/project';
import { CurveReadouts } from './Curve/CurveReadouts';
import { LayerDock } from './Dock/LayerDock';
import { PickDock } from './Dock/PickDock';
import { SectionFrame } from './Dock/SectionFrame';
import { EffectBrowser } from './Effects/EffectBrowser';
import { LayerStack } from './LayerStack/LayerStack';
import { Menus } from './Menus/Menus';
import { ProjectSettingsSheet } from './ProjectSettingsSheet';
import { screenState, zones } from './screen';
import { useAlightUi } from './state/alightUi';
import { TopBar } from './TopBar';

export type AlightMotionLayoutProps = { onClose: () => void; onExport: () => void };

/** Room for the slider above the transport in full screen. */
const SCRUBBER = 44;

/**
 * Top bar, canvas, transport, timeline. With a layer selected the timeline
 * shows only that layer's row, and a docked panel takes the rest: the button
 * grid, one section, or the curve editor.
 */
export function AlightMotionLayout({ onClose, onExport }: AlightMotionLayoutProps) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const screen = useWindowDimensions();
  const [size, setSize] = useState({ width: screen.width, height: screen.height });
  const onLayout = useCallback((e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    setSize((old) => (old.width === width && old.height === height ? old : { width, height }));
  }, []);
  const { width, height } = size;
  const zone = zones(height - insets.top - insets.bottom);

  const ids = useSelectedIds();
  const layer = useLayer(ids.length === 1 ? ids[0]! : null);
  const fullscreen = useEditorStore((s) => s.fullscreen);
  const drawMode = useEditorStore((s) => s.drawMode);
  const picking = useAlightUi((s) => s.picking);
  const section = useAlightUi((s) => s.section !== null);
  const curve = useAlightUi((s) => s.curve);
  const addOpen = useAlightUi((s) => s.addOpen);
  const state = screenState({ selected: ids.length, picking, section, curve, drawing: drawMode !== null });
  const docked = layer !== null && (state === 'layer' || state === 'section' || state === 'curve');

  useBackNavigation(onClose, ids.length > 0);
  useEffect(() => {
    // A mask that is being drawn in the other layout belongs to this section.
    if (useEditorStore.getState().drawMode === 'maskPath') useAlightUi.getState().openSection('masks');
    return () => useAlightUi.getState().closeAll();
  }, []);
  useEffect(() => {
    const ui = useAlightUi.getState();
    // Nothing that belongs to a selected layer outlives its selection, and the drawer makes way for one.
    if (ids.length === 0) {
      ui.closeSection();
    } else {
      if (ui.addOpen) ui.closeAdd();
      if (ui.settingsOpen) ui.setSettingsOpen(false);
    }
  }, [ids.length]);

  const timelineTop = insets.top + zone.top + zone.canvas + zone.transport;
  // At the lower edge of the canvas: further down they would cover the buttons one is about to press.
  useToastPlace(fullscreen ? null : height - timelineTop + zone.transport + 8);
  return (
    <View style={[styles.root, { backgroundColor: theme.surface }]} onLayout={onLayout} testID="alight-layout">
      {/* The rows run on behind the gesture bar; full screen keeps clear of it. */}
      <View style={[styles.column, { paddingTop: insets.top, paddingBottom: fullscreen ? insets.bottom : 0 }]}>
        {fullscreen ? null : <TopBar state={state} height={zone.top} width={width} onLeave={() => leave(onClose)} onExport={onExport} />}
        {/* The canvas keeps its place in the tree, so full screen doesn't restart it. */}
        <View key="canvas" style={fullscreen ? styles.fill : { height: zone.canvas }}>
          <CanvasZone />
        </View>
        {fullscreen ? (
          <View key="scrubber" style={{ height: SCRUBBER, justifyContent: 'center' }}>
            <Scrubber />
          </View>
        ) : null}
        <View key="transport">
          {!fullscreen && state === 'curve' && layer ? <CurveReadouts layer={layer} height={zone.transport} /> : <Transport height={zone.transport} />}
        </View>
        {fullscreen ? null : (
          <Animated.View key="stack" style={styles.fill} entering={FadeIn.duration(150)} exiting={FadeOut.duration(100)}>
            <ErrorBoundary name="Layers">
              <LayerStack focus={docked ? layer.id : null} bottomInset={insets.bottom} />
            </ErrorBoundary>
          </Animated.View>
        )}
      </View>
      {fullscreen ? null : (
        <ErrorBoundary name="Panels">
          {docked ? (
            <Animated.View
              style={[styles.panel, { height: zone.panel + insets.bottom, paddingBottom: insets.bottom, backgroundColor: theme.surface2 }]}
              entering={SlideInDown.duration(180)}
              exiting={SlideOutDown.duration(160)}
            >
              {state === 'layer' ? (
                <LayerDock layer={layer} height={zone.panel} width={width} />
              ) : (
                <Animated.View style={styles.fill} entering={FadeIn.duration(150)}>
                  <SectionFrame layer={layer} height={zone.panel} />
                </Animated.View>
              )}
            </Animated.View>
          ) : null}
          {state === 'pick' ? <PickDock bottomInset={insets.bottom} /> : null}
          {state === 'all' && !addOpen && drawMode === null ? <AddButton bottomInset={insets.bottom} /> : null}
          <AddDrawer width={width} height={zone.drawer} bottomInset={insets.bottom} />
          <ProjectSettingsSheet height={zone.drawer + insets.bottom} />
          <EffectBrowser width={width} topInset={insets.top} bottomInset={insets.bottom} />
        </ErrorBoundary>
      )}
      <Menus
        timelineTop={timelineTop}
        transportBottom={fullscreen ? insets.bottom + zone.transport : height - timelineTop + zone.transport}
        bottomInset={insets.bottom}
        timelineHeight={zone.timeline}
        canvasHeight={zone.canvas}
        panelHeight={zone.panel}
      />
    </View>
  );
}

/** Leaves an opened group first (and selects it), then the project. */
function leave(onClose: () => void): void {
  const { project, activeCompId, closeComp } = useProjectStore.getState();
  if (!project || !activeCompId || activeCompId === project.rootCompId) {
    onClose();
    return;
  }
  const group = groupOf(project, activeCompId);
  useAlightUi.getState().closeAll();
  closeComp();
  if (group) useEditorStore.getState().select(group.layer.id);
}

/**
 * Hardware back. One handler goes by what is open instead of by what opened
 * last: a new text layer is selected and shows its section in the same moment,
 * and a stroke selects its layer while drawing goes on. The menus, the drawer
 * and the browser open on top of all this and look after themselves; the
 * project closes last, and that part belongs to the editor screen.
 */
function useBackNavigation(onClose: () => void, selected: boolean): void {
  const inGroup = useProjectStore((s) => s.project !== null && s.activeCompId !== s.project.rootCompId);
  const picking = useAlightUi((s) => s.picking);
  const fullscreen = useEditorStore((s) => s.fullscreen);
  const drawing = useEditorStore((s) => s.drawMode !== null);
  useBackHandler(selected || inGroup || picking || fullscreen || drawing, () => {
    const editor = useEditorStore.getState();
    const ui = useAlightUi.getState();
    if (drawing) editor.setDrawMode(null);
    else if (fullscreen) editor.toggle('fullscreen');
    else if (picking) ui.setPicking(false);
    else if (selected && ui.curve) ui.setCurve(false);
    else if (selected && ui.section !== null) ui.closeSection();
    else if (selected) editor.select(null);
    else leave(onClose);
  });
}

const styles = StyleSheet.create({
  root: { flex: 1, overflow: 'hidden' },
  column: { flex: 1 },
  fill: { flex: 1 },
  panel: { position: 'absolute', left: 0, right: 0, bottom: 0, zIndex: 6 },
});
