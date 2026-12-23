/** File names and the form in which media paths are stored. Pure. */
import type { AssetKind, MediaAsset, Project } from '@/engine/types';

export const PROJECTS_FOLDER = 'projects';
export const MEDIA_FOLDER = 'media';
export const PROJECT_FILE = 'project.json';

const DEFAULT_EXTENSION: Record<AssetKind, string> = { video: 'mp4', image: 'jpg', audio: 'm4a' };

const MIME_EXTENSION: Record<string, string> = {
  'video/mp4': 'mp4',
  'video/quicktime': 'mov',
  'video/3gpp': '3gp',
  'video/webm': 'webm',
  'video/x-matroska': 'mkv',
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/bmp': 'bmp',
  'image/heic': 'heic',
  'image/heif': 'heic',
  'image/avif': 'avif',
  'audio/mpeg': 'mp3',
  'audio/mp3': 'mp3',
  'audio/mp4': 'm4a',
  'audio/x-m4a': 'm4a',
  'audio/m4a': 'm4a',
  'audio/aac': 'aac',
  'audio/aac-adts': 'aac',
  'audio/wav': 'wav',
  'audio/x-wav': 'wav',
  'audio/vnd.wave': 'wav',
  'audio/flac': 'flac',
  'audio/x-flac': 'flac',
  'audio/ogg': 'ogg',
  'audio/opus': 'opus',
  'audio/3gpp': '3gp',
  'audio/amr': 'amr',
};

function decode(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

/** Last path segment of a URI or path, readable. */
export function baseName(uri: string): string {
  const path = uri.split(/[?#]/)[0]!.replace(/\/+$/, '');
  return decode(path.slice(path.lastIndexOf('/') + 1));
}

/** Lower-case extension without the dot, or '' if there is no plausible one. */
export function extensionOf(name: string): string {
  const match = /\.([a-z0-9]{2,5})$/i.exec(name.trim());
  return match ? match[1]!.toLowerCase() : '';
}

/**
 * Extension for our own copy. The MIME type is trusted over the name, because
 * pickers hand out names such as "1000012345" or "clip.mp4.jpg".
 */
export function mediaExtension(kind: AssetKind, name: string | null | undefined, mime: string | null | undefined): string {
  const byMime = mime ? MIME_EXTENSION[mime.toLowerCase().split(';')[0]!.trim()] : undefined;
  return byMime ?? (extensionOf(name ?? '') || DEFAULT_EXTENSION[kind]);
}

/** Name to show for a file: no extension, no path, not too long, never empty. */
export function displayName(name: string | null | undefined, fallback: string): string {
  const clean = decode(name ?? '')
    .replace(/^.*[\\/]/, '')
    // Control characters and the marks that reverse text direction.
    .replace(/[\u0000-\u001f\u007f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '')
    .replace(/\.[a-z0-9]{2,5}$/i, '')
    .trim();
  if (clean === '') return fallback;
  const letters = Array.from(clean);
  return letters.length > 60 ? `${letters.slice(0, 59).join('')}…` : clean;
}

/** A file name that every gallery and share target accepts. */
export function exportFileName(projectName: string, at: Date): string {
  const two = (n: number) => String(n).padStart(2, '0');
  const stamp = `${at.getFullYear()}${two(at.getMonth() + 1)}${two(at.getDate())}_${two(at.getHours())}${two(at.getMinutes())}${two(at.getSeconds())}`;
  const name = projectName
    .normalize('NFC')
    .replace(/[^\p{L}\p{N} _-]+/gu, ' ')
    .replace(/[\s_]+/g, '_')
    .replace(/^_|_$/g, '');
  const short = Array.from(name).slice(0, 40).join('');
  return `${short || 'MotionCut'}_${stamp}.mp4`;
}

const hasScheme = (uri: string): boolean => /^[a-z][a-z0-9+.-]*:/i.test(uri);
const withSlash = (uri: string): string => (uri.endsWith('/') ? uri : `${uri}/`);

/**
 * Media inside the project's folder is stored relative to it ('media/x.mp4'):
 * the app's own folder can move between installs. `folder` is a file:// URI.
 */
export function toStoredUri(uri: string, folder: string): string {
  const base = withSlash(folder);
  if (uri.startsWith(base)) return uri.slice(base.length);
  // The same folder, written with or without percent-encoding.
  const plain = decode(uri);
  const plainBase = decode(base);
  return plain.startsWith(plainBase) ? plain.slice(plainBase.length) : uri;
}

export function fromStoredUri(stored: string, folder: string): string {
  const base = withSlash(folder);
  if (!hasScheme(stored)) return base + stored.split('/').map((part) => encodeURIComponent(decode(part))).join('/');
  // An absolute path from an older install, or from the project this one was copied from.
  const old = /\/projects\/[^/]+\/(media\/[^/]+)$/.exec(stored);
  return old && !stored.startsWith(base) ? base + old[1]! : stored;
}

function mapUris(project: Project, change: (uri: string) => string): Project {
  const assets: Record<string, MediaAsset> = {};
  for (const [id, asset] of Object.entries(project.assets)) assets[id] = { ...asset, uri: change(asset.uri) };
  return { ...project, assets };
}

/** The text of project.json. */
export function serialiseProject(project: Project, folder: string): string {
  return JSON.stringify(mapUris(project, (uri) => toStoredUri(uri, folder)));
}

/**
 * Reads the text of project.json. `validate` is the engine's validateProject;
 * null means that this isn't a project.
 */
export function parseProject(text: string, folder: string, validate: (json: unknown) => Project | null): Project | null {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return null;
  }
  const project = validate(json);
  return project && mapUris(project, (uri) => fromStoredUri(uri, folder));
}

/** "Trip" → "Trip copy" → "Trip copy 2" ... */
export function copyName(name: string, taken: string[]): string {
  const base = name.replace(/ copy(?: \d+)?$/, '');
  const used = new Set(taken);
  for (let n = 1; ; n++) {
    const candidate = n === 1 ? `${base} copy` : `${base} copy ${n}`;
    if (!used.has(candidate)) return candidate;
  }
}

/** Files in the media folder that no asset refers to. */
export function unusedFiles(names: string[], project: Project): string[] {
  const used = new Set(Object.values(project.assets).map((a) => baseName(a.uri)));
  return names.filter((name) => !used.has(decode(name)));
}
