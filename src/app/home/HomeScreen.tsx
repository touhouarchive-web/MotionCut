import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { createDemoProject } from '@/engine/factories';
import { useHistoryStore } from '@/engine/historyStore';
import { useLayoutModeStore } from '@/engine/layoutModeStore';
import { useProjectStore } from '@/engine/useProjectStore';
import {
  deleteProjectFile,
  duplicateProjectFile,
  listProjects,
  loadProjectFile,
  type ProjectSummary,
  renameProjectFile,
} from '@/media/persistence';
import { Button, confirm, Icon, IconButton, promptText, showMenu, toast, tokens, Txt, UIHosts, useTheme } from '@/ui';

import { recordError } from '../lib/errorLog';
import { enterEditor, openProject, useNavigation } from '../navigation';
import { type NewProjectChoice, NewProjectSheet } from './NewProjectSheet';
import { defaultProjectName } from './newProjectOptions';
import { ProjectRow } from './ProjectRow';
import { RecentProjects } from './RecentProjects';
import { SettingsSheet } from './SettingsSheet';

type List = { state: 'loading' } | { state: 'failed' } | { state: 'ready'; projects: ProjectSummary[] };

const NO_PROJECTS: ProjectSummary[] = [];
/** The row of covers holds these; with more projects than that, all of them are listed below it as well. */
const RECENT = 4;

export function HomeScreen() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const mode = useLayoutModeStore((s) => s.mode);
  const [list, setList] = useState<List>({ state: 'loading' });
  const [sheet, setSheet] = useState<'new' | 'settings' | null>(null);
  const [opening, setOpening] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const busy = useRef(false);

  const refresh = useCallback(async () => {
    try {
      const projects = await listProjects();
      setNow(Date.now());
      setList({ state: 'ready', projects });
    } catch (error) {
      recordError(error, 'list projects');
      setList({ state: 'failed' });
    }
  }, []);

  const savedLate = useNavigation((s) => s.savedLate);
  useEffect(() => {
    void refresh();
  }, [refresh, savedLate]);

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, []);

  /** One file job at a time, so a double tap can't open or copy a project twice. */
  const run = useCallback(async (where: string, failure: string, job: () => Promise<void>) => {
    if (busy.current) return;
    busy.current = true;
    try {
      await job();
    } catch (error) {
      recordError(error, where);
      toast(failure, { kind: 'error' });
    } finally {
      busy.current = false;
    }
  }, []);

  const open = useCallback(
    (summary: ProjectSummary) =>
      void run('open project', 'This project could not be opened', async () => {
        setOpening(summary.id);
        try {
          openProject(await loadProjectFile(summary.id));
        } finally {
          setOpening(null);
        }
      }),
    [run],
  );

  const openDemo = () =>
    void run('demo project', 'The demo project could not be opened', async () => {
      openProject(createDemoProject());
    });

  const create = ({ name, aspect, size, fps, background, mode: startMode }: NewProjectChoice) =>
    void run('new project', 'The project could not be created', async () => {
      setSheet(null);
      useLayoutModeStore.getState().setMode(startMode);
      const { newProject, setCanvasSize, setBackground } = useProjectStore.getState();
      newProject({ name, aspect, fps });
      setCanvasSize(size.width, size.height);
      setBackground(background);
      // The project starts here: undo must not take its size or background away.
      useHistoryStore.getState().clear();
      enterEditor();
    });

  const rename = useCallback(
    async (summary: ProjectSummary) => {
      const name = (
        await promptText({ title: 'Rename project', initialValue: summary.name, maxLength: 60, selectAll: true })
      )?.trim();
      if (!name || name === summary.name) return;
      await run('rename project', 'The project could not be renamed', async () => {
        await renameProjectFile(summary.id, name);
        await refresh();
      });
    },
    [refresh, run],
  );

  const remove = useCallback(
    async (summary: ProjectSummary) => {
      const yes = await confirm({
        title: `Delete "${summary.name}"?`,
        message: 'The project and its copies of your clips are removed from this phone. Exported videos stay in your gallery.',
        confirmLabel: 'Delete',
        destructive: true,
      });
      if (!yes) return;
      await run('delete project', 'The project could not be deleted', async () => {
        await deleteProjectFile(summary.id);
        await refresh();
      });
    },
    [refresh, run],
  );

  const menu = useCallback(
    (summary: ProjectSummary) =>
      showMenu({
        title: summary.name,
        items: [
          { id: 'rename', label: 'Rename', icon: 'lucide:pencil', onPress: () => void rename(summary) },
          {
            id: 'duplicate',
            label: 'Duplicate',
            icon: 'lucide:copy',
            onPress: () =>
              void run('duplicate project', 'The project could not be duplicated', async () => {
                await duplicateProjectFile(summary.id);
                await refresh();
              }),
          },
          {
            id: 'delete',
            label: 'Delete',
            icon: 'lucide:trash-2',
            destructive: true,
            onPress: () => void remove(summary),
          },
        ],
      }),
    [refresh, remove, rename, run],
  );

  const projects = list.state === 'ready' ? list.projects : NO_PROJECTS;
  const suggestedName = useMemo(() => defaultProjectName(projects.map((p) => p.name)), [projects]);

  return (
    <View style={[styles.screen, { backgroundColor: theme.bg }]} testID="home">
      <FlatList
        data={projects.length > RECENT ? projects : NO_PROJECTS}
        keyExtractor={(p) => p.id}
        renderItem={({ item }) => (
          <ProjectRow project={item} now={now} opening={opening === item.id} onOpen={open} onMenu={menu} />
        )}
        contentContainerStyle={{ paddingTop: insets.top, paddingBottom: insets.bottom + tokens.space.xl }}
        ListHeaderComponent={
          <View>
            <View style={styles.titleBar}>
              <Txt size="xxl" weight="bold">
                MotionCut
              </Txt>
              <IconButton
                icon="lucide:settings"
                onPress={() => setSheet('settings')}
                accessibilityLabel="Settings"
                testID="open-settings"
              />
            </View>
            <View style={styles.start}>
              <StartTile
                icon="lucide:plus"
                label="New project"
                primary
                onPress={() => setSheet('new')}
                testID="new-project"
              />
              <StartTile icon="lucide:circle-play" label="Demo project" onPress={openDemo} testID="open-demo" />
            </View>
            {projects.length > 0 ? (
              <RecentProjects
                projects={projects.slice(0, RECENT)}
                now={now}
                opening={opening}
                onOpen={open}
                onMenu={menu}
              />
            ) : null}
            {projects.length > RECENT ? (
              <Txt size="md" weight="semibold" dim style={styles.heading}>
                All projects
              </Txt>
            ) : null}
          </View>
        }
        ListEmptyComponent={
          list.state === 'loading' || projects.length > 0 ? null : list.state === 'failed' ? (
            <Notice icon="lucide:triangle-alert" title="Your projects could not be read" text="Nothing was deleted.">
              <Button label="Try again" onPress={() => void refresh()} />
            </Notice>
          ) : (
            <Notice
              icon="lucide:clapperboard"
              title="No projects yet"
              text="Start a new one, or open the demo to look around. Everything saves by itself."
            />
          )
        }
      />
      <NewProjectSheet
        visible={sheet === 'new'}
        suggestedName={suggestedName}
        defaultMode={mode}
        onClose={() => setSheet(null)}
        onCreate={create}
      />
      <SettingsSheet visible={sheet === 'settings'} onClose={() => setSheet(null)} />
      <UIHosts />
    </View>
  );
}

