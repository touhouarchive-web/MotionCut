/**
 * The preview canvas with its editing overlay. Fills its parent.
 *
 * How a frame gets on screen: a mapper on the UI thread records `drawScene`
 * into an SkPicture whenever an input changes, and the canvas replays it. React
 * renders nothing during playback, and with nothing changing nothing runs.
 *
 * Why pictures and not an offscreen surface with a snapshot of it:
 * - A picture is a list of commands holding its own references to the images in
 *   it, so the JS wrappers can be released right after recording. Replay
 *   happens on the same thread a moment later, while the decoders' textures are
 *   still alive (the playback engine deletes them a few frames after dropping
 *   them from `frames`).
 * - Everything is rasterised once, at the view's own pixel size. A surface
 *   would cost a second full-size texture and a copy per frame, and would have
 *   to be redrawn to stay sharp when the workspace zooms; here zooming only
 *   changes the transform the same picture is replayed with.
 * - SkPictures hold GPU references, which must be released on the UI thread.
 *   `recordPicture` does that itself instead of waiting for the garbage
 *   collector (see picture.ts).
 */
import { Canvas, Group, Picture, Skia } from '@shopify/react-native-skia';
import type { SkPicture, Transforms3d } from '@shopify/react-native-skia';
import { memo, useEffect, useMemo, useState } from 'react';
import { PixelRatio, StyleSheet, View, type LayoutChangeEvent } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { useSharedValue } from 'react-native-reanimated';
import { scheduleOnRN, scheduleOnUI } from 'react-native-worklets';

import { useEditorStore } from '@/engine/useEditorStore';
import { parseColor } from '@/engine/interpolation';
import type { ID } from '@/engine/types';
import { useProjectStore } from '@/engine/useProjectStore';
import { usePlayback } from '@/media/PlaybackProvider';
import { useTheme } from '@/ui';

import { drawScene } from './drawScene';
import { useFontMap, type FontMap } from './fonts';
import { drawChecker } from './overlay/backdrop';
import { drawFrame, drawOverlay, hasOverlay } from './overlay/drawOverlay';
import { DrawToolbar } from './overlay/DrawToolbar';
import { EmptyHint } from './overlay/EmptyHint';
import { idleGesture, pathStatus, touchCancel, touchDown, touchMove, touchUp } from './overlay/gesture';
import { previewTime } from './overlay/layerInfo';
import { emptyPicture, inputsChanged, recordPicture, releaseSlot, type PictureSlot } from './overlay/picture';
import type { GizmoMode } from './overlay/model';
import { settlePending } from './overlay/settle';
import { useMapper } from './overlay/useMapper';
import { makeCtx, useOverlayModel } from './overlay/useOverlayModel';
import { previewSize, viewMap, type Size } from './overlay/viewportMath';
import { ZoomButton } from './overlay/ZoomButton';

const FONT_WAIT_MS = 5000;

export type SkiaViewportProps = {
  /** false: just the picture, no touch, gizmo, grid or hint. Default true. */
  interactive?: boolean;
  /**
   * 'pivot' shows only the anchor point of the selected layer and 'none' nothing,
   * for panels that have their own controls. Dragging moves the layer with any of
   * them. Default 'full'.
   */
  gizmo?: GizmoMode;
  /** Opens text editing. With it, a selected text gets an edit button in CapCut mode. */
  onEditText?: (layerId: ID) => void;
};

/** The app's fonts, or the phone's own if those can't be loaded: a preview without text beats none. */
function usePreviewFonts(): FontMap | null {
  const fonts = useFontMap();
  const [fallback, setFallback] = useState<FontMap | null>(null);
  useEffect(() => {
    if (fonts) return;
    const timer = setTimeout(() => setFallback({ provider: Skia.TypefaceFontProvider.Make() }), FONT_WAIT_MS);
    return () => clearTimeout(timer);
  }, [fonts]);
  return fonts ?? fallback;
}

