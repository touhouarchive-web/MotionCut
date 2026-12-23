import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { retimedDuration, SPEED_CURVE_PRESETS } from '@/engine/timeMap';
import type { AudioLayer, Speed, VideoLayer } from '@/engine/types';
import { useProjectStore } from '@/engine/useProjectStore';
import { capcutTheme as theme, Chip, formatDuration, formatRate, Icon, SpeedCurveEditor, Toggle, Txt } from '@/ui';

import { useLayerOf } from '../state/hooks';
import { BakeNotice } from './BakeNotice';
import { PanelTabs, type TabOption } from './frame';
import { FieldSlider, PanelBody, type PanelProps, Row } from './parts';

const RATES = [0.25, 0.5, 1, 1.5, 2, 4];
const CURVE_HEIGHT = 120;
const MODES: TabOption<Speed['mode']>[] = [
  { value: 'constant', label: 'Normal' },
  { value: 'curve', label: 'Curve' },
];

export function SpeedPanel({ layerId }: PanelProps) {
  const layer = useLayerOf(layerId, 'video', 'audio');
  // Changing speed re-times the whole track and starts a new retimed copy of
  // the clip, so a drag is applied when it ends. The numbers update live.
  const [draft, setDraft] = useState<Speed | null>(null);
  if (!layer) return null;

  const speed = draft ?? layer.speed;
  const span = layer.sourceOut - layer.sourceIn;
  const commit = (next: Speed) => {
    setDraft(null);
    useProjectStore.getState().setSpeed(layer.id, next);
  };
  const setMode = (mode: Speed['mode']) => {
    if (mode === 'constant') commit({ mode, rate: 1 });
    else {
      const first = SPEED_CURVE_PRESETS[0];
      if (first) commit({ mode, preset: first.id, points: first.points.map((p) => ({ ...p })) });
    }
  };
  const patch = (value: Partial<VideoLayer | AudioLayer>) =>
    useProjectStore.getState().updateLayer<VideoLayer | AudioLayer>(layer.id, value);

  const constant = speed.mode === 'constant';

  return (
    <View style={styles.root}>
      <PanelTabs tabs={MODES} value={speed.mode} onChange={(mode) => mode !== speed.mode && setMode(mode)} tick />
      <PanelBody gap={8}>
        {constant ? (
          <>
            <View style={styles.length}>
              <Txt size="sm" dim tabular>
                {formatDuration(span)}
              </Txt>
              <Icon name="lucide:arrow-right" size={14} color={theme.textFaint} />
              <Txt size="sm" weight="semibold" tabular color={theme.accent}>
                {formatDuration(retimedDuration(span, speed))}
              </Txt>
            </View>
            <FieldSlider
              label="Speed"
              value={speed.rate}
              min={0.1}
              max={10}
              step={0.05}
              defaultValue={1}
              logarithmic
              format={formatRate}
              onChange={(rate) => setDraft({ mode: 'constant', rate })}
              onEnd={(rate) => commit({ mode: 'constant', rate })}
            />
            <Row wrap>
              {RATES.map((rate) => (
                <Chip
                  key={rate}
                  label={formatRate(rate)}
                  selected={Math.abs(speed.rate - rate) < 0.001}
                  onPress={() => commit({ mode: 'constant', rate })}
                />
              ))}
            </Row>
          </>
        ) : (
          <SpeedCurveEditor speed={speed} layerId={layer.id} onChange={setDraft} onEnd={commit} height={CURVE_HEIGHT} />
        )}
        <Toggle
          label="Keep pitch"
          value={layer.preservePitch}
          onChange={(preservePitch) => patch({ preservePitch })}
        />
        <BakeNotice layerId={layer.id} />
      </PanelBody>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  length: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 8 },
});
