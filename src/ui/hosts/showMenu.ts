import type { ActionMenuItem } from '../props';
import { closeDialog, openDialog } from './overlayStore';

export function showMenu(options: { title?: string; items: readonly ActionMenuItem[]; onClose?: () => void }): void {
  const id = openDialog({
    kind: 'menu',
    title: options.title,
    items: options.items,
    done: () => {
      closeDialog(id);
      options.onClose?.();
    },
  });
}
