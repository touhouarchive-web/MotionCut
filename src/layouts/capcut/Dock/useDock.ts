import { useCallback, useLayoutEffect, useMemo, useRef } from 'react';

import { useEditorStore } from '@/engine/useEditorStore';
import { useProjectStore } from '@/engine/useProjectStore';
import { usePlayback } from '@/media/PlaybackProvider';
import { haptics, usePlayheadValue } from '@/ui';

import { useComp, useFps, useSelectedLayer } from '../state/hooks';
import { DOUBLE_TAP_MS, useCapCutUi } from '../state/capcutUi';
import { runAction } from './actions';
import {
  LAYER_TYPE_LABEL, MENUS, MULTI_TOOLS, type ResolvedTool, resolveTools, ROOT_TOOLS, type ToolContext, toolsForLayer,
} from './dockConfig';
import { keyframedAt } from './keyframes';

export type DockView = {
  /** Changes when the bar should slide to a new set of tools. */
  key: string;
  /** null on the root bar. `label` is for screen readers; the button shows only a chevron. */
  back: { label: string; onPress: () => void } | null;
  /** A divider goes between two groups. */
  groups: ResolvedTool[][];
};

/** What the bottom bar shows right now, and what its buttons do. */
export function useDock(): { view: DockView; press: (tool: ResolvedTool) => void; blocked: boolean } {
  const playback = usePlayback();
  const comp = useComp();
  const fps = useFps();
  const layer = useSelectedLayer();
  const selectedCount = useEditorStore((s) => s.selectedLayerIds.length);
  const clipboardCount = useEditorStore((s) => s.clipboard.length);
  const primaryMuted = useProjectStore((s) => s.project?.primaryMuted ?? false);
  const { menu, multi, busy } = useCapCutUi();
  const keyframeHere = usePlayheadValue((time) => layer !== null && keyframedAt(layer, time - layer.start, fps).length > 0);

  const track = layer ? (comp?.tracks.find((t) => t.id === layer.trackId) ?? null) : null;
  const locked = (layer?.locked ?? false) || (track?.locked ?? false);
  const hidden = (layer !== null && !layer.visible) || (track?.hidden ?? false);
  const hasPrimary = comp?.tracks.some((t) => t.kind === 'primary') ?? false;
  const trackKind = track?.kind ?? null;

  const view = useMemo<DockView>(() => {
    const context: ToolContext = {
      layer, trackKind, locked, hidden, primaryMuted, hasPrimary, keyframeHere, clipboardCount,
    };
    if (multi || selectedCount > 1) {
      return {
        key: 'multi',
        back: {
          label: `${selectedCount} selected`,
          onPress: () => {
            useCapCutUi.getState().setMulti(false);
            useEditorStore.getState().select(null);
          },
        },
        groups: resolveTools(MULTI_TOOLS, context).map((group) =>
          group.map((t) => ({ ...t, disabled: selectedCount < (t.id === 'groupMask' ? 2 : 1) })),
        ),
      };
    }
    if (layer) {
      return {
        key: `layer:${layer.type}`,
        back: { label: LAYER_TYPE_LABEL[layer.type], onPress: () => useEditorStore.getState().select(null) },
        groups: toolsForLayer({ ...context, layer }),
      };
    }
    if (menu) {
      return {
        key: `menu:${menu}`,
        back: { label: MENUS[menu].title, onPress: () => useCapCutUi.getState().openMenu(null) },
        groups: resolveTools(MENUS[menu].tools, context),
      };
    }
    return { key: 'root', back: null, groups: resolveTools(ROOT_TOOLS, context) };
  }, [layer, trackKind, locked, hidden, primaryMuted, hasPrimary, keyframeHere, clipboardCount, multi, selectedCount, menu]);

  // The second tap of a double tap lands on whatever tool has just slid under the finger.
  const changedAt = useRef(0);
  useLayoutEffect(() => {
    changedAt.current = Date.now();
  }, [view.key]);

  const press = useCallback(
    (tool: ResolvedTool) => {
      if (Date.now() - changedAt.current < DOUBLE_TAP_MS) return;
      haptics.tick();
      const ui = useCapCutUi.getState();
      if (tool.run.kind === 'menu') ui.openMenu(tool.run.menu);
      else if (tool.run.kind === 'panel') ui.openPanel(tool.run.panel, tool.run.tab);
      else runAction(tool.run.action, playback);
    },
    [playback],
  );
  return { view, press, blocked: busy !== null };
}
