import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, Pipette } from 'lucide-react';
import { cmykToHex, hexToCmyk } from '../core/colorCmyk';
import { pauseHistory, resumeHistory, useEditorStore } from '../core/store';
import type { Scene } from '../core/types';
import {
  hexToHsv,
  hexToRgb,
  hsvToHex,
  hsvToRgb,
  rgbToHex,
  type HsvColor,
} from '../core/themes';

export interface SelectOption {
  value: string;
  label: string;
}

export function Select({
  value,
  options,
  onChange,
  className = '',
  ariaLabel,
  disabled,
  onHoverOption,
}: {
  value: string;
  options: readonly SelectOption[];
  onChange: (value: string) => void;
  className?: string;
  ariaLabel?: string;
  disabled?: boolean;
  onHoverOption?: (value: string | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const currentIndex = Math.max(
    0,
    options.findIndex((option) => option.value === value)
  );
  const [activeIndex, setActiveIndex] = useState(currentIndex);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const listboxRef = useRef<HTMLDivElement | null>(null);
  const [menuPos, setMenuPos] = useState<{
    left: number;
    top: number;
    width: number;
    maxHeight: number;
  } | null>(null);
  const onHoverRef = useRef(onHoverOption);
  onHoverRef.current = onHoverOption;
  const wasOpenRef = useRef(false);
  const selected = options[currentIndex];

  useLayoutEffect(() => {
    if (!open || !triggerRef.current) {
      setMenuPos(null);
      return;
    }
    const updatePos = () => {
      const rect = triggerRef.current?.getBoundingClientRect();
      if (!rect) return;
      const spaceBelow = window.innerHeight - rect.bottom - 8;
      const spaceAbove = rect.top - 8;
      const estimatedH = Math.min(224, options.length * 28 + 8);
      const openAbove = spaceBelow < Math.min(140, estimatedH) && spaceAbove > spaceBelow;
      const maxHeight = Math.max(96, Math.min(224, openAbove ? spaceAbove : spaceBelow));
      const top = openAbove
        ? Math.max(8, rect.top - Math.min(estimatedH, maxHeight) - 4)
        : rect.bottom + 4;
      setMenuPos({
        left: Math.max(8, Math.min(rect.left, window.innerWidth - rect.width - 8)),
        top,
        width: rect.width,
        maxHeight,
      });
    };
    updatePos();
    window.addEventListener('resize', updatePos);
    window.addEventListener('scroll', updatePos, true);
    return () => {
      window.removeEventListener('resize', updatePos);
      window.removeEventListener('scroll', updatePos, true);
    };
  }, [open, options.length]);

  useEffect(() => {
    if (!open) {
      if (wasOpenRef.current) {
        wasOpenRef.current = false;
        onHoverRef.current?.(null);
      }
      return;
    }
    wasOpenRef.current = true;
    setActiveIndex(currentIndex);
    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (
        !rootRef.current?.contains(target) &&
        !listboxRef.current?.contains(target)
      ) {
        setOpen(false);
      }
    };
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation?.();
        setOpen(false);
      }
    };
    window.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleEscape, true);
    return () => {
      window.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleEscape, true);
    };
  }, [open, currentIndex]);

  useEffect(
    () => () => {
      if (wasOpenRef.current) {
        wasOpenRef.current = false;
        onHoverRef.current?.(null);
      }
    },
    []
  );

  const commit = useCallback(
    (index: number) => {
      const option = options[index];
      if (!option) return;
      onChange(option.value);
      setOpen(false);
    },
    [onChange, options]
  );

  const handleKeyDown = (event: ReactKeyboardEvent) => {
    if (disabled) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (!open) {
        setOpen(true);
        setActiveIndex(currentIndex);
        return;
      }
      const delta = event.key === 'ArrowDown' ? 1 : -1;
      setActiveIndex((index) => {
        const next = index + delta;
        if (next < 0) return options.length - 1;
        if (next >= options.length) return 0;
        return next;
      });
      return;
    }
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      if (open) {
        commit(activeIndex);
      } else {
        setOpen(true);
      }
      return;
    }
    if (event.key === 'Escape' && open) {
      event.preventDefault();
      setOpen(false);
      return;
    }
    if (event.key === 'Home' && open) {
      event.preventDefault();
      setActiveIndex(0);
    }
    if (event.key === 'End' && open) {
      event.preventDefault();
      setActiveIndex(options.length - 1);
    }
  };

  return (
    <div ref={rootRef} className={`relative ${className}`}>
      <button
        ref={triggerRef}
        type="button"
        role="combobox"
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        disabled={disabled}
        onClick={() => setOpen((prev) => !prev)}
        onKeyDown={handleKeyDown}
        className="flex h-7 w-full items-center justify-between gap-2 rounded-lg border border-transparent bg-ui-control px-2.5 text-left text-[12px] text-paper-ink transition-colors hover:bg-paper-hover focus:border-paper-accent focus:outline-none disabled:cursor-default disabled:opacity-50"
      >
        <span className="truncate">{selected?.label ?? '—'}</span>
        <ChevronDown
          className={`h-3.5 w-3.5 shrink-0 text-paper-muted transition-transform duration-150 ${open ? 'rotate-180' : ''}`}
          strokeWidth={1.75}
        />
      </button>

      {open &&
        menuPos &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={listboxRef}
            role="listbox"
            aria-label={ariaLabel}
            onMouseLeave={() => onHoverOption?.(null)}
            style={{
              left: menuPos.left,
              top: menuPos.top,
              width: menuPos.width,
              maxHeight: menuPos.maxHeight,
              zIndex: 120,
            }}
            className="animate-menu-in fixed overflow-y-auto rounded-xl border border-paper-border bg-paper-panel py-1 ui-surface-shadow"
          >
            {options.map((option, index) => {
              const active = option.value === value;
              const highlighted = index === activeIndex;
              return (
                <button
                  key={option.value}
                  type="button"
                  role="option"
                  aria-selected={active}
                  onMouseEnter={() => {
                    setActiveIndex(index);
                    onHoverOption?.(option.value);
                  }}
                  onClick={() => {
                    onHoverOption?.(null);
                    commit(index);
                  }}
                  className={`flex h-7 w-full items-center justify-between gap-2 px-2.5 text-left text-[12px] ${
                    highlighted ? 'bg-paper-hover' : ''
                  } ${active ? 'font-medium text-paper-ink' : 'text-paper-ink'}`}
                >
                  <span className="truncate">{option.label}</span>
                  {active && (
                    <Check className="h-3.5 w-3.5 shrink-0 text-paper-accent" strokeWidth={2} />
                  )}
                </button>
              );
            })}
          </div>,
          document.body
        )}
    </div>
  );
}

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

