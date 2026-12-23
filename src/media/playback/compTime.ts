import type { GroupLayer, ID, Scene } from '@/engine/types';

const EPS = 1e-4;

function groupsShowing(scene: Scene, outer: ID, inner: ID): GroupLayer[] {
  const layers = Object.values(scene.comps[outer]?.parents ?? {});
  return layers.filter((l): l is GroupLayer => l.type === 'group' && l.compId === inner);
}

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

/**
 * Where the playhead goes when a group is opened or closed, so that the same
 * moment stays on screen. `via` is the group that was opened, if known.
 */
export function timeInComp(
  scene: Scene,
  from: ID,
  to: ID,
  time: number,
  via: ID | null,
): { time: number; group: ID | null } {
  const entering = groupsShowing(scene, from, to);
  if (entering.length > 0) {
    const group = entering.find((g) => time >= g.start - EPS && time < g.start + g.duration - EPS) ?? entering[0]!;
    const local = clamp(time - group.start, 0, group.duration);
    return { time: group.compOffset + local, group: group.id };
  }
  const leaving = groupsShowing(scene, to, from);
  if (leaving.length > 0) {
    const group = leaving.find((g) => g.id === via) ?? leaving[0]!;
    return { time: group.start + clamp(time - group.compOffset, 0, group.duration), group: null };
  }
  return { time: clamp(time, 0, scene.comps[to]?.duration ?? 0), group: null };
}
