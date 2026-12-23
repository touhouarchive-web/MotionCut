import { compileScene } from '@/engine/compileScene';
import { createComposition, createGroupLayer, createProject, createTrack } from '@/engine/factories';
import type { Composition, ID, Layer, Scene } from '@/engine/types';

/** Something to draw on a tile: one moment of a small composition. */
export type Shot = { scene: Scene; compId: ID; width: number; height: number; time: number };

export type Stage = { width: number; height: number; background?: string };

/** Fills a composition with layers, back to front, each on a track of its own. */
function fill(comp: Composition, layers: Layer[]): void {
  for (const layer of layers) {
    let track = comp.tracks.length === 1 && Object.keys(comp.layers).length === 0 ? comp.tracks[0] : undefined;
    if (!track) {
      track = createTrack('visual');
      comp.tracks.push(track);
    }
    layer.trackId = track.id;
    comp.layers[layer.id] = layer;
  }
}

/**
 * A throwaway project behind a tile. It goes through the same compile and draw
 * steps as the real one, so a tile never promises a look that the canvas and
 * the export don't deliver.
 */
export function shoot(stage: Stage, build: (group: (layers: Layer[], background?: string) => Layer) => Layer[], time = 0.5): Shot {
  const project = createProject({ fps: 30 });
  const root = project.comps[project.rootCompId]!;
  root.width = stage.width;
  root.height = stage.height;
  root.background = stage.background ?? 'transparent';
  const group = (layers: Layer[], background = 'transparent') => {
    const comp = createComposition({ name: 'Sample', width: stage.width, height: stage.height, background });
    fill(comp, layers);
    project.comps[comp.id] = comp;
    return createGroupLayer(comp.id, 10);
  };
  fill(root, build(group));
  return { scene: compileScene(project), compId: project.rootCompId, width: stage.width, height: stage.height, time };
}
