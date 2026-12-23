import { Stack } from '../common/parts';
import { useLayer } from '../common/project';
import { useRailTarget } from '../Dock/rail';
import { BeatControls } from './SoundControls';
import type { SectionProps } from './types';

export function BeatsSection({ layerId }: SectionProps) {
  const layer = useLayer(layerId);
  useRailTarget(null);
  if (layer?.type !== 'video' && layer?.type !== 'audio') return null;
  return (
    <Stack>
      <BeatControls layer={layer} />
    </Stack>
  );
}
