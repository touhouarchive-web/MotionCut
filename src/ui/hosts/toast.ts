import { useEffect } from 'react';

import { useProjectStore } from '@/engine/useProjectStore';

import type { ToastOptions } from '../props';
import { overlayId, useOverlayStore } from './overlayStore';

/** Short message over the bottom of the screen. A new one replaces the old one. */
export function toast(message: string, options: ToastOptions = {}): void {
  const id = overlayId();
  useOverlayStore.setState({ toast: { ...options, message, id } });
  if (!options.action) return;
  // "Undo" is about the change just made. After the next edit it would take back something else.
  const off = useProjectStore.subscribe((s, before) => {
    if (s.project === before.project) return;
    off();
    if (useOverlayStore.getState().toast?.id === id) useOverlayStore.setState({ toast: null });
  });
}

/** While mounted, toasts appear `bottom` dp above the screen's edge, clear of the controls down there. */
export function useToastPlace(bottom: number | null): void {
  useEffect(() => {
    useOverlayStore.setState({ toastBottom: bottom });
    return () => {
      // During a layout switch the next layout has already named its own place.
      if (useOverlayStore.getState().toastBottom === bottom) useOverlayStore.setState({ toastBottom: null });
    };
  }, [bottom]);
}
