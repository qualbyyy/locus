import { NumberField } from '../InspectorControls';

export function ToggleRow({
  label,
  hint,
  checked,
  disabled = false,
  onChange,
}: {
  label: string;
  hint?: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-label={label}
      aria-checked={checked}
      disabled={disabled}
      onClick={() => {
        if (!disabled) onChange(!checked);
      }}
      className="ui-focus-ring flex min-h-[44px] w-full items-center justify-between gap-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-chrome)]/60 px-4 py-2.5 text-left transition-colors hover:border-[var(--border-hover)] hover:bg-[var(--bg-chrome)] disabled:cursor-not-allowed disabled:opacity-50"
    >
      <div className="min-w-0 max-w-[420px]">
        <div className="text-[12.5px] font-medium text-paper-ink">{label}</div>
        {hint && <div className="text-[11.5px] leading-snug text-paper-muted">{hint}</div>}
      </div>
      <span
        aria-hidden="true"
        className={`flex h-5 w-9 shrink-0 items-center overflow-hidden rounded-full p-0.5 transition-colors duration-150 ${
          checked
            ? 'bg-[var(--tool-active-bg)]'
            : 'bg-[var(--toggle-track-off)]'
        }`}
      >
        <span
          className={`h-3.5 w-3.5 shrink-0 rounded-full shadow-sm transition-transform duration-200 ease-out ${
            checked
              ? 'translate-x-[1.125rem] bg-[var(--tool-active-fg)]'
              : 'translate-x-0 bg-[var(--toggle-knob-off)] ring-1 ring-black/15'
          }`}
        />
      </span>
    </button>
  );
}

export function SettingNumberRow({
  label,
  hint,
  value,
  min,
  max,
  step = 1,
  decimals = 0,
  onCommit,
}: {
  label: string;
  hint?: string;
  value: number;
  min?: number;
  max?: number;
  step?: number;
  decimals?: number;
  onCommit: (nextValue: number) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-chrome)]/75 px-3.5 py-2.5">
      <div className="min-w-0">
        <div className="text-[12px] font-medium text-paper-ink">{label}</div>
        {hint && <div className="text-[11px] text-paper-muted">{hint}</div>}
      </div>
      <div className="w-24 shrink-0">
        <NumberField
          value={value}
          min={min}
          max={max}
          step={step}
          decimals={decimals}
          onCommit={onCommit}
        />
      </div>
    </div>
  );
}
