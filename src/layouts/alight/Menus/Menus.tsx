import { memo } from 'react';

import type { ID, Layer, PropertyPath } from '@/engine/types';
import { useEditorStore } from '@/engine/useEditorStore';
import { useProjectStore } from '@/engine/useProjectStore';
import { usePlayback } from '@/media/PlaybackProvider';
import type { Playback } from '@/media/types';
import { useSegmentEasing } from '@/ui';

import * as act from '../common/actions';
import { visibleTimes } from '../common/keyframes';
import { COLOR_TAGS, untagged } from '../common/layerInfo';
import { getLayer, useLayer, useSelectedIds } from '../common/project';
import { ALL_PARTS, partsOf, STYLE_PARTS } from '../presets/stylePresets';
import { RAIL_WIDTH } from '../screen';
import { type RailTarget, useAlightUi } from '../state/alightUi';
import { type MenuItem, Popover } from './Popover';

type Props = {
  /** Top of the timeline zone and of the transport, measured from the top and the bottom of the screen. */
  timelineTop: number;
  transportBottom: number;
  bottomInset: number;
  timelineHeight: number;
  canvasHeight: number;
  panelHeight: number;
};

/** Every popover of this skin; `menu` in the view state says which one is open. */
export const Menus = memo(function Menus({ timelineTop, transportBottom, bottomInset, timelineHeight, canvasHeight, panelHeight }: Props) {
  const menu = useAlightUi((s) => s.menu);
  const setMenu = useAlightUi((s) => s.setMenu);
  const rail = useAlightUi((s) => s.rail);
  const ids = useSelectedIds();
  const playback = usePlayback();
  const clipboard = useEditorStore((s) => s.clipboard);
  const close = () => setMenu(null);
  const single = useLayer(ids.length === 1 ? ids[0]! : null);
  return (
    <>
      <Popover
        visible={menu === 'layer' && ids.length > 0}
        onClose={close}
        items={menu === 'layer' ? layerItems(ids, single, clipboard, playback) : NO_ITEMS}
        side="right"
        top={timelineTop - 6}
        maxHeight={timelineHeight + 6}
        testID="alight-layer-menu"
      />
      <Popover
        visible={menu === 'copy'}
        onClose={close}
        items={menu === 'copy' ? copyItems(ids, clipboard, playback) : NO_ITEMS}
        side="right"
        inset={8}
        bottom={transportBottom}
        maxHeight={canvasHeight}
        testID="alight-copy-popover"
      />
      <ViewMenu visible={menu === 'view'} onClose={close} bottom={transportBottom} maxHeight={canvasHeight} />
      {menu === 'rail' && rail && single ? (
        <RailMenu layer={single} rail={rail} onClose={close} bottom={bottomInset} maxHeight={panelHeight + 86} />
      ) : null}
    </>
  );
});

const NO_ITEMS: MenuItem[] = [];
const many = (n: number) => (n === 1 ? '1 layer' : `${n} layers`);

