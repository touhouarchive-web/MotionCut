import { StyleSheet, View } from 'react-native';

import type { ImageLayer, Layer, MediaFit, VideoLayer } from '@/engine/types';
import { valueAt } from '@/engine/propertyPath';
import { useProjectStore } from '@/engine/useProjectStore';
import { usePlayback } from '@/media/PlaybackProvider';
import { Chip, PropertySlider, Segmented } from '@/ui';

import { useComp, useLayer } from '../state/hooks';
import { PanelTabs, type TabOption, usePanelTab } from './frame';
import { Heading, PanelBody, type PanelProps, Row } from './parts';

type Tab = 'basic' | 'pivot' | 'depth';
const TABS: TabOption<Tab>[] = [
  { value: 'basic', label: 'Basic' },
  { value: 'pivot', label: 'Pivot & skew' },
  { value: 'depth', label: '3D' },
];

const RESET = {
  'transform.x': 0, 'transform.y': 0, 'transform.z': 0, 'transform.scaleX': 1, 'transform.scaleY': 1,
  'transform.rotation': 0, 'transform.rotationX': 0, 'transform.rotationY': 0, 'transform.anchorX': 0,
  'transform.anchorY': 0, 'transform.skewX': 0, 'transform.skewY': 0,
};

const isMedia = (l: Layer): l is VideoLayer | ImageLayer => l.type === 'video' || l.type === 'image';
const FITS: { value: MediaFit; label: string }[] = [
  { value: 'contain', label: 'Fit' },
  { value: 'cover', label: 'Fill' },
  { value: 'fill', label: 'Stretch' },
];

export function TransformPanel({ layerId }: PanelProps) {
  const layer = useLayer(layerId);
  const comp = useComp();
  const playback = usePlayback();
  const [tab, setTab] = usePanelTab(TABS, 'basic');
  if (!layer || !comp) return null;

  const id = layer.id;
  const { width, height } = comp;
  const set = (values: Record<string, number>) =>
    useProjectStore.getState().setProperties(id, values, playback.getTime());
  const flip = (path: 'transform.scaleX' | 'transform.scaleY') =>
    set({ [path]: -Number(valueAt(layer, path, playback.getTime())) });

  return (
    <View style={styles.root}>
      <PanelTabs tabs={TABS} value={tab} onChange={setTab} tick />
      <PanelBody key={tab}>
      {tab === 'basic' ? (
        <>
          <PropertySlider
            layerId={id} path="transform.scaleX" linkedPaths={['transform.scaleY']} label="Scale"
            min={0} max={4} step={0.01} displayScale={100} unit="%" defaultValue={1} allowBeyondRange
          />
          <PropertySlider
            layerId={id} path="transform.rotation" label="Rotation" min={-180} max={180} step={1} unit="°"
            defaultValue={0} bipolar allowBeyondRange
          />
          <PropertySlider
            layerId={id} path="transform.x" label="Position X" min={-width} max={width} step={1} unit="px"
            defaultValue={0} bipolar allowBeyondRange
          />
          <PropertySlider
            layerId={id} path="transform.y" label="Position Y" min={-height} max={height} step={1} unit="px"
            defaultValue={0} bipolar allowBeyondRange
          />
          {isMedia(layer) ? (
            <>
              <Heading>Frame</Heading>
              <Segmented
                options={FITS}
                value={layer.fit}
                onChange={(fit) => useProjectStore.getState().updateLayer<VideoLayer | ImageLayer>(id, { fit })}
              />
            </>
          ) : null}
          <Row wrap>
            <Chip label="Centre" icon="lucide:locate" onPress={() => set({ 'transform.x': 0, 'transform.y': 0 })} />
            <Chip label="Flip" icon="lucide:flip-horizontal" onPress={() => flip('transform.scaleX')} accessibilityLabel="Flip left to right" />
            <Chip label="Flip" icon="lucide:flip-vertical" onPress={() => flip('transform.scaleY')} accessibilityLabel="Flip top to bottom" />
            <Chip label="Reset" icon="lucide:rotate-ccw" onPress={() => set(RESET)} accessibilityLabel="Reset transform" />
          </Row>
        </>
      ) : null}
      {tab === 'pivot' ? (
        <>
          <PropertySlider
            layerId={id} path="transform.anchorX" label="Pivot X" min={-width / 2} max={width / 2} step={1} unit="px"
            defaultValue={0} bipolar allowBeyondRange
          />
          <PropertySlider
            layerId={id} path="transform.anchorY" label="Pivot Y" min={-height / 2} max={height / 2} step={1} unit="px"
            defaultValue={0} bipolar allowBeyondRange
          />
          <PropertySlider
            layerId={id} path="transform.skewX" label="Skew X" min={-80} max={80} step={1} unit="°" defaultValue={0} bipolar
          />
          <PropertySlider
            layerId={id} path="transform.skewY" label="Skew Y" min={-80} max={80} step={1} unit="°" defaultValue={0} bipolar
          />
          <PropertySlider
            layerId={id} path="transform.scaleX" label="Width" min={-4} max={4} step={0.01} displayScale={100} unit="%"
            defaultValue={1} allowBeyondRange
          />
          <PropertySlider
            layerId={id} path="transform.scaleY" label="Height" min={-4} max={4} step={0.01} displayScale={100} unit="%"
            defaultValue={1} allowBeyondRange
          />
        </>
      ) : null}
      {tab === 'depth' ? (
        <>
          <PropertySlider
            layerId={id} path="transform.rotationX" label="Tilt" min={-180} max={180} step={1} unit="°" defaultValue={0} bipolar
          />
          <PropertySlider
            layerId={id} path="transform.rotationY" label="Turn" min={-180} max={180} step={1} unit="°" defaultValue={0} bipolar
          />
          <PropertySlider
            layerId={id} path="transform.z" label="Depth" min={-1000} max={1000} step={1} unit="px" defaultValue={0}
            bipolar allowBeyondRange
          />
        </>
      ) : null}
      </PanelBody>
    </View>
  );
}

const styles = StyleSheet.create({ root: { flex: 1 } });
