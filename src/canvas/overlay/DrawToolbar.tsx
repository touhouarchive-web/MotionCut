import { memo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { scheduleOnUI } from 'react-native-worklets';

import { useEditorStore } from '@/engine/useEditorStore';
import { Button, IconButton, tokens, Txt, useTheme } from '@/ui';

import { sendPen } from './drawTool';
import { currentFrame } from './frame';
import { runPathCommand, type PathCommand, type PathStatus } from './gesture';
import type { Bridge, DrawMode, OverlayModel } from './model';
import { makeCtx } from './useOverlayModel';

function commandOnUI(m: OverlayModel, js: Bridge, command: PathCommand): void {
  'worklet';
  runPathCommand(makeCtx(m, js), command);
}

function finishPenOnUI(m: OverlayModel, js: Bridge): void {
  'worklet';
  const c = makeCtx(m, js);
  const f = currentFrame(m);
  const draft = m.draft.value;
  if (f !== null && draft !== null && !draft.sent) sendPen(c, f, draft);
}

const leave = () => useEditorStore.getState().setDrawMode(null);

type Props = {
  mode: DrawMode;
  /** A path mask's nodes are showing. */
  editsMaskPath: boolean;
  path: PathStatus;
  m: OverlayModel;
  js: Bridge;
};

/** Slim bar over the bottom of the canvas while drawing or editing nodes. */
export const DrawToolbar = memo(function DrawToolbar(props: Props) {
  const { mode, editsMaskPath, path } = props;
  if (mode === null && !(editsMaskPath && path.selected >= 0)) return null;
  // A new mode starts with fresh tool choices.
  return <Bar key={mode ?? 'mask'} {...props} />;
});

function Bar({ mode, path, m, js }: Props) {
  const theme = useTheme();
  // A mask that was begun with points in the other layout goes on with points.
  const [lasso, setLasso] = useState(() => useEditorStore.getState().unfinishedPath === null);

  const isMask = mode === 'maskPath';
  const byNodes = mode === 'pen' || (isMask && !lasso);
  const editing = mode === 'editPath' || mode === null;
  const run = (command: PathCommand) => scheduleOnUI(commandOnUI, m, js, command);
  const enough = path.count >= (isMask ? 3 : 2);
  const fewest = mode === 'editPath' ? 2 : 3;

  let hint = '';
  if (editing) hint = path.selected < 0 ? 'Tap the line to add a point' : '';
  else if (byNodes) hint = path.count === 0 ? 'Tap to add points, drag to bend' : '';
  else hint = isMask ? 'Draw around the part to keep' : 'Draw with one finger';

  return (
    <View style={styles.anchor} pointerEvents="box-none">
      {/* The background also keeps touches on the bar from reaching the canvas gesture. */}
      <View style={[styles.bar, { backgroundColor: theme.surface, borderColor: theme.line, borderRadius: theme.cardRadius }]}>
        {isMask ? (
          <IconButton
            icon={lasso ? 'vector-polyline' : 'lasso'}
            size={20}
            onPress={() => {
              setLasso(!lasso);
              m.lasso.value = !lasso;
              m.draft.value = null;
              m.node.value = -1;
              js.keepPath(null);
            }}
            accessibilityLabel={lasso ? 'Place points instead' : 'Draw freehand instead'}
            testID="canvas-draw-tool"
          />
        ) : null}
        {hint !== '' ? (
          <Txt size="sm" dim numberOfLines={1} style={styles.hint}>
            {hint}
          </Txt>
        ) : (
          <>
            <IconButton
              icon={path.smooth ? 'vector-polyline' : 'vector-bezier'}
              size={20}
              disabled={path.selected < 0}
              onPress={() => run('smooth')}
              accessibilityLabel={path.smooth ? 'Make this point a corner' : 'Make this point smooth'}
              testID="canvas-node-smooth"
            />
            <IconButton
              icon="trash-can-outline"
              size={20}
              disabled={path.selected < 0 || (editing && path.count <= fewest)}
              onPress={() => run('delete')}
              accessibilityLabel="Delete point"
              testID="canvas-node-delete"
            />
          </>
        )}
        {mode === 'pen' || isMask ? (
          <IconButton icon="close" size={20} onPress={leave} accessibilityLabel="Cancel drawing" testID="canvas-draw-cancel" />
        ) : null}
        {mode !== null && !(isMask && lasso) ? (
          <Button
            label="Done"
            size="sm"
            variant="primary"
            disabled={byNodes && !enough}
            onPress={() => (byNodes ? scheduleOnUI(finishPenOnUI, m, js) : leave())}
            testID="canvas-draw-done"
          />
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  anchor: { position: 'absolute', left: 0, right: 0, bottom: tokens.space.sm, alignItems: 'center' },
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 48,
    maxWidth: '96%',
    paddingHorizontal: tokens.space.sm,
    gap: tokens.space.xs,
    borderWidth: StyleSheet.hairlineWidth,
  },
  hint: { paddingHorizontal: tokens.space.sm, flexShrink: 1 },
});
