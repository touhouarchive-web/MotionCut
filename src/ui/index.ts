/** Skin-neutral component kit. Import from '@/ui' only. Props: see props.ts. */
export * from './props';

// Look
export { alightTheme, capcutTheme, themeFor, useTheme } from './theme';
export type { Theme } from './theme';
export { tokens } from './tokens';
export { iconFont, isIconName } from './iconFont';

// Basics
export { Txt } from './Txt';
export { Icon } from './Icon';
export { IconButton } from './IconButton';
export { Button } from './Button';
export { Toggle } from './Toggle';
export { Segmented } from './Segmented';
export { Chip } from './Chip';
export { NumberField } from './NumberField';

// Panels
export { SearchField } from './SearchField';
export { UnderlineTabs } from './UnderlineTabs';
export { TileGrid } from './TileGrid';

// Sliders and properties
export { Slider } from './Slider';
export { PropertySlider } from './PropertySlider';
export { KeyframeButton } from './KeyframeButton';

// Colour
export { ColorPicker } from './color/ColorPicker';
export { ColorField } from './color/ColorField';
export { ColorProperty } from './color/ColorProperty';
export { ColorSwatch } from './color/ColorSwatch';

// Surfaces
export { Sheet } from './Sheet';
export { FloatingCard } from './FloatingCard';
export { ActionMenu } from './ActionMenu';
export { TextPrompt } from './TextPrompt';
export { ErrorBoundary } from './ErrorBoundary';

// Mount <UIHosts /> once, last, inside GestureHandlerRootView and PlaybackProvider.
export { UIHosts } from './hosts/UIHosts';
/** toast('Saved'); toast('Clip deleted', { action: { label: 'Undo', onPress } }) */
export { toast, useToastPlace } from './hosts/toast';
/** if (await confirm({ title: 'Delete project?', destructive: true })) ... */
export { confirm } from './hosts/confirm';
/** const name = await promptText({ title: 'Rename', initialValue }); null = cancelled */
export { promptText } from './hosts/promptText';
/** Exact number entry; resolves with the clamped value, or null. */
export { promptNumber } from './hosts/promptNumber';
/** showMenu({ title, items }) : the ActionMenu without a component. */
export { showMenu } from './hosts/showMenu';
/** openColorPicker({ title, value, onChange, onBegin, onEnd }) : picker in a sheet. */
export { closeColorPicker, openColorPicker } from './hosts/colorPicker';

// Curves
export { CurveEditor } from './curves/CurveEditor';
export { EasingPanel } from './curves/EasingPanel';
/** The rail beside a docked EasingPanel: swapDirection, copy, paste, applyToAll, segment times... */
export { useSegmentEasing } from './curves/useSegmentEasing';
export { EasingThumb } from './curves/EasingThumb';
export { SpeedCurveEditor } from './curves/SpeedCurveEditor';

// Live preview of transform values on the UI thread (what PropertySlider does while dragging)
export { releaseOverrides, transformKeyOf, writeOverrides } from './overrides';
export type { ReleaseTarget, TransformValues } from './overrides';

// Helpers
export { haptics } from './haptics';
export { useKeyboardHeight } from './useKeyboardHeight';
export { useBackHandler } from './useBackHandler';
/** Throttled playhead reads for labels; never select per-frame time in React. */
export { usePlayheadTime, usePlayheadValue } from './usePlayhead';
export { formatDuration, formatRate, formatTimecode, formatValue, parseNumber } from './format';
