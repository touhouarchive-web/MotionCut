import type { ComponentType } from 'react';

import { AnimationsSection } from '../sections/AnimationsSection';
import { BeatsSection } from '../sections/BeatsSection';
import { BlendingSection } from '../sections/BlendingSection';
import { BorderShadowSection } from '../sections/BorderShadowSection';
import { CameraSection } from '../sections/CameraSection';
import { CropSection } from '../sections/CropSection';
import { EditShapeSection } from '../sections/EditShapeSection';
import { EditTextSection } from '../sections/EditTextSection';
import { EffectsSection } from '../sections/EffectsSection';
import { FillSection } from '../sections/FillSection';
import { LayerSection } from '../sections/LayerSection';
import { MasksSection } from '../sections/MasksSection';
import { ParentSection } from '../sections/ParentSection';
import { PlaybackSection } from '../sections/PlaybackSection';
import { PresetsSection } from '../sections/PresetsSection';
import { SoundSection } from '../sections/SoundSection';
import { SpeedSection } from '../sections/SpeedSection';
import { TransformSection } from '../sections/TransformSection';
import type { SectionProps } from '../sections/types';
import type { SectionId } from './sections';

/** One component per section. `sections.test.ts` checks that none is missing. */
export const SECTION_COMPONENTS: Record<SectionId, ComponentType<SectionProps>> = {
  transform: TransformSection,
  fill: FillSection,
  border: BorderShadowSection,
  blending: BlendingSection,
  effects: EffectsSection,
  presets: PresetsSection,
  editShape: EditShapeSection,
  editText: EditTextSection,
  crop: CropSection,
  camera: CameraSection,
  sound: SoundSection,
  beats: BeatsSection,
  playback: PlaybackSection,
  speed: SpeedSection,
  masks: MasksSection,
  parent: ParentSection,
  animations: AnimationsSection,
  layer: LayerSection,
};
