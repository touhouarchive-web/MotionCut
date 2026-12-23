import { useState } from 'react';

import { ColorPicker } from '../color/ColorPicker';
import { Sheet } from '../Sheet';
import { closeColorPicker } from './colorPicker';
import type { ColorPickerRequest } from './overlayStore';
import { useOverlayStore } from './overlayStore';

function OpenPicker({ request }: { request: ColorPickerRequest }) {
  const [value, setValue] = useState(request.value);
  return (
    <ColorPicker
      value={value}
      alpha={request.alpha}
      onBegin={request.onBegin}
      onEnd={request.onEnd}
      onPickFromCanvas={request.onPickFromCanvas}
      onChange={(hex) => {
        setValue(hex);
        request.onChange(hex);
      }}
    />
  );
}

export function ColorPickerHost() {
  const request = useOverlayStore((s) => s.picker);
  return (
    <Sheet visible={request !== null} onClose={() => closeColorPicker()} title={request?.title} height={0.46} scroll={false}>
      {request ? <OpenPicker key={request.id} request={request} /> : null}
    </Sheet>
  );
}
