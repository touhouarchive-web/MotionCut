import { describe, expect, it } from 'vitest';

import { relativeTime } from './relativeTime';

const now = new Date(2026, 11, 23, 15, 0, 0).getTime();
const at = (y: number, mo: number, d: number, h = 12, mi = 0) => new Date(y, mo, d, h, mi).getTime();

describe('relativeTime', () => {
  it('uses the shortest true wording', () => {
    expect(relativeTime(now - 20_000, now)).toBe('Just now');
    expect(relativeTime(now + 5_000, now)).toBe('Just now');
    expect(relativeTime(now - 5 * 60_000, now)).toBe('5 min ago');
    expect(relativeTime(at(2026, 11, 23, 11, 30), now)).toBe('3 h ago');
    expect(relativeTime(at(2026, 11, 22, 23, 50), now)).toBe('Yesterday');
    expect(relativeTime(at(2026, 11, 20), now)).toBe('3 days ago');
    expect(relativeTime(at(2026, 10, 2), now)).toBe('2 Nov');
    expect(relativeTime(at(2025, 2, 12), now)).toBe('12 Mar 2025');
  });

  it('counts minutes, not days, just after midnight', () => {
    expect(relativeTime(at(2026, 11, 22, 23, 50), at(2026, 11, 23, 0, 10))).toBe('20 min ago');
  });
});
