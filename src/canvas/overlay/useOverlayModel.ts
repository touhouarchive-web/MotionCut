import { useEffect, useMemo, useRef, useState } from 'react';
import { useSharedValue, withTiming } from 'react-native-reanimated';
import { scheduleOnUI } from 'react-native-worklets';

import { useEditorStore } from '@/engine/useEditorStore';
import type { EditorStore } from '@/engine/storeTypes';
import type { ID } from '@/engine/types';
import { useProjectStore } from '@/engine/useProjectStore';
import type { Playback } from '@/media/types';
import { haptics, toast } from '@/ui';

import type { FontMap } from '../fonts';
import { createBridge } from './bridge';
import type { Ctx } from './frame';
import type { PathStatus } from './gesture';
import { textMeasure } from './measure';
import { emptyDraft } from './model';
import type { Bridge, Draft, DrawMode, GizmoLook, GizmoMode, LiveEdit, OverlayModel, PendingEdit } from './model';
import { addPending, expirePending, settlePending } from './settle';
import type { Guide } from './snapMath';
import { FIT_VIEW, type Size, type WorkspaceView } from './viewportMath';

/** How long a live value may wait for the scene. Far beyond a normal round trip. */
const SETTLE_LIMIT_MS = 800;
const NO_NODE: PathStatus = { selected: -1, count: 0, smooth: false };

function settleOnUI(m: OverlayModel, edits: PendingEdit[]): void {
  'worklet';
  addPending(m, edits);
  settlePending(m);
}

function expireOnUI(m: OverlayModel, tokens: number[]): void {
  'worklet';
  expirePending(m, tokens);
}

function dropDraftOnUI(m: OverlayModel, token: number): void {
  'worklet';
  if (m.draft.value?.token === token) m.draft.value = null;
}

function resetDrawingOnUI(m: OverlayModel): void {
  'worklet';
  m.node.value = -1;
  // A finished drawing stays until its layer is in the scene.
  if (m.draft.value !== null && !m.draft.value.sent) m.draft.value = null;
}

/** Goes on with a pen path that was begun on the canvas of the other layout. */
function restorePathOnUI(m: OverlayModel, token: number, kept: NonNullable<EditorStore['unfinishedPath']>): void {
  'worklet';
  m.draft.value = { ...emptyDraft(token, 'pen', kept.maskLayerId, kept.maskId), path: kept.path };
  m.node.value = kept.path.nodes.length - 1;
}

/** Another layer has other nodes. Leaves a pen drawing alone, whose node this also is. */
function resetNodeOnUI(m: OverlayModel): void {
  'worklet';
  if (m.draft.value === null) m.node.value = -1;
}

/** Everything the canvas tools need, put together on the UI thread. */
export function makeCtx(m: OverlayModel, js: Bridge): Ctx {
  'worklet';
  return {
    m,
    js,
    measure: textMeasure(m.fonts.value),
    easeTo: (view) => {
      'worklet';
      return withTiming(view, { duration: 180 }) as unknown as WorkspaceView;
    },
  };
}

