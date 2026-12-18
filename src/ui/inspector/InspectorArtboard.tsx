import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  Check,
  ChevronDown,
  Copy,
  ImagePlus,
  LayoutGrid as LayoutGridIcon,
  Plus,
  Trash2,
} from 'lucide-react';
import { arrangeArtboards, copyGuidesToAllArtboards } from '../../core/commands';
import type { ExportKind } from '../../core/documentFile';
import { useEditorStore } from '../../core/store';
import {
  DOCUMENT_PRESETS,
  type Artboard,
  type CompositionOverlay,
  type DocumentUnit,
  type FoldLine,
  type Guide,
  type LayoutGrid,
  type PrintSettings,
  type Scene,
} from '../../core/types';
import { formatDimensions, getUnitLabel, pxToMm, pxToUnit, unitToPx } from '../../core/units';
import { Checkbox } from '../controls';
import { HexColorRow, NumberField } from '../InspectorControls';

function ArtboardPresetSelect({
  width,
  height,
  dpi,
  foldCount,
  onSelect,
}: {
  width: number;
  height: number;
  dpi: number;
  foldCount: number;
  onSelect: (
    patch: Partial<Pick<Scene, 'width' | 'height' | 'dpi' | 'unit' | 'print'>> & {
      foldLines?: FoldLine[];
    }
  ) => void;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
      }
    };
    window.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown, true);
    return () => {
      window.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [open]);

  const activePreset =
    DOCUMENT_PRESETS.find(
      (p) =>
        p.width === width &&
        p.height === height &&
        p.dpi === dpi &&
        (p.foldLines?.length ?? 0) === foldCount
    ) ??
    DOCUMENT_PRESETS.find((p) => p.width === width && p.height === height && p.dpi === dpi);

  return (
    <div ref={rootRef} className="relative flex flex-col gap-1">
      <span className="text-[11px] text-paper-muted">Формат</span>
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        className="flex h-7 w-full items-center justify-between gap-2 rounded-lg border border-paper-border bg-paper-bg px-2 text-left text-[12px] text-paper-ink hover:bg-paper-hover focus:border-paper-accent focus:outline-none"
      >
        <span className="truncate">
          {activePreset ? activePreset.label : 'Свой размер'}
        </span>
        <ChevronDown
          className="h-3.5 w-3.5 shrink-0 text-paper-muted"
          strokeWidth={1.75}
        />
      </button>

      {open && (
        <div className="absolute left-0 right-0 top-full z-30 mt-1 max-h-64 overflow-y-auto rounded-lg border border-paper-border bg-paper-panel py-1">
          {DOCUMENT_PRESETS.map((preset) => {
            const active = activePreset?.id === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => {
                  onSelect({
                    width: preset.width,
                    height: preset.height,
                    dpi: preset.dpi,
                    ...(preset.unit !== undefined ? { unit: preset.unit } : {}),
                    ...(preset.print !== undefined ? { print: preset.print } : {}),
                    foldLines: preset.foldLines
                      ? preset.foldLines.map((f) => ({ ...f }))
                      : [],
                  });
                  setOpen(false);
                }}
                className={`flex w-full items-center justify-between gap-2 px-2.5 py-1.5 text-left text-[11px] ${
                  active
                    ? 'bg-paper-accent/12 text-paper-ink'
                    : 'text-paper-ink hover:bg-paper-hover'
                }`}
              >
                <div className="min-w-0">
                  <div className="truncate font-medium">{preset.label}</div>
                  <div className="font-display text-[10px] text-paper-muted">
                    {preset.width} × {preset.height} • {preset.dpi} DPI
                  </div>
                </div>
                {active && (
                  <Check
                    className="h-3.5 w-3.5 shrink-0 text-paper-accent"
                    strokeWidth={2}
                  />
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

function ArtboardNameField({
  value,
  onCommit,
}: {
  value: string;
  onCommit: (name: string) => void;
}) {
  const [draft, setDraft] = useState(value);
  const cancelledRef = useRef(false);
  const committedOnEnterRef = useRef(false);

  useEffect(() => {
    setDraft(value);
  }, [value]);

  const commit = () => {
    const trimmed = draft.trim();
    if (trimmed && trimmed !== value) {
      onCommit(trimmed);
    } else {
      setDraft(value);
    }
  };

  return (
    <input
      type="text"
      value={draft}
      aria-label="Название артборда"
      onFocus={() => {
        cancelledRef.current = false;
        committedOnEnterRef.current = false;
      }}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => {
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
        if (e.key === 'Enter') {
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
      className="h-7 w-full rounded-lg border border-paper-border bg-paper-bg px-2 text-[12px] text-paper-ink outline-none focus:border-paper-accent"
    />
  );
}

const EMPTY_GUIDES: Guide[] = [];

export interface InspectorArtboardProps {
  artboards: Artboard[];
  activeArtboard: Artboard;
  dpi: number;
  unit?: DocumentUnit;
  print?: PrintSettings;
  showPrintMarks?: boolean;
  onTogglePrintMarks?: () => void;
  onSelectArtboard: (artboardId: string) => void;
  onAddArtboard: () => void;
  onDuplicateArtboard: (artboardId: string) => void;
  onDeleteArtboard: (artboardId: string) => void;
  onUpdateArtboard: (
    patch: Partial<
      Pick<
        Artboard,
        | 'name'
        | 'x'
        | 'y'
        | 'width'
        | 'height'
        | 'background'
        | 'layoutGrid'
        | 'foldLines'
        | 'compositionOverlay'
      >
    > & {
      dpi?: number;
      unit?: DocumentUnit;
      print?: PrintSettings;
    }
  ) => void;
  onExportArtboard?: (kind: ExportKind, artboardId: string) => void;
  onImportBackgroundImage: () => void;
}

export function InspectorArtboard({
  artboards,
  activeArtboard,
  dpi,
  unit = 'px',
  print,
  showPrintMarks = true,
  onTogglePrintMarks,
  onSelectArtboard,
  onAddArtboard,
  onDuplicateArtboard,
  onDeleteArtboard,
  onUpdateArtboard,
  onExportArtboard,
  onImportBackgroundImage,
}: InspectorArtboardProps) {
  const unitLabel = getUnitLabel(unit);
  const dimDecimals = unit === 'px' ? 0 : unit === 'cm' ? 2 : 1;
  const dimStep = unit === 'px' ? 1 : unit === 'cm' ? 0.5 : 1;
  const currentPrint: PrintSettings = print ?? {
    bleedMm: 0,
    safeMarginMm: 0,
    colorMode: 'rgb',
  };
  const hasActivePrint =
    currentPrint.colorMode === 'cmyk' ||
    currentPrint.bleedMm > 0 ||
    currentPrint.safeMarginMm > 0;
  const [printOpen, setPrintOpen] = useState(hasActivePrint);
  const [arrangeCols, setArrangeCols] = useState(3);
  const [arrangeGap, setArrangeGap] = useState(80);
  const [copyFeedback, setCopyFeedback] = useState<string | null>(null);
  const copyTimerRef = useRef<number | null>(null);
  const guides = useEditorStore((s) => s.scene.guides ?? EMPTY_GUIDES);
  const activeGuideCount = useMemo(
    () =>
      guides.filter(
        (g) =>
          g.artboardId === activeArtboard.id ||
          (!g.artboardId &&
            (g.orientation === 'vertical'
              ? g.position >= activeArtboard.x &&
                g.position <= activeArtboard.x + activeArtboard.width
              : g.position >= activeArtboard.y &&
                g.position <= activeArtboard.y + activeArtboard.height))
      ).length,
    [guides, activeArtboard]
  );

  useEffect(() => {
    if (hasActivePrint) setPrintOpen(true);
  }, [hasActivePrint]);

  useEffect(
    () => () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    },
    []
  );

  const handleCopyGuidesToAll = () => {
    const result = copyGuidesToAllArtboards(activeArtboard.id);
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
    }
    setCopyFeedback(`Скопировано: ${result.copiedCount}`);
    copyTimerRef.current = window.setTimeout(() => {
      setCopyFeedback(null);
      copyTimerRef.current = null;
    }, 2000);
  };

  const updatePrint = (patch: Partial<PrintSettings>) => {
    onUpdateArtboard({
      print: { ...currentPrint, ...patch },
    });
  };

  const currentGrid: LayoutGrid = activeArtboard.layoutGrid ?? {
    enabled: false,
    columns: 12,
    gutter: 20,
    marginX: 48,
    marginY: 48,
    color: '#ef4444',
  };
  const updateLayoutGrid = (patch: Partial<LayoutGrid>) => {
    onUpdateArtboard({
      layoutGrid: { ...currentGrid, ...patch },
    });
  };
  const applyGridPreset = (columns: number) => {
    const marginX = Math.max(24, Math.round(activeArtboard.width * 0.06));
    const marginY = Math.max(24, Math.round(activeArtboard.height * 0.05));
    const gutter = columns <= 3 ? 24 : 16;
    onUpdateArtboard({
      layoutGrid: {
        ...currentGrid,
        enabled: true,
        columns,
        gutter,
        marginX,
        marginY,
      },
    });
  };
  return (
    <div className="flex flex-col gap-3 p-3">
      <div className="flex flex-col gap-1.5">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-medium text-paper-muted">
            Артборды ({artboards.length})
          </span>
          <button
            type="button"
            onClick={onAddArtboard}
            className="flex items-center gap-1 rounded-lg border border-paper-border bg-paper-bg px-1.5 py-0.5 text-[11px] font-medium text-paper-ink hover:bg-paper-hover"
          >
            <Plus className="h-3 w-3 text-paper-accent" strokeWidth={1.75} />
            <span>Добавить</span>
          </button>
        </div>
        {artboards.length > 1 && (
          <div className="flex max-h-36 flex-col gap-1 overflow-y-auto">
            {artboards.map((ab) => {
              const isActive = ab.id === activeArtboard.id;
              return (
                <div
                  key={ab.id}
                  onClick={() => onSelectArtboard(ab.id)}
                  className={`group flex h-7 cursor-pointer items-center justify-between gap-1 rounded-lg border px-2 text-[11px] ${
                    isActive
                      ? 'border-paper-accent bg-paper-accent/10 text-paper-ink font-medium'
                      : 'border-paper-border bg-paper-bg text-paper-ink hover:bg-paper-hover'
                  }`}
                >
                  <span className="min-w-0 flex-1 truncate">{ab.name}</span>
                  <span className="shrink-0 font-display text-[10px] text-paper-muted">
                    {ab.width}×{ab.height}
                  </span>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onDuplicateArtboard(ab.id);
                    }}
                    title="Дублировать артборд"
                    className="hidden h-5 w-5 shrink-0 items-center justify-center rounded-lg text-paper-muted hover:bg-paper-panel hover:text-paper-ink group-hover:flex"
                  >
                    <Copy className="h-3 w-3" strokeWidth={1.75} />
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onDeleteArtboard(ab.id);
                    }}
                    title="Удалить артборд"
                    className="hidden h-5 w-5 shrink-0 items-center justify-center rounded-lg text-paper-muted hover:bg-paper-panel hover:text-paper-danger group-hover:flex"
                  >
                    <Trash2 className="h-3 w-3" strokeWidth={1.75} />
                  </button>
                </div>
              );
            })}
          </div>
        )}
        {artboards.length > 1 && (
          <div className="mt-1 flex flex-col gap-1.5 rounded-lg border border-paper-border bg-paper-bg/60 p-2">
            <div className="flex items-center gap-1.5 text-[11px] font-medium text-paper-muted">
              <LayoutGridIcon className="h-3.5 w-3.5 text-paper-accent" strokeWidth={1.75} />
              <span>Разложить сеткой</span>
            </div>
            <div className="ui-seg-track grid grid-cols-3 items-stretch gap-1 rounded-lg p-0.5">
              {[2, 3, 4].map((cols) => (
                <button
                  key={cols}
                  type="button"
                  onClick={() => setArrangeCols(cols)}
                  className={`flex min-h-6 items-center justify-center whitespace-nowrap rounded-md text-[11px] font-medium transition-colors ${
                    arrangeCols === cols
                      ? 'ui-seg-active'
                      : 'text-paper-muted hover:text-paper-ink'
                  }`}
                >
                  {cols} кол.
                </button>
              ))}
            </div>
            <div className="grid grid-cols-[1fr_auto] items-end gap-1.5">
              <NumberField
                label="Отступ (px)"
                value={arrangeGap}
                min={0}
                max={2000}
                step={10}
                onCommit={(val) => setArrangeGap(Math.max(0, Math.round(val)))}
              />
              <button
                type="button"
                onClick={() =>
                  arrangeArtboards({
                    columns: arrangeCols,
                    gapX: arrangeGap,
                    gapY: arrangeGap,
                  })
                }
                className="flex h-7 items-center justify-center rounded-lg border border-paper-accent/40 bg-paper-accent/10 px-2.5 text-[11px] font-medium text-paper-ink hover:bg-paper-accent/20"
              >
                Применить
              </button>
            </div>
          </div>
        )}
        {artboards.length > 1 && (
          <div className="mt-1 flex flex-col gap-1 rounded-lg border border-paper-border bg-paper-bg/60 p-2">
            <button
              type="button"
              disabled={activeGuideCount === 0}
              onClick={handleCopyGuidesToAll}
              title={
                activeGuideCount === 0
                  ? 'Сначала вытяните направляющие с линеек на активный артборд'
                  : 'Продублировать направляющие активного артборда на остальные'
              }
              className="flex h-7 items-center justify-center gap-1.5 rounded-lg border border-paper-border bg-paper-bg px-2 text-[11px] font-medium text-paper-ink hover:bg-paper-hover disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Copy className="h-3 w-3 text-paper-muted" strokeWidth={1.75} />
              <span>Направляющие → на все артборды</span>
            </button>
            {copyFeedback ? (
              <span className="text-[10.5px] font-medium text-paper-accent">
                {copyFeedback}
              </span>
            ) : (
              <span className="text-[10px] text-paper-muted tabular-nums">
                На активном артборде направляющих: {activeGuideCount}
              </span>
            )}
          </div>
        )}
      </div>

      {artboards.length > 1 && (
        <div className="flex flex-col gap-2 border-t border-paper-border pt-2.5">
          <div className="flex flex-col gap-1">
            <span className="text-[11px] text-paper-muted">Имя артборда</span>
            <ArtboardNameField
              value={activeArtboard.name}
              onCommit={(name) => onUpdateArtboard({ name })}
            />
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            <NumberField
              label="X (px)"
              value={activeArtboard.x}
              min={-100000}
              max={100000}
              onCommit={(x) => onUpdateArtboard({ x })}
            />
            <NumberField
              label="Y (px)"
              value={activeArtboard.y}
              min={-100000}
              max={100000}
              onCommit={(y) => onUpdateArtboard({ y })}
            />
          </div>
        </div>
      )}

      <ArtboardPresetSelect
        width={activeArtboard.width}
        height={activeArtboard.height}
        dpi={dpi}
        foldCount={activeArtboard.foldLines?.length ?? 0}
        onSelect={(patch) => onUpdateArtboard(patch)}
      />

      <div className="flex flex-col gap-1">
        <span className="text-[11px] text-paper-muted">Единицы измерения</span>
        <div className="ui-seg-track flex items-stretch gap-1 rounded-lg p-0.5">
          {(['px', 'mm', 'cm'] as const).map((u) => (
            <button
              key={u}
              type="button"
              onClick={() => onUpdateArtboard({ unit: u })}
              className={`flex min-h-6 flex-1 items-center justify-center whitespace-nowrap rounded-md text-[11px] font-medium transition-colors ${
                unit === u
                  ? 'ui-seg-active'
                  : 'text-paper-muted hover:text-paper-ink'
              }`}
            >
              {getUnitLabel(u)}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-[1fr_auto_1fr] items-end gap-1.5">
        <NumberField
          label={`Ш (${unitLabel})`}
          value={pxToUnit(activeArtboard.width, unit, dpi)}
          decimals={dimDecimals}
          step={dimStep}
          min={pxToUnit(64, unit, dpi)}
          max={pxToUnit(16000, unit, dpi)}
          onCommit={(val) =>
            onUpdateArtboard({ width: Math.round(unitToPx(val, unit, dpi)) })
          }
        />
        <button
          type="button"
          onClick={() =>
            onUpdateArtboard({
              width: activeArtboard.height,
              height: activeArtboard.width,
            })
          }
          title="Поменять ширину и высоту местами"
          className="flex h-7 w-7 items-center justify-center rounded-lg border border-paper-border bg-paper-bg text-paper-muted hover:bg-paper-hover hover:text-paper-ink"
        >
          <ArrowLeftRight className="h-3.5 w-3.5" strokeWidth={1.75} />
        </button>
        <NumberField
          label={`В (${unitLabel})`}
          value={pxToUnit(activeArtboard.height, unit, dpi)}
          decimals={dimDecimals}
          step={dimStep}
          min={pxToUnit(64, unit, dpi)}
          max={pxToUnit(16000, unit, dpi)}
          onCommit={(val) =>
            onUpdateArtboard({ height: Math.round(unitToPx(val, unit, dpi)) })
          }
        />
      </div>

      {unit !== 'px' && (
        <span className="text-[10px] text-paper-muted tabular-nums">
          {formatDimensions(activeArtboard.width, activeArtboard.height, 'px', dpi)}
        </span>
      )}

      <div className="flex flex-col gap-1.5">
        <span className="text-[11px] text-paper-muted">Фон артборда</span>
        <HexColorRow
          value={activeArtboard.background}
          onChange={(background) => onUpdateArtboard({ background })}
        />
        <button
          type="button"
          onClick={onImportBackgroundImage}
          className="flex h-7 items-center justify-center gap-1.5 rounded-lg border border-paper-border bg-paper-bg text-[11.5px] text-paper-ink hover:bg-paper-hover"
        >
          <ImagePlus className="h-3.5 w-3.5 text-paper-muted" strokeWidth={1.75} />
          <span>Фон из изображения</span>
        </button>
      </div>

      {/* Секция «Полиграфия (CMYK)» (сворачиваемый блок) */}
      <div className="flex flex-col gap-2 border-t border-[var(--border-subtle)] pt-3">
        <button
          type="button"
          aria-expanded={printOpen}
          onClick={() => setPrintOpen((prev) => !prev)}
          className="flex items-center justify-between gap-2 text-left"
        >
          <span className="text-[12px] font-medium text-paper-ink">
            Полиграфия (CMYK)
          </span>
          <span className="flex items-center gap-1.5">
            {hasActivePrint && (
              <span className="rounded bg-ui-control px-1.5 py-0.5 text-[10px] font-medium text-paper-muted">
                {currentPrint.colorMode.toUpperCase()}
                {currentPrint.bleedMm > 0 ? ` · ${currentPrint.bleedMm} мм` : ''}
              </span>
            )}
            <ChevronDown
              className={`h-3.5 w-3.5 shrink-0 text-paper-muted transition-transform duration-150 ${
                printOpen ? 'rotate-180' : ''
              }`}
              strokeWidth={1.75}
            />
          </span>
        </button>

        {printOpen && (
          <div className="animate-fade-in flex flex-col gap-2.5 pt-1">
            <div className="flex items-center gap-2.5 rounded-lg border border-[var(--border-subtle)] bg-ui-control/50 px-2.5 py-2">
              <svg
                viewBox="0 0 32 32"
                className="h-8 w-8 shrink-0"
                aria-hidden="true"
              >
                <rect
                  x="2"
                  y="2"
                  width="28"
                  height="28"
                  rx="2"
                  fill="none"
                  stroke="var(--canvas-guide-bleed)"
                  strokeWidth="1.2"
                  strokeDasharray="2.5 2"
                />
                <rect
                  x="5.5"
                  y="5.5"
                  width="21"
                  height="21"
                  rx="1.2"
                  fill="none"
                  stroke="var(--text-primary)"
                  strokeOpacity="0.65"
                  strokeWidth="1"
                />
                <rect
                  x="9"
                  y="9"
                  width="14"
                  height="14"
                  rx="1"
                  fill="none"
                  stroke="var(--canvas-guide-safe)"
                  strokeWidth="1.2"
                  strokeDasharray="2 1.8"
                />
              </svg>
              <div className="flex flex-col gap-0.5 text-[11px] tabular-nums">
                <span className="text-paper-ink">
                  <span
                    className="mr-1.5 inline-block h-1.5 w-1.5 rounded-full"
                    style={{ backgroundColor: 'var(--canvas-guide-bleed)' }}
                  />
                  Обрез · {currentPrint.bleedMm} мм
                </span>
                <span className="text-paper-muted">
                  <span
                    className="mr-1.5 inline-block h-1.5 w-1.5 rounded-full"
                    style={{ backgroundColor: 'var(--canvas-guide-safe)' }}
                  />
                  Поля · {currentPrint.safeMarginMm} мм
                </span>
              </div>
            </div>

            <div className="ui-seg-track flex items-stretch gap-1 rounded-lg p-0.5">
              <button
                type="button"
                onClick={() => updatePrint({ colorMode: 'rgb' })}
                className={`flex min-h-6 flex-1 items-center justify-center whitespace-nowrap rounded-md text-[11px] font-medium transition-colors ${
                  currentPrint.colorMode === 'rgb'
                    ? 'ui-seg-active'
                    : 'text-paper-muted hover:text-paper-ink'
                }`}
              >
                RGB
              </button>
              <button
                type="button"
                onClick={() => updatePrint({ colorMode: 'cmyk' })}
                className={`flex min-h-6 flex-1 items-center justify-center whitespace-nowrap rounded-md text-[11px] font-medium transition-colors ${
                  currentPrint.colorMode === 'cmyk'
                    ? 'ui-seg-active'
                    : 'text-paper-muted hover:text-paper-ink'
                }`}
              >
                CMYK
              </button>
            </div>

            <div className="flex flex-col gap-1">
              <NumberField
                label="Вылеты под обрез (мм)"
                value={currentPrint.bleedMm}
                min={0}
                max={20}
                step={0.5}
                decimals={1}
                onCommit={(bleedMm) => updatePrint({ bleedMm })}
              />
              <div className="flex gap-1">
                {[0, 2, 3, 5].map((mm) => (
                  <button
                    key={mm}
                    type="button"
                    onClick={() => updatePrint({ bleedMm: mm })}
                    className={`flex-1 rounded-lg border py-0.5 text-[10px] transition-colors ${
                      Math.abs(currentPrint.bleedMm - mm) < 0.05
                        ? 'border-[var(--border-active)] bg-ui-control font-medium text-paper-ink'
                        : 'border-paper-border bg-paper-bg text-paper-muted hover:bg-paper-hover hover:text-paper-ink'
                    }`}
                  >
                    {mm} мм
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-1.5">
              <NumberField
                label="Поля (мм)"
                value={currentPrint.safeMarginMm}
                min={0}
                max={25}
                step={0.5}
                decimals={1}
                onCommit={(safeMarginMm) => updatePrint({ safeMarginMm })}
              />
              <NumberField
                label="DPI"
                value={dpi}
                min={72}
                max={600}
                onCommit={(nextDpi) => onUpdateArtboard({ dpi: nextDpi })}
              />
            </div>

            {onTogglePrintMarks && (
              <Checkbox
                checked={showPrintMarks}
                onChange={() => onTogglePrintMarks()}
                label="Показывать рамки на холсте"
              />
            )}
          </div>
        )}
      </div>

      {/* Секция «Модульная сетка» под тумблером */}
      <div className="flex flex-col gap-2 border-t border-[var(--border-subtle)] pt-3">
        <button
          type="button"
          role="switch"
          aria-checked={currentGrid.enabled}
          onClick={() => updateLayoutGrid({ enabled: !currentGrid.enabled })}
          className="flex items-center justify-between gap-2 text-left"
        >
          <span className="text-[12px] font-medium text-paper-ink">
            Модульная сетка
          </span>
          <span
            className={`relative inline-flex h-4 w-7 shrink-0 items-center rounded-full border transition-colors ${
              currentGrid.enabled
                ? 'border-[var(--tool-active-bg)] bg-[var(--tool-active-bg)]'
                : 'border-paper-border bg-ui-control'
            }`}
          >
            <span
              className={`inline-block h-3 w-3 rounded-full transition-transform ${
                currentGrid.enabled
                  ? 'translate-x-3.5 bg-[var(--tool-active-fg)]'
                  : 'translate-x-0.5 bg-paper-muted'
              }`}
            />
          </span>
        </button>

        {currentGrid.enabled && (
          <div className="animate-fade-in flex flex-col gap-2 pt-1">
            <div className="ui-seg-track grid grid-cols-3 items-stretch gap-1 rounded-lg p-0.5">
              {[
                { cols: 3, label: '3 кол.' },
                { cols: 6, label: '6 кол.' },
                { cols: 12, label: '12 кол.' },
              ].map((preset) => (
                <button
                  key={preset.cols}
                  type="button"
                  onClick={() => applyGridPreset(preset.cols)}
                  className={`flex min-h-6 items-center justify-center whitespace-nowrap rounded-md text-[11px] font-medium transition-colors ${
                    currentGrid.columns === preset.cols
                      ? 'ui-seg-active'
                      : 'text-paper-muted hover:text-paper-ink'
                  }`}
                >
                  {preset.label}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-2 gap-1.5">
              <NumberField
                label="Колонки"
                value={currentGrid.columns}
                min={1}
                max={24}
                onCommit={(columns) => updateLayoutGrid({ columns })}
              />
              <NumberField
                label="Межколонник (px)"
                value={currentGrid.gutter}
                min={0}
                max={500}
                onCommit={(gutter) => updateLayoutGrid({ gutter })}
              />
              <NumberField
                label="Поля X (px)"
                value={currentGrid.marginX}
                min={0}
                max={2000}
                onCommit={(marginX) => updateLayoutGrid({ marginX })}
              />
              <NumberField
                label="Поля Y (px)"
                value={currentGrid.marginY}
                min={0}
                max={2000}
                onCommit={(marginY) => updateLayoutGrid({ marginY })}
              />
            </div>
          </div>
        )}

        <div className="mt-1 flex flex-col gap-1.5 pt-1">
          <span className="text-[11px] text-paper-muted">Композиция</span>
          <div className="ui-seg-track grid grid-cols-2 items-stretch gap-1 rounded-lg p-0.5">
            {(
              [
                { id: 'none', label: 'Нет' },
                { id: 'thirds', label: 'Правило третей' },
                { id: 'golden', label: 'Золотое сечение' },
                { id: 'diagonals', label: 'Диагонали' },
              ] as Array<{ id: CompositionOverlay; label: string }>
            ).map((opt) => {
              const currentMode: CompositionOverlay =
                activeArtboard.compositionOverlay ?? 'none';
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onUpdateArtboard({ compositionOverlay: opt.id })}
                  className={`flex min-h-6 items-center justify-center whitespace-nowrap rounded-md px-1 text-[10.5px] font-medium transition-colors ${
                    currentMode === opt.id
                      ? 'ui-seg-active'
                      : 'text-paper-muted hover:text-paper-ink'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Секция «Линии сгиба (биговка)» */}
      <div className="flex flex-col gap-2 border-t border-[var(--border-subtle)] pt-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[12px] font-medium text-paper-ink">
            Линии сгиба (биговка)
          </span>
          {(activeArtboard.foldLines?.length ?? 0) < 16 && (
            <button
              type="button"
              onClick={() => {
                const abWidthMm = Math.max(10, pxToMm(activeArtboard.width, dpi));
                const next = [
                  ...(activeArtboard.foldLines ?? []),
                  { axis: 'x' as const, offsetMm: Number((abWidthMm / 2).toFixed(1)) },
                ];
                onUpdateArtboard({ foldLines: next });
              }}
              className="flex items-center gap-1 rounded-lg border border-paper-border bg-paper-bg px-1.5 py-0.5 text-[10.5px] font-medium text-paper-ink hover:bg-paper-hover"
            >
              <Plus className="h-3 w-3 text-paper-muted" strokeWidth={1.75} />
              <span>Добавить</span>
            </button>
          )}
        </div>

        <div className="ui-seg-track grid grid-cols-3 items-stretch gap-1 rounded-lg p-0.5">
          {(() => {
            const wMm = Math.max(10, pxToMm(activeArtboard.width, dpi));
            const count = activeArtboard.foldLines?.length ?? 0;
            return [
              { id: 'none', label: 'Нет', active: count === 0, lines: [] as FoldLine[] },
              {
                id: 'half',
                label: 'Пополам',
                active: count === 1,
                lines: [{ axis: 'x' as const, offsetMm: Number((wMm / 2).toFixed(1)) }],
              },
              {
                id: 'tri',
                label: '2 фальца',
                active: count === 2,
                lines: [
                  { axis: 'x' as const, offsetMm: Number((wMm / 3).toFixed(1)) },
                  { axis: 'x' as const, offsetMm: Number(((wMm * 2) / 3).toFixed(1)) },
                ],
              },
            ].map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => onUpdateArtboard({ foldLines: preset.lines })}
                className={`flex min-h-6 items-center justify-center whitespace-nowrap rounded-md text-[11px] font-medium transition-colors ${
                  preset.active ? 'ui-seg-active' : 'text-paper-muted hover:text-paper-ink'
                }`}
              >
                {preset.label}
              </button>
            ));
          })()}
        </div>

        {(activeArtboard.foldLines?.length ?? 0) > 0 && (
          <div className="flex flex-col gap-1.5 pt-0.5">
            {(activeArtboard.foldLines ?? []).map((fold, idx) => {
              const maxMm = Math.max(
                10,
                Math.round(
                  pxToMm(fold.axis === 'x' ? activeArtboard.width : activeArtboard.height, dpi)
                ) - 1
              );
              return (
                <div
                  key={`${fold.axis}-${idx}`}
                  className="grid grid-cols-[auto_1fr_auto] items-center gap-1.5"
                >
                  <button
                    type="button"
                    title={
                      fold.axis === 'x'
                        ? 'Вертикальный сгиб (переключить на горизонтальный)'
                        : 'Горизонтальный сгиб (переключить на вертикальный)'
                    }
                    onClick={() => {
                      const next = (activeArtboard.foldLines ?? []).map((f, i) =>
                        i === idx ? { ...f, axis: f.axis === 'x' ? ('y' as const) : ('x' as const) } : f
                      );
                      onUpdateArtboard({ foldLines: next });
                    }}
                    className="flex h-7 w-7 items-center justify-center rounded-lg border border-paper-border bg-paper-bg font-display text-[11px] font-semibold uppercase text-paper-ink hover:bg-paper-hover"
                  >
                    {fold.axis}
                  </button>
                  <NumberField
                    value={fold.offsetMm}
                    min={1}
                    max={maxMm}
                    step={0.5}
                    decimals={1}
                    onCommit={(offsetMm) => {
                      const next = (activeArtboard.foldLines ?? []).map((f, i) =>
                        i === idx ? { ...f, offsetMm } : f
                      );
                      onUpdateArtboard({ foldLines: next });
                    }}
                  />
                  <button
                    type="button"
                    title="Удалить линию сгиба"
                    onClick={() => {
                      const next = (activeArtboard.foldLines ?? []).filter((_, i) => i !== idx);
                      onUpdateArtboard({ foldLines: next });
                    }}
                    className="flex h-7 w-7 items-center justify-center rounded-lg border border-paper-border bg-paper-bg text-paper-muted hover:bg-paper-hover hover:text-paper-ink"
                  >
                    <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {artboards.length > 1 && onExportArtboard && (
        <div className="flex flex-col gap-1.5 border-t border-paper-border pt-2.5">
          <span className="text-[11px] text-paper-muted">
            Экспорт «{activeArtboard.name}»
          </span>
          <div className="grid grid-cols-4 gap-1">
            {(['svg', 'png', 'ai', 'psd'] as const).map((kind) => (
              <button
                key={kind}
                type="button"
                onClick={() => onExportArtboard(kind, activeArtboard.id)}
                className="h-7 rounded-lg border border-paper-border bg-paper-bg font-display text-[11px] uppercase text-paper-ink hover:bg-paper-hover"
              >
                {kind}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
