/** One look at the scene, and the helpers every canvas tool shares. UI thread only. */
import { scheduleOnRN } from 'react-native-worklets';

import type { ID, Scene, SceneComp, TransformKey, Vec2, VectorPath } from '@/engine/types';

import {
  boxHandles,
  hidesFrame,
  mapQuad,
  rectQuad,
  roomyRect,
  spansFrame,
  transformHandles,
  type GizmoHandleId,
  type Handle,
  type Quad,
  type Rect,
} from './gizmoMath';
import { project, unproject, type Mat3 } from './homography';
import { layerInfo, previewTime, worldPlane, type LayerInfo, type TextMeasure } from './layerInfo';
import { maskBox, maskHandles, maskPlane, maskValuesAt, type MaskHandle, type MaskValues } from './maskMath';
import type { Bridge, Draft, LiveEdit, OverlayModel } from './model';
import { screenNodes, type ScreenNode } from './pathEdit';
import { guideKey, SNAP_DISTANCE, type Guide } from './snapMath';
import { compToScreen, screenToComp, viewMap, type ViewMap, type WorkspaceView } from './viewportMath';

/** x0 / y0 is where the finger was when the tool started. dp. */
export type Finger = { id: number; x: number; y: number; x0: number; y0: number };

export type Ctx = {
  m: OverlayModel;
  js: Bridge;
  measure: TextMeasure;
  /** Animates the workspace there; tests pass a plain value through. */
  easeTo: (view: WorkspaceView) => WorkspaceView;
};

/** The scene as shown right now. */
export type Frame = { scene: Scene; compId: ID; comp: SceneComp; time: number; map: ViewMap };

export function currentFrame(m: OverlayModel): Frame | null {
  'worklet';
  const scene = m.scene.value;
  const compId = m.compId.value;
  if (scene === null || compId === null) return null;
  const comp = scene.comps[compId];
  const view = m.view.value;
  if (comp === undefined || view.width <= 0 || view.height <= 0) return null;
  return {
    scene,
    compId,
    comp,
    time: previewTime(scene, compId, m.time.value),
    map: viewMap(view, comp, m.workspace.value),
  };
}

/** The first two fingers in composition px, now or at the start. */
export function inComp(f: Frame, fingers: Finger[], started: boolean): Vec2[] {
  'worklet';
  return fingers.slice(0, 2).map((p) => screenToComp(f.map, started ? { x: p.x0, y: p.y0 } : p));
}

export function toLayer(inv: Mat3, points: Vec2[]): Vec2[] {
  'worklet';
  const out: Vec2[] = [];
  for (const p of points) {
    const q = unproject(inv, p);
    if (q !== null) out.push(q);
  }
  return out;
}

/** Shows guides, and ticks when something new snaps in. `extra` names a snap without a guide, such as an angle. */
export function showSnap(c: Ctx, guides: Guide[], extra: string): void {
  'worklet';
  const key = guideKey(guides) + extra;
  if (key !== c.m.snapKey.value) {
    c.m.snapKey.value = key;
    if (key !== '') scheduleOnRN(c.js.tick);
  }
  if (guides.length > 0 || c.m.guides.value.length > 0) c.m.guides.value = guides;
}

export function patchOverride(m: OverlayModel, id: ID, patch: Partial<Record<TransformKey, number>>): void {
  'worklet';
  m.overrides.value = { ...m.overrides.value, [id]: { ...m.overrides.value[id], ...patch } };
}

export function snapReach(f: Frame): number {
  'worklet';
  return SNAP_DISTANCE / (f.map.scale || 1);
}

export function liveFor(live: LiveEdit | null, layerId: ID, maskId: ID | null): LiveEdit | null {
  'worklet';
  return live !== null && live.layerId === layerId && live.maskId === maskId ? live : null;
}

/** The path being edited by its nodes: the active path mask, or the selected path shape in 'editPath' mode. */
export type EditablePath = {
  layerId: ID;
  maskId: ID | null;
  path: VectorPath;
  /** Path space → composition px. */
  plane: Mat3;
};

export function editablePath(m: OverlayModel, info: LayerInfo): EditablePath | null {
  'worklet';
  const maskId = m.maskId.value;
  if (maskId !== null) {
    const mask = info.layer.masks.find((k) => k.id === maskId);
    if (mask === undefined || mask.kind !== 'path') return null;
    const live = liveFor(m.live.value, info.id, maskId);
    const path = live?.path ?? mask.path;
    if (path === null) return null;
    const values = maskValuesAt(mask, info.localTime, live?.values ?? null);
    // The compositor always closes a mask, so its last side can be edited too.
    return { layerId: info.id, maskId, path: { nodes: path.nodes, closed: true }, plane: maskPlane(info.plane, values) };
  }
  if (m.mode.value !== 'editPath' || info.layer.type !== 'shape' || info.layer.shape.kind !== 'path') return null;
  const path = liveFor(m.live.value, info.id, null)?.path ?? info.layer.shape.path;
  return path === null ? null : { layerId: info.id, maskId: null, path, plane: info.plane };
}

