import { describe, expect, it } from 'vitest';

import { EMOJI } from './emoji';

describe('emoji', () => {
  it('has a character, a name to search by, and no doubles', () => {
    expect(EMOJI.length).toBeGreaterThan(150);
    for (const e of EMOJI) {
      expect(e.name, e.char).toMatch(/^[a-z ]+$/);
      expect(e.char, e.name).toMatch(/\p{Extended_Pictographic}/u);
    }
    expect(new Set(EMOJI.map((e) => e.char)).size).toBe(EMOJI.length);
  });
});
