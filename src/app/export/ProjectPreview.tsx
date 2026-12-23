import { useState } from 'react';
import { Image, type LayoutChangeEvent, StyleSheet, View } from 'react-native';

import { Icon, tokens, useTheme } from '@/ui';

import type { PreviewImage } from './usePreviewImage';

/** Fills the space it gets with the largest frame of the project's shape. */
export function ProjectPreview({ image }: { image: PreviewImage }) {
  const theme = useTheme();
  const [box, setBox] = useState({ width: 0, height: 0 });
  const onLayout = (e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    setBox((old) => (old.width === width && old.height === height ? old : { width, height }));
  };
  const width = Math.min(box.width, box.height * image.aspect);
  return (
    <View style={styles.space} onLayout={onLayout}>
      <View
        style={[
          styles.frame,
          { width, height: width / image.aspect, backgroundColor: theme.surface2, borderColor: theme.line },
        ]}
      >
        {image.uri ? (
          <Image source={{ uri: image.uri }} style={StyleSheet.absoluteFill} resizeMode="cover" />
        ) : (
          <Icon name="lucide:clapperboard" size={36} color={theme.textFaint} />
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  space: {
    flex: 1,
    alignSelf: 'stretch',
    alignItems: 'center',
    justifyContent: 'center',
    marginVertical: tokens.space.xl,
  },
  frame: {
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