export function nodesOnScreen(path: VectorPath, plane: Mat3, map: ViewMap): ScreenNode[] {
  'worklet';
  return screenNodes(path, (x, y) => compToScreen(map, project(plane, x, y)));
}

/** Space a new drawing is stored in → composition px. null when a mask's layer isn't on screen. */
export function draftPlane(c: Ctx, f: Frame, draft: Draft): Mat3 | null {
  'worklet';
  const live = c.m.overrides.value;
  if (draft.maskLayerId === null) return worldPlane(f.scene, f.compId, f.time, live);
  const info = layerInfo(f.scene, f.compId, draft.maskLayerId, f.time, live, c.measure);
  if (info === null) return null;
  // Redrawing an existing path mask keeps that mask's own position and angle.
  const mask = info.layer.masks.find((k) => k.id === draft.maskId);
  return mask === undefined ? info.plane : maskPlane(info.plane, maskValuesAt(mask, info.localTime, null));
}

export type GizmoOnScreen = {
  /** 'clip' is the simple look's plain outline of a main clip, 'box' its white one with buttons. */
  style: 'full' | 'box' | 'clip' | 'pivot' | 'none';
  /** Outline, dp. */
  quad: Quad;
  /** Anchor point, dp. */
  pivot: Vec2;
  handles: Handle<GizmoHandleId>[];
};

/** Air between a text and its box, dp. Other layers fill theirs. */
const TEXT_PAD = 9;
const LEAST_BOX = 46;

/** The transform gizmo of a layer as it is drawn and touched. */
export function gizmoOnScreen(m: OverlayModel, f: Frame, info: LayerInfo): GizmoOnScreen {
  'worklet';
  const { scale, x, y } = f.map;
  const quad = mapQuad(rectQuad(info.plane, info.rect), scale, x, y);
  const pivot = compToScreen(f.map, project(info.plane, info.values.anchorX, info.values.anchorY));
  const shown = m.gizmo.value;
  if (shown !== 'full') return { style: shown, quad, pivot, handles: [] };
  if (m.look.value === 'full') return { style: 'full', quad, pivot, handles: transformHandles(quad, pivot) };

  const view = m.view.value;
  if (info.layer.trackId === m.mainTrack.value) {
    const frame: Rect = { left: x, top: y, right: x + f.comp.width * scale, bottom: y + f.comp.height * scale };
    // A clip zoomed past the frame would have its outline out of sight.
    const outline: Quad = hidesFrame(quad, frame)
      ? [
          { x: frame.left, y: frame.top },
          { x: frame.right, y: frame.top },
          { x: frame.right, y: frame.bottom },
          { x: frame.left, y: frame.bottom },
        ]
      : quad;
    const handles = spansFrame(quad, frame) ? [] : boxHandles(quad, view, false).filter((h) => h.id === 'turnScale');
    return { style: 'clip', quad: outline, pivot, handles };
  }
  const isText = info.layer.type === 'text';
  const roomy = roomyRect(info.rect, quad, isText ? TEXT_PAD : 0, LEAST_BOX);
  const box = mapQuad(rectQuad(info.plane, roomy), scale, x, y);
  return { style: 'box', quad: box, pivot, handles: boxHandles(box, view, isText && m.editsText.value) };
}

export type MaskOnScreen = {
  kind: LayerInfo['layer']['masks'][number]['kind'];
  values: MaskValues;
  path: VectorPath | null;
  /** Mask space → composition px. */
  plane: Mat3;
  handles: MaskHandle[];
};

/** The active mask of a layer with its handles, live values included. */
export function maskOnScreen(m: OverlayModel, f: Frame, info: LayerInfo): MaskOnScreen | null {
  'worklet';
  const mask = info.layer.masks.find((k) => k.id === m.maskId.value);
  if (mask === undefined) return null;
  const live = liveFor(m.live.value, info.id, mask.id);
  const values = maskValuesAt(mask, info.localTime, live?.values ?? null);
  const path = live?.path ?? mask.path;
  const plane = maskPlane(info.plane, values);
  const box = maskBox(mask.kind, values, path);
  const handles = maskHandles(mask.kind, values, box, (x, y) => compToScreen(f.map, project(plane, x, y)), m.view.value);
  return { kind: mask.kind, values, path, plane, handles };
}
