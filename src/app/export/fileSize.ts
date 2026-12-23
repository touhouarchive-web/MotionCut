import { File } from 'expo-file-system';

/** Bytes, or null when the file can't be read (a gallery URI, for example). */
export function fileSize(uri: string): number | null {
  try {
    const file = new File(uri);
    return file.exists && file.size > 0 ? file.size : null;
  } catch {
    return null;
  }
}
