import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignHorizontalSpaceBetween,
  AlignStartHorizontal,
  AlignStartVertical,
  AlignVerticalSpaceBetween,
  Check,
  ChevronDown,
  ChevronRight,
  FlipHorizontal,
  FlipVertical,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import type { AlignMode } from '../core/commands';
import {
  BUILTIN_FONTS,
  activateSystemFontFamily,
  getProjectFonts,
  getSystemFontFamilies,
  removeProjectFontFamily,
  subscribeFonts,
} from '../core/fonts';
import { clamp } from '../core/math';
import type { FontFamily } from '../core/types';
import { ColorField } from './controls';

export function NumberField({
  label,
  value,
  min,
  max,
  step = 1,
  decimals = 0,
  className,
  onCommit,
}: {
  label?: string;
  value: number;
  min?: number;
  max?: number;
  step?: number;
  decimals?: number;
  className?: string;
  onCommit: (nextValue: number) => void;
}) {
  const format = (num: number) =>
    decimals > 0 ? Number(num.toFixed(decimals)).toString() : String(Math.round(num));

  const [draft, setDraft] = useState(() => format(value));
  const [focused, setFocused] = useState(false);
  const cancelledRef = useRef(false);
  const committedOnEnterRef = useRef(false);

  useEffect(() => {
    if (!focused) {
      setDraft(format(value));
    }
  }, [value, focused, decimals]);

  const commit = (raw: string) => {
    const parsed = Number.parseFloat(raw.trim().replace(',', '.'));
    if (!Number.isFinite(parsed)) {
      setDraft(format(value));
      return;
    }
    const lo = min ?? -Infinity;
    const hi = max ?? Infinity;
    const clamped = clamp(parsed, lo, hi);
    if (Math.abs(clamped - value) > 1e-9) {
      onCommit(clamped);
    }
    setDraft(format(clamped));
  };

  const inputEl = (
    <input
      type="text"
      inputMode="decimal"
      value={draft}
      onFocus={(e) => {
        cancelledRef.current = false;
        committedOnEnterRef.current = false;
        setFocused(true);
        e.currentTarget.select();
      }}
      onChange={(e) => {
        setDraft(e.target.value);
      }}
      onBlur={() => {
        setFocused(false);
        if (cancelledRef.current) {
          cancelledRef.current = false;
          return;
        }
        if (committedOnEnterRef.current) {
          committedOnEnterRef.current = false;
          return;
        }
        commit(draft);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          e.stopPropagation();
          committedOnEnterRef.current = true;
          commit(draft);
          e.currentTarget.blur();
        } else if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          cancelledRef.current = true;
          setDraft(format(value));
          e.currentTarget.blur();
        } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
          e.preventDefault();
          const base = Number.parseFloat(draft.trim().replace(',', '.'));
          if (!Number.isFinite(base)) return;
          const delta = (e.key === 'ArrowUp' ? step : -step) * (e.shiftKey ? 10 : 1);
          commit(String(base + delta));
        }
      }}
      className={
        className ??
        'h-7 w-full rounded-lg border border-transparent bg-ui-control px-2.5 font-display text-[12px] text-paper-ink outline-none transition-colors hover:bg-paper-hover focus:border-paper-accent'
      }
    />
  );

  if (!label) {
    return inputEl;
  }

  return (
    <label className="flex flex-col gap-1">
      <span className="text-[11px] text-paper-muted">{label}</span>
      {inputEl}
    </label>
  );
}

export function HexColorRow({
  value,
  onChange,
}: {
  value: string;
  onChange: (hex: string) => void;
}) {
  const [draft, setDraft] = useState(value);
  const [focused, setFocused] = useState(false);
  const cancelledRef = useRef(false);
  const committedOnEnterRef = useRef(false);

  useEffect(() => {
    if (!focused) {
      setDraft(value);
    }
  }, [value, focused]);

  const commit = (raw: string) => {
    const val = raw.trim();
    if (/^#[0-9a-fA-F]{6}$/.test(val)) {
      if (val.toLowerCase() !== value.toLowerCase()) {
        onChange(val);
      }
      setDraft(val);
    } else {
      setDraft(value);
    }
  };

  return (
    <div className="flex items-center gap-2">
      <ColorField value={value} onChange={onChange} />
      <input
        type="text"
        value={draft}
        onFocus={() => {
          cancelledRef.current = false;
          committedOnEnterRef.current = false;
          setFocused(true);
        }}
        onChange={(e) => {
          setDraft(e.target.value);
        }}
        onBlur={() => {
          setFocused(false);
          if (cancelledRef.current) {
            cancelledRef.current = false;
            return;
          }
          if (committedOnEnterRef.current) {
            committedOnEnterRef.current = false;
            return;
          }
          commit(draft);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            e.stopPropagation();
            committedOnEnterRef.current = true;
            commit(draft);
            e.currentTarget.blur();
          } else if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            cancelledRef.current = true;
            setDraft(value);
            e.currentTarget.blur();
          }
        }}
        className="h-7 flex-1 rounded-lg border border-transparent bg-ui-control px-2.5 font-display text-[12px] text-paper-ink outline-none transition-colors hover:bg-paper-hover focus:border-paper-accent"
      />
    </div>
  );
}

