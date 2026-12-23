import { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { valueAt } from '@/engine/propertyPath';
import type { Fill, ShapeKind, ShapeLayer, Stroke } from '@/engine/types';
import { useEditorStore } from '@/engine/useEditorStore';
import { useProjectStore } from '@/engine/useProjectStore';
import { usePlayback } from '@/media/PlaybackProvider';
import { Button, Segmented, Toggle, tokens, Txt } from '@/ui';

import { Empty, Stack, Wrap } from '../common/parts';
import { Prop } from '../common/Prop';
import { useCompSize, useLayerOf } from '../common/project';
import { useRailTarget } from '../Dock/rail';
import type { RailTarget } from '../state/alightUi';
import { FillControls, fillTarget, StrokeControls, strokeTarget } from './FillControls';
import { shapeOutline } from './shapeOutline';
import type { SectionProps } from './types';

type Tab = 'geometry' | 'fill' | 'stroke' | 'trim' | 'points';
const TABS: { value: Tab; label: string }[] = [
  { value: 'geometry', label: 'Geometry' },
  { value: 'fill', label: 'Fill' },
  { value: 'stroke', label: 'Outline' },
  { value: 'trim', label: 'Trim path' },
  { value: 'points', label: 'Points' },
];
const KINDS: { value: ShapeKind; label: string }[] = [
  { value: 'rectangle', label: 'Box' },
  { value: 'ellipse', label: 'Circle' },
  { value: 'polygon', label: 'Polygon' },
  { value: 'star', label: 'Star' },
];

function targetOf(tab: Tab, layer: ShapeLayer): RailTarget | null {
  const { kind } = layer.shape;
  switch (tab) {
    case 'geometry': {
      if (kind === 'path') return null;
      const paths = ['shape.width', 'shape.height'];
      if (kind !== 'ellipse') paths.push('shape.cornerRadius');
      if (kind === 'polygon' || kind === 'star') paths.push('shape.points');
      if (kind === 'star') paths.push('shape.innerRadius');
      return { paths, title: 'Geometry', reset: null };
    }
    case 'fill':
      return fillTarget(layer);
    case 'stroke':
      return strokeTarget(layer);
    case 'trim':
      return layer.stroke.enabled
        ? { paths: ['stroke.trimEnd', 'stroke.trimStart'], title: 'Trim path', reset: { 'stroke.trimStart': 0, 'stroke.trimEnd': 1 } }
        : null;
    case 'points':
      return null;
  }
}

export function EditShapeSection({ layerId }: SectionProps) {
  const layer = useLayerOf(layerId, 'shape');
  const [tab, setTab] = useState<Tab>('geometry');
  useRailTarget(layer && targetOf(tab, layer));
  /** What a hidden fill was, to bring that back. */
  const shownFill = useRef<Fill['type']>('solid');
  if (!layer) return null;
  if (layer.fill.type !== 'none') shownFill.current = layer.fill.type;
  return (
    <Stack>
      <Segmented options={TABS} value={tab} onChange={setTab} size="sm" scroll accessibilityLabel="Shape settings" />
      {tab === 'geometry' ? <Geometry layer={layer} /> : null}
      {tab === 'fill' ? <FillControls layer={layer} /> : null}
      {tab === 'stroke' ? <StrokeControls layer={layer} detailed /> : null}
      {tab === 'trim' ? <Trim layer={layer} shownFill={shownFill.current} /> : null}
      {tab === 'points' ? <Points layer={layer} /> : null}
    </Stack>
  );
}

function Geometry({ layer }: { layer: ShapeLayer }) {
  const { width, height } = useCompSize();
  const { getTime } = usePlayback();
  const updateLayer = useProjectStore((s) => s.updateLayer);
  const setProperty = useProjectStore((s) => s.setProperty);
  const { id } = layer;
  const { kind } = layer.shape;

  if (kind === 'path') {
    return (
      <Empty
        icon="lucide:spline"
        text="This is a drawn path. Change it under Points, or resize it with Move & Transform."
      />
    );
  }
  const makeSquare = () => {
    const time = getTime();
    setProperty(id, 'shape.height', valueAt(layer, 'shape.width', time), time);
  };
  return (
    <View style={styles.group}>
      <Segmented
        options={KINDS}
        value={kind}
        onChange={(next) => updateLayer<ShapeLayer>(id, { shape: { ...layer.shape, kind: next } })}
        size="sm"
        accessibilityLabel="Kind of shape"
      />
      <Prop layerId={id} path="shape.width" label="Width" min={1} max={width * 1.5} step={1} unit="px" defaultValue={width * 0.4} allowBeyondRange />
      <Prop layerId={id} path="shape.height" label="Height" min={1} max={height * 1.5} step={1} unit="px" defaultValue={width * 0.4} allowBeyondRange />
      {kind === 'polygon' || kind === 'star' ? (
        <Prop layerId={id} path="shape.points" label={kind === 'star' ? 'Points' : 'Sides'} min={3} max={24} step={1} defaultValue={kind === 'star' ? 5 : 6} allowBeyondRange />
      ) : null}
      {kind === 'star' ? (
        <Prop layerId={id} path="shape.innerRadius" label="Inner size" min={0.05} max={1} step={0.01} unit="%" displayScale={100} defaultValue={0.5} />
      ) : null}
      {kind === 'ellipse' ? null : (
        <Prop layerId={id} path="shape.cornerRadius" label="Corner radius" min={0} max={Math.min(width, height) / 2} step={1} unit="px" defaultValue={0} />
      )}
      <Wrap>
        <Button label="Make square" size="sm" onPress={makeSquare} />
      </Wrap>
    </View>
  );
}

function Trim({ layer, shownFill }: { layer: ShapeLayer; shownFill: Fill['type'] }) {
  const updateLayer = useProjectStore((s) => s.updateLayer);
  const patchStroke = (patch: Partial<Stroke>) =>
    updateLayer<ShapeLayer>(layer.id, { stroke: { ...layer.stroke, ...patch } });
  if (!layer.stroke.enabled) {
    return (
      <Empty icon="lucide:spline" text="Trim path draws the outline on and off, so the shape needs one.">
        <Button label="Turn on outline" variant="primary" onPress={() => patchStroke({ enabled: true })} />
      </Empty>
    );
  }
  return (
    <View style={styles.group}>
      <Prop layerId={layer.id} path="stroke.trimStart" label="Start" min={0} max={1} step={0.005} unit="%" displayScale={100} defaultValue={0} />
      <Prop layerId={layer.id} path="stroke.trimEnd" label="End" min={0} max={1} step={0.005} unit="%" displayScale={100} defaultValue={1} />
      <Txt dim size="sm">
        Animate End from 0 to 100% to draw the line on.
      </Txt>
      <Toggle
        label="Show the fill"
        hint="Hide it to see only the line being drawn"
        value={layer.fill.type !== 'none'}
        onChange={(on) => updateLayer<ShapeLayer>(layer.id, { fill: { ...layer.fill, type: on ? shownFill : 'none' } })}
      />
    </View>
  );
}

function Points({ layer }: { layer: ShapeLayer }) {
  const { getTime } = usePlayback();
  const updateLayer = useProjectStore((s) => s.updateLayer);
  const updateShapePath = useProjectStore((s) => s.updateShapePath);
  const drawMode = useEditorStore((s) => s.drawMode);
  const setDrawMode = useEditorStore((s) => s.setDrawMode);
  const { path, kind } = layer.shape;
  const editing = drawMode === 'editPath';
  const hasPoints = kind === 'path' && path !== null;
  // Undo can take the points away while they are being edited.
  useEffect(() => {
    if (editing && !hasPoints) setDrawMode(null);
  }, [editing, hasPoints, setDrawMode]);

  if (kind !== 'path' || !path) {
    const convert = () => {
      const outline = shapeOutline(layer, getTime());
      updateLayer<ShapeLayer>(layer.id, { shape: { ...layer.shape, kind: 'path', path: outline } });
      setDrawMode('editPath');
    };
    return (
      <Empty icon="lucide:spline-pointer" text="Turn this shape into points to bend it freely. Its size and corner sliders stop working after that.">
        <Button label="Convert to points" variant="primary" onPress={convert} />
      </Empty>
    );
  }
  return (
    <View style={styles.group}>
      <Button
        label={editing ? 'Done editing points' : 'Edit points on the canvas'}
        icon={editing ? 'lucide:check' : 'lucide:spline-pointer'}
        variant="primary"
        full
        onPress={() => setDrawMode(editing ? null : 'editPath')}
      />
      <Txt dim>{`${path.nodes.length} points. Drag a point to move it and its handles to bend the line.`}</Txt>
      <Toggle label="Closed shape" hint="Join the last point to the first" value={path.closed} onChange={(closed) => updateShapePath(layer.id, { ...path, closed })} />
      <Wrap>
        <Button
          label="Straight lines"
          size="sm"
          onPress={() =>
            updateShapePath(layer.id, { ...path, nodes: path.nodes.map((n) => ({ ...n, inX: 0, inY: 0, outX: 0, outY: 0 })) })
          }
        />
        <Button
          label="Reverse direction"
          size="sm"
          onPress={() =>
            updateShapePath(layer.id, {
              ...path,
              nodes: [...path.nodes].reverse().map((n) => ({ x: n.x, y: n.y, inX: n.outX, inY: n.outY, outX: n.inX, outY: n.inY })),
            })
          }
        />
      </Wrap>
    </View>
  );
}

const styles = StyleSheet.create({
  group: { gap: tokens.space.sm },
});
