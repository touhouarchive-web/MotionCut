/** Sizes of the screen, as fractions of the height between the system bars. Pure. */
export type Zones = {
  top: number;
  canvas: number;
  transport: number;
  /** Everything under the transport. */
  timeline: number;
  /** The part of it that stays while a panel is docked: the ruler and one row. */
  solo: number;
  /** The docked panel under that. */
  panel: number;
  /** The add drawer: from just under the ticks to the bottom. */
  drawer: number;
};

/** Tick marks with the time chip under them; the timeline kit's height for this skin. */
export const RULER_HEIGHT = 44;
export const ROW_HEIGHT = 26;
/** From one row to the next. */
export const ROW_PITCH = 35;
const SOLO_HEIGHT = RULER_HEIGHT + ROW_HEIGHT + 9;
const DRAWER_TOP = 28;
/** Left and right rails of a docked panel. */
export const RAIL_WIDTH = 55;

const between = (value: number, min: number, max: number) => Math.round(Math.min(max, Math.max(min, value)));

export function zones(height: number): Zones {
  const top = between(height * 0.052, 40, 52);
  const transport = between(height * 0.057, 44, 56);
  // On a short phone the canvas gives way before the panel becomes too small to use.
  const timeline = Math.max(Math.round(height * 0.346), SOLO_HEIGHT + 164);
  const canvas = Math.max(120, Math.round(height) - top - transport - timeline);
  return { top, canvas, transport, timeline, solo: SOLO_HEIGHT, panel: timeline - SOLO_HEIGHT, drawer: timeline - DRAWER_TOP };
}

/**
 * What the lower half shows.
 * - all: every layer row and the round + button
 * - pick: every row, with a bar for the layers that are being picked
 * - layer: the selected layer's row over the button grid
 * - section: its row over one section with rails
 * - curve: its row over the curve editor, readouts in place of the transport
 */
export type ScreenState = 'all' | 'pick' | 'layer' | 'section' | 'curve';

export function screenState(input: { selected: number; picking: boolean; section: boolean; curve: boolean; drawing: boolean }): ScreenState {
  if (input.picking || input.selected > 1) return 'pick';
  if (input.selected === 0) return 'all';
  if (input.curve) return 'curve';
  if (input.section) return 'section';
  return input.drawing ? 'all' : 'layer';
}
