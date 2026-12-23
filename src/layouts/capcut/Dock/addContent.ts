import { anim, DEFAULT_STILL_DURATION } from '@/engine/factories';
import { compDuration } from '@/engine/selectors';
import type { AddLayerOptions } from '@/engine/storeTypes';
import type { ID, MediaAsset, ShapeKind, TextStyle, VectorPath } from '@/engine/types';
import { useEditorStore } from '@/engine/useEditorStore';
import { useProjectStore } from '@/engine/useProjectStore';
import { pickAudio, pickMedia } from '@/media/assets';
import type { Playback } from '@/media/types';
import { toast } from '@/ui';

import { asOneStep, getComp } from '../state/hooks';
import { runExclusive, useCapCutUi } from '../state/capcutUi';
import { laneFor, nearestCut, sortedClips } from '../Timeline/lanes';

const EFFECT_SECONDS = 3;
/** Overlays start smaller than the frame, so the clip behind them stays visible. */
const OVERLAY_SCALE = 0.6;

const fail = (message: string) => toast(message, { kind: 'error' });
const lengthOf = (asset: MediaAsset) => (asset.duration > 0 ? asset.duration : DEFAULT_STILL_DURATION);

/** The pickers copy files; the asset joins the project only here, with its layer. */
export function register(asset: MediaAsset): void {
  const { project, addAsset } = useProjectStore.getState();
  if (project && !project.assets[asset.id]) addAsset(asset);
}

/** "+": new clips go to the edit point nearest the playhead, in the order they were picked. */
export async function addClips(playback: Playback): Promise<void> {
  await runExclusive(
    'Importing media…',
    async () => {
      playback.pause();
      const assets = await pickMedia(['video', 'image'], true);
      const comp = getComp();
      if (!comp || assets.length === 0) return;
      const primary = comp.tracks.find((t) => t.kind === 'primary');
      const first = primary ? nearestCut(sortedClips(comp, primary.id), playback.getTime()) : playback.getTime();
      asOneStep(() => {
        let start = first;
        for (const asset of assets) {
          register(asset);
          const id = useProjectStore
            .getState()
            .addMediaLayer(asset.id, { target: primary ? 'primary' : 'visual', start });
          const added = getComp()?.layers[id];
          if (added) start = added.start + added.duration;
        }
      });
      playback.seek(first);
      // The engine selects what it adds: here the last clip, far from the playhead, for "Delete" to hit unseen.
      if (primary) useEditorStore.getState().select(null);
    },
    fail,
  );
}

export async function addOverlayMedia(playback: Playback): Promise<void> {
  await runExclusive(
    'Importing overlay…',
    async () => {
      playback.pause();
      const [asset] = await pickMedia(['video', 'image'], false);
      const comp = getComp();
      if (!asset || !comp) return;
      const start = playback.getTime();
      asOneStep(() => {
        register(asset);
        const store = useProjectStore.getState();
        const trackId = laneFor(comp, 'overlay', start, lengthOf(asset));
        const id = store.addMediaLayer(asset.id, { target: 'visual', start, trackId });
        store.setProperties(id, { 'transform.scaleX': OVERLAY_SCALE, 'transform.scaleY': OVERLAY_SCALE }, start);
      });
    },
    fail,
  );
}

function placeAudio(asset: MediaAsset, playback: Playback): void {
  const start = playback.getTime();
  asOneStep(() => {
    register(asset);
    // For a video file the audio target takes only its sound. The engine picks a free lane.
    useProjectStore.getState().addMediaLayer(asset.id, { target: 'audio', start });
  });
}

export async function addAudioFile(playback: Playback): Promise<void> {
  await runExclusive(
    'Importing audio…',
    async () => {
      playback.pause();
      const asset = await pickAudio();
      if (asset) placeAudio(asset, playback);
    },
    fail,
  );
}

/** Uses only the sound of a video file. */
export async function addAudioFromVideo(playback: Playback): Promise<void> {
  await runExclusive(
    'Importing audio…',
    async () => {
      playback.pause();
      const [asset] = await pickMedia(['video'], false);
      if (!asset) return;
      if (!asset.hasAudio) {
        toast('That video has no sound', { kind: 'error' });
        return;
      }
      placeAudio(asset, playback);
    },
    fail,
  );
}

export type TextPresetId = 'plain' | 'title' | 'subtitle' | 'caption';

/** Sizes follow the canvas's short side, so a preset looks the same at 720p and 4K. */
function textPreset(id: TextPresetId, short: number): { style: Partial<TextStyle>; y: number; name: string } {
  const px = (fraction: number) => Math.round(short * fraction);
  switch (id) {
    case 'plain':
      return { name: 'Text', y: 0, style: { content: 'Your text', fontSize: anim(px(0.075)) } };
    case 'title':
      return {
        name: 'Title',
        y: 0,
        style: {
          content: 'Title', fontSize: anim(px(0.13)), bold: true, letterSpacing: anim(px(0.002)),
          strokeColor: anim('#000000'), strokeWidth: anim(px(0.006)),
        },
      };
    case 'subtitle':
      return { name: 'Subtitle', y: 0.1, style: { content: 'Subtitle', fontSize: anim(px(0.06)) } };
    case 'caption':
      return {
        name: 'Caption',
        y: 0.34,
        style: {
          content: 'Caption', fontSize: anim(px(0.05)), bold: true, boxWidth: px(0.86),
          background: { enabled: true, color: '#000000B3', radius: px(0.014), padding: px(0.018) },
        },
      };
  }
}

