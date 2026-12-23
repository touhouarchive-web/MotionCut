import { memo } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useShallow } from 'zustand/react/shallow';

import { useHistoryStore } from '@/engine/historyStore';
import { isLayerLocked } from '@/engine/selectors';
import type { Layer } from '@/engine/types';
import { useEditorStore } from '@/engine/useEditorStore';
import { useProjectStore } from '@/engine/useProjectStore';
import { usePlayback } from '@/media/PlaybackProvider';
import { haptics, Icon, IconButton, toast, Txt, usePlayheadValue } from '@/ui';

import { keyframedAt, toggleKeyframeAtPlayhead } from './Dock/keyframes';
import { look } from './look';
import { getComp, useFps, useSelectedLayer } from './state/hooks';

export const CONTROLS_HEIGHT = 48;

/** The bar at the foot of the canvas zone: full screen left, Play in the exact middle, the rest right. */
export const ControlBar = memo(function ControlBar() {
  const playback = usePlayback();
  const layer = useSelectedLayer();
  const { canUndo, canRedo } = useHistoryStore(useShallow((s) => ({ canUndo: s.canUndo, canRedo: s.canRedo })));

  const step = (action: 'undo' | 'redo') => {
    haptics.tick();
    useHistoryStore.getState()[action]();
  };

  return (
    <View style={styles.root}>
      <IconButton
        icon="lucide:maximize"
        size={19}
        color={look.glyph}
        onPress={() => {
          if (!useEditorStore.getState().fullscreen) useEditorStore.getState().toggle('fullscreen');
        }}
        accessibilityLabel="Full screen"
        testID="fullscreen"
      />
      <View style={styles.right}>
        {layer ? <KeyframeKey layer={layer} /> : <MainTrackSwitch />}
        <IconButton icon="lucide:undo-2" size={19} color={look.glyph} disabled={!canUndo} onPress={() => step('undo')} accessibilityLabel="Undo" testID="undo" />
        <IconButton icon="lucide:redo-2" size={19} color={look.glyph} disabled={!canRedo} onPress={() => step('redo')} accessibilityLabel="Redo" testID="redo" />
      </View>
      <View style={styles.centre} pointerEvents="box-none">
        <IconButton
          icon={playback.playing ? 'lucide:pause' : 'lucide:play'}
          size={22}
          color={look.glyph}
          onPress={playback.toggle}
          accessibilityLabel={playback.playing ? 'Pause' : 'Play'}
          testID="play"
        />
      </View>
    </View>
  );
});

/** While on, clips on the main track close up and what lies over them moves along. */
function MainTrackSwitch() {
  const on = useProjectStore((s) => s.project?.magnetic ?? false);
  return (
    <Pressable
      testID="magnet"
      accessibilityRole="switch"
      accessibilityLabel="Magnetic main track"
      accessibilityState={{ checked: on }}
      onPress={() => {
        haptics.tick();
        useProjectStore.getState().setMagnetic(!on);
        toast(on ? 'Main track magnet off' : 'Main track magnet on');
      }}
      style={({ pressed }) => [styles.magnet, pressed && styles.pressed]}
    >
      <Icon name="lucide:magnet" size={19} color={look.glyph} />
      <Txt weight="bold" color={look.glyph} style={styles.state}>
        {on ? 'ON' : 'OFF'}
      </Txt>
    </Pressable>
  );
}

/** Takes the switch's place while a clip is selected: records or removes the keyframe under the playhead. */
function KeyframeKey({ layer }: { layer: Layer }) {
  const playback = usePlayback();
  const fps = useFps();
  const comp = getComp();
  const here = usePlayheadValue((time) => keyframedAt(layer, time - layer.start, fps).length > 0);
  return (
    <IconButton
      icon={here ? 'lucide:diamond-minus' : 'lucide:diamond-plus'}
      size={21}
      color={look.glyph}
      disabled={comp ? isLayerLocked(comp, layer) : true}
      onPress={() => {
        haptics.impact();
        if (toggleKeyframeAtPlayhead(layer.id, playback.getTime()) === 'outside') toast('Move the playhead over the clip first');
      }}
      accessibilityLabel={here ? 'Remove keyframe' : 'Add keyframe'}
      testID="keyframe"
    />
  );
}

const styles = StyleSheet.create({
  root: { height: CONTROLS_HEIGHT, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 4 },
  right: { flexDirection: 'row', alignItems: 'center' },
  centre: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
  magnet: { width: 44, height: 40, alignItems: 'center', justifyContent: 'center' },
  // Cuts into the corner of the icon.
  state: { position: 'absolute', right: 3, bottom: 7, paddingLeft: 2, fontSize: 9, lineHeight: 11, backgroundColor: look.canvas },
  pressed: { opacity: 0.55 },
});
