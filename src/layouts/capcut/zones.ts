/** Zone heights in dp for the space between the system bars. */
export type Zones = { top: number; canvas: number; timeline: number; dock: number };

/** Shares measured on the reference screens: 4.5% bar, 53% canvas with its controls, 34% timeline, 8% dock. */
const TOP = 0.045;
const CANVAS = 0.53;
const DOCK = 0.08;
/** The controls need a finger's height even where the shares are smaller. */
const MIN_TOP = 40;
const MIN_DOCK = 62;

export function zones(available: number): Zones {
  const height = Math.max(320, available);
  const top = Math.max(MIN_TOP, Math.round(height * TOP));
  // The timeline starts where it should; a taller bar takes its extra from the canvas.
  const canvas = Math.round(height * (TOP + CANVAS)) - top;
  const dock = Math.max(MIN_DOCK, Math.round(height * DOCK));
  return { top, canvas, dock, timeline: height - top - canvas - dock };
}
