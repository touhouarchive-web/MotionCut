/** Turns technical failures into sentences a user can act on. Pure. */

export const errorMessage = (e: unknown): string =>
  e instanceof Error ? e.message : typeof e === 'string' ? e : 'Unknown error';

/** "1:05" or "0:04.2" for short times. */
export function clockText(seconds: number): string {
  const s = Math.max(0, seconds);
  const minutes = Math.floor(s / 60);
  const rest = Math.floor(s - minutes * 60);
  return `${minutes}:${String(rest).padStart(2, '0')}`;
}

const PATTERNS: [RegExp, string][] = [
  [/ENOSPC|no space|not enough free storage|disk full/i, "There isn't enough free storage on this phone."],
  [/graphics memory|out of memory|OutOfMemory|bad_alloc/i, 'The phone ran out of memory. Close other apps or pick a lower resolution.'],
  [/composition audio|audio (?:de|en)coder/i, 'The sound of one of your clips could not be mixed.'],
  [/eglSwapBuffer|encoder|muxer/i, "The phone's video encoder stopped. Pick a lower resolution and try again."],
  [/took too long|decod|codec|no picture/i, 'One of your videos could not be read.'],
];

/** One readable sentence, with the technical text after it for bug reports. */
export function readableError(e: unknown): Error {
  const raw = errorMessage(e).trim();
  // Messages written for people end in a full stop and don't mention Java classes.
  if (/^[A-Z“].*[.!?]$/s.test(raw) && !/\b(?:java|android|jsi|std)\b[.:]/i.test(raw)) return e instanceof Error ? e : new Error(raw);
  const found = PATTERNS.find(([pattern]) => pattern.test(raw));
  const sentence = found?.[1] ?? 'Something went wrong while exporting.';
  const detail = raw.replace(/\s+/g, ' ').slice(0, 300);
  return new Error(detail ? `${sentence}\n\n${detail}` : sentence);
}

/** True when the sound was the problem; copies in a simpler format may help. */
export function isAudioFailure(e: unknown): boolean {
  return /composition audio|audio (?:de|en)coder/i.test(errorMessage(e));
}

export function isAbort(e: unknown): boolean {
  return e instanceof Error && (e.name === 'AbortError' || e.message === 'Export cancelled');
}

export function clipFailure(name: string, seconds: number, cause: unknown): Error {
  const detail = errorMessage(cause).replace(/\s+/g, ' ').slice(0, 300);
  return new Error(`“${name}” could not be read at ${clockText(seconds)}. Try replacing the clip.\n\n${detail}`);
}
