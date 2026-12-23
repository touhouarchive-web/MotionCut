/**
 * Paints the overlay in screen dp, so lines and handles keep their size at any
 * zoom. Two pictures: the static frame (grid, safe margins) and the live part
 * (gizmo, masks, paths, guides). UI thread only.
 */
import { Skia } from '@shopify/react-native-skia';
import type { SkCanvas, SkPaint, SkPath } from '@shopify/react-native-skia';

import type { ResolvedMask, Vec2, VectorPath } from '@/engine/types';

import { maskPath, vectorPath } from '../pathUtils';
import { beginFrame, endFrame, hexColor, release, takePaint, track } from '../shaders/runtime';
import { CAP_ROUND, CLIP_INTERSECT, JOIN_MITER, JOIN_ROUND, STYLE_STROKE } from '../shaders/skConst';
import {
  currentFrame,
  draftPlane,
  editablePath,
  gizmoOnScreen,
  maskOnScreen,
  nodesOnScreen,
  type Ctx,
  type Frame,
  type GizmoOnScreen,
  type MaskOnScreen,
} from './frame';
import { mapQuad, rectQuad, type Handle } from './gizmoMath';
import { multiply3, project, type Mat3 } from './homography';
import { layerInfo } from './layerInfo';
import type { Draft } from './model';
import type { ScreenNode } from './pathEdit';
import type { Guide } from './snapMath';
import { compToScreen, type Size, type ViewMap } from './viewportMath';

export type OverlayColors = {
  accent: string;
  accentText: string;
  /** Outline of something that can't be edited. */
  dim: string;
};

const WHITE = '#FFFFFF';
const INK = '#14161A';
const SHADOW = '#00000073';
/** Alignment guides differ from both skins' accents, so they stand out from the gizmo. */
const GUIDE = '#FF4F9A';
/** Frame of a main clip in the simple look. */
const CLIP_FRAME = '#2DB2C0';

function fill(color: string, alpha = 1): SkPaint {
  'worklet';
  const paint = takePaint();
  paint.setColor(hexColor(color, alpha));
  return paint;
}

function line(color: string, width: number, alpha = 1): SkPaint {
  'worklet';
  const paint = fill(color, alpha);
  paint.setStyle(STYLE_STROKE);
  paint.setStrokeWidth(width);
  paint.setStrokeCap(CAP_ROUND);
  paint.setStrokeJoin(JOIN_ROUND);
  return paint;
}

function dashed(paint: SkPaint, on: number, off: number): SkPaint {
  'worklet';
  paint.setPathEffect(track(Skia.PathEffect.MakeDash([on, off], 0)));
  return paint;
}

function polygon(points: Vec2[], close: boolean): SkPath {
  'worklet';
  const builder = Skia.PathBuilder.Make();
  points.forEach((p, i) => {
    if (i === 0) builder.moveTo(p.x, p.y);
    else builder.lineTo(p.x, p.y);
  });
  if (close) builder.close();
  const path = track(builder.build());
  release(builder);
  return path;
}

/** A dark line under the coloured one keeps it readable on any footage. */
function strokeTwice(canvas: SkCanvas, path: SkPath, color: string, width: number): void {
  'worklet';
  canvas.drawPath(path, line('#000000', width + 1.6, 0.32));
  canvas.drawPath(path, line(color, width));
}

/** Plane → screen as one matrix, for whole paths. */
function screenPlane(map: ViewMap, plane: Mat3): Mat3 {
  'worklet';
  return multiply3([map.scale, 0, map.x, 0, map.scale, map.y, 0, 0, 1], plane);
}

function transformed(path: SkPath, m: Mat3): SkPath {
  'worklet';
  const builder = Skia.PathBuilder.Make();
  builder.addPath(path);
  builder.transform(m);
  const out = track(builder.build());
  release(builder);
  return out;
}

// ───────────────────────────── Handles ─────────────────────────────

function dot(canvas: SkCanvas, p: Vec2, radius: number, hot: boolean, colors: OverlayColors): void {
  'worklet';
  const r = hot ? radius + 2 : radius;
  canvas.drawCircle(p.x, p.y + 0.5, r + 1.4, fill(SHADOW));
  canvas.drawCircle(p.x, p.y, r, fill(hot ? colors.accent : WHITE));
}

