/** Browser twin: a file input, and blob URLs instead of copies. */
import { createId } from '@/engine/ids';
import type { AssetKind, MediaAsset } from '@/engine/types';
import { displayName } from './export/files/paths';
import type { AssetService } from './types';

function chooseFiles(accept: string, multiple: boolean): Promise<File[]> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.multiple = multiple;
    input.style.display = 'none';
    const finish = (files: File[]) => {
      input.remove();
      resolve(files);
    };
    input.addEventListener('change', () => finish([...(input.files ?? [])]));
    input.addEventListener('cancel', () => finish([]));
    document.body.append(input);
    input.click();
  });
}

function loaded(element: HTMLMediaElement | HTMLImageElement, event: string, uri: string): Promise<void> {
  return new Promise((resolve, reject) => {
    element.addEventListener(event, () => resolve(), { once: true });
    element.addEventListener('error', () => reject(new Error('This browser cannot read the file.')), { once: true });
    element.src = uri;
  });
}

async function fromFile(file: File): Promise<MediaAsset> {
  const kind: AssetKind = file.type.startsWith('video/') ? 'video' : file.type.startsWith('audio/') ? 'audio' : 'image';
  const uri = URL.createObjectURL(file);
  const asset: MediaAsset = {
    id: createId('asset'), kind, name: displayName(file.name, 'File'), uri,
    width: 0, height: 0, duration: 0, hasAudio: kind === 'audio', rotation: 0, beats: null,
  };
  if (kind === 'image') {
    const image = new Image();
    await loaded(image, 'load', uri);
    return { ...asset, width: image.naturalWidth, height: image.naturalHeight };
  }
  const media = document.createElement(kind);
  media.preload = 'metadata';
  await loaded(media, 'loadedmetadata', uri);
  if (media instanceof HTMLVideoElement) {
    return { ...asset, width: media.videoWidth, height: media.videoHeight, duration: media.duration, hasAudio: true };
  }
  return { ...asset, duration: media.duration };
}

export const pickMedia: AssetService['pickMedia'] = async (kinds, multiple) => {
  const files = await chooseFiles(kinds.map((k) => `${k}/*`).join(','), multiple);
  return Promise.all(files.map(fromFile));
};

export const pickAudio: AssetService['pickAudio'] = async () => {
  const [file] = await chooseFiles('audio/*', false);
  return file ? fromFile(file) : null;
};

/** Blob URLs belong to the page, not to a project. */
export async function adoptMedia(asset: MediaAsset, known: MediaAsset[]): Promise<MediaAsset | null> {
  return known.find((k) => k.uri === asset.uri) ?? asset;
}

export const grabFrame: AssetService['grabFrame'] = async (asset, sourceTime) => {
  const video = document.createElement('video');
  video.muted = true;
  await loaded(video, 'loadeddata', asset.uri);
  await new Promise<void>((resolve) => {
    video.addEventListener('seeked', () => resolve(), { once: true });
    video.currentTime = Math.min(sourceTime, Math.max(0, asset.duration - 0.05)) + 0.001;
  });
  const canvas = document.createElement('canvas');
  canvas.width = video.videoWidth;
  canvas.height = video.videoHeight;
  canvas.getContext('2d')?.drawImage(video, 0, 0);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.95));
  if (!blob) throw new Error('This frame could not be read from the video.');
  return {
    id: createId('asset'), kind: 'image', name: `${asset.name} still`, uri: URL.createObjectURL(blob),
    width: canvas.width, height: canvas.height, duration: 0, hasAudio: false, rotation: 0, beats: null,
  };
};
