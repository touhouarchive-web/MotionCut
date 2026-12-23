import { View } from 'react-native';

import type { Fill, ShapeLayer, Stroke } from '@/engine/types';
import { useProjectStore } from '@/engine/useProjectStore';
import { Button, Segmented, Toggle, tokens } from '@/ui';

import { Label } from '../common/parts';
import { ColorProp, Prop } from '../common/Prop';
import type { RailTarget } from '../state/alightUi';

const FILL_TYPES: { value: Fill['type']; label: string }[] = [
  { value: 'solid', label: 'Solid' },
  { value: 'linear', label: 'Linear' },
  { value: 'radial', label: 'Radial' },
  { value: 'none', label: 'None' },
];
const CAPS: { value: Stroke['cap']; label: string }[] = [
  { value: 'butt', label: 'Flat' },
  { value: 'round', label: 'Round' },
  { value: 'square', label: 'Square' },
];
const JOINS: { value: Stroke['join']; label: string }[] = [
  { value: 'miter', label: 'Sharp' },
  { value: 'round', label: 'Round' },
  { value: 'bevel', label: 'Cut' },
];

/** What the left rail acts on for the fill and for the outline. */
export function fillTarget({ fill }: ShapeLayer): RailTarget | null {
  if (fill.type === 'none') return null;
  const paths = ['fill.color'];
  if (fill.type !== 'solid') paths.push('fill.color2');
  if (fill.type === 'linear') paths.push('fill.angle');
  return { paths, title: 'Fill', reset: null };
}
export function strokeTarget({ stroke }: ShapeLayer): RailTarget | null {
  return stroke.enabled ? { paths: ['stroke.width', 'stroke.color'], title: 'Outline', reset: null } : null;
}

export function FillControls({ layer }: { layer: ShapeLayer }) {
  const updateLayer = useProjectStore((s) => s.updateLayer);
  const setFill = (patch: Partial<Fill>) => updateLayer<ShapeLayer>(layer.id, { fill: { ...layer.fill, ...patch } });
  const { fill } = layer;
  const gradient = fill.type === 'linear' || fill.type === 'radial';
  return (
    <View style={{ gap: tokens.space.sm }}>
      <Segmented options={FILL_TYPES} value={fill.type} onChange={(type) => setFill({ type })} accessibilityLabel="Fill type" />
      {fill.type === 'none' ? null : (
        <ColorProp layerId={layer.id} path="fill.color" label={gradient ? 'Start colour' : 'Colour'} alpha />
      )}
      {gradient ? (
        <>
          <ColorProp layerId={layer.id} path="fill.color2" label="End colour" alpha />
          {fill.type === 'linear' ? (
            <Prop layerId={layer.id} path="fill.angle" label="Angle" min={-360} max={360} step={1} unit="°" defaultValue={0} bipolar allowBeyondRange />
          ) : null}
          <Button
            label="Swap colours"
            icon="lucide:arrow-left-right"
            size="sm"
            onPress={() => setFill({ color: fill.color2, color2: fill.color })}
          />
        </>
      ) : null}
    </View>
  );
}

export function StrokeControls({ layer, detailed }: { layer: ShapeLayer; detailed: boolean }) {
  const updateLayer = useProjectStore((s) => s.updateLayer);
  const setStroke = (patch: Partial<Stroke>) => updateLayer<ShapeLayer>(layer.id, { stroke: { ...layer.stroke, ...patch } });
  const { stroke } = layer;
  return (
    <View style={{ gap: tokens.space.sm }}>
      <Toggle label="Outline" value={stroke.enabled} onChange={(enabled) => setStroke({ enabled })} />
      {stroke.enabled ? (
        <>
          <ColorProp layerId={layer.id} path="stroke.color" label="Outline colour" alpha />
          <Prop layerId={layer.id} path="stroke.width" label="Width" min={0} max={200} step={0.5} unit="px" defaultValue={8} allowBeyondRange />
          {detailed ? (
            <>
              <Label>Line ends</Label>
              <Segmented options={CAPS} value={stroke.cap} onChange={(cap) => setStroke({ cap })} size="sm" accessibilityLabel="Line ends" />
              <Label>Corners</Label>
              <Segmented options={JOINS} value={stroke.join} onChange={(join) => setStroke({ join })} size="sm" accessibilityLabel="Corners" />
            </>
          ) : null}
        </>
      ) : null}
    </View>
  );
}
