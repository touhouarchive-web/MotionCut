import { NavigationBar } from 'expo-navigation-bar';
import * as ScreenOrientation from 'expo-screen-orientation';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { Platform, StyleSheet } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { initialWindowMetrics, SafeAreaProvider } from 'react-native-safe-area-context';

import { EditorScreen } from '@/app/EditorScreen';
import { HomeScreen } from '@/app/home/HomeScreen';
import { installErrorLog } from '@/app/lib/errorLog';
import { ReportErrors } from '@/app/lib/ReportErrors';
import { useNavigation } from '@/app/navigation';
import { useStartup } from '@/app/startup';
import { ErrorBoundary } from '@/ui';

installErrorLog();
SplashScreen.preventAutoHideAsync().catch(() => undefined);

export default function App() {
  const ready = useStartup();

  useEffect(() => {
    if (Platform.OS === 'web') return;
    ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.PORTRAIT_UP).catch(() => undefined);
  }, []);

  useEffect(() => {
    if (ready) SplashScreen.hideAsync().catch(() => undefined);
  }, [ready]);

  if (!ready) return null;
  return (
    <GestureHandlerRootView style={styles.root}>
      <SafeAreaProvider initialMetrics={initialWindowMetrics}>
        <StatusBar style="light" />
        <NavigationBar style="light" />
        <ErrorBoundary name="MotionCut">
          <ReportErrors where="app">
            <Screens />
          </ReportErrors>
        </ErrorBoundary>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

function Screens() {
  const screen = useNavigation((s) => s.screen);
  return screen === 'editor' ? <EditorScreen /> : <HomeScreen />;
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#0F0F0F' },
});
