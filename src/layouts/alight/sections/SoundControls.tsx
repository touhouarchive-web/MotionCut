import { StyleSheet, View } from 'react-native';

import type { AudioLayer, VideoLayer } from '@/engine/types';
import { useProjectStore } from '@/engine/useProjectStore';
import { detectBeats } from '@/media/beats';
import { Button, Slider, toast, Toggle, tokens, Txt } from '@/ui';

import { asOneStep } from '../common/actions';
import { Label, Wrap } from '../common/parts';
import { Prop } from '../common/Prop';
import { getLayer, useAsset } from '../common/project';
import { useGuarded } from '../common/useGuarded';

export type Sounding = VideoLayer | AudioLayer;
const seconds = (v: number) => `${v.toFixed(1)} s`;

/** Volume, fades and beats of a layer that makes sound. */
export function SoundControls({ layer }: { layer: Sounding }) {
  const asset = useAsset(layer.assetId);
  const updateLayer = useProjectStore((s) => s.updateLayer);
  if (layer.type === 'video' && asset && !asset.hasAudio) {
    return <Txt dim>This video has no sound.</Txt>;
  }
  return (
    <View style={styles.group}>
      <Toggle label="Sound" value={!layer.muted} onChange={(on) => updateLayer<Sounding>(layer.id, { muted: !on })} />
      {layer.muted ? null : (
        <>
          <Prop layerId={layer.id} path="volume" label="Volume" min={0} max={2} step={0.01} unit="%" displayScale={100} defaultValue={1} />
          <Fade layer={layer} edge="fadeIn" label="Fade in" />
          <Fade layer={layer} edge="fadeOut" label="Fade out" />
        </>
      )}
    </View>
  );
}

function Fade({ layer, edge, label }: { layer: Sounding; edge: 'fadeIn' | 'fadeOut'; label: string }) {
  const { updateLayer, beginGesture, endGesture } = useProjectStore.getState();
  const other = edge === 'fadeIn' ? layer.fadeOut : layer.fadeIn;
  const max = Math.max(0.1, Math.min(10, layer.duration - other));
  return (
    <View>
      <Label>{label}</Label>
      <Slider
        value={Math.min(layer[edge], max)}
        min={0}
        max={max}
        step={0.1}
        defaultValue={0}
        format={seconds}
        onBegin={beginGesture}
        onChange={(value) => updateLayer<Sounding>(layer.id, { [edge]: value } as Partial<Sounding>)}
        onEnd={endGesture}
        accessibilityLabel={label}
      />
    </View>
  );
}

export function BeatControls({ layer }: { layer: Sounding }) {
  const asset = useAsset(layer.assetId);
  const applyBeatMarkers = useProjectStore((s) => s.applyBeatMarkers);
  const clearMarkers = useProjectStore((s) => s.clearMarkers);
  const find = useGuarded(async (density: 'all' | 'half') => {
    try {
      if (!asset?.beats) {
        const beats = await detectBeats(layer.assetId);
        if (beats.length === 0) {
          toast('No clear beat found in this sound');
          return;
        }
        if (!getLayer(layer.id)) return;
        asOneStep(() => {
          useProjectStore.getState().updateAsset(layer.assetId, { beats });
          applyBeatMarkers(layer.id, density);
        });
      } else {
        applyBeatMarkers(layer.id, density);
      }
      const marks = getLayer(layer.id)?.markers.length ?? 0;
      toast(`${marks} beats marked. Layers snap to them.`, { kind: 'success' });
    } catch (error) {
      toast(error instanceof Error ? error.message : 'The beats could not be read', { kind: 'error' });
    }
  });
  return (
    <View style={styles.group}>
      <Txt dim>{layer.markers.length > 0 ? `${layer.markers.length} beats are marked on the bar. Layers snap to them.` : 'Marks the beats of this sound on its bar, so that other layers snap to them.'}</Txt>
      <Wrap>
        <Button label="Every beat" icon="lucide:flag" size="sm" loading={find.busy} onPress={() => find.run('all')} />
        <Button label="Every second beat" size="sm" disabled={find.busy} onPress={() => find.run('half')} />
        {layer.markers.length > 0 ? (
          <Button label={`Clear ${layer.markers.length}`} size="sm" variant="ghost" onPress={() => clearMarkers(layer.id)} />
        ) : null}
      </Wrap>
    </View>
  );
}

const styles = StyleSheet.create({ group: { gap: tokens.space.sm } });
