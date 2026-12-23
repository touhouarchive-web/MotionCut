import { memo, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { StyleSheet, Text, View, type AccessibilityActionEvent, type LayoutChangeEvent } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useDerivedValue, useSharedValue, type SharedValue } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { useShallow } from 'zustand/react/shallow';

import { layerKeyframeTimes } from '@/engine/propertyPath';
import { activeComp, isLayerLocked } from '@/engine/selectors';
import type { Layer } from '@/engine/types';
import { useEditorStore } from '@/engine/useEditorStore';
import { useProjectStore } from '@/engine/useProjectStore';
import { haptics } from '@/ui/haptics';
import { Icon } from '@/ui/Icon';
import { useTheme } from '@/ui/theme';

import { RowContext, useHost, type DragHandlers } from '../context';
import { clamp, liveDuration, tapSlop } from '../layout';
import { LiveText } from '../LiveText';
import { useLook } from '../looks';
import { beginDrag, dragInfo, endDrag, updateDrag } from '../motion';
import { isInitialRun } from '../refs';
import { raised } from '../TimelineRow';
import { trimLimits } from '../trim';
import type { ClipBarProps, ClipDragInfo } from '../types';
import { useClipMounted, useClipWindow, useLayoutPps } from '../windowStore';
import { ClipContext, type ClipContextValue } from './context';
import { clipColor, clipIcon, clipLabel, typeName } from './look';
import { TrimHandle } from './TrimHandle';
import { useClipGeometry, type ClipGeometry } from './useClipGeometry';

const LIFT_DELAY = 280;
/** Dark line between clips that touch, px. */
const SEAM = 1;
/** Beyond the screen a handle can't reveal much in one go; more is drawn after the commit. */
const MAX_SPARE_PX = 600;
const CAPTION_INSET = 4;
const ACTIVATE = [{ name: 'activate' as const }];

/** A clip on its track. Mounted only near the viewport; the wrapper itself costs next to nothing. */
export const ClipBar = memo(function ClipBar(props: ClipBarProps) {
  const { layer } = props;
  const { window } = useHost();
  const mounted = useClipMounted(window, layer.id, layer.start, layer.duration);
  return mounted ? <Bar {...props} /> : null;
});

