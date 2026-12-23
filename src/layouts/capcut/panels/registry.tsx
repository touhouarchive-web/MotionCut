import type { ComponentType } from 'react';

import type { PanelId } from '../Dock/dockConfig';
import { AdjustPanel } from './AdjustPanel';
import { AnimationPanel } from './AnimationPanel';
import { BackgroundPanel } from './BackgroundPanel';
import { BeatsPanel } from './BeatsPanel';
import { BlendPanel } from './BlendPanel';
import { CameraPanel } from './CameraPanel';
import { CoverPanel } from './CoverPanel';
import { CropPanel } from './CropPanel';
import { EffectsPanel } from './EffectsPanel';
import { FiltersPanel } from './FiltersPanel';
import { GraphsPanel } from './GraphsPanel';
import { LinkPanel } from './LinkPanel';
import { MarkersPanel } from './MarkersPanel';
import { MaskPanel } from './MaskPanel';
import type { PanelProps } from './parts';
import { RatioPanel } from './RatioPanel';
import { ShapeStylePanel } from './ShapeStylePanel';
import { SpeedPanel } from './SpeedPanel';
import { StickersPanel } from './stickers/StickersPanel';
import { ChromaPanel, MotionBlurPanel } from './SwitchedEffectPanel';
import { TextPanel } from './text/TextPanel';
import { TransformPanel } from './TransformPanel';
import { TransitionPanel } from './TransitionPanel';
import { VolumePanel } from './VolumePanel';

/** `Record` makes a missing panel a compile error. Titles and heights are in panelInfo.ts. */
export const PANELS: Record<PanelId, ComponentType<PanelProps>> = {
  effects: EffectsPanel,
  filters: FiltersPanel,
  adjust: AdjustPanel,
  ratio: RatioPanel,
  background: BackgroundPanel,
  cover: CoverPanel,
  stickers: StickersPanel,
  speed: SpeedPanel,
  volume: VolumePanel,
  animation: AnimationPanel,
  mask: MaskPanel,
  chroma: ChromaPanel,
  motionBlur: MotionBlurPanel,
  graphs: GraphsPanel,
  blend: BlendPanel,
  transform: TransformPanel,
  crop: CropPanel,
  markers: MarkersPanel,
  beats: BeatsPanel,
  text: TextPanel,
  shapeStyle: ShapeStylePanel,
  camera: CameraPanel,
  link: LinkPanel,
  transition: TransitionPanel,
};
