import { focalLengthFor } from '@/engine/matrix';
import { Txt } from '@/ui';

import { Stack } from '../common/parts';
import { Prop } from '../common/Prop';
import { useCompSize, useLayerOf } from '../common/project';
import { useRailTarget } from '../Dock/rail';
import type { SectionProps } from './types';

/** The lens. Where the camera is and looks is under Move & Transform. */
export function CameraSection({ layerId }: SectionProps) {
  const layer = useLayerOf(layerId, 'camera');
  const { width, height } = useCompSize();
  const neutral = focalLengthFor(width, height);
  useRailTarget({ paths: ['zoom', 'focalLength'], title: 'Lens', reset: { zoom: 1, focalLength: neutral } });
  if (!layer) return null;
  return (
    <Stack>
      <Prop layerId={layerId} path="zoom" label="Zoom" min={0.1} max={5} step={0.01} unit="%" displayScale={100} defaultValue={1} allowBeyondRange />
      <Prop layerId={layerId} path="focalLength" label="Perspective distance" min={Math.round(neutral / 10)} max={Math.round(neutral * 4)} step={10} unit="px" defaultValue={neutral} allowBeyondRange />
      <Txt dim size="sm">
        A short distance makes depth and tilt look stronger. Give layers a depth (Z) under Move & Transform to see them slide past each other.
      </Txt>
    </Stack>
  );
}
