import { describe, expect, it } from 'vitest';

import { readClosingMessage } from './galleryNote';

/** Node's own module, without needing its type package. */
async function readSource(path: string): Promise<string> {
  const fs = (await import('node:fs' as string)) as { readFileSync: (file: URL, encoding: 'utf8') => string };
  return fs.readFileSync(new URL(path, import.meta.url), 'utf8');
}

describe('readClosingMessage', () => {
  it('takes silence for success', () => {
    expect(readClosingMessage(null)).toEqual({ saved: true, note: null });
  });

  it('keeps other notes of a saved video', () => {
    const note = '“Beach” could not be read and is not in the video.';
    expect(readClosingMessage(note)).toEqual({ saved: true, note });
  });

  it('recognises the sentence the exporter writes when the gallery refuses the video', async () => {
    const source = await readSource('../../media/exporter.ts');
    const sentence = /notes\.add\('(It could not be saved[^']*)'\)/.exec(source)?.[1];
    expect(sentence).toBeTruthy();
    expect(readClosingMessage(sentence ?? '')).toEqual({ saved: false, note: null });
    expect(readClosingMessage(`2K at 30 fps is used. ${sentence}`)).toEqual({ saved: false, note: '2K at 30 fps is used.' });
  });
});
