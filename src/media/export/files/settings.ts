/** Small preferences that outlive a session. Pure. */
import type { LayoutMode } from '@/engine/layoutModeStore';
import type { ExportSettings } from '../../types';

export type AppSettings = {
  layoutMode: LayoutMode | null;
  /** What the last export used. */
  exportSettings: ExportSettings | null;
  /** Saved layer styles. The code that applies them checks each entry. */
  stylePresets: unknown[];
};

export const NO_SETTINGS: AppSettings = { layoutMode: null, exportSettings: null, stylePresets: [] };

function readExportSettings(v: unknown): ExportSettings | null {
  if (typeof v !== 'object' || v === null) return null;
  const { resolution, fps, quality } = v as Partial<ExportSettings>;
  if (typeof resolution !== 'number' || typeof fps !== 'number') return null;
  if (quality !== 'low' && quality !== 'medium' && quality !== 'high') return null;
  return { resolution, fps, quality };
}

export function readSettings(json: unknown): AppSettings {
  if (typeof json !== 'object' || json === null) return NO_SETTINGS;
  const { layoutMode, exportSettings, stylePresets } = json as Partial<Record<keyof AppSettings, unknown>>;
  return {
    layoutMode: layoutMode === 'capcut' || layoutMode === 'alight_motion' ? layoutMode : null,
    exportSettings: readExportSettings(exportSettings),
    stylePresets: Array.isArray(stylePresets) ? (stylePresets as unknown[]) : [],
  };
}
