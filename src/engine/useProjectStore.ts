/**
 * The project store: `timelineOps` on immer drafts, with undo.
 *
 * Middleware, outside in:
 *   committed  one place that every change passes through, undo and redo too
 *   temporal   zundo: remembers `project` before each change
 *   immer      lets actions edit a draft; unchanged parts stay the same objects,
 *              so an undo step costs only what the edit touched
 */
import { produce } from 'immer';
import { temporal } from 'zundo';
import { create } from 'zustand';
import type { StateCreator, StoreMutatorIdentifier } from 'zustand';
import { immer } from 'zustand/middleware/immer';

import {
  aspectOf,
  cloneJson,
  createProject,
  createShapeLayer,
  createTextLayer,
} from './factories';
import type { ProjectState, ProjectStore } from './storeTypes';
import * as ops from './timelineOps';
import type { ID, Layer, Project } from './types';
import { useEditorStore } from './useEditorStore';
import { validateStyleSource } from './validateProject';

export const HISTORY_LIMIT = 150;

type Tracked = Pick<ProjectState, 'project'>;

/** Structural equality of plain JSON. Shared parts are the same objects, so only what changed is visited. */
export function sameJson(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const x = a as Record<string, unknown>;
  const y = b as Record<string, unknown>;
  const keys = Object.keys(x);
  return keys.length === Object.keys(y).length && keys.every((k) => k in y && sameJson(x[k], y[k]));
}

/** Same project apart from the time of the last edit. */
function sameProject(a: Project | null, b: Project | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return sameJson(a, a.updatedAt === b.updatedAt ? b : { ...b, updatedAt: a.updatedAt });
}

/**
 * Drops edits that changed nothing, counts the others, and keeps `activeCompId`
 * pointing at a composition that exists, in the same update as the change, so
 * no component ever renders a mix of old and new.
 */
const committed =
  <Mps extends [StoreMutatorIdentifier, unknown][], Mcs extends [StoreMutatorIdentifier, unknown][]>(
    config: StateCreator<ProjectStore, Mps, Mcs>,
  ): StateCreator<ProjectStore, Mps, Mcs> =>
  (set, get, store) => {
    const write = set as (fn: (s: ProjectStore) => ProjectStore) => void;
    const commit = (partial: Partial<ProjectStore> | ((s: ProjectStore) => Partial<ProjectStore>)) =>
      write((s) => {
        const next: ProjectStore = { ...s, ...(typeof partial === 'function' ? partial(s) : partial) };
        if (sameProject(s.project, next.project)) next.project = s.project;
        else next.revision = s.revision + 1;
        const { project } = next;
        if (!project) next.activeCompId = null;
        else if (!next.activeCompId || !project.comps[next.activeCompId]) next.activeCompId = project.rootCompId;
        return next.project === s.project && next.activeCompId === s.activeCompId ? s : next;
      });
    return config(commit as unknown as typeof set, get, store);
  };

/** The gesture that is running, if any. `depth` lets actions open their own inside a drag. */
const gesture: { depth: number; before: Project | null } = { depth: 0, before: null };

/**
 * The last edit of a drag. An edit that repeats with the same key starts again
 * from the project before it: dragging a trim handle in and out again loses
 * nothing, and a keyframe dragged across another doesn't swallow it on the way.
 */
let live: { key: string; before: Project; after: Project } | null = null;

/** The project each copied layer was taken from. See `pasteLayers` in timelineOps. */
const copiedFrom = new WeakMap<Layer, Project>();

/** The project that layers on the clipboard come from, as it was then. Known until the app is closed. */
export function copySource(layer: Layer | undefined): Project | null {
  return (layer && copiedFrom.get(layer)) ?? null;
}

