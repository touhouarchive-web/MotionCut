import { useState } from 'react';

import type { TextAlign, TextLayer, TextStyle } from '@/engine/types';
import { useProjectStore } from '@/engine/useProjectStore';
import { ColorField, ColorProperty, PropertySlider, Segmented, Toggle } from '@/ui';

import { useComp, useGesture } from '../../state/hooks';
import { SubTabs, type TabOption } from '../frame';
import { FieldSlider, Heading, PanelBody } from '../parts';

type Part = 'colour' | 'outline' | 'background' | 'layout';
const PARTS: TabOption<Part>[] = [
  { value: 'colour', label: 'Colour' },
  { value: 'outline', label: 'Outline' },
  { value: 'background', label: 'Label' },
  { value: 'layout', label: 'Spacing' },
];
const ALIGN: { value: TextAlign; icon: string; accessibilityLabel: string }[] = [
  { value: 'left', icon: 'format-align-left', accessibilityLabel: 'Align left' },
  { value: 'center', icon: 'format-align-center', accessibilityLabel: 'Align centre' },
  { value: 'right', icon: 'format-align-right', accessibilityLabel: 'Align right' },
];

export function StyleTab({ layer }: { layer: TextLayer }) {
  const comp = useComp();
  const gesture = useGesture();
  const [tab, setTab] = useState<Part>('colour');
  if (!comp) return null;

  const { id, text } = layer;
  const patch = (style: Partial<TextStyle>) => useProjectStore.getState().updateTextStyle(id, style);
  const short = Math.min(comp.width, comp.height);
  const drag = { onBegin: gesture.begin, onEnd: gesture.end };
  const { background } = text;

  return (
    <>
      <SubTabs tabs={PARTS} value={tab} onChange={setTab} />
      <PanelBody>
        {tab === 'colour' ? (
          <>
            <ColorProperty layerId={id} path="text.color" label="Text colour" alpha />
            <PropertySlider
              layerId={id} path="transform.opacity" label="Opacity" min={0} max={1} step={0.01} displayScale={100} unit="%" defaultValue={1}
            />
          </>
        ) : null}
        {tab === 'outline' ? (
          <>
            <PropertySlider
              layerId={id} path="text.strokeWidth" label="Width" min={0} max={Math.round(short * 0.03)} step={1} unit="px" defaultValue={0}
            />
            <ColorProperty layerId={id} path="text.strokeColor" label="Outline colour" alpha />
          </>
        ) : null}
        {tab === 'background' ? (
          <>
            <Toggle
              label="Show a label behind the text"
              value={background.enabled}
              onChange={(enabled) => patch({ background: { ...background, enabled } })}
            />
            {background.enabled ? (
              <>
                <ColorField
                  label="Label colour" value={background.color} alpha {...drag}
                  onChange={(color) => patch({ background: { ...background, color } })}
                />
                <FieldSlider
                  label="Padding" value={background.padding} min={0} max={Math.round(short * 0.1)} step={1}
                  format={(v) => `${Math.round(v)}px`} {...drag}
                  onChange={(padding) => patch({ background: { ...background, padding } })}
                />
                <FieldSlider
                  label="Corners" value={background.radius} min={0} max={Math.round(short * 0.1)} step={1}
                  format={(v) => `${Math.round(v)}px`} {...drag}
                  onChange={(radius) => patch({ background: { ...background, radius } })}
                />
              </>
            ) : null}
          </>
        ) : null}
        {tab === 'layout' ? (
          <>
            <Segmented options={ALIGN} value={text.align} onChange={(align) => patch({ align })} accessibilityLabel="Alignment" />
            <PropertySlider
              layerId={id} path="text.letterSpacing" label="Letters" min={-20} max={100} step={1} unit="px" defaultValue={0} bipolar
            />
            <FieldSlider
              label="Lines" value={text.lineHeight} min={0.6} max={3} step={0.05} defaultValue={1.2}
              format={(v) => `${v.toFixed(2)}x`} {...drag}
              onChange={(lineHeight) => patch({ lineHeight })}
            />
            <Heading>Wrapping</Heading>
            <Toggle
              label="Wrap long lines"
              value={text.boxWidth !== null}
              onChange={(on) => patch({ boxWidth: on ? Math.round(comp.width * 0.8) : null })}
            />
            {text.boxWidth !== null ? (
              <FieldSlider
                label="Line width" value={text.boxWidth} min={Math.round(comp.width * 0.1)} max={comp.width} step={1}
                format={(v) => `${Math.round(v)}px`} {...drag}
                onChange={(boxWidth) => patch({ boxWidth: Math.round(boxWidth) })}
              />
            ) : null}
          </>
        ) : null}
      </PanelBody>
    </>
  );
}