function Bar({
  layer,
  height,
  color,
  selected = false,
  onPress,
  onLongPress,
  trimmable = true,
  draggable = true,
  magnetic: magneticProp,
  verticalDrag = true,
  label,
  icon,
  showLabel = true,
  children,
  overlay,
  badges,
  radius = 6,
  selectedColor,
  handleStyle,
  handleWidth,
  handleColor,
  gripColor,
  labelAlign,
  highlightSegment = null,
  top = 0,
  onDragStart,
  onDragMove,
  onDrop,
  onTrim,
  onDragEnd,
  testID,
}: ClipBarProps) {
  const theme = useTheme();
  const look = useLook();
  const { refs, window, dragBegan, dragEnded } = useHost();
  const row = useContext(RowContext);
  const magnetic = magneticProp ?? row?.magnetic ?? false;
  const locked = useProjectStore((s) => {
    const comp = activeComp(s);
    return comp ? isLayerLocked(comp, layer) : layer.locked;
  });
  const snap = useEditorStore((s) => s.snapping);
  const layoutPps = useLayoutPps(window);
  const geometry = useClipGeometry(layer, magnetic);
  const { x, width, y, glideX, glideY, contentShift, lifted, instance } = geometry;
  const { id, type, trackId, start, duration } = layer;
  const canDrag = draggable && !locked;
  const canPress = onLongPress !== undefined;

  const handlers = useMemo<DragHandlers>(
    () => ({ onDragStart, onDragMove, onDrop, onTrim, onDragEnd }),
    [onDragStart, onDragMove, onDrop, onTrim, onDragEnd],
  );
  const press = useCallback(() => {
    if (onPress) onPress(layer);
    else useEditorStore.getState().select(layer.id);
  }, [onPress, layer]);
  const longPress = useCallback(() => onLongPress?.(layer), [onLongPress, layer]);
  const began = useCallback(
    (info: ClipDragInfo) => {
      haptics.impact();
      onLongPress?.(layer);
      dragBegan(layer, handlers, info);
    },
    [dragBegan, layer, handlers, onLongPress],
  );

  // ── Drawn part ──
  // Only the part near the screen is drawn: a long clip at high zoom would be a view of a million pixels.
  const seen = useClipWindow(window, id, start, duration);
  const fromStart = seen.from <= 0;
  const toEnd = seen.to >= duration;
  const { from: seenFrom, to: seenTo } = seen;
  const { pps, time, overscroll, viewportWidth, compact, ghostId } = refs;

  const bodyLeft = useDerivedValue(() => {
    if (fromStart) return 0;
    if (isInitialRun()) return seenFrom * layoutPps;
    const shrunk = ghostId.value === id ? compact.value : 0;
    return Math.max(0, seenFrom * pps.value + contentShift.value) * (1 - shrunk);
  });

  // ── Tap and lift ──
  const slop = tapSlop(duration * layoutPps);
  const rowIndex = row?.index ?? -1;
  const fromAbsoluteX = useSharedValue(0);
  const fromAbsoluteY = useSharedValue(0);
  const fromX = useSharedValue(0);
  const fromY = useSharedValue(0);
  const gesture = useMemo(() => {
    const hitSlop = { left: slop, right: slop, top: 0, bottom: 0 };
    const tap = Gesture.Tap()
      .maxDuration(LIFT_DELAY - 20)
      .hitSlop(hitSlop)
      .onEnd((_e, success) => {
        'worklet';
        if (success && !refs.swallowTap.value && refs.drag.mode.value === 'none') scheduleOnRN(press);
      });
    const lift = Gesture.Pan()
      .enabled(canDrag || canPress)
      .activateAfterLongPress(LIFT_DELAY)
      .maxPointers(1)
      .hitSlop(hitSlop)
      .onStart((e) => {
        'worklet';
        if (refs.drag.mode.value !== 'none') return;
        if (!canDrag) {
          scheduleOnRN(longPress);
          return;
        }
        const rows = refs.rows.value;
        let source = rowIndex;
        for (let i = 0; source < 0 && i < rows.length; i++) {
          if (rows[i]!.id === id || rows[i]!.trackId === trackId) source = i;
        }
        const barTop = (rows[source]?.top ?? 0) + top;
        // The touched view starts where the drawn part of the bar starts, see `body` below.
        const grabX = bodyLeft.value + e.x;
        const finger =
          x.value + grabX - refs.time.value * refs.pps.value - refs.overscroll.value + refs.viewportWidth.value / 2;
        const fingerY = barTop + e.y - refs.scrollY.value;
        fromAbsoluteX.value = e.absoluteX;
        fromAbsoluteY.value = e.absoluteY;
        fromX.value = finger;
        fromY.value = fingerY;
        beginDrag(
          refs,
          {
            mode: 'move',
            layerId: id,
            layerType: type,
            start,
            duration,
            row: source,
            barTop,
            grabX,
            grabY: e.y,
            vertical: verticalDrag,
            min: 0,
            max: 0,
            snap,
          },
          instance,
          finger,
          fingerY,
        );
        scheduleOnRN(began, dragInfo(refs, id));
      })
      .onUpdate((e) => {
        'worklet';
        if (refs.instance.value !== instance || !refs.spec.value) return;
        refs.fingerX.value = fromX.value + e.absoluteX - fromAbsoluteX.value;
        refs.fingerY.value = fromY.value + e.absoluteY - fromAbsoluteY.value;
        updateDrag(refs);
      })
      .onFinalize((_e, success) => {
        'worklet';
        if (refs.instance.value !== instance || !refs.spec.value) return;
        const info = dragInfo(refs, id);
        endDrag(refs);
        scheduleOnRN(dragEnded, id, success ? { mode: 'move', time: info.start, info } : null);
      });
    return Gesture.Race(lift, tap);
    // Shared values never change identity.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    refs, id, type, trackId, start, duration, slop, rowIndex, top, instance, canDrag, canPress, verticalDrag, snap,
    press, longPress, began, dragEnded,
  ]);

  // ── Look ──
  /** The selected bar lies above its neighbours, or they would cover its handles. */
  const level = selected ? 2 : 1;
  const showHandles = selected && trimmable && !locked;
  const handleKind = handleStyle ?? look.handles;
  // Solid handles are one piece with the bar's outline.
  const seam = showHandles && handleKind === 'solid' ? 0 : SEAM;
  const body = useAnimatedStyle(() => {
    if (isInitialRun()) {
      const right = (toEnd ? duration : seenTo) * layoutPps;
      return { width: Math.max(3, right - bodyLeft.value - seam), transform: [{ translateX: bodyLeft.value }] };
    }
    const shrunk = ghostId.value === id ? compact.value : 0;
    const drawn = toEnd ? width.value : Math.min(width.value, seenTo * pps.value + contentShift.value);
    const right = drawn + (width.value - drawn) * shrunk;
    return { width: Math.max(3, right - bodyLeft.value - seam), transform: [{ translateX: bodyLeft.value }] };
  });
  const content = useAnimatedStyle(() => ({ transform: [{ translateX: contentShift.value - bodyLeft.value }] }));
  const wrapper = useAnimatedStyle(() => ({
    transform: [{ translateX: x.value + glideX.value }, { translateY: y.value + glideY.value }],
    ...raised(lifted.value, level),
  }));
  const centred = (labelAlign ?? look.labelAlign) === 'center';
  const captionWidth = useSharedValue(0);
  const onCaptionLayout = useCallback(
    (e: LayoutChangeEvent) => {
      captionWidth.value = e.nativeEvent.layout.width;
    },
    [captionWidth],
  );
  /** Keeps the caption inside the part of the bar that is on screen. */
  const sticky = useAnimatedStyle(() => {
    if (isInitialRun()) return { transform: [{ translateX: 0 }] };
    const left = time.value * pps.value + overscroll.value - viewportWidth.value / 2 - x.value - glideX.value;
    if (!centred) {
      const at = clamp(left, 0, Math.max(0, width.value - 56));
      return { transform: [{ translateX: CAPTION_INSET + Math.max(0, at - bodyLeft.value) }] };
    }
    const from = clamp(left, 0, width.value);
    const to = clamp(left + viewportWidth.value, from, width.value);
    const at = Math.max(from + CAPTION_INSET, (from + to - captionWidth.value) / 2);
    return { transform: [{ translateX: at - bodyLeft.value }] };
  });
  const outlined = selected && (look.outline === 'always' || !showHandles);
  const frame = useAnimatedStyle(() => ({ opacity: outlined || (!isInitialRun() && lifted.value) ? 1 : 0 }));

  const tint = color ?? clipColor(type, theme);
  const frameColor = selectedColor ?? look.outlineColor ?? theme.accent;
  // Solid handles continue the outline, so the bar has no corners of its own between them.
  const corner = showHandles && handleKind === 'solid' ? 0 : radius;
  const name = !showLabel ? null : label === undefined ? clipLabel(layer) : label;
  const iconName = !showLabel ? null : icon === undefined ? clipIcon(type) : icon;
  // Film strips and waveforms are too busy to read a name on.
  const backed = type === 'video' || type === 'image' || type === 'audio';
  // Diamonds along the bottom edge: the caption moves up to make room for them.
  const raisedCaption = height >= 44 || (look.diamonds === 'bottom' && layerKeyframeTimes(layer).length > 0);

  const onAccessibilityAction = useCallback(
    (e: AccessibilityActionEvent) => {
      if (e.nativeEvent.actionName === 'activate') press();
    },
    [press],
  );
  const describe = `${typeName(type)} ${clipLabel(layer)}, from ${start.toFixed(1)} to ${(start + duration).toFixed(1)} seconds`;

  const bar = (
    <Animated.View style={[styles.wrapper, { top, height, zIndex: level }, wrapper]} pointerEvents="box-none">
      <GestureDetector gesture={gesture}>
        <Animated.View
          style={[styles.body, { height }, body]}
          collapsable={false}
          accessible
          accessibilityRole="button"
          accessibilityLabel={describe}
          accessibilityState={{ selected }}
          accessibilityActions={ACTIVATE}
          onAccessibilityAction={onAccessibilityAction}
          testID={testID}
        >
          <View style={[styles.paint, { borderRadius: corner, backgroundColor: tint }]}>
            <Animated.View style={[styles.content, { height }, content]} pointerEvents="none">
              {children}
            </Animated.View>
            {highlightSegment ? (
              <SegmentMark segment={highlightSegment} geometry={geometry} bodyLeft={bodyLeft} color={theme.accent} />
            ) : null}
            {name !== null || iconName !== null || badges || selected ? (
              <Animated.View
                style={[styles.caption, raisedCaption ? [styles.captionTop, height < 40 && styles.captionTight] : { height }, sticky]}
                pointerEvents="none"
                onLayout={centred ? onCaptionLayout : undefined}
              >
                {iconName !== null || name !== null ? (
                  <View style={[styles.name, backed && styles.backed]}>
                    {iconName !== null ? <Icon name={iconName} size={12} color="#FFFFFF" /> : null}
                    {name !== null ? (
                      <Text style={styles.nameText} numberOfLines={1} allowFontScaling={false}>
                        {name}
                      </Text>
                    ) : null}
                  </View>
                ) : null}
                {selected ? (
                  <DurationReadout geometry={geometry} duration={duration} always={look.durationBadge === 'selected'} />
                ) : null}
                {badges}
              </Animated.View>
            ) : null}
          </View>
          <Animated.View
            style={[styles.frame, { borderColor: frameColor, borderRadius: corner }, frame]}
            pointerEvents="none"
          />
        </Animated.View>
      </GestureDetector>
      {overlay}
      {showHandles ? (
        <Handles
          layer={layer}
          geometry={geometry}
          magnetic={magnetic}
          height={height}
          kind={handleKind}
          color={handleColor ?? (handleKind === 'solid' ? frameColor : look.handleColor)}
          gripColor={gripColor ?? look.handleMark}
          size={handleWidth ?? look.handleWidth}
          radius={3}
          snap={snap}
          handlers={handlers}
        />
      ) : null}
    </Animated.View>
  );

  return (
    <WithClipContext
      layerId={id}
      selected={selected}
      locked={locked}
      spare={showHandles ? MAX_SPARE_PX / layoutPps : 0}
      contentShift={contentShift}
      segment={highlightSegment}
    >
      {bar}
    </WithClipContext>
  );
}