function pill(canvas: SkCanvas, h: Handle, hot: boolean, colors: OverlayColors): void {
  'worklet';
  const w = hot ? 22 : 18;
  const t = hot ? 8 : 6;
  const rect = (grow: number) => ({
    rect: { x: -w / 2 - grow, y: -t / 2 - grow, width: w + grow * 2, height: t + grow * 2 },
    rx: t / 2 + grow,
    ry: t / 2 + grow,
  });
  canvas.save();
  canvas.translate(h.x, h.y);
  canvas.rotate(h.angle, 0, 0);
  canvas.drawRRect(rect(1.4), fill(SHADOW));
  canvas.drawRRect(rect(0), fill(hot ? colors.accent : WHITE));
  canvas.restore();
}

/** Round button for a mask's rotate, feather and corner radius handles. Returns the icon colour. */
function badge(canvas: SkCanvas, p: Vec2, hot: boolean, colors: OverlayColors): string {
  'worklet';
  canvas.drawCircle(p.x, p.y + 1, 14.5, fill(SHADOW));
  canvas.drawCircle(p.x, p.y, hot ? 14.5 : 13, fill(hot ? colors.accent : WHITE));
  return hot ? colors.accentText : INK;
}

function rotateIcon(canvas: SkCanvas, p: Vec2, ink: string): void {
  'worklet';
  const r = 5.4;
  const from = -20;
  const sweep = 275;
  const paint = line(ink, 1.7);
  canvas.drawArc({ x: p.x - r, y: p.y - r, width: r * 2, height: r * 2 }, from, sweep, false, paint);
  // Arrowhead at the end of the arc, along its direction.
  const end = ((from + sweep) * Math.PI) / 180;
  const tip = { x: p.x + Math.cos(end) * r, y: p.y + Math.sin(end) * r };
  const back = end - Math.PI / 2;
  const barb = (turn: number): Vec2 => ({ x: tip.x + Math.cos(back + turn) * 4, y: tip.y + Math.sin(back + turn) * 4 });
  canvas.drawPath(polygon([barb(-0.75), tip, barb(0.75)], false), paint);
}

/** Soft edge: a solid and two fading bars. */
function featherIcon(canvas: SkCanvas, p: Vec2, ink: string): void {
  'worklet';
  for (let i = 0; i < 3; i++) {
    canvas.drawLine(p.x - 5, p.y + 4 - i * 4, p.x + 5, p.y + 4 - i * 4, line(ink, 2, 1 - i * 0.35));
  }
}

function radiusIcon(canvas: SkCanvas, p: Vec2, ink: string): void {
  'worklet';
  const builder = Skia.PathBuilder.Make();
  builder.moveTo(p.x - 4.5, p.y + 4.5);
  builder.quadTo(p.x - 4.5, p.y - 4.5, p.x + 4.5, p.y - 4.5);
  canvas.drawPath(track(builder.build()), line(ink, 1.9));
  release(builder);
}

// ───────────────────────────── Layers ─────────────────────────────

