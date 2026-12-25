import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';
import { roundStepped } from './math';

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
  const onChangeEndRef = useRef(onChangeEnd);
  onChangeEndRef.current = onChangeEnd;
  const commitOnReleaseRef = useRef(commitOnRelease);
  commitOnReleaseRef.current = commitOnRelease;

  useEffect(() => {
    return () => {
      if (!draggingRef.current) return;
      draggingRef.current = false;
      if (!commitOnReleaseRef.current) {
        onChangeEndRef.current?.();
      }
    };
  }, []);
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
    event.stopPropagation();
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
        className={`relative w-full overflow-hidden rounded-full border border-[var(--border-subtle)] bg-[var(--bg-field)] transition-colors group-hover/slider:border-[var(--border-hover)] ${trackHeightClass}`}
      >
        <div
          className={`absolute inset-y-0 left-0 rounded-full ${
            dragging
              ? 'bg-paper-ink/28'
              : 'slider-fill-animated bg-paper-ink/18 group-hover/slider:bg-paper-ink/24'
          }`}
          style={{ width: fillWidth }}
        />
        {resolvedTicks?.map((tick) => {
          const tickRatio = Math.min(1, Math.max(0, (tick - min) / (safeMax - min)));
          const underThumb = Math.abs(tickRatio - ratio) < 0.04;
          const active = tick <= clamped + 1e-6;
          return (
            <span
              key={tick}
              aria-hidden="true"
              className={`pointer-events-none absolute top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full transition-colors duration-150 ${dotSizeClass} ${
                underThumb
                  ? 'opacity-0'
                  : active
                    ? 'bg-paper-ink/45'
                    : 'bg-paper-muted/40'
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
        className={`pointer-events-none absolute top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[var(--tool-active-bg)] border border-black/15 ${thumbSizeClass} ${
          dragging
            ? 'slider-thumb-base scale-[1.12] shadow-[0_2px_6px_rgba(0,0,0,0.45)] ring-2 ring-paper-accent/40'
            : 'slider-thumb-animated shadow-[0_1px_3px_rgba(0,0,0,0.35)] group-hover/slider:scale-105'
        }`}
        style={{ left: thumbLeft }}
      />
    </div>
  );
}
