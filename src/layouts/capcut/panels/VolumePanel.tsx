import type { AudioLayer, VideoLayer } from '@/engine/types';
import { useProjectStore } from '@/engine/useProjectStore';
import { formatDuration, PropertySlider, Toggle } from '@/ui';

import { useGesture, useLayerOf } from '../state/hooks';
import { FieldSlider, Heading, Hint, PanelBody, type PanelProps } from './parts';

type Sounding = AudioLayer | VideoLayer;
const MAX_FADE = 10;

export function VolumePanel({ layerId }: PanelProps) {
  const layer = useLayerOf(layerId, 'audio', 'video');
  const gesture = useGesture();
  const silent = useProjectStore((s) =>
    layer?.type === 'video' && s.project ? !s.project.assets[layer.assetId]?.hasAudio : false,
  );
  const clipAudioOff = useProjectStore((s) => {
    const { project, activeCompId } = s;
    if (!project?.primaryMuted || !layer || !activeCompId) return false;
    return project.comps[activeCompId]?.tracks.some((t) => t.id === layer.trackId && t.kind === 'primary') ?? false;
  });
  if (!layer) return null;
  if (silent) return <Hint icon="lucide:volume-off">This clip has no sound.</Hint>;

  const patch = (value: Partial<Sounding>) => useProjectStore.getState().updateLayer<Sounding>(layer.id, value);
  // Both fades together never exceed the clip.
  const fadeLimit = (other: number) => Math.max(0.1, Math.min(MAX_FADE, layer.duration - other));

  return (
    <PanelBody>
      {clipAudioOff ? <Hint icon="lucide:volume-off">Clip audio is muted for the main track.</Hint> : null}
      <PropertySlider
        layerId={layer.id}
        path="volume"
        label="Volume"
        min={0}
        max={2}
        step={0.01}
        displayScale={100}
        unit="%"
        defaultValue={1}
        disabled={layer.muted}
      />
      <Toggle label="Mute" value={layer.muted} onChange={(muted) => patch({ muted })} />
      <Heading>Fade</Heading>
      <FieldSlider
        label="Fade in"
        value={layer.fadeIn}
        min={0}
        max={fadeLimit(layer.fadeOut)}
        step={0.1}
        defaultValue={0}
        format={formatDuration}
        onBegin={gesture.begin}
        onChange={(fadeIn) => patch({ fadeIn })}
        onEnd={gesture.end}
      />
      <FieldSlider
        label="Fade out"
        value={layer.fadeOut}
        min={0}
        max={fadeLimit(layer.fadeIn)}
        step={0.1}
        defaultValue={0}
        format={formatDuration}
        onBegin={gesture.begin}
        onChange={(fadeOut) => patch({ fadeOut })}
        onEnd={gesture.end}
      />
    </PanelBody>
  );
}
