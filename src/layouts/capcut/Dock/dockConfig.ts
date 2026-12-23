import type { Layer, LayerType, TrackKind } from '@/engine/types';

/**
 * The bottom dock as data. A tool is declared once here; `LAYER_TOOLS` decides
 * which ones a selected layer offers, `panels/registry.tsx` maps every PanelId
 * to its component and `actions.ts` implements every ActionId.
 */

export type MenuId = 'audio' | 'text' | 'overlay';

export type PanelId =
  // Open with or without a selection
  | 'effects'
  | 'filters'
  | 'adjust'
  // Project
  | 'ratio'
  | 'background'
  | 'cover'
  | 'stickers'
  // Selected layer
  | 'speed'
  | 'volume'
  | 'animation'
  | 'mask'
  | 'chroma'
  | 'motionBlur'
  | 'graphs'
  | 'blend'
  | 'transform'
  | 'crop'
  | 'markers'
  | 'beats'
  | 'text'
  | 'shapeStyle'
  | 'camera'
  | 'link'
  | 'transition';

export type ActionId =
  | 'selectAtPlayhead'
  | 'addAudio'
  | 'extractFromVideo'
  | 'toggleClipAudio'
  | 'addText'
  | 'addTitle'
  | 'addSubtitle'
  | 'addCaption'
  | 'addOverlay'
  | 'drawFreehand'
  | 'drawPen'
  | 'addCamera'
  | 'addNull'
  | 'paste'
  | 'split'
  | 'keyframe'
  | 'reverse'
  | 'freeze'
  | 'extractAudio'
  | 'replace'
  | 'duplicate'
  | 'copy'
  | 'moveToOverlay'
  | 'moveToMain'
  | 'forward'
  | 'backward'
  | 'toggleVisible'
  | 'toggleLocked'
  | 'openGroup'
  | 'ungroup'
  | 'selectMore'
  | 'group'
  | 'groupMask'
  | 'editPath'
  | 'delete';

export type ToolRun =
  | { kind: 'menu'; menu: MenuId }
  /** `tab`: which tab of the panel to open on. */
  | { kind: 'panel'; panel: PanelId; tab?: string }
  | { kind: 'action'; action: ActionId };

/** What the dock knows about the selection when it renders a tool. */
export type ToolContext = {
  layer: Layer | null;
  trackKind: TrackKind | null;
  /** The selected layer or its track is locked. */
  locked: boolean;
  /** The selected layer or its track is hidden. */
  hidden: boolean;
  primaryMuted: boolean;
  /** Whether the current composition has a primary track (groups don't). */
  hasPrimary: boolean;
  /** A transform keyframe sits under the playhead. */
  keyframeHere: boolean;
  clipboardCount: number;
};

export type ToolSpec = {
  label: string;
  icon: string;
  run: ToolRun;
  /** Changes the project; unavailable while the layer is locked. Default true. */
  edits?: boolean;
  /** State-dependent caption and icon, for example "Mute" and "Unmute". */
  resolve?: (ctx: ToolContext) => { label?: string; icon?: string; active?: boolean };
  /** Leaves the tool out when it can't apply. */
  available?: (ctx: ToolContext) => boolean;
};

export type ResolvedTool = {
  id: ToolId;
  label: string;
  icon: string;
  run: ToolRun;
  active: boolean;
  disabled: boolean;
};

const panel = (id: PanelId, tab?: string): ToolRun => ({ kind: 'panel', panel: id, tab });
const menu = (id: MenuId): ToolRun => ({ kind: 'menu', menu: id });
const action = (id: ActionId): ToolRun => ({ kind: 'action', action: id });