export function SegmentedButton({
  active,
  label,
  title,
  disabled,
  onClick,
}: {
  active: boolean;
  label: string;
  title?: string;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      title={title}
      disabled={disabled}
      onClick={onClick}
      className={`h-7 flex-1 whitespace-nowrap rounded-lg px-1.5 text-[11px] font-medium transition-colors disabled:cursor-default disabled:opacity-45 ${
        active
          ? 'ui-seg-active'
          : 'bg-ui-control text-paper-muted hover:bg-paper-hover hover:text-paper-ink'
      }`}
    >
      {label}
    </button>
  );
}

export function FontFamilySelect({
  value,
  onChange,
  onUploadFont,
  onHoverFamily,
}: {
  value: FontFamily;
  onChange: (family: FontFamily) => void;
  onUploadFont?: () => void;
  onHoverFamily?: (family: FontFamily | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [projectFonts, setProjectFonts] = useState(() => getProjectFonts());
  const [systemFamilies, setSystemFamilies] = useState(() => getSystemFontFamilies());
  const rootRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const onHoverRef = useRef(onHoverFamily);
  onHoverRef.current = onHoverFamily;
  const wasOpenRef = useRef(false);

  useEffect(
    () =>
      subscribeFonts(() => {
        setProjectFonts(getProjectFonts());
        setSystemFamilies(getSystemFontFamilies());
      }),
    []
  );

  useEffect(() => {
    if (!open) {
      setQuery('');
      if (wasOpenRef.current) {
        wasOpenRef.current = false;
        onHoverRef.current?.(null);
      }
      return;
    }
    wasOpenRef.current = true;
    const raf = window.requestAnimationFrame(() => searchInputRef.current?.focus());
    const handlePointerDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setOpen(false);
      }
    };
    window.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.cancelAnimationFrame(raf);
      window.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  useEffect(
    () => () => {
      if (wasOpenRef.current) {
        wasOpenRef.current = false;
        onHoverRef.current?.(null);
      }
    },
    []
  );

  const builtinNames = new Set<string>(BUILTIN_FONTS.map((f) => f.family));
  const customFamilies = Array.from(new Set(projectFonts.map((f) => f.family))).filter(
    (family) => !builtinNames.has(family)
  );
  const customNamesLower = new Set(customFamilies.map((f) => f.toLowerCase()));
  const filteredSystemPool = systemFamilies.filter(
    (family) => !customNamesLower.has(family.toLowerCase())
  );

  const normQuery = query.trim().toLowerCase();
  const matchesQuery = (label: string) =>
    normQuery.length === 0 || label.toLowerCase().includes(normQuery);

  const visibleCustom = customFamilies.filter(matchesQuery);
  const visibleBuiltin = BUILTIN_FONTS.filter((font) => matchesQuery(font.label));
  const matchedSystem = filteredSystemPool.filter(matchesQuery);
  const systemLimit = normQuery.length > 0 ? 120 : 100;
  const visibleSystem = matchedSystem.slice(0, systemLimit);
  const nothingFound =
    visibleCustom.length === 0 &&
    visibleBuiltin.length === 0 &&
    visibleSystem.length === 0;

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        style={{ fontFamily: `"${value}", sans-serif` }}
        className="flex h-7 w-full items-center justify-between rounded-lg border border-transparent bg-ui-control px-2.5 text-[12px] text-paper-ink transition-colors hover:bg-paper-hover focus:border-paper-accent focus:outline-none"
      >
        <span className="truncate">{value}</span>
        <ChevronDown className="h-3.5 w-3.5 shrink-0 text-paper-muted" strokeWidth={1.75} />
      </button>

      {open && (
        <div className="absolute left-0 right-0 top-full z-30 mt-1 flex max-h-80 flex-col overflow-hidden rounded-xl border border-paper-border bg-paper-panel ui-surface-shadow">
          <div className="shrink-0 border-b border-paper-border/70 p-1.5">
            <div className="flex h-7 items-center gap-1.5 rounded-lg bg-ui-control px-2">
              <Search className="h-3 w-3 shrink-0 text-paper-muted" strokeWidth={1.75} />
              <input
                ref={searchInputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Поиск шрифта…"
                className="min-w-0 flex-1 bg-transparent text-[11.5px] text-paper-ink placeholder:text-paper-muted focus:outline-none"
              />
            </div>
          </div>

          <div
            onMouseLeave={() => onHoverFamily?.(null)}
            className="panel-scroll min-h-0 flex-1 overflow-y-auto py-1"
          >
            {visibleCustom.length > 0 && (
              <>
                <div className="px-2.5 py-1 text-[10px] font-medium text-paper-muted">
                  Шрифты проекта
                </div>
                {visibleCustom.map((family) => {
                  const active = family === value;
                  return (
                    <div
                      key={`custom-${family}`}
                      className={`flex h-7 items-center justify-between gap-1 pr-1.5 ${
                        active ? 'bg-paper-accent/12' : 'hover:bg-paper-hover'
                      }`}
                    >
                      <button
                        type="button"
                        onMouseEnter={() => onHoverFamily?.(family)}
                        onClick={() => {
                          onHoverFamily?.(null);
                          onChange(family);
                          setOpen(false);
                        }}
                        style={{ fontFamily: `"${family}", sans-serif` }}
                        className="flex h-full min-w-0 flex-1 items-center justify-between pl-2.5 text-left text-[12px] text-paper-ink"
                      >
                        <span className="truncate">{family}</span>
                        {active && (
                          <Check
                            className="h-3.5 w-3.5 shrink-0 text-paper-accent"
                            strokeWidth={2}
                          />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          removeProjectFontFamily(family);
                        }}
                        title={`Удалить шрифт ${family}`}
                        className="flex h-5 w-5 shrink-0 items-center justify-center rounded-lg text-paper-muted hover:bg-paper-bg hover:text-paper-danger"
                      >
                        <Trash2 className="h-3 w-3" strokeWidth={1.75} />
                      </button>
                    </div>
                  );
                })}
                {(visibleBuiltin.length > 0 || visibleSystem.length > 0) && (
                  <div className="my-1 h-px bg-paper-border" />
                )}
              </>
            )}

            {visibleBuiltin.length > 0 && (
              <>
                <div className="px-2.5 py-1 text-[10px] font-medium text-paper-muted">
                  Встроенные
                </div>
                {visibleBuiltin.map((font) => {
                  const active = font.family === value;
                  return (
                    <button
                      key={font.family}
                      type="button"
                      onMouseEnter={() => onHoverFamily?.(font.family)}
                      onClick={() => {
                        onHoverFamily?.(null);
                        onChange(font.family);
                        setOpen(false);
                      }}
                      style={{ fontFamily: `"${font.family}", sans-serif` }}
                      className={`flex h-7 w-full items-center justify-between px-2.5 text-left text-[12px] ${
                        active
                          ? 'bg-paper-accent/12 font-medium text-paper-ink'
                          : 'text-paper-ink hover:bg-paper-hover'
                      }`}
                    >
                      <span className="truncate">{font.label}</span>
                      {active && (
                        <Check className="h-3.5 w-3.5 shrink-0 text-paper-accent" strokeWidth={2} />
                      )}
                    </button>
                  );
                })}
              </>
            )}

            {visibleSystem.length > 0 && (
              <>
                {visibleBuiltin.length > 0 && <div className="my-1 h-px bg-paper-border" />}
                <div className="px-2.5 py-1 text-[10px] font-medium text-paper-muted">
                  Системные ({matchedSystem.length})
                </div>
                {visibleSystem.map((family) => {
                  const active = family === value;
                  return (
                    <button
                      key={`sys-${family}`}
                      type="button"
                      onMouseEnter={() => {
                        void activateSystemFontFamily(family);
                        onHoverFamily?.(family);
                      }}
                      onClick={() => {
                        onHoverFamily?.(null);
                        onChange(family);
                        void activateSystemFontFamily(family);
                        setOpen(false);
                      }}
                      style={{ fontFamily: `"${family}", sans-serif` }}
                      className={`flex h-7 w-full items-center justify-between px-2.5 text-left text-[12px] ${
                        active
                          ? 'bg-paper-accent/12 font-medium text-paper-ink'
                          : 'text-paper-ink hover:bg-paper-hover'
                      }`}
                    >
                      <span className="truncate">{family}</span>
                      {active && (
                        <Check className="h-3.5 w-3.5 shrink-0 text-paper-accent" strokeWidth={2} />
                      )}
                    </button>
                  );
                })}
                {matchedSystem.length > systemLimit && (
                  <div className="px-2.5 py-1 text-[10px] text-paper-muted">
                    Показаны первые {systemLimit} из {matchedSystem.length} — введите название для поиска
                  </div>
                )}
              </>
            )}

            {nothingFound && (
              <div className="px-2.5 py-3 text-center text-[11px] text-paper-muted">
                Шрифты не найдены
              </div>
            )}
          </div>

          {onUploadFont && (
            <div className="shrink-0 border-t border-paper-border py-1">
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  onUploadFont();
                }}
                className="flex h-7 w-full items-center gap-1.5 px-2.5 text-left text-[11px] font-medium text-paper-accent hover:bg-paper-hover"
              >
                <Upload className="h-3 w-3 shrink-0" strokeWidth={1.75} />
                <span className="truncate">Загрузить шрифт…</span>
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function TextContentField({
  value,
  onCommit,
  onSelectionChange,
}: {
  value: string;
  onCommit: (nextContent: string) => void;
  onSelectionChange?: (range: { start: number; end: number } | null) => void;
}) {
  const [draft, setDraft] = useState(value);
  const [focused, setFocused] = useState(false);
  const cancelledRef = useRef(false);
  const committedOnEnterRef = useRef(false);

  useEffect(() => {
    if (!focused) {
      setDraft(value);
    }
  }, [value, focused]);

  const commit = () => {
    if (draft !== value && draft.trim().length > 0) {
      onCommit(draft);
    } else if (draft.trim().length === 0) {
      setDraft(value);
    }
  };

  const emitSelection = (el: HTMLTextAreaElement) => {
    const start = el.selectionStart ?? 0;
    const end = el.selectionEnd ?? 0;
    if (end > start) {
      onSelectionChange?.({ start, end });
    } else {
      onSelectionChange?.(null);
    }
  };

  return (
    <textarea
      rows={3}
      value={draft}
      onFocus={() => {
        cancelledRef.current = false;
        committedOnEnterRef.current = false;
        setFocused(true);
      }}
      onChange={(e) => setDraft(e.target.value)}
      onSelect={(e) => emitSelection(e.currentTarget)}
      onKeyUp={(e) => emitSelection(e.currentTarget)}
      onMouseUp={(e) => emitSelection(e.currentTarget)}
      onBlur={() => {
        setFocused(false);
        if (cancelledRef.current) {
          cancelledRef.current = false;
          return;
        }
        if (committedOnEnterRef.current) {
          committedOnEnterRef.current = false;
          return;
        }
        commit();
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
          e.preventDefault();
          e.stopPropagation();
          committedOnEnterRef.current = true;
          commit();
          e.currentTarget.blur();
        } else if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          cancelledRef.current = true;
          setDraft(value);
          e.currentTarget.blur();
        }
      }}
      className="w-full resize-y rounded-lg border border-paper-border bg-paper-bg px-2 py-1.5 text-[12px] text-paper-ink outline-none focus:border-paper-accent"
    />
  );
}

export function AlignSection({
  layerIds,
  canDistribute,
  onAlign,
  onFlip,
}: {
  layerIds: string[];
  canDistribute: boolean;
  onAlign: (layerIds: string[], mode: AlignMode) => void;
  onFlip: (layerIds: string[], axis: 'horizontal' | 'vertical') => void;
}) {
  const buttons: Array<{
    mode: AlignMode;
    title: string;
    Icon: typeof AlignStartVertical;
  }> = [
    { mode: 'left', title: 'По левому краю', Icon: AlignStartVertical },
    { mode: 'center', title: 'По центру (гориз.)', Icon: AlignCenterVertical },
    { mode: 'right', title: 'По правому краю', Icon: AlignEndVertical },
    { mode: 'top', title: 'По верхнему краю', Icon: AlignStartHorizontal },
    { mode: 'middle', title: 'По центру (верт.)', Icon: AlignCenterHorizontal },
    { mode: 'bottom', title: 'По нижнему краю', Icon: AlignEndHorizontal },
  ];

  return (
    <div className="flex flex-col gap-1.5 border-t border-paper-border pt-2.5">
      <span className="text-[11px] font-medium text-paper-muted">
        Выравнивание и отражение
      </span>
      <div className="grid grid-cols-6 gap-1">
        {buttons.map(({ mode, title, Icon }) => (
          <button
            key={mode}
            type="button"
            title={title}
            onClick={() => onAlign(layerIds, mode)}
            className="flex h-7 items-center justify-center rounded-lg border border-paper-border bg-paper-bg text-paper-ink hover:bg-paper-hover"
          >
            <Icon className="h-3.5 w-3.5" strokeWidth={1.75} />
          </button>
        ))}
      </div>
      <div className="flex gap-1">
        <button
          type="button"
          onClick={() => onAlign(layerIds, 'artboard_center')}
          className="h-6 flex-1 rounded-lg border border-paper-border bg-paper-bg px-1.5 text-[11px] text-paper-ink hover:bg-paper-hover"
        >
          Центр артборда
        </button>
        <button
          type="button"
          disabled={!canDistribute}
          title="Распределить по горизонтали (от 3 слоёв)"
          onClick={() => onAlign(layerIds, 'distribute_h')}
          className="flex h-6 w-7 items-center justify-center rounded-lg border border-paper-border bg-paper-bg text-paper-ink hover:bg-paper-hover disabled:opacity-40"
        >
          <AlignHorizontalSpaceBetween className="h-3.5 w-3.5" strokeWidth={1.75} />
        </button>
        <button
          type="button"
          disabled={!canDistribute}
          title="Распределить по вертикали (от 3 слоёв)"
          onClick={() => onAlign(layerIds, 'distribute_v')}
          className="flex h-6 w-7 items-center justify-center rounded-lg border border-paper-border bg-paper-bg text-paper-ink hover:bg-paper-hover disabled:opacity-40"
        >
          <AlignVerticalSpaceBetween className="h-3.5 w-3.5" strokeWidth={1.75} />
        </button>
        <button
          type="button"
          title="Отразить по горизонтали"
          onClick={() => onFlip(layerIds, 'horizontal')}
          className="flex h-6 w-7 items-center justify-center rounded-lg border border-paper-border bg-paper-bg text-paper-ink hover:bg-paper-hover"
        >
          <FlipHorizontal className="h-3.5 w-3.5" strokeWidth={1.75} />
        </button>
        <button
          type="button"
          title="Отразить по вертикали"
          onClick={() => onFlip(layerIds, 'vertical')}
          className="flex h-6 w-7 items-center justify-center rounded-lg border border-paper-border bg-paper-bg text-paper-ink hover:bg-paper-hover"
        >
          <FlipVertical className="h-3.5 w-3.5" strokeWidth={1.75} />
        </button>
      </div>
    </div>
  );
}

export function CollapsibleSection({
  title,
  badge,
  defaultOpen = true,
  dataTour,
  className = '',
  children,
}: {
  title: string;
  badge?: ReactNode;
  defaultOpen?: boolean;
  dataTour?: string;
  className?: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);

  return (
    <div
      data-tour={dataTour}
      className={`border-t border-ui-border-soft pt-2 ${className}`}
    >
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex w-full items-center justify-between gap-2 rounded-md py-0.5 text-left text-[11px] font-medium text-paper-muted transition-colors hover:text-paper-ink"
      >
        <span className="flex min-w-0 items-center gap-1">
          <ChevronRight
            className={`h-3.5 w-3.5 shrink-0 transition-transform duration-150 ${
              open ? 'rotate-90 text-paper-ink' : ''
            }`}
            strokeWidth={1.75}
          />
          <span className="truncate">{title}</span>
        </span>
        {badge !== undefined && badge !== null && (
          <span className="shrink-0 font-display text-[10px] tabular-nums text-paper-muted">
            {badge}
          </span>
        )}
      </button>
      {open && (
        <div className="animate-fade-in flex flex-col gap-1.5 pt-2">
          {children}
        </div>
      )}
    </div>
  );
}