function WithClipContext({ children, ...props }: ClipContextValue & { children: ReactNode }) {
  const { layerId, selected, locked, spare, contentShift, segment } = props;
  const from = segment?.from;
  const to = segment?.to;
  const value = useMemo(
    () => ({
      layerId,
      selected,
      locked,
      spare,
      contentShift,
      segment: from === undefined || to === undefined ? null : { from, to },
    }),
    [layerId, selected, locked, spare, contentShift, from, to],
  );
  return <ClipContext.Provider value={value}>{children}</ClipContext.Provider>;
}

/** Both trim handles. Separate, so that only the selected clip looks at its media and neighbours. */
function Handles({
  layer,
  magnetic,
  ...rest
}: {
  layer: Layer;
  geometry: ClipGeometry;
  magnetic: boolean;
  height: number;
  color: string;
  gripColor: string;
  kind: 'solid' | 'tab';
  size: number;
  radius: number;
  snap: boolean;
  handlers: DragHandlers;
}) {
  const free = rest.handlers.onTrim !== undefined;
  const { fps, assetDuration, previousEnd, nextStart } = useProjectStore(
    useShallow((s) => {
      const around = { previousEnd: 0, nextStart: Infinity };
      for (const other of Object.values(activeComp(s)?.layers ?? {})) {
        if (free || other.trackId !== layer.trackId || other.id === layer.id) continue;
        const end = other.start + other.duration;
        if (other.start < layer.start) around.previousEnd = Math.max(around.previousEnd, end);
        else around.nextStart = Math.min(around.nextStart, other.start);
      }
      const asset = 'assetId' in layer ? s.project?.assets[layer.assetId] : undefined;
      return { fps: s.project?.fps ?? 30, assetDuration: asset?.duration ?? 0, ...around };
    }),
  );
  const limits = useMemo(
    () => trimLimits(layer, { assetDuration, fps, magnetic, previousEnd, nextStart }),
    [layer, assetDuration, fps, magnetic, previousEnd, nextStart],
  );
  return (
    <>
      <TrimHandle edge="start" layer={layer} limits={limits} {...rest} />
      <TrimHandle edge="end" layer={layer} limits={limits} {...rest} />
    </>
  );
}