/** Icons are thin Lucide outlines throughout, so that the bar has one line weight. */
const TOOL_TABLE = {
  // Root
  edit: { label: 'Edit', icon: 'lucide:scissors', run: action('selectAtPlayhead'), edits: false },
  audio: { label: 'Audio', icon: 'lucide:music-2', run: menu('audio'), edits: false },
  text: { label: 'Text', icon: 'lucide:type', run: menu('text'), edits: false },
  effects: { label: 'Effects', icon: 'lucide:star', run: panel('effects') },
  overlay: { label: 'Overlay', icon: 'lucide:picture-in-picture-2', run: menu('overlay'), edits: false },
  captions: { label: 'Captions', icon: 'lucide:captions', run: action('addCaption'), edits: false },
  filters: { label: 'Filters', icon: 'lucide:blend', run: panel('filters') },
  adjust: { label: 'Adjust', icon: 'lucide:sliders-horizontal', run: panel('adjust') },
  stickers: { label: 'Stickers', icon: 'lucide:sticker', run: panel('stickers'), edits: false },
  ratio: { label: 'Ratio', icon: 'lucide:ratio', run: panel('ratio'), edits: false },
  background: { label: 'Background', icon: 'lucide:paint-bucket', run: panel('background'), edits: false },

  // Audio menu
  extractFromVideo: { label: 'Extract', icon: 'lucide:folder-output', run: action('extractFromVideo'), edits: false },
  music: { label: 'Music', icon: 'lucide:disc-3', run: action('addAudio'), edits: false },
  clipAudio: {
    label: 'Mute clips',
    icon: 'lucide:volume-off',
    run: action('toggleClipAudio'),
    edits: false,
    available: (c) => c.hasPrimary,
    resolve: (c) => (c.primaryMuted ? { label: 'Unmute clips', icon: 'lucide:volume-2', active: true } : {}),
  },

  // Text menu
  addText: { label: 'Add text', icon: 'lucide:type-outline', run: action('addText'), edits: false },
  draw: { label: 'Draw', icon: 'lucide:pencil', run: action('drawFreehand'), edits: false },
  pen: { label: 'Pen', icon: 'lucide:pen-tool', run: action('drawPen'), edits: false },
  title: { label: 'Title', icon: 'lucide:heading-1', run: action('addTitle'), edits: false },
  subtitle: { label: 'Subtitle', icon: 'lucide:heading-2', run: action('addSubtitle'), edits: false },

  // Overlay menu
  addOverlay: { label: 'Add overlay', icon: 'lucide:image-plus', run: action('addOverlay'), edits: false },
  addCamera: { label: 'Camera', icon: 'lucide:camera', run: action('addCamera'), edits: false },
  addNull: { label: 'Null', icon: 'lucide:crosshair', run: action('addNull'), edits: false },
  paste: {
    label: 'Paste',
    icon: 'lucide:clipboard-paste',
    run: action('paste'),
    edits: false,
    available: (c) => c.clipboardCount > 0,
  },

  // Selected layer
  split: { label: 'Split', icon: 'lucide:square-split-horizontal', run: action('split') },
  volume: { label: 'Volume', icon: 'lucide:volume-2', run: panel('volume') },
  animation: { label: 'Animation', icon: 'lucide:square-play', run: panel('animation') },
  textAnimation: { label: 'Animation', icon: 'lucide:square-play', run: panel('text', 'animation') },
  delete: { label: 'Delete', icon: 'lucide:trash-2', run: action('delete') },
  speed: { label: 'Speed', icon: 'lucide:gauge', run: panel('speed') },
  beats: { label: 'Beats', icon: 'lucide:flag', run: panel('beats') },
  crop: { label: 'Crop', icon: 'lucide:crop', run: panel('crop') },
  duplicate: { label: 'Duplicate', icon: 'lucide:copy', run: action('duplicate'), edits: false },
  replace: { label: 'Replace', icon: 'lucide:repeat', run: action('replace') },
  moveToOverlay: {
    label: 'Overlay',
    icon: 'lucide:shuffle',
    run: action('moveToOverlay'),
    available: (c) => c.trackKind === 'primary',
  },
  moveToMain: {
    label: 'Main track',
    icon: 'lucide:shuffle',
    run: action('moveToMain'),
    available: (c) => c.trackKind === 'visual' && c.hasPrimary,
  },
  mask: { label: 'Mask', icon: 'lucide:venetian-mask', run: panel('mask') },
  chroma: { label: 'Chroma key', icon: 'lucide:pipette', run: panel('chroma') },
  opacity: { label: 'Opacity', icon: 'lucide:droplet', run: panel('blend') },
  motionBlur: { label: 'Motion blur', icon: 'lucide:wind', run: panel('motionBlur') },
  transform: { label: 'Transform', icon: 'lucide:move-3d', run: panel('transform') },
  graphs: { label: 'Graphs', icon: 'lucide:spline', run: panel('graphs') },
  keyframe: {
    label: 'Keyframe',
    icon: 'lucide:diamond-plus',
    run: action('keyframe'),
    resolve: (c) => (c.keyframeHere ? { label: 'Remove key', icon: 'lucide:diamond-minus', active: true } : {}),
  },
  extractAudio: { label: 'Extract audio', icon: 'lucide:audio-lines', run: action('extractAudio') },
  fade: { label: 'Fade', icon: 'lucide:signal', run: panel('volume') },
  freeze: { label: 'Freeze', icon: 'lucide:snowflake', run: action('freeze') },
  reverse: {
    label: 'Reverse',
    icon: 'lucide:rewind',
    run: action('reverse'),
    resolve: (c) => (c.layer && 'reversed' in c.layer && c.layer.reversed ? { active: true } : {}),
  },
  link: { label: 'Link', icon: 'lucide:link', run: panel('link') },
  markers: { label: 'Markers', icon: 'lucide:map-pin', run: panel('markers') },
  copy: { label: 'Copy', icon: 'lucide:clipboard-copy', run: action('copy'), edits: false },
  forward: {
    label: 'Forward',
    icon: 'lucide:bring-to-front',
    run: action('forward'),
    available: (c) => c.trackKind === 'visual',
  },
  backward: {
    label: 'Backward',
    icon: 'lucide:send-to-back',
    run: action('backward'),
    available: (c) => c.trackKind === 'visual',
  },
  textEdit: { label: 'Edit', icon: 'lucide:pen-line', run: panel('text', 'presets') },
  textStyle: { label: 'Style', icon: 'lucide:a-large-small', run: panel('text', 'style') },
  shapeStyle: { label: 'Style', icon: 'lucide:palette', run: panel('shapeStyle') },
  editPath: {
    label: 'Edit points',
    icon: 'lucide:waypoints',
    run: action('editPath'),
    available: (c) => c.layer?.type === 'shape' && c.layer.shape.kind === 'path',
  },
  camera: { label: 'Lens', icon: 'lucide:aperture', run: panel('camera') },
  openGroup: { label: 'Open', icon: 'lucide:folder-open', run: action('openGroup'), edits: false },
  ungroup: { label: 'Ungroup', icon: 'lucide:ungroup', run: action('ungroup') },
  selectMore: { label: 'Select more', icon: 'lucide:list-checks', run: action('selectMore'), edits: false },
  group: { label: 'Group', icon: 'lucide:group', run: action('group') },
  groupMask: { label: 'Mask group', icon: 'lucide:square-dashed', run: action('groupMask') },
  visible: {
    label: 'Hide',
    icon: 'lucide:eye-off',
    run: action('toggleVisible'),
    edits: false,
    resolve: (c) => (c.hidden ? { label: 'Show', icon: 'lucide:eye', active: true } : {}),
  },
  lock: {
    label: 'Lock',
    icon: 'lucide:lock',
    run: action('toggleLocked'),
    edits: false,
    resolve: (c) => (c.locked ? { label: 'Unlock', icon: 'lucide:lock-open', active: true } : {}),
  },
} satisfies Record<string, ToolSpec>;

