import { useEffect, useRef, useState } from 'react';
import { pauseHistory, resumeHistory, useEditorStore } from '../../core/store';
import type { Scene } from '../../core/types';
import { roundStepped } from './math';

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
  const onChangeEndRef = useRef(onChangeEnd);
  onChangeEndRef.current = onChangeEnd;
  const dragRef = useRef<{
    startX: number;
    startVal: number;
    lastVal: number;
    moved: boolean;
    width: number;
    baseScene: Scene | null;
    lastLiveScene: Scene | null;
    documentSessionId: number | null;
  } | null>(null);

  const abortActiveDrag = () => {
    const drag = dragRef.current;
    if (!drag) return;
    dragRef.current = null;
    if (onChangeEndRef.current) {
      onChangeEndRef.current();
    } else if (drag.baseScene) {
      const state = useEditorStore.getState();
      const isUninterrupted =
        state.documentSessionId === drag.documentSessionId &&
        state.scene === drag.lastLiveScene;
      if (drag.moved && isUninterrupted) {
        useEditorStore.setState({ scene: drag.baseScene, livePreview: null });
      }
      resumeHistory();
    }
  };
  const abortActiveDragRef = useRef(abortActiveDrag);
  abortActiveDragRef.current = abortActiveDrag;

  const formatNum = (n: number) =>
    decimals > 0 ? Number(n.toFixed(decimals)).toString() : String(Math.round(n));

  useEffect(() => {
    return () => {
      abortActiveDragRef.current();
    };
  }, []);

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
        e.stopPropagation();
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
        if (typeof e.currentTarget.setPointerCapture === 'function') {
          try {
            e.currentTarget.setPointerCapture(e.pointerId);
          } catch {
            // Synthetic pointer events in tests may not register a pointerId
          }
        }
        let baseScene: Scene | null = null;
        let documentSessionId: number | null = null;
        if (onChangeStart) {
          onChangeStart();
        } else {
          const state = useEditorStore.getState();
          baseScene = state.scene;
          documentSessionId = state.documentSessionId;
          pauseHistory();
        }
        dragRef.current = {
          startX: e.clientX,
          startVal: clamped,
          lastVal: clamped,
          moved: false,
          width: Math.max(60, rect.width),
          baseScene,
          lastLiveScene: baseScene,
          documentSessionId,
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
        if (drag.baseScene && drag.documentSessionId !== null) {
          const st = useEditorStore.getState();
          if (
            st.documentSessionId !== drag.documentSessionId ||
            st.scene !== drag.lastLiveScene
          ) {
            dragRef.current = null;
            resumeHistory();
            return;
          }
        }
        const mult = e.shiftKey ? 0.1 : 1;
        const delta = ((dx * mult) / drag.width) * (safeMax - min);
        const next = Math.min(safeMax, Math.max(min, drag.startVal + delta));
        const stepped = roundStepped(next, min, step);
        drag.lastVal = stepped;
        onChange(stepped);
        if (drag.baseScene) {
          drag.lastLiveScene = useEditorStore.getState().scene;
        }
      }}
      onPointerUp={(e) => {
        if (
          typeof e.currentTarget.hasPointerCapture === 'function' &&
          e.currentTarget.hasPointerCapture(e.pointerId)
        ) {
          e.currentTarget.releasePointerCapture(e.pointerId);
        }
        const drag = dragRef.current;
        dragRef.current = null;
        if (!drag) return;
        if (onChangeEnd) {
          onChangeEnd();
        } else if (drag.baseScene) {
          const state = useEditorStore.getState();
          const isUninterrupted =
            state.documentSessionId === drag.documentSessionId &&
            state.scene === drag.lastLiveScene;
          resumeHistory();
          if (
            isUninterrupted &&
            drag.moved &&
            Math.abs(drag.lastVal - drag.startVal) > 1e-9
          ) {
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
        abortActiveDrag();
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
