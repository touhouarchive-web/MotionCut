import { memo, useEffect } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';

import type { Layer } from '@/engine/types';
import { useEditorStore } from '@/engine/useEditorStore';
import { EasingPanel, ErrorBoundary, tokens, useBackHandler, useTheme } from '@/ui';

import { useAlightUi } from '../state/alightUi';
import { LeftRail } from './LeftRail';
import { SECTION_COMPONENTS } from './sectionComponents';
import { hasSection, type SectionId } from './sections';

/** Sections that lay out the whole panel themselves instead of scrolling. */
const FILLS: ReadonlySet<SectionId> = new Set(['transform']);

/** State C: the left rail beside one section, or beside the curve editor. */
export const SectionFrame = memo(function SectionFrame({ layer, height }: { layer: Layer; height: number }) {
  const theme = useTheme();
  const section = useAlightUi((s) => s.section);
  const curve = useAlightUi((s) => s.curve);
  const rail = useAlightUi((s) => s.rail);
  const closeSection = useAlightUi((s) => s.closeSection);
  const setCurve = useAlightUi((s) => s.setCurve);
  const valid = section !== null && hasSection(layer, section);

  // Another kind of layer can be selected on the canvas while a section is open.
  useEffect(() => {
    if (section !== null && !valid) closeSection();
  }, [closeSection, section, valid]);
  useEffect(() => {
    // Point editing on the canvas belongs to the shape section.
    if (section !== 'editShape' && useEditorStore.getState().drawMode === 'editPath') useEditorStore.getState().setDrawMode(null);
  }, [section]);
  useBackHandler(valid, closeSection);
  useBackHandler(valid && curve, () => setCurve(false));

  if (!valid) return <View style={{ height, backgroundColor: theme.surface2 }} />;
  const Content = SECTION_COMPONENTS[section];
  const key = `${section}:${layer.id}`;
  // The section stays mounted under the curve editor: it owns the rail's target and keeps its place.
  return (
    <View style={[styles.frame, { height, backgroundColor: theme.surface2 }]} testID={`alight-section-${section}`}>
      <LeftRail layer={layer} />
      <View style={styles.fill}>
        <View style={[styles.fill, curve && styles.hidden]} pointerEvents={curve ? 'none' : 'auto'}>
          <ErrorBoundary name="This panel" resetKey={key}>
            {FILLS.has(section) ? (
              <Content key={key} layerId={layer.id} />
            ) : (
              <ScrollView key={key} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
                <Content layerId={layer.id} />
              </ScrollView>
            )}
          </ErrorBoundary>
        </View>
        {curve && rail ? (
          <View style={[StyleSheet.absoluteFill, { backgroundColor: theme.surface2 }]} testID="alight-curve">
            <EasingPanel layerId={layer.id} paths={rail.paths} variant="docked" />
          </View>
        ) : null}
      </View>
    </View>
  );
});

const styles = StyleSheet.create({
  frame: { flexDirection: 'row' },
  fill: { flex: 1, minWidth: 0 },
  hidden: { opacity: 0 },
  content: { paddingHorizontal: tokens.space.md, paddingTop: 6 },
});