export type ToolId = keyof typeof TOOL_TABLE;
export const TOOLS: Record<ToolId, ToolSpec> = TOOL_TABLE;
export const TOOL_IDS = Object.keys(TOOL_TABLE) as ToolId[];

/** Tools in dock order. A thin divider stands between two groups. */
export type ToolGroups = readonly (readonly ToolId[])[];

export const ROOT_TOOLS: ToolGroups = [
  [
    'edit', 'audio', 'text', 'effects', 'overlay', 'captions', 'filters', 'adjust', 'stickers', 'ratio', 'background',
  ],
];

export const MENUS: Record<MenuId, { title: string; tools: ToolGroups }> = {
  audio: { title: 'Audio', tools: [['extractFromVideo', 'music'], ['clipAudio']] },
  text: { title: 'Text', tools: [['addText', 'captions', 'stickers', 'draw', 'pen'], ['title', 'subtitle']] },
  overlay: { title: 'Overlay', tools: [['addOverlay', 'stickers', 'draw', 'paste'], ['addCamera', 'addNull']] },
};

/**
 * The order people know from the app this mode follows, first screen first.
 * What that app doesn't have, or keeps elsewhere, comes last.
 */
export const LAYER_TOOLS: Record<LayerType, ToolGroups> = {
  video: [
    [
      'split', 'volume', 'animation', 'effects', 'delete', 'speed', 'beats', 'crop', 'duplicate', 'replace',
      'moveToOverlay', 'moveToMain', 'adjust', 'filters',
    ],
    ['mask', 'chroma', 'opacity', 'motionBlur'],
    ['transform', 'graphs', 'keyframe'],
    ['extractAudio', 'fade'],
    ['freeze', 'reverse', 'link'],
    ['copy', 'markers', 'forward', 'backward', 'selectMore', 'group', 'visible', 'lock'],
  ],
  image: [
    [
      'split', 'animation', 'effects', 'delete', 'crop', 'duplicate', 'replace', 'moveToOverlay', 'moveToMain',
      'adjust', 'filters',
    ],
    ['mask', 'chroma', 'opacity', 'motionBlur'],
    ['transform', 'graphs', 'keyframe'],
    ['link', 'copy', 'markers', 'forward', 'backward', 'selectMore', 'group', 'visible', 'lock'],
  ],
  audio: [
    ['split', 'volume', 'fade', 'speed', 'beats', 'delete', 'duplicate', 'replace'],
    ['copy', 'markers', 'lock'],
  ],
  text: [
    ['split', 'textEdit', 'textStyle', 'textAnimation', 'delete', 'duplicate', 'effects'],
    ['mask', 'opacity', 'motionBlur'],
    ['transform', 'graphs', 'keyframe'],
    ['link', 'copy', 'markers', 'forward', 'backward', 'selectMore', 'group', 'visible', 'lock'],
  ],
  shape: [
    ['split', 'shapeStyle', 'editPath', 'animation', 'delete', 'duplicate', 'effects'],
    ['mask', 'opacity', 'motionBlur'],
    ['transform', 'graphs', 'keyframe'],
    ['link', 'copy', 'markers', 'forward', 'backward', 'selectMore', 'group', 'visible', 'lock'],
  ],
  // Grades everything below it, so its tools are the look ones plus where it applies.
  adjustment: [
    ['split', 'effects', 'filters', 'adjust', 'delete', 'duplicate'],
    ['mask', 'opacity'],
    ['copy', 'markers', 'forward', 'backward', 'visible', 'lock'],
  ],
  null: [['split', 'transform', 'graphs', 'keyframe', 'link', 'delete', 'duplicate'], ['markers', 'lock']],
  camera: [
    ['split', 'camera', 'graphs', 'keyframe', 'link', 'delete', 'duplicate'],
    ['markers', 'visible', 'lock'],
  ],
  group: [
    [
      'split', 'openGroup', 'animation', 'effects', 'delete', 'duplicate', 'ungroup', 'moveToOverlay', 'moveToMain',
      'adjust', 'filters',
    ],
    ['mask', 'opacity', 'motionBlur'],
    ['transform', 'graphs', 'keyframe'],
    ['link', 'copy', 'markers', 'forward', 'backward', 'visible', 'lock'],
  ],
};

