import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { useLayoutModeStore } from '@/engine/layoutModeStore';
import { Button, Sheet, tokens, Txt, useTheme } from '@/ui';

import { copyText } from '../lib/clipboard';
import { diagnosticsText, versionLabel } from '../lib/diagnostics';
import { InterfaceChoice } from './InterfaceChoice';
import { LICENCES } from './licences';

/** Home → gear: starting interface, diagnostics, about. */
export function SettingsSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const theme = useTheme();
  const mode = useLayoutModeStore((s) => s.mode);
  const setMode = useLayoutModeStore((s) => s.setMode);
  const [showLicences, setShowLicences] = useState(false);

  return (
    <Sheet visible={visible} onClose={onClose} title="Settings" height={0.72} dim testID="settings-sheet">
      <View style={styles.body}>
        <View style={styles.group}>
          <Txt size="sm" dim>
            Editing interface
          </Txt>
          <InterfaceChoice value={mode} onChange={setMode} />
          <Txt size="sm" color={theme.textFaint}>
            Projects open in this one. The switch at the top of the editor changes it too.
          </Txt>
        </View>

        <View style={styles.group}>
          <Txt size="sm" dim>
            Help
          </Txt>
          <Txt size="md">
            If something goes wrong, copy the diagnostics and paste them into your report. They hold the app
            version, your phone model, the last error and the playback log.
          </Txt>
          <Button
            label="Copy diagnostics"
            icon="lucide:copy"
            full
            onPress={() => copyText(diagnosticsText())}
            testID="copy-diagnostics"
          />
        </View>

        <View style={styles.group}>
          <Txt size="sm" dim>
            About
          </Txt>
          <Txt size="md">MotionCut {versionLabel}</Txt>
          <Txt size="sm" dim>
            An independent editor. It is not made or endorsed by the makers of CapCut or Alight Motion.
          </Txt>
          <Button
            label={showLicences ? 'Hide open-source licences' : 'Open-source licences'}
            icon={showLicences ? 'lucide:chevron-up' : 'lucide:chevron-down'}
            variant="ghost"
            size="sm"
            onPress={() => setShowLicences((v) => !v)}
            testID="toggle-licences"
          />
          {showLicences
            ? LICENCES.map((item) => (
                <View key={item.name} style={[styles.licence, { borderBottomColor: theme.line }]}>
                  <Txt size="sm" style={styles.licenceName}>
                    {item.name}
                  </Txt>
                  <Txt size="sm" dim>
                    {item.licence}
                  </Txt>
                </View>
              ))
            : null}
        </View>
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  body: { gap: tokens.space.xl, paddingBottom: tokens.space.xl },
  group: { gap: tokens.space.sm },
  licence: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: tokens.space.md,
    paddingVertical: tokens.space.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  licenceName: { flex: 1 },
});
