import { Paths } from 'expo-file-system';
import { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { useProjectStore } from '@/engine/useProjectStore';
import type { ExportSettings } from '@/media/types';
import { Button, formatDuration, Segmented, Sheet, tokens, Txt, useTheme } from '@/ui';

import {
  FRAME_RATES,
  type FrameRateValue,
  formatBytes,
  nearest,
  QUALITIES,
  type QualityValue,
  type ResolutionValue,
  RESOLUTIONS,
} from './exportMath';
import { estimateExport } from './estimate';
import { lastExportSettings } from './lastSettings';

type Props = { visible: boolean; onClose: () => void; onStart: (settings: ExportSettings) => void };

export function ExportSheet({ visible, onClose, onStart }: Props) {
  return (
    <Sheet visible={visible} onClose={onClose} title="Export video" height={492} dim testID="export-sheet">
      <Settings onStart={onStart} />
    </Sheet>
  );
}

function Settings({ onStart }: { onStart: (settings: ExportSettings) => void }) {
  const theme = useTheme();
  const project = useProjectStore((s) => s.project);
  const root = project?.comps[project.rootCompId];
  // Without an earlier choice, 1080p at most: 1440p and 4K shouldn't surprise a mid-range phone.
  const [resolution, setResolution] = useState<ResolutionValue>(() =>
    nearest(RESOLUTIONS, lastExportSettings()?.resolution ?? Math.min(1080, root ? Math.min(root.width, root.height) : 1080)),
  );
  const [fps, setFps] = useState<FrameRateValue>(() => nearest(FRAME_RATES, project?.fps ?? 30));
  const [quality, setQuality] = useState<QualityValue>(() => lastExportSettings()?.quality ?? 'medium');

  const settings = useMemo<ExportSettings>(
    () => ({ resolution: Number(resolution), fps: Number(fps), quality }),
    [resolution, fps, quality],
  );
  const estimate = useMemo(() => (project ? estimateExport(project, settings) : null), [project, settings]);
  const free = useMemo(freeSpace, []);
  if (!estimate) return null;
  // The same rule as the exporter's: its copy and the gallery's exist side by side for a moment.
  const tooBig = free !== null && estimate.bytes * 2 + 60e6 > free;

  return (
    <View style={styles.body}>
      <View style={styles.group}>
        <Txt size="sm" dim>
          Resolution
        </Txt>
        <Segmented options={RESOLUTIONS} value={resolution} onChange={setResolution} accessibilityLabel="Resolution" />
      </View>
      <View style={styles.group}>
        <View style={styles.heading}>
          <Txt size="sm" dim>
            Frame rate (fps)
          </Txt>
          <Txt size="sm" dim tabular testID="export-project-fps">
            {`Project: ${Math.round((project?.fps ?? 30) * 100) / 100}`}
          </Txt>
        </View>
        <Segmented options={FRAME_RATES} value={fps} onChange={setFps} accessibilityLabel="Frame rate" />
      </View>
      <View style={styles.group}>
        <Txt size="sm" dim>
          Quality
        </Txt>
        <Segmented options={QUALITIES} value={quality} onChange={setQuality} accessibilityLabel="Quality" />
      </View>
      <View style={[styles.summary, { backgroundColor: theme.raised }]}>
        <Fact label="Length" value={formatDuration(estimate.duration)} />
        <Fact label="Size" value={`${estimate.width} × ${estimate.height}`} />
        <Fact label="File" value={`About ${formatBytes(estimate.bytes)}`} />
      </View>
      {root?.background === 'transparent' ? (
        <Txt size="sm" dim testID="export-transparency">
          Video files can't be transparent, so the background becomes black.
        </Txt>
      ) : null}
      {tooBig ? (
        <Txt size="sm" color={theme.danger}>
          Only {formatBytes(free)} is free on this phone. Pick a smaller size or free up some space.
        </Txt>
      ) : null}
      <Button
        label="Export"
        icon="lucide:upload"
        variant="primary"
        full
        disabled={tooBig}
        onPress={() => onStart(settings)}
        testID="export-start"
      />
    </View>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.fact}>
      <Txt size="xs" dim>
        {label}
      </Txt>
      <Txt size="md" weight="semibold" tabular numberOfLines={1}>
        {value}
      </Txt>
    </View>
  );
}

function freeSpace(): number | null {
  try {
    const bytes = Paths.availableDiskSpace;
    return bytes > 0 ? bytes : null;
  } catch {
    return null;
  }
}

const styles = StyleSheet.create({
  body: { gap: tokens.space.lg, paddingBottom: tokens.space.md },
  group: { gap: tokens.space.sm },
  heading: { flexDirection: 'row', justifyContent: 'space-between' },
  summary: { flexDirection: 'row', borderRadius: 10, paddingVertical: 10, paddingHorizontal: tokens.space.md },
  fact: { flex: 1, gap: 2 },
});