/** Shared state of the overlay, with editor settings mirrored into it, and its link to the stores. */
export function useOverlayModel(options: {
  playback: Playback;
  fonts: FontMap | null;
  size: Size;
  look: GizmoLook;
  gizmo: GizmoMode;
  onEditText: ((layerId: ID) => void) | undefined;
}) {
  const { playback, fonts, size, look, gizmo, onEditText } = options;
  const fontsValue = useSharedValue<FontMap | null>(null);
  const view = useSharedValue<Size>({ width: 0, height: 0 });
  const selection = useSharedValue<ID[]>([]);
  const maskId = useSharedValue<ID | null>(null);
  const snapping = useSharedValue(true);
  const mode = useSharedValue<DrawMode>(null);
  const lasso = useSharedValue(true);
  const lookValue = useSharedValue<GizmoLook>('full');
  const gizmoValue = useSharedValue<GizmoMode>('full');
  const mainTrack = useSharedValue<ID | null>(null);
  const editsText = useSharedValue(false);
  const workspace = useSharedValue<WorkspaceView>(FIT_VIEW);
  const hot = useSharedValue<string | null>(null);
  const guides = useSharedValue<Guide[]>([]);
  const snapKey = useSharedValue('');
  const node = useSharedValue(-1);
  const draft = useSharedValue<Draft | null>(null);
  const live = useSharedValue<LiveEdit | null>(null);
  const pending = useSharedValue<PendingEdit[]>([]);
  const busy = useSharedValue<ID[]>([]);

  const { time, isPlaying, scene, activeCompId, overrides } = playback;
  const m = useMemo<OverlayModel>(
    () => ({
      time, isPlaying, scene, compId: activeCompId, overrides,
      fonts: fontsValue, view, selection, maskId, snapping, mode, lasso,
      look: lookValue, gizmo: gizmoValue, mainTrack, editsText, workspace, hot, guides, snapKey, node, draft, live, pending, busy,
    }),
    [
      time, isPlaying, scene, activeCompId, overrides, fontsValue, view, selection, maskId, snapping, mode,
      lasso, lookValue, gizmoValue, mainTrack, editsText, workspace, hot, guides, snapKey, node, draft, live, pending, busy,
    ],
  );

  const selectedIds = useEditorStore((s) => s.selectedLayerIds);
  const activeMaskId = useEditorStore((s) => s.activeMaskId);
  const snap = useEditorStore((s) => s.snapping);
  const drawMode = useEditorStore((s) => s.drawMode);
  const primaryId = useProjectStore((s) => {
    const comp = s.project && s.activeCompId ? s.project.comps[s.activeCompId] : undefined;
    return comp?.tracks.find((t) => t.kind === 'primary')?.id ?? null;
  });
  const canEditText = onEditText !== undefined;

  useEffect(() => {
    fontsValue.value = fonts;
  }, [fonts, fontsValue]);
  useEffect(() => {
    view.value = size;
  }, [size, view]);
  useEffect(() => {
    selection.value = selectedIds;
    scheduleOnUI(resetNodeOnUI, m);
  }, [selectedIds, selection, m]);
  useEffect(() => {
    lookValue.value = look;
    gizmoValue.value = gizmo;
    mainTrack.value = primaryId;
    editsText.value = canEditText;
  }, [look, gizmo, primaryId, canEditText, lookValue, gizmoValue, mainTrack, editsText]);
  useEffect(() => {
    snapping.value = snap;
  }, [snap, snapping]);
  useEffect(() => {
    maskId.value = activeMaskId;
    mode.value = drawMode;
    // A mask is easiest to draw with one stroke around the subject.
    if (drawMode !== 'maskPath') lasso.value = true;
    scheduleOnUI(resetDrawingOnUI, m);
  }, [activeMaskId, drawMode, maskId, mode, lasso, m]);
  // After the effect above, which starts with an empty drawing.
  useEffect(() => {
    const kept = useEditorStore.getState().unfinishedPath;
    if (kept === null) return;
    if (kept.maskLayerId !== null) lasso.value = false;
    scheduleOnUI(restorePathOnUI, m, Date.now(), kept);
  }, [m, lasso]);
  useEffect(() => {
    // Zoomed in to draw: CapCut mode has no button for going back.
    if (look === 'simple' && drawMode === null) workspace.value = withTiming(FIT_VIEW, { duration: 180 }) as unknown as WorkspaceView;
  }, [look, drawMode, workspace]);

  const [path, setPath] = useState<PathStatus>(NO_NODE);
  const latest = useRef({ pause: playback.pause, onEditText });
  useEffect(() => {
    latest.current = { pause: playback.pause, onEditText };
  }, [playback.pause, onEditText]);

  const js = useMemo(
    () =>
      createBridge({
        pause: () => latest.current.pause(),
        editText: (layerId) => latest.current.onEditText?.(layerId),
        tick: haptics.tick,
        toast: (message) => toast(message),
        settle: (edits) => {
          scheduleOnUI(settleOnUI, m, edits);
          const tokens = edits.map((e) => e.token);
          setTimeout(() => scheduleOnUI(expireOnUI, m, tokens), SETTLE_LIMIT_MS);
        },
        dropDraft: (token) => scheduleOnUI(dropDraftOnUI, m, token),
        nextFrame: (run) => {
          const id = requestAnimationFrame(run);
          return () => cancelAnimationFrame(id);
        },
        nodeInfo: (selected, count, smooth) => setPath({ selected, count, smooth }),
      }),
    [m],
  );
  useEffect(() => () => js.dispose(), [js]);

  return { m, js, path, drawMode, activeMaskId };
}
