import { memo, type ComponentType } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Animated, { SlideInDown, SlideOutDown } from 'react-native-reanimated';

import { useEditorStore } from '@/engine/useEditorStore';
import { useProjectStore } from '@/engine/useProjectStore';
import { usePlayback } from '@/media/PlaybackProvider';
import { ErrorBoundary, haptics, Icon, toast, Txt, useBackHandler, useTheme } from '@/ui';

import { useGuarded } from '../common/useGuarded';
import { type AddTab, useAlightUi } from '../state/alightUi';
import { AudioTab } from './AudioTab';
import { MediaTab } from './MediaTab';
import { ObjectTab } from './ObjectTab';
import { ShapeTab } from './ShapeTab';

const TABS: { id: AddTab; label: string; icon: string }[] = [
  { id: 'shape', label: 'Shape', icon: 'lucide:shapes' },
  { id: 'media', label: 'Media', icon: 'lucide:images' },
  { id: 'audio', label: 'Audio', icon: 'lucide:music' },
  { id: 'object', label: 'Object / Element', icon: 'lucide:box' },
];
export type TabProps = { width: number; height: number };
const CONTENT: Record<AddTab, ComponentType<TabProps>> = { shape: ShapeTab, media: MediaTab, audio: AudioTab, object: ObjectTab };

const BAND = '#2B2E3D';
const RADIUS = 13;

type Props = { width: number; height: number; bottomInset: number };

/** Opened by the round + button. It leaves the canvas, the transport and the ticks visible. */
export const AddDrawer = memo(function AddDrawer(props: Props) {
  const open = useAlightUi((s) => s.addOpen);
  if (!open) return null;
  return (
    <Animated.View
      style={[styles.root, { height: props.height + props.bottomInset }]}
      entering={SlideInDown.duration(180)}
      exiting={SlideOutDown.duration(150)}
      testID="alight-add-drawer"
    >
      <ErrorBoundary name="Add">
        <Drawer {...props} />
      </ErrorBoundary>
    </Animated.View>
  );
});

function Drawer({ width, height, bottomInset }: Props) {
  const theme = useTheme();
  const tab = useAlightUi((s) => s.addTab);
  const setTab = useAlightUi((s) => s.setAddTab);
  const close = useAlightUi((s) => s.closeAdd);
  useBackHandler(true, close);
  const rail = Math.round(width * 0.148);
  const head = Math.round(Math.min(60, height * 0.232));
  const Content = CONTENT[tab];
  return (
    <View style={[styles.sheet, { backgroundColor: theme.surface2 }]}>
      <View style={[styles.fill, { paddingBottom: bottomInset }]}>
        <View style={[styles.tabs, { height: head }]} accessibilityRole="tablist">
          {TABS.map((item) => {
            const active = item.id === tab;
            const color = active ? theme.accent : theme.text;
            return (
              <Pressable
                key={item.id}
                onPress={() => setTab(item.id)}
                style={[styles.tab, item.id === 'object' && styles.wideTab]}
                accessibilityRole="tab"
                accessibilityState={{ selected: active }}
                testID={`alight-add-${item.id}`}
              >
                <Icon name={item.icon} size={23} color={color} />
                <Txt size="xs" weight="semibold" align="center" numberOfLines={1} color={color}>
                  {item.label}
                </Txt>
              </Pressable>
            );
          })}
          <View style={styles.rule} />
        </View>
        <View style={styles.fill}>
          <Content key={tab} width={width - rail} height={height - head} />
        </View>
      </View>
      <SideRail width={rail} bottomInset={bottomInset} onClose={close} />
    </View>
  );
}

/** Always there: draw by hand, draw with points, write, close. */
function SideRail({ width, bottomInset, onClose }: { width: number; bottomInset: number; onClose: () => void }) {
  const { getTime } = usePlayback();
  const openSection = useAlightUi((s) => s.openSection);
  const draw = (mode: 'freehand' | 'pen') => {
    useEditorStore.getState().select(null);
    useEditorStore.getState().setDrawMode(mode);
    onClose();
  };
  const write = useGuarded(() => {
    const id = useProjectStore.getState().addTextLayer(undefined, { start: getTime() });
    if (!id) {
      toast('The text could not be added here', { kind: 'error' });
      return;
    }
    haptics.tick();
    openSection('editText');
  });
  return (
    <View style={[styles.rail, { width, paddingBottom: bottomInset + 4 }]}>
      <RailButton icon="lucide:pencil-line" label="Freehand" hint="Draw on the canvas with a finger" onPress={() => draw('freehand')} testID="alight-shape-freehand" />
      <RailButton icon="lucide:pen-tool" label="Vector" hint="Place points on the canvas" onPress={() => draw('pen')} testID="alight-shape-pen" />
      <RailButton icon="lucide:type" label="Text" hint="Adds a text layer" onPress={write.run} testID="alight-object-text" />
      <RailButton icon="lucide:x" onPress={onClose} testID="alight-add-close" />
    </View>
  );
}

function RailButton({ icon, label, hint, onPress, testID }: { icon: string; label?: string; hint?: string; onPress: () => void; testID: string }) {
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [styles.railButton, pressed && styles.pressed]}
      accessibilityRole="button"
      accessibilityLabel={label ?? 'Close'}
      accessibilityHint={hint}
      testID={testID}
    >
      <Icon name={icon} size={23} color="#FFFFFF" />
      {label ? (
        <Txt size="xs" weight="semibold" align="center" numberOfLines={1}>
          {label}
        </Txt>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { position: 'absolute', left: 0, right: 0, bottom: 0, zIndex: 10 },
  sheet: { flex: 1, flexDirection: 'row', borderTopLeftRadius: RADIUS, borderTopRightRadius: RADIUS, overflow: 'hidden' },
  fill: { flex: 1, minWidth: 0 },
  tabs: { flexDirection: 'row', backgroundColor: BAND },
  wideTab: { flex: 1.55 },
  tab: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 4 },
  rule: { position: 'absolute', right: 0, top: 6, bottom: 6, width: 1, backgroundColor: '#171923' },
  rail: { backgroundColor: BAND, paddingTop: 4 },
  railButton: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 4 },
  pressed: { opacity: 0.55 },
});
