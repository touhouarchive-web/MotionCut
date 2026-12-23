/**
 * Bringing files into a project. Everything is copied into the project's own
 * folder, unchanged, because the pickers only lend us their files: the original
 * can be deleted, and access to it ends with the session.
 */
import { getDocumentAsync } from 'expo-document-picker';
import { File, Paths } from 'expo-file-system';
import {
  launchImageLibraryAsync,
  UIImagePickerPreferredAssetRepresentationMode,
  VideoExportPreset,
  type ImagePickerAsset,
} from 'expo-image-picker';

import { createId } from '@/engine/ids';
import type { AssetKind, MediaAsset } from '@/engine/types';
import { useProjectStore } from '@/engine/useProjectStore';
import { toast } from '@/ui/hosts/toast';
import { displayName, extensionOf, mediaExtension } from './export/files/paths';
import { audioFacts, imageFacts, videoFacts, type Facts, type Hints } from './export/files/media';
import { convertHeic } from './export/files/heic';
import { openBytes } from './bake/files';
import { grabFrameToFile } from './native/skiaVideo';
import { mediaFolder } from './persistence';
import { errorText, mediaLog } from './playback/log';
import type { AssetService } from './types';

type Source = {
  kind: AssetKind;
  uri: string;
  name: string | null;
  mime: string | null;
  hints: Hints;
};

const FALLBACK_NAME: Record<AssetKind, string> = { video: 'Video', image: 'Photo', audio: 'Sound' };

function targetFolder() {
  const project = useProjectStore.getState().project;
  if (!project) throw new Error('Open a project first.');
  return mediaFolder(project.id);
}

/** Takes over a file in our cache, or copies one that belongs to another app. */
async function bringIn(uri: string, target: File): Promise<void> {
  const source = new File(uri);
  try {
    if (uri.startsWith(Paths.cache.uri)) await source.move(target);
    else await source.copy(target);
  } catch (e) {
    if (/ENOSPC|no space/i.test(errorText(e)) || (Paths.availableDiskSpace > 0 && Paths.availableDiskSpace < 30e6)) {
      throw new Error("There isn't enough free storage on this phone.");
    }
    throw new Error('The file could not be copied.');
  }
}

async function importFile(source: Source, notes: string[]): Promise<MediaAsset> {
  const name = displayName(source.name, FALLBACK_NAME[source.kind]);
  const folder = targetFolder();
  let file = new File(folder, `${createId('m')}.${mediaExtension(source.kind, source.name, source.mime)}`);
  try {
    await bringIn(source.uri, file);
    if (file.size === 0) throw new Error('The file is empty.');
    let facts: Facts;
    if (source.kind === 'video') {
      const video = await videoFacts(file.uri, source.hints);
      facts = video.facts;
      if (video.hdr) notes.push(`“${name}” is an HDR video. Its colours will look paler here than in your gallery.`);
    } else if (source.kind === 'audio') {
      facts = await audioFacts(file.uri);
    } else {
      let found = await imageFacts(file.uri);
      if (!found) {
        const converted = await convertHeic(file, folder);
        if (converted) {
          file.delete();
          file = converted;
          found = await imageFacts(file.uri);
        }
      }
      if (!found) throw new Error('This picture format is not supported. Save it as JPEG or PNG first.');
      facts = found;
    }
    mediaLog('i', 'import', `${source.kind} ${file.name} ${facts.width}x${facts.height} ${facts.duration.toFixed(2)}s r${facts.rotation} ${facts.hasAudio ? 'sound' : 'silent'}`);
    return { id: createId('asset'), kind: source.kind, name, uri: file.uri, ...facts, beats: null };
  } catch (e) {
    try {
      if (file.exists) file.delete();
    } catch {
      // It will be tidied up when the project is opened next.
    }
    mediaLog('w', 'import', `${source.kind} ${extensionOf(source.name ?? '')} ${source.mime ?? ''}: ${errorText(e)}`);
    throw new Error(`“${name}”: ${errorText(e)}`);
  }
}

/** Imports one after another, in the order picked. Throws only if none of them worked. */
async function importAll(sources: Source[]): Promise<MediaAsset[]> {
  const done: MediaAsset[] = [];
  const problems: string[] = [];
  const notes: string[] = [];
  for (const source of sources) {
    try {
      done.push(await importFile(source, notes));
    } catch (e) {
      problems.push(errorText(e));
    }
  }
  if (problems.length > 0 && done.length === 0) throw new Error(problems[0]);
  if (problems.length === 1) toast(problems[0]!, { kind: 'error' });
  else if (problems.length > 1) toast(`${problems.length} files could not be added`, { kind: 'error' });
  else if (notes.length === 1) toast(notes[0]!, { duration: 5000 });
  else if (notes.length > 1) toast(`${notes.length} of these are HDR videos. Their colours will look paler here than in your gallery.`, { duration: 5000 });
  return done;
}

