import { useEffect, useRef } from 'react';

import { closeDialog, openDialog, useOverlayStore } from './hosts/overlayStore';
import type { ActionMenuProps } from './props';

/** Declarative form of showMenu(). It draws in <UIHosts/>, so it works at any depth. */
export function ActionMenu({ visible, onClose, title, items }: ActionMenuProps) {
  const id = useRef<number | null>(null);
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!visible) return;
    const opened = openDialog({ kind: 'menu', items: [], done: () => close.current() });
    id.current = opened;
    return () => {
      id.current = null;
      closeDialog(opened);
    };
  }, [visible]);

  useEffect(() => {
    if (!visible) return;
    useOverlayStore.setState((s) => ({
      dialogs: s.dialogs.map((d) => (d.id === id.current && d.kind === 'menu' ? { ...d, title, items } : d)),
    }));
  }, [visible, title, items]);

  return null;
}
