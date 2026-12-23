/** Canvas snapping: composition centre and edges, other layers, right angles. */
import type { Rect } from './gizmoMath';
import { wrapDegrees } from './gizmoMath';

/** A line things can snap to, in composition px. `from`/`to` bound the drawn guide on the other axis. */
export type SnapLine = {
  pos: number;
  from: number;
  to: number;
  /** Composition lines win over layer lines at the same distance. */
  kind: 'comp' | 'layer';
};
export type SnapLines = { x: SnapLine[]; y: SnapLine[] };
export type Guide = { axis: 'x' | 'y'; pos: number; from: number; to: number; kind: SnapLine['kind'] };
export type SnapResult = { dx: number; dy: number; guides: Guide[] };

/** Pull distance on screen, dp. */
export const SNAP_DISTANCE = 7;
export const SNAP_DEGREES = 3;
/** A crowded composition would snap to everything; the nearest layers in z-order are enough. */
const MAX_LAYERS = 40;

export function snapLines(comp: { width: number; height: number }, others: Rect[]): SnapLines {
  'worklet';
  const { width: w, height: h } = comp;
  const x: SnapLine[] = [];
  const y: SnapLine[] = [];
  for (const pos of [w / 2, 0, w]) x.push({ pos, from: 0, to: h, kind: 'comp' });
  for (const pos of [h / 2, 0, h]) y.push({ pos, from: 0, to: w, kind: 'comp' });
  for (const r of others.slice(-MAX_LAYERS)) {
    for (const pos of [(r.left + r.right) / 2, r.left, r.right]) x.push({ pos, from: r.top, to: r.bottom, kind: 'layer' });
    for (const pos of [(r.top + r.bottom) / 2, r.top, r.bottom]) y.push({ pos, from: r.left, to: r.right, kind: 'layer' });
  }
  return { x, y };
}

/** Closest line to any of `values`, within the threshold. */
export function snapAxis(values: number[], lines: SnapLine[], threshold: number): { delta: number; line: SnapLine } | null {
  'worklet';
  let best: { delta: number; line: SnapLine } | null = null;
  let bestScore = threshold;
  for (const line of lines) {
    for (const v of values) {
      const delta = line.pos - v;
      // A layer line must be clearly closer than a composition line to win.
      const score = Math.abs(delta) + (line.kind === 'layer' ? threshold * 0.05 : 0);
      if (score < bestScore) {
        bestScore = score;
        best = { delta, line };
      }
    }
  }
  return best;
}

/** `box` is the moving layer's bounds in composition px, `threshold` too. */
export function snapBox(box: Rect, lines: SnapLines, threshold: number): SnapResult {
  'worklet';
  const sx = snapAxis([(box.left + box.right) / 2, box.left, box.right], lines.x, threshold);
  const sy = snapAxis([(box.top + box.bottom) / 2, box.top, box.bottom], lines.y, threshold);
  const dx = sx?.delta ?? 0;
  const dy = sy?.delta ?? 0;
  const guides: Guide[] = [];
  if (sx) {
    guides.push({
      axis: 'x',
      pos: sx.line.pos,
      from: Math.min(sx.line.from, box.top + dy),
      to: Math.max(sx.line.to, box.bottom + dy),
      kind: sx.line.kind,
    });
  }
  if (sy) {
    guides.push({
      axis: 'y',
      pos: sy.line.pos,
      from: Math.min(sy.line.from, box.left + dx),
      to: Math.max(sy.line.to, box.right + dx),
      kind: sy.line.kind,
    });
  }
  return { dx, dy, guides };
}

/** Identity of the active guides; a new non-empty one deserves a haptic tick. */
export function guideKey(guides: Guide[]): string {
  'worklet';
  let key = '';
  for (const g of guides) key += `${g.axis}${Math.round(g.pos * 10)};`;
  return key;
}

/**
 * Pulls to the nearest quarter turn. The default is read in the body because a
 * worklet evaluates parameter defaults before its captured constants exist.
 */
export function snapRotation(raw: number, reach?: number): { value: number; snapped: boolean } {
  'worklet';
  const threshold = reach ?? SNAP_DEGREES;
  const target = Math.round(raw / 90) * 90;
  if (Math.abs(wrapDegrees(raw - target)) <= threshold) return { value: target === 0 ? 0 : target, snapped: true };
  return { value: raw, snapped: false };
}
