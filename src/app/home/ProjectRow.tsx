import { memo } from 'react';
import { ActivityIndicator, Image, Pressable, StyleSheet, View } from 'react-native';

import type { ProjectSummary } from '@/media/persistence';
import { formatDuration, Icon, IconButton, tokens, Txt, useTheme } from '@/ui';

import { relativeTime } from '../lib/relativeTime';

type Props = {
  project: ProjectSummary;
  now: number;
  opening: boolean;
  onOpen: (project: ProjectSummary) => void;
  onMenu: (project: ProjectSummary) => void;
};

const COVER = 56;

export const ProjectRow = memo(function ProjectRow({ project, now, opening, onOpen, onMenu }: Props) {
  const theme = useTheme();
  const edited = relativeTime(project.updatedAt, now);
  return (
    <View style={styles.row}>
      <Pressable
        testID={`project-${project.id}`}
        accessibilityRole="button"
        accessibilityLabel={`${project.name}, ${formatDuration(project.duration)}, edited ${edited}`}
        onPress={() => onOpen(project)}
        onLongPress={() => onMenu(project)}
        style={({ pressed }) => [styles.open, pressed && { backgroundColor: theme.surface }]}
      >
        <View style={[styles.cover, { backgroundColor: theme.surface2 }]}>
          {project.coverUri ? (
            <Image source={{ uri: project.coverUri }} style={styles.image} resizeMode="cover" />
          ) : (
            <Icon name="lucide:clapperboard" size={24} color={theme.textFaint} />
          )}
          {opening ? (
            <View style={styles.opening}>
              <ActivityIndicator color="#FFFFFF" />
            </View>
          ) : null}
        </View>
        <View style={styles.text}>
          <Txt size="lg" weight="semibold" numberOfLines={1}>
            {project.name}
          </Txt>
          <Txt size="sm" dim tabular numberOfLines={1}>
            {formatDuration(project.duration)}
            {'  ·  '}
            {edited}
          </Txt>
        </View>
      </Pressable>
      <IconButton
        icon="lucide:ellipsis-vertical"
        onPress={() => onMenu(project)}
        color={theme.textDim}
        accessibilityLabel={`Options for ${project.name}`}
        testID={`project-menu-${project.id}`}
      />
    </View>
  );
});

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', paddingRight: tokens.space.xs },
  open: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: tokens.space.md,
    paddingVertical: tokens.space.sm,
    paddingLeft: tokens.space.lg,
    borderTopRightRadius: 12,
    borderBottomRightRadius: 12,
  },
  cover: {
    width: COVER,
    height: COVER,
    borderRadius: 10,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  image: { width: COVER, height: COVER },
  opening: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0, 0, 0, 0.55)',
  },
  text: { flex: 1, gap: 3 },
});