export const useProjectStore = create<ProjectStore>()(
  committed(
    temporal(
      immer((set, get) => {
        /** Runs an operation on the open composition as one change and returns its result. */
        const edit = <T>(fallback: T, op: (p: Project, compId: ID) => T, base = get().project): T => {
          const compId = get().activeCompId;
          if (!base || !compId) return fallback;
          let result = fallback;
          const next = produce(base, (p) => {
            result = op(p, compId);
            p.updatedAt = Date.now();
          });
          set((s) => {
            s.project = next;
          });
          return result;
        };
        const settings = (op: (p: Project) => void) => edit(undefined, op);

        /**
         * Media coming in, or beats found in it, is bookkeeping rather than an edit: it is saved
         * but doesn't become an undo step of its own.
         */
        const quietly = (op: (p: Project) => void) => {
          const history = useProjectStore.temporal.getState();
          if (gesture.depth === 0) history.pause();
          settings(op);
          if (gesture.depth === 0) history.resume();
        };

        /** An edit that a drag may repeat with new values; see `live`. */
        const editLive = (key: string, op: (p: Project, compId: ID) => void) => {
          const current = get().project;
          if (gesture.depth === 0 || !current) {
            edit(undefined, op);
            return;
          }
          const before = live && live.key === key && live.after === current ? live.before : current;
          edit(undefined, op, before);
          const after = get().project;
          live = after && { key, before, after };
        };

        /** The same, for operations that create layers: selects them. */
        const creating = (op: (p: Project, compId: ID) => ID | null): ID | null => {
          const id = edit<ID | null>(null, op);
          if (id) useEditorStore.getState().select(id);
          return id;
        };
        const creatingMany = (op: (p: Project, compId: ID) => ID[]): ID[] => {
          const ids = edit<ID[]>([], op);
          if (ids.length > 0) useEditorStore.getState().selectMany(ids);
          return ids;
        };

        /** Replaces the whole project: no way back, and nothing selected. */
        const open = (project: Project | null) => {
          gesture.depth = 0;
          gesture.before = null;
          live = null;
          const history = useProjectStore.temporal.getState();
          history.pause();
          set((s) => {
            s.project = project;
            s.activeCompId = project ? project.rootCompId : null;
          });
          history.clear();
          history.resume();
          useEditorStore.getState().resetForProject();
        };

        /**
         * The project a layer object was taken from, so that its pixel sizes can be read right:
         * where it was copied, or else the newest state that holds this very object, or its id.
         * null = none, so it is a preset.
         */
        const homeOf = (layer: Layer): Project | null => {
          const copied = copiedFrom.get(layer);
          if (copied) return copied;
          const past = useProjectStore.temporal.getState().pastStates;
          const states = [get().project, ...past.map((s) => s.project ?? null).reverse()];
          const holds = (test: (found: Layer) => boolean) =>
            states.find((s) =>
              Object.values(s?.comps ?? {}).some((c) => {
                const found = c.layers[layer.id];
                return found !== undefined && test(found);
              }),
            ) ?? null;
          return holds((found) => found === layer) ?? holds(() => true);
        };

        const canvas = (p: Project) => {
          const root = p.comps[p.rootCompId];
          return root ? Math.min(root.width, root.height) : 1080;
        };

        return {
          project: null,
          activeCompId: null,
          revision: 0,

          newProject: (opts) => open(createProject(opts)),
          loadProject: (project) => open(cloneJson(project)),
          closeProject: () => open(null),

          renameProject: (name) =>
            settings((p) => {
              if (name.trim()) p.name = name.trim();
            }),
          setAspectRatio: (aspect) =>
            settings((p) => {
              const root = p.comps[p.rootCompId];
              if (root && aspectOf(root.width, root.height) !== aspect) ops.setAspectRatio(p, aspect);
            }),
          setCanvasSize: (width, height) => settings((p) => ops.setCanvasSize(p, width, height)),
          setFps: (fps) =>
            settings((p) => {
              if (Number.isFinite(fps)) p.fps = Math.min(120, Math.max(1, fps));
            }),
          setBackground: (color) =>
            edit(undefined, (p, compId) => {
              const comp = p.comps[compId];
              if (comp) comp.background = color;
            }),
          setMagnetic: (on) => settings((p) => ops.setMagnetic(p, on)),
          setPrimaryMuted: (muted) =>
            settings((p) => {
              p.primaryMuted = muted;
            }),
          setCoverTime: (time) =>
            settings((p) => {
              if (Number.isFinite(time)) p.coverTime = Math.max(0, Math.round(time * p.fps) / p.fps);
            }),

          addAsset: (asset) =>
            quietly((p) => {
              p.assets[asset.id] = cloneJson(asset);
            }),
          updateAsset: (id, patch) =>
            quietly((p) => {
              const asset = p.assets[id];
              if (asset) Object.assign(asset, cloneJson(patch), { id });
            }),

          addMediaLayer: (assetId, opts) =>
            creating((p, compId) => {
              const layer = ops.createMediaLayer(p, assetId, opts?.target);
              return layer && ops.addLayer(p, compId, layer, opts);
            }) ?? '',
          addTextLayer: (style, opts) =>
            creating((p, compId) =>
              ops.addLayer(p, compId, createTextLayer(style, undefined, canvas(p)), opts),
            ) ?? '',
          addShapeLayer: (kind, path, opts) =>
            creating((p, compId) =>
              ops.addLayer(p, compId, createShapeLayer(kind, path, undefined, canvas(p)), opts),
            ) ?? '',
          addSpecialLayer: (type, opts) =>
            creating((p, compId) => ops.addLayer(p, compId, ops.createHelperLayer(p, compId, type), opts)) ?? '',

          removeLayers: (ids, opts) =>
            edit(undefined, (p, compId) => ops.removeLayers(p, compId, ids, opts?.ripple)),
          duplicateLayers: (ids) => creatingMany((p, compId) => ops.duplicateLayers(p, compId, ids)),
          pasteLayers: (layers, at, assetIds) => {
            const source = layers[0] && copiedFrom.get(layers[0]);
            return creatingMany((p, compId) => ops.pasteLayers(p, compId, layers, at, source, assetIds));
          },
          updateLayer: (id, patch) => edit(undefined, (p, compId) => ops.updateLayer(p, compId, id, patch)),
          updateTextStyle: (id, patch) => edit(undefined, (p, compId) => ops.updateTextStyle(p, compId, id, patch)),
          updateShapePath: (id, path) => edit(undefined, (p, compId) => ops.updateShapePath(p, compId, id, path)),
          setCrop: (id, crop) => edit(undefined, (p, compId) => ops.setCrop(p, compId, id, crop)),
          replaceMedia: (id, assetId) => edit(undefined, (p, compId) => ops.replaceMedia(p, compId, id, assetId)),

          moveLayer: (id, start, trackId) =>
            editLive(`move ${id} ${trackId}`, (p, compId) => ops.moveLayer(p, compId, id, start, trackId)),
          trimLayer: (id, edge, time) =>
            editLive(`trim ${id} ${edge}`, (p, compId) => ops.trimLayer(p, compId, id, edge, time)),
          splitLayer: (id, time) => creating((p, compId) => ops.splitLayer(p, compId, id, time)),
          reorderLayer: (id, targetId, side) =>
            edit(undefined, (p, compId) => ops.reorderLayer(p, compId, id, targetId, side)),
          nudgeLayer: (id, direction) => edit(undefined, (p, compId) => ops.nudgeLayer(p, compId, id, direction)),
          updateTrack: (trackId, patch) =>
            edit(undefined, (p, compId) => {
              const track = p.comps[compId]?.tracks.find((t) => t.id === trackId);
              if (!track) return;
              if (patch.muted !== undefined) track.muted = patch.muted;
              if (patch.locked !== undefined) track.locked = patch.locked;
              if (patch.hidden !== undefined) track.hidden = patch.hidden;
            }),
          setSpeed: (id, speed) => editLive(`speed ${id}`, (p, compId) => ops.setSpeed(p, compId, id, speed)),
          setReversed: (id, reversed) => edit(undefined, (p, compId) => ops.setReversed(p, compId, id, reversed)),
          insertFreezeFrame: (id, time, assetId, duration) =>
            creating((p, compId) => ops.insertFreezeFrame(p, compId, id, time, assetId, duration)),
          extractAudio: (id) => creating((p, compId) => ops.extractAudio(p, compId, id)),
          setTransition: (id, transition) =>
            editLive(`transition ${id}`, (p, compId) => ops.setTransition(p, compId, id, transition)),
          setClipAnimation: (id, slot, animation) =>
            editLive(`animation ${id} ${slot}`, (p, compId) => ops.setClipAnimation(p, compId, id, slot, animation)),

          toggleMarker: (id, time) => edit(undefined, (p, compId) => ops.toggleMarker(p, compId, id, time)),
          applyBeatMarkers: (id, density) =>
            edit(undefined, (p, compId) => ops.applyBeatMarkers(p, compId, id, density)),
          clearMarkers: (id) => edit(undefined, (p, compId) => ops.clearMarkers(p, compId, id)),

          setProperty: (id, path, value, time) =>
            edit(undefined, (p, compId) => ops.setProperties(p, compId, id, { [path]: value }, time)),
          setProperties: (id, values, time) =>
            edit(undefined, (p, compId) => ops.setProperties(p, compId, id, values, time)),
          toggleKeyframe: (id, paths, time) =>
            edit(undefined, (p, compId) => ops.toggleKeyframe(p, compId, id, paths, time)),
          removeKeyframe: (id, path, keyframeId) =>
            edit(undefined, (p, compId) => ops.removeKeyframe(p, compId, id, path, keyframeId)),
          moveKeyframe: (id, path, keyframeId, localTime) =>
            editLive(`keyframe ${keyframeId}`, (p, compId) =>
              ops.moveKeyframe(p, compId, id, path, keyframeId, localTime),
            ),
          moveKeyframesAt: (id, fromLocal, toLocal) =>
            editLive(`keyframes ${id} ${fromLocal}`, (p, compId) =>
              ops.moveKeyframesAt(p, compId, id, fromLocal, toLocal),
            ),
          setKeyframeEasing: (id, path, keyframeId, easing) =>
            edit(undefined, (p, compId) => ops.setKeyframeEasing(p, compId, id, path, keyframeId, easing)),
          setSegmentEasing: (id, paths, time, easing) =>
            edit(undefined, (p, compId) => ops.setSegmentEasing(p, compId, id, paths, time, easing)),
          clearKeyframes: (id, paths) => edit(undefined, (p, compId) => ops.clearKeyframes(p, compId, id, paths)),

          setBlendMode: (id, mode) => edit(undefined, (p, compId) => ops.updateLayer(p, compId, id, { blendMode: mode })),
          setParent: (id, parentId) => edit(undefined, (p, compId) => ops.setParent(p, compId, id, parentId)),
          setMatte: (id, matte) => edit(undefined, (p, compId) => ops.setMatte(p, compId, id, matte)),
          addMask: (id, kind, path) => edit('', (p, compId) => ops.addMask(p, compId, id, kind, path)),
          updateMask: (id, maskId, patch) =>
            edit(undefined, (p, compId) => ops.updateMask(p, compId, id, maskId, patch)),
          removeMask: (id, maskId) => edit(undefined, (p, compId) => ops.removeMask(p, compId, id, maskId)),

          addEffect: (id, type, preset) => edit('', (p, compId) => ops.addEffect(p, compId, id, type, preset)),
          updateEffect: (id, effectId, patch) =>
            edit(undefined, (p, compId) => ops.updateEffect(p, compId, id, effectId, patch)),
          removeEffect: (id, effectId) => edit(undefined, (p, compId) => ops.removeEffect(p, compId, id, effectId)),
          moveEffect: (id, effectId, toIndex) =>
            edit(undefined, (p, compId) => ops.moveEffect(p, compId, id, effectId, toIndex)),
          applyEffects: (id, steps, replace) =>
            edit<ID[]>([], (p, compId) => ops.applyEffects(p, compId, id, steps, replace)),

          pasteStyle: (ids, from, parts) => {
            const look = validateStyleSource(from);
            if (!look) return;
            const home = homeOf(from);
            edit(undefined, (p, compId) => ops.pasteStyle(p, compId, ids, look, parts, home));
          },

          groupLayers: (ids, opts) => creating((p, compId) => ops.groupLayers(p, compId, ids, opts)),
          ungroupLayer: (id) => creatingMany((p, compId) => ops.ungroupLayer(p, compId, id)),

          openComp: (compId) =>
            set((s) => {
              if (s.project?.comps[compId]) s.activeCompId = compId;
            }),
          closeComp: () =>
            set((s) => {
              if (s.project && s.activeCompId) s.activeCompId = ops.parentCompId(s.project, s.activeCompId);
            }),

          beginGesture: () => {
            gesture.depth += 1;
            if (gesture.depth > 1) return;
            gesture.before = get().project;
            live = null;
            useProjectStore.temporal.getState().pause();
          },
          endGesture: () => {
            if (gesture.depth === 0) return;
            gesture.depth -= 1;
            if (gesture.depth === 0) finishGesture();
          },
        };
      }),
      {
        partialize: (s): Tracked => ({ project: s.project }),
        equality: (a, b) => a.project === b.project,
        limit: HISTORY_LIMIT,
      },
    ),
  ),
);

