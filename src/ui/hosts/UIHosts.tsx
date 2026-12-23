import { StyleSheet, View } from 'react-native';

import { ColorPickerHost } from './ColorPickerHost';
import { ConfirmDialog } from './ConfirmDialog';
import { MenuDialog } from './MenuDialog';
import { NumberPromptCard } from './NumberPromptCard';
import type { DialogEntry } from './overlayStore';
import { useOverlayStore } from './overlayStore';
import { PromptCard } from './PromptCard';
import { ToastHost } from './ToastHost';

function DialogView({ dialog }: { dialog: DialogEntry }) {
  switch (dialog.kind) {
    case 'confirm':
      return <ConfirmDialog options={dialog.options} done={dialog.done} />;
    case 'text':
      return <PromptCard options={dialog.options} onSubmit={dialog.done} onCancel={() => dialog.done(null)} />;
    case 'number':
      return <NumberPromptCard options={dialog.options} done={dialog.done} />;
    case 'menu':
      return <MenuDialog title={dialog.title} items={dialog.items} done={dialog.done} />;
  }
}

/** Colour picker, dialogs, menus and toasts. Mount once, after everything else. */
export function UIHosts() {
  const dialogs = useOverlayStore((s) => s.dialogs);
  return (
    <View pointerEvents="box-none" style={styles.root}>
      <ColorPickerHost />
      {dialogs.map((dialog) => (
        <DialogView key={dialog.id} dialog={dialog} />
      ))}
      <ToastHost />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { ...StyleSheet.absoluteFill, zIndex: 100 },
});
