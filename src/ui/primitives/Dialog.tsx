import { useEffect, useId, useRef, type ReactNode, type RefObject } from 'react';
import { X } from 'lucide-react';

export type DialogSize = 'sm' | 'md' | 'lg' | 'xl';
export type DialogLayer = 'dialog' | 'confirm';

const SIZE_CLASSES: Record<DialogSize, string> = {
  sm: 'max-w-sm',
  md: 'max-w-md',
  lg: 'max-w-2xl',
  xl: 'max-w-3xl',
};

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

export interface DialogProps {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  icon?: ReactNode;
  headerRight?: ReactNode;
  footer?: ReactNode;
  size?: DialogSize;
  layer?: DialogLayer;
  busy?: boolean;
  dismissOnBackdrop?: boolean;
  dismissOnEscape?: boolean;
  initialFocusRef?: RefObject<HTMLElement | null>;
  ariaLabel?: string;
  bodyClassName?: string;
  children: ReactNode;
}

export function Dialog({
  open,
  onClose,
  title,
  icon,
  headerRight,
  footer,
  size = 'md',
  layer = 'dialog',
  busy = false,
  dismissOnBackdrop = true,
  dismissOnEscape = true,
  initialFocusRef,
  ariaLabel,
  bodyClassName = 'flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4',
  children,
}: DialogProps) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const busyRef = useRef(busy);
  busyRef.current = busy;
  const dismissOnEscapeRef = useRef(dismissOnEscape);
  dismissOnEscapeRef.current = dismissOnEscape;

  useEffect(() => {
    if (!open) return;
    const prevFocus =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const el = dialogRef.current;
    if (el) {
      const preferred = initialFocusRef?.current;
      const target =
        preferred && el.contains(preferred) && !preferred.hasAttribute('disabled')
          ? preferred
          : el.querySelector<HTMLElement>(FOCUSABLE_SELECTOR);
      (target ?? el).focus();
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (!dismissOnEscapeRef.current || busyRef.current || event.defaultPrevented) return;
        const active = document.activeElement;
        if (
          active instanceof HTMLInputElement ||
          active instanceof HTMLTextAreaElement ||
          active instanceof HTMLSelectElement
        ) {
          return;
        }
        event.preventDefault();
        event.stopPropagation();
        onCloseRef.current();
        return;
      }
      if (event.key === 'Tab' && dialogRef.current) {
        const focusables = Array.from(
          dialogRef.current.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)
        ).filter((node) => node.offsetParent !== null);
        if (focusables.length === 0) {
          event.preventDefault();
          dialogRef.current.focus();
          return;
        }
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        const active = document.activeElement;
        if (event.shiftKey) {
          if (active === first || active === dialogRef.current) {
            event.preventDefault();
            last.focus();
          }
        } else if (active === last) {
          event.preventDefault();
          first.focus();
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown, true);
    return () => {
      window.removeEventListener('keydown', handleKeyDown, true);
      if (prevFocus && document.contains(prevFocus)) {
        prevFocus.focus();
      }
    };
  }, [open]);

  if (!open) return null;

  const zClass = layer === 'confirm' ? 'z-[70]' : 'z-[50]';

  return (
    <div
      onMouseDown={(e) => {
        if (dismissOnBackdrop && !busy && e.target === e.currentTarget) {
          onClose();
        }
      }}
      className={`animate-fade-in ui-backdrop fixed inset-0 ${zClass} flex items-center justify-center bg-black/55 p-4`}
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby={ariaLabel ? undefined : titleId}
        aria-label={ariaLabel}
        className={`animate-modal-in flex max-h-[88vh] w-full ${SIZE_CLASSES[size]} flex-col overflow-hidden rounded-[var(--ui-radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-panel)] text-[var(--text-primary)] outline-none ui-surface-shadow`}
      >
        <div className="flex h-10 shrink-0 items-center justify-between gap-2 border-b border-[var(--border-subtle)] px-3.5">
          <div className="flex min-w-0 items-center gap-2">
            {icon && <span className="shrink-0">{icon}</span>}
            <h2
              id={titleId}
              className="truncate text-[13px] font-semibold leading-[18px] text-[var(--text-primary)]"
            >
              {title}
            </h2>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            {headerRight}
            <button
              type="button"
              disabled={busy}
              onClick={onClose}
              aria-label="Закрыть"
              title="Закрыть (Esc)"
              className="ui-focus-ring flex h-7 w-7 items-center justify-center rounded-[var(--ui-radius-sm)] text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-field)] hover:text-[var(--text-primary)] disabled:opacity-40"
            >
              <X className="h-3.5 w-3.5" strokeWidth={1.75} />
            </button>
          </div>
        </div>

        <div className={bodyClassName}>{children}</div>

        {footer && (
          <div className="flex shrink-0 items-center justify-between gap-2 border-t border-[var(--border-subtle)] bg-[var(--bg-chrome)]/60 px-4 py-2.5">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}
