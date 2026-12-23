import { create } from 'zustand';

import { loadSettings, saveSettings } from '@/media/persistence';
import { errorText, mediaLog } from '@/media/playback/log';

const RECENT = 24;

type MenuStore = {
  /** Ids from the catalog, newest first. */
  favourites: string[];
  recent: string[];
  loaded: boolean;
};

/** Shared by both skins and kept in the app's settings: they belong to the user, not to a project. */
export const useMenuStore = create<MenuStore>()(() => ({ favourites: [], recent: [], loaded: false }));

let loading: Promise<void> | null = null;

/** Reads them once. Nothing may be written before, or it would replace what was saved. */
export function loadMenu(): Promise<void> {
  loading ??= loadSettings().then(
    ({ favouriteEffects, recentEffects }) => useMenuStore.setState({ favourites: favouriteEffects, recent: recentEffects, loaded: true }),
    (e: unknown) => {
      mediaLog('w', 'menus', errorText(e));
      useMenuStore.setState({ loaded: true });
    },
  );
  return loading;
}

async function change(next: (s: MenuStore) => Partial<MenuStore>): Promise<void> {
  await loadMenu();
  useMenuStore.setState(next);
  const { favourites, recent } = useMenuStore.getState();
  await saveSettings({ favouriteEffects: favourites, recentEffects: recent }).catch((e: unknown) => mediaLog('w', 'menus', errorText(e)));
}

const first = (id: string, list: readonly string[]) => [id, ...list.filter((other) => other !== id)];

export const toggleFavourite = (id: string): Promise<void> =>
  change((s) => ({ favourites: s.favourites.includes(id) ? s.favourites.filter((other) => other !== id) : first(id, s.favourites) }));

export const rememberUse = (id: string): Promise<void> => change((s) => ({ recent: first(id, s.recent).slice(0, RECENT) }));
