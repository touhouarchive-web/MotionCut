import { memo } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { useHistoryStore } from '@/engine/historyStore';
import { layerKeyframeTimes } from '@/engine/propertyPath';
import { compDuration } from '@/engine/selectors';
import { useEditorStore } from '@/engine/useEditorStore';
import { usePlayback } from '@/media/PlaybackProvider';
import { haptics, Icon, tokens, usePlayheadValue, useTheme } from '@/ui';

import { getComp, getLayer, getProject } from '../common/project';
import { RepeatButton } from '../common/RepeatButton';
import { useAlightUi } from '../state/alightUi';
import { jumpLabel, nextTarget, previousTarget, type JumpInput } from './jumpTargets';

/** Read when needed, so the row never subscribes to the project. */
function jumpInput(time: number): JumpInput {
  const comp = getComp();
  const selected = useEditorStore.getState().selectedLayerIds;
  const layer = selected.length === 1 ? getLayer(selected[0]) : null;
  return {
    time,
    fps: getProject()?.fps ?? 30,
    end: comp ? compDuration(comp) : 0,
    layer: layer && { start: layer.start, duration: layer.duration, keyframeTimes: layerKeyframeTimes(layer) },
  };
}

/** Undo, redo, jump back, play, jump on, copy menu, view options: seven even places under the canvas. */
export const Transport = memo(function Transport({ height }: { height: number }) {
  const theme = useTheme();
  const { playing, toggle, seek, stepFrames, getTime, pause } = usePlayback();
  const canUndo = useHistoryStore((s) => s.canUndo);
  const canRedo = useHistoryStore((s) => s.canRedo);
  const undo = useHistoryStore((s) => s.undo);
  const redo = useHistoryStore((s) => s.redo);
  const menu = useAlightUi((s) => s.menu);
  const setMenu = useAlightUi((s) => s.setMenu);
  const back = usePlayheadValue((t) => previousTarget(jumpInput(t))?.kind ?? null, 4);
  const forward = usePlayheadValue((t) => nextTarget(jumpInput(t))?.kind ?? null, 4);

  const jump = (direction: 'previous' | 'next') => {
    const target = (direction === 'previous' ? previousTarget : nextTarget)(jumpInput(getTime()));
    if (!target) return;
    pause();
    seek(target.time);
    if (target.kind === 'keyframe') haptics.tick();
  };

  return (
    <View style={[styles.row, { height, backgroundColor: theme.surface }]} testID="alight-transport">
      <Place icon="lucide:undo-2" onPress={undo} disabled={!canUndo} label="Undo" testID="alight-undo" />
      <Place icon="lucide:redo-2" onPress={redo} disabled={!canRedo} label="Redo" testID="alight-redo" />
      <RepeatButton
        icon="lucide:arrow-left-to-line"
        onPress={() => jump('previous')}
        onHold={() => stepFrames(-1)}
        dim={!back}
        accessibilityLabel={jumpLabel('previous', back)}
        accessibilityHint="Hold to step back frame by frame"
        testID="alight-jump-back"
      />
      <Place icon={playing ? 'pause' : 'play'} size={28} onPress={toggle} label={playing ? 'Pause' : 'Play'} testID="alight-play" />
      <RepeatButton
        icon="lucide:arrow-right-to-line"
        onPress={() => jump('next')}
        onHold={() => stepFrames(1)}
        dim={!forward}
        accessibilityLabel={jumpLabel('next', forward)}
        accessibilityHint="Hold to step on frame by frame"
        testID="alight-jump-forward"
      />
      <Place icon="lucide:copy-plus" active={menu === 'copy'} onPress={() => setMenu(menu === 'copy' ? null : 'copy')} label="Copy and paste" testID="alight-copy-menu" />
      <Place icon="lucide:fullscreen" active={menu === 'view'} onPress={() => setMenu(menu === 'view' ? null : 'view')} label="View options" arrow testID="alight-view-menu" />
    </View>
  );
});

type PlaceProps = {
  icon: string;
  onPress: () => void;
  label: string;
  size?: number;
  disabled?: boolean;
  active?: boolean;
  /** A small mark above: this one opens upwards. */
  arrow?: boolean;
  testID: string;
};

function Place({ icon, onPress, label, size = 24, disabled = false, active = false, arrow = false, testID }: PlaceProps) {
  const theme = useTheme();
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled, selected: active }}
      testID={testID}
      style={({ pressed }) => [styles.place, pressed && styles.pressed]}
    >
      {arrow ? <View style={[styles.arrow, { borderBottomColor: theme.text }]} /> : null}
      <Icon name={icon} size={size} color={disabled ? '#4C5063' : active ? theme.accent : theme.text} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
  place: { flex: 1, height: tokens.hit, alignItems: 'center', justifyContent: 'center' },
  pressed: { opacity: 0.5 },
  arrow: {
    position: 'absolute',
    top: 1,
    width: 0,
    height: 0,
    borderLeftWidth: 3,
    borderRightWidth: 3,
    borderBottomWidth: 4,
    borderLeftColor: 'transparent',
    borderRightColor: 'transparent',
  },
});
