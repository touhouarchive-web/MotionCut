import { create } from 'zustand';

import type { ActionMenuItem, ConfirmOptions, NumberPromptOptions, TextPromptOptions, ToastOptions } from '../props';

export type ColorPickerRequest = {
  title: string;
  value: string;
  onChange: (hex: string) => void;
  onBegin?: () => void;
  onEnd?: (hex: string) => void;
  alpha?: boolean;
  onPickFromCanvas?: () => Promise<string | null>;
  onClose?: () => void;
};

export type Dialog =
  | { kind: 'confirm'; options: ConfirmOptions; done: (ok: boolean) => void }
  | { kind: 'text'; options: TextPromptOptions; done: (text: string | null) => void }
  | { kind: 'number'; options: NumberPromptOptions; done: (value: number | null) => void }
  | { kind: 'menu'; title?: string; items: readonly ActionMenuItem[]; done: () => void };
export type DialogEntry = Dialog & { id: number };

export type ToastEntry = ToastOptions & { id: number; message: string };

type OverlayState = {
  dialogs: DialogEntry[];
  toast: ToastEntry | null;
  /** Distance of toasts from the bottom of the screen; null = just above the bottom bar. */
  toastBottom: number | null;
  picker: (ColorPickerRequest & { id: number }) | null;
};

/** What <UIHosts/> shows. Everything outside React talks to it through here. */
export const useOverlayStore = create<OverlayState>(() => ({ dialogs: [], toast: null, toastBottom: null, picker: null }));

let nextId = 1;
export const overlayId = () => nextId++;

export function openDialog(dialog: Dialog): number {
  const id = overlayId();
  useOverlayStore.setState((s) => ({ dialogs: [...s.dialogs, { ...dialog, id }] }));
  return id;
}

export function closeDialog(id: number): void {
  useOverlayStore.setState((s) => ({ dialogs: s.dialogs.filter((d) => d.id !== id) }));
}
