import { Canvas, Circle, Group, Line, Path, RoundedRect, Skia, vec } from '@shopify/react-native-skia';
import { memo, useMemo } from 'react';
import { StyleSheet } from 'react-native';
import type { SharedValue } from 'react-native-reanimated';
import { useDerivedValue } from 'react-native-reanimated';

import { applyEasing, cubicBezier } from '@/engine/bezierMath';
import type { BezierTuple, Easing, Vec2 } from '@/engine/types';

import type { Theme } from '../theme';
import type { Plot, YRange } from './curveGeometry';
import { toPlotX, toPlotY } from './curveGeometry';
import { curvePath } from './curvePath';

/** Height of the strip under the graph where a dot moves with the eased value. */
export const RUNNER = 22;

type Props = {
  easing: Easing;
  plot: Plot;
  width: number;
  height: number;
  theme: Theme;
  /** x1, y1, x2, y2 */
  handles: SharedValue<number[]>;
  /** Null when the curve is the bezier in `handles`. */
  samples: Vec2[] | null;
  range: Readonly<SharedValue<YRange>>;
  /** -1, 0 or 1 */
  activeHandle: SharedValue<number>;
  /** 0..1, or below 0 to hide the ball. */
  progress: SharedValue<number>;
  runner: boolean;
};

/** Everything the curve editor draws. Moves on the UI thread only. */
export const CurveGraph = memo(function CurveGraph({
  easing, plot, width, height, theme, handles, samples, range, activeHandle, progress, runner,
}: Props) {
  const top = useDerivedValue(() => toPlotY(plot, range.value, 1));
  const bottom = useDerivedValue(() => toPlotY(plot, range.value, 0));

  const grid = useDerivedValue(() => {
    const path = Skia.PathBuilder.Make();
    const r = range.value;
    for (let i = 1; i < 4; i++) {
      const x = toPlotX(plot, i / 4);
      path.moveTo(x, plot.y).lineTo(x, plot.y + plot.height);
    }
    for (let k = Math.ceil(r.lo * 4); k <= r.hi * 4; k++) {
      if (k === 0 || k === 4) continue;
      const y = toPlotY(plot, r, k / 4);
      path.moveTo(plot.x, y).lineTo(plot.x + plot.width, y);
    }
    return path.build();
  });
  const axes = useDerivedValue(() => {
    const path = Skia.PathBuilder.Make();
    const right = plot.x + plot.width;
    path.moveTo(plot.x, bottom.value).lineTo(right, bottom.value);
    path.moveTo(plot.x, top.value).lineTo(right, top.value);
    path.moveTo(plot.x, plot.y).lineTo(plot.x, plot.y + plot.height);
    path.moveTo(right, plot.y).lineTo(right, plot.y + plot.height);
    return path.build();
  });

  const curve = useDerivedValue(() => curvePath(plot, range.value, handles.value, samples));

  const start = useDerivedValue(() => vec(plot.x, bottom.value));
  const finish = useDerivedValue(() => vec(plot.x + plot.width, top.value));
  const first = useDerivedValue(() =>
    vec(toPlotX(plot, handles.value[0] ?? 0), toPlotY(plot, range.value, handles.value[1] ?? 0)),
  );
  const second = useDerivedValue(() =>
    vec(toPlotX(plot, handles.value[2] ?? 1), toPlotY(plot, range.value, handles.value[3] ?? 1)),
  );
  const firstRadius = useDerivedValue(() => (activeHandle.value === 0 ? 11 : 8));
  const secondRadius = useDerivedValue(() => (activeHandle.value === 1 ? 11 : 8));

  const custom = samples !== null;
  const eased = useDerivedValue(() => {
    const t = Math.max(0, progress.value);
    return custom ? applyEasing(easing, t) : cubicBezier(handles.value as BezierTuple, t);
  });
  const ball = useDerivedValue(() =>
    vec(toPlotX(plot, Math.max(0, progress.value)), toPlotY(plot, range.value, eased.value)),
  );
  const ballOpacity = useDerivedValue(() => (progress.value < 0 ? 0 : 1));

  // The runner's ends are pulled in, so an overshoot stays on the strip.
  const inset = plot.width * 0.16;
  const runnerY = height - RUNNER / 2;
  const runnerX = useDerivedValue(() => {
    const x = plot.x + inset + eased.value * (plot.width - inset * 2);
    return Math.min(plot.x + plot.width, Math.max(plot.x, x));
  });

  const well = useMemo(() => ({ h: height - (runner ? RUNNER : 0) }), [height, runner]);
  return (
    <Canvas style={StyleSheet.absoluteFill} pointerEvents="none">
      <RoundedRect x={0} y={0} width={width} height={well.h} r={theme.radius} color={theme.bg} />
      <Path path={grid} style="stroke" strokeWidth={1} color={theme.surface2} />
      <Path path={axes} style="stroke" strokeWidth={1} color={theme.line} />
      {custom ? null : (
        <Group color={theme.textDim} strokeWidth={1.5}>
          <Line p1={start} p2={first} />
          <Line p1={finish} p2={second} />
        </Group>
      )}
      <Path path={curve} style="stroke" strokeWidth={3} strokeCap="round" strokeJoin="round" color={theme.accent} />
      <Circle c={start} r={4} color={theme.text} />
      <Circle c={finish} r={4} color={theme.text} />
      {custom ? null : (
        <>
          <Circle c={first} r={firstRadius} color={theme.text} />
          <Circle c={first} r={4.5} color={theme.accent} />
          <Circle c={second} r={secondRadius} color={theme.text} />
          <Circle c={second} r={4.5} color={theme.accent} />
        </>
      )}
      <Group opacity={ballOpacity}>
        <Circle c={ball} r={7} color={theme.bg} />
        <Circle c={ball} r={5} color={theme.accent} />
        {runner ? (
          <>
            <Line
              p1={vec(plot.x + inset, runnerY)}
              p2={vec(plot.x + plot.width - inset, runnerY)}
              color={theme.line}
              strokeWidth={2}
            />
            <Circle cx={runnerX} cy={runnerY} r={6} color={theme.accent} />
          </>
        ) : null}
      </Group>
    </Canvas>
  );
});
