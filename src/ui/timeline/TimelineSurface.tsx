import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  StyleSheet,
  useWindowDimensions,
  View,
  type AccessibilityActionEvent,
  type LayoutChangeEvent,
} from 'react-native';
import { GestureDetector } from 'react-native-gesture-handler';
import Animated, { useAnimatedReaction, useAnimatedStyle } from 'react-native-reanimated';
import { scheduleOnRN, scheduleOnUI } from 'react-native-worklets';

import { useEditorStore } from '@/engine/useEditorStore';
import { useProjectStore } from '@/engine/useProjectStore';
import { usePlayback } from '@/media/PlaybackProvider';
import { useTheme } from '@/ui/theme';

import { HostContext, TimelineContext } from './context';
import { InsertMarker, SnapLine } from './Guides';
import { clampPps, layoutRows, scrollIntoView, visibleRows, windowIndex, windowRange } from './layout';
import { readModel } from './model';
import { glide, stopEverything } from './motion';
import { useLook } from './looks';
import { PlayheadLine, TimeChip } from './PlayheadLine';
import { useTimelineRefs } from './refs';
import type { TimelineContextValue, TimelineSurfaceProps } from './types';
import { useDragHost } from './useDragHost';
import { useSurfaceGestures } from './useSurfaceGestures';
import { createWindowStore } from './windowStore';

const STEP_ACTIONS = [{ name: 'increment' as const }, { name: 'decrement' as const }];

