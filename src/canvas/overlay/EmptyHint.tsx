import { StyleSheet, View } from 'react-native';

import { useProjectStore } from '@/engine/useProjectStore';
import { tokens, Txt } from '@/ui';

/** Small note in the middle of the canvas while the open composition has nothing to show. */
export function EmptyHint() {
  const empty = useProjectStore((s) => {
    const comp = s.project && s.activeCompId ? s.project.comps[s.activeCompId] : undefined;
    if (!comp) return false;
    for (const id in comp.layers) if (comp.layers[id]!.type !== 'audio') return false;
    return true;
  });
  if (!empty) return null;
  return (
    <View style={styles.root} pointerEvents="none">
      {/* On a pill of its own: the canvas behind it can be any colour, or a checkerboard. */}
      <View style={styles.pill}>
        <Txt size="sm" color="#D5D7DB" align="center">
          Add a clip, text or shape to start
        </Txt>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center', padding: tokens.space.xl },
  pill: {
    paddingHorizontal: tokens.space.md,
    paddingVertical: tokens.space.sm,
    borderRadius: tokens.radius.pill,
    backgroundColor: 'rgba(16, 18, 23, 0.72)',
  },
});
