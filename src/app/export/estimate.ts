import { compDuration } from '@/engine/selectors';
import type { Project } from '@/engine/types';
import { estimateBytes, outputSize } from '@/media/export/config';
import type { ExportSettings } from '@/media/types';

export type ExportEstimate = { width: number; height: number; duration: number; bytes: number };

/** What the root composition turns into with these settings. */
export function estimateExport(project: Project, settings: ExportSettings): ExportEstimate | null {
  const root = project.comps[project.rootCompId];
  if (!root) return null;
  const duration = compDuration(root);
  return { ...outputSize(root, settings.resolution), duration, bytes: estimateBytes(root, settings, duration) };
}
