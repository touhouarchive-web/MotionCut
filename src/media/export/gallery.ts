import { Album, Asset, requestPermissionsAsync } from 'expo-media-library';
import { Platform } from 'react-native';

import { errorText, mediaLog } from '../playback/log';

export const ALBUM = 'MotionCut';

/**
 * Copies a finished video into the phone's gallery, in our own album.
 *
 * Android 11 and later let an app add its own files without any permission.
 * Older versions need the storage permission, iOS the "add photos" one.
 */
export async function saveToGallery(uri: string): Promise<void> {
  const needsPermission = Platform.OS !== 'android' || Number(Platform.Version) < 30;
  if (needsPermission) {
    const permission = await requestPermissionsAsync(true, ['video']);
    if (!permission.granted) {
      throw new Error('MotionCut may not save to your gallery. Allow access to photos and videos in the phone settings, then try again.');
    }
  }
  if (Platform.OS === 'android') {
    try {
      // Creates the file inside the album's folder, whether or not the album exists.
      await Album.create(ALBUM, [uri]);
    } catch (e) {
      const text = errorText(e);
      mediaLog('w', 'export', `album: ${text}`);
      // The video is in place by then; only looking up its album went wrong.
      if (/not found in the MediaStore|could not find album/i.test(text)) return;
      // Among the camera's videos, then.
      await Asset.create(uri);
    }
    return;
  }
  const album = await Album.get(ALBUM);
  if (album) await Asset.create(uri, album);
  else await Album.create(ALBUM, [uri]);
}
