import { useEffect, useState, type ReactNode } from 'react';
import { StyleSheet } from 'react-native';
import Animated, { useAnimatedStyle } from 'react-native-reanimated';

import { useHost } from '../context';
import { isInitialRun } from '../refs';
import { useLayoutPps } from '../windowStore';

/** Long enough for thumbnails and canvases of the new zoom to appear. */
const HANDOVER_MS = 260;

/**
 * Content laid out in px for one zoom level. While the user pinches it is
 * stretched on the UI thread. When the layout zoom changes, the new version is
 * put on top and the old one goes a moment later. Each version divides by its
 * own zoom, so neither ever jumps and there is no blank frame in between.
 */
export function ZoomLayer({ children }: { children: (pps: number) => ReactNode }) {
  const { window } = useHost();
  const current = useLayoutPps(window);
  const [versions, setVersions] = useState([current]);
  if (versions[versions.length - 1] !== current) {
    setVersions([...versions.filter((v) => v !== current).slice(-1), current]);
  }
  useEffect(() => {
    if (versions.length < 2) return;
    const timer = setTimeout(() => setVersions((v) => v.slice(-1)), HANDOVER_MS);
    return () => clearTimeout(timer);
  }, [versions]);
  return versions.map((pps) => (
    <Version key={pps} pps={pps}>
      {children(pps)}
    </Version>
  ));
}

function Version({ pps, children }: { pps: number; children: ReactNode }) {
  const { refs } = useHost();
  const live = refs.pps;
  const style = useAnimatedStyle(() => ({
    transform: [{ scaleX: isInitialRun() ? 1 : live.value / pps }],
  }));
  return (
    <Animated.View style={[styles.version, style]} pointerEvents="none">
      {children}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  version: { position: 'absolute', left: 0, top: 0, width: 1, height: '100%', transformOrigin: 'left' },
});
