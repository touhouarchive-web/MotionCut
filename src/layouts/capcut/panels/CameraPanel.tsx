import { focalLengthFor } from '@/engine/matrix';
import { useProjectStore } from '@/engine/useProjectStore';
import { usePlayback } from '@/media/PlaybackProvider';
import { Chip, PropertySlider } from '@/ui';

import { useComp, useLayerOf } from '../state/hooks';
import { PanelBody, type PanelProps, Row } from './parts';

const RESET = {
  zoom: 1, 'transform.x': 0, 'transform.y': 0, 'transform.z': 0, 'transform.rotation': 0, 'transform.rotationX': 0,
  'transform.rotationY': 0,
};

export function CameraPanel({ layerId }: PanelProps) {
  const layer = useLayerOf(layerId, 'camera');
  const comp = useComp();
  const playback = usePlayback();
  if (!layer || !comp) return null;
  const id = layer.id;
  const { width, height } = comp;
  // Depends on the canvas size: only this value leaves the picture as it was without a camera.
  const neutral = focalLengthFor(width, height);
  return (
    <PanelBody>
      <PropertySlider
        layerId={id} path="zoom" label="Zoom" min={0.1} max={5} step={0.01} displayScale={100} unit="%" defaultValue={1}
      />
      <PropertySlider
        layerId={id} path="transform.x" label="Pan X" min={-width} max={width} step={1} unit="px" defaultValue={0} bipolar allowBeyondRange
      />
      <PropertySlider
        layerId={id} path="transform.y" label="Pan Y" min={-height} max={height} step={1} unit="px" defaultValue={0} bipolar allowBeyondRange
      />
      <PropertySlider
        layerId={id} path="transform.z" label="Dolly" min={-2000} max={2000} step={1} unit="px" defaultValue={0} bipolar allowBeyondRange
      />
      <PropertySlider
        layerId={id} path="transform.rotation" label="Roll" min={-180} max={180} step={1} unit="°" defaultValue={0} bipolar
      />
      <PropertySlider
        layerId={id} path="transform.rotationX" label="Tilt" min={-90} max={90} step={1} unit="°" defaultValue={0} bipolar
      />
      <PropertySlider
        layerId={id} path="transform.rotationY" label="Turn" min={-90} max={90} step={1} unit="°" defaultValue={0} bipolar
      />
      <PropertySlider
        layerId={id} path="focalLength" label="Perspective" min={Math.round(neutral * 0.15)} max={Math.round(neutral * 3.5)} step={10} unit="px" defaultValue={neutral} allowBeyondRange
      />
      <Row>
        <Chip
          label="Reset camera"
          icon="lucide:rotate-ccw"
          onPress={() => useProjectStore.getState().setProperties(id, { ...RESET, focalLength: neutral }, playback.getTime())}
        />
      </Row>
    </PanelBody>
  );
}
