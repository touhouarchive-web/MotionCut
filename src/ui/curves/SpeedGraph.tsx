import { Canvas, Line, Path, RoundedRect, Skia, vec } from '@shopify/react-native-skia';
import { memo } from 'react';
import { StyleSheet } from 'react-native';
import type { SharedValue } from 'react-native-reanimated';
import { useDerivedValue } from 'react-native-reanimated';

import { speedAt } from '@/engine/timeMap';
import type { Speed, SpeedPoint } from '@/engine/types';

import type { Theme } from '../theme';
import type { Plot } from './curveGeometry';
import { toPlotX } from './curveGeometry';
import { RATE_LINES, rateToY } from './speedGeometry';

const SAMPLES = 120;

type Props = {
  plot: Plot;
  width: number;
  height: number;
  theme: Theme;
  points: SharedValue<SpeedPoint[]>;
  selected: SharedValue<number>;
  /** Source position of the playhead, 0..1; negative hides it. */
  playhead: Readonly<SharedValue<number>>;
};

export const SpeedGraph = memo(function SpeedGraph({ plot, width, height, theme, points, selected, playhead }: Props) {
  const grid = useDerivedValue(() => {
    const path = Skia.PathBuilder.Make();
    for (let i = 0; i < RATE_LINES.length; i++) {
      const rate = RATE_LINES[i] ?? 1;
      if (rate === 1) continue;
      const y = rateToY(plot, rate);
      path.moveTo(plot.x, y).lineTo(plot.x + plot.width, y);
    }
    return path.build();
  });
  const curve = useDerivedValue(() => {
    const path = Skia.PathBuilder.Make();
    const speed: Speed = { mode: 'curve', preset: null, points: points.value };
    for (let i = 0; i <= SAMPLES; i++) {
      const x = i / SAMPLES;
      const y = rateToY(plot, speedAt(speed, x));
      if (i === 0) path.moveTo(toPlotX(plot, x), y);
      else path.lineTo(toPlotX(plot, x), y);
    }
    return path.build();
  });
  const dots = useDerivedValue(() => {
    const path = Skia.PathBuilder.Make();
    for (let i = 0; i < points.value.length; i++) {
      const p = points.value[i];
      if (p) path.addCircle(toPlotX(plot, p.x), rateToY(plot, p.rate), i === selected.value ? 9 : 7);
    }
    return path.build();
  });
  const centres = useDerivedValue(() => {
    const path = Skia.PathBuilder.Make();
    const p = points.value[selected.value];
    if (p) path.addCircle(toPlotX(plot, p.x), rateToY(plot, p.rate), 5);
    return path.build();
  });
  const headTop = useDerivedValue(() => vec(toPlotX(plot, playhead.value), plot.y));
  const headBottom = useDerivedValue(() => vec(toPlotX(plot, playhead.value), plot.y + plot.height));
  const headOpacity = useDerivedValue(() => (playhead.value < 0 ? 0 : 1));
  const normal = rateToY(plot, 1);

  return (
    <Canvas style={StyleSheet.absoluteFill} pointerEvents="none">
      <RoundedRect x={0} y={0} width={width} height={height} r={theme.radius} color={theme.bg} />
      <Path path={grid} style="stroke" strokeWidth={1} color={theme.surface2} />
      <Line p1={vec(plot.x, normal)} p2={vec(plot.x + plot.width, normal)} color={theme.line} strokeWidth={1.5} />
      <Line p1={headTop} p2={headBottom} color={theme.playhead} strokeWidth={1.5} opacity={headOpacity} />
      <Path path={curve} style="stroke" strokeWidth={2.5} strokeJoin="round" color={theme.accent} />
      <Path path={dots} color={theme.text} />
      <Path path={centres} color={theme.accent} />
    </Canvas>
  );
});