function roundStepped(value: number, min: number, step: number): number {
  const stepped = min + Math.round((value - min) / step) * step;
  return Number(stepped.toFixed(step < 1 ? 6 : 0));
}

export function ScrubPill({
  label,
  value,
  min,
  max,
  step = 1,
  decimals = 0,
  unit = '',
  defaultValue,
  onChange,
  onChangeStart,
  onChangeEnd,
  className = '',
  ariaLabel,
  disabled,
}: {
  label?: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  decimals?: number;
  unit?: string;
  defaultValue?: number;
  onChange: (value: number) => void;
  onChangeStart?: () => void;
  onChangeEnd?: () => void;
  className?: string;
  ariaLabel?: string;
  disabled?: boolean;
}) {
  const safeMax = max > min ? max : min + 1;
  const clamped = Math.min(safeMax, Math.max(min, value));
  const percent = ((clamped - min) / (safeMax - min)) * 100;
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const inputRef = useRef<HTMLInputElement | null>(null);
  const dragRef = useRef<{
    startX: number;
    startVal: number;
    lastVal: number;
    moved: boolean;
    width: number;
    baseScene: Scene | null;
  } | null>(null);

  const formatNum = (n: number) =>
    decimals > 0 ? Number(n.toFixed(decimals)).toString() : String(Math.round(n));

  useEffect(() => {
    if (editing) {
      inputRef.current?.focus();
      inputRef.current?.select();
    }
  }, [editing]);

  const commitDraft = () => {
    const parsed = Number.parseFloat(draft.replace(',', '.'));
    if (Number.isFinite(parsed)) {
      const next = Math.min(safeMax, Math.max(min, parsed));
      onChange(roundStepped(next, min, step));
    }
    setEditing(false);
  };

  if (editing) {
    return (
      <div
        className={`flex h-7 items-center rounded-lg border border-paper-accent bg-ui-control px-2 ${className}`}
      >
        {label && (
          <span className="mr-1.5 shrink-0 text-[11px] text-paper-muted">{label}</span>
        )}
        <input
          ref={inputRef}
          type="text"
          inputMode="decimal"
          aria-label={ariaLabel ?? label}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commitDraft}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              commitDraft();
            } else if (e.key === 'Escape') {
              e.preventDefault();
              e.stopPropagation();
              setEditing(false);
            }
          }}
          className="min-w-0 flex-1 bg-transparent text-right font-display text-[11px] text-paper-ink outline-none"
        />
      </div>
    );
  }

  return (
    <div
      role="slider"
      tabIndex={disabled ? -1 : 0}
      aria-label={ariaLabel ?? label}
      aria-valuemin={min}
      aria-valuemax={safeMax}
      aria-valuenow={clamped}
      aria-disabled={disabled || undefined}
      onDoubleClick={() => {
        if (disabled || defaultValue === undefined) return;
        onChange(Math.min(safeMax, Math.max(min, defaultValue)));
      }}
      onKeyDown={(e) => {
        if (disabled) return;
        let next: number | null = null;
        if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') next = clamped - step;
        else if (e.key === 'ArrowRight' || e.key === 'ArrowUp') next = clamped + step;
        if (next === null) return;
        e.preventDefault();
        onChange(roundStepped(Math.min(safeMax, Math.max(min, next)), min, step));
      }}
      onPointerDown={(e) => {
        if (disabled || e.button !== 0) return;
        e.preventDefault();
        if (e.altKey && defaultValue !== undefined) {
          onChange(Math.min(safeMax, Math.max(min, defaultValue)));
          return;
        }
        const rect = e.currentTarget.getBoundingClientRect();
        e.currentTarget.setPointerCapture(e.pointerId);
        let baseScene: Scene | null = null;
        if (onChangeStart) {
          onChangeStart();
        } else {
          baseScene = useEditorStore.getState().scene;
          pauseHistory();
        }
        dragRef.current = {
          startX: e.clientX,
          startVal: clamped,
          lastVal: clamped,
          moved: false,
          width: Math.max(60, rect.width),
          baseScene,
        };
      }}
      onPointerMove={(e) => {
        const drag = dragRef.current;
        if (!drag || disabled) return;
        const dx = e.clientX - drag.startX;
        if (!drag.moved && Math.abs(dx) >= 3) {
          drag.moved = true;
        }
        if (!drag.moved) return;
        const mult = e.shiftKey ? 0.1 : 1;
        const delta = ((dx * mult) / drag.width) * (safeMax - min);
        const next = Math.min(safeMax, Math.max(min, drag.startVal + delta));
        const stepped = roundStepped(next, min, step);
        drag.lastVal = stepped;
        onChange(stepped);
      }}
      onPointerUp={(e) => {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
          e.currentTarget.releasePointerCapture(e.pointerId);
        }
        const drag = dragRef.current;
        dragRef.current = null;
        if (!drag) return;
        if (onChangeEnd) {
          onChangeEnd();
        } else if (drag.baseScene) {
          resumeHistory();
          if (drag.moved && Math.abs(drag.lastVal - drag.startVal) > 1e-9) {
            pauseHistory();
            useEditorStore.setState({ scene: drag.baseScene, livePreview: null });
            resumeHistory();
            onChange(drag.lastVal);
          }
        }
        if (!drag.moved && !disabled) {
          setDraft(formatNum(clamped));
          setEditing(true);
        }
      }}
      onPointerCancel={() => {
        const drag = dragRef.current;
        if (drag) {
          dragRef.current = null;
          if (onChangeEnd) {
            onChangeEnd();
          } else if (drag.baseScene) {
            if (drag.moved) {
              useEditorStore.setState({ scene: drag.baseScene, livePreview: null });
            }
            resumeHistory();
          }
        }
      }}
      title="Тяните влево/вправо (Shift — точнее), клик — ввод, Alt + клик — сброс"
      className={`relative flex h-7 select-none items-center justify-between gap-2 overflow-hidden rounded-lg bg-ui-control px-2.5 text-[11px] outline-none transition-colors hover:bg-paper-hover focus-visible:ring-1 focus-visible:ring-paper-accent ${
        disabled ? 'cursor-default opacity-50' : 'cursor-ew-resize'
      } ${className}`}
    >
      <span
        className="pointer-events-none absolute inset-y-0 left-0 bg-paper-accent/25 transition-[width] duration-75"
        style={{ width: `${percent}%` }}
      />
      {label && (
        <span className="relative z-10 truncate text-paper-muted">{label}</span>
      )}
      <span className="relative z-10 ml-auto font-display text-[11px] font-medium text-paper-ink tabular-nums">
        {formatNum(clamped)}
        {unit}
      </span>
    </div>
  );
}

