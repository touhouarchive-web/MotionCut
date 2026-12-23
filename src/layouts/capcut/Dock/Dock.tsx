import { Fragment } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { ScrollView } from 'react-native-gesture-handler';
import Animated, { Easing, FadeIn, FadeOut, SlideInRight } from 'react-native-reanimated';

import { Icon } from '@/ui';

import { look } from '../look';
import { DockButton } from './DockButton';
import { useDock } from './useDock';

const CURVE = Easing.bezier(0.2, 0, 0, 1);

/**
 * Zone 4: the tools for whatever is selected, or the main menu. `inset` is the
 * height of the system's gesture bar, which takes the dock's colour.
 */
export function Dock({ height, inset }: { height: number; inset: number }) {
  const { view, press, blocked } = useDock();
  const deeper = view.back !== null;
  return (
    <View
      style={[styles.root, { height: height + inset, backgroundColor: deeper ? look.panel : look.timeline }]}
      accessibilityRole="toolbar"
    >
      <Animated.View
        key={view.key}
        // Going deeper slides in from the right; coming back to the root only fades.
        entering={deeper ? SlideInRight.duration(170).easing(CURVE) : FadeIn.duration(150)}
        exiting={FadeOut.duration(90)}
        style={[styles.layer, { height }]}
      >
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={[styles.tools, deeper ? styles.toolsDeeper : styles.toolsRoot]}
          style={styles.scroll}
        >
          {view.groups.map((group, i) => (
            <Fragment key={group[0]?.id ?? i}>
              {i > 0 ? <View style={styles.divider} /> : null}
              {group.map((tool) => (
                <DockButton key={tool.id} tool={tool} blocked={blocked} onPress={press} />
              ))}
            </Fragment>
          ))}
        </ScrollView>
        {/* After the tools, so that they scroll away under it. */}
        {view.back ? (
          <Pressable
            testID="dock-back"
            accessibilityRole="button"
            accessibilityLabel={`Back from ${view.back.label}`}
            onPress={view.back.onPress}
            style={styles.back}
          >
            {({ pressed }) => (
              <View style={[styles.backBlock, pressed && styles.pressed]}>
                <Icon name="lucide:chevron-left" size={22} color={look.glyph} />
              </View>
            )}
          </Pressable>
        ) : null}
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { borderTopWidth: StyleSheet.hairlineWidth, borderColor: look.line, overflow: 'hidden' },
  layer: { position: 'absolute', left: 0, right: 0, top: 0 },
  scroll: { flex: 1 },
  tools: { alignItems: 'center' },
  toolsRoot: { paddingHorizontal: 8 },
  toolsDeeper: { paddingLeft: 47, paddingRight: 8 },
  divider: { width: StyleSheet.hairlineWidth, height: 18, marginHorizontal: 8, marginTop: 6, backgroundColor: '#4A4A4C' },
  // The block is 30 dp wide as in the reference; the touch area is wider and hides tools behind it.
  back: { position: 'absolute', left: 0, top: 0, bottom: 0, width: 43, paddingLeft: 9, justifyContent: 'center', backgroundColor: look.panel },
  backBlock: {
    width: 30,
    height: 54,
    borderRadius: 4,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: look.back,
  },
  pressed: { opacity: 0.6 },
});
