import type { ConfirmOptions } from '../props';
import { closeDialog, openDialog } from './overlayStore';

/** Resolves true only if the confirm button was pressed. */
export function confirm(options: ConfirmOptions): Promise<boolean> {
  return new Promise((resolve) => {
    const id = openDialog({
      kind: 'confirm',
      options,
      done: (ok) => {
        closeDialog(id);
        resolve(ok);
      },
    });
  });
}