function StartTile({
  icon,
  label,
  primary = false,
  onPress,
  testID,
}: {
  icon: string;
  label: string;
  primary?: boolean;
  onPress: () => void;
  testID: string;
}) {
  const theme = useTheme();
  const ink = primary ? theme.accentText : theme.text;
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => [
        styles.tile,
        primary ? styles.primaryTile : styles.secondaryTile,
        { backgroundColor: primary ? theme.accent : theme.surface2 },
        pressed && styles.pressed,
      ]}
    >
      <View style={[styles.tileIcon, { backgroundColor: primary ? theme.accentText : theme.raised }]}>
        <Icon name={icon} size={20} color={primary ? theme.accent : theme.text} />
      </View>
      <Txt size="lg" weight="semibold" color={ink} align="center">
        {label}
      </Txt>
    </Pressable>
  );
}

function Notice({
  icon,
  title,
  text,
  children,
}: {
  icon: string;
  title: string;
  text: string;
  children?: ReactNode;
}) {
  const theme = useTheme();
  return (
    <View style={styles.notice}>
      <Icon name={icon} size={40} color={theme.textFaint} />
      <Txt size="lg" weight="semibold" align="center">
        {title}
      </Txt>
      <Txt size="md" dim align="center">
        {text}
      </Txt>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  titleBar: {
    height: 60,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingLeft: tokens.space.lg,
    paddingRight: tokens.space.sm,
  },
  start: { flexDirection: 'row', gap: tokens.space.sm, paddingHorizontal: tokens.space.lg },
  tile: {
    height: 108,
    borderRadius: 14,
    paddingHorizontal: tokens.space.sm,
    gap: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tileIcon: { width: 32, height: 32, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  primaryTile: { flex: 1.7 },
  secondaryTile: { flex: 1 },
  pressed: { opacity: 0.8 },
  heading: { marginTop: tokens.space.xl, marginBottom: tokens.space.xs, marginLeft: tokens.space.lg },
  notice: { alignItems: 'center', gap: tokens.space.sm, paddingTop: 88, paddingHorizontal: 40 },
});
