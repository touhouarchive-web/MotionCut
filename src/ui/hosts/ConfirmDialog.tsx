import { StyleSheet, View } from 'react-native';

import { Button } from '../Button';
import type { ConfirmOptions } from '../props';
import { tokens } from '../tokens';
import { Txt } from '../Txt';
import { DialogFrame } from './DialogFrame';

export function ConfirmDialog({ options, done }: { options: ConfirmOptions; done: (ok: boolean) => void }) {
  const { title, message, confirmLabel, cancelLabel = 'Cancel', destructive } = options;
  return (
    <DialogFrame placement="center" onDismiss={() => done(false)} label={title}>
      <View style={styles.body}>
        <Txt size="lg" weight="semibold">
          {title}
        </Txt>
        {message ? (
          <Txt dim style={styles.message}>
            {message}
          </Txt>
        ) : null}
        <View style={styles.row}>
          <Button label={cancelLabel} onPress={() => done(false)} style={styles.button} />
          <Button
            label={confirmLabel ?? (destructive ? 'Delete' : 'OK')}
            variant={destructive ? 'danger' : 'primary'}
            onPress={() => done(true)}
            style={styles.button}
            testID="confirm-ok"
          />
        </View>
      </View>
    </DialogFrame>
  );
}

const styles = StyleSheet.create({
  body: { padding: tokens.space.lg, gap: tokens.space.sm },
  message: { lineHeight: 19 },
  row: { flexDirection: 'row', gap: tokens.space.sm, marginTop: tokens.space.sm },
  button: { flex: 1 },
});
