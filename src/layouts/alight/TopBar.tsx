import { memo, type ReactNode, useCallback, useRef } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { LayoutSwitcher } from '@/app/LayoutSwitcher';
import { useEditorStore } from '@/engine/useEditorStore';
import { useProjectStore } from '@/engine/useProjectStore';
import { IconButton, tokens, Txt, useTheme } from '@/ui';

import { remove, rename, renameProject } from './common/actions';
import { layerTitle } from './common/layerInfo';
import { getStackIds, useActiveComp, useLayer, useSelectedIds } from './common/project';
import { useGuarded } from './common/useGuarded';
import { SECTIONS } from './Dock/sections';
import type { ScreenState } from './screen';
import { useAlightUi } from './state/alightUi';

type Props = { state: ScreenState; height: number; width: number; onLeave: () => void; onExport: () => void };

/** Zone 1. It belongs to whatever is being worked on: the project, a layer, or one section of it. */
export const TopBar = memo(function TopBar({ state, height, width, onLeave, onExport }: Props) {
  if (state === 'section' || state === 'curve') return <SectionBar height={height} />;
  if (state === 'layer') return <LayerBar height={height} />;
  if (state === 'pick') return <PickBar height={height} />;
  return <ProjectBar height={height} width={width} onLeave={onLeave} onExport={onExport} />;
});

function Bar({ height, color, children }: { height: number; color: string; children: ReactNode }) {
  return <View style={[styles.bar, { height, backgroundColor: color }]}>{children}</View>;
}

/** A name on a thin line, the way an editable field looks; a tap renames. */
function Name({ text, onPress, label, testID }: { text: string; onPress: () => void; label: string; testID: string }) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.name, pressed && styles.pressed]} accessibilityRole="button" accessibilityLabel={label} testID={testID}>
      <View style={styles.underline}>
        <Txt size="lg" numberOfLines={1}>
          {text}
        </Txt>
      </View>
    </Pressable>
  );
}

/**
 * This bar appears where the layer's buttons were. The second tap of a hasty double tap on the bin
 * or the arrow must not open the settings or close the project.
 */
const SETTLE_MS = 400;
function useSettled(): (action: () => void) => () => void {
  const since = useRef(Date.now());
  return useCallback((action) => () => {
    if (Date.now() - since.current > SETTLE_MS) action();
  }, []);
}

function ProjectBar({ height, width, onLeave, onExport }: Omit<Props, 'state'>) {
  const theme = useTheme();
  const comp = useActiveComp();
  const projectName = useProjectStore((s) => s.project?.name ?? '');
  const inGroup = useProjectStore((s) => s.project !== null && s.activeCompId !== null && s.activeCompId !== s.project.rootCompId);
  const settingsOpen = useAlightUi((s) => s.settingsOpen);
  const setSettingsOpen = useAlightUi((s) => s.setSettingsOpen);
  const leave = useGuarded(onLeave);
  const exporting = useGuarded(onExport, 800);
  const renameIt = useGuarded(renameProject);
  const settled = useSettled();
  return (
    <Bar height={height} color={theme.surface}>
      <IconButton
        icon={inGroup ? 'lucide:arrow-left' : 'lucide:log-out'}
        size={22}
        onPress={settled(leave.run)}
        style={inGroup ? undefined : styles.mirrored}
        accessibilityLabel={inGroup ? 'Leave this group' : 'Close project'}
        testID="alight-back"
      />
      {inGroup ? (
        <View style={styles.name} accessible accessibilityLabel={`Inside ${comp?.name || 'group'}, in ${projectName}`}>
          <Txt size="xs" dim numberOfLines={1}>
            {projectName}
          </Txt>
          <Txt size="md" weight="semibold" numberOfLines={1}>
            {comp?.name || 'Group'}
          </Txt>
        </View>
      ) : (
        <Name text={projectName} onPress={settled(renameIt.run)} label={`${projectName}. Rename the project`} testID="alight-title" />
      )}
      <LayoutSwitcher size={width < 480 ? 'compact' : 'regular'} />
      <IconButton icon="lucide:settings" size={22} onPress={settled(() => setSettingsOpen(!settingsOpen))} active={settingsOpen} accessibilityLabel="Project settings" testID="alight-settings" />
      <IconButton icon="lucide:square-arrow-out-up-right" size={21} onPress={settled(exporting.run)} accessibilityLabel="Export video" testID="alight-export" />
    </Bar>
  );
}

