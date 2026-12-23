import { useProjectStore } from '@/engine/useProjectStore';
import type { ID, MediaAsset } from '@/engine/types';
import { useEditorStore } from '@/engine/useEditorStore';
import { pickAudio, pickMedia } from '@/media/assets';
import { usePlayback } from '@/media/PlaybackProvider';
import { haptics, toast } from '@/ui';

import { asOneStep } from '../common/actions';
import { getComp, getLayer } from '../common/project';
import { useGuarded } from '../common/useGuarded';
import { useAlightUi } from '../state/alightUi';

const problem = (error: unknown, fallback: string) =>
  toast(error instanceof Error && error.message ? error.message : fallback, { kind: 'error' });

/**
 * One layer per asset, on new tracks on top. Several at once follow each other,
 * so that none hides the others.
 */
function place(assets: MediaAsset[], time: number): ID[] {
  const store = useProjectStore.getState();
  return asOneStep(() => {
    let start = time;
    return assets.flatMap((asset) => {
      if (!store.project?.assets[asset.id]) store.addAsset(asset);
      const id = store.addMediaLayer(asset.id, { start, target: asset.kind === 'audio' ? 'audio' : 'visual' });
      // An empty id means that the layer could not be made.
      const layer = getLayer(id);
      if (!layer) return [];
      start = layer.start + layer.duration;
      return [id];
    });
  });
}

export function useImport() {
  const { getTime, pause } = usePlayback();
  const closeAdd = useAlightUi((s) => s.closeAdd);

  const finish = (assets: MediaAsset[], time: number) => {
    // The project may have been closed while the system picker was open.
    if (!getComp() || assets.length === 0) return;
    const ids = place(assets, time);
    const [first] = ids;
    if (first === undefined) {
      toast('This could not be added here', { kind: 'error' });
      return;
    }
    useEditorStore.getState().select(first);
    closeAdd();
    haptics.success();
    toast(ids.length === 1 ? `Added “${assets[0]!.name}”` : `Added ${ids.length} layers, one after another`, { kind: 'success' });
  };

  const media = useGuarded(async (kinds: ('video' | 'image')[]) => {
    pause();
    const time = getTime();
    try {
      finish(await pickMedia(kinds, true), time);
    } catch (error) {
      problem(error, 'The files could not be imported');
    }
  });
  const audio = useGuarded(async () => {
    pause();
    const time = getTime();
    try {
      const asset = await pickAudio();
      if (asset) finish([asset], time);
    } catch (error) {
      problem(error, 'The sound could not be imported');
    }
  });
  const reuse = useGuarded((asset: MediaAsset) => finish([asset], getTime()));
  return { media, audio, reuse };
}
