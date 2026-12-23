import { File, Paths } from 'expo-file-system';
import { useEffect, useState } from 'react';

import { useProjectStore } from '@/engine/useProjectStore';
import { renderCover } from '@/media/export/render/cover';

export type PreviewImage = { uri: string | null; aspect: number };

const MAX_SIDE = 720;

/** The project's cover frame, drawn once when the export sheet opens. */
export function usePreviewImage(open: boolean): PreviewImage {
  const [uri, setUri] = useState<string | null>(null);
  const aspect = useProjectStore((s) => {
    const root = s.project?.comps[s.project.rootCompId];
    return root ? root.width / root.height : 9 / 16;
  });

  useEffect(() => {
    const { project } = useProjectStore.getState();
    if (!open || !project) return;
    let active = true;
    let file: File | null = null;
    renderCover(project, project.coverTime, MAX_SIDE)
      .then((bytes) => {
        if (!active || !bytes) return;
        // A new name each time: the image cache goes by name.
        file = new File(Paths.cache, `export-preview-${Date.now()}.jpg`);
        file.write(bytes);
        setUri(file.uri);
      })
      // The export works without a picture.
      .catch(() => undefined);
    return () => {
      active = false;
      setUri(null);
      try {
        file?.delete();
      } catch {
        // The system empties the cache folder by itself.
      }
    };
  }, [open]);

  return { uri, aspect };
}
