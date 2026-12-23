import type { Project } from '@/engine/types';

/** Browser twin: covers need the export runtime, which only exists on the phone. */
export async function renderCover(_project: Project, _time: number, _maxSide = 480): Promise<Uint8Array | null> {
  return null;
}