/** Black round corner button of the simple look. `h.id` picks the icon. */
function boxButton(canvas: SkCanvas, h: Handle, hot: boolean): void {
  'worklet';
  canvas.drawCircle(h.x, h.y, hot ? 14 : 12, fill('#101010', hot ? 1 : 0.92));
  // Keeps the button visible on the dark area around the picture.
  canvas.drawCircle(h.x, h.y, hot ? 14 : 12, line(WHITE, 0.8, 0.22));
  const ink = line(WHITE, 1.4);
  const { x, y } = h;
  switch (h.id) {
    case 'delete':
      canvas.drawLine(x - 3.8, y - 3.8, x + 3.8, y + 3.8, ink);
      canvas.drawLine(x + 3.8, y - 3.8, x - 3.8, y + 3.8, ink);
      break;
    case 'edit':
      // A pencil, tip at the bottom left.
      canvas.drawPath(
        polygon(
          [{ x: x - 4.8, y: y + 4.8 }, { x: x - 4, y: y + 1.4 }, { x: x + 2.4, y: y - 5 }, { x: x + 5, y: y - 2.4 }, { x: x - 1.4, y: y + 4 }],
          true,
        ),
        ink,
      );
      break;
    case 'duplicate':
      canvas.drawRRect({ rect: { x: x - 5, y: y - 1.8, width: 6.8, height: 6.8 }, rx: 1.4, ry: 1.4 }, ink);
      canvas.drawPath(polygon([{ x: x - 1.8, y: y - 5 }, { x: x + 5, y: y - 5 }, { x: x + 5, y: y + 1.8 }], false), ink);
      break;
    default: {
      // Two arrows pulling apart, slightly bent: turn and scale.
      const builder = Skia.PathBuilder.Make();
      builder.moveTo(x - 4.6, y - 3.6);
      builder.quadTo(x + 2.6, y - 2.6, x + 3.6, y + 4.6);
      canvas.drawPath(track(builder.build()), ink);
      release(builder);
      canvas.drawPath(polygon([{ x: x - 1.8, y: y - 6 }, { x: x - 4.8, y: y - 3.6 }, { x: x - 2.4, y: y - 0.6 }], false), ink);
      canvas.drawPath(polygon([{ x: x + 0.6, y: y + 2.4 }, { x: x + 3.6, y: y + 4.8 }, { x: x + 6, y: y + 1.8 }], false), ink);
    }
  }
}

/** CapCut mode: a frame just inside a main clip's edges, or a white box with corner buttons. */
function drawSimpleGizmo(canvas: SkCanvas, gizmo: GizmoOnScreen, hot: string | null): void {
  'worklet';
  const outline = polygon(gizmo.quad, true);
  const isClip = gizmo.style === 'clip';
  const paint = line(isClip ? CLIP_FRAME : WHITE, isClip ? 4 : 1.2);
  paint.setStrokeJoin(JOIN_MITER);
  if (isClip) {
    // Twice the width, with the outer half cut off.
    canvas.save();
    canvas.clipPath(outline, CLIP_INTERSECT, true);
    canvas.drawPath(outline, paint);
    canvas.restore();
  } else {
    canvas.drawPath(outline, line('#000000', 2.6, 0.22));
    canvas.drawPath(outline, paint);
  }
  for (const h of gizmo.handles) boxButton(canvas, h, hot === `handle:${h.id}`);
}

/** White with a dark ring, as on the reference: readable on any footage without colour. */
function ringedDot(canvas: SkCanvas, p: Vec2, radius: number, hot: boolean, colors: OverlayColors): void {
  'worklet';
  const r = hot ? radius + 2 : radius;
  canvas.drawCircle(p.x, p.y, r + 1.3, fill('#0B0D12'));
  canvas.drawCircle(p.x, p.y, r, fill(hot ? colors.accent : WHITE));
}

/** `resting`: the outline alone, while playing, drawing or with several layers selected. */
function drawGizmo(canvas: SkCanvas, gizmo: GizmoOnScreen, hot: string | null, resting: boolean, colors: OverlayColors): void {
  'worklet';
  if (gizmo.style === 'none') return;
  if (gizmo.style === 'box' || gizmo.style === 'clip') {
    drawSimpleGizmo(canvas, resting ? { ...gizmo, handles: [] } : gizmo, hot);
    return;
  }
  if (gizmo.style === 'full') {
    const outline = polygon(gizmo.quad, true);
    canvas.drawPath(outline, line('#000000', 3.4, 0.28));
    canvas.drawPath(outline, line(hot === 'handle:rotate' ? colors.accent : WHITE, 2));
  }
  if (resting) return;
  for (const h of gizmo.handles) {
    if (h.id !== 'pivot') ringedDot(canvas, h, 5, hot === `handle:${h.id}`, colors);
  }
  const held = hot === 'handle:pivot';
  canvas.drawCircle(gizmo.pivot.x, gizmo.pivot.y, held ? 6 : 3.2, fill(held ? colors.accent : WHITE));
  canvas.drawCircle(gizmo.pivot.x, gizmo.pivot.y, held ? 3 : 2, fill('#0B0D12'));
}

