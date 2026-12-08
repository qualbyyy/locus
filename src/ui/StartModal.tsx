import { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  Check,
  ClipboardCheck,
  Copy,
  Download,
  FilePlus2,
  FolderOpen,
  Lock,
  Pencil,
  Play,
  Plus,
  Printer,
  RotateCcw,
  SlidersHorizontal,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { documentFileBaseName } from '../core/documentFile';
import { clearSceneDraft, loadSceneDraft } from '../core/settings';
import {
  DOCUMENT_PRESETS,
  type DocumentPreset,
  type DocumentUnit,
  type FoldLine,
  type PrintSettings,
  type Scene,
} from '../core/types';
import { mmToPx, pxToMm } from '../core/units';
import {
  getManagedDemos,
  getManagedTasks,
  useEducationLibraryStore,
} from '../education/libraryStore';
import { parseLocusTaskBytes, serializeLocusTask } from '../education/taskEvaluator';
import type { LocusTask } from '../education/taskTypes';
import { openLocusFromBytes } from '../export/projectFile';
import { IS_WEB_DEMO, pickOpenFile, saveFileBytes, isTauri } from '../platform/io';
import { NumberField } from './InspectorControls';
import { ColorField, Select } from './controls';
import { LocusMark } from './LocusMark';

export type StartTabId = 'digital' | 'print' | 'practicum' | 'demo';

function PresetRatioPreview({
  width,
  height,
  active,
  foldLines,
  dpi = 300,
}: {
  width: number;
  height: number;
  active: boolean;
  foldLines?: FoldLine[];
  dpi?: number;
}) {
  const maxSide = 18;
  const ratio = width / Math.max(1, height);
  const boxW = ratio >= 1 ? maxSide : Math.max(7, Math.round(maxSide * ratio));
  const boxH = ratio >= 1 ? Math.max(7, Math.round(maxSide / ratio)) : maxSide;

  return (
    <span className="flex h-6 w-6 shrink-0 items-center justify-center">
      <span
        style={{ width: boxW, height: boxH }}
        className={`relative overflow-hidden rounded-[2px] border transition-colors ${
          active
            ? 'border-paper-accent bg-paper-accent/15'
            : 'border-paper-muted/50 bg-paper-bg/60'
        }`}
      >
        {foldLines?.map((fold, idx) => {
          const offsetPx = mmToPx(fold.offsetMm, dpi);
          const pct =
            fold.axis === 'x'
              ? (offsetPx / Math.max(1, width)) * 100
              : (offsetPx / Math.max(1, height)) * 100;
          if (pct <= 2 || pct >= 98) return null;
          return fold.axis === 'x' ? (
            <span
              key={`fx-${idx}`}
              style={{ left: `${pct}%` }}
              className="absolute inset-y-0 w-px border-l border-dashed border-amber-400/90"
            />
          ) : (
            <span
              key={`fy-${idx}`}
              style={{ top: `${pct}%` }}
              className="absolute inset-x-0 h-px border-t border-dashed border-amber-400/90"
            />
          );
        })}
      </span>
    </span>
  );
}

interface StartModalProps {
  isOpen: boolean;
  initialTab?: StartTabId;
  currentScene?: Scene;
  onClose: () => void;
  onCreateDocument: (opts: {
    name: string;
    width: number;
    height: number;
    dpi: number;
    background: string;
    unit?: DocumentUnit;
    print?: PrintSettings;
    screenCount?: number;
    foldLines?: FoldLine[];
  }) => void;
  onOpenProject: () => void;
  onRestoreDraft?: (scene: Scene) => void;
  onOpenTutorial?: () => void;
  onOpenTask?: (task: LocusTask) => void;
  onOpenDemoScene?: (scene: Scene) => void;
  onCreateTaskInBuilder?: () => void;
  onEditTaskInBuilder?: (task: LocusTask) => void;
  onOpenReviewBatch?: () => void;
  onNotice?: (message: string) => void;
  onLockedFeature?: (featureName: string) => void;
}

const START_TABS: Array<{ id: StartTabId; label: string; Icon: typeof FilePlus2 }> = [
  { id: 'digital', label: 'Новый макет', Icon: FilePlus2 },
  { id: 'print', label: 'Полиграфия', Icon: Printer },
  { id: 'practicum', label: 'Практикум', Icon: ClipboardCheck },
  { id: 'demo', label: 'Демо', Icon: Play },
];

export function StartModal({
  isOpen,
  initialTab = 'digital',
  currentScene,
  onClose,
  onCreateDocument,
  onOpenProject,
  onRestoreDraft,
  onOpenTutorial,
  onOpenTask,
  onOpenDemoScene,
  onCreateTaskInBuilder,
  onEditTaskInBuilder,
  onOpenReviewBatch,
  onNotice,
  onLockedFeature,
}: StartModalProps) {
  const digitalPresets = useMemo(
    () => DOCUMENT_PRESETS.filter((p) => p.category === 'digital'),
    []
  );
  const uiPresets = useMemo(
    () => DOCUMENT_PRESETS.filter((p) => p.category === 'ui'),
    []
  );
  const printPresets = useMemo(
    () => DOCUMENT_PRESETS.filter((p) => p.category === 'print'),
    []
  );

  const [activeTab, setActiveTab] = useState<StartTabId>(initialTab);
  const [selectedPresetId, setSelectedPresetId] = useState<string>(
    digitalPresets[0]?.id ?? DOCUMENT_PRESETS[0].id
  );
  const [name, setName] = useState('Новый макет');
  const [width, setWidth] = useState(digitalPresets[0]?.width ?? 1080);
  const [height, setHeight] = useState(digitalPresets[0]?.height ?? 1080);
  const [dpi, setDpi] = useState(digitalPresets[0]?.dpi ?? 72);
  const [background, setBackground] = useState('#ffffff');
  const [screenCount, setScreenCount] = useState(1);

  const firstPrint = printPresets[0] ?? DOCUMENT_PRESETS[0];
  const [selectedPrintId, setSelectedPrintId] = useState<string>(firstPrint.id);
  const [printName, setPrintName] = useState(firstPrint.label);
  const [printWidthMm, setPrintWidthMm] = useState(
    Math.round(pxToMm(firstPrint.width, firstPrint.dpi))
  );
  const [printHeightMm, setPrintHeightMm] = useState(
    Math.round(pxToMm(firstPrint.height, firstPrint.dpi))
  );
  const [printDpi, setPrintDpi] = useState(firstPrint.dpi || 300);
  const [bleedMm, setBleedMm] = useState(firstPrint.print?.bleedMm ?? 3);
  const [safeMarginMm, setSafeMarginMm] = useState(
    firstPrint.print?.safeMarginMm ?? 5
  );
  const [colorMode, setColorMode] = useState<'cmyk' | 'rgb'>(
    firstPrint.print?.colorMode ?? 'cmyk'
  );
  const [printFoldLines, setPrintFoldLines] = useState<FoldLine[]>(
    firstPrint.foldLines ? firstPrint.foldLines.map((f) => ({ ...f })) : []
  );

  const [draft, setDraft] = useState<{ savedAt: number; scene: Scene } | null>(null);

  const libraryState = useEducationLibraryStore();
  const managedTasks = useMemo(() => getManagedTasks(libraryState), [libraryState]);
  const managedDemos = useMemo(() => getManagedDemos(libraryState), [libraryState]);
  const hasModifiedBuiltinTasks =
    libraryState.hiddenBuiltinTaskIds.length > 0 ||
    Object.keys(libraryState.taskOverrides).length > 0;
  const hasModifiedBuiltinDemos =
    libraryState.hiddenBuiltinDemoIds.length > 0 ||
    Object.keys(libraryState.demoOverrides).length > 0;

  const [renamingTaskId, setRenamingTaskId] = useState<string | null>(null);
  const [taskDraftTitle, setTaskDraftTitle] = useState('');
  const [taskDraftCourse, setTaskDraftCourse] = useState('');
  const [taskDraftBrief, setTaskDraftBrief] = useState('');
  const [confirmDeleteTaskId, setConfirmDeleteTaskId] = useState<string | null>(null);

  const [editingDemoId, setEditingDemoId] = useState<string | null>(null);
  const [demoDraftTitle, setDemoDraftTitle] = useState('');
  const [demoDraftSubtitle, setDemoDraftSubtitle] = useState('');
  const [demoDraftBadges, setDemoDraftBadges] = useState('');
  const [confirmDeleteDemoId, setConfirmDeleteDemoId] = useState<string | null>(null);

  const [creatingDemoFromScene, setCreatingDemoFromScene] = useState(false);
  const [newDemoTitle, setNewDemoTitle] = useState('');
  const [newDemoSubtitle, setNewDemoSubtitle] = useState('');
  const [newDemoBadges, setNewDemoBadges] = useState('Демо, Макет');

  useEffect(() => {
    if (!isOpen) return;
    setActiveTab(isTauri() ? initialTab : 'digital');
    setRenamingTaskId(null);
    setConfirmDeleteTaskId(null);
    setEditingDemoId(null);
    setConfirmDeleteDemoId(null);
    setCreatingDemoFromScene(false);
    void useEducationLibraryStore.getState().loadLibrary();
  }, [isOpen, initialTab]);

  useEffect(() => {
    if (!isOpen || !isTauri()) return;
    let cancelled = false;
    void loadSceneDraft().then((found) => {
      if (!cancelled) setDraft(found);
    });
    return () => {
      cancelled = true;
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (
          renamingTaskId ||
          editingDemoId ||
          creatingDemoFromScene ||
          confirmDeleteTaskId ||
          confirmDeleteDemoId
        ) {
          event.preventDefault();
          event.stopPropagation();
          setRenamingTaskId(null);
          setEditingDemoId(null);
          setCreatingDemoFromScene(false);
          setConfirmDeleteTaskId(null);
          setConfirmDeleteDemoId(null);
          return;
        }
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    isOpen,
    onClose,
    renamingTaskId,
    editingDemoId,
    creatingDemoFromScene,
    confirmDeleteTaskId,
    confirmDeleteDemoId,
  ]);

  if (!isOpen) return null;

  const applyPreset = (preset: DocumentPreset) => {
    setSelectedPresetId(preset.id);
    setWidth(preset.width);
    setHeight(preset.height);
    setDpi(preset.dpi);
  };

  const applyPrintPreset = (preset: DocumentPreset) => {
    const presetDpi = preset.dpi || 300;
    setSelectedPrintId(preset.id);
    setPrintName(preset.label);
    setPrintWidthMm(Math.round(pxToMm(preset.width, presetDpi)));
    setPrintHeightMm(Math.round(pxToMm(preset.height, presetDpi)));
    setPrintDpi(presetDpi);
    setBleedMm(preset.print?.bleedMm ?? 3);
    setSafeMarginMm(preset.print?.safeMarginMm ?? 5);
    setColorMode(preset.print?.colorMode ?? 'cmyk');
    setPrintFoldLines(preset.foldLines ? preset.foldLines.map((f) => ({ ...f })) : []);
  };

  const handleSubmitDigital = (event: React.FormEvent) => {
    event.preventDefault();
    const safeWidth = Math.min(16000, Math.max(64, Number(width) || 1080));
    const safeHeight = Math.min(16000, Math.max(64, Number(height) || 1080));
    const safeDpi = Math.min(600, Math.max(72, Number(dpi) || 72));
    onCreateDocument({
      name: name.trim() || 'Новый макет',
      width: safeWidth,
      height: safeHeight,
      dpi: safeDpi,
      background: /^#[0-9a-fA-F]{6}$/.test(background) ? background : '#ffffff',
      screenCount,
    });
  };

  const handleSubmitPrint = (event: React.FormEvent) => {
    event.preventDefault();
    const safeDpi = Math.min(600, Math.max(150, Number(printDpi) || 300));
    const safeWMm = Math.min(2000, Math.max(10, Number(printWidthMm) || 210));
    const safeHMm = Math.min(2000, Math.max(10, Number(printHeightMm) || 297));
    onCreateDocument({
      name: printName.trim() || 'Печатный макет',
      width: mmToPx(safeWMm, safeDpi),
      height: mmToPx(safeHMm, safeDpi),
      dpi: safeDpi,
      background: '#ffffff',
      unit: 'mm',
      print: {
        bleedMm: Math.min(25, Math.max(0, Number(bleedMm) || 0)),
        safeMarginMm: Math.min(30, Math.max(0, Number(safeMarginMm) || 0)),
        colorMode,
      },
      ...(printFoldLines.length > 0 ? { foldLines: printFoldLines } : {}),
    });
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Новый документ Locus"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
      className="animate-fade-in ui-backdrop fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4"
    >
      <div className="animate-modal-in flex h-[min(640px,88vh)] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-ui-border-soft bg-paper-panel ui-surface-shadow">
        <div className="flex items-center justify-between border-b border-ui-border-soft px-4 py-3">
          <div className="flex items-center gap-2">
            <LocusMark variant="flat" size={20} className="text-[var(--text-primary)]" />
            <h2 className="flex items-center gap-2 text-[14px] font-semibold text-paper-ink">
              <span>
                Новый документ <span className="font-brand font-bold tracking-tight">Locus</span>
              </span>
              {!isTauri() && (
                <span className="rounded-full bg-paper-accent px-1.5 py-[1px] text-[9px] font-bold uppercase tracking-[0.06em] leading-tight text-[var(--tool-active-fg)]">
                  DEMO
                </span>
              )}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            title="Закрыть (Esc)"
            className="flex h-7 w-7 items-center justify-center rounded-lg text-paper-muted hover:bg-ui-control hover:text-paper-ink"
          >
            <X className="h-4 w-4" strokeWidth={1.75} />
          </button>
        </div>

        <div
          className={`ui-seg-track mx-4 mt-2.5 grid items-stretch gap-1 rounded-xl p-1 ${
            isTauri() ? 'grid-cols-4' : 'grid-cols-3'
          }`}
        >
          {(isTauri() ? START_TABS : START_TABS.filter((tab) => tab.id !== 'demo')).map(
            ({ id, label, Icon }) => {
              const locked = !isTauri() && (id === 'print' || id === 'practicum');
              const active = !locked && activeTab === id;
              return (
                <button
                  key={id}
                  type="button"
                  title={locked ? 'Недоступно в демо-версии' : undefined}
                  onClick={() => {
                    if (locked) {
                      onLockedFeature?.(
                        id === 'print'
                          ? 'Полиграфия и предпечатная подготовка'
                          : 'Практикум и задания'
                      );
                      return;
                    }
                    setActiveTab(id);
                  }}
                  className={`flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[12px] font-medium transition-colors ${
                    active
                      ? 'ui-seg-active'
                      : locked
                        ? 'text-paper-muted/70 hover:text-paper-muted'
                        : 'text-paper-muted hover:text-paper-ink'
                  }`}
                >
                  <Icon
                    className={`h-3.5 w-3.5 ${active ? 'text-paper-ink' : 'text-paper-muted'}`}
                    strokeWidth={1.75}
                  />
                  <span>{label}</span>
                  {locked && <Lock className="h-3 w-3 text-paper-muted/80" strokeWidth={1.8} />}
                </button>
              );
            }
          )}
        </div>

        {draft && onRestoreDraft && (
          <div className="mx-4 mt-3 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-paper-accent/40 bg-paper-accent/8 px-3 py-2">
            <div className="flex min-w-0 items-center gap-2">
              <RotateCcw className="h-4 w-4 shrink-0 text-paper-accent" strokeWidth={1.75} />
              <div className="min-w-0">
                <div className="truncate text-[12px] font-medium text-paper-ink">
                  Найден несохранённый черновик: «{draft.scene.name}»
                </div>
                <div className="font-display text-[11px] text-paper-muted">
                  Слоёв: {draft.scene.layers.length} •{' '}
                  {new Date(draft.savedAt).toLocaleString('ru-RU', {
                    day: '2-digit',
                    month: '2-digit',
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </div>
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                onClick={() => onRestoreDraft(draft.scene)}
                className="h-7 rounded-lg ui-cta px-2.5 text-[11px] font-medium  hover:opacity-90"
              >
                Восстановить
              </button>
              <button
                type="button"
                onClick={() => {
                  void clearSceneDraft();
                  setDraft(null);
                }}
                className="h-7 rounded-lg border border-paper-border bg-paper-panel px-2.5 text-[11px] text-paper-muted hover:bg-paper-hover hover:text-paper-ink"
              >
                Удалить
              </button>
            </div>
          </div>
        )}

        {activeTab === 'digital' && (
          <form
            key="digital"
            onSubmit={handleSubmitDigital}
            className="animate-fade-in flex min-h-0 flex-1 flex-col"
          >
            <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 overflow-y-auto p-4 md:grid-cols-2">
              <div className="flex flex-col gap-2">
                <span className="text-[11px] font-medium uppercase tracking-wide text-paper-muted">
                  Интерфейсы (UI)
                </span>
                <div className="grid grid-cols-2 gap-1.5">
                  {uiPresets.map((preset) => {
                    const active = selectedPresetId === preset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => applyPreset(preset)}
                        className={`flex items-center justify-between gap-2 rounded-xl border px-2.5 py-2 text-left transition-colors ${
                          active
                            ? 'border-paper-accent bg-paper-accent/10'
                            : 'border-ui-border-soft bg-ui-control/50 hover:bg-paper-hover'
                        }`}
                      >
                        <div className="flex min-w-0 flex-col">
                          <span className="truncate text-[12px] font-medium text-paper-ink">
                            {preset.label}
                          </span>
                          <span className="font-display text-[10px] tabular-nums text-paper-muted">
                            {preset.width} × {preset.height}
                          </span>
                        </div>
                        <PresetRatioPreview
                          width={preset.width}
                          height={preset.height}
                          active={active}
                        />
                      </button>
                    );
                  })}
                </div>

                <span className="mt-1 text-[11px] font-medium uppercase tracking-wide text-paper-muted">
                  Соцсети и экраны
                </span>
                <div className="grid grid-cols-1 gap-1.5">
                  {digitalPresets.map((preset) => {
                    const active = selectedPresetId === preset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => applyPreset(preset)}
                        className={`flex items-center justify-between gap-2.5 rounded-xl border px-3 py-2 text-left transition-colors ${
                          active
                            ? 'border-paper-accent bg-paper-accent/10'
                            : 'border-ui-border-soft bg-ui-control/50 hover:bg-paper-hover'
                        }`}
                      >
                        <div className="flex min-w-0 flex-col">
                          <span className="truncate text-[12px] font-medium text-paper-ink">
                            {preset.label}
                          </span>
                          <span className="font-display text-[11px] tabular-nums text-paper-muted">
                            {preset.width} × {preset.height} px • {preset.dpi} DPI
                          </span>
                        </div>
                        <PresetRatioPreview
                          width={preset.width}
                          height={preset.height}
                          active={active}
                        />
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex flex-col gap-2.5">
                <span className="text-[11px] font-medium uppercase tracking-wide text-paper-muted">
                  Параметры артборда
                </span>

                <label className="flex flex-col gap-1">
                  <span className="text-[11px] text-paper-muted">Название</span>
                  <input
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className="h-8 rounded-lg border border-paper-border bg-paper-bg px-2.5 text-[12px] text-paper-ink outline-none focus:border-paper-accent"
                  />
                </label>

                <div className="grid grid-cols-[1fr_auto_1fr] items-end gap-1.5">
                  <NumberField
                    label="Ширина (px)"
                    value={width}
                    min={64}
                    max={16000}
                    onCommit={(nextWidth) => {
                      setSelectedPresetId('custom');
                      setWidth(nextWidth);
                    }}
                    className="h-8 w-full rounded-lg border border-paper-border bg-paper-bg px-2.5 font-display text-[12px] text-paper-ink outline-none focus:border-paper-accent"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedPresetId('custom');
                      setWidth(height);
                      setHeight(width);
                    }}
                    title="Поменять ширину и высоту местами"
                    className="flex h-8 w-7 items-center justify-center rounded-lg border border-paper-border bg-paper-bg text-paper-muted hover:bg-paper-hover hover:text-paper-ink"
                  >
                    <ArrowLeftRight className="h-3.5 w-3.5" strokeWidth={1.75} />
                  </button>
                  <NumberField
                    label="Высота (px)"
                    value={height}
                    min={64}
                    max={16000}
                    onCommit={(nextHeight) => {
                      setSelectedPresetId('custom');
                      setHeight(nextHeight);
                    }}
                    className="h-8 w-full rounded-lg border border-paper-border bg-paper-bg px-2.5 font-display text-[12px] text-paper-ink outline-none focus:border-paper-accent"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <NumberField
                    label="DPI"
                    value={dpi}
                    min={72}
                    max={600}
                    onCommit={(nextDpi) => {
                      setSelectedPresetId('custom');
                      setDpi(nextDpi);
                    }}
                    className="h-8 w-full rounded-lg border border-paper-border bg-paper-bg px-2.5 font-display text-[12px] text-paper-ink outline-none focus:border-paper-accent"
                  />
                  <label className="flex flex-col gap-1">
                    <span className="text-[11px] text-paper-muted">Фон</span>
                    <div className="flex items-center gap-1.5">
                      <ColorField
                        value={background}
                        ariaLabel="Цвет фона документа"
                        onChange={setBackground}
                      />
                      <input
                        type="text"
                        value={background}
                        onChange={(e) => setBackground(e.target.value)}
                        className="h-8 min-w-0 flex-1 rounded-lg border border-paper-border bg-paper-bg px-2 font-display text-[12px] text-paper-ink outline-none focus:border-paper-accent"
                      />
                    </div>
                  </label>
                </div>

                <div className="flex flex-col gap-1">
                  <span className="text-[11px] text-paper-muted">
                    Количество экранов
                  </span>
                  <div className="ui-seg-track grid grid-cols-4 items-stretch gap-1 rounded-lg p-0.5">
                    {[1, 2, 3, 4].map((count) => (
                      <button
                        key={count}
                        type="button"
                        onClick={() => setScreenCount(count)}
                        className={`flex min-h-7 items-center justify-center rounded-md text-[12px] font-medium tabular-nums transition-colors ${
                          screenCount === count
                            ? 'ui-seg-active'
                            : 'text-paper-muted hover:text-paper-ink'
                        }`}
                      >
                        {count}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between gap-3 border-t border-paper-border px-4 py-3">
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={onOpenProject}
                  title="Открыть .locus, .svg, .ai, .fig или .locus-task"
                  className="flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl border border-ui-border-soft bg-ui-control px-3.5 text-[12px] font-medium text-paper-ink transition-colors hover:bg-paper-hover"
                >
                  <FolderOpen className="h-3.5 w-3.5 shrink-0 text-paper-muted" strokeWidth={1.75} />
                  <span>Открыть файл</span>
                </button>
                {onOpenTutorial && (
                  <button
                    type="button"
                    onClick={onOpenTutorial}
                    className="text-[11px] text-paper-muted underline-offset-2 hover:text-paper-ink hover:underline"
                  >
                    Как это работает
                  </button>
                )}
                {!isTauri() && (
                  <span className="text-[11px] text-paper-muted">
                    Сохраняйте работу в .locus
                  </span>
                )}
              </div>
              <button
                type="submit"
                className="ui-cta h-9 shrink-0 whitespace-nowrap rounded-xl px-4 text-[12px] font-medium transition-opacity"
              >
                Создать документ
              </button>
            </div>
          </form>
        )}

        {!IS_WEB_DEMO && activeTab === 'print' && (
          <form
            key="print"
            onSubmit={handleSubmitPrint}
            className="animate-fade-in flex min-h-0 flex-1 flex-col"
          >
            <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 overflow-y-auto p-4 md:grid-cols-2">
              <div className="flex flex-col gap-2">
                <span className="text-[11px] font-medium uppercase tracking-wide text-paper-muted">
                  Печатные стандарты РФ (мм)
                </span>
                <div className="grid grid-cols-1 gap-1.5">
                  {printPresets.map((preset) => {
                    const active = selectedPrintId === preset.id;
                    const pDpi = preset.dpi || 300;
                    const wMm = Math.round(pxToMm(preset.width, pDpi));
                    const hMm = Math.round(pxToMm(preset.height, pDpi));
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => applyPrintPreset(preset)}
                        className={`flex items-center justify-between gap-2.5 rounded-xl border px-3 py-2 text-left transition-colors ${
                          active
                            ? 'border-paper-accent bg-paper-accent/10'
                            : 'border-ui-border-soft bg-ui-control/50 hover:bg-paper-hover'
                        }`}
                      >
                        <div className="flex min-w-0 flex-col">
                          <span className="truncate text-[12px] font-medium text-paper-ink">
                            {preset.label}
                          </span>
                          <span className="font-display text-[11px] tabular-nums text-paper-muted">
                            {wMm} × {hMm} мм • {pDpi} DPI • вылеты {preset.print?.bleedMm ?? 0} мм
                            {preset.foldLines?.length
                              ? ` • ${preset.foldLines.length} ${preset.foldLines.length === 1 ? 'биг' : 'бига'}`
                              : ''}
                          </span>
                        </div>
                        <PresetRatioPreview
                          width={preset.width}
                          height={preset.height}
                          active={active}
                          foldLines={preset.foldLines}
                          dpi={pDpi}
                        />
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex flex-col gap-2.5">
                <span className="text-[11px] font-medium uppercase tracking-wide text-paper-muted">
                  Параметры печати
                </span>

                <label className="flex flex-col gap-1">
                  <span className="text-[11px] text-paper-muted">Название макета</span>
                  <input
                    type="text"
                    value={printName}
                    onChange={(e) => setPrintName(e.target.value)}
                    className="h-8 rounded-lg border border-paper-border bg-paper-bg px-2.5 text-[12px] text-paper-ink outline-none focus:border-paper-accent"
                  />
                </label>

                <div className="grid grid-cols-[1fr_auto_1fr] items-end gap-1.5">
                  <NumberField
                    label="Ширина (мм)"
                    value={printWidthMm}
                    min={10}
                    max={2000}
                    onCommit={(val) => {
                      setSelectedPrintId('custom');
                      setPrintWidthMm(val);
                      setPrintFoldLines((prev) =>
                        prev.filter((f) => f.axis !== 'x' || f.offsetMm < val - 0.5)
                      );
                    }}
                    className="h-8 w-full rounded-lg border border-paper-border bg-paper-bg px-2.5 font-display text-[12px] text-paper-ink outline-none focus:border-paper-accent"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedPrintId('custom');
                      setPrintWidthMm(printHeightMm);
                      setPrintHeightMm(printWidthMm);
                      setPrintFoldLines((prev) =>
                        prev.map((f) => ({
                          axis: f.axis === 'x' ? 'y' : 'x',
                          offsetMm: f.offsetMm,
                        }))
                      );
                    }}
                    title="Поменять ширину и высоту местами"
                    className="flex h-8 w-7 items-center justify-center rounded-lg border border-paper-border bg-paper-bg text-paper-muted hover:bg-paper-hover hover:text-paper-ink"
                  >
                    <ArrowLeftRight className="h-3.5 w-3.5" strokeWidth={1.75} />
                  </button>
                  <NumberField
                    label="Высота (мм)"
                    value={printHeightMm}
                    min={10}
                    max={2000}
                    onCommit={(val) => {
                      setSelectedPrintId('custom');
                      setPrintHeightMm(val);
                      setPrintFoldLines((prev) =>
                        prev.filter((f) => f.axis !== 'y' || f.offsetMm < val - 0.5)
                      );
                    }}
                    className="h-8 w-full rounded-lg border border-paper-border bg-paper-bg px-2.5 font-display text-[12px] text-paper-ink outline-none focus:border-paper-accent"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <NumberField
                    label="Вылеты под обрез (мм)"
                    value={bleedMm}
                    min={0}
                    max={25}
                    step={0.5}
                    decimals={1}
                    onCommit={setBleedMm}
                    className="h-8 w-full rounded-lg border border-paper-border bg-paper-bg px-2.5 font-display text-[12px] text-paper-ink outline-none focus:border-paper-accent"
                  />
                  <NumberField
                    label="Охранная зона (мм)"
                    value={safeMarginMm}
                    min={0}
                    max={30}
                    step={0.5}
                    decimals={1}
                    onCommit={setSafeMarginMm}
                    className="h-8 w-full rounded-lg border border-paper-border bg-paper-bg px-2.5 font-display text-[12px] text-paper-ink outline-none focus:border-paper-accent"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <NumberField
                    label="DPI (рекомендуется 300)"
                    value={printDpi}
                    min={150}
                    max={600}
                    onCommit={setPrintDpi}
                    className="h-8 w-full rounded-lg border border-paper-border bg-paper-bg px-2.5 font-display text-[12px] text-paper-ink outline-none focus:border-paper-accent"
                  />
                  <div className="flex flex-col gap-1">
                    <span className="text-[11px] text-paper-muted">Цвет PDF</span>
                    <Select
                      value={colorMode}
                      ariaLabel="Цветовой профиль печати"
                      options={[
                        { value: 'cmyk', label: 'CMYK (типография)' },
                        { value: 'rgb', label: 'RGB (цифра / офис)' },
                      ]}
                      onChange={(v) => setColorMode(v === 'rgb' ? 'rgb' : 'cmyk')}
                    />
                  </div>
                </div>
                <div className="flex flex-col gap-1">
                  <span className="text-[11px] text-paper-muted">Линии сгиба (биговка)</span>
                  <div className="ui-seg-track grid grid-cols-3 items-stretch gap-1 rounded-lg p-0.5">
                    {[
                      {
                        id: 'none',
                        label: 'Нет',
                        active: printFoldLines.length === 0,
                        lines: [] as FoldLine[],
                      },
                      {
                        id: 'half',
                        label: 'Пополам',
                        active: printFoldLines.length === 1,
                        lines: [
                          {
                            axis: 'x' as const,
                            offsetMm: Number((Math.max(10, printWidthMm) / 2).toFixed(1)),
                          },
                        ],
                      },
                      {
                        id: 'tri',
                        label: '3 фальца',
                        active: printFoldLines.length === 2,
                        lines: [
                          {
                            axis: 'x' as const,
                            offsetMm: Number((Math.max(10, printWidthMm) / 3).toFixed(1)),
                          },
                          {
                            axis: 'x' as const,
                            offsetMm: Number(((Math.max(10, printWidthMm) * 2) / 3).toFixed(1)),
                          },
                        ],
                      },
                    ].map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => {
                          setSelectedPrintId('custom');
                          setPrintFoldLines(opt.lines);
                        }}
                        className={`flex min-h-6 items-center justify-center whitespace-nowrap rounded-md text-[11px] font-medium transition-colors ${
                          opt.active
                            ? 'ui-seg-active'
                            : 'text-paper-muted hover:text-paper-ink'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <p className="text-[11px] leading-snug text-paper-muted">
                  Красная рамка вокруг листа — вылеты под обрез (запас 2–3 мм), синяя — безопасная зона для текста и логотипов.
                </p>
              </div>
            </div>

            <div className="flex items-center justify-between gap-3 border-t border-paper-border px-4 py-3">
              <button
                type="button"
                onClick={onOpenProject}
                title="Открыть .locus, .svg, .ai, .fig или .locus-task"
                className="flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl border border-ui-border-soft bg-ui-control px-3.5 text-[12px] font-medium text-paper-ink transition-colors hover:bg-paper-hover"
              >
                <FolderOpen className="h-3.5 w-3.5 shrink-0 text-paper-muted" strokeWidth={1.75} />
                <span>Открыть файл</span>
              </button>
              <button
                type="submit"
                className="h-9 shrink-0 whitespace-nowrap rounded-xl ui-cta px-4 text-[12px] font-medium  transition-colors hover:opacity-90"
              >
                Создать печатный макет
              </button>
            </div>
          </form>
        )}

        {!IS_WEB_DEMO && activeTab === 'practicum' && (
          <div key="practicum" className="animate-fade-in flex min-h-0 flex-1 flex-col">
            <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-[12px] text-paper-muted">
                  Учебные задания с автопроверкой и сдачей в `.locus` для преподавателя.
                </p>
                <div className="flex flex-wrap items-center gap-1.5">
                  {onCreateTaskInBuilder && (
                    <button
                      type="button"
                      onClick={onCreateTaskInBuilder}
                      className="flex h-7 items-center gap-1 rounded-lg ui-cta px-2.5 text-[11px] font-medium  hover:opacity-90"
                    >
                      <Plus className="h-3.5 w-3.5" strokeWidth={1.75} />
                      <span>Создать</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      void (async () => {
                        try {
                          const picked = await pickOpenFile({
                            title: 'Импорт задания (.locus-task)',
                            filters: [{ name: 'Locus Task', extensions: ['locus-task'] }],
                          });
                          if (!picked) return;
                          const task = await parseLocusTaskBytes(picked.bytes);
                          libraryState.saveTask(task);
                          onNotice?.(`Задание «${task.title}» добавлено в практикум`);
                        } catch (err) {
                          onNotice?.(
                            err instanceof Error ? err.message : 'Не удалось импортировать задание'
                          );
                        }
                      })();
                    }}
                    className="flex h-7 items-center gap-1 rounded-lg border border-ui-border-soft bg-ui-control px-2.5 text-[11px] text-paper-ink hover:bg-paper-hover"
                  >
                    <Upload className="h-3.5 w-3.5 text-paper-muted" strokeWidth={1.75} />
                    <span>Импорт .locus-task</span>
                  </button>
                  {hasModifiedBuiltinTasks && (
                    <button
                      type="button"
                      onClick={() => {
                        libraryState.restoreBuiltinTasks();
                        onNotice?.('Встроенные задания восстановлены');
                      }}
                      className="flex h-7 items-center gap-1 rounded-lg border border-ui-border-soft bg-ui-control px-2.5 text-[11px] text-paper-muted hover:text-paper-ink"
                    >
                      <RotateCcw className="h-3 w-3" strokeWidth={1.75} />
                      <span>Восстановить</span>
                    </button>
                  )}
                </div>
              </div>

              {managedTasks.length === 0 ? (
                <div className="rounded-xl border border-dashed border-ui-border-soft bg-ui-control/40 p-6 text-center text-[12px] text-paper-muted">
                  Список заданий пуст. Создайте новое задание или восстановите встроенные.
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {managedTasks.map((task) => {
                    const isRenaming = renamingTaskId === task.id;
                    const isDeleting = confirmDeleteTaskId === task.id;
                    return (
                      <div
                        key={task.id}
                        className="flex flex-col justify-between gap-2.5 rounded-xl border border-ui-border-soft bg-ui-control/50 p-3"
                      >
                        {isRenaming ? (
                          <div className="space-y-1.5">
                            <input
                              type="text"
                              value={taskDraftTitle}
                              onChange={(e) => setTaskDraftTitle(e.target.value)}
                              placeholder="Название задания"
                              className="h-7 w-full rounded-lg border border-paper-accent bg-paper-bg px-2 text-[12px] text-paper-ink outline-none"
                            />
                            <input
                              type="text"
                              value={taskDraftCourse}
                              onChange={(e) => setTaskDraftCourse(e.target.value)}
                              placeholder="Предмет / курс"
                              className="h-7 w-full rounded-lg border border-ui-border-soft bg-paper-bg px-2 text-[11px] text-paper-ink outline-none focus:border-paper-accent"
                            />
                            <textarea
                              rows={2}
                              value={taskDraftBrief}
                              onChange={(e) => setTaskDraftBrief(e.target.value)}
                              placeholder="Краткое описание"
                              className="w-full rounded-lg border border-ui-border-soft bg-paper-bg px-2 py-1 text-[11px] text-paper-ink outline-none focus:border-paper-accent"
                            />
                            <div className="flex items-center justify-end gap-1">
                              <button
                                type="button"
                                onClick={() => setRenamingTaskId(null)}
                                className="h-6 rounded-md border border-ui-border-soft bg-paper-panel px-2 text-[10px] text-paper-muted hover:text-paper-ink"
                              >
                                Отмена
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  if (!taskDraftTitle.trim()) return;
                                  libraryState.renameTask(task.id, {
                                    title: taskDraftTitle,
                                    course: taskDraftCourse,
                                    brief: taskDraftBrief,
                                  });
                                  setRenamingTaskId(null);
                                  onNotice?.('Задание обновлено');
                                }}
                                className="flex h-6 items-center gap-1 rounded-md ui-cta px-2 text-[10px] font-medium  hover:opacity-90"
                              >
                                <Check className="h-3 w-3" strokeWidth={2} />
                                <span>Сохранить</span>
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div>
                            <div className="flex items-center justify-between gap-2 text-[10px] font-medium text-paper-accent">
                              <span className="truncate">{task.course || 'Практикум'}</span>
                              <span className="shrink-0 rounded-md bg-paper-panel px-1.5 py-0.5 tabular-nums text-paper-muted">
                                {task.criteria.length} крит.
                              </span>
                            </div>
                            <h3 className="mt-1 text-[13px] font-semibold leading-snug text-paper-ink">
                              {task.title}
                            </h3>
                            <p className="mt-1 line-clamp-3 text-[11px] leading-relaxed text-paper-muted">
                              {task.brief}
                            </p>
                          </div>
                        )}

                        {!isRenaming && (
                          <div className="h-7">
                            {isDeleting ? (
                              <div className="flex h-7 items-center justify-between gap-2 rounded-lg border border-paper-danger/40 bg-paper-danger/10 px-2 text-[11px]">
                                <span className="truncate text-paper-ink">Удалить?</span>
                                <div className="flex shrink-0 items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      libraryState.deleteTask(task.id);
                                      setConfirmDeleteTaskId(null);
                                      onNotice?.(`Задание «${task.title}» удалено`);
                                    }}
                                    className="h-5 rounded-md bg-paper-danger px-2 text-[10px] font-medium text-white"
                                  >
                                    Да
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteTaskId(null)}
                                    className="h-5 rounded-md border border-ui-border-soft bg-paper-panel px-2 text-[10px] text-paper-muted hover:text-paper-ink"
                                  >
                                    Отмена
                                  </button>
                                </div>
                              </div>
                            ) : (
                              <div className="flex items-center justify-between gap-1">
                                <button
                                  type="button"
                                  onClick={() => onOpenTask?.(task)}
                                  className="h-7 flex-1 rounded-lg ui-cta px-2.5 text-[11px] font-medium  hover:opacity-90"
                                >
                                  Начать задание
                                </button>
                                <button
                                  type="button"
                                  title="Переименовать"
                                  onClick={() => {
                                    setConfirmDeleteTaskId(null);
                                    setRenamingTaskId(task.id);
                                    setTaskDraftTitle(task.title);
                                    setTaskDraftCourse(task.course ?? '');
                                    setTaskDraftBrief(task.brief);
                                  }}
                                  className="flex h-7 w-7 items-center justify-center rounded-lg border border-ui-border-soft bg-paper-panel text-paper-muted hover:bg-paper-hover hover:text-paper-ink"
                                >
                                  <Pencil className="h-3.5 w-3.5" strokeWidth={1.75} />
                                </button>
                                {onEditTaskInBuilder && (
                                  <button
                                    type="button"
                                    title="Редактировать критерии"
                                    onClick={() => onEditTaskInBuilder(task)}
                                    className="flex h-7 w-7 items-center justify-center rounded-lg border border-ui-border-soft bg-paper-panel text-paper-muted hover:bg-paper-hover hover:text-paper-ink"
                                  >
                                    <SlidersHorizontal className="h-3.5 w-3.5" strokeWidth={1.75} />
                                  </button>
                                )}
                                <button
                                  type="button"
                                  title="Дублировать"
                                  onClick={() => {
                                    const copy = libraryState.duplicateTask(task.id);
                                    if (copy) onNotice?.(`Создана копия «${copy.title}»`);
                                  }}
                                  className="flex h-7 w-7 items-center justify-center rounded-lg border border-ui-border-soft bg-paper-panel text-paper-muted hover:bg-paper-hover hover:text-paper-ink"
                                >
                                  <Copy className="h-3.5 w-3.5" strokeWidth={1.75} />
                                </button>
                                <button
                                  type="button"
                                  title="Экспортировать .locus-task"
                                  onClick={() => {
                                    void (async () => {
                                      try {
                                        const bytes = await serializeLocusTask(task);
                                        const target = await saveFileBytes(bytes, {
                                          defaultName: `${documentFileBaseName(task.title)}.locus-task`,
                                          filters: [{ name: 'Задание Locus', extensions: ['locus-task'] }],
                                        });
                                        if (target !== null) {
                                          onNotice?.(`Экспортировано: ${target}`);
                                        }
                                      } catch (err) {
                                        onNotice?.(
                                          err instanceof Error ? err.message : 'Ошибка экспорта'
                                        );
                                      }
                                    })();
                                  }}
                                  className="flex h-7 w-7 items-center justify-center rounded-lg border border-ui-border-soft bg-paper-panel text-paper-muted hover:bg-paper-hover hover:text-paper-ink"
                                >
                                  <Download className="h-3.5 w-3.5" strokeWidth={1.75} />
                                </button>
                                <button
                                  type="button"
                                  title="Удалить"
                                  onClick={() => setConfirmDeleteTaskId(task.id)}
                                  className="flex h-7 w-7 items-center justify-center rounded-lg border border-ui-border-soft bg-paper-panel text-paper-muted hover:bg-paper-hover hover:text-paper-danger"
                                >
                                  <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                                </button>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="flex shrink-0 items-center justify-between gap-2 border-t border-ui-border-soft px-4 py-3">
              <span className="text-[11px] text-paper-muted">
                Есть файл задания или работы?
              </span>
              <div className="flex items-center gap-2">
                {onOpenReviewBatch && (
                  <button
                    type="button"
                    onClick={onOpenReviewBatch}
                    className="flex h-9 shrink-0 items-center gap-1.5 rounded-xl border border-ui-border-soft bg-ui-control px-3 text-[12px] font-medium text-paper-ink transition-colors hover:bg-paper-hover"
                  >
                    <FolderOpen className="h-3.5 w-3.5 text-paper-muted" strokeWidth={1.75} />
                    <span>Проверить стопку…</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={onOpenProject}
                  className="flex h-9 shrink-0 items-center gap-1.5 rounded-xl border border-ui-border-soft bg-ui-control px-3.5 text-[12px] font-medium text-paper-ink transition-colors hover:bg-paper-hover"
                >
                  <FolderOpen className="h-3.5 w-3.5 text-paper-muted" strokeWidth={1.75} />
                  <span>Открыть .locus-task…</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {!IS_WEB_DEMO && activeTab === 'demo' && (
          <div key="demo" className="animate-fade-in flex min-h-0 flex-1 flex-col">
            <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-[12px] text-paper-muted">
                  Готовые демонстрационные макеты и ваши сохранённые сцены.
                </p>
                <div className="flex flex-wrap items-center gap-1.5">
                  {currentScene && (
                    <button
                      type="button"
                      onClick={() => {
                        setCreatingDemoFromScene((v) => !v);
                        setNewDemoTitle(currentScene.name || 'Демо-макет');
                        setNewDemoSubtitle('Демонстрация макета из редактора');
                        setNewDemoBadges('Демо, Макет');
                      }}
                      className="flex h-7 items-center gap-1 rounded-lg ui-cta px-2.5 text-[11px] font-medium  hover:opacity-90"
                    >
                      <Plus className="h-3.5 w-3.5" strokeWidth={1.75} />
                      <span>Из текущего макета</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      void (async () => {
                        try {
                          const picked = await pickOpenFile({
                            title: 'Добавить .locus в демо',
                            filters: [{ name: 'Locus Project', extensions: ['locus'] }],
                          });
                          if (!picked) return;
                          const scene = await openLocusFromBytes(picked.bytes);
                          const created = libraryState.addDemoFromScene(scene, {
                            title: scene.name || picked.name.replace(/\.locus$/i, ''),
                            subtitle: `Импортировано из ${picked.name}`,
                            badges: ['Демо', scene.unit === 'mm' ? 'Печать' : 'Вектор'],
                          });
                          onNotice?.(`Демо «${created.title}» добавлено`);
                        } catch (err) {
                          onNotice?.(
                            err instanceof Error ? err.message : 'Не удалось импортировать .locus'
                          );
                        }
                      })();
                    }}
                    className="flex h-7 items-center gap-1 rounded-lg border border-ui-border-soft bg-ui-control px-2.5 text-[11px] text-paper-ink hover:bg-paper-hover"
                  >
                    <Upload className="h-3.5 w-3.5 text-paper-muted" strokeWidth={1.75} />
                    <span>Импорт .locus</span>
                  </button>
                  {hasModifiedBuiltinDemos && (
                    <button
                      type="button"
                      onClick={() => {
                        libraryState.restoreBuiltinDemos();
                        onNotice?.('Встроенные демо восстановлены');
                      }}
                      className="flex h-7 items-center gap-1 rounded-lg border border-ui-border-soft bg-ui-control px-2.5 text-[11px] text-paper-muted hover:text-paper-ink"
                    >
                      <RotateCcw className="h-3 w-3" strokeWidth={1.75} />
                      <span>Восстановить</span>
                    </button>
                  )}
                </div>
              </div>

              {creatingDemoFromScene && currentScene && (
                <div className="space-y-2 rounded-xl border border-paper-accent/50 bg-paper-accent/8 p-3">
                  <div className="text-[11px] font-semibold text-paper-ink">
                    Сохранить текущий макет как демо
                  </div>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <input
                      type="text"
                      value={newDemoTitle}
                      onChange={(e) => setNewDemoTitle(e.target.value)}
                      placeholder="Название демо"
                      className="h-7 rounded-lg border border-ui-border-soft bg-paper-bg px-2 text-[12px] text-paper-ink outline-none focus:border-paper-accent"
                    />
                    <input
                      type="text"
                      value={newDemoBadges}
                      onChange={(e) => setNewDemoBadges(e.target.value)}
                      placeholder="Бейджи через запятую"
                      className="h-7 rounded-lg border border-ui-border-soft bg-paper-bg px-2 text-[11px] text-paper-ink outline-none focus:border-paper-accent"
                    />
                  </div>
                  <input
                    type="text"
                    value={newDemoSubtitle}
                    onChange={(e) => setNewDemoSubtitle(e.target.value)}
                    placeholder="Краткое описание"
                    className="h-7 w-full rounded-lg border border-ui-border-soft bg-paper-bg px-2 text-[11px] text-paper-ink outline-none focus:border-paper-accent"
                  />
                  <div className="flex justify-end gap-1.5">
                    <button
                      type="button"
                      onClick={() => setCreatingDemoFromScene(false)}
                      className="h-7 rounded-lg border border-ui-border-soft bg-paper-panel px-2.5 text-[11px] text-paper-muted hover:text-paper-ink"
                    >
                      Отмена
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const created = libraryState.addDemoFromScene(currentScene, {
                          title: newDemoTitle,
                          subtitle: newDemoSubtitle,
                          badges: newDemoBadges.split(','),
                        });
                        setCreatingDemoFromScene(false);
                        onNotice?.(`Демо «${created.title}» сохранено`);
                      }}
                      className="h-7 rounded-lg ui-cta px-3 text-[11px] font-medium  hover:opacity-90"
                    >
                      Добавить в демо
                    </button>
                  </div>
                </div>
              )}

              {managedDemos.length === 0 ? (
                <div className="rounded-xl border border-dashed border-ui-border-soft bg-ui-control/40 p-6 text-center text-[12px] text-paper-muted">
                  Список демо пуст. Сохраните текущий макет или восстановите встроенные.
                </div>
              ) : (
                managedDemos.map((item) => {
                  const isEditing = editingDemoId === item.id;
                  const isDeleting = confirmDeleteDemoId === item.id;
                  return (
                    <div
                      key={item.id}
                      className="flex flex-col justify-between gap-3 rounded-xl border border-ui-border-soft bg-ui-control/50 p-3.5"
                    >
                      {isEditing ? (
                        <div className="space-y-1.5">
                          <input
                            type="text"
                            value={demoDraftTitle}
                            onChange={(e) => setDemoDraftTitle(e.target.value)}
                            placeholder="Название демо"
                            className="h-7 w-full rounded-lg border border-paper-accent bg-paper-bg px-2 text-[12px] text-paper-ink outline-none"
                          />
                          <input
                            type="text"
                            value={demoDraftSubtitle}
                            onChange={(e) => setDemoDraftSubtitle(e.target.value)}
                            placeholder="Описание"
                            className="h-7 w-full rounded-lg border border-ui-border-soft bg-paper-bg px-2 text-[11px] text-paper-ink outline-none focus:border-paper-accent"
                          />
                          <input
                            type="text"
                            value={demoDraftBadges}
                            onChange={(e) => setDemoDraftBadges(e.target.value)}
                            placeholder="Бейджи через запятую"
                            className="h-7 w-full rounded-lg border border-ui-border-soft bg-paper-bg px-2 text-[11px] text-paper-ink outline-none focus:border-paper-accent"
                          />
                          <div className="flex justify-end gap-1">
                            <button
                              type="button"
                              onClick={() => setEditingDemoId(null)}
                              className="h-6 rounded-md border border-ui-border-soft bg-paper-panel px-2 text-[10px] text-paper-muted hover:text-paper-ink"
                            >
                              Отмена
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                if (!demoDraftTitle.trim()) return;
                                libraryState.updateDemoMeta(item.id, {
                                  title: demoDraftTitle,
                                  subtitle: demoDraftSubtitle,
                                  badges: demoDraftBadges.split(','),
                                });
                                setEditingDemoId(null);
                                onNotice?.('Демо обновлено');
                              }}
                              className="flex h-6 items-center gap-1 rounded-md ui-cta px-2 text-[10px] font-medium  hover:opacity-90"
                            >
                              <Check className="h-3 w-3" strokeWidth={2} />
                              <span>Сохранить</span>
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
                          <div className="min-w-0 space-y-1">
                            <h3 className="text-[13px] font-semibold text-paper-ink">
                              {item.title}
                            </h3>
                            <p className="text-[12px] leading-relaxed text-paper-muted">
                              {item.subtitle}
                            </p>
                            <div className="flex flex-wrap gap-1.5 pt-0.5">
                              {item.badges.map((badge) => (
                                <span
                                  key={badge}
                                  className="rounded-md border border-ui-border-soft bg-paper-panel px-2 py-0.5 text-[10px] font-medium text-paper-ink"
                                >
                                  {badge}
                                </span>
                              ))}
                            </div>
                          </div>
                          {isDeleting ? (
                            <div className="flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-paper-danger/40 bg-paper-danger/10 px-2.5 text-[11px]">
                              <span className="whitespace-nowrap text-paper-ink">Удалить?</span>
                              <button
                                type="button"
                                onClick={() => {
                                  libraryState.deleteDemo(item.id);
                                  setConfirmDeleteDemoId(null);
                                  onNotice?.(`Демо «${item.title}» удалено`);
                                }}
                                className="h-6 rounded-md bg-paper-danger px-2 text-[10px] font-medium text-white"
                              >
                                Да
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteDemoId(null)}
                                className="h-6 rounded-md border border-ui-border-soft bg-paper-panel px-2 text-[10px] text-paper-muted hover:text-paper-ink"
                              >
                                Отмена
                              </button>
                            </div>
                          ) : (
                            <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => {
                                  if (item.kind === 'task') {
                                    onOpenTask?.(item.task);
                                  } else {
                                    onOpenDemoScene?.(item.scene);
                                  }
                                }}
                                className="flex h-8 items-center gap-1.5 rounded-lg ui-cta px-3 text-[12px] font-medium  hover:opacity-90"
                              >
                                <Play className="h-3.5 w-3.5" strokeWidth={1.75} />
                                <span>Открыть</span>
                              </button>
                              <button
                                type="button"
                                title="Переименовать"
                                onClick={() => {
                                  setConfirmDeleteDemoId(null);
                                  setEditingDemoId(item.id);
                                  setDemoDraftTitle(item.title);
                                  setDemoDraftSubtitle(item.subtitle);
                                  setDemoDraftBadges(item.badges.join(', '));
                                }}
                                className="flex h-8 w-8 items-center justify-center rounded-lg border border-ui-border-soft bg-paper-panel text-paper-muted hover:bg-paper-hover hover:text-paper-ink"
                              >
                                <Pencil className="h-3.5 w-3.5" strokeWidth={1.75} />
                              </button>
                              <button
                                type="button"
                                title="Дублировать"
                                onClick={() => {
                                  const copy = libraryState.duplicateDemo(item.id);
                                  if (copy) onNotice?.(`Создана копия «${copy.title}»`);
                                }}
                                className="flex h-8 w-8 items-center justify-center rounded-lg border border-ui-border-soft bg-paper-panel text-paper-muted hover:bg-paper-hover hover:text-paper-ink"
                              >
                                <Copy className="h-3.5 w-3.5" strokeWidth={1.75} />
                              </button>
                              <button
                                type="button"
                                title="Удалить"
                                onClick={() => setConfirmDeleteDemoId(item.id)}
                                className="flex h-8 w-8 items-center justify-center rounded-lg border border-ui-border-soft bg-paper-panel text-paper-muted hover:bg-paper-hover hover:text-paper-danger"
                              >
                                <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                              </button>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>

            <div className="flex shrink-0 items-center justify-between gap-3 border-t border-ui-border-soft px-4 py-3">
              <span className="text-[11px] text-paper-muted">
                {isTauri()
                  ? 'Подходит для показа руководству колледжа за 3–5 минут'
                  : 'Онлайн-демо: сохраняйте работу через Файл → Сохранить (.locus)'}
              </span>
              <button
                type="button"
                onClick={onOpenProject}
                className="flex h-9 shrink-0 items-center gap-1.5 rounded-xl border border-ui-border-soft bg-ui-control px-3.5 text-[12px] font-medium text-paper-ink transition-colors hover:bg-paper-hover"
              >
                <FolderOpen className="h-3.5 w-3.5 text-paper-muted" strokeWidth={1.75} />
                <span>Открыть файл…</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
