import { Stack } from '../common/parts';
import { useLayer } from '../common/project';
import { useRailTarget } from '../Dock/rail';
import type { RailTarget } from '../state/alightUi';
import { SoundControls } from './SoundControls';
import type { SectionProps } from './types';

const VOLUME: RailTarget = { paths: ['volume'], title: 'Volume', reset: { volume: 1 } };

export function SoundSection({ layerId }: SectionProps) {
  const layer = useLayer(layerId);
  useRailTarget(VOLUME);
  if (layer?.type !== 'video' && layer?.type !== 'audio') return null;
  return (
    <Stack>
      <SoundControls layer={layer} />
    </Stack>
  );
}
