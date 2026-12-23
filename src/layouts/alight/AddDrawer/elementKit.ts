import { createId } from '@/engine/ids';
import { createShapeLayer, createSpecialLayer, createTextLayer } from '@/engine/factories';
import type { Animatable, Easing, Layer, NullLayer, ShapeKind, ShapeLayer, TextLayer, VectorPath } from '@/engine/types';

/**
 * Small vocabulary for writing animated elements by hand. All lengths are in
 * design units: 1080 of them span the short side of the canvas, so an element
 * looks the same at every resolution. Times are seconds from its first frame.
 */
export type Key = [time: number, value: number, easing?: Easing];
/** A resting value, or keyframes. */
export type Value = number | Key[];

export const LINEAR: Easing = { type: 'linear' };
export const HOLD: Easing = { type: 'hold' };
export const OUT: Easing = { type: 'bezier', p: [0.16, 1, 0.3, 1] };
export const IN: Easing = { type: 'bezier', p: [0.7, 0, 0.84, 0] };
export const IN_OUT: Easing = { type: 'bezier', p: [0.65, 0, 0.35, 1] };
/** Thrown up and pulled down: the two halves of a parabola. */
export const RISE: Easing = { type: 'bezier', p: [0.33, 0.67, 0.67, 1] };
export const FALL: Easing = { type: 'bezier', p: [0.33, 0, 0.67, 0.33] };
export const POP: Easing = { type: 'bezier', p: [0.34, 1.56, 0.64, 1] };

export const INK = '#12151C';
export const PAPER = '#FFFFFF';
export const GREEN = '#3DDC84';
export const CORAL = '#FF6B5E';
export const AMBER = '#FFC24B';
export const VIOLET = '#7C5CFF';
export const SKY = '#38BDF8';

type Placement = {
  name: string;
  x?: Value;
  y?: Value;
  scale?: Value;
  rotation?: Value;
  opacity?: Value;
  /** Seconds from the element's start; default: the whole element. */
  from?: number;
  to?: number;
};
type ShapeSpec = Placement & {
  kind?: ShapeKind;
  w?: Value;
  h?: Value;
  radius?: number;
  points?: number;
  inner?: number;
  path?: VectorPath;
  fill?: string;
  /** Second colour: makes the fill a linear gradient. */
  fill2?: string;
  fillAngle?: number;
  stroke?: string;
  strokeWidth?: Value;
  trimStart?: Value;
  trimEnd?: Value;
};
type TextSpec = Placement & {
  text: string;
  size: number;
  color?: string;
  bold?: boolean;
  spacing?: number;
  /** An id from FONT_FAMILIES. */
  font?: string;
};

export type Kit = {
  /** Half of the canvas in design units: its corners are at (±halfW, ±halfH). */
  halfW: number;
  halfH: number;
  duration: number;
  /** Seconds one frame lasts, for changes that must happen between two frames. */
  frame: number;
  shape: (spec: ShapeSpec) => ShapeLayer;
  /** A text layer is centred on its own words, so place it where their middle belongs. */
  text: (spec: TextSpec) => TextLayer;
  /** An invisible handle that other parts can follow. */
  rig: (spec: Placement) => NullLayer;
  follow: (child: Layer, parent: Layer) => void;
};

export function createKit(size: { width: number; height: number }, fps: number, duration: number, out: Layer[]): Kit {
  const unit = Math.min(size.width, size.height) / 1080;
  const onFrame = (t: number) => Math.round(t * fps) / fps;

  const animate = (value: Value, scale = 1): Animatable => {
    if (typeof value === 'number') return { value: value * scale, keyframes: [] };
    const keyframes: Animatable['keyframes'] = [];
    for (const [time, v, easing = OUT] of value) {
      const at = onFrame(time);
      // Low frame rates can pull two keys onto one frame; the later one counts.
      if (keyframes[keyframes.length - 1]?.time === at) keyframes.pop();
      keyframes.push({ id: createId('kf'), time: at, value: v * scale, easing });
    }
    return { value: keyframes[0]?.value ?? 0, keyframes };
  };

  const place = <L extends Layer>(layer: L, spec: Placement): L => {
    const start = onFrame(spec.from ?? 0);
    layer.name = spec.name;
    layer.start = start;
    layer.duration = Math.max(1 / fps, onFrame(spec.to ?? duration) - start);
    const t = layer.transform;
    if (spec.x !== undefined) t.x = animate(spec.x, unit);
    if (spec.y !== undefined) t.y = animate(spec.y, unit);
    if (spec.scale !== undefined) {
      t.scaleX = animate(spec.scale);
      t.scaleY = animate(spec.scale);
    }
    if (spec.rotation !== undefined) t.rotation = animate(spec.rotation);
    if (spec.opacity !== undefined) t.opacity = animate(spec.opacity);
    out.push(layer);
    return layer;
  };

  return {
    halfW: size.width / unit / 2,
    halfH: size.height / unit / 2,
    duration,
    frame: 1 / fps,
    shape: (spec) => {
      const path: VectorPath | null = spec.path
        ? {
            closed: spec.path.closed,
            nodes: spec.path.nodes.map((n) => ({
              x: n.x * unit, y: n.y * unit, inX: n.inX * unit, inY: n.inY * unit, outX: n.outX * unit, outY: n.outY * unit,
            })),
          }
        : null;
      const layer = createShapeLayer(path ? 'path' : (spec.kind ?? 'rectangle'), path);
      const { shape, fill, stroke } = layer;
      if (spec.w !== undefined) shape.width = animate(spec.w, unit);
      if (spec.h !== undefined) shape.height = animate(spec.h, unit);
      if (spec.radius !== undefined) shape.cornerRadius.value = spec.radius * unit;
      if (spec.points !== undefined) shape.points.value = spec.points;
      if (spec.inner !== undefined) shape.innerRadius.value = spec.inner;
      fill.type = spec.fill ? (spec.fill2 ? 'linear' : 'solid') : 'none';
      if (spec.fill) fill.color.value = spec.fill;
      if (spec.fill2) fill.color2.value = spec.fill2;
      if (spec.fillAngle !== undefined) fill.angle.value = spec.fillAngle;
      stroke.enabled = spec.stroke !== undefined;
      if (spec.stroke) stroke.color.value = spec.stroke;
      if (spec.strokeWidth !== undefined) stroke.width = animate(spec.strokeWidth, unit);
      if (spec.trimStart !== undefined) stroke.trimStart = animate(spec.trimStart);
      if (spec.trimEnd !== undefined) stroke.trimEnd = animate(spec.trimEnd);
      return place(layer, spec);
    },
    text: (spec) => {
      const layer = createTextLayer({
        content: spec.text,
        bold: spec.bold ?? false,
        ...(spec.font ? { fontFamily: spec.font } : null),
      });
      layer.text.fontSize.value = spec.size * unit;
      layer.text.color.value = spec.color ?? PAPER;
      layer.text.letterSpacing.value = (spec.spacing ?? 0) * unit;
      return place(layer, spec);
    },
    rig: (spec) => place(createSpecialLayer('null') as NullLayer, spec),
    follow: (child, parent) => {
      child.parentId = parent.id;
    },
  };
}