export function TimelineSurface({
  contentDuration,
  rows: rowSpecs,
  children,
  stickyHeader,
  stickyHeaderHeight: headerHeight,
  stickyHeaderLeft,
  leftColumn,
  leftColumnWidth = 0,
  leftColumnHeader,
  leftColumnColor,
  focusRow = null,
  pinned,
  overlay,
  header,
  footer,
  playhead,
  paddingTop = 0,
  paddingBottom = 0,
  onBackgroundTap,
  backgroundColor,
  style,
  testID,
}: TimelineSurfaceProps) {
  const theme = useTheme();
  const look = useLook();
  const stickyHeaderHeight = headerHeight ?? (stickyHeader ? look.headerHeight : 0);
  const playback = usePlayback();
  const screen = useWindowDimensions();
  const fps = useProjectStore((s) => s.project?.fps ?? 30);
  const storedPps = useEditorStore((s) => clampPps(s.pxPerSecond));

  // The first frame uses a guess, so that clips are there before layout is known.
  const [size, setSize] = useState({ width: screen.width, height: 320 });
  const viewportWidth = Math.max(1, size.width - leftColumnWidth);
  const viewportHeight = Math.max(1, size.height - stickyHeaderHeight);

  // Skins rebuild their row list on every edit; what follows only cares when it says something new.
  const rowsKey = JSON.stringify([rowSpecs, paddingTop, paddingBottom]);
  const { rows, height: contentHeight } = useMemo(
    () => layoutRows(rowSpecs, paddingTop, paddingBottom),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [rowsKey],
  );
  const maxScrollY = Math.max(0, contentHeight - viewportHeight);

  const [firstModel] = useState(() => readModel(useProjectStore.getState(), rows));
  const refs = useTimelineRefs({
    time: playback.time,
    isScrubbing: playback.isScrubbing,
    pps: storedPps,
    viewportWidth,
    viewportHeight,
    duration: contentDuration,
    fps,
    rows,
    geometry: firstModel.geometry,
    magnetic: firstModel.magnetic,
  });
  const { time, pps, scrollY, overscroll } = refs;

  const [ppsState, setPpsState] = useState(storedPps);
  const [windowStore] = useState(() => {
    const index = windowIndex(playback.getTime(), storedPps, viewportWidth);
    const mounted = visibleRows(rows, 0, viewportHeight, viewportHeight);
    return createWindowStore({
      pps: storedPps,
      ...windowRange(index, storedPps, viewportWidth),
      firstRow: mounted.first,
      lastRow: mounted.last,
      pinnedLayer: null,
      pinnedRow: -1,
    });
  });

  const latest = useRef({ playback, onBackgroundTap, viewportWidth, size });
  useLayoutEffect(() => {
    latest.current = { playback, onBackgroundTap, viewportWidth, size };
  });

  // ── React → UI thread ──
  useLayoutEffect(() => {
    refs.viewportWidth.value = viewportWidth;
    refs.fps.value = fps;
  }, [refs, viewportWidth, fps]);

  useLayoutEffect(() => {
    refs.duration.value = contentDuration;
    const player = latest.current.playback;
    if (player.getTime() > contentDuration + 1e-6) player.seek(contentDuration);
  }, [refs, contentDuration]);

  const fitRows = useCallback(
    (max: number, visible: number) => {
      scheduleOnUI(() => {
        'worklet';
        refs.viewportHeight.value = visible;
        refs.maxScrollY.value = max;
        if (!refs.focused.value && refs.scrollY.value > max) refs.scrollY.value = glide(max);
      });
    },
    [refs],
  );
  useLayoutEffect(() => fitRows(maxScrollY, viewportHeight), [fitRows, maxScrollY, viewportHeight]);

  /**
   * A skin may animate the timeline's height. The UI thread follows every step;
   * React, which only needs to know which rows to mount, hears about the result.
   */
  const heightTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const measured = useRef(false);
  const onLayout = useCallback(
    (e: LayoutChangeEvent) => {
      const { width, height } = e.nativeEvent.layout;
      if (heightTimer.current) clearTimeout(heightTimer.current);
      const apply = () => setSize((old) => (old.width === width && old.height === height ? old : { width, height }));
      if (!measured.current || width !== latest.current.size.width || height > latest.current.size.height) {
        measured.current = true;
        apply();
        return;
      }
      const visible = Math.max(1, height - stickyHeaderHeight);
      fitRows(Math.max(0, contentHeight - visible), visible);
      heightTimer.current = setTimeout(apply, 120);
    },
    [contentHeight, fitRows, stickyHeaderHeight],
  );
  useEffect(
    () => () => {
      if (heightTimer.current) clearTimeout(heightTimer.current);
    },
    [],
  );

  // ── One row alone ──
  const focusTop = rows.find((r) => r.id === focusRow)?.top;
  const scrollBefore = useRef<number | null>(null);
  useLayoutEffect(() => {
    if (focusTop === undefined) {
      const back = scrollBefore.current;
      if (back === null) return;
      scrollBefore.current = null;
      scheduleOnUI(() => {
        'worklet';
        refs.focused.value = false;
        refs.scrollY.value = glide(back);
      });
      return;
    }
    if (scrollBefore.current === null) scrollBefore.current = refs.scrollY.value;
    scheduleOnUI(() => {
      'worklet';
      if (refs.fling.value === 'y') refs.fling.value = 'none';
      refs.focused.value = true;
      refs.scrollY.value = glide(focusTop - paddingTop);
    });
  }, [refs, focusTop, paddingTop]);

  // A layout switch can take the timeline away under the user's finger.
  useEffect(() => () => scheduleOnUI(stopEverything, refs), [refs]);

  // ── Zoom ──
  const relayout = useCallback(
    (next: number) => {
      const { playback: player, viewportWidth: width } = latest.current;
      windowStore.set({ pps: next, ...windowRange(windowIndex(player.getTime(), next, width), next, width) });
      setPpsState(next);
    },
    [windowStore],
  );
  const commitZoom = useCallback(
    (next: number) => {
      relayout(next);
      useEditorStore.getState().setPxPerSecond(next);
    },
    [relayout],
  );
  useEffect(() => {
    // Zoom changed elsewhere: a button, or a project that was opened.
    if (Math.abs(storedPps - refs.requestedPps.value) < 1e-3) return;
    refs.requestedPps.value = storedPps;
    pps.value = glide(storedPps);
    relayout(storedPps);
  }, [refs, pps, storedPps, relayout]);

  // ── What to mount ──
  const setTimeWindow = useCallback(
    (index: number, layoutPps: number, width: number) => windowStore.set(windowRange(index, layoutPps, width)),
    [windowStore],
  );
  useAnimatedReaction(
    () => windowIndex(time.value, ppsState, viewportWidth),
    (index, previous) => {
      if (index !== previous) scheduleOnRN(setTimeWindow, index, ppsState, viewportWidth);
    },
  );
  useLayoutEffect(() => {
    // The reaction hears about a new step, not about steps that got a new width.
    relayout(refs.requestedPps.value);
  }, [refs, viewportWidth, relayout]);
  const setRowWindow = useCallback(
    (firstRow: number, lastRow: number) => windowStore.set({ firstRow, lastRow }),
    [windowStore],
  );
  useAnimatedReaction(
    () => Math.round(scrollY.value / (viewportHeight / 2)),
    (step, previous) => {
      if (step === previous) return;
      const mounted = visibleRows(rows, (step * viewportHeight) / 2, viewportHeight, viewportHeight * 1.25);
      scheduleOnRN(setRowWindow, mounted.first, mounted.last);
    },
  );
  useLayoutEffect(() => {
    // The reaction above only hears about scrolling; rows can also change under a still list.
    const mounted = visibleRows(rows, refs.scrollY.value, viewportHeight, viewportHeight * 1.75);
    setRowWindow(mounted.first, mounted.last);
  }, [refs, rows, viewportHeight, setRowWindow]);

  // ── Gestures ──
  const pause = useCallback(() => latest.current.playback.pause(), []);
  const host = useDragHost(refs, windowStore, rows, firstModel, pause);
  const lastButtonTouch = useRef(0);
  const markButtonTouch = useCallback(() => {
    lastButtonTouch.current = Date.now();
  }, []);
  const backgroundTap = useCallback((at: number, rowIndex: number) => {
    // A Pressable without a background of its own lets the gesture system look through it.
    if (Date.now() - lastButtonTouch.current < 700) return;
    useEditorStore.getState().select(null);
    latest.current.onBackgroundTap?.({ time: at, rowIndex });
  }, []);
  const gestures = useSurfaceGestures(refs, leftColumnWidth, { pause, relayout, commitZoom, backgroundTap });

  const onAccessibilityAction = useCallback((e: AccessibilityActionEvent) => {
    if (e.nativeEvent.actionName === 'increment') latest.current.playback.stepFrames(1);
    if (e.nativeEvent.actionName === 'decrement') latest.current.playback.stepFrames(-1);
  }, []);

  const scrollToRow = useCallback(
    (id: string) => {
      const row = rows.find((r) => r.id === id);
      if (!row) return;
      scheduleOnUI(() => {
        'worklet';
        if (refs.focused.value) return;
        const to = scrollIntoView(
          refs.scrollY.value,
          refs.viewportHeight.value,
          row.top,
          row.height,
          refs.maxScrollY.value,
        );
        if (to !== refs.scrollY.value) refs.scrollY.value = glide(to);
      });
    },
    [refs, rows],
  );

  const value = useMemo<TimelineContextValue>(
    () => ({
      pps: refs.pps,
      ppsState,
      scrollY: refs.scrollY,
      viewportWidth,
      viewportHeight,
      leftColumnWidth,
      stickyHeaderHeight,
      contentDuration,
      fps,
      rows,
      timeToX: (t) => t * ppsState,
      xToTime: (x) => x / ppsState,
      scrollToRow,
      drag: refs.drag,
    }),
    [
      refs,
      ppsState,
      viewportWidth,
      viewportHeight,
      leftColumnWidth,
      stickyHeaderHeight,
      contentDuration,
      fps,
      rows,
      scrollToRow,
    ],
  );

  const centre = viewportWidth / 2;
  const contentStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: centre - time.value * pps.value - overscroll.value },
      { translateY: -scrollY.value },
    ],
  }));
  const headerStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: centre - time.value * pps.value - overscroll.value }],
  }));
  const columnStyle = useAnimatedStyle(() => ({ transform: [{ translateY: -scrollY.value }] }));

  const background = backgroundColor ?? theme.bg;
  return (
    <TimelineContext.Provider value={value}>
      <HostContext.Provider value={host}>
        <View style={[styles.root, { backgroundColor: background }, style]} testID={testID}>
          {header}
          <GestureDetector gesture={gestures.surface}>
            <View style={styles.surface} collapsable={false} onLayout={onLayout}>
              <View
                style={[styles.rows, { left: leftColumnWidth, top: stickyHeaderHeight }]}
                pointerEvents="box-none"
                collapsable={false}
              >
                <GestureDetector gesture={gestures.background}>
                  <View
                    style={StyleSheet.absoluteFill}
                    collapsable={false}
                    accessible
                    accessibilityRole="adjustable"
                    accessibilityLabel="Timeline"
                    accessibilityHint="Swipe up or down to step one frame"
                    accessibilityActions={STEP_ACTIONS}
                    onAccessibilityAction={onAccessibilityAction}
                  />
                </GestureDetector>
                {rows.some((r) => r.background) ? (
                  <Animated.View style={[styles.pinned, { height: contentHeight }, columnStyle]} pointerEvents="none">
                    {rows.map((r) =>
                      r.background ? (
                        <View
                          key={r.id}
                          style={[styles.lane, { top: r.top, height: r.height, backgroundColor: r.background }]}
                        />
                      ) : null,
                    )}
                  </Animated.View>
                ) : null}
                <Animated.View
                  style={[
                    styles.content,
                    { width: Math.max(1, contentDuration * ppsState), height: contentHeight },
                    contentStyle,
                  ]}
                  pointerEvents="box-none"
                  onTouchStart={markButtonTouch}
                >
                  <InsertMarker />
                  {children}
                </Animated.View>
                {pinned ? (
                  <Animated.View
                    style={[styles.pinned, { height: contentHeight }, columnStyle]}
                    pointerEvents="box-none"
                    onTouchStart={markButtonTouch}
                  >
                    {pinned}
                  </Animated.View>
                ) : null}
              </View>

              {stickyHeader ? (
                <View
                  style={[
                    styles.header,
                    { left: leftColumnWidth, height: stickyHeaderHeight, backgroundColor: background },
                  ]}
                  collapsable={false}
                >
                  <Animated.View style={[styles.content, headerStyle]} pointerEvents="box-none">
                    {stickyHeader}
                  </Animated.View>
                  {stickyHeaderLeft ? (
                    <View style={[styles.headerLeft, { backgroundColor: background }]} pointerEvents="box-none">
                      {stickyHeaderLeft}
                    </View>
                  ) : null}
                </View>
              ) : null}

              <View style={[styles.guides, { left: leftColumnWidth }]} pointerEvents="none">
                {playhead === undefined ? (
                  <>
                    <PlayheadLine />
                    {look.timeChip && stickyHeader ? <TimeChip /> : null}
                  </>
                ) : (
                  playhead
                )}
                {/* Above the playhead, which is itself something to snap to. */}
                <SnapLine />
              </View>

              {leftColumnWidth > 0 ? (
                <View
                  style={[
                    styles.column,
                    { width: leftColumnWidth, top: stickyHeaderHeight, backgroundColor: leftColumnColor ?? background },
                  ]}
                  collapsable={false}
                >
                  <Animated.View style={[styles.columnContent, { height: contentHeight }, columnStyle]}>
                    {leftColumn}
                  </Animated.View>
                </View>
              ) : null}
              {leftColumnWidth > 0 && stickyHeaderHeight > 0 ? (
                <View
                  style={[
                    styles.corner,
                    {
                      width: leftColumnWidth,
                      height: stickyHeaderHeight,
                      backgroundColor: leftColumnColor ?? background,
                    },
                  ]}
                >
                  {leftColumnHeader}
                </View>
              ) : null}

              {overlay ? (
                <View style={StyleSheet.absoluteFill} pointerEvents="box-none" onTouchStart={markButtonTouch}>
                  {overlay}
                </View>
              ) : null}
            </View>
          </GestureDetector>
          {footer}
        </View>
      </HostContext.Provider>
    </TimelineContext.Provider>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  surface: { flex: 1, overflow: 'hidden' },
  rows: { position: 'absolute', right: 0, bottom: 0, overflow: 'hidden' },
  // Children may lie outside of it (before 0, after the end) and stay visible.
  content: { position: 'absolute', left: 0, top: 0, width: 1, height: 1 },
  pinned: { position: 'absolute', left: 0, right: 0, top: 0 },
  lane: { position: 'absolute', left: 0, right: 0 },
  header: { position: 'absolute', top: 0, right: 0, overflow: 'hidden' },
  headerLeft: { position: 'absolute', left: 0, top: 0, bottom: 0, justifyContent: 'center' },
  guides: { position: 'absolute', top: 0, right: 0, bottom: 0, overflow: 'hidden' },
  column: { position: 'absolute', left: 0, bottom: 0, overflow: 'hidden' },
  columnContent: { position: 'absolute', left: 0, right: 0, top: 0 },
  corner: { position: 'absolute', left: 0, top: 0, overflow: 'hidden', justifyContent: 'center' },
});
