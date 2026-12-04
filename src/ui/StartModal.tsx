import { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  ClipboardCheck,
  FilePlus2,
  FolderOpen,
  Play,
  Printer,
  RotateCcw,
  X,
} from 'lucide-react';
import { clearSceneDraft, loadSceneDraft } from '../core/settings';
import {
  DOCUMENT_PRESETS,
  type DocumentPreset,
  type DocumentUnit,
  type PrintSettings,
  type Scene,
} from '../core/types';
import { mmToPx, pxToMm } from '../core/units';
import { BUILTIN_TASKS } from '../education/builtinTasks';
import { DEMO_ITEMS } from '../education/demoScenes';
import type { LocusTask } from '../education/taskTypes';
import { NumberField } from './InspectorControls';
import { ColorField, Select } from './controls';

type StartTabId = 'digital' | 'print' | 'practicum' | 'demo';

function PresetRatioPreview({
  width,
  height,
  active,
}: {
  width: number;
  height: number;
  active: boolean;
}) {
  const maxSide = 18;
  const ratio = width / Math.max(1, height);
  const boxW = ratio >= 1 ? maxSide : Math.max(7, Math.round(maxSide * ratio));
  const boxH = ratio >= 1 ? Math.max(7, Math.round(maxSide / ratio)) : maxSide;

  return (
    <span className="flex h-6 w-6 shrink-0 items-center justify-center">
      <span
        style={{ width: boxW, height: boxH }}
        className={`rounded-[2px] border transition-colors ${
          active
            ? 'border-paper-accent bg-paper-accent/15'
            : 'border-paper-muted/50 bg-paper-bg/60'
        }`}
      />
    </span>
  );
}

interface StartModalProps {
  isOpen: boolean;
  onClose: () => void;
  onCreateDocument: (opts: {
    name: string;
    width: number;
    height: number;
    dpi: number;
    background: string;
    unit?: DocumentUnit;
    print?: PrintSettings;
  }) => void;
  onOpenProject: () => void;
  onRestoreDraft?: (scene: Scene) => void;
  onOpenTutorial?: () => void;
  onOpenTask?: (task: LocusTask) => void;
  onOpenDemoScene?: (scene: Scene) => void;
}

const START_TABS: Array<{ id: StartTabId; label: string; Icon: typeof FilePlus2 }> = [
  { id: 'digital', label: 'Новый макет', Icon: FilePlus2 },
  { id: 'print', label: 'Полиграфия', Icon: Printer },
  { id: 'practicum', label: 'Практикум', Icon: ClipboardCheck },
  { id: 'demo', label: 'Демо', Icon: Play },
];

