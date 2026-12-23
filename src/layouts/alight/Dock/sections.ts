import type { Layer, LayerType } from '@/engine/types';

/**
 * The docked panel of a selected layer, as a table: which button sits where for
 * each kind of layer. The dock, the section frame and the tests read it;
 * `sectionComponents.tsx` maps every section to its component.
 */
export type SectionId =
  | 'transform'
  | 'fill'
  | 'border'
  | 'blending'
  | 'effects'
  | 'presets'
  | 'editShape'
  | 'editText'
  | 'crop'
  | 'camera'
  | 'sound'
  | 'beats'
  | 'playback'
  | 'speed'
  | 'masks'
  | 'parent'
  | 'animations'
  | 'layer';

export type SectionDef = { id: SectionId; title: string; icon: string };

export const SECTIONS: Record<SectionId, SectionDef> = {
  transform: { id: 'transform', title: 'Move & Transform', icon: 'lucide:move' },
  fill: { id: 'fill', title: 'Colour & Fill', icon: 'lucide:paint-bucket' },
  border: { id: 'border', title: 'Border & Shadow', icon: 'lucide:square-square' },
  blending: { id: 'blending', title: 'Blending & Opacity', icon: 'lucide:layers-2' },
  effects: { id: 'effects', title: 'Effects', icon: 'lucide:sparkles' },
  presets: { id: 'presets', title: 'Presets', icon: 'lucide:star' },
  editShape: { id: 'editShape', title: 'Edit Shape', icon: 'lucide:shapes' },
  editText: { id: 'editText', title: 'Edit Text', icon: 'lucide:type' },
  crop: { id: 'crop', title: 'Crop & Fit', icon: 'lucide:crop' },
  camera: { id: 'camera', title: 'Camera', icon: 'lucide:aperture' },
  sound: { id: 'sound', title: 'Volume & Fades', icon: 'lucide:volume-2' },
  beats: { id: 'beats', title: 'Beats', icon: 'lucide:flag' },
  playback: { id: 'playback', title: 'Playback', icon: 'lucide:rewind' },
  speed: { id: 'speed', title: 'Speed', icon: 'lucide:gauge' },
  masks: { id: 'masks', title: 'Masks', icon: 'lucide:venetian-mask' },
  parent: { id: 'parent', title: 'Parent', icon: 'lucide:link-2' },
  animations: { id: 'animations', title: 'Animations', icon: 'lucide:square-play' },
  layer: { id: 'layer', title: 'Layer', icon: 'lucide:sliders-horizontal' },
};
export const SECTION_IDS = Object.keys(SECTIONS) as SectionId[];

export type DockSlot =
  | { kind: 'section'; id: SectionId }
  /** Opens the group instead of a section. */
  | { kind: 'openGroup'; title: string; icon: string }
  /** Keeps its place but can't be used for this kind of layer; a tap says why. */
  | { kind: 'off'; id: SectionId; reason: string };
export type DockPage = DockSlot[][];

const on = (id: SectionId): DockSlot => ({ kind: 'section', id });
const off = (id: SectionId, reason: string): DockSlot => ({ kind: 'off', id, reason });

const NO_PICTURE = 'This layer has no picture of its own';
const SOUND_ONLY = 'Sound has no picture to change';
const EDIT_GROUP: DockSlot = { kind: 'openGroup', title: 'Edit Group', icon: 'lucide:folder-open' };

const LOOK: DockSlot[] = [on('fill'), on('border'), on('blending')];
const visual = (edit: DockSlot): DockSlot[] => [on('transform'), edit, on('presets'), on('effects')];
const MORE: DockPage = [[on('animations'), on('masks'), on('parent'), on('layer')]];

/** The rows under the speed / split / mute row, page by page. */
export const DOCK: Record<LayerType, DockPage[]> = {
  shape: [[LOOK, visual(on('editShape'))], MORE],
  text: [[LOOK, visual(on('editText'))], MORE],
  image: [[LOOK, visual(on('crop'))], MORE],
  video: [
    [LOOK, visual(on('crop'))],
    [
      [on('sound'), on('playback'), on('beats')],
      [on('animations'), on('masks'), on('parent'), on('layer')],
    ],
  ],
  group: [[LOOK, visual(EDIT_GROUP)], MORE],
  adjustment: [
    [
      [on('fill'), off('border', NO_PICTURE), on('blending')],
      [on('transform'), on('masks'), on('presets'), on('effects')],
    ],
    [[on('parent'), on('layer')]],
  ],
  null: [
    [
      [off('fill', NO_PICTURE), off('border', NO_PICTURE), off('blending', NO_PICTURE)],
      [on('transform'), on('parent'), on('layer'), off('effects', NO_PICTURE)],
    ],
  ],
  camera: [
    [
      [off('fill', NO_PICTURE), off('border', NO_PICTURE), off('blending', NO_PICTURE)],
      [on('transform'), on('camera'), on('parent'), on('layer')],
    ],
  ],
  audio: [
    [
      [on('sound'), on('beats'), on('playback')],
      [off('transform', SOUND_ONLY), on('layer'), off('presets', SOUND_ONLY), off('effects', SOUND_ONLY)],
    ],
  ],
};

/** Speed is in the first row of every dock, dimmed where nothing plays. */
export const hasSpeed = (type: LayerType): boolean => type === 'video' || type === 'audio';

export function sectionsOf(type: LayerType): SectionId[] {
  const ids = DOCK[type].flat(2).flatMap((slot) => (slot.kind === 'section' ? [slot.id] : []));
  return hasSpeed(type) ? ['speed', ...ids] : ids;
}

export function hasSection(layer: Pick<Layer, 'type'>, id: SectionId): boolean {
  return sectionsOf(layer.type).includes(id);
}
