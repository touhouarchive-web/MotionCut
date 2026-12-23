/** `file://` URI → absolute path, which is what the native media APIs want. */
export function toPath(uri: string): string {
  if (!uri.startsWith('file://')) return uri;
  const raw = uri.slice('file://'.length);
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

/** Absolute path or URI → `file://` URI. */
export function toUri(pathOrUri: string): string {
  if (/^[a-z][a-z0-9+.-]*:/i.test(pathOrUri)) return pathOrUri;
  return `file://${pathOrUri.split('/').map(encodeURIComponent).join('/')}`;
}