/** Camera selected: corner brackets around the picture and a cross in the middle. */
function drawCameraFrame(canvas: SkCanvas, f: Frame, colors: OverlayColors): void {
  'worklet';
  const a = compToScreen(f.map, { x: 0, y: 0 });
  const b = compToScreen(f.map, { x: f.comp.width, y: f.comp.height });
  const inset = 10;
  const arm = Math.min(26, (b.x - a.x) / 5, (b.y - a.y) / 5);
  const corners: [number, number, number, number][] = [
    [a.x + inset, a.y + inset, 1, 1],
    [b.x - inset, a.y + inset, -1, 1],
    [b.x - inset, b.y - inset, -1, -1],
    [a.x + inset, b.y - inset, 1, -1],
  ];
  for (const [x, y, sx, sy] of corners) {
    strokeTwice(canvas, polygon([{ x: x + arm * sx, y }, { x, y }, { x, y: y + arm * sy }], false), colors.accent, 2);
  }
  const m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  strokeTwice(canvas, polygon([{ x: m.x - 9, y: m.y }, { x: m.x + 9, y: m.y }], false), colors.accent, 1.5);
  strokeTwice(canvas, polygon([{ x: m.x, y: m.y - 9 }, { x: m.x, y: m.y + 9 }], false), colors.accent, 1.5);
}

// ───────────────────────────── Masks and paths ─────────────────────────────

/** Far enough to cross any view, near enough to keep perspective sane. */
const LINE_REACH = 6000;

function drawMaskOutline(canvas: SkCanvas, map: ViewMap, layerPlane: Mat3, mask: MaskOnScreen, colors: OverlayColors): void {
  'worklet';
  const { values: v, kind } = mask;
  if (kind === 'linear' || kind === 'mirror') {
    const toScreen = screenPlane(map, mask.plane);
    const row = (y: number) => polygon([project(toScreen, -LINE_REACH, y), project(toScreen, LINE_REACH, y)], false);
    const half = kind === 'mirror' ? v.height / 2 : 0;
    for (const y of half > 0 ? [-half, half] : [0]) strokeTwice(canvas, row(y), colors.accent, 1.5);
    if (v.feather > 0) {
      const edges = kind === 'mirror' ? [-half - v.feather, half + v.feather] : [-v.feather, v.feather];
      for (const y of edges) canvas.drawPath(row(y), dashed(line(colors.accent, 1.2, 0.75), 4, 5));
    }
    return;
  }
  const outline = (grow: number): SkPath => {
    const resolved: ResolvedMask = {
      ...v,
      id: '',
      kind,
      mode: 'add',
      inverted: false,
      opacity: 1,
      width: v.width + grow * 2,
      height: v.height + grow * 2,
      cornerRadius: v.cornerRadius > 0 || grow > 0 ? v.cornerRadius + grow : 0,
      path: mask.path,
    };
    return transformed(track(maskPath(resolved, 0)), screenPlane(map, layerPlane));
  };
  if (kind !== 'path') strokeTwice(canvas, outline(0), colors.accent, 1.5);
  if (v.feather > 0 && kind !== 'path') canvas.drawPath(outline(v.feather), dashed(line(colors.accent, 1.2, 0.75), 4, 5));
}

function drawMaskHandles(canvas: SkCanvas, mask: MaskOnScreen, hot: string | null, colors: OverlayColors): void {
  'worklet';
  for (const h of mask.handles) {
    const isHot = hot === `mask:${h.id}`;
    if (h.id === 'rotate') rotateIcon(canvas, h, badge(canvas, h, isHot, colors));
    else if (h.id === 'feather') featherIcon(canvas, h, badge(canvas, h, isHot, colors));
    else if (h.id === 'radius') radiusIcon(canvas, h, badge(canvas, h, isHot, colors));
    else if (h.id.length === 1) pill(canvas, h, isHot, colors);
    else dot(canvas, h, 6, isHot, colors);
  }
}

