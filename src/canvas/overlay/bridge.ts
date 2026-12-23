/**
 * The overlay's JS-thread half: turns finished and running gestures into store
 * edits. One gesture is one undo step.
 */
import { getAnimatable, sanitizeValue } from '@/engine/propertyPath';
import { useEditorStore } from '@/engine/useEditorStore';
import { useProjectStore } from '@/engine/useProjectStore';
import type { ID, Layer, PropertyPath, TransformKey, VectorPath } from '@/engine/types';

import type { MaskValues } from './maskMath';
import type { Bridge, Draft, LiveEdit, PendingEdit, StoreEdit } from './model';
import { pathBounds } from './pathEdit';
import { strokeToPath } from './pathFit';

export type BridgePorts = {
  pause: () => void;
  tick: () => void;
  toast: (message: string) => void;
  /** Hands committed edits to the UI thread, which drops their live copies once the scene has them (or gives up). */
  settle: (edits: PendingEdit[]) => void;
  dropDraft: (token: number) => void;
  /** Runs once per frame at most. Returns a cancel function. */
  nextFrame: (run: () => void) => () => void;
  nodeInfo: Bridge['nodeInfo'];
  editText: (layerId: ID) => void;
};

let lastToken = 0;

function layerOf(compId: ID, id: ID): Layer | undefined {
  return useProjectStore.getState().project?.comps[compId]?.layers[id];
}