export function Slider({
  value,
  min,
  max,
  step = 1,
  onChange,
  onPreviewChange,
  onChangeStart,
  onChangeEnd,
  commitOnRelease = true,
  formatValue,
  className = '',
  ariaLabel,
  disabled,
  size = 'sm',
  ticks,
  showTicks = true,
}: {
  value: number;
  min: number;
  max: number;
  step?: number;
  onChange: (value: number) => void;
  onPreviewChange?: (value: number) => void;
  onChangeStart?: () => void;
  onChangeEnd?: () => void;
  commitOnRelease?: boolean;
  formatValue?: (value: number) => string;
  className?: string;
  ariaLabel?: string;
  disabled?: boolean;
  size?: 'sm' | 'md';
  ticks?: readonly number[];
  showTicks?: boolean;
}) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const trackRef = useRef<HTMLDivElement | null>(null);
  const [dragging, setDragging] = useState(false);
  const [draftValue, setDraftValue] = useState<number | null>(null);
  const draggingRef = useRef(false);
  const draftRef = useRef<number | null>(null);
  const safeMax = max > min ? max : min + 1;
  const safeStep = step > 0 && Number.isFinite(step) ? step : 1;
  const activeValue = draftValue !== null ? draftValue : value;
  const clamped = Math.min(safeMax, Math.max(min, activeValue));
  const ratio = (clamped - min) / (safeMax - min);
  const thumbCss = size === 'md' ? '1.25rem' : '0.875rem';
  const thumbHalfCss = size === 'md' ? '0.625rem' : '0.4375rem';

  const resolvedTicks = useMemo(() => {
    if (ticks) return ticks;
    if (!showTicks) return undefined;
    const stepCount = Math.round((safeMax - min) / safeStep);
    if (
      stepCount >= 2 &&
      stepCount <= 15 &&
      Math.abs(min + stepCount * safeStep - safeMax) < 1e-4
    ) {
      return Array.from({ length: stepCount + 1 }, (_, idx) =>
        roundStepped(min + idx * safeStep, min, safeStep)
      );
    }
    return [0, 0.25, 0.5, 0.75, 1].map((t) => min + (safeMax - min) * t);
  }, [ticks, showTicks, safeStep, min, safeMax]);

  const computeValueFromClientX = useCallback(
    (clientX: number): number | null => {
      const rect = (trackRef.current ?? rootRef.current)?.getBoundingClientRect();
      if (!rect || rect.width === 0) return null;
      const liveThumbPx = rect.height > 0 ? rect.height : size === 'md' ? 20 : 14;
      const usableWidth = Math.max(1, rect.width - liveThumbPx);
      const nextRatio = Math.min(
        1,
        Math.max(0, (clientX - rect.left - liveThumbPx / 2) / usableWidth)
      );
      return roundStepped(min + (safeMax - min) * nextRatio, min, safeStep);
    },
    [min, safeMax, safeStep, size]
  );

  const handleKeyDown = (event: ReactKeyboardEvent) => {
    if (disabled) return;
    let next: number | null = null;
    if (event.key === 'ArrowLeft' || event.key === 'ArrowDown') {
      next = clamped - safeStep;
    } else if (event.key === 'ArrowRight' || event.key === 'ArrowUp') {
      next = clamped + safeStep;
    } else if (event.key === 'PageDown') {
      next = clamped - safeStep * 10;
    } else if (event.key === 'PageUp') {
      next = clamped + safeStep * 10;
    } else if (event.key === 'Home') {
      next = min;
    } else if (event.key === 'End') {
      next = safeMax;
    }
    if (next === null) return;
    event.preventDefault();
    const stepped = roundStepped(Math.min(safeMax, Math.max(min, next)), min, safeStep);
    onChangeStart?.();
    onChange(stepped);
    onChangeEnd?.();
  };

  const trackHeightClass = size === 'md' ? 'h-5' : 'h-3.5';
  const thumbSizeClass = size === 'md' ? 'h-5 w-5' : 'h-3.5 w-3.5';
  const dotSizeClass = size === 'md' ? 'h-1 w-1' : 'h-0.5 w-0.5';
  const fillWidth = `calc(${thumbCss} + ${ratio} * (100% - ${thumbCss}))`;
  const thumbLeft = `calc(${thumbHalfCss} + ${ratio} * (100% - ${thumbCss}))`;
  const bubbleLabel = formatValue
    ? formatValue(clamped)
    : Number.isInteger(safeStep)
      ? String(Math.round(clamped))
      : clamped.toFixed(safeStep < 0.1 ? 2 : 1);

  return (
    <div
      ref={rootRef}
      role="slider"
      tabIndex={disabled ? -1 : 0}
      aria-label={ariaLabel}
      aria-valuemin={min}
      aria-valuemax={safeMax}
      aria-valuenow={clamped}
      aria-disabled={disabled || undefined}
      onKeyDown={handleKeyDown}
      onPointerDown={(event) => {
        if (disabled) return;
        event.preventDefault();
        if (typeof event.currentTarget.setPointerCapture === 'function') {
          try {
            event.currentTarget.setPointerCapture(event.pointerId);
          } catch {
            // Synthetic pointer events in tests may not register a pointerId
          }
        }
        draggingRef.current = true;
        setDragging(true);
        const next = computeValueFromClientX(event.clientX);
        if (commitOnRelease) {
          if (next !== null) {
            draftRef.current = next;
            setDraftValue(next);
            onPreviewChange?.(next);
          }
        } else {
          onChangeStart?.();
          if (next !== null) {
            onPreviewChange?.(next);
            onChange(next);
          }
        }
      }}
      onPointerMove={(event) => {
        if (!draggingRef.current || disabled) return;
        const next = computeValueFromClientX(event.clientX);
        if (next === null) return;
        if (commitOnRelease) {
          if (draftRef.current !== next) {
            draftRef.current = next;
            setDraftValue(next);
            onPreviewChange?.(next);
          }
        } else {
          onPreviewChange?.(next);
          onChange(next);
        }
      }}
      onPointerUp={(event) => {
        if (
          typeof event.currentTarget.hasPointerCapture === 'function' &&
          event.currentTarget.hasPointerCapture(event.pointerId)
        ) {
          event.currentTarget.releasePointerCapture(event.pointerId);
        }
        if (draggingRef.current) {
          draggingRef.current = false;
          setDragging(false);
          if (commitOnRelease) {
            const finalVal = draftRef.current;
            draftRef.current = null;
            setDraftValue(null);
            if (finalVal !== null) {
              onChangeStart?.();
              onChange(finalVal);
              onChangeEnd?.();
            }
          } else {
            onChangeEnd?.();
          }
        }
      }}
      onPointerCancel={() => {
        if (draggingRef.current) {
          draggingRef.current = false;
          setDragging(false);
          if (commitOnRelease) {
            draftRef.current = null;
            setDraftValue(null);
            onPreviewChange?.(value);
          } else {
            onChangeEnd?.();
          }
        }
      }}
      className={`group/slider relative flex w-full cursor-pointer select-none items-center rounded-full outline-none focus-visible:ring-1 focus-visible:ring-paper-accent ${
        size === 'md' ? 'h-6' : 'h-5'
      } ${disabled ? 'cursor-default opacity-50' : ''} ${className}`}
    >
      <div
        ref={trackRef}
        className={`relative w-full overflow-hidden rounded-full border border-[var(--border-subtle)] bg-[var(--bg-seg-track)] transition-colors group-hover/slider:border-[var(--border-hover)] ${trackHeightClass}`}
      >
        <div
          className={`absolute inset-y-0 left-0 rounded-full shadow-[inset_0_1px_0_rgba(255,255,255,0.12)] ${
            dragging
              ? 'bg-paper-ink/35'
              : 'slider-fill-animated bg-paper-ink/25 group-hover/slider:bg-paper-ink/30'
          }`}
          style={{ width: fillWidth }}
        />
        {resolvedTicks?.map((tick) => {
          const tickRatio = Math.min(1, Math.max(0, (tick - min) / (safeMax - min)));
          const active = tick <= clamped + 1e-6;
          return (
            <span
              key={tick}
              aria-hidden="true"
              className={`pointer-events-none absolute top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full transition-colors duration-150 ${dotSizeClass} ${
                active ? 'bg-paper-ink/55' : 'bg-paper-muted/45'
              }`}
              style={{
                left: `calc(${thumbHalfCss} + ${tickRatio} * (100% - ${thumbCss}))`,
              }}
            />
          );
        })}
      </div>
      {dragging && (
        <div
          role="presentation"
          className="slider-value-bubble pointer-events-none absolute -top-6 z-30 -translate-x-1/2 whitespace-nowrap rounded-md border border-paper-border bg-paper-panel px-1.5 py-0.5 font-display text-[10px] font-medium text-paper-ink tabular-nums ui-surface-shadow"
          style={{ left: thumbLeft }}
        >
          {bubbleLabel}
        </div>
      )}
      <div
        className={`pointer-events-none absolute top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[var(--tool-active-bg)] ring-1 ring-black/15 ${thumbSizeClass} ${
          dragging
            ? 'slider-thumb-base scale-[1.16] shadow-[0_2px_8px_rgba(0,0,0,0.55)] ring-2 ring-paper-accent/40'
            : 'slider-thumb-animated shadow-[0_1px_4px_rgba(0,0,0,0.45)] group-hover/slider:scale-110'
        }`}
        style={{ left: thumbLeft }}
      />
    </div>
  );
}