export const SkiaViewport = memo(function SkiaViewport({ interactive = true, gizmo = 'full', onEditText }: SkiaViewportProps) {
  const playback = usePlayback();
  const { time, scene, activeCompId, frames, images, overrides, drawTick, isPlaying } = playback;
  const fonts = usePreviewFonts();
  const theme = useTheme();
  const hasSelection = useEditorStore((s) => s.selectedLayerIds.length > 0);
  const showGrid = useEditorStore((s) => s.showGrid) && interactive;
  const showSafeMargins = useEditorStore((s) => s.showSafeMargins) && interactive;

  const [size, setSize] = useState<Size>({ width: 0, height: 0 });
  const onLayout = (e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    setSize((old) => (old.width === width && old.height === height ? old : { width, height }));
  };

  const look = theme.mode === 'capcut' ? 'simple' : 'full';
  const { m, js, path, drawMode, activeMaskId } = useOverlayModel({ playback, fonts, size, look, gizmo, onEditText });
  const density = PixelRatio.get();

  // One each: a replaced picture gets released.
  const blanks = useMemo(() => [emptyPicture(), emptyPicture(), emptyPicture(), emptyPicture()] as const, []);
  const scenePicture = useSharedValue<SkPicture>(blanks[0]);
  const framePicture = useSharedValue<SkPicture>(blanks[1]);
  const overlayPicture = useSharedValue<SkPicture>(blanks[2]);
  const backPicture = useSharedValue<SkPicture>(blanks[3]);
  const sceneSlot = useSharedValue<PictureSlot | null>(null);
  const frameSlot = useSharedValue<PictureSlot | null>(null);
  const overlaySlot = useSharedValue<PictureSlot | null>(null);
  const backSlot = useSharedValue<PictureSlot | null>(null);
  const placement = useSharedValue<Transforms3d>([{ scale: 1 / density }]);

  // 1. Live values whose committed version has arrived are dropped, before anything draws.
  useMapper(
    () => {
      'worklet';
      settlePending(m);
    },
    [scene, m.pending, m.busy],
    [overrides, m.live, m.draft],
    [m, scene, overrides],
  );

  // 2. The composition.
  useMapper(
    () => {
      'worklet';
      const s = scene.value;
      const compId = activeCompId.value;
      const fontMap = m.fonts.value;
      const view = m.view.value;
      const comp = s === null || compId === null ? undefined : s.comps[compId];
      if (s === null || compId === null || comp === undefined || fontMap === null || view.width <= 0 || view.height <= 0) {
        if (inputsChanged(sceneSlot, ['blank'])) recordPicture(sceneSlot, scenePicture, null);
        return;
      }
      const at = previewTime(s, compId, time.value);
      const out = previewSize(view, comp, density);
      const frameMap = frames.value;
      const imageMap = images.value;
      const live = overrides.value;
      // The clock ticks at 60 Hz; a 30 fps project has a new picture every other time.
      const inputs = [at, s, compId, frameMap, imageMap, live, drawTick.value, out.width, out.height, fontMap];
      if (!inputsChanged(sceneSlot, inputs)) return;
      recordPicture(sceneSlot, scenePicture, (canvas) => {
        drawScene({
          canvas,
          scene: s,
          compId,
          time: at,
          width: out.width,
          height: out.height,
          frames: frameMap,
          images: imageMap,
          fonts: fontMap,
          overrides: live,
        });
      });
    },
    [time, scene, activeCompId, frames, images, overrides, drawTick, m.view, m.fonts],
    [scenePicture],
    [m, density, time, scene, activeCompId, frames, images, overrides, drawTick, scenePicture, sceneSlot],
  );

  // 3. Where it sits, with what moves along: the checkerboard behind it, grid and margins on top.
  useMapper(
    () => {
      'worklet';
      const s = scene.value;
      const compId = activeCompId.value;
      const comp = s === null || compId === null ? undefined : s.comps[compId];
      const view = m.view.value;
      if (comp === undefined || view.width <= 0 || view.height <= 0) {
        if (inputsChanged(frameSlot, ['blank'])) recordPicture(frameSlot, framePicture, null);
        if (inputsChanged(backSlot, ['blank'])) recordPicture(backSlot, backPicture, null);
        return;
      }
      const at = m.workspace.value;
      const { width, height } = comp;
      const seeThrough = parseColor(comp.background)[3] < 1;
      const map = viewMap(view, comp, at);
      if (inputsChanged(backSlot, [view, at, width, height, seeThrough])) {
        // At zoom 1 the picture's pixels fall exactly on the screen's.
        const snap = (v: number) => Math.round(v * density) / density;
        placement.value = [{ translateX: snap(map.x) }, { translateY: snap(map.y) }, { scale: at.zoom / density }];
        recordPicture(backSlot, backPicture, seeThrough ? (canvas) => drawChecker(canvas, map, comp) : null);
      }
      if (inputsChanged(frameSlot, [view, at, width, height, showGrid, showSafeMargins])) {
        const options = { grid: showGrid, safe: showSafeMargins };
        recordPicture(frameSlot, framePicture, showGrid || showSafeMargins ? (canvas) => drawFrame(canvas, map, comp, options) : null);
      }
    },
    [scene, activeCompId, m.view, m.workspace],
    [placement, framePicture, backPicture],
    [m, density, showGrid, showSafeMargins, scene, activeCompId, placement, framePicture, frameSlot, backPicture, backSlot],
  );

  // 4. Gizmo, masks, paths and guides.
  const { accent, accentText, textDim } = theme;
  useMapper(
    () => {
      'worklet';
      const s = scene.value;
      const compId = activeCompId.value;
      const c = makeCtx(m, js);
      if (!interactive || s === null || compId === null || !hasOverlay(c)) {
        if (inputsChanged(overlaySlot, ['blank'])) recordPicture(overlaySlot, overlayPicture, null);
        return;
      }
      const inputs = [
        previewTime(s, compId, time.value), s, compId, isPlaying.value, overrides.value, m.fonts.value, m.view.value,
        m.workspace.value, m.selection.value, m.maskId.value, m.mode.value, m.hot.value, m.guides.value,
        m.node.value, m.draft.value, m.live.value, m.look.value, m.gizmo.value, m.mainTrack.value, m.editsText.value, accent,
      ];
      if (!inputsChanged(overlaySlot, inputs)) return;
      recordPicture(overlaySlot, overlayPicture, (canvas) => drawOverlay(canvas, c, { accent, accentText, dim: textDim }));
    },
    [
      time, scene, activeCompId, isPlaying, overrides, m.fonts, m.view, m.workspace, m.selection, m.maskId,
      m.mode, m.hot, m.guides, m.node, m.draft, m.live, m.look, m.gizmo, m.mainTrack, m.editsText,
    ],
    [overlayPicture],
    [m, js, interactive, accent, accentText, textDim, time, scene, activeCompId, isPlaying, overrides, overlayPicture, overlaySlot],
  );

  // 5. What the drawing toolbar shows.
  const lastStatus = useSharedValue('');
  useMapper(
    () => {
      'worklet';
      const status = pathStatus(makeCtx(m, js));
      const key = `${status.selected}/${status.count}/${status.smooth}`;
      if (key === lastStatus.value) return;
      lastStatus.value = key;
      scheduleOnRN(js.nodeInfo, status.selected, status.count, status.smooth);
    },
    [scene, m.selection, m.maskId, m.mode, m.node, m.draft, m.live],
    [lastStatus],
    [m, js, scene, lastStatus],
  );

  useEffect(
    () => () => {
      scheduleOnUI(releaseSlot, sceneSlot);
      scheduleOnUI(releaseSlot, frameSlot);
      scheduleOnUI(releaseSlot, overlaySlot);
      scheduleOnUI(releaseSlot, backSlot);
    },
    [sceneSlot, frameSlot, overlaySlot, backSlot],
  );

  const touch = useSharedValue(idleGesture());
  const gesture = useMemo(
    () =>
      Gesture.Manual()
        .enabled(interactive)
        .shouldCancelWhenOutside(false)
        .onTouchesDown((e, manager) => {
          'worklet';
          if (touchDown(makeCtx(m, js), touch.value, e.changedTouches, Date.now())) manager.activate();
        })
        .onTouchesMove((e, manager) => {
          'worklet';
          if (touchMove(makeCtx(m, js), touch.value, e.changedTouches, Date.now())) manager.activate();
        })
        .onTouchesUp((e, manager) => {
          'worklet';
          if (touchUp(makeCtx(m, js), touch.value, e.changedTouches, Date.now())) manager.end();
        })
        .onTouchesCancelled(() => {
          'worklet';
          touchCancel(makeCtx(m, js), touch.value);
        })
        .onFinalize(() => {
          'worklet';
          if (touch.value.phase !== 'idle') touchCancel(makeCtx(m, js), touch.value);
        }),
    [interactive, m, js, touch],
  );

  // Never re-created: the canvas follows the shared values by itself.
  const drawing = useMemo(
    () => (
      <Canvas style={StyleSheet.absoluteFill} pointerEvents="none">
        <Picture picture={backPicture} />
        <Group transform={placement}>
          <Picture picture={scenePicture} />
        </Group>
        <Picture picture={framePicture} />
        <Picture picture={overlayPicture} />
      </Canvas>
    ),
    [placement, backPicture, scenePicture, framePicture, overlayPicture],
  );

  const editsMaskPath = useProjectStore((s) => {
    const comp = s.project && s.activeCompId ? s.project.comps[s.activeCompId] : undefined;
    if (!comp || activeMaskId === null) return false;
    for (const id in comp.layers) {
      const mask = comp.layers[id]!.masks.find((k) => k.id === activeMaskId);
      if (mask) return mask.kind === 'path';
    }
    return false;
  });

  return (
    <View style={styles.root} onLayout={onLayout}>
      <GestureDetector gesture={gesture}>
        <View
          style={StyleSheet.absoluteFill}
          collapsable={false}
          accessible
          accessibilityRole="image"
          accessibilityLabel="Preview"
          testID="canvas-viewport"
        >
          {drawing}
        </View>
      </GestureDetector>
      {interactive ? (
        <>
          <EmptyHint />
          {look === 'full' && hasSelection && drawMode === null ? <ZoomButton m={m} /> : null}
          <DrawToolbar mode={drawMode} editsMaskPath={editsMaskPath} path={path} m={m} js={js} />
        </>
      ) : null}
    </View>
  );
});

const styles = StyleSheet.create({
  root: { flex: 1, overflow: 'hidden' },
});
