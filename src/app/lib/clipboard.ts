import { Clipboard } from 'react-native';

import { toast } from '@/ui';

/** React Native still ships its clipboard; no extra package is needed for copying text. */
export function copyText(text: string): void {
  Clipboard.setString(text);
  toast('Copied', { kind: 'success' });
}
