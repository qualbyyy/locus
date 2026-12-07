import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';

export interface HintTooltipProps {
  title: string;
  shortcut?: string;
  description?: string;
  disabled?: boolean;
  disabledReason?: string;
  side?: 'top' | 'bottom' | 'left' | 'right';
  className?: string;
  children: ReactNode;
}

const OPEN_DELAY_MS = 180;
const VIEWPORT_PAD = 8;

export function HintTooltip({
  title,
  shortcut,
  description,
  disabled = false,
  disabledReason,
  side = 'top',
  className = 'inline-flex',
  children,
}: HintTooltipProps) {
  const triggerRef = useRef<HTMLSpanElement | null>(null);
  const tipRef = useRef<HTMLDivElement | null>(null);
  const timerRef = useRef<number | null>(null);
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<{ left: number; top: number } | null>(null);

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const hide = useCallback(() => {
    clearTimer();
    setOpen(false);
  }, [clearTimer]);

  const scheduleShow = useCallback(() => {
    clearTimer();
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      setOpen(true);
    }, OPEN_DELAY_MS);
  }, [clearTimer]);

  useEffect(() => () => clearTimer(), [clearTimer]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') hide();
    };
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('scroll', hide, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('scroll', hide, true);
    };
  }, [hide, open]);

  useLayoutEffect(() => {
    if (!open || !triggerRef.current || !tipRef.current) {
      setCoords(null);
      return;
    }
    const anchor = triggerRef.current.getBoundingClientRect();
    const tip = tipRef.current.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const gap = 6;

    let left = anchor.left + anchor.width / 2 - tip.width / 2;
    let top = anchor.top - tip.height - gap;

    if (side === 'bottom' || (side === 'top' && top < VIEWPORT_PAD)) {
      top = anchor.bottom + gap;
    } else if (side === 'left') {
      left = anchor.left - tip.width - gap;
      top = anchor.top + anchor.height / 2 - tip.height / 2;
    } else if (side === 'right') {
      left = anchor.right + gap;
      top = anchor.top + anchor.height / 2 - tip.height / 2;
    }

    left = Math.max(VIEWPORT_PAD, Math.min(vw - tip.width - VIEWPORT_PAD, left));
    top = Math.max(VIEWPORT_PAD, Math.min(vh - tip.height - VIEWPORT_PAD, top));
    setCoords({ left, top });
  }, [open, side, title, description, disabled, disabledReason]);

  return (
    <span
      ref={triggerRef}
      onMouseEnter={scheduleShow}
      onMouseLeave={hide}
      onPointerDown={hide}
      onFocus={scheduleShow}
      onBlur={hide}
      className={className}
    >
      {children}
      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={tipRef}
            role="tooltip"
            style={{
              left: coords ? `${coords.left}px` : '-9999px',
              top: coords ? `${coords.top}px` : '-9999px',
            }}
            className={`pointer-events-none fixed z-[100] max-w-[230px] rounded-lg border border-paper-border bg-paper-panel px-2.5 py-1.5 text-[11px] leading-snug text-paper-ink ui-surface-shadow ${
              coords ? 'animate-tooltip-in' : 'opacity-0'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="font-medium text-paper-ink">{title}</span>
              {shortcut && (
                <kbd className="shrink-0 rounded bg-ui-control px-1 py-0.5 font-display text-[9.5px] text-paper-muted">
                  {shortcut}
                </kbd>
              )}
            </div>
            {disabled && disabledReason ? (
              <p className="mt-1 text-[10.5px] text-[var(--canvas-selection)]">
                {disabledReason}
              </p>
            ) : (
              description && (
                <p className="mt-1 text-[10.5px] text-paper-muted">{description}</p>
              )
            )}
          </div>,
          document.body
        )}
    </span>
  );
}