/** Adds a title at the playhead and opens the keyboard on it. */
export function addText(playback: Playback, id: TextPresetId): void {
  const comp = getComp();
  if (!comp) return;
  playback.pause();
  const start = playback.getTime();
  const preset = textPreset(id, Math.min(comp.width, comp.height));
  asOneStep(() => {
    const store = useProjectStore.getState();
    const layerId = store.addTextLayer(preset.style, {
      start,
      duration: DEFAULT_STILL_DURATION,
      name: preset.name,
      trackId: laneFor(comp, 'text', start, DEFAULT_STILL_DURATION),
    });
    if (preset.y !== 0) store.setProperty(layerId, 'transform.y', Math.round(comp.height * preset.y), start);
  });
  useCapCutUi.getState().openPanel('text', 'presets');
}

const EMOJI_SIZE = 0.24;

/** An emoji is a text layer: it scales without blur and takes every tool a title takes. */
export function addEmoji(playback: Playback, emoji: string): void {
  const comp = getComp();
  if (!comp) return;
  const start = playback.getTime();
  useProjectStore.getState().addTextLayer(
    { content: emoji, fontSize: anim(Math.round(Math.min(comp.width, comp.height) * EMOJI_SIZE)) },
    {
      start,
      duration: DEFAULT_STILL_DURATION,
      name: 'Sticker',
      trackId: laneFor(comp, 'text', start, DEFAULT_STILL_DURATION),
    },
  );
}

export type ShapePreset = {
  kind: ShapeKind;
  name: string;
  path?: VectorPath;
  fill: string;
  /** Sizes are fractions of the canvas's short side; `path` is drawn in a box of side 1. */
  width?: number;
  height?: number;
  points?: number;
  innerRadius?: number;
  cornerRadius?: number;
  /** Outline only. */
  outline?: boolean;
};

const PATH_SIZE = 0.42;

function scalePath(path: VectorPath, size: number): VectorPath {
  return {
    closed: path.closed,
    nodes: path.nodes.map((n) => ({
      x: n.x * size, y: n.y * size, inX: n.inX * size, inY: n.inY * size, outX: n.outX * size, outY: n.outY * size,
    })),
  };
}

export function addShape(playback: Playback, preset: ShapePreset): ID | null {
  const comp = getComp();
  if (!comp) return null;
  const start = playback.getTime();
  const short = Math.min(comp.width, comp.height);
  return asOneStep(() => {
    const store = useProjectStore.getState();
    const id = store.addShapeLayer(preset.kind, preset.path ? scalePath(preset.path, short * PATH_SIZE) : null, {
      start,
      duration: DEFAULT_STILL_DURATION,
      name: preset.name,
      trackId: laneFor(comp, 'overlay', start, DEFAULT_STILL_DURATION),
    });
    const values: Record<string, number | string> = { 'fill.color': preset.fill };
    if (preset.width !== undefined) values['shape.width'] = Math.round(short * preset.width);
    if (preset.height !== undefined) values['shape.height'] = Math.round(short * preset.height);
    if (preset.points !== undefined) values['shape.points'] = preset.points;
    if (preset.innerRadius !== undefined) values['shape.innerRadius'] = preset.innerRadius;
    if (preset.cornerRadius !== undefined) values['shape.cornerRadius'] = Math.round(short * preset.cornerRadius);
    if (preset.outline) {
      values['stroke.color'] = preset.fill;
      values['stroke.width'] = Math.max(2, Math.round(short * 0.012));
    }
    store.setProperties(id, values, start);
    const layer = getComp()?.layers[id];
    if (preset.outline && layer?.type === 'shape') {
      store.updateLayer(id, { fill: { ...layer.fill, type: 'none' }, stroke: { ...layer.stroke, enabled: true } });
    }
    return id;
  });
}

/** Cameras and nulls act on other layers, so the engine makes them as long as the project. */
export function addHelper(type: 'camera' | 'null'): void {
  useProjectStore.getState().addSpecialLayer(type, { start: 0 });
}

export type LookKind = 'effect' | 'filter' | 'adjust';
const LOOK_NAME: Record<LookKind, string> = { effect: 'Effect', filter: 'Filter', adjust: 'Adjustment' };

/**
 * The layer a look applies to when nothing is selected: an adjustment layer on
 * top. Filters and grades cover the project; an effect is a 3 s moment.
 */
export function addAdjustmentLayer(playback: Playback, kind: LookKind): ID {
  const comp = getComp();
  const total = comp ? compDuration(comp) : 0;
  const options: AddLayerOptions =
    kind === 'effect'
      ? { start: playback.getTime(), duration: EFFECT_SECONDS }
      : { start: 0, duration: Math.max(total, DEFAULT_STILL_DURATION) };
  return useProjectStore.getState().addSpecialLayer('adjustment', { ...options, name: LOOK_NAME[kind] });
}

export function startDrawing(mode: 'freehand' | 'pen', playback: Playback): void {
  playback.pause();
  useEditorStore.getState().setDrawMode(mode);
}
