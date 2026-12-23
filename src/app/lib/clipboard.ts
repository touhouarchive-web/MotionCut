import { setStringAsync } from 'expo-clipboard';

import { toast } from '@/ui';

import { recordError } from './errorLog';

export function copyText(text: string): void {
  setStringAsync(text).then(
    () => toast('Copied', { kind: 'success' }),
    (error: unknown) => {
      recordError(error, 'copy');
      toast('Copying did not work', { kind: 'error' });
    },
  );
}
