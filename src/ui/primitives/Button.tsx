import { forwardRef, type ButtonHTMLAttributes } from 'react';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';
export type ButtonSize = 'sm' | 'md';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
}

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary: 'ui-cta font-medium',
  secondary:
    'border border-paper-border bg-[var(--bg-field)] text-[var(--text-primary)] hover:bg-paper-hover',
  ghost:
    'border border-transparent bg-transparent text-[var(--text-muted)] hover:bg-[var(--bg-field)] hover:text-[var(--text-primary)]',
  danger:
    'border border-transparent bg-paper-danger text-white font-medium hover:opacity-90',
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: 'h-7 px-3 text-[12px] leading-[16px]',
  md: 'h-9 px-3.5 text-[12px] leading-[16px]',
};

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'secondary', size = 'sm', className = '', type = 'button', ...props },
  ref
) {
  return (
    <button
      ref={ref}
      type={type}
      className={`ui-focus-ring inline-flex shrink-0 items-center justify-center gap-1.5 rounded-[var(--ui-radius-sm)] transition-colors disabled:pointer-events-none disabled:opacity-40 ${SIZE_CLASSES[size]} ${VARIANT_CLASSES[variant]} ${className}`}
      {...props}
    />
  );
});
