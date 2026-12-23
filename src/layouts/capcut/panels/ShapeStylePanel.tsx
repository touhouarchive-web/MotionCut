import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import type { Fill, ShapeKind, ShapeLayer, Stroke } from '@/engine/types';
import { useProjectStore } from '@/engine/useProjectStore';
import { ColorProperty, PropertySlider, Segmented, Toggle } from '@/ui';

import { useComp, useLayerOf } from '../state/hooks';
import { PanelTabs } from './frame';
import { PanelBody, type PanelProps } from './parts';

type Tab = 'shape' | 'fill' | 'stroke';
const KINDS: { value: ShapeKind; label: string; icon: string }[] = [
  { value: 'rectangle', label: 'Box', icon: 'square-outline' },
  { value: 'ellipse', label: 'Oval', icon: 'circle-outline' },
  { value: 'polygon', label: 'Polygon', icon: 'hexagon-outline' },
  { value: 'star', label: 'Star', icon: 'star-outline' },
];
const FILLS: { value: Fill['type']; label: string }[] = [
  { value: 'none', label: 'None' },
  { value: 'solid', label: 'Solid' },
  { value: 'linear', label: 'Linear' },
  { value: 'radial', label: 'Radial' },
];
const CAPS: { value: Stroke['cap']; label: string }[] = [
  { value: 'butt', label: 'Flat' },
  { value: 'round', label: 'Round' },
  { value: 'square', label: 'Square' },
];

export function ShapeStylePanel({ layerId }: PanelProps) {
  const layer = useLayerOf(layerId, 'shape');
  const comp = useComp();
  const [tab, setTab] = useState<Tab>('fill');
  if (!layer || !comp) return null;

  const { id, shape, fill, stroke } = layer;
  const short = Math.min(comp.width, comp.height);
  const patch = (value: Partial<ShapeLayer>) => useProjectStore.getState().updateLayer<ShapeLayer>(id, value);
  const isPath = shape.kind === 'path';

  return (
    <View style={styles.root}>
      <PanelTabs
        tabs={[
          { value: 'fill', label: 'Fill' },
          { value: 'stroke', label: 'Outline' },
          { value: 'shape', label: isPath ? 'Size' : 'Shape' },
        ]}
        value={tab}
        onChange={setTab}
        tick
      />
      <PanelBody>
        {tab === 'shape' && isPath ? (
          <PropertySlider
            layerId={id} path="transform.scaleX" linkedPaths={['transform.scaleY']} label="Scale" min={0} max={4}
            step={0.01} displayScale={100} unit="%" defaultValue={1} allowBeyondRange
          />
        ) : null}
        {tab === 'shape' && !isPath ? (
          <>
            <Segmented options={KINDS} value={shape.kind} size="sm" onChange={(kind) => patch({ shape: { ...shape, kind } })} />
            <PropertySlider layerId={id} path="shape.width" label="Width" min={1} max={comp.width} step={1} unit="px" allowBeyondRange />
            <PropertySlider layerId={id} path="shape.height" label="Height" min={1} max={comp.height} step={1} unit="px" allowBeyondRange />
            {shape.kind === 'polygon' || shape.kind === 'star' ? (
              <PropertySlider layerId={id} path="shape.points" label={shape.kind === 'star' ? 'Points' : 'Sides'} min={3} max={24} step={1} />
            ) : null}
            {shape.kind === 'star' ? (
              <PropertySlider
                layerId={id} path="shape.innerRadius" label="Depth" min={0} max={1} step={0.01} displayScale={100} unit="%" defaultValue={0.5}
              />
            ) : null}
            {shape.kind === 'ellipse' ? null : (
              <PropertySlider
                layerId={id} path="shape.cornerRadius" label="Corners" min={0} max={Math.round(short / 4)} step={1} unit="px" defaultValue={0}
              />
            )}
          </>
        ) : null}
        {tab === 'fill' ? (
          <>
            <Segmented options={FILLS} value={fill.type} size="sm" onChange={(type) => patch({ fill: { ...fill, type } })} />
            {fill.type === 'none' ? null : <ColorProperty layerId={id} path="fill.color" label="Colour" alpha />}
            {fill.type === 'linear' || fill.type === 'radial' ? (
              <ColorProperty layerId={id} path="fill.color2" label="Second colour" alpha />
            ) : null}
            {fill.type === 'linear' ? (
              <PropertySlider layerId={id} path="fill.angle" label="Angle" min={0} max={360} step={1} unit="°" defaultValue={90} />
            ) : null}
          </>
        ) : null}
        {tab === 'stroke' ? (
          <>
            <Toggle label="Outline" value={stroke.enabled} onChange={(enabled) => patch({ stroke: { ...stroke, enabled } })} />
            {stroke.enabled ? (
              <>
                <ColorProperty layerId={id} path="stroke.color" label="Colour" alpha />
                <PropertySlider
                  layerId={id} path="stroke.width" label="Width" min={0} max={Math.round(short * 0.1)} step={1} unit="px" allowBeyondRange
                />
                <PropertySlider
                  layerId={id} path="stroke.trimStart" label="Start" min={0} max={1} step={0.01} displayScale={100} unit="%" defaultValue={0}
                />
                <PropertySlider
                  layerId={id} path="stroke.trimEnd" label="End" min={0} max={1} step={0.01} displayScale={100} unit="%" defaultValue={1}
                />
                <Segmented options={CAPS} value={stroke.cap} size="sm" onChange={(cap) => patch({ stroke: { ...stroke, cap } })} accessibilityLabel="Line ends" />
              </>
            ) : null}
          </>
        ) : null}
      </PanelBody>
    </View>
  );
}

const styles = StyleSheet.create({ root: { flex: 1 } });
