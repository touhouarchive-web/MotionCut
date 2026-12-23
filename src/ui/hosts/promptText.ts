import type { TextPromptOptions } from '../props';
import { closeDialog, openDialog } from './overlayStore';

export function promptText(options: TextPromptOptions): Promise<string | null> {
  return new Promise((resolve) => {
    const id = openDialog({
      kind: 'text',
      options,
      done: (text) => {
        closeDialog(id);
        resolve(text);
      },
    });
  });
}
