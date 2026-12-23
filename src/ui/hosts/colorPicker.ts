import type { ColorPickerRequest } from './overlayStore';
import { overlayId, useOverlayStore } from './overlayStore';

export function openColorPicker(request: ColorPickerRequest): number {
  const id = overlayId();
  useOverlayStore.getState().picker?.onClose?.();
  useOverlayStore.setState({ picker: { ...request, id } });
  return id;
}

/** Closes the picker; with an id, only if that one is still open. */
export function closeColorPicker(id?: number): void {
  const { picker } = useOverlayStore.getState();
  if (!picker || (id !== undefined && picker.id !== id)) return;
  useOverlayStore.setState({ picker: null });
  picker.onClose?.();
}
