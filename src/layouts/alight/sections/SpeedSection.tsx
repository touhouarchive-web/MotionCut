import { useContext } from 'react';
import { StyleSheet, View } from 'react-native';

import { retimedDuration } from '@/engine/timeMap';
import type { Speed, SpeedPoint } from '@/engine/types';
import { useProjectStore } from '@/engine/useProjectStore';
import { useBakeStatus } from '@/media/bakeStore';
import { Chip, formatDuration, formatRate, Segmented, Slider, SpeedCurveEditor, Toggle, tokens, Txt } from '@/ui';

import { Spread, Stack, Wrap } from '../common/parts';
import { useLayer } from '../common/project';
import { useRailTarget } from '../Dock/rail';
import { SectionPanel } from '../Dock/sectionPanel';
import type { SectionProps } from './types';

const MODES: { value: Speed['mode']; label: string }[] = [
  { value: 'constant', label: 'Constant' },
  { value: 'curve', label: 'Curve' },
];
const RATES = [0.25, 0.5, 1, 1.5, 2, 4];
/** The panel minus its padding, the switch above the graph and the gap between them: the whole graph shows without scrolling. */
const AROUND_GRAPH = 6 + 32 + tokens.space.sm + 6;
const FLAT_CURVE: SpeedPoint[] = [0, 0.25, 0.5, 0.75, 1].map((x) => ({ x, rate: 1 }));

export function SpeedSection({ layerId }: SectionProps) {
  const layer = useLayer(layerId);
  const panel = useContext(SectionPanel);
  useRailTarget(null);
  const setSpeed = useProjectStore((s) => s.setSpeed);
  const updateLayer = useProjectStore((s) => s.updateLayer);
  const beginGesture = useProjectStore((s) => s.beginGesture);
  const endGesture = useProjectStore((s) => s.endGesture);
  if (layer?.type !== 'video' && layer?.type !== 'audio') return null;

  const { speed } = layer;
  const curved = speed.mode === 'curve';
  const span = layer.sourceOut - layer.sourceIn;
  const change = (next: Speed) => setSpeed(layerId, next);
  const setMode = (mode: Speed['mode']) => {
    if (mode === 'constant') change({ mode, rate: 1 });
    else change({ mode, preset: null, points: FLAT_CURVE });
  };

  return (
    <Stack gap={curved ? tokens.space.sm : undefined}>
      <Segmented options={MODES} value={speed.mode} onChange={setMode} size={curved ? 'sm' : 'md'} accessibilityLabel="Kind of speed change" />
      {speed.mode === 'constant' ? (
        <View style={styles.group}>
          <Slider
            value={speed.rate}
            min={0.1}
            max={10}
            step={0.05}
            logarithmic
            defaultValue={1}
            format={formatRate}
            onBegin={beginGesture}
            onChange={(rate) => change({ mode: 'constant', rate })}
            onEnd={endGesture}
            accessibilityLabel="Speed"
          />
          <Wrap>
            {RATES.map((rate) => (
              <Chip key={rate} label={formatRate(rate)} selected={Math.abs(speed.rate - rate) < 0.001} onPress={() => change({ mode: 'constant', rate })} accessibilityLabel={`${rate} times speed`} />
            ))}
          </Wrap>
        </View>
      ) : (
        <SpeedCurveEditor layerId={layerId} speed={speed} height={Math.max(110, panel.height - AROUND_GRAPH)} compact onBegin={beginGesture} onChange={change} onEnd={endGesture} />
      )}
      <Spread>
        <Txt dim tabular>
          {`${formatDuration(span)} of media plays in ${formatDuration(retimedDuration(span, speed))}`}
        </Txt>
        <BakeNote layerId={layerId} />
      </Spread>
      <Toggle
        label="Keep the pitch"
        hint="Voices don’t get higher or lower with the speed"
        value={layer.preservePitch}
        onChange={(preservePitch) => updateLayer(layerId, { preservePitch })}
      />
    </Stack>
  );
}

/** Retimed clips play from a prepared copy; this says how far it is. */
function BakeNote({ layerId }: SectionProps) {
  const status = useBakeStatus(layerId);
  if (status.state === 'pending') return <Txt size="sm" dim tabular>{`Preparing ${Math.round(status.progress * 100)}%`}</Txt>;
  if (status.state === 'error') return <Txt size="sm" dim>{status.message}</Txt>;
  return null;
}

const styles = StyleSheet.create({ group: { gap: tokens.space.md } });