export const DEFAULT_COLOR_SWATCHES = [
  '#1c1b1a',
  '#6b665e',
  '#ffffff',
  '#f5f2eb',
  '#dfd9ce',
  '#da7756',
  '#c86443',
  '#b83b2e',
  '#e9c46a',
  '#2f5d62',
  '#264653',
  '#457b9d',
  '#6a4c93',
  '#8ac926',
  '#f4a261',
  '#ef476f',
];

const HEX_PATTERN = /^#[0-9a-fA-F]{6}$/;
const WHEEL_SIZE = 156;
const WHEEL_RADIUS = WHEEL_SIZE / 2;
const POPOVER_WIDTH = 248;
const EMPTY_DOC_SWATCHES: NonNullable<ReturnType<typeof useEditorStore.getState>['scene']['swatches']> = [];

type ColorFormatTab = 'hex' | 'rgb' | 'hsl' | 'cmyk';

function rgbToHsl(r: number, g: number, b: number): { h: number; s: number; l: number } {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  if (max === min) return { h: 0, s: 0, l: Math.round(l * 100) };
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === rn) h = (gn - bn) / d + (gn < bn ? 6 : 0);
  else if (max === gn) h = (bn - rn) / d + 2;
  else h = (rn - gn) / d + 4;
  return {
    h: Math.round(h * 60),
    s: Math.round(s * 100),
    l: Math.round(l * 100),
  };
}

