import type { ReactNode } from 'react';
import { Check } from 'lucide-react';

export function Checkbox({
  checked,
  onChange,
  label,
  className = '',
  disabled,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label?: ReactNode;
  className?: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`flex items-center gap-2 text-left text-[12px] text-paper-ink disabled:cursor-default disabled:opacity-50 ${className}`}
    >
      <span
        className={`flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-[3px] border transition-colors ${
          checked
            ? 'border-[var(--tool-active-bg)] bg-[var(--tool-active-bg)] text-[var(--tool-active-fg)]'
            : 'border-paper-border bg-paper-bg'
        }`}
      >
        {checked && <Check className="h-2.5 w-2.5" strokeWidth={3} />}
      </span>
      {label !== undefined && <span>{label}</span>}
    </button>
  );
}
