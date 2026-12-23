import { getAnimatable, listAnimatable } from '@/engine/propertyPath';
import type { EffectType, Layer } from '@/engine/types';

import type { PanelId } from '../Dock/dockConfig';

export type PanelInfo = {
  title: string;
  /** The panel draws its own top row (a search field or tabs) with the tick in it. */
  ownHeader?: boolean;
  /**
   * Wanted height without the system bar, dp. Never more than the timeline and
   * dock together. A panel with little to show yet stays low.
   */
  height: number | ((layer: Layer | null) => number);
  /** Reaches over the canvas, which makes room by getting smaller. */
  tall?: boolean;
};

/** Everything below the controls. */
const FULL = 999;

const hasSegment = (layer: Layer | null) =>
  layer !== null && listAnimatable(layer).some((p) => (getAnimatable(layer, p.path)?.keyframes.length ?? 0) > 1);
const usesCurve = (layer: Layer | null) => layer !== null && 'speed' in layer && layer.speed.mode === 'curve';
const uses = (type: EffectType) => (layer: Layer | null) => layer?.effects.some((e) => e.type === type && e.enabled) ?? false;

export const PANEL_INFO: Record<PanelId, PanelInfo> = {
  effects: { title: 'Effects', height: FULL, ownHeader: true },
  filters: { title: 'Filters', height: FULL, ownHeader: true },
  stickers: { title: 'Stickers', height: FULL, ownHeader: true },
  animation: { title: 'Animation', height: FULL, ownHeader: true },
  text: { title: 'Text', height: FULL, ownHeader: true, tall: true },
  transform: { title: 'Transform', height: 300, ownHeader: true },
  speed: { title: 'Speed', height: (l) => (usesCurve(l) ? FULL : 236), ownHeader: true },
  shapeStyle: { title: 'Shape style', height: 290, ownHeader: true },
  link: { title: 'Link', height: 280, ownHeader: true },
  adjust: { title: 'Adjust', height: 226 },
  ratio: { title: 'Ratio', height: 178 },
  background: { title: 'Background', height: 270 },
  // Low, so that the ruler and the main track stay in reach.
  cover: { title: 'Cover', height: 206 },
  volume: { title: 'Volume', height: 270 },
  mask: { title: 'Mask', height: (l) => (l && l.masks.length > 0 ? FULL : 180) },
  chroma: { title: 'Chroma key', height: (l) => (uses('chromaKey')(l) ? 330 : 120) },
  motionBlur: { title: 'Motion blur', height: (l) => (uses('directionalBlur')(l) ? 214 : 120) },
  graphs: { title: 'Graphs', height: (l) => (hasSegment(l) ? FULL : 210) },
  blend: { title: 'Opacity', height: 280 },
  crop: { title: 'Crop', height: FULL },
  markers: { title: 'Markers', height: 230 },
  beats: { title: 'Beats', height: 270 },
  camera: { title: 'Camera', height: FULL },
  transition: { title: 'Transition', height: FULL },
};

export function panelHeight(panel: PanelId, layer: Layer | null): number {
  const { height } = PANEL_INFO[panel];
  return typeof height === 'function' ? height(layer) : height;
}
