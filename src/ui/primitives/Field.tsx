import type { ReactNode } from 'react';

export interface FieldProps {
  label?: ReactNode;
  htmlFor?: string;
  hint?: ReactNode;
  error?: ReactNode;
  className?: string;
  children: ReactNode;
}

export function Field({
  label,
  htmlFor,
  hint,
  error,
  className = '',
  children,
}: FieldProps) {
  return (
    <div className={`flex flex-col gap-1 ${className}`}>
      {label !== undefined && (
        <label
          htmlFor={htmlFor}
          className="text-[11px] font-medium leading-[14px] text-[var(--text-muted)]"
        >
          {label}
        </label>
      )}
      {children}
      {error ? (
        <p role="alert" className="text-[11px] leading-[14px] text-paper-danger">
          {error}
        </p>
      ) : (
        hint && (
          <p className="text-[11px] leading-[14px] text-[var(--text-muted)]">{hint}</p>
        )
      )}
    </div>
  );
}
