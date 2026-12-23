import { useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, View, type ViewStyle } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';

import type { Crop, ID } from '@/engine/types';
import { useProjectStore } from '@/engine/useProjectStore';

import { useGesture, usePerFrame } from '../state/hooks';
import { type CropHandle, dragCrop } from './cropMath';

const TOUCH = 40;
const HANDLES: CropHandle[] = ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'];

/** Crop frame over the picture. Its state is React's, because only this small tree redraws. */
export function CropBox({
  layerId, crop, ratio, width, height,
}: {
  layerId: ID;
  crop: Crop;
  ratio: number | null;
  width: number;
  height: number;
}) {
  const [live, setLive] = useState<Crop | null>(null);
  const shown = live ?? crop;
  const gesture = useGesture();
  const commit = usePerFrame((next: Crop) => useProjectStore.getState().setCrop(layerId, next));

  const latest = useRef({ crop, ratio, width, height });
  useEffect(() => {
    latest.current = { crop, ratio, width, height };
  });
  const startCrop = useRef(crop);

  const pans = useMemo(() => {
    const make = (handle: CropHandle) =>
      Gesture.Pan()
        .runOnJS(true)
        .minDistance(0)
        .maxPointers(1)
        .onBegin(() => {
          startCrop.current = latest.current.crop;
        })
        .onStart(() => gesture.begin())
        .onUpdate((e) => {
          const at = latest.current;
          const next = dragCrop(startCrop.current, handle, e.translationX / at.width, e.translationY / at.height, at.ratio);
          setLive(next);
          commit.push(next);
        })
        .onFinalize(() => {
          commit.flush();
          gesture.end();
          setLive(null);
        });
    return { move: make('move'), edges: HANDLES.map((handle) => ({ handle, pan: make(handle) })) };
  }, [commit.push, commit.flush, gesture.begin, gesture.end]); // eslint-disable-line react-hooks/exhaustive-deps

  const x0 = shown.left * width;
  const y0 = shown.top * height;
  const w = Math.max(0, (1 - shown.left - shown.right) * width);
  const h = Math.max(0, (1 - shown.top - shown.bottom) * height);

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
      <View pointerEvents="none" style={[styles.shade, { left: 0, top: 0, width, height: y0 }]} />
      <View pointerEvents="none" style={[styles.shade, { left: 0, top: y0 + h, width, height: Math.max(0, height - y0 - h) }]} />
      <View pointerEvents="none" style={[styles.shade, { left: 0, top: y0, width: x0, height: h }]} />
      <View pointerEvents="none" style={[styles.shade, { left: x0 + w, top: y0, width: Math.max(0, width - x0 - w), height: h }]} />
      <GestureDetector gesture={pans.move}>
        <View accessibilityLabel="Crop frame" style={[styles.frame, { left: x0, top: y0, width: w, height: h }]}>
          <View pointerEvents="none" style={[styles.third, { left: '33.33%', top: 0, bottom: 0, width: StyleSheet.hairlineWidth }]} />
          <View pointerEvents="none" style={[styles.third, { left: '66.66%', top: 0, bottom: 0, width: StyleSheet.hairlineWidth }]} />
          <View pointerEvents="none" style={[styles.third, { top: '33.33%', left: 0, right: 0, height: StyleSheet.hairlineWidth }]} />
          <View pointerEvents="none" style={[styles.third, { top: '66.66%', left: 0, right: 0, height: StyleSheet.hairlineWidth }]} />
        </View>
      </GestureDetector>
      {pans.edges.map(({ handle, pan }) => (
        <GestureDetector key={handle} gesture={pan}>
          <View style={[styles.touch, touchArea(handle, x0, y0, w, h)]}>
            <View style={handleShape(handle)} />
          </View>
        </GestureDetector>
      ))}
    </View>
  );
}

/** Edges fill the space between the corners; corners are always 40 dp. */
function touchArea(handle: CropHandle, x: number, y: number, w: number, h: number): ViewStyle {
  const left = handle.includes('w') ? x : handle.includes('e') ? x + w : x + w / 2;
  const top = handle.includes('n') ? y : handle.includes('s') ? y + h : y + h / 2;
  const wide = handle === 'n' || handle === 's' ? Math.max(24, w - TOUCH) : TOUCH;
  const tall = handle === 'e' || handle === 'w' ? Math.max(24, h - TOUCH) : TOUCH;
  return { left: left - wide / 2, top: top - tall / 2, width: wide, height: tall };
}

function handleShape(handle: CropHandle): ViewStyle {
  if (handle === 'n' || handle === 's') return { width: 22, height: 4, borderRadius: 2, backgroundColor: '#FFFFFF' };
  if (handle === 'e' || handle === 'w') return { width: 4, height: 22, borderRadius: 2, backgroundColor: '#FFFFFF' };
  return { width: 14, height: 14, borderRadius: 7, backgroundColor: '#FFFFFF' };
}

const styles = StyleSheet.create({
  shade: { position: 'absolute', backgroundColor: 'rgba(0, 0, 0, 0.6)' },
  frame: { position: 'absolute', borderWidth: 1, borderColor: '#FFFFFF' },
  third: { position: 'absolute', backgroundColor: 'rgba(255, 255, 255, 0.45)' },
  touch: { position: 'absolute', alignItems: 'center', justifyContent: 'center' },
});