/** Length of the selected clip, counting along while a handle is dragged. */
function DurationReadout({
  geometry,
  duration,
  always,
}: {
  geometry: ClipGeometry;
  duration: number;
  /** false: only while an edge is dragged. */
  always: boolean;
}) {
  const { refs } = useHost();
  const { mode, duration: live } = refs.drag;
  const dragged = refs.instance;
  const { instance } = geometry;
  const [first] = useState(() => liveDuration(duration));
  const text = useDerivedValue(() => {
    if (isInitialRun()) return liveDuration(duration);
    const trimming = dragged.value === instance && (mode.value === 'trimStart' || mode.value === 'trimEnd');
    return liveDuration(trimming ? live.value : duration);
  });
  const shown = useAnimatedStyle(() => {
    if (always) return { display: 'flex' };
    if (isInitialRun()) return { display: 'none' };
    const trimming = dragged.value === instance && (mode.value === 'trimStart' || mode.value === 'trimEnd');
    return { display: trimming ? 'flex' : 'none' };
  });
  return (
    <Animated.View style={[styles.readout, shown]}>
      <LiveText text={text} initial={first} style={[styles.readoutText, { width: duration >= 60 ? 42 : 28 }]} />
    </Animated.View>
  );
}

/** The stretch between two keyframes that the curve editor is working on. */
function SegmentMark({
  segment,
  geometry,
  bodyLeft,
  color,
}: {
  segment: { from: number; to: number };
  geometry: ClipGeometry;
  bodyLeft: SharedValue<number>;
  color: string;
}) {
  const { refs } = useHost();
  const { pps } = refs;
  const { contentShift } = geometry;
  const { from, to } = segment;
  const style = useAnimatedStyle(() => ({
    width: Math.max(2, (to - from) * pps.value),
    transform: [{ translateX: from * pps.value + contentShift.value - bodyLeft.value }],
  }));
  return (
    <Animated.View style={[styles.segment, { borderColor: color }, style]} pointerEvents="none">
      <View style={[styles.segmentFill, { backgroundColor: color }]} />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrapper: { position: 'absolute', left: 0, width: 1 },
  body: { position: 'absolute', left: 0, top: 0 },
  paint: { ...StyleSheet.absoluteFill, overflow: 'hidden' },
  content: { position: 'absolute', left: 0, top: 0, width: 1 },
  segment: { position: 'absolute', left: 0, top: 0, bottom: 0, borderTopWidth: 2, borderBottomWidth: 2 },
  segmentFill: { ...StyleSheet.absoluteFill, opacity: 0.22 },
  caption: {
    position: 'absolute',
    left: 0,
    top: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  captionTop: { top: 3, height: 16 },
  /** On a low lane, clear of the diamonds under it. */
  captionTight: { top: 0 },
  name: { flexDirection: 'row', alignItems: 'center', gap: 4, height: 16, paddingHorizontal: 2, borderRadius: 4 },
  backed: { backgroundColor: 'rgba(0, 0, 0, 0.5)', paddingHorizontal: 4 },
  nameText: { color: '#FFFFFF', fontSize: 11, maxWidth: 220, includeFontPadding: false },
  frame: { ...StyleSheet.absoluteFill, borderWidth: 2 },
  readout: { height: 15, borderRadius: 4, paddingHorizontal: 3, backgroundColor: 'rgba(0, 0, 0, 0.5)', justifyContent: 'center' },
  readoutText: { color: '#FFFFFF', fontSize: 10, height: 15, textAlign: 'center' },
});
