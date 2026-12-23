import type { NumberPromptOptions } from '../props';
import { closeDialog, openDialog } from './overlayStore';

export function promptNumber(options: NumberPromptOptions): Promise<number | null> {
  return new Promise((resolve) => {
    const id = openDialog({
      kind: 'number',
      options,
      done: (value) => {
        closeDialog(id);
        resolve(value);
      },
    });
  });
}
