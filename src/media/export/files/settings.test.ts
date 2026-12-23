import { describe, expect, it } from 'vitest';
import { NO_SETTINGS, readSettings } from './settings';

describe('readSettings', () => {
  it('reads what was saved', () => {
    const settings = {
      layoutMode: 'alight_motion',
      exportSettings: { resolution: 1080, fps: 60, quality: 'high' },
      stylePresets: [{ name: 'Neon' }],
      favouriteEffects: ['glow', 'filter:noir'],
      recentEffects: ['look:afterglow'],
    };
    expect(readSettings(JSON.parse(JSON.stringify(settings)))).toEqual(settings);
  });

  it('drops what makes no sense', () => {
    for (const bad of [null, 5, 'x', [], {}]) expect(readSettings(bad)).toEqual(NO_SETTINGS);
    expect(readSettings({ layoutMode: 'imovie', exportSettings: { resolution: '1080', fps: 30, quality: 'high' } })).toEqual(NO_SETTINGS);
    expect(readSettings({ exportSettings: { resolution: 720, fps: 30, quality: 'huge' } })).toEqual(NO_SETTINGS);
    expect(readSettings({ favouriteEffects: 'glow', recentEffects: [3, 'glow', null] })).toEqual({ ...NO_SETTINGS, recentEffects: ['glow'] });
  });
});
