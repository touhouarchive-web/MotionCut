import { Canvas, Circle, DashPathEffect, Group, Line, Path, Skia, vec } from '@shopify/react-native-skia';
import { memo } from 'react';
import { StyleSheet } from 'react-native';
import type { SharedValue } from 'react-native-reanimated';
import { useDerivedValue } from 'react-native-reanimated';

import type { Vec2 } from '@/engine/types';

import type { Theme } from '../theme';
import type { Plot, YRange } from './curveGeometry';
import { toPlotX, toPlotY } from './curveGeometry';
import { curvePath } from './curvePath';

/** Columns of the fine grid; its cells are square. */
const CELLS = 24;

type Props = {
  plot: Plot;
  height: number;
  theme: Theme;
  handles: SharedValue<number[]>;
  samples: Vec2[] | null;
  range: Readonly<SharedValue<YRange>>;
  activeHandle: SharedValue<number>;
  /** Playhead inside the segment, 0..1; negative hides the line. */
  playhead: Readonly<SharedValue<number>>;
};

/** Graph of the docked curve panel: fine grid, big round handles, dashed playhead. */
export const DockedGraph = memo(function DockedGraph({
  plot, height, theme, handles, samples, range, activeHandle, playhead,
}: Props) {
  const top = useDerivedValue(() => toPlotY(plot, range.value, 1));
  const bottom = useDerivedValue(() => toPlotY(plot, range.value, 0));
  const right = plot.x + plot.width;

  const grid = useDerivedValue(() => {
    const path = Skia.PathBuilder.Make();
    const cell = plot.width / CELLS;
    for (let i = 0; i <= CELLS; i++) {
      path.moveTo(plot.x + i * cell, 0).lineTo(plot.x + i * cell, height);
    }
    for (let y = bottom.value % cell; y < height; y += cell) {
      path.moveTo(plot.x, y).lineTo(right, y);
    }
    return path.build();
  });
  const limits = useDerivedValue(() =>
    Skia.PathBuilder.Make()
      .moveTo(plot.x, top.value).lineTo(right, top.value)
      .moveTo(plot.x, bottom.value).lineTo(right, bottom.value)
      .build(),
  );
  const curve = useDerivedValue(() => curvePath(plot, range.value, handles.value, samples));

  const start = useDerivedValue(() => vec(plot.x, bottom.value));
  const finish = useDerivedValue(() => vec(right, top.value));
  const first = useDerivedValue(() =>
    vec(toPlotX(plot, handles.value[0] ?? 0), toPlotY(plot, range.value, handles.value[1] ?? 0)),
  );
  const second = useDerivedValue(() =>
    vec(toPlotX(plot, handles.value[2] ?? 1), toPlotY(plot, range.value, handles.value[3] ?? 1)),
  );
  const firstRadius = useDerivedValue(() => (activeHandle.value === 0 ? 14 : 12));
  const secondRadius = useDerivedValue(() => (activeHandle.value === 1 ? 14 : 12));

  const headTop = useDerivedValue(() => vec(toPlotX(plot, playhead.value), top.value));
  const headBottom = useDerivedValue(() => vec(toPlotX(plot, playhead.value), bottom.value));
  const headOpacity = useDerivedValue(() => (playhead.value < 0 ? 0 : 0.9));

  return (
    <Canvas style={StyleSheet.absoluteFill} pointerEvents="none">
      <Path path={grid} style="stroke" strokeWidth={1} color="rgba(255, 255, 255, 0.06)" />
      <Path path={limits} style="stroke" strokeWidth={1} color="rgba(255, 255, 255, 0.4)">
        <DashPathEffect intervals={DASH} />
      </Path>
      <Line p1={headTop} p2={headBottom} color="#FFFFFF" strokeWidth={1.5} opacity={headOpacity}>
        <DashPathEffect intervals={DASH} />
      </Line>
      <Path path={curve} style="stroke" strokeWidth={3.5} strokeCap="round" strokeJoin="round" color={theme.accent} />
      {samples ? null : (
        <Group color="#FFFFFF" strokeWidth={3}>
          <Line p1={start} p2={first} />
          <Line p1={finish} p2={second} />
          <Circle c={first} r={firstRadius} />
          <Circle c={second} r={secondRadius} />
        </Group>
      )}
      <Circle c={start} r={4} color={theme.accent} />
      <Circle c={finish} r={4} color={theme.accent} />
    </Canvas>
  );
});

const DASH = [4, 3];