export function StartModal({
  isOpen,
  onClose,
  onCreateDocument,
  onOpenProject,
  onRestoreDraft,
  onOpenTutorial,
  onOpenTask,
  onOpenDemoScene,
}: StartModalProps) {
  const digitalPresets = useMemo(
    () => DOCUMENT_PRESETS.filter((p) => p.category !== 'print'),
    []
  );
  const printPresets = useMemo(
    () => DOCUMENT_PRESETS.filter((p) => p.category === 'print'),
    []
  );

  const [activeTab, setActiveTab] = useState<StartTabId>('digital');
  const [selectedPresetId, setSelectedPresetId] = useState<string>(
    digitalPresets[0]?.id ?? DOCUMENT_PRESETS[0].id
  );
  const [name, setName] = useState('Новый макет');
  const [width, setWidth] = useState(digitalPresets[0]?.width ?? 1080);
  const [height, setHeight] = useState(digitalPresets[0]?.height ?? 1080);
  const [dpi, setDpi] = useState(digitalPresets[0]?.dpi ?? 72);
  const [background, setBackground] = useState('#ffffff');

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

  const [draft, setDraft] = useState<{ savedAt: number; scene: Scene } | null>(null);

  useEffect(() => {
    if (!isOpen) return;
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
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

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
    });
  };

  return (
    <div
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
      className="animate-fade-in fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-xs"
    >
      <div className="animate-rise flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-ui-border-soft bg-paper-panel shadow-2xl">
        <div className="flex items-center justify-between border-b border-ui-border-soft px-4 py-3">
          <div className="flex items-center gap-2">
            <img src="/icon.svg" alt="Locus" className="h-5 w-5 rounded" />
            <h2 className="text-[14px] font-semibold text-paper-ink">
              Новый документ Locus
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

        <div className="flex gap-1 border-b border-ui-border-soft bg-ui-control/40 px-4 py-2">
          {START_TABS.map(({ id, label, Icon }) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setActiveTab(id)}
                className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[12px] font-medium transition-colors ${
                  active
                    ? 'bg-paper-accent text-white shadow-xs'
                    : 'text-paper-muted hover:bg-ui-control hover:text-paper-ink'
                }`}
              >
                <Icon
                  className={`h-3.5 w-3.5 ${active ? 'text-white' : 'text-paper-muted'}`}
                  strokeWidth={1.75}
                />
                <span>{label}</span>
              </button>
            );
          })}
        </div>

        {draft && onRestoreDraft && (
          <div className="mx-4 mt-3 flex flex-wrap items-center justify-between gap-3 rounded border border-paper-accent/40 bg-paper-accent/8 px-3 py-2">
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
                className="h-7 rounded bg-paper-accent px-2.5 text-[11px] font-medium text-white hover:bg-paper-accent-hover"
              >
                Восстановить
              </button>
              <button
                type="button"
                onClick={() => {
                  void clearSceneDraft();
                  setDraft(null);
                }}
                className="h-7 rounded border border-paper-border bg-paper-panel px-2.5 text-[11px] text-paper-muted hover:bg-paper-hover hover:text-paper-ink"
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
            <div className="grid grid-cols-1 gap-4 overflow-y-auto p-4 md:grid-cols-2">
              <div className="flex flex-col gap-2">
                <span className="text-[11px] font-medium uppercase tracking-wide text-paper-muted">
                  Экранные форматы
                </span>
                <div className="grid grid-cols-1 gap-1.5">
                  {digitalPresets.map((preset) => {
                    const active = selectedPresetId === preset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => applyPreset(preset)}
                        className={`flex items-center justify-between gap-2.5 rounded border px-3 py-2 text-left transition-colors ${
                          active
                            ? 'border-paper-accent bg-paper-bg'
                            : 'border-paper-border bg-paper-panel hover:bg-paper-hover'
                        }`}
                      >
                        <div className="flex min-w-0 flex-col">
                          <span className="truncate text-[12px] font-medium text-paper-ink">
                            {preset.label}
                          </span>
                          <span className="font-display text-[11px] text-paper-muted">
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
                    className="h-8 rounded border border-paper-border bg-paper-bg px-2.5 text-[12px] text-paper-ink outline-none focus:border-paper-accent"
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
                    className="h-8 w-full rounded border border-paper-border bg-paper-bg px-2.5 font-display text-[12px] text-paper-ink outline-none focus:border-paper-accent"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedPresetId('custom');
                      setWidth(height);
                      setHeight(width);
                    }}
                    title="Поменять ширину и высоту местами"
                    className="flex h-8 w-7 items-center justify-center rounded border border-paper-border bg-paper-bg text-paper-muted hover:bg-paper-hover hover:text-paper-ink"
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
                    className="h-8 w-full rounded border border-paper-border bg-paper-bg px-2.5 font-display text-[12px] text-paper-ink outline-none focus:border-paper-accent"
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
                    className="h-8 w-full rounded border border-paper-border bg-paper-bg px-2.5 font-display text-[12px] text-paper-ink outline-none focus:border-paper-accent"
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
                        className="h-8 min-w-0 flex-1 rounded border border-paper-border bg-paper-bg px-2 font-display text-[12px] text-paper-ink outline-none focus:border-paper-accent"
                      />
                    </div>
                  </label>
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between gap-3 border-t border-paper-border px-4 py-3">
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={onOpenProject}
                  className="flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded border border-paper-border bg-paper-bg px-3 text-[12px] text-paper-ink hover:bg-paper-hover"
                >
                  <FolderOpen className="h-3.5 w-3.5 shrink-0 text-paper-muted" strokeWidth={1.75} />
                  <span>Открыть .locus</span>
                </button>
                {onOpenTutorial && (
                  <button
                    type="button"
                    onClick={onOpenTutorial}
                    className="text-[11px] text-paper-muted underline-offset-2 hover:text-paper-ink hover:underline"
                  >
                    Впервые в Locus? Как это работает
                  </button>
                )}
              </div>
              <button
                type="submit"
                className="h-8 shrink-0 whitespace-nowrap rounded bg-paper-accent px-4 text-[12px] font-medium text-white hover:bg-paper-accent-hover"
              >
                Создать документ
              </button>
            </div>
          </form>
        )}

        {activeTab === 'print' && (
          <form
            key="print"
            onSubmit={handleSubmitPrint}
            className="animate-fade-in flex min-h-0 flex-1 flex-col"
          >
            <div className="grid grid-cols-1 gap-4 overflow-y-auto p-4 md:grid-cols-2">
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
                        className={`flex items-center justify-between gap-2.5 rounded border px-3 py-2 text-left transition-colors ${
                          active
                            ? 'border-paper-accent bg-paper-bg'
                            : 'border-paper-border bg-paper-panel hover:bg-paper-hover'
                        }`}
                      >
                        <div className="flex min-w-0 flex-col">
                          <span className="truncate text-[12px] font-medium text-paper-ink">
                            {preset.label}
                          </span>
                          <span className="font-display text-[11px] text-paper-muted">
                            {wMm} × {hMm} мм • {pDpi} DPI • вылеты {preset.print?.bleedMm ?? 0} мм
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
                  Параметры печати
                </span>

                <label className="flex flex-col gap-1">
                  <span className="text-[11px] text-paper-muted">Название макета</span>
                  <input
                    type="text"
                    value={printName}
                    onChange={(e) => setPrintName(e.target.value)}
                    className="h-8 rounded border border-paper-border bg-paper-bg px-2.5 text-[12px] text-paper-ink outline-none focus:border-paper-accent"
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
                    }}
                    className="h-8 w-full rounded border border-paper-border bg-paper-bg px-2.5 font-display text-[12px] text-paper-ink outline-none focus:border-paper-accent"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedPrintId('custom');
                      setPrintWidthMm(printHeightMm);
                      setPrintHeightMm(printWidthMm);
                    }}
                    title="Поменять ширину и высоту местами"
                    className="flex h-8 w-7 items-center justify-center rounded border border-paper-border bg-paper-bg text-paper-muted hover:bg-paper-hover hover:text-paper-ink"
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
                    }}
                    className="h-8 w-full rounded border border-paper-border bg-paper-bg px-2.5 font-display text-[12px] text-paper-ink outline-none focus:border-paper-accent"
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
                    className="h-8 w-full rounded border border-paper-border bg-paper-bg px-2.5 font-display text-[12px] text-paper-ink outline-none focus:border-paper-accent"
                  />
                  <NumberField
                    label="Охранная зона (мм)"
                    value={safeMarginMm}
                    min={0}
                    max={30}
                    step={0.5}
                    decimals={1}
                    onCommit={setSafeMarginMm}
                    className="h-8 w-full rounded border border-paper-border bg-paper-bg px-2.5 font-display text-[12px] text-paper-ink outline-none focus:border-paper-accent"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <NumberField
                    label="DPI (рекомендуется 300)"
                    value={printDpi}
                    min={150}
                    max={600}
                    onCommit={setPrintDpi}
                    className="h-8 w-full rounded border border-paper-border bg-paper-bg px-2.5 font-display text-[12px] text-paper-ink outline-none focus:border-paper-accent"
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
                <p className="text-[11px] leading-snug text-paper-muted">
                  Красная рамка вокруг листа — вылеты под обрез (запас 2–3 мм), синяя — безопасная зона для текста и логотипов.
                </p>
              </div>
            </div>

            <div className="flex items-center justify-between gap-3 border-t border-paper-border px-4 py-3">
              <button
                type="button"
                onClick={onOpenProject}
                className="flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded border border-paper-border bg-paper-bg px-3 text-[12px] text-paper-ink hover:bg-paper-hover"
              >
                <FolderOpen className="h-3.5 w-3.5 shrink-0 text-paper-muted" strokeWidth={1.75} />
                <span>Открыть макет…</span>
              </button>
              <button
                type="submit"
                className="h-8 shrink-0 whitespace-nowrap rounded bg-paper-accent px-4 text-[12px] font-medium text-white hover:bg-paper-accent-hover"
              >
                Создать печатный макет
              </button>
            </div>
          </form>
        )}

        {activeTab === 'practicum' && (
          <div key="practicum" className="animate-fade-in flex min-h-0 flex-1 flex-col">
            <div className="space-y-2 overflow-y-auto p-4">
              <p className="text-[12px] text-paper-muted">
                Встроенные учебные задания с автоматическим чек-листом слева и сборкой работы в один `.zip`-архив для преподавателя.
              </p>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {BUILTIN_TASKS.map((task) => (
                  <div
                    key={task.id}
                    className="flex flex-col justify-between gap-2.5 rounded border border-paper-border bg-paper-bg p-3"
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2 text-[10px] font-medium text-paper-accent">
                        <span className="truncate">{task.course || 'Практикум'}</span>
                        <span className="shrink-0 rounded bg-paper-panel px-1.5 py-0.5 text-paper-muted">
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
                    <button
                      type="button"
                      onClick={() => onOpenTask?.(task)}
                      className="h-7 w-full rounded bg-paper-accent px-2.5 text-[11px] font-medium text-white hover:bg-paper-accent-hover"
                    >
                      Начать задание
                    </button>
                  </div>
                ))}
              </div>
            </div>

            <div className="flex items-center justify-between gap-3 border-t border-paper-border px-4 py-3">
              <span className="text-[11px] text-paper-muted">
                Есть файл задания от преподавателя?
              </span>
              <button
                type="button"
                onClick={onOpenProject}
                className="flex h-8 shrink-0 items-center gap-1.5 rounded border border-paper-border bg-paper-bg px-3 text-[12px] text-paper-ink hover:bg-paper-hover"
              >
                <FolderOpen className="h-3.5 w-3.5 text-paper-muted" strokeWidth={1.75} />
                <span>Открыть .locus-task…</span>
              </button>
            </div>
          </div>
        )}

        {activeTab === 'demo' && (
          <div key="demo" className="animate-fade-in flex min-h-0 flex-1 flex-col">
            <div className="space-y-2.5 overflow-y-auto p-4">
              <p className="text-[12px] text-paper-muted">
                Готовые демонстрационные макеты: откройте за один клик, чтобы сразу показать сетку, проверку к печати, экспорт CMYK PDF или студенческий практикум.
              </p>
              {DEMO_ITEMS.map((item) => (
                <div
                  key={item.id}
                  className="flex flex-col justify-between gap-3 rounded border border-paper-border bg-paper-bg p-3.5 sm:flex-row sm:items-center"
                >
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
                          className="rounded border border-paper-border bg-paper-panel px-2 py-0.5 text-[10px] font-medium text-paper-ink"
                        >
                          {badge}
                        </span>
                      ))}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      if (item.kind === 'task') {
                        onOpenTask?.(item.task);
                      } else {
                        onOpenDemoScene?.(item.scene);
                      }
                    }}
                    className="flex h-8 shrink-0 items-center gap-1.5 rounded bg-paper-accent px-3.5 text-[12px] font-medium text-white hover:bg-paper-accent-hover"
                  >
                    <Play className="h-3.5 w-3.5" strokeWidth={1.75} />
                    <span>Открыть демо</span>
                  </button>
                </div>
              ))}
            </div>

            <div className="flex items-center justify-between gap-3 border-t border-paper-border px-4 py-3">
              <span className="text-[11px] text-paper-muted">
                Подходит для показа руководству колледжа за 3–5 минут
              </span>
              <button
                type="button"
                onClick={onOpenProject}
                className="flex h-8 shrink-0 items-center gap-1.5 rounded border border-paper-border bg-paper-bg px-3 text-[12px] text-paper-ink hover:bg-paper-hover"
              >
                <FolderOpen className="h-3.5 w-3.5 text-paper-muted" strokeWidth={1.75} />
                <span>Открыть свой файл…</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
