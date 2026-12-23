/**
 * The exporter keeps a finished video when the gallery refuses it, and says so
 * only in the text of its last progress message. galleryNote.test.ts checks that
 * the sentence is still the one it writes.
 */
const NOT_SAVED = /\s*It could not be saved to your gallery\.[^.]*\./;

/** Splits the exporter's closing message into "is it in the gallery" and the rest. */
export function readClosingMessage(message: string | null): { saved: boolean; note: string | null } {
  if (!message) return { saved: true, note: null };
  const saved = !NOT_SAVED.test(message);
  return { saved, note: message.replace(NOT_SAVED, '').trim() || null };
}