function kindOf(asset: ImagePickerAsset): AssetKind {
  if (asset.type === 'video' || asset.type === 'pairedVideo') return 'video';
  if (asset.type === 'image' || asset.type === 'livePhoto') return 'image';
  if (asset.mimeType?.startsWith('video/')) return 'video';
  return ['mp4', 'mov', 'webm', 'mkv', '3gp', 'm4v'].includes(extensionOf(asset.fileName ?? asset.uri)) ? 'video' : 'image';
}

export const pickMedia: AssetService['pickMedia'] = async (kinds, multiple) => {
  targetFolder();
  let picked;
  try {
    // Android's photo picker runs outside our app and needs no permission.
    picked = await launchImageLibraryAsync({
      mediaTypes: kinds.map((k) => (k === 'video' ? 'videos' : 'images')),
      allowsMultipleSelection: multiple,
      orderedSelection: multiple,
      // Below 1 the picker would compress photos again.
      quality: 1,
      exif: false,
      videoExportPreset: VideoExportPreset.Passthrough,
      preferredAssetRepresentationMode: UIImagePickerPreferredAssetRepresentationMode.Compatible,
      shouldDownloadFromNetwork: true,
    });
  } catch (e) {
    mediaLog('w', 'import', `picker: ${errorText(e)}`);
    throw new Error('One of these files could not be read. Try adding them one at a time.');
  }
  if (picked.canceled) return [];
  return importAll(
    picked.assets.map((asset) => ({
      kind: kindOf(asset),
      uri: asset.uri,
      name: asset.fileName ?? null,
      mime: asset.mimeType ?? null,
      hints: {
        width: asset.width,
        height: asset.height,
        durationMs: asset.duration ?? null,
        // Android adds this; the typings don't mention it.
        rotation: (asset as { rotation?: number }).rotation ?? 0,
      },
    })),
  );
};

export const pickAudio: AssetService['pickAudio'] = async () => {
  targetFolder();
  const picked = await getDocumentAsync({ type: ['audio/*', 'application/ogg'], copyToCacheDirectory: true, multiple: false });
  const asset = picked.canceled ? undefined : picked.assets[0];
  if (!asset) return null;
  const [sound] = await importAll([
    { kind: 'audio', uri: asset.uri, name: asset.name, mime: asset.mimeType ?? null, hints: {} },
  ]);
  return sound ?? null;
};

const PROBE = 64 * 1024;

/** Same length and the same bytes at the start, in the middle and at the end. Reading a whole video would take too long. */
function sameContent(a: File, b: File): boolean {
  if (!a.exists || !b.exists || a.size !== b.size) return false;
  const [one, two] = [openBytes(a.uri), openBytes(b.uri)];
  try {
    return [0, Math.floor(a.size / 2), Math.max(0, a.size - PROBE)].every((offset) => {
      const [x, y] = [one.read(offset, PROBE), two.read(offset, PROBE)];
      return x.length === y.length && x.every((byte, i) => byte === y[i]);
    });
  } finally {
    one.close();
    two.close();
  }
}

/**
 * Brings a media file of another project into the open one. Returns the asset with its
 * new place, or the one of `known` that holds the same file, or null if the file is gone.
 */
export async function adoptMedia(asset: MediaAsset, known: MediaAsset[]): Promise<MediaAsset | null> {
  const original = new File(asset.uri);
  if (!original.exists) return null;
  const same = known.find((k) => k.kind === asset.kind && sameContent(original, new File(k.uri)));
  if (same) return same;
  const copy = new File(targetFolder(), `${createId('m')}.${mediaExtension(asset.kind, asset.uri, null)}`);
  await bringIn(asset.uri, copy);
  return { ...asset, uri: copy.uri };
}

export const grabFrame: AssetService['grabFrame'] = async (asset, sourceTime) => {
  if (asset.kind !== 'video') throw new Error('Only videos have frames to grab.');
  const file = new File(targetFolder(), `${createId('m')}.jpg`);
  try {
    const time = Math.min(Math.max(0, sourceTime), Math.max(0, asset.duration - 1 / 120));
    const size = await grabFrameToFile(asset.uri, time, file.uri, { format: 'jpeg', quality: 95 });
    return {
      id: createId('asset'),
      kind: 'image',
      name: `${asset.name} still`,
      uri: file.uri,
      width: size.width,
      height: size.height,
      duration: 0,
      hasAudio: false,
      rotation: 0,
      beats: null,
    };
  } catch (e) {
    if (file.exists) file.delete();
    mediaLog('w', 'import', `frame at ${sourceTime.toFixed(2)}s: ${errorText(e)}`);
    throw new Error('This frame could not be read from the video.');
  }
};