function LayerBar({ height }: { height: number }) {
  const theme = useTheme();
  const [id] = useSelectedIds();
  const layer = useLayer(id ?? null);
  const setMenu = useAlightUi((s) => s.setMenu);
  const menu = useAlightUi((s) => s.menu);
  const setPicking = useAlightUi((s) => s.setPicking);
  const renameIt = useGuarded(async () => {
    if (id) await rename(id);
  });
  if (!id || !layer) return <Bar height={height} color={theme.surface}>{null}</Bar>;
  const title = layerTitle(layer);
  return (
    <Bar height={height} color={theme.surface2}>
      <IconButton icon="lucide:arrow-left" size={24} onPress={() => useEditorStore.getState().select(null)} accessibilityLabel="Back to all layers" testID="alight-deselect" />
      <Name text={title} onPress={renameIt.run} label={`${title}. Rename the layer`} testID="alight-layer-name" />
      <LayoutSwitcher size="icon" />
      <IconButton icon="lucide:copy-check" size={22} onPress={() => setPicking(true)} accessibilityLabel="Select more layers" testID="alight-pick" />
      <IconButton icon="lucide:trash-2" size={22} onPress={() => remove([id])} accessibilityLabel="Delete layer" testID="alight-delete" />
      <IconButton icon="lucide:circle-ellipsis" size={25} active={menu === 'layer'} onPress={() => setMenu(menu === 'layer' ? null : 'layer')} accessibilityLabel="More for this layer" testID="alight-more" />
    </Bar>
  );
}

function SectionBar({ height }: { height: number }) {
  const theme = useTheme();
  const section = useAlightUi((s) => s.section);
  const curve = useAlightUi((s) => s.curve);
  const setCurve = useAlightUi((s) => s.setCurve);
  const closeSection = useAlightUi((s) => s.closeSection);
  return (
    <Bar height={height} color={theme.raised}>
      <IconButton
        icon="lucide:arrow-left"
        size={24}
        onPress={() => (curve ? setCurve(false) : closeSection())}
        accessibilityLabel={curve ? 'Back from the curve' : 'Back to the layer'}
        testID="alight-section-back"
      />
      <Txt size="lg" numberOfLines={1} style={styles.title}>
        {section ? SECTIONS[section].title : ''}
      </Txt>
      <LayoutSwitcher size="icon" />
    </Bar>
  );
}

function PickBar({ height }: { height: number }) {
  const theme = useTheme();
  const ids = useSelectedIds();
  const setMenu = useAlightUi((s) => s.setMenu);
  const menu = useAlightUi((s) => s.menu);
  const setPicking = useAlightUi((s) => s.setPicking);
  const all = getStackIds();
  const everything = all.length > 0 && ids.length === all.length;
  const stop = () => {
    setPicking(false);
    if (ids.length > 1) useEditorStore.getState().select(null);
  };
  return (
    <Bar height={height} color={theme.raised}>
      <IconButton icon="lucide:x" size={24} onPress={stop} accessibilityLabel="Stop picking layers" testID="alight-pick-stop" />
      <Txt size="lg" numberOfLines={1} style={styles.title}>
        {ids.length === 0 ? 'Tap layers to pick them' : ids.length === 1 ? '1 layer' : `${ids.length} layers`}
      </Txt>
      <LayoutSwitcher size="icon" />
      <IconButton
        icon={everything ? 'lucide:list-x' : 'lucide:list-checks'}
        size={22}
        onPress={() => useEditorStore.getState().selectMany(everything ? [] : all)}
        accessibilityLabel={everything ? 'Pick nothing' : 'Pick all layers'}
      />
      <IconButton icon="lucide:trash-2" size={22} disabled={ids.length === 0} onPress={() => remove(ids)} accessibilityLabel="Delete the picked layers" testID="alight-delete" />
      <IconButton icon="lucide:circle-ellipsis" size={25} disabled={ids.length === 0} active={menu === 'layer'} onPress={() => setMenu(menu === 'layer' ? null : 'layer')} accessibilityLabel="More for these layers" testID="alight-more" />
    </Bar>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 2 },
  mirrored: { transform: [{ scaleX: -1 }] },
  name: { flex: 1, minWidth: 0, minHeight: tokens.hit, justifyContent: 'center', paddingHorizontal: tokens.space.xs },
  underline: { borderBottomWidth: 1, borderBottomColor: '#0E1017', paddingBottom: 3 },
  title: { flex: 1, paddingLeft: tokens.space.xs },
  pressed: { opacity: 0.6 },
});
