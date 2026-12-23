import { memo, useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import { ScrollView } from 'react-native-gesture-handler';

import type { BezierTuple, ID } from '@/engine/types';
import { usePlayback } from '@/media/PlaybackProvider';

import { Button } from '../Button';
import { formatDuration } from '../format';
import { IconButton } from '../IconButton';
import { useLayerTiming } from '../layerSelect';
import { NumberField } from '../NumberField';
import type { EasingPanelProps, SegmentEasing } from '../props';
import { tokens } from '../tokens';
import { Txt } from '../Txt';
import { CurveEditor } from './CurveEditor';
import { handlesOf, MAX_Y, MIN_Y } from './curveGeometry';
import { NoSegment } from './NoSegment';
import { PresetStrip } from './PresetStrip';

const FIELDS = ['X1', 'Y1', 'X2', 'Y2'] as const;

type Props = { segment: SegmentEasing; layerId: ID } & Pick<EasingPanelProps, 'onClose' | 'graphHeight' | 'scroll'>;

/** Everything about one segment, stacked: for sheets and full screens. */
export const SheetEasing = memo(function SheetEasing({ segment, layerId, onClose, graphHeight, scroll }: Props) {
  const { playing } = usePlayback();
  const { start } = useLayerTiming(layerId);
  const { easing, index, count, name, label, locked, startTime, endTime, setEasing, goTo } = segment;
  const handles = useMemo(() => (easing ? handlesOf(easing) : null), [easing]);
  const close = onClose ? <IconButton icon="lucide:x" size={20} accessibilityLabel="Close curves" onPress={onClose} /> : null;

  const body = easing ? (
    <View style={[styles.stack, locked && styles.locked]} pointerEvents={locked ? 'none' : 'auto'}>
      <View style={styles.header}>
        <IconButton
          icon="lucide:chevron-left"
          accessibilityLabel="Previous segment"
          disabled={index <= 0}
          onPress={() => goTo(index - 1)}
        />
        <View style={styles.title}>
          <Txt weight="semibold" align="center" numberOfLines={1}>
            {label ? `${label}: ${name}` : name}
          </Txt>
          <Txt size="sm" dim tabular align="center" numberOfLines={1}>
            {`Segment ${index + 1} of ${count} · ${formatDuration(startTime - start)} to ${formatDuration(endTime - start)}`}
          </Txt>
        </View>
        <IconButton
          icon="lucide:chevron-right"
          accessibilityLabel="Next segment"
          disabled={index >= count - 1}
          onPress={() => goTo(index + 1)}
        />
        {close}
      </View>
      <CurveEditor
        easing={easing}
        height={graphHeight}
        preview={!playing}
        onBegin={segment.begin}
        onChange={segment.write}
        onEnd={segment.end}
      />
      <PresetStrip easing={easing} onPick={setEasing} />
      {handles ? (
        <View style={styles.fields}>
          {FIELDS.map((field, i) => (
            <View key={field} style={styles.field}>
              <NumberField
                label={field}
                value={handles[i] ?? 0}
                min={i % 2 === 0 ? 0 : MIN_Y}
                max={i % 2 === 0 ? 1 : MAX_Y}
                step={0.01}
                onChange={(v) => {
                  const p: BezierTuple = [...handles];
                  p[i] = v;
                  setEasing({ type: 'bezier', p });
                }}
              />
            </View>
          ))}
        </View>
      ) : null}
      <View style={styles.actions}>
        <Button size="sm" icon="lucide:copy" label="Copy" accessibilityLabel="Copy curve" style={styles.action} onPress={segment.copy} />
        <Button
          size="sm"
          icon="lucide:clipboard-paste"
          label="Paste"
          accessibilityLabel="Paste curve"
          disabled={!segment.canPaste}
          style={styles.action}
          onPress={segment.paste}
        />
        <Button
          size="sm"
          label="Apply to all"
          accessibilityLabel="Apply to all segments of this property"
          disabled={!segment.canApplyToAll}
          style={styles.wide}
          onPress={segment.applyToAll}
        />
      </View>
    </View>
  ) : (
    <View>
      {close ? <View style={styles.closeRow}>{close}</View> : null}
      <NoSegment segment={segment} />
    </View>
  );

  if (!scroll) return body;
  return (
    <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.content}>
      {body}
    </ScrollView>
  );
});

const styles = StyleSheet.create({
  content: { paddingBottom: tokens.space.md },
  stack: { gap: tokens.space.sm },
  locked: { opacity: 0.4 },
  header: { flexDirection: 'row', alignItems: 'center' },
  title: { flex: 1, gap: 1 },
  fields: { flexDirection: 'row', gap: 6 },
  field: { flex: 1 },
  actions: { flexDirection: 'row', gap: 6 },
  action: { flex: 1, paddingHorizontal: 6 },
  wide: { flex: 1.3, paddingHorizontal: 6 },
  closeRow: { alignItems: 'flex-end' },
});
