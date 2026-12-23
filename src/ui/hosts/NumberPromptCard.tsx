import { formatValue, parseNumber } from '../format';
import type { NumberPromptOptions } from '../props';
import { clampNumber } from '../sliderMath';
import { PromptCard } from './PromptCard';

export function NumberPromptCard({
  options,
  done,
}: {
  options: NumberPromptOptions;
  done: (value: number | null) => void;
}) {
  const { title, value, min, max, unit = '', displayScale = 1, decimals = 0 } = options;
  const show = (v: number) => formatValue(v, { displayScale, decimals });
  const range =
    min !== undefined && max !== undefined
      ? `From ${show(min)}${unit} to ${show(max)}${unit}`
      : min !== undefined
        ? `${show(min)}${unit} or more`
        : max !== undefined
          ? `${show(max)}${unit} or less`
          : undefined;
  return (
    <PromptCard
      options={{
        title,
        message: range,
        initialValue: show(value),
        keyboardType: 'numeric',
        selectAll: true,
        validate: (text) => (parseNumber(text) === null ? 'Type a number' : null),
      }}
      suffix={unit}
      onCancel={() => done(null)}
      onSubmit={(text) => {
        const typed = parseNumber(text);
        done(typed === null ? null : clampNumber(typed / displayScale, min ?? -Infinity, max ?? Infinity));
      }}
    />
  );
}