/** Several layers selected at once. */
export const MULTI_TOOLS: ToolGroups = [['group', 'groupMask', 'duplicate', 'copy', 'delete']];

export const LAYER_TYPE_LABEL: Record<LayerType, string> = {
  video: 'Video',
  image: 'Photo',
  audio: 'Audio',
  text: 'Text',
  shape: 'Shape',
  adjustment: 'Adjustment',
  null: 'Null',
  camera: 'Camera',
  group: 'Group',
};

export const LAYER_TYPE_ICON: Record<LayerType, string> = {
  video: 'lucide:video',
  image: 'lucide:image',
  audio: 'lucide:music-2',
  text: 'lucide:type',
  shape: 'lucide:shapes',
  adjustment: 'lucide:sliders-horizontal',
  null: 'lucide:crosshair',
  camera: 'lucide:camera',
  group: 'lucide:folder',
};

/** Tools that stay usable on a locked layer, so that it can be unlocked and left. */
function isDisabled(spec: ToolSpec, ctx: ToolContext): boolean {
  return ctx.locked && spec.edits !== false;
}

export function resolveTool(id: ToolId, ctx: ToolContext): ResolvedTool | null {
  const spec = TOOLS[id];
  if (spec.available && !spec.available(ctx)) return null;
  const extra = spec.resolve?.(ctx) ?? {};
  return {
    id,
    label: extra.label ?? spec.label,
    icon: extra.icon ?? spec.icon,
    run: spec.run,
    active: extra.active ?? false,
    disabled: isDisabled(spec, ctx),
  };
}

/** Groups that end up empty are left out, and with them their divider. */
export function resolveTools(groups: ToolGroups, ctx: ToolContext): ResolvedTool[][] {
  return groups
    .map((ids) => ids.map((id) => resolveTool(id, ctx)).filter((t): t is ResolvedTool => t !== null))
    .filter((tools) => tools.length > 0);
}

/** Tools for one selected layer, in dock order. */
export function toolsForLayer(ctx: ToolContext & { layer: Layer }): ResolvedTool[][] {
  return resolveTools(LAYER_TOOLS[ctx.layer.type], ctx);
}

/** Panels that need no layer: they create what they need, or edit the project. */
export const PROJECT_PANELS: readonly PanelId[] = [
  'effects', 'filters', 'adjust', 'ratio', 'background', 'cover', 'stickers',
];

/** Whether an open panel still makes sense after the selection changed. */
export function panelFits(panelId: PanelId, layer: Layer | null): boolean {
  if (!layer) return PROJECT_PANELS.includes(panelId);
  // Reached from the cut between two clips, not from the dock.
  if (panelId === 'transition') return layer.type !== 'audio';
  if (panelId === 'ratio' || panelId === 'background' || panelId === 'cover' || panelId === 'stickers') return true;
  return LAYER_TOOLS[layer.type].flat().some((id) => {
    const { run } = TOOLS[id];
    return run.kind === 'panel' && run.panel === panelId;
  });
}
