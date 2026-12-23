import { memo } from 'react';
import { ActivityIndicator, Image, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import type { ProjectSummary } from '@/media/persistence';
import { formatDuration, Icon, tokens, Txt, useTheme } from '@/ui';

import { relativeTime } from '../lib/relativeTime';

type Props = {
  projects: readonly ProjectSummary[];
  now: number;
  /** Id of the project that is being read from disk. */
  opening: string | null;
  onOpen: (project: ProjectSummary) => void;
  onMenu: (project: ProjectSummary) => void;
};

const SIDE = 104;

/** The latest projects as square covers that scroll sideways. */
export function RecentProjects({ projects, now, opening, onOpen, onMenu }: Props) {
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={styles.row}
      style={styles.scroll}
      testID="recent-projects"
    >
      {projects.map((project) => (
        <Cover
          key={project.id}
          project={project}
          now={now}
          opening={opening === project.id}
          onOpen={onOpen}
          onMenu={onMenu}
        />
      ))}
    </ScrollView>
  );
}

const Cover = memo(function Cover({
  project,
  now,
  opening,
  onOpen,
  onMenu,
}: Omit<Props, 'projects' | 'opening'> & { project: ProjectSummary; opening: boolean }) {
  const theme = useTheme();
  return (
    <View style={[styles.cover, { backgroundColor: theme.surface2 }]}>
      <Pressable
        testID={`recent-${project.id}`}
        accessibilityRole="button"
        accessibilityLabel={`${project.name}, ${formatDuration(project.duration)}, edited ${relativeTime(project.updatedAt, now)}`}
        onPress={() => onOpen(project)}
        onLongPress={() => onMenu(project)}
        style={({ pressed }) => [styles.press, pressed && styles.pressed]}
      >
        {project.coverUri ? (
          <Image source={{ uri: project.coverUri }} style={styles.image} resizeMode="cover" />
        ) : (
          <View style={styles.noImage}>
            <Icon name="lucide:clapperboard" size={26} color={theme.textFaint} />
          </View>
        )}
        <View style={styles.caption}>
          <Txt size="sm" weight="semibold" color="#FFFFFF" numberOfLines={1}>
            {project.name}
          </Txt>
          <Txt size="xs" color="#D6D6D8" tabular numberOfLines={1}>
            {formatDuration(project.duration)}
          </Txt>
        </View>
        {opening ? (
          <View style={styles.opening}>
            <ActivityIndicator color="#FFFFFF" />
          </View>
        ) : null}
      </Pressable>
      <Pressable
        testID={`recent-menu-${project.id}`}
        accessibilityRole="button"
        accessibilityLabel={`Options for ${project.name}`}
        onPress={() => onMenu(project)}
        style={styles.menu}
      >
        <View style={styles.menuDisc}>
          <Icon name="lucide:ellipsis-vertical" size={15} color="#FFFFFF" />
        </View>
      </Pressable>
    </View>
  );
});

const styles = StyleSheet.create({
  scroll: { flexGrow: 0, marginTop: tokens.space.lg },
  row: { gap: 10, paddingHorizontal: tokens.space.lg },
  cover: { width: SIDE, height: SIDE, borderRadius: 12, overflow: 'hidden' },
  press: { flex: 1 },
  pressed: { opacity: 0.75 },
  image: { width: SIDE, height: SIDE },
  noImage: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingBottom: 30 },
  caption: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: 8,
    paddingTop: 4,
    paddingBottom: 6,
    backgroundColor: 'rgba(0, 0, 0, 0.55)',
  },
  opening: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0, 0, 0, 0.55)',
  },
  // A full-size touch area around a small disc, kept clear of the caption.
  menu: { position: 'absolute', top: 0, right: 0, width: 40, height: 40, alignItems: 'flex-end', padding: 6 },
  menuDisc: {
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
  },
});
