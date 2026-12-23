import { Canvas, Path, Skia } from '@shopify/react-native-skia';
import { memo, useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, { useAnimatedStyle } from 'react-native-reanimated';

import { useTheme } from '@/ui/theme';

import { useHost, useTimeline, useTimeWindow } from './context';
import { ZoomLayer } from './clip/ZoomLayer';
import { rulerLabel, rulerRange, rulerStep, tickScale } from './layout';
import { useLook } from './looks';
import { isInitialRun } from './refs';
import type { TimeRulerProps } from './types';

const LABEL_WIDTH = 56;
const LABEL_GAP = 46;

/** A scale that suits the zoom: frames, seconds, minutes. */
export const TimeRuler = memo(function TimeRuler({ variant, ...props }: TimeRulerProps) {
  const look = useLook();
  return (variant ?? look.ruler) === 'dots' ? <Labels {...props} /> : <Ticks {...props} />;
});

/**
 * One view per label interval, placed on the UI thread. Its dot sits at a
 * percentage of its width, so a pinch spreads them without any work here.
 */
function Labels({ height = 26, color, textColor }: TimeRulerProps) {
  const theme = useTheme();
  const { ppsState, fps, contentDuration, viewportWidth } = useTimeline();
  const { from, to } = useTimeWindow();
  const step = rulerStep(ppsState, fps, LABEL_GAP);
  // The scale goes on for a screen after the last clip, like the empty tracks below it.
  const end = contentDuration + viewportWidth / ppsState;
  const { first, last } = rulerRange(from, to, end, step.major);
  const cells: number[] = [];
  for (let i = first; i <= last; i++) cells.push(i);
  return (
    <View style={{ height }} pointerEvents="none">
      {cells.map((i) => (
        <Cell
          // The step is part of the key: with a new one, cell i means another time.
          key={`${step.major}-${i}`}
          time={i * step.major}
          major={step.major}
          label={rulerLabel(i * step.major, fps)}
          height={height}
          color={color ?? theme.textFaint}
          textColor={textColor ?? theme.textDim}
          layoutPps={ppsState}
        />
      ))}
    </View>
  );
}

type CellProps = {
  time: number;
  major: number;
  label: string;
  height: number;
  color: string;
  textColor: string;
  layoutPps: number;
};

const Cell = memo(function Cell({ time, major, label, height, color, textColor, layoutPps }: CellProps) {
  const { refs } = useHost();
  const { pps } = refs;
  const style = useAnimatedStyle(() => {
    const p = isInitialRun() ? layoutPps : pps.value;
    return { width: major * p, transform: [{ translateX: time * p }] };
  });
  return (
    <Animated.View style={[styles.cell, { height }, style]}>
      <Text style={[styles.label, { color: textColor }]} allowFontScaling={false} numberOfLines={1}>
        {label}
      </Text>
      <View style={[styles.dot, { top: height / 2 - 1, backgroundColor: color }]} />
    </Animated.View>
  );
});

/** Lengths of the three kinds of ticks. */
const SHORT = 5;
const MEDIUM = 12;
const LONG = 18;
const TILE = 480;

/**
 * Hundreds of lines a few px apart: drawn on a few canvases that scroll along,
 * instead of one view each. Only what exists has a scale: 0 to the end.
 */
function Ticks({ height = LONG, color = '#3A3F53', endColor }: TimeRulerProps) {
  const theme = useTheme();
  const { fps, contentDuration } = useTimeline();
  const { from, to } = useTimeWindow();
  return (
    <View style={{ height }} pointerEvents="none">
      <ZoomLayer>
        {(pps) => {
          const width = Math.min(contentDuration, to) * pps;
          const tiles = [];
          for (let i = Math.max(0, Math.floor((from * pps) / TILE)); i * TILE < width; i++) {
            const right = Math.min(TILE, contentDuration * pps + 1 - i * TILE);
            tiles.push(<TickTile key={i} left={i * TILE} width={Math.ceil(right)} pps={pps} fps={fps} color={color} />);
          }
          return tiles;
        }}
      </ZoomLayer>
      <EndMark time={0} length={LONG} color={endColor ?? theme.accent} />
      <EndMark time={contentDuration} length={SHORT} color={endColor ?? theme.accent} />
    </View>
  );
}

type TickTileProps = { left: number; width: number; pps: number; fps: number; color: string };

const TickTile = memo(function TickTile({ left, width, pps, fps, color }: TickTileProps) {
  const path = useMemo(() => {
    const { short, medium, long } = tickScale(pps, fps);
    const builder = Skia.PathBuilder.Make();
    const step = short * pps;
    for (let i = Math.max(0, Math.ceil((left - 1) / step)); i * step < left + width; i++) {
      const length = i % long === 0 ? LONG : i % medium === 0 ? MEDIUM : SHORT;
      builder.addRect(Skia.XYWHRect(i * step - left, 0, 1, length));
    }
    return builder.build();
  }, [left, width, pps, fps]);
  return (
    <Canvas style={{ position: 'absolute', left, top: 0, width, height: LONG }} pointerEvents="none">
      <Path path={path} color={color} />
    </Canvas>
  );
});

function EndMark({ time, length, color }: { time: number; length: number; color: string }) {
  const { refs } = useHost();
  const { pps } = refs;
  const style = useAnimatedStyle(() => ({ transform: [{ translateX: time * pps.value }] }));
  return <Animated.View style={[styles.endMark, { height: length, backgroundColor: color }, style]} />;
}

const styles = StyleSheet.create({
  cell: { position: 'absolute', left: 0, top: 0 },
  label: {
    position: 'absolute',
    left: -LABEL_WIDTH / 2,
    top: 7,
    width: LABEL_WIDTH,
    textAlign: 'center',
    fontSize: 10,
    fontVariant: ['tabular-nums'],
    includeFontPadding: false,
  },
  dot: { position: 'absolute', left: '50%', width: 2, height: 2, borderRadius: 1, marginLeft: -1 },
  endMark: { position: 'absolute', left: 0, top: 0, width: 1.25 },
});