function hslToHex(h: number, s: number, l: number): string {
  const hn = (((h % 360) + 360) % 360) / 360;
  const sn = Math.max(0, Math.min(100, s)) / 100;
  const ln = Math.max(0, Math.min(100, l)) / 100;
  if (sn === 0) {
    const v = Math.round(ln * 255);
    return rgbToHex(v, v, v);
  }
  const q = ln < 0.5 ? ln * (1 + sn) : ln + sn - ln * sn;
  const p = 2 * ln - q;
  const hue2rgb = (t: number) => {
    let tt = t;
    if (tt < 0) tt += 1;
    if (tt > 1) tt -= 1;
    if (tt < 1 / 6) return p + (q - p) * 6 * tt;
    if (tt < 1 / 2) return q;
    if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
    return p;
  };
  return rgbToHex(
    Math.round(hue2rgb(hn + 1 / 3) * 255),
    Math.round(hue2rgb(hn) * 255),
    Math.round(hue2rgb(hn - 1 / 3) * 255)
  );
}

let cachedWheelRgba: Uint8ClampedArray | null = null;

function getWheelBaseRgba(): Uint8ClampedArray {
  if (cachedWheelRgba) return cachedWheelRgba;
  const data = new Uint8ClampedArray(WHEEL_SIZE * WHEEL_SIZE * 4);
  for (let py = 0; py < WHEEL_SIZE; py += 1) {
    for (let px = 0; px < WHEEL_SIZE; px += 1) {
      const dx = px + 0.5 - WHEEL_RADIUS;
      const dy = py + 0.5 - WHEEL_RADIUS;
      const dist = Math.hypot(dx, dy);
      const idx = (py * WHEEL_SIZE + px) * 4;
      if (dist > WHEEL_RADIUS) {
        data[idx + 3] = 0;
        continue;
      }
      const hue = ((Math.atan2(dy, dx) * 180) / Math.PI + 360) % 360;
      const sat = Math.min(1, dist / WHEEL_RADIUS);
      const { r, g, b } = hsvToRgb(hue, sat, 1);
      const edgeAlpha = dist > WHEEL_RADIUS - 1 ? Math.max(0, WHEEL_RADIUS - dist) : 1;
      data[idx] = r;
      data[idx + 1] = g;
      data[idx + 2] = b;
      data[idx + 3] = Math.round(edgeAlpha * 255);
    }
  }
  cachedWheelRgba = data;
  return data;
}