function layerItems(ids: ID[], layer: Layer | null, clipboard: Layer[], playback: Playback): MenuItem[] {
  const { openSection } = useAlightUi.getState();
  const [source] = clipboard;
  const offered = source ? partsOf(source) : [];
  const items: MenuItem[] = [
    { id: 'clear', label: 'Clear selection', icon: 'lucide:list-x', onPress: () => useEditorStore.getState().select(null) },
    { id: 'duplicate', label: `Duplicate ${many(ids.length)}`, icon: 'lucide:copy-plus', onPress: () => act.duplicate(ids) },
    {
      id: 'savePreset',
      label: 'Save preset',
      icon: 'lucide:star',
      disabled: !layer || partsOf(layer).length === 0,
      onPress: () => layer && void act.saveAsPreset(layer.id),
    },
    { id: 'copy', label: `Copy ${many(ids.length)}`, hint: 'Including the style', icon: 'lucide:copy', onPress: () => act.copy(ids) },
    {
      id: 'paste',
      label: clipboard.length === 0 ? 'Paste' : `Paste ${many(clipboard.length)}`,
      icon: 'lucide:clipboard-paste',
      disabled: clipboard.length === 0,
      onPress: () => void act.paste(playback.getTime()),
    },
    {
      id: 'pasteStyle',
      label: 'Paste style',
      icon: 'lucide:paintbrush',
      disabled: offered.length === 0,
      items: [
        { id: 'style-all', label: 'Everything', icon: 'lucide:paintbrush', onPress: () => act.pasteStyle(ids, ALL_PARTS) },
        ...STYLE_PARTS.map((part) => ({
          id: `style-${part.id}`,
          label: part.label,
          icon: part.icon,
          disabled: !offered.includes(part.id),
          onPress: () => act.pasteStyle(ids, [part.id]),
        })),
      ],
    },
  ];
  if (layer?.type === 'group') {
    items.push(
      { id: 'openGroup', label: 'Open group', icon: 'lucide:folder-open', onPress: () => act.openGroup(layer.id) },
      { id: 'ungroup', label: 'Ungroup', icon: 'lucide:ungroup', onPress: () => act.ungroup(layer.id) },
    );
  }
  items.push(
    { id: 'group', label: 'Group', icon: 'lucide:group', onPress: () => act.group(ids, false) },
    {
      id: 'groupMask',
      label: 'Group & mask',
      hint: ids.length < 2 ? 'Pick two or more layers first' : 'The front layer cuts out the others',
      icon: 'lucide:combine',
      disabled: ids.length < 2,
      onPress: () => act.group(ids, true),
    },
    { id: 'precompose', label: 'Pre-compose', icon: 'lucide:package', onPress: () => act.precompose(ids) },
  );
  if (!layer) return items;
  if (layer.type !== 'audio') items.push({ id: 'parent', label: 'Parent', icon: 'lucide:link-2', onPress: () => openSection('parent') });
  const storyline = act.storylineState(layer);
  if (storyline !== 'none') {
    items.push({
      id: 'storyline',
      label: storyline === 'on' ? 'Leave main storyline' : 'Join main storyline',
      icon: 'lucide:magnet',
      onPress: () => act.toggleStoryline(layer.id),
    });
  }
  if (layer.type === 'video') items.push({ id: 'extract', label: 'Extract audio', icon: 'lucide:audio-lines', onPress: () => act.detachAudio(layer.id) });
  const locked = act.isLocked(layer);
  items.push(
    { id: 'forward', label: 'Bring forward', icon: 'lucide:arrow-up', onPress: () => act.nudge(layer.id, 'up') },
    { id: 'backward', label: 'Send backward', icon: 'lucide:arrow-down', onPress: () => act.nudge(layer.id, 'down') },
    { id: 'lock', label: locked ? 'Unlock' : 'Lock', icon: locked ? 'lucide:lock-open' : 'lucide:lock', onPress: () => act.toggleLocked(layer.id) },
    {
      id: 'tag',
      label: 'Colour tag',
      icon: 'lucide:tag',
      items: [{ value: untagged(layer), label: 'None' }, ...COLOR_TAGS].map((tag) => ({
        id: `tag-${tag.label}`,
        label: tag.label,
        icon: 'lucide:tag',
        iconColor: tag.label === 'None' ? undefined : tag.value,
        checked: getLayer(layer.id)?.colorTag.toUpperCase() === tag.value.toUpperCase(),
        onPress: () => useProjectStore.getState().updateLayer(layer.id, { colorTag: tag.value }),
      })),
    },
  );
  return items;
}

function copyItems(ids: ID[], clipboard: Layer[], playback: Playback): MenuItem[] {
  const none = ids.length === 0;
  return [
    { id: 'duplicate', label: 'Duplicate', hint: none ? 'Pick a layer first' : undefined, icon: 'lucide:copy-plus', disabled: none, onPress: () => act.duplicate(ids) },
    { id: 'copy', label: 'Copy', icon: 'lucide:copy', disabled: none, onPress: () => act.copy(ids) },
    { id: 'cut', label: 'Cut', icon: 'lucide:scissors', disabled: none, onPress: () => act.cut(ids) },
    {
      id: 'paste',
      label: clipboard.length > 0 ? `Paste ${many(clipboard.length)}` : 'Paste',
      hint: clipboard.length > 0 ? 'At the playhead' : 'Nothing copied yet',
      icon: 'lucide:clipboard-paste',
      disabled: clipboard.length === 0,
      onPress: () => void act.paste(playback.getTime()),
    },
  ];
}