function drawNodes(canvas: SkCanvas, nodes: ScreenNode[], selected: number, hot: string | null, colors: OverlayColors): void {
  'worklet';
  const active = nodes[selected];
  if (active !== undefined) {
    for (const part of ['in', 'out'] as const) {
      const h = part === 'in' ? active.in : active.out;
      if (h === null) continue;
      strokeTwice(canvas, polygon([active, h], false), WHITE, 1);
      const isHot = hot === `node:${selected}:${part}`;
      canvas.drawCircle(h.x, h.y, isHot ? 8 : 6, fill(SHADOW));
      canvas.drawCircle(h.x, h.y, isHot ? 6.5 : 4.8, fill(colors.accent));
    }
  }
  nodes.forEach((n, i) => {
    const isHot = hot === `node:${i}:node`;
    const r = isHot ? 8 : i === selected ? 7 : 5.5;
    canvas.drawCircle(n.x, n.y + 0.5, r + 1.4, fill(SHADOW));
    canvas.drawCircle(n.x, n.y, r, fill(WHITE));
    if (i === selected || isHot) canvas.drawCircle(n.x, n.y, r - 2.2, fill(colors.accent));
  });
}

function drawPathLine(canvas: SkCanvas, path: VectorPath, m: Mat3, color: string, width: number): void {
  'worklet';
  if (path.nodes.length < 2) return;
  strokeTwice(canvas, transformed(track(vectorPath(path)), m), color, width);
}

function drawDraft(canvas: SkCanvas, c: Ctx, f: Frame, draft: Draft, colors: OverlayColors): void {
  'worklet';
  const plane = draftPlane(c, f, draft);
  if (plane === null) return;
  const m = screenPlane(f.map, plane);
  if (draft.tool === 'freehand') {
    if (draft.points.length < 2) return;
    const stroke = polygon(draft.points.map((p) => project(m, p.x, p.y)), false);
    if (draft.maskLayerId !== null) strokeTwice(canvas, stroke, colors.accent, 2);
    else {
      // Roughly the stroke the new shape will get.
      const width = Math.max(1.5, Math.min(f.comp.width, f.comp.height) * 0.012 * f.map.scale);
      canvas.drawPath(stroke, line(WHITE, width));
    }
    return;
  }
  drawPathLine(canvas, draft.path, m, colors.accent, 2);
  if (draft.sent) return;
  const nodes = nodesOnScreen(draft.path, plane, f.map);
  const first = nodes[0];
  if (first !== undefined && nodes.length > 2) {
    canvas.drawCircle(first.x, first.y, draft.closing ? 14 : 11, line(colors.accent, draft.closing ? 3 : 1.5));
  }
  drawNodes(canvas, nodes, c.m.node.value, null, colors);
}

function drawGuide(canvas: SkCanvas, map: ViewMap, g: Guide): void {
  'worklet';
  const a = compToScreen(map, g.axis === 'x' ? { x: g.pos, y: g.from } : { x: g.from, y: g.pos });
  const b = compToScreen(map, g.axis === 'x' ? { x: g.pos, y: g.to } : { x: g.to, y: g.pos });
  const paint = line(GUIDE, 1.2);
  if (g.kind === 'layer') dashed(paint, 5, 4);
  canvas.drawPath(polygon([a, b], false), paint);
}

// ───────────────────────────── The two pictures ─────────────────────────────

/** True when there is anything live to draw; lets the caller skip recording an empty picture. */
export function hasOverlay(c: Ctx): boolean {
  'worklet';
  return c.m.selection.value.length > 0 || c.m.draft.value !== null || c.m.guides.value.length > 0;
}

