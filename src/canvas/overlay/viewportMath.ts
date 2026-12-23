/**
 * Where the composition sits inside the viewport. Screen units are dp from the
 * viewport's top-left corner; composition units are composition px.
 */
import type { Vec2 } from '@/engine/types';

export type Size = { width: number; height: number };
/** Workspace zoom and pan on top of the letterboxed fit. */
export type WorkspaceView = { zoom: number; panX: number; panY: number };
/** screen = comp * scale + (x, y). */
export type ViewMap = { scale: number; x: number; y: number };

export const FIT_VIEW: WorkspaceView = { zoom: 1, panX: 0, panY: 0 };
export const MIN_ZOOM = 0.25;
export const MAX_ZOOM = 12;

/** dp per composition px at zoom 1. */
export function fitScale(view: Size, comp: Size): number {
  'worklet';
  if (view.width <= 0 || view.height <= 0 || comp.width <= 0 || comp.height <= 0) return 0;
  return Math.min(view.width / comp.width, view.height / comp.height);
}

export function viewMap(view: Size, comp: Size, ws: WorkspaceView): ViewMap {
  'worklet';
  const scale = fitScale(view, comp) * ws.zoom;
  return {
    scale,
    x: view.width / 2 + ws.panX - (comp.width * scale) / 2,
    y: view.height / 2 + ws.panY - (comp.height * scale) / 2,
  };
}

export function screenToComp(map: ViewMap, p: Vec2): Vec2 {
  'worklet';
  const s = map.scale || 1;
  return { x: (p.x - map.x) / s, y: (p.y - map.y) / s };
}

export function compToScreen(map: ViewMap, p: Vec2): Vec2 {
  'worklet';
  return { x: p.x * map.scale + map.x, y: p.y * map.scale + map.y };
}

/** Keeps at least `keep` dp of the composition inside the viewport. */
export function clampWorkspace(ws: WorkspaceView, view: Size, comp: Size, keep = 48): WorkspaceView {
  'worklet';
  const zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, ws.zoom));
  const scale = fitScale(view, comp) * zoom;
  const limitX = Math.max(0, (view.width + comp.width * scale) / 2 - keep);
  const limitY = Math.max(0, (view.height + comp.height * scale) / 2 - keep);
  return {
    zoom,
    panX: Math.min(limitX, Math.max(-limitX, ws.panX)),
    panY: Math.min(limitY, Math.max(-limitY, ws.panY)),
  };
}

/** Two-finger workspace gesture: the point that was under `from` stays under `to`. */
export function pinchWorkspace(start: WorkspaceView, view: Size, from: Vec2, to: Vec2, factor: number): WorkspaceView {
  'worklet';
  const zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, start.zoom * factor));
  const k = zoom / start.zoom;
  const cx = view.width / 2;
  const cy = view.height / 2;
  return {
    zoom,
    panX: to.x - cx - (from.x - cx - start.panX) * k,
    panY: to.y - cy - (from.y - cy - start.panY) * k,
  };
}

/** Output size of the preview in physical px, never above what the view can show. */
export function previewSize(view: Size, comp: Size, density: number): Size {
  'worklet';
  const s = fitScale(view, comp) * density;
  return { width: Math.max(1, Math.round(comp.width * s)), height: Math.max(1, Math.round(comp.height * s)) };
}

export function isAtFit(ws: WorkspaceView): boolean {
  'worklet';
  return Math.abs(ws.zoom - 1) < 1e-3 && Math.abs(ws.panX) < 0.5 && Math.abs(ws.panY) < 0.5;
}
