import { Canvas, Circle, Group, LinearGradient, Rect, RoundedRect, rect, rrect, vec } from '@shopify/react-native-skia';
import { memo, useMemo } from 'react';
import { StyleSheet } from 'react-native';
import type { SharedValue } from 'react-native-reanimated';
import { useDerivedValue } from 'react-native-reanimated';

import type { Hsva } from './colorMath';
import { hsvaToHex } from './colorMath';
import type { Box, PickerLayout } from './pickerLayout';

const HUES = [0, 60, 120, 180, 240, 300, 360].map((h) => hsvaToHex(h, 1, 1, 1));
const CHECK = 5;

function clipOf(box: Box, radius: number) {
  return rrect(rect(box.x, box.y, box.width, box.height), radius, radius);
}

/** Colour square, hue bar and alpha bar on one canvas. All motion is on the UI thread. */
export const ColorCanvas = memo(function ColorCanvas({
  color,
  layout,
}: {
  color: SharedValue<Hsva>;
  layout: PickerLayout;
}) {
  const { square, hue, alpha } = layout;

  const pureHue = useDerivedValue(() => hsvaToHex(color.value.h, 1, 1, 1));
  const opaque = useDerivedValue(() => hsvaToHex(color.value.h, color.value.s, color.value.v, 1));
  const alphaColors = useDerivedValue(() => {
    const { h, s, v } = color.value;
    return [hsvaToHex(h, s, v, 0), hsvaToHex(h, s, v, 1)];
  });
  const squareX = useDerivedValue(() => square.x + color.value.s * square.width);
  const squareY = useDerivedValue(() => square.y + (1 - color.value.v) * square.height);
  const hueX = useDerivedValue(() => hue.x + (color.value.h / 360) * hue.width);
  const alphaX = useDerivedValue(() => (alpha ? alpha.x + color.value.a * alpha.width : 0));

  const checks = useMemo(() => {
    if (!alpha) return [];
    const cells: { x: number; y: number }[] = [];
    for (let row = 0; row * CHECK < alpha.height; row++) {
      for (let col = row % 2; col * CHECK < alpha.width; col += 2) {
        cells.push({ x: alpha.x + col * CHECK, y: alpha.y + row * CHECK });
      }
    }
    return cells;
  }, [alpha]);

  return (
    <Canvas style={StyleSheet.absoluteFill} pointerEvents="none">
      <Group clip={clipOf(square, 8)}>
        <Rect x={square.x} y={square.y} width={square.width} height={square.height} color={pureHue} />
        <Rect x={square.x} y={square.y} width={square.width} height={square.height}>
          <LinearGradient
            start={vec(square.x, 0)}
            end={vec(square.x + square.width, 0)}
            colors={['#FFFFFFFF', '#FFFFFF00']}
          />
        </Rect>
        <Rect x={square.x} y={square.y} width={square.width} height={square.height}>
          <LinearGradient
            start={vec(0, square.y)}
            end={vec(0, square.y + square.height)}
            colors={['#00000000', '#000000FF']}
          />
        </Rect>
      </Group>
      <RoundedRect x={hue.x} y={hue.y} width={hue.width} height={hue.height} r={hue.height / 2}>
        <LinearGradient start={vec(hue.x, 0)} end={vec(hue.x + hue.width, 0)} colors={HUES} />
      </RoundedRect>
      {alpha ? (
        <Group clip={clipOf(alpha, alpha.height / 2)}>
          <Rect x={alpha.x} y={alpha.y} width={alpha.width} height={alpha.height} color="#FFFFFF" />
          {checks.map((c) => (
            <Rect key={`${c.x}:${c.y}`} x={c.x} y={c.y} width={CHECK} height={CHECK} color="#C4C4C4" />
          ))}
          <Rect x={alpha.x} y={alpha.y} width={alpha.width} height={alpha.height}>
            <LinearGradient start={vec(alpha.x, 0)} end={vec(alpha.x + alpha.width, 0)} colors={alphaColors} />
          </Rect>
        </Group>
      ) : null}
      <Thumb cx={squareX} cy={squareY} color={opaque} />
      <Thumb cx={hueX} cy={hue.y + hue.height / 2} color={pureHue} />
      {alpha ? <Thumb cx={alphaX} cy={alpha.y + alpha.height / 2} color={opaque} /> : null}
    </Canvas>
  );
});

type ThumbProps = {
  cx: Readonly<SharedValue<number>>;
  cy: Readonly<SharedValue<number>> | number;
  color: Readonly<SharedValue<string>>;
};

function Thumb({ cx, cy, color }: ThumbProps) {
  return (
    <>
      <Circle cx={cx} cy={cy} r={11} color="rgba(0, 0, 0, 0.35)" />
      <Circle cx={cx} cy={cy} r={10} color="#FFFFFF" />
      <Circle cx={cx} cy={cy} r={7.5} color={color} />
    </>
  );
}
