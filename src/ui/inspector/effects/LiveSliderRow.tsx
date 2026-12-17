import { useEffect, useState } from 'react';
import { Slider } from '../../controls';

export function LiveSliderRow({
  label,
  value,
  min,
  max,
  step = 1,
  unit = '',
  onChangeStart,
  onChange,
  onChangeEnd,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  onChangeStart: () => void;
  onChange: (val: number) => void;
  onChangeEnd: () => void;
}) {
  const [previewVal, setPreviewVal] = useState<number | null>(null);
  useEffect(() => {
    setPreviewVal(null);
  }, [value]);
  const shown = previewVal !== null ? previewVal : value;

  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center justify-between text-[11px]">
        <span className="text-paper-muted">{label}</span>
        <span className="font-display tabular-nums text-paper-ink">
          {shown}
          {unit}
        </span>
      </div>
      <Slider
        value={value}
        min={min}
        max={max}
        step={step}
        commitOnRelease={false}
        ariaLabel={label}
        formatValue={(v) => `${v}${unit}`}
        onPreviewChange={setPreviewVal}
        onChangeStart={onChangeStart}
        onChange={(v) => {
          setPreviewVal(null);
          onChange(v);
        }}
        onChangeEnd={onChangeEnd}
      />
    </div>
  );
}
