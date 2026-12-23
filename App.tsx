import { Canvas, Fill, LinearGradient, vec } from '@shopify/react-native-skia';
import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, useWindowDimensions } from 'react-native';

type Check = { name: string; ok: boolean; detail: string };

/** Loads each native module on the device and reports whether it works. */
async function runChecks(): Promise<Check[]> {
  const checks: [string, () => Promise<string>][] = [
    [
      'Skia offscreen GPU surface',
      async () => {
        const { Skia } = await import('@shopify/react-native-skia');
        const surface = Skia.Surface.MakeOffscreen(64, 64);
        if (!surface) throw new Error('no surface');
        surface.dispose();
        return 'ok';
      },
    ],
    [
      'Video encoder',
      async () => {
        const video = await import('@azzapp/react-native-skia-video');
        const configs = video.getValidEncoderConfigurations(1080, 1920, 60, 12_000_000);
        const decode = video.getDecodingCapabilitiesFor('video/avc');
        return `${JSON.stringify(configs)} decoders ${JSON.stringify(decode)}`;
      },
    ],
    [
      'Audio engine',
      async () => {
        const { OfflineAudioContext } = await import('react-native-audio-api');
        const buffer = await new OfflineAudioContext(1, 4410, 44100).startRendering();
        return `rendered ${buffer.length} samples`;
      },
    ],
    [
      'File storage',
      async () => {
        const { Paths } = await import('expo-file-system');
        return Paths.document.uri;
      },
    ],
  ];
  const results: Check[] = [];
  for (const [name, run] of checks) {
    try {
      results.push({ name, ok: true, detail: await run() });
    } catch (error) {
      results.push({ name, ok: false, detail: String(error) });
    }
  }
  return results;
}

export default function App() {
  const { width } = useWindowDimensions();
  const [checks, setChecks] = useState<Check[]>([]);
  useEffect(() => {
    void runChecks().then(setChecks);
  }, []);
  return (
    <ScrollView style={styles.root} contentContainerStyle={styles.content}>
      <Text style={styles.title}>MotionCut build check</Text>
      <Canvas style={{ width: width - 48, height: 80 }}>
        <Fill>
          <LinearGradient start={vec(0, 0)} end={vec(width - 48, 0)} colors={['#22E1E6', '#3DDC84']} />
        </Fill>
      </Canvas>
      {checks.map((check) => (
        <Text key={check.name} style={styles.row} selectable>
          {check.ok ? '✓' : '✗'} {check.name}: {check.detail}
        </Text>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#0F0F0F' },
  content: { padding: 24, paddingTop: 72, gap: 16 },
  title: { color: '#FFFFFF', fontSize: 22, fontWeight: '600' },
  row: { color: '#D0D0D0', fontSize: 14 },
});