function drawWheelCanvas(canvas: HTMLCanvasElement, valueV: number): void {
  const ctx = canvas.getContext('2d');
  if (!ctx || typeof ctx.createImageData !== 'function') return;
  const img = ctx.createImageData(WHEEL_SIZE, WHEEL_SIZE);
  img.data.set(getWheelBaseRgba());
  ctx.putImageData(img, 0, 0);
  if (valueV < 0.999) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(WHEEL_RADIUS, WHEEL_RADIUS, WHEEL_RADIUS, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(0, 0, 0, ${(1 - Math.max(0, Math.min(1, valueV))).toFixed(3)})`;
    ctx.fill();
    ctx.restore();
  }
}

export function ColorField({
  value,
  onChange,
  className = '',
  ariaLabel = 'Цвет',
  swatches = DEFAULT_COLOR_SWATCHES,
}: {
  value: string;
  onChange: (hex: string) => void;
  className?: string;
  ariaLabel?: string;
  swatches?: string[];
}) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(value);
  const [activeTab, setActiveTab] = useState<'palette' | 'document'>('palette');
  const [colorFormat, setColorFormat] = useState<ColorFormatTab>('hex');
  const docSwatches = useEditorStore((s) => s.scene.swatches) ?? EMPTY_DOC_SWATCHES;
  const safeValue = HEX_PATTERN.test(value) ? value.toLowerCase() : '#1c1b1a';
  const [hsv, setHsv] = useState<HsvColor>(
    () => hexToHsv(safeValue) ?? { h: 0, s: 0, v: 0.1 }
  );
  const [pos, setPos] = useState<{ top: number; left: number }>({ top: 0, left: 0 });
  const [wheelDragging, setWheelDragging] = useState(false);
  const [valDragging, setValDragging] = useState(false);

  const rootRef = useRef<HTMLDivElement | null>(null);
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const wheelCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const valueTrackRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) setDraft(value);
  }, [value, open]);

  useEffect(() => {
    const currentHex = hsvToHex(hsv.h, hsv.s, hsv.v);
    if (safeValue !== currentHex) {
      const parsed = hexToHsv(safeValue);
      if (parsed) {
        setHsv((prev) => ({
          h: parsed.s < 1e-4 ? prev.h : parsed.h,
          s: parsed.s,
          v: parsed.v,
        }));
      }
    }
  }, [safeValue]);

  const updatePopoverPosition = useCallback(() => {
    const trigger = buttonRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const popH = popoverRef.current?.offsetHeight ?? 320;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const margin = 8;

    let top = rect.bottom + 4;
    if (top + popH > vh - margin && rect.top - 4 - popH >= margin) {
      top = rect.top - 4 - popH;
    } else {
      top = Math.max(margin, Math.min(top, vh - popH - margin));
    }
    const left = Math.max(margin, Math.min(rect.left, vw - POPOVER_WIDTH - margin));
    setPos({ top, left });
  }, []);

  useLayoutEffect(() => {
    if (!open) return;
    updatePopoverPosition();
  }, [open, updatePopoverPosition]);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (
        !rootRef.current?.contains(target) &&
        !popoverRef.current?.contains(target)
      ) {
        setOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation();
        setOpen(false);
      }
    };
    const handleReposition = () => updatePopoverPosition();
    window.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown, true);
    window.addEventListener('resize', handleReposition);
    window.addEventListener('scroll', handleReposition, true);
    return () => {
      window.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown, true);
      window.removeEventListener('resize', handleReposition);
      window.removeEventListener('scroll', handleReposition, true);
    };
  }, [open, updatePopoverPosition]);

  useEffect(() => {
    if (!open || !wheelCanvasRef.current) return;
    drawWheelCanvas(wheelCanvasRef.current, hsv.v);
  }, [open, hsv.v]);

  const commitHsv = useCallback(
    (next: HsvColor) => {
      setHsv(next);
      const hex = hsvToHex(next.h, next.s, next.v);
      setDraft(hex);
      onChange(hex);
    },
    [onChange]
  );

  const updateWheelFromPoint = useCallback(
    (clientX: number, clientY: number) => {
      const canvas = wheelCanvasRef.current;
      if (!canvas) return;
      const rect = canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const radius = Math.min(rect.width, rect.height) / 2;
      const dx = clientX - cx;
      const dy = clientY - cy;
      const s = Math.min(1, Math.hypot(dx, dy) / Math.max(1, radius));
      const h =
        s < 1e-4 ? hsv.h : ((Math.atan2(dy, dx) * 180) / Math.PI + 360) % 360;
      commitHsv({ h, s, v: hsv.v });
    },
    [commitHsv, hsv.h, hsv.v]
  );

  const updateValueFromClientX = useCallback(
    (clientX: number) => {
      const track = valueTrackRef.current;
      if (!track) return;
      const rect = track.getBoundingClientRect();
      if (rect.width <= 0) return;
      const v = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
      commitHsv({ h: hsv.h, s: hsv.s, v });
    },
    [commitHsv, hsv.h, hsv.s]
  );

  const apply = (hex: string) => {
    const normalized = hex.toLowerCase();
    const parsed = hexToHsv(normalized);
    if (parsed) {
      setHsv((prev) => ({
        h: parsed.s < 1e-4 ? prev.h : parsed.h,
        s: parsed.s,
        v: parsed.v,
      }));
    }
    onChange(normalized);
    setDraft(normalized);
  };

  const markerAngleRad = (hsv.h * Math.PI) / 180;
  const markerRadius = hsv.s * WHEEL_RADIUS;
  const markerX = WHEEL_RADIUS + Math.cos(markerAngleRad) * markerRadius;
  const markerY = WHEEL_RADIUS + Math.sin(markerAngleRad) * markerRadius;
  const fullBrightnessHex = hsvToHex(hsv.h, hsv.s, 1);
  const rgb = hexToRgb(safeValue) ?? { r: 28, g: 27, b: 26 };
  const hsl = rgbToHsl(rgb.r, rgb.g, rgb.b);
  const cmyk = hexToCmyk(safeValue);

  const handlePickEyedropper = async () => {
    const win = window as unknown as {
      EyeDropper?: new () => { open: () => Promise<{ sRGBHex: string }> };
    };
    if (typeof win.EyeDropper === 'function') {
      try {
        const res = await new win.EyeDropper().open();
        if (HEX_PATTERN.test(res.sRGBHex)) {
          apply(res.sRGBHex);
          return;
        }
      } catch {
        // user cancelled native eyedropper
      }
    }
    useEditorStore.getState().setActiveTool('eyedropper');
    setOpen(false);
  };

  const popover = open ? (
    <div
      ref={popoverRef}
      style={{ top: pos.top, left: pos.left, width: POPOVER_WIDTH }}
      className="fixed z-[120] rounded-xl border border-paper-border bg-paper-panel p-2.5 ui-surface-shadow"
    >
      <div className="ui-seg-track mb-2 flex items-stretch gap-1 rounded-lg p-0.5">
        <button
          type="button"
          onClick={() => setActiveTab('palette')}
          className={`flex min-h-6 flex-1 items-center justify-center rounded-md px-1.5 py-1 text-[11px] font-medium whitespace-nowrap transition-colors ${
            activeTab === 'palette'
              ? 'ui-seg-active'
              : 'text-paper-muted hover:text-paper-ink'
          }`}
        >
          Палитра
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('document')}
          className={`flex min-h-6 flex-1 items-center justify-center rounded-md px-1.5 py-1 text-[11px] font-medium whitespace-nowrap transition-colors ${
            activeTab === 'document'
              ? 'ui-seg-active'
              : 'text-paper-muted hover:text-paper-ink'
          }`}
        >
          Документ
        </button>
      </div>

      {activeTab === 'palette' ? (
        <>
          <div className="flex flex-col items-center gap-2">
            <div
              className="relative select-none touch-none"
              style={{ width: WHEEL_SIZE, height: WHEEL_SIZE }}
              onPointerDown={(event) => {
                event.preventDefault();
                event.currentTarget.setPointerCapture(event.pointerId);
                setWheelDragging(true);
                updateWheelFromPoint(event.clientX, event.clientY);
              }}
              onPointerMove={(event) => {
                if (!wheelDragging) return;
                updateWheelFromPoint(event.clientX, event.clientY);
              }}
              onPointerUp={(event) => {
                if (event.currentTarget.hasPointerCapture(event.pointerId)) {
                  event.currentTarget.releasePointerCapture(event.pointerId);
                }
                setWheelDragging(false);
              }}
              onPointerCancel={() => setWheelDragging(false)}
            >
              <canvas
                ref={wheelCanvasRef}
                width={WHEEL_SIZE}
                height={WHEEL_SIZE}
                aria-label="Цветовой круг"
                className="block h-full w-full cursor-crosshair rounded-full"
              />
              <span
                className="pointer-events-none absolute h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-[0_0_0_1px_rgba(0,0,0,0.55)]"
                style={{
                  left: markerX,
                  top: markerY,
                  backgroundColor: safeValue,
                }}
              />
            </div>

            <div className="flex w-full flex-col gap-1">
              <div className="flex items-center justify-between text-[10px] text-paper-muted">
                <span>Яркость</span>
                <span className="font-display text-paper-ink">
                  {Math.round(hsv.v * 100)}%
                </span>
              </div>
              <div
                ref={valueTrackRef}
                role="slider"
                tabIndex={0}
                aria-label="Яркость цвета"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round(hsv.v * 100)}
                onKeyDown={(event) => {
                  let delta = 0;
                  if (event.key === 'ArrowLeft' || event.key === 'ArrowDown') delta = -0.02;
                  else if (event.key === 'ArrowRight' || event.key === 'ArrowUp') delta = 0.02;
                  if (delta === 0) return;
                  event.preventDefault();
                  commitHsv({
                    h: hsv.h,
                    s: hsv.s,
                    v: Math.min(1, Math.max(0, hsv.v + delta)),
                  });
                }}
                onPointerDown={(event) => {
                  event.preventDefault();
                  event.currentTarget.setPointerCapture(event.pointerId);
                  setValDragging(true);
                  updateValueFromClientX(event.clientX);
                }}
                onPointerMove={(event) => {
                  if (!valDragging) return;
                  updateValueFromClientX(event.clientX);
                }}
                onPointerUp={(event) => {
                  if (event.currentTarget.hasPointerCapture(event.pointerId)) {
                    event.currentTarget.releasePointerCapture(event.pointerId);
                  }
                  setValDragging(false);
                }}
                onPointerCancel={() => setValDragging(false)}
                className="relative h-3 w-full cursor-pointer select-none rounded-full border border-paper-border outline-none focus-visible:ring-1 focus-visible:ring-paper-accent"
                style={{
                  background: `linear-gradient(90deg, #000000 0%, ${fullBrightnessHex} 100%)`,
                }}
              >
                <span
                  className="pointer-events-none absolute top-1/2 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-[0_0_0_1px_rgba(0,0,0,0.55)]"
                  style={{
                    left: `${hsv.v * 100}%`,
                    backgroundColor: safeValue,
                  }}
                />
              </div>
            </div>
          </div>

          <div className="mt-2.5 grid grid-cols-8 gap-1">
            {swatches.map((swatch) => (
              <button
                key={swatch}
                type="button"
                aria-label={swatch}
                title={swatch}
                onClick={() => apply(swatch)}
                className={`h-4 w-4 rounded-[4px] border ${
                  swatch.toLowerCase() === value.toLowerCase()
                    ? 'border-paper-accent ring-1 ring-paper-accent'
                    : 'border-black/15'
                }`}
                style={{ backgroundColor: swatch }}
              />
            ))}
          </div>
        </>
      ) : (
        <div className="flex max-h-52 flex-col gap-1 overflow-y-auto py-0.5">
          {docSwatches.length === 0 ? (
            <div className="rounded-lg bg-ui-control px-2.5 py-3 text-center text-[11px] text-paper-muted">
              В документе пока нет глобальных свотчей
            </div>
          ) : (
            docSwatches.map((sw) => (
              <button
                key={sw.id}
                type="button"
                onClick={() => apply(sw.color)}
                className={`flex items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[11px] transition-colors ${
                  sw.color.toLowerCase() === safeValue
                    ? 'bg-paper-accent/18 text-paper-ink'
                    : 'bg-ui-control/70 text-paper-ink hover:bg-paper-hover'
                }`}
              >
                <span
                  className="h-4 w-4 shrink-0 rounded-[4px] border border-black/15"
                  style={{ backgroundColor: sw.color }}
                />
                <span className="min-w-0 flex-1 truncate">{sw.name}</span>
                <span className="font-display text-[10px] text-paper-muted">
                  {sw.color.toUpperCase()}
                </span>
              </button>
            ))
          )}
        </div>
      )}

      <div className="ui-seg-track mt-2 flex items-stretch gap-1 rounded-lg p-0.5 text-[10px]">
        {(['hex', 'rgb', 'hsl', 'cmyk'] as const).map((fmt) => (
          <button
            key={fmt}
            type="button"
            onClick={() => setColorFormat(fmt)}
            className={`flex min-h-5 flex-1 items-center justify-center rounded-md py-0.5 font-medium uppercase whitespace-nowrap transition-colors ${
              colorFormat === fmt
                ? 'ui-seg-active'
                : 'text-paper-muted hover:text-paper-ink'
            }`}
          >
            {fmt}
          </button>
        ))}
      </div>

      <div className="mt-1.5 flex items-center gap-1.5">
        <span
          className="h-6 w-6 shrink-0 rounded-md border border-paper-border"
          style={{ backgroundColor: HEX_PATTERN.test(draft) ? draft : safeValue }}
        />

        {colorFormat === 'hex' && (
          <input
            type="text"
            value={draft}
            spellCheck={false}
            onChange={(event) => {
              const next = event.target.value;
              setDraft(next);
              if (HEX_PATTERN.test(next)) {
                const normalized = next.toLowerCase();
                const parsed = hexToHsv(normalized);
                if (parsed) {
                  setHsv((prev) => ({
                    h: parsed.s < 1e-4 ? prev.h : parsed.h,
                    s: parsed.s,
                    v: parsed.v,
                  }));
                }
                onChange(normalized);
              }
            }}
            onBlur={() => {
              if (!HEX_PATTERN.test(draft)) {
                setDraft(value);
              }
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                if (HEX_PATTERN.test(draft)) {
                  apply(draft);
                  setOpen(false);
                }
              } else if (event.key === 'Escape') {
                setDraft(value);
                setOpen(false);
              }
            }}
            className="h-6 min-w-0 flex-1 rounded-md border border-transparent bg-ui-control px-1.5 font-display text-[11px] text-paper-ink outline-none focus:border-paper-accent"
          />
        )}

        {colorFormat === 'rgb' && (
          <div className="grid min-w-0 flex-1 grid-cols-3 gap-1">
            {([
              ['R', rgb.r, (v: number) => apply(rgbToHex(v, rgb.g, rgb.b))],
              ['G', rgb.g, (v: number) => apply(rgbToHex(rgb.r, v, rgb.b))],
              ['B', rgb.b, (v: number) => apply(rgbToHex(rgb.r, rgb.g, v))],
            ] as const).map(([lbl, val, commitFn]) => (
              <input
                key={lbl}
                type="number"
                min={0}
                max={255}
                aria-label={lbl}
                value={val}
                onChange={(e) => {
                  const n = Number(e.target.value);
                  if (Number.isFinite(n)) commitFn(Math.max(0, Math.min(255, Math.round(n))));
                }}
                className="h-6 w-full rounded-md bg-ui-control px-1 text-center font-display text-[10px] text-paper-ink outline-none focus:ring-1 focus:ring-paper-accent"
              />
            ))}
          </div>
        )}

        {colorFormat === 'hsl' && (
          <div className="grid min-w-0 flex-1 grid-cols-3 gap-1">
            {([
              ['H', hsl.h, 360, (v: number) => apply(hslToHex(v, hsl.s, hsl.l))],
              ['S', hsl.s, 100, (v: number) => apply(hslToHex(hsl.h, v, hsl.l))],
              ['L', hsl.l, 100, (v: number) => apply(hslToHex(hsl.h, hsl.s, v))],
            ] as const).map(([lbl, val, maxVal, commitFn]) => (
              <input
                key={lbl}
                type="number"
                min={0}
                max={maxVal}
                aria-label={lbl}
                value={val}
                onChange={(e) => {
                  const n = Number(e.target.value);
                  if (Number.isFinite(n)) commitFn(Math.max(0, Math.min(maxVal, Math.round(n))));
                }}
                className="h-6 w-full rounded-md bg-ui-control px-1 text-center font-display text-[10px] text-paper-ink outline-none focus:ring-1 focus:ring-paper-accent"
              />
            ))}
          </div>
        )}

        {colorFormat === 'cmyk' && (
          <div className="grid min-w-0 flex-1 grid-cols-4 gap-1">
            {([
              ['C', cmyk.c, (v: number) => apply(cmykToHex({ ...cmyk, c: v }))],
              ['M', cmyk.m, (v: number) => apply(cmykToHex({ ...cmyk, m: v }))],
              ['Y', cmyk.y, (v: number) => apply(cmykToHex({ ...cmyk, y: v }))],
              ['K', cmyk.k, (v: number) => apply(cmykToHex({ ...cmyk, k: v }))],
            ] as const).map(([lbl, val, commitFn]) => (
              <input
                key={lbl}
                type="number"
                min={0}
                max={100}
                aria-label={lbl}
                value={val}
                onChange={(e) => {
                  const n = Number(e.target.value);
                  if (Number.isFinite(n)) commitFn(Math.max(0, Math.min(100, Math.round(n))));
                }}
                className="h-6 w-full rounded-md bg-ui-control px-0.5 text-center font-display text-[10px] text-paper-ink outline-none focus:ring-1 focus:ring-paper-accent"
              />
            ))}
          </div>
        )}

        <button
          type="button"
          onClick={() => void handlePickEyedropper()}
          title="Пипетка"
          aria-label="Пипетка"
          className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-ui-control text-paper-muted hover:bg-paper-hover hover:text-paper-ink"
        >
          <Pipette className="h-3.5 w-3.5" strokeWidth={1.75} />
        </button>
      </div>

      <div className="mt-1.5 flex items-center justify-between rounded-md bg-ui-control/60 px-2 py-1 text-[10px] text-paper-muted">
        <span>CMYK</span>
        <span className="font-display text-paper-ink tabular-nums">
          {cmyk.c} / {cmyk.m} / {cmyk.y} / {cmyk.k}%
        </span>
      </div>
    </div>
  ) : null;

  return (
    <div ref={rootRef} className={`relative shrink-0 ${className}`}>
      <button
        ref={buttonRef}
        type="button"
        aria-label={ariaLabel}
        title={value}
        onClick={() => setOpen((prev) => !prev)}
        className="flex h-7 w-9 items-center justify-center rounded-lg border border-transparent bg-ui-control p-1 transition-colors hover:bg-paper-hover focus:outline-none focus:ring-1 focus:ring-paper-accent"
      >
        <span
          className="block h-full w-full rounded-[4px] border border-black/15"
          style={{ backgroundColor: safeValue }}
        />
      </button>

      {popover &&
        (typeof document !== 'undefined' ? createPortal(popover, document.body) : popover)}
    </div>
  );
}
