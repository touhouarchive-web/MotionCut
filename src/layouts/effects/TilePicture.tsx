import { memo } from 'react';
import { Image, StyleSheet, View } from 'react-native';

import { Icon } from '@/ui';

import { forgetPicture, type PictureRequest, usePicture } from './pictures/pictures';

type Props = {
  request: PictureRequest | null;
  urgency?: () => number;
  width: number;
  height: number;
  radius: number;
  /** What is there until the picture is, and for good if it can't be made. */
  color: string;
  icon?: string;
  iconColor?: string;
};

/** The picture on a tile. */
export const TilePicture = memo(function TilePicture({ request, urgency, width, height, radius, color, icon, iconColor }: Props) {
  const uri = usePicture(request, urgency);
  return (
    <View pointerEvents="none" style={[styles.face, { width, height, borderRadius: radius, backgroundColor: color }]}>
      {uri ? (
        // Its own view for each file: a view that is used again would show the old picture for a moment.
        <Image
          key={uri}
          source={{ uri }}
          fadeDuration={120}
          onError={() => request && forgetPicture(request)}
          style={{ width, height, borderRadius: radius }}
          accessible={false}
        />
      ) : icon ? (
        <Icon name={icon} size={Math.min(26, height * 0.34)} color={iconColor} />
      ) : null}
    </View>
  );
});

const styles = StyleSheet.create({ face: { alignItems: 'center', justifyContent: 'center', overflow: 'hidden' } });