function ViewMenu({ visible, onClose, bottom, maxHeight }: { visible: boolean; onClose: () => void; bottom: number; maxHeight: number }) {
  const showGrid = useEditorStore((s) => s.showGrid);
  const showSafeMargins = useEditorStore((s) => s.showSafeMargins);
  const snapping = useEditorStore((s) => s.snapping);
  const toggle = useEditorStore((s) => s.toggle);
  const items: MenuItem[] = [
    { id: 'fullscreen', label: 'Full screen', icon: 'lucide:maximize', onPress: () => toggle('fullscreen') },
    { id: 'grid', label: 'Grid', icon: 'lucide:grid-3x3', checked: showGrid, onPress: () => toggle('showGrid') },
    { id: 'safe', label: 'Safe margins', icon: 'lucide:square-dashed', checked: showSafeMargins, onPress: () => toggle('showSafeMargins') },
    { id: 'snap', label: 'Snapping', icon: 'lucide:magnet', checked: snapping, onPress: () => toggle('snapping') },
  ];
  return <Popover visible={visible} onClose={onClose} items={items} side="right" inset={8} width={196} bottom={bottom} maxHeight={maxHeight} testID="alight-view-popover" />;
}

type RailMenuProps = { layer: Layer; rail: RailTarget; onClose: () => void; bottom: number; maxHeight: number };

/** "..." of the left rail: what can be done with the keyframes and the curve of the open section. */
function RailMenu({ layer, rail, onClose, bottom, maxHeight }: RailMenuProps) {
  const { getTime, seek } = usePlayback();
  const curve = useSegmentEasing(layer.id, rail.paths);
  const editingCurve = useAlightUi((s) => s.curve);
  const locked = act.isLocked(layer);
  const times = keyframeTimes(layer, rail.paths);
  const now = getTime();
  const before = [...times].reverse().find((t) => t < now - 0.004);
  const after = times.find((t) => t > now + 0.004);
  const curveItems: MenuItem[] = [
    { id: 'copyCurve', label: 'Copy curve', icon: 'lucide:copy', disabled: !curve.easing, onPress: curve.copy },
    { id: 'pasteCurve', label: 'Paste curve', icon: 'lucide:clipboard-paste', disabled: !curve.canPaste, onPress: curve.paste },
    { id: 'curveToAll', label: 'Use on every segment', icon: 'lucide:repeat', disabled: !curve.canApplyToAll, onPress: curve.applyToAll },
    { id: 'typeCurve', label: 'Type the four values', icon: 'lucide:pencil', disabled: !curve.easing || locked, onPress: curve.typeValues },
  ];
  const keyframeItems: MenuItem[] = [
    {
      id: 'reset',
      label: `Reset ${rail.title.toLowerCase()}`,
      icon: 'lucide:rotate-ccw',
      disabled: locked || rail.reset === null,
      onPress: () => {
        if (rail.reset === null) return;
        // The pivot goes back to the middle, the picture stays.
        if ('transform.anchorX' in rail.reset) act.moveAnchor(layer.id, 0, 0, getTime());
        else useProjectStore.getState().setProperties(layer.id, rail.reset, getTime());
      },
    },
    { id: 'previousKey', label: 'Previous keyframe', icon: 'lucide:skip-back', disabled: before === undefined, onPress: () => before !== undefined && seek(before) },
    { id: 'nextKey', label: 'Next keyframe', icon: 'lucide:skip-forward', disabled: after === undefined, onPress: () => after !== undefined && seek(after) },
    {
      id: 'clearKeys',
      label: 'Remove all keyframes',
      hint: rail.title,
      icon: 'lucide:trash-2',
      destructive: true,
      disabled: locked || times.length === 0,
      onPress: () => useProjectStore.getState().clearKeyframes(layer.id, rail.paths),
    },
  ];
  return (
    <Popover
      visible
      onClose={onClose}
      items={editingCurve ? curveItems : [...keyframeItems, ...curveItems.slice(0, 2)]}
      side="left"
      inset={RAIL_WIDTH + 4}
      bottom={bottom + 6}
      maxHeight={maxHeight}
      testID="alight-rail-popover"
    />
  );
}

/** Composition times of the keyframes of these properties that lie inside the layer. */
function keyframeTimes(layer: Layer, paths: PropertyPath[]): number[] {
  const times = new Set(paths.flatMap((path) => visibleTimes(layer, path)));
  return [...times].map((t) => layer.start + t).sort((a, b) => a - b);
}
