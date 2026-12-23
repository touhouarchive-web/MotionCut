import { isLayerLocked } from '@/engine/selectors';
import { clampedSourceTime } from '@/engine/timeMap';
import type { ID, Layer, Track } from '@/engine/types';
import { useEditorStore } from '@/engine/useEditorStore';
import { useHistoryStore } from '@/engine/historyStore';
import { useProjectStore } from '@/engine/useProjectStore';
import { grabFrame, pickAudio, pickMedia } from '@/media/assets';
import { pasteClipboard } from '@/media/paste';
import type { Playback } from '@/media/types';
import { haptics, toast } from '@/ui';

import { asOneStep, getComp, getLayer } from '../state/hooks';
import { runExclusive, useCapCutUi } from '../state/capcutUi';
import { clipForEdit, nearestCut, overlapsTime, sortedClips } from '../Timeline/lanes';
import { moveToNewLane } from '../Timeline/placement';
import {
  addAudioFile, addAudioFromVideo, addHelper, addOverlayMedia, addText, register, startDrawing,
} from './addContent';
import type { ActionId } from './dockConfig';
import { toggleKeyframeAtPlayhead } from './keyframes';

const FREEZE_SECONDS = 3;

const store = () => useProjectStore.getState();
const editor = () => useEditorStore.getState();
const fail = (message: string) => toast(message, { kind: 'error' });
const undo = { label: 'Undo', onPress: () => useHistoryStore.getState().undo() };

function selection(): ID[] {
  return editor().selectedLayerIds;
}
function selected(): Layer | null {
  const ids = selection();
  return ids.length === 1 ? getLayer(ids[0]) : null;
}

function trackOfLayer(layer: Layer | null): Track | null {
  return (layer && getComp()?.tracks.find((t) => t.id === layer.trackId)) || null;
}

/**
 * Dock actions. Every ActionId of the tool table has its implementation here.
 * Store calls that create layers select them, so nothing here has to.
 */
