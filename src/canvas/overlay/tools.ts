/** All canvas tools behind one interface: move, rebase, finish. UI thread only. */
import { scheduleOnRN } from 'react-native-worklets';

import type { ID, TransformKey, Vec2 } from '@/engine/types';

import { moveCamera, rebaseCamera, type CameraTool } from './cameraTool';
import { moveFreehand, movePen, sendPen, sendStroke, type FreehandTool, type PenTool } from './drawTool';
import { patchOverride, showSnap, type Ctx, type Finger, type Frame } from './frame';
import { similarity } from './gizmoMath';
import { maskEdit, moveMask, moveNode, rebaseMask, type MaskTool, type NodeTool } from './maskTool';
import type { StoreEdit } from './model';
import { moveHandle, moveTransform, rebaseTransform, type HandleTool, type TransformTool } from './transformTool';
import { clampWorkspace, pinchWorkspace, type WorkspaceView } from './viewportMath';

export type WorkspaceTool = { kind: 'workspace'; base: WorkspaceView; from: Vec2[] };
export type Tool =
  | { kind: 'none' }
  | WorkspaceTool
  | TransformTool
  | HandleTool
  | CameraTool
  | MaskTool
  | NodeTool
  | FreehandTool
  | PenTool;

/** Tools that use a second finger. The others belong to the finger that started them. */
export function takesTwoFingers(tool: Tool): boolean {
  'worklet';
  return tool.kind === 'workspace' || tool.kind === 'transform' || tool.kind === 'camera' || (tool.kind === 'mask' && tool.handle === null);
}

export function startWorkspace(c: Ctx, fingers: Finger[]): WorkspaceTool {
  'worklet';
  return { kind: 'workspace', base: c.m.workspace.value, from: fingers.slice(0, 2).map((p) => ({ x: p.x, y: p.y })) };
}

export function moveTool(c: Ctx, f: Frame, tool: Tool, fingers: Finger[]): void {
  'worklet';
  switch (tool.kind) {
    case 'workspace': {
      const view = c.m.view.value;
      const s = similarity(tool.from, fingers.slice(0, 2));
      c.m.workspace.value = clampWorkspace(
        pinchWorkspace(tool.base, view, s.from, s.to, s.factor),
        view,
        f.comp,
      );
      return;
    }
    case 'transform':
      return moveTransform(c, f, tool, fingers);
    case 'handle':
      return moveHandle(c, f, tool, fingers);
    case 'camera':
      return moveCamera(c, f, tool, fingers);
    case 'mask':
      return moveMask(c, f, tool, fingers);
    case 'node':
      return moveNode(c, f, tool, fingers);
    case 'freehand':
      return moveFreehand(c, f, tool, fingers);
    case 'pen':
      return movePen(c, f, tool, fingers);
    case 'none':
      return;
  }
}

/** Starts measuring afresh from the current state, so nothing jumps when the number of fingers changes. */
export function rebaseTool(c: Ctx, f: Frame, tool: Tool, fingers: Finger[]): void {
  'worklet';
  switch (tool.kind) {
    case 'workspace':
      tool.base = c.m.workspace.value;
      tool.from = fingers.slice(0, 2).map((p) => ({ x: p.x, y: p.y }));
      return;
    case 'transform':
      return rebaseTransform(f, tool, fingers);
    case 'camera':
      return rebaseCamera(f, tool, fingers);
    case 'mask':
      return rebaseMask(c, f, tool, fingers);
    default:
      return;
  }
}

function transformEdit(c: Ctx, f: Frame, ids: ID[]): StoreEdit {
  'worklet';
  const props: StoreEdit['props'] = [];
  for (const id of ids) {
    const live = c.m.overrides.value[id];
    if (live === undefined) continue;
    const values: Record<string, number> = {};
    for (const key in live) values[`transform.${key}`] = live[key as TransformKey]!;
    props.push({ layerId: id, values });
  }
  return { compId: f.compId, time: f.time, props, path: null };
}

export function finishTool(c: Ctx, f: Frame, tool: Tool): void {
  'worklet';
  showSnap(c, [], '');
  switch (tool.kind) {
    case 'transform':
      scheduleOnRN(c.js.finishEdit, transformEdit(c, f, tool.items.map((i) => i.id)));
      break;
    case 'handle':
      scheduleOnRN(c.js.finishEdit, transformEdit(c, f, [tool.item.id]));
      break;
    case 'camera': {
      patchOverride(c.m, tool.id, {
        x: tool.shown.x,
        y: tool.shown.y,
        ...(tool.pinched ? { rotation: tool.shown.rotation } : null),
      });
      const edit = transformEdit(c, f, [tool.id]);
      if (tool.pinched) edit.props.push({ layerId: tool.id, values: { zoom: tool.shown.zoom } });
      scheduleOnRN(c.js.finishEdit, edit);
      break;
    }
    case 'mask':
    case 'node': {
      const live = c.m.live.value;
      scheduleOnRN(c.js.finishEdit, tool.changed && live !== null ? maskEdit(f, live) : null);
      break;
    }
    case 'freehand': {
      const draft = c.m.draft.value;
      if (draft !== null) sendStroke(c, f, draft);
      break;
    }
    case 'pen': {
      const draft = c.m.draft.value;
      if (draft !== null && draft.closing) sendPen(c, f, { ...draft, path: { ...draft.path, closed: true } });
      else scheduleOnRN(c.js.keepPath, draft);
      break;
    }
    default:
      break;
  }
  c.m.busy.value = [];
}