/**
 * Ends the running gesture, however deep, and records it as one undo step.
 * Undo calls this too, so a drag whose end got lost can't block the history.
 */
export function finishGesture(): void {
  const { before } = gesture;
  gesture.depth = 0;
  gesture.before = null;
  live = null;
  const history = useProjectStore.temporal;
  history.getState().resume();
  if (!before || sameProject(before, useProjectStore.getState().project)) return;
  history.setState((h) => ({
    pastStates: [...h.pastStates, { project: before }].slice(-HISTORY_LIMIT),
    futureStates: [],
  }));
}

/**
 * Trying things out makes a step each, so that Undo works meanwhile; what is
 * kept in the end is one step. Without `before` among the steps (Undo has gone
 * back to it or further) there is nothing to join.
 */
export function joinSteps(before: Project): void {
  if (gesture.depth > 0) finishGesture();
  useProjectStore.temporal.setState((h) => {
    const at = h.pastStates.findIndex((s) => s.project === before);
    if (at < 0) return h;
    const unchanged = sameProject(before, useProjectStore.getState().project);
    return { ...h, pastStates: h.pastStates.slice(0, unchanged ? at : at + 1) };
  });
}

export function isGestureActive(): boolean {
  return gesture.depth > 0;
}

/** Selection only ever names things in the composition that is open, also after an undo. */
useProjectStore.subscribe((s, prev) => {
  if (s.project === prev.project && s.activeCompId === prev.activeCompId) return;
  const comp = s.project && s.activeCompId ? s.project.comps[s.activeCompId] : undefined;
  const layers = comp?.layers ?? {};
  const editor = useEditorStore.getState();
  const ids = editor.selectedLayerIds.filter((id) => layers[id]);
  const kf = editor.selectedKeyframe;
  const kfLayer = kf ? layers[kf.layerId] : undefined;
  const kfAlive = kf && kfLayer && ops.hasKeyframe(kfLayer, kf.path, kf.keyframeId);
  const mask = editor.activeMaskId;
  const maskAlive = mask && ids.some((id) => layers[id]?.masks.some((m) => m.id === mask));
  if (ids.length === editor.selectedLayerIds.length && (!kf || kfAlive) && (!mask || maskAlive)) return;
  useEditorStore.setState({
    selectedLayerIds: ids,
    selectedKeyframe: kfAlive ? kf : null,
    activeMaskId: maskAlive ? mask : null,
  });
});

useEditorStore.subscribe((s, prev) => {
  const { project } = useProjectStore.getState();
  if (s.clipboard === prev.clipboard || !project) return;
  for (const layer of s.clipboard) copiedFrom.set(layer, project);
});
