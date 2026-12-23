import { View } from 'react-native';

import type { TextLayer, TextStyle } from '@/engine/types';
import { useProjectStore } from '@/engine/useProjectStore';
import { ColorField, NumberField, Toggle, tokens } from '@/ui';

import { Wrap } from '../common/parts';
import { ColorProp, Prop } from '../common/Prop';
import type { RailTarget } from '../state/alightUi';

/** What the left rail acts on beside these controls. */
export const TEXT_COLOUR: RailTarget = { paths: ['text.color'], title: 'Text colour', reset: null };

export function useTextPatch(id: string) {
  const updateTextStyle = useProjectStore((s) => s.updateTextStyle);
  return (patch: Partial<TextStyle>) => updateTextStyle(id, patch);
}

/** Text colour, outline and background box. Used by "Edit text" and "Colour & fill". */
export function TextColourControls({ layer }: { layer: TextLayer }) {
  const patch = useTextPatch(layer.id);
  const beginGesture = useProjectStore((s) => s.beginGesture);
  const endGesture = useProjectStore((s) => s.endGesture);
  const { background } = layer.text;
  const setBackground = (change: Partial<TextStyle['background']>) => patch({ background: { ...background, ...change } });
  return (
    <View style={{ gap: tokens.space.sm }}>
      <ColorProp layerId={layer.id} path="text.color" label="Text colour" alpha />
      <ColorProp layerId={layer.id} path="text.strokeColor" label="Outline colour" alpha />
      <Prop layerId={layer.id} path="text.strokeWidth" label="Outline width" min={0} max={60} step={0.5} unit="px" defaultValue={0} />
      <Toggle label="Background box" value={background.enabled} onChange={(enabled) => setBackground({ enabled })} />
      {background.enabled ? (
        <>
          <ColorField
            label="Box colour"
            value={background.color}
            alpha
            onBegin={beginGesture}
            onChange={(color) => setBackground({ color })}
            onEnd={endGesture}
          />
          <Wrap>
            <NumberField label="Padding" value={background.padding} min={0} max={400} step={2} unit="px" stepper onChange={(padding) => setBackground({ padding })} />
            <NumberField label="Corners" value={background.radius} min={0} max={400} step={2} unit="px" stepper onChange={(radius) => setBackground({ radius })} />
          </Wrap>
        </>
      ) : null}
    </View>
  );
}
