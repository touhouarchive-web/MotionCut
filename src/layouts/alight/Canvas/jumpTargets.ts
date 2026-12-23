/** Where the outer transport arrows go. Pure, so the rule can be tested. */
export type JumpKind = 'keyframe' | 'layerEdge' | 'compEdge';
export type Jump = { time: number; kind: JumpKind } | null;

export type JumpInput = {
  time: number;
  fps: number;
  /** End of the composition, seconds. */
  end: number;
  /** The one selected layer, if any; keyframe times are layer-local. */
  layer: { start: number; duration: number; keyframeTimes: number[] } | null;
};

/**
 * |<  the previous keyframe of the selected layer; with none left, the layer's
 * start; from there (or without a selection) the start of the project.
 */
export function previousTarget({ time, fps, layer }: JumpInput): Jump {
  const near = 0.5 / fps;
  if (layer) {
    for (let i = layer.keyframeTimes.length - 1; i >= 0; i--) {
      const at = layer.start + layer.keyframeTimes[i]!;
      if (at < time - near) return { time: at, kind: 'keyframe' };
    }
    if (layer.start < time - near) return { time: layer.start, kind: 'layerEdge' };
  }
  return time > near ? { time: 0, kind: 'compEdge' } : null;
}

/** >|  the mirror image: next keyframe, the layer's last frame, the end of the project. */
export function nextTarget({ time, fps, end, layer }: JumpInput): Jump {
  const near = 0.5 / fps;
  if (layer) {
    const next = layer.keyframeTimes.find((k) => layer.start + k > time + near);
    if (next !== undefined) return { time: layer.start + next, kind: 'keyframe' };
    const lastFrame = layer.start + layer.duration - 1 / fps;
    if (lastFrame > time + near) return { time: lastFrame, kind: 'layerEdge' };
  }
  return end > time + near ? { time: end, kind: 'compEdge' } : null;
}

const LABELS = {
  previous: {
    keyframe: 'Previous keyframe',
    layerEdge: 'Go to the start of the layer',
    compEdge: 'Go to the start of the project',
  },
  next: {
    keyframe: 'Next keyframe',
    layerEdge: 'Go to the end of the layer',
    compEdge: 'Go to the end of the project',
  },
} as const;

export function jumpLabel(direction: 'previous' | 'next', kind: JumpKind | null): string {
  return kind ? LABELS[direction][kind] : direction === 'previous' ? 'At the start of the project' : 'At the end of the project';
}