export const ACTIONS: Record<ActionId, (playback: Playback) => void | Promise<void>> = {
  selectAtPlayhead(playback) {
    const comp = getComp();
    const clip = comp ? clipForEdit(comp, playback.getTime()) : null;
    if (clip) editor().select(clip.id);
    else toast('Add a clip first');
  },

  // Adding
  addAudio: addAudioFile,
  extractFromVideo: addAudioFromVideo,
  toggleClipAudio() {
    store().setPrimaryMuted(!store().project?.primaryMuted);
  },
  addText: (playback) => addText(playback, 'plain'),
  addTitle: (playback) => addText(playback, 'title'),
  addSubtitle: (playback) => addText(playback, 'subtitle'),
  addCaption: (playback) => addText(playback, 'caption'),
  addOverlay: addOverlayMedia,
  drawFreehand: (playback) => startDrawing('freehand', playback),
  drawPen: (playback) => startDrawing('pen', playback),
  addCamera: () => addHelper('camera'),
  addNull: () => addHelper('null'),
  async paste(playback) {
    const at = playback.getTime();
    await runExclusive(
      'Copying media…',
      async () => {
        const pasted = await pasteClipboard(at);
        if (!pasted || pasted.left === 0) return;
        toast(
          pasted.ids.length === 0
            ? 'The copied media is no longer on this phone'
            : `${pasted.left} left out: their media is no longer on this phone`,
        );
      },
      fail,
    );
  },

  // One clip
  split(playback) {
    const layer = selected();
    if (!layer) return;
    const time = playback.getTime();
    const right = overlapsTime(layer, time) ? store().splitLayer(layer.id, time) : null;
    if (!right) toast('Move the playhead over the clip to split it');
  },
  keyframe(playback) {
    const layer = selected();
    if (!layer) return;
    if (toggleKeyframeAtPlayhead(layer.id, playback.getTime()) === 'outside') {
      toast('Move the playhead over the clip first');
    }
  },
  reverse() {
    const layer = selected();
    if (layer?.type !== 'video' && layer?.type !== 'audio') return;
    store().setReversed(layer.id, !layer.reversed);
    toast(layer.reversed ? 'Playing forwards' : 'Reversed');
  },
  async freeze(playback) {
    const layer = selected();
    if (layer?.type !== 'video') return;
    const time = playback.getTime();
    if (!overlapsTime(layer, time)) {
      toast('Move the playhead to the frame to freeze');
      return;
    }
    await runExclusive(
      'Grabbing the frame…',
      async () => {
        playback.pause();
        const asset = store().project?.assets[layer.assetId];
        if (!asset) throw new Error('The video file is missing');
        const still = await grabFrame(asset, clampedSourceTime(layer, time - layer.start));
        // The clip may have been changed or deleted while the frame was decoded.
        if (!getLayer(layer.id)) return;
        asOneStep(() => {
          register(still);
          const id = store().insertFreezeFrame(layer.id, time, still.id, FREEZE_SECONDS);
          if (!id) toast('Could not freeze this frame', { kind: 'error' });
        });
      },
      fail,
    );
  },
  extractAudio() {
    const layer = selected();
    if (layer?.type !== 'video') return;
    const hasAudio = store().project?.assets[layer.assetId]?.hasAudio ?? false;
    const id = hasAudio ? store().extractAudio(layer.id) : null;
    toast(id ? 'Audio moved to its own track' : 'This clip has no sound');
  },
  async replace(playback) {
    const layer = selected();
    if (!layer || !('assetId' in layer)) return;
    await runExclusive(
      'Importing media…',
      async () => {
        playback.pause();
        const picked = layer.type === 'audio' ? await pickAudio() : (await pickMedia(['video', 'image'], false))[0];
        if (!picked || !getLayer(layer.id)) return;
        asOneStep(() => {
          register(picked);
          store().replaceMedia(layer.id, picked.id);
        });
      },
      fail,
    );
  },
  duplicate() {
    store().duplicateLayers(selection());
  },
  copy() {
    const layers = selection().map(getLayer).filter((l): l is Layer => l !== null);
    if (layers.length === 0) return;
    editor().copyLayers(layers);
    toast(layers.length === 1 ? 'Copied. Paste it from the Overlay menu' : `${layers.length} clips copied`);
  },
  moveToOverlay() {
    const layer = selected();
    if (layer) moveToNewLane(layer.id, layer.start);
  },
  moveToMain() {
    const comp = getComp();
    const layer = selected();
    const primary = comp?.tracks.find((t) => t.kind === 'primary');
    if (!comp || !layer || !primary) return;
    store().moveLayer(layer.id, nearestCut(sortedClips(comp, primary.id), layer.start), primary.id);
    if (getLayer(layer.id)?.trackId !== primary.id) toast('This layer can’t go on the main track');
  },
  forward: () => nudge('up', 'This is already in front of everything'),
  backward: () => nudge('down', 'This is already behind the other overlays'),
  // The other skin can hide or lock a whole lane; showing or unlocking a clip lifts that as well.
  toggleVisible() {
    const layer = selected();
    const track = trackOfLayer(layer);
    if (!layer || !track) return;
    asOneStep(() => {
      if (layer.visible && !track.hidden) store().updateLayer(layer.id, { visible: false });
      if (track.hidden) store().updateTrack(track.id, { hidden: false });
      if (!layer.visible) store().updateLayer(layer.id, { visible: true });
    });
  },
  toggleLocked() {
    const layer = selected();
    const track = trackOfLayer(layer);
    if (!layer || !track) return;
    asOneStep(() => {
      if (!layer.locked && !track.locked) store().updateLayer(layer.id, { locked: true });
      if (track.locked) store().updateTrack(track.id, { locked: false });
      if (layer.locked) store().updateLayer(layer.id, { locked: false });
    });
  },
  editPath(playback) {
    playback.pause();
    editor().setDrawMode('editPath');
  },

  // Groups and several clips
  openGroup() {
    const layer = selected();
    if (layer?.type === 'group') store().openComp(layer.compId);
  },
  ungroup() {
    const layer = selected();
    if (layer?.type === 'group') store().ungroupLayer(layer.id);
  },
  selectMore() {
    useCapCutUi.getState().setMulti(true);
    toast('Tap clips to add them');
  },
  group: () => groupSelection(false),
  groupMask: () => groupSelection(true),

  delete() {
    const comp = getComp();
    const ids = selection().filter((id) => {
      const layer = comp?.layers[id];
      return comp && layer && !isLayerLocked(comp, layer);
    });
    if (!comp || ids.length === 0) {
      toast('Unlock the clip to delete it');
      return;
    }
    haptics.impact();
    const primary = comp.tracks.find((t) => t.kind === 'primary');
    const inStoryline = ids.some((id) => comp.layers[id]?.trackId === primary?.id);
    // Later clips close the gap on the magnetic main track. Without the magnet the gap stays.
    store().removeLayers(ids, { ripple: inStoryline && (store().project?.magnetic ?? false) });
    useCapCutUi.getState().setMulti(false);
    editor().select(null);
    toast(ids.length === 1 ? 'Clip deleted' : `${ids.length} clips deleted`, { action: undo });
  },
};

function nudge(direction: 'up' | 'down', atTheEnd: string): void {
  const layer = selected();
  if (!layer) return;
  const { project } = store();
  store().nudgeLayer(layer.id, direction);
  if (store().project === project) toast(atTheEnd);
}

function groupSelection(mask: boolean): void {
  const id = store().groupLayers(selection(), { mask });
  if (!id) {
    toast(mask ? 'Pick two layers: the front one becomes the mask' : 'These clips can’t be grouped');
    return;
  }
  useCapCutUi.getState().setMulti(false);
  toast('Grouped');
}

export function runAction(id: ActionId, playback: Playback): void {
  void ACTIONS[id](playback);
}