export function createBridge(ports: BridgePorts): Bridge & { dispose: () => void } {
  let open = false;
  let queued: StoreEdit | null = null;
  let cancelFrame: (() => void) | null = null;

  const openGesture = () => {
    if (open) return;
    open = true;
    useProjectStore.getState().beginGesture();
  };
  const closeGesture = () => {
    if (!open) return;
    open = false;
    useProjectStore.getState().endGesture();
  };

  const write = (edit: StoreEdit) => {
    const store = useProjectStore.getState();
    // The gesture belongs to the composition it started in.
    if (store.activeCompId !== edit.compId) return;
    for (const { layerId, values } of edit.props) {
      if (layerOf(edit.compId, layerId)) store.setProperties(layerId, values, edit.time);
    }
    if (edit.path) {
      const { layerId, maskId, path } = edit.path;
      if (maskId === null) store.updateShapePath(layerId, path);
      else store.updateMask(layerId, maskId, { path });
    }
  };

  const flush = () => {
    cancelFrame?.();
    cancelFrame = null;
    const edit = queued;
    queued = null;
    if (edit) write(edit);
  };

  /** Edits with the values the store really holds now, as the UI thread should expect them. */
  const pendingOf = (edit: StoreEdit): PendingEdit[] => {
    const out = new Map<ID, PendingEdit>();
    const entry = (layerId: ID): PendingEdit => {
      let e = out.get(layerId);
      if (!e) {
        e = { token: ++lastToken, compId: edit.compId, layerId, time: edit.time, transform: null, live: null, draftToken: null };
        out.set(layerId, e);
      }
      return e;
    };
    for (const { layerId, values } of edit.props) {
      const layer = layerOf(edit.compId, layerId);
      for (const [path, wanted] of Object.entries(values)) {
        const parts = path.split('.');
        const e = entry(layerId);
        const value = layer ? storedValue(layer, path, wanted) : wanted;
        if (parts[0] === 'transform') {
          e.transform = { ...e.transform, [parts[1] as TransformKey]: value };
        } else if (parts[0] === 'masks' && parts[1] !== undefined) {
          const live: LiveEdit = e.live ?? { layerId, maskId: parts[1], values: null, path: null };
          live.values = { ...live.values, [parts[2] as keyof MaskValues]: value };
          e.live = live;
        }
      }
    }
    if (edit.path) {
      const { layerId, maskId, path } = edit.path;
      const e = entry(layerId);
      e.live = { layerId, maskId, values: e.live?.values ?? null, path };
    }
    return [...out.values()];
  };

  const finishDraft = (draft: Draft, created: { layerId: ID; compId: ID } | null) => {
    if (!created) {
      ports.dropDraft(draft.token);
      return;
    }
    ports.settle([
      { token: ++lastToken, compId: created.compId, layerId: created.layerId, time: 0, transform: null, live: null, draftToken: draft.token },
    ]);
  };

  /** Adds a finished drawing to the project. Returns the layer it ended up in. */
  const addPath = (draft: Draft, path: VectorPath, compId: ID, time: number): { layerId: ID; compId: ID } | null => {
    const store = useProjectStore.getState();
    const editor = useEditorStore.getState();
    if (store.activeCompId !== compId) return null;
    if (draft.maskLayerId === null) {
      const layerId = store.addShapeLayer('path', path, { start: time });
      return layerId ? { layerId, compId } : null;
    }
    const layer = layerOf(compId, draft.maskLayerId);
    if (!layer) return null;
    const closed: VectorPath = { ...path, closed: true };
    if (draft.maskId !== null && layer.masks.some((m) => m.id === draft.maskId)) {
      store.updateMask(layer.id, draft.maskId, { path: closed });
    } else {
      const maskId = store.addMask(layer.id, 'path', closed);
      if (!maskId) return null;
      editor.setActiveMask(maskId);
    }
    editor.setDrawMode(null);
    return { layerId: layer.id, compId };
  };

  return {
    select: (id) => useEditorStore.getState().select(id),
    leaveMask: () => useEditorStore.getState().setActiveMask(null),
    press: (button, layerId) => {
      const store = useProjectStore.getState();
      ports.tick();
      if (button === 'edit') ports.editText(layerId);
      else if (button === 'duplicate') store.duplicateLayers([layerId]);
      else store.removeLayers([layerId]);
    },
    pause: ports.pause,
    tick: ports.tick,
    hint: (reason) => ports.toast(reason === 'locked' ? 'This layer is locked' : 'Move the playhead to the selected layer first'),
    nodeInfo: ports.nodeInfo,

    beginEdit: openGesture,
    liveEdit: (edit) => {
      if (!open) return;
      queued = edit;
      cancelFrame ??= ports.nextFrame(() => {
        cancelFrame = null;
        flush();
      });
    },
    finishEdit: (edit) => {
      // The final edit holds everything the queued one did.
      queued = null;
      cancelFrame?.();
      cancelFrame = null;
      if (edit) {
        openGesture();
        write(edit);
        const pending = pendingOf(edit);
        closeGesture();
        ports.settle(pending);
        return;
      }
      closeGesture();
    },

    finishStroke: (draft, compId, time, tolerance, closeDistance) => {
      const path = strokeToPath(draft.points, {
        tolerance,
        closeDistance,
        // A mask is always an area; a drawing closes only when its ends meet.
        close: draft.maskLayerId !== null,
      });
      // Two curved nodes can already be a circle, so a mask is judged by its size, not its node count.
      const box = path === null ? null : pathBounds(path);
      const usable =
        path !== null && box !== null && path.nodes.length > 1 &&
        (draft.maskLayerId === null || Math.min(box.right - box.left, box.bottom - box.top) > tolerance * 2);
      finishDraft(draft, usable ? addPath(draft, path, compId, time) : null);
    },
    finishPen: (draft, compId, time) => {
      const enough = draft.path.nodes.length >= (draft.maskLayerId === null ? 2 : 3);
      const created = enough ? addPath(draft, draft.path, compId, time) : null;
      useEditorStore.getState().setDrawMode(null);
      finishDraft(draft, created);
    },

    keepPath: (draft) => {
      useEditorStore.getState().keepUnfinishedPath(
        draft && draft.path.nodes.length > 0 ? { maskLayerId: draft.maskLayerId, maskId: draft.maskId, path: draft.path } : null,
      );
    },

    /** The canvas is going away: keep what was dragged and don't leave the history paused. */
    dispose: () => {
      flush();
      closeGesture();
    },
  };
}

/** `wanted` as the store keeps it (clamped to the property's range). */
function storedValue(layer: Layer, path: PropertyPath, wanted: number): number {
  if (!getAnimatable(layer, path)) return wanted;
  const v = sanitizeValue(layer, path, wanted);
  return typeof v === 'number' ? v : wanted;
}
