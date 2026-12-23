import { useEffect, useRef } from 'react';

import { closeDialog, openDialog } from './hosts/overlayStore';
import type { TextPromptProps } from './props';

/** Declarative form of promptText(). It draws in <UIHosts/>. Options are read when it opens. */
export function TextPrompt({ visible, onSubmit, onCancel, ...options }: TextPromptProps) {
  const latest = useRef({ options, onSubmit, onCancel });
  useEffect(() => {
    latest.current = { options, onSubmit, onCancel };
  });

  useEffect(() => {
    if (!visible) return;
    const id = openDialog({
      kind: 'text',
      options: latest.current.options,
      done: (text) => {
        if (text === null) latest.current.onCancel();
        else latest.current.onSubmit(text);
      },
    });
    return () => closeDialog(id);
  }, [visible]);

  return null;
}