/** Gizmo, mask, path and guides on top of the preview. */
export function drawOverlay(canvas: SkCanvas, c: Ctx, colors: OverlayColors): void {
  'worklet';
  const f = currentFrame(c.m);
  if (f === null) return;
  beginFrame();
  const base = canvas.save();
  try {
    const { m } = c;
    const ids = m.selection.value;
    const mode = m.mode.value;
    const playing = m.isPlaying.value;
    const drawing = mode === 'freehand' || mode === 'pen' || mode === 'maskPath';
    for (const id of ids) {
      const info = layerInfo(f.scene, f.compId, id, f.time, m.overrides.value, c.measure);
      if (info === null) continue;
      if (playing || drawing || ids.length > 1 || info.locked) {
        // Just enough to see what is selected.
        if (mode === 'freehand' || mode === 'pen' || info.kind === 'none') continue;
        if (info.kind === 'camera') drawCameraFrame(canvas, f, colors);
        else if (info.locked) {
          const quad = mapQuad(rectQuad(info.plane, info.rect), f.map.scale, f.map.x, f.map.y);
          strokeTwice(canvas, polygon(quad, true), colors.dim, 1.2);
        } else drawGizmo(canvas, gizmoOnScreen(m, f, info), null, true, colors);
        continue;
      }
      const path = editablePath(m, info);
      const mask = maskOnScreen(m, f, info);
      if (mask !== null) {
        drawMaskOutline(canvas, f.map, info.plane, mask, colors);
      } else if (path === null) {
        if (info.kind === 'camera') drawCameraFrame(canvas, f, colors);
        if (info.kind === 'transform') drawGizmo(canvas, gizmoOnScreen(m, f, info), m.hot.value, false, colors);
      }
      if (path !== null) drawPathLine(canvas, path.path, screenPlane(f.map, path.plane), colors.accent, 1.8);
      if (mask !== null) drawMaskHandles(canvas, mask, m.hot.value, colors);
      if (path !== null) drawNodes(canvas, nodesOnScreen(path.path, path.plane, f.map), m.node.value, m.hot.value, colors);
    }
    const draft = m.draft.value;
    if (draft !== null) drawDraft(canvas, c, f, draft, colors);
    for (const g of m.guides.value) drawGuide(canvas, f.map, g);
  } finally {
    canvas.restoreToCount(base);
    endFrame();
  }
}

export type FrameOptions = { grid: boolean; safe: boolean };

/** Grid and safe margins. Changes only with zoom, size and toggles. */
export function drawFrame(canvas: SkCanvas, map: ViewMap, comp: Size, options: FrameOptions): void {
  'worklet';
  beginFrame();
  const base = canvas.save();
  try {
    if (!(map.scale > 0)) return;
    const w = comp.width * map.scale;
    const h = comp.height * map.scale;
    if (options.grid) {
      const cell = Math.min(w, h) / 6;
      const cx = map.x + w / 2;
      const cy = map.y + h / 2;
      const rule = (x0: number, y0: number, x1: number, y1: number, strong: boolean) => {
        canvas.drawLine(x0, y0, x1, y1, line('#000000', strong ? 2.4 : 1.8, 0.16));
        canvas.drawLine(x0, y0, x1, y1, line(WHITE, strong ? 1.2 : 0.7, strong ? 0.7 : 0.38));
      };
      // Counted from the centre, so the middle lines are always on the grid.
      for (let i = 1; i * cell < w / 2 - 0.5; i++) {
        rule(cx - i * cell, map.y, cx - i * cell, map.y + h, false);
        rule(cx + i * cell, map.y, cx + i * cell, map.y + h, false);
      }
      for (let i = 1; i * cell < h / 2 - 0.5; i++) {
        rule(map.x, cy - i * cell, map.x + w, cy - i * cell, false);
        rule(map.x, cy + i * cell, map.x + w, cy + i * cell, false);
      }
      rule(cx, map.y, cx, map.y + h, true);
      rule(map.x, cy, map.x + w, cy, true);
    }

    if (options.safe) {
      const box = (k: number, dash: boolean) => {
        const rect = { x: map.x + w * k, y: map.y + h * k, width: w * (1 - 2 * k), height: h * (1 - 2 * k) };
        canvas.drawRect(rect, line('#000000', 2.4, 0.22));
        const paint = line(WHITE, 1.1, 0.8);
        canvas.drawRect(rect, dash ? dashed(paint, 6, 5) : paint);
      };
      // Action safe: 90% of the picture. Title safe: 80%.
      box(0.05, false);
      box(0.1, true);
    }
  } finally {
    canvas.restoreToCount(base);
    endFrame();
  }
}
