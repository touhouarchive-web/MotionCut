import { describe, expect, it } from 'vitest';

import type { Layer, LayerType, TrackKind } from '@/engine/types';

import {
  LAYER_TOOLS, LAYER_TYPE_ICON, LAYER_TYPE_LABEL, MENUS, MULTI_TOOLS, panelFits, resolveTool, ROOT_TOOLS, TOOL_IDS,
  TOOLS, type ToolContext, type ToolId, toolsForLayer,
} from './dockConfig';
import { PANEL_INFO } from '../panels/panelInfo';

const TYPES: LayerType[] = ['video', 'image', 'audio', 'text', 'shape', 'adjustment', 'null', 'camera', 'group'];
const layerOf = (type: LayerType, patch: object = {}) =>
  ({ id: 'x', type, visible: true, locked: false, ...(type === 'shape' ? { shape: { kind: 'star' } } : {}), ...patch }) as Layer;
const context = (patch: Partial<ToolContext> = {}): ToolContext => ({
  layer: null, trackKind: null, locked: false, hidden: false, primaryMuted: false, hasPrimary: true, keyframeHere: false,
  clipboardCount: 0, ...patch,
});
const forLayer = (type: LayerType, trackKind: TrackKind = 'visual', patch: Partial<ToolContext> = {}) =>
  toolsForLayer({ ...context({ trackKind, ...patch }), layer: patch.layer ?? layerOf(type) }).flat();

describe('dock tools', () => {
  it('has the root bar in the familiar order', () => {
    expect(ROOT_TOOLS.flat().map((id) => TOOLS[id].label)).toEqual([
      'Edit', 'Audio', 'Text', 'Effects', 'Overlay', 'Captions', 'Filters', 'Adjust', 'Stickers', 'Ratio', 'Background',
    ]);
  });

  it('keeps the familiar order for a selected clip, with dividers between groups', () => {
    const clip = layerOf('video');
    const groups = toolsForLayer({ ...context({ trackKind: 'primary', layer: clip }), layer: clip });
    expect(groups.slice(0, 5).map((g) => g.map((t) => t.label))).toEqual([
      ['Split', 'Volume', 'Animation', 'Effects', 'Delete', 'Speed', 'Beats', 'Crop', 'Duplicate', 'Replace', 'Overlay', 'Adjust', 'Filters'],
      ['Mask', 'Chroma key', 'Opacity', 'Motion blur'],
      ['Transform', 'Graphs', 'Keyframe'],
      ['Extract audio', 'Fade'],
      ['Freeze', 'Reverse', 'Link'],
    ]);
  });

  it('draws every dock icon from the one thin set', () => {
    for (const id of TOOL_IDS) expect(TOOLS[id].icon, id).toMatch(/^lucide:/);
  });

  it.each(TYPES)('gives a %s layer a working menu', (type) => {
    const tools = forLayer(type, type === 'audio' ? 'audio' : 'visual');
    expect(tools.length).toBeGreaterThan(5);
    expect(tools.some((t) => t.id === 'delete')).toBe(true);
    expect(tools.some((t) => t.id === 'split')).toBe(true);
    expect(tools.some((t) => t.id === 'lock')).toBe(true);
    expect(new Set(tools.map((t) => t.id)).size).toBe(tools.length);
    expect(tools.every((t) => !t.disabled)).toBe(true);
    expect(LAYER_TYPE_LABEL[type]).toBeTruthy();
    expect(LAYER_TYPE_ICON[type]).toBeTruthy();
  });

  it('uses every declared tool somewhere', () => {
    const used = new Set<ToolId>([
      ...ROOT_TOOLS.flat(), ...Object.values(MENUS).flatMap((m) => m.tools.flat()), ...Object.values(LAYER_TOOLS).flat(2),
      ...MULTI_TOOLS.flat(),
    ]);
    expect(TOOL_IDS.filter((id) => !used.has(id))).toEqual([]);
  });

  // That every action exists is checked in actions.test.ts, where they also run.
  it('gives every panel and menu tool something to open', () => {
    for (const id of TOOL_IDS) {
      const { run } = TOOLS[id];
      if (run.kind === 'panel') expect(PANEL_INFO[run.panel].title, id).toBeTruthy();
      if (run.kind === 'menu') expect(MENUS[run.menu].tools.length, id).toBeGreaterThan(0);
    }
  });

  it('keeps captions short enough for a dock button', () => {
    for (const id of TOOL_IDS) expect(TOOLS[id].label.length, id).toBeLessThanOrEqual(14);
  });

  it('offers only the move that applies to the track', () => {
    const ids = (kind: TrackKind) => forLayer('video', kind).map((t) => t.id);
    expect(ids('primary')).toContain('moveToOverlay');
    expect(ids('primary')).not.toContain('moveToMain');
    expect(ids('visual')).toContain('moveToMain');
    expect(ids('visual')).not.toContain('moveToOverlay');
    expect(forLayer('video', 'visual', { hasPrimary: false }).map((t) => t.id)).not.toContain('moveToMain');
  });

  it('locks editing tools on a locked layer but leaves the way out', () => {
    const tools = forLayer('text', 'visual', { locked: true, layer: layerOf('text', { locked: true }) });
    const enabled = tools.filter((t) => !t.disabled).map((t) => t.id);
    expect(enabled).toContain('lock');
    expect(enabled).not.toContain('split');
    expect(enabled).not.toContain('delete');
    expect(tools.find((t) => t.id === 'lock')?.label).toBe('Unlock');
  });

  it('renames state-dependent tools', () => {
    expect(resolveTool('keyframe', context({ keyframeHere: true }))?.label).toBe('Remove key');
    expect(resolveTool('clipAudio', context({ primaryMuted: true }))?.label).toBe('Unmute clips');
    expect(resolveTool('visible', context({ hidden: true }))?.label).toBe('Show');
    expect(resolveTool('paste', context())).toBeNull();
    expect(resolveTool('editPath', context({ layer: layerOf('shape') }))).toBeNull();
    expect(resolveTool('editPath', context({ layer: layerOf('shape', { shape: { kind: 'path' } }) }))).not.toBeNull();
  });

  it('closes panels that do not apply to the new selection', () => {
    expect(panelFits('speed', layerOf('video'))).toBe(true);
    expect(panelFits('speed', layerOf('text'))).toBe(false);
    expect(panelFits('speed', null)).toBe(false);
    expect(panelFits('effects', null)).toBe(true);
    expect(panelFits('effects', layerOf('camera'))).toBe(false);
    expect(panelFits('ratio', layerOf('camera'))).toBe(true);
    expect(panelFits('transition', layerOf('audio'))).toBe(false);
  });
});
