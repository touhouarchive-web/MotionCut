import Constants from 'expo-constants';
import { Dimensions, PixelRatio, Platform } from 'react-native';

import { useLayoutModeStore } from '@/engine/layoutModeStore';
import { mediaLogText } from '@/media/playback/log';

import { lastError } from './errorLog';
import { crashedSession } from './sessionLog';

export const appVersion = Constants.expoConfig?.version ?? 'unknown';
export const appBuild = Constants.expoConfig?.android?.versionCode ?? null;
export const versionLabel = appBuild === null ? appVersion : `${appVersion} (${appBuild})`;

function device(): string {
  if (Platform.OS === 'android') {
    const c = Platform.constants;
    return `${c.Manufacturer} ${c.Model}, Android ${c.Release} (API ${c.Version})`;
  }
  return `${Platform.OS} ${String(Platform.Version ?? '')}`.trim();
}

const time = (at: number) => new Date(at).toISOString();

/** Plain text for pasting into a bug report. */
export function diagnosticsText(): string {
  const screen = Dimensions.get('screen');
  const error = lastError();
  const crash = crashedSession();
  return [
    `MotionCut ${versionLabel}${__DEV__ ? ' dev' : ''}`,
    `Device: ${device()}`,
    `Screen: ${Math.round(screen.width)}x${Math.round(screen.height)} dp @${PixelRatio.get()}`,
    `Interface: ${useLayoutModeStore.getState().mode}`,
    `Time: ${time(Date.now())}`,
    '',
    '--- Last error ---',
    error
      ? [
          `${time(error.at)} [${error.where}]${error.fatal ? ' FATAL' : ''}`,
          error.message,
          error.stack ?? '',
        ].join('\n')
      : 'none',
    '',
    '--- Media log ---',
    mediaLogText() || 'empty',
    ...(crash
      ? [
          '',
          '--- Previous session ended while on screen ---',
          `Started ${time(crash.startedAt)}, last seen ${time(crash.savedAt)}`,
          crash.log || 'empty media log',
        ]
      : []),
  ].join('\n');
}
