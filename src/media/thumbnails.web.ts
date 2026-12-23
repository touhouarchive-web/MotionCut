/** Browser twin: a hidden <video> and a canvas. */
import { useEffect, useState } from 'react';

import type { ID } from '@/engine/types';
import { useProjectStore } from '@/engine/useProjectStore';

const cache = new Map<string, string>();
let queue: Promise<void> = Promise.resolve();

async function grab(uri: string, time: number, height: number): Promise<string | null> {
  const video = document.createElement('video');
  video.muted = true;
  video.preload = 'auto';
  const wait = (event: string) =>
    new Promise<void>((resolve, reject) => {
      video.addEventListener(event, () => resolve(), { once: true });
      video.addEventListener('error', () => reject(new Error('unreadable')), { once: true });
      setTimeout(() => reject(new Error('timeout')), 8000);
    });
  try {
    const ready = wait('loadeddata');
    video.src = uri;
    await ready;
    const seeked = wait('seeked');
    video.currentTime = time + 0.001;
    await seeked;
    const canvas = document.createElement('canvas');
    canvas.height = height * 2;
    canvas.width = Math.max(2, Math.round((canvas.height * video.videoWidth) / video.videoHeight));
    canvas.getContext('2d')?.drawImage(video, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.8);
  } catch {
    return null;
  } finally {
    video.removeAttribute('src');
    video.load();
  }
}

export function useThumbnails(assetId: ID, at: number[], height: number): (string | null)[] {
  const uri = useProjectStore((s) => {
    const asset = s.project?.assets[assetId];
    return asset?.kind === 'video' ? asset.uri : null;
  });
  const [, redraw] = useState(0);
  const wanted = at.map((t) => t.toFixed(2)).join(',');

  useEffect(() => {
    if (!uri || wanted === '') return;
    let active = true;
    for (const time of wanted.split(',')) {
      const key = `${uri}@${time}@${height}`;
      if (cache.has(key)) continue;
      queue = queue.then(async () => {
        if (!active || cache.has(key)) return;
        const picture = await grab(uri, Number(time), height);
        if (picture) cache.set(key, picture);
        if (active) redraw((n) => n + 1);
      });
    }
    return () => {
      active = false;
    };
  }, [uri, wanted, height]);

  return at.map((t) => cache.get(`${uri}@${t.toFixed(2)}@${height}`) ?? null);
}
