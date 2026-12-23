import { beforeEach, describe, expect, it, vi } from 'vitest';

/** What is on disk outlives the modules. */
const disk = vi.hoisted(() => ({ favouriteEffects: ['glow'] as string[], recentEffects: [] as string[] }));
vi.mock('@/media/persistence', () => ({
  loadSettings: async () => ({ ...disk }),
  saveSettings: async (patch: Partial<typeof disk>) => void Object.assign(disk, patch),
}));

/** The app as it is after a start. */
const start = async () => {
  vi.resetModules();
  return import('./menuStore');
};

describe('favourites and recent effects', () => {
  beforeEach(() => Object.assign(disk, { favouriteEffects: ['glow'], recentEffects: [] }));

  it('survive a restart, newest first', async () => {
    const before = await start();
    await before.toggleFavourite('look:afterglow');
    await before.rememberUse('petals');
    await before.rememberUse('glow');
    await before.rememberUse('petals');

    const after = await start();
    expect(after.useMenuStore.getState()).toMatchObject({ favourites: [], loaded: false });
    await after.loadMenu();
    expect(after.useMenuStore.getState()).toEqual({ favourites: ['look:afterglow', 'glow'], recent: ['petals', 'glow'], loaded: true });
  });

  it('keep what was saved when something is tapped before it has been read', async () => {
    const app = await start();
    await app.toggleFavourite('vhs');
    expect(disk.favouriteEffects).toEqual(['vhs', 'glow']);
    await app.toggleFavourite('glow');
    expect(disk.favouriteEffects).toEqual(['vhs']);
  });

  it('remember a limited number', async () => {
    const app = await start();
    for (let i = 0; i < 40; i++) await app.rememberUse(`e${i}`);
    expect(disk.recentEffects).toHaveLength(24);
    expect(disk.recentEffects[0]).toBe('e39');
  });
});
