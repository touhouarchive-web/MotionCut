import type { ToastOptions } from '../props';
import { overlayId, useOverlayStore } from './overlayStore';

/** Short message over the bottom of the screen. A new one replaces the old one. */
export function toast(message: string, options: ToastOptions = {}): void {
  useOverlayStore.setState({ toast: { ...options, message, id: overlayId() } });
}
