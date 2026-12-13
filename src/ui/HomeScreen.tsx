import { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  ArrowRight,
  BookOpen,
  FilePlus2,
  FolderOpen,
  GraduationCap,
  Home,
  LayoutGrid,
  Lock,
  Play,
  Printer,
  RotateCcw,
  Search,
  Settings,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {
  loadRecentProjects,
  removeRecentProject,
  subscribeRecentProjects,
  type RecentProjectItem,
} from '../core/recentProjects';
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
import type { LocusTask } from '../education/taskTypes';
import { IS_WEB_DEMO } from '../platform/io';
import type { TutorialTargetId } from '../tutorial/targets';
import { ColorField } from './controls';
import type { SettingsTabId } from './SettingsModal';
import { SettingsWorkspaceView } from './settings/SettingsWorkspaceView';
import { TutorialWorkspaceView } from './tutorial/TutorialWorkspaceView';

export type HomeSectionId =
  | 'home'
  | 'create'
  | 'templates'
  | 'practicum'
  | 'demo'
  | 'tutorial'
  | 'settings';

export interface HomeScreenProps {
  isOpen: boolean;
  initialSection?: HomeSectionId;
  initialSettingsTab?: SettingsTabId | null;
  section?: HomeSectionId;
  onSectionChange?: (section: HomeSectionId) => void;
  activeSettingsTab?: SettingsTabId;
  onSettingsTabChange?: (tab: SettingsTabId) => void;
  canReturnToCanvas: boolean;
  activeDocumentName: string;
  onReturnToCanvas: () => void;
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
  onOpenRecentProject: (item: RecentProjectItem) => void;
  onRestoreDraft?: (scene: Scene) => void;
  onOpenTutorial?: () => void;
  onStartLiveTutorialStep?: (targetId: TutorialTargetId | null, stepId: string) => void;
  onOpenTask?: (task: LocusTask) => void;
  onOpenDemoScene?: (scene: Scene) => void;
  onLockedFeature?: (featureName: string) => void;
}

const TACTILE_SECONDARY_BTN =
  'bg-ui-control border border-[var(--border-subtle)] text-paper-ink shadow-[var(--shadow-btn)] hover:bg-paper-hover hover:border-[var(--border-hover)] transition-all ui-press ui-focus-ring';

const TACTILE_CARD_INTERACTIVE =
  'bg-paper-panel border border-[var(--border-subtle)] shadow-[var(--shadow-card)] hover:bg-paper-hover/70 hover:border-[var(--border-hover)] transition-all ui-press ui-focus-ring';

const TACTILE_CARD_STATIC =
  'bg-paper-panel border border-[var(--border-subtle)] shadow-[var(--shadow-card)] hover:border-[var(--border-hover)] transition-colors';

function formatRelativeTime(timestamp: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
  if (diffSec < 60) return 'только что';
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins} мин назад`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours} ч назад`;
  const days = Math.floor(hours / 24);
  if (days === 1) return 'вчера';
  if (days < 7) return `${days} дн назад`;
  return new Date(timestamp).toLocaleDateString('ru-RU', {
    day: 'numeric',
    month: 'short',
  });
}

function formatPresetSubtitle(preset: DocumentPreset): string {
  if (preset.unit === 'mm') {
    const wMm = Math.round(pxToMm(preset.width, preset.dpi));
    const hMm = Math.round(pxToMm(preset.height, preset.dpi));
    return `${wMm}×${hMm} мм`;
  }
  return `${preset.width}×${preset.height}`;
}

function formatRecentBadge(format: RecentProjectItem['format']): {
  label: string;
  fg: string;
  border: string;
} {
  switch (format) {
    case 'ai':
      return {
        label: '.AI',
        fg: 'var(--badge-ai-fg)',
        border: 'var(--badge-ai-border)',
      };
    case 'fig':
      return {
        label: '.FIG',
        fg: 'var(--badge-fig-fg)',
        border: 'var(--badge-fig-border)',
      };
    case 'svg':
      return {
        label: '.SVG',
        fg: 'var(--badge-svg-fg)',
        border: 'var(--badge-svg-border)',
      };
    case 'task':
      return {
        label: 'ЗАДАНИЕ',
        fg: 'var(--badge-task-fg)',
        border: 'var(--badge-task-border)',
      };
    default:
      return {
        label: '.LOCUS',
        fg: 'var(--text-primary)',
        border: 'var(--border-subtle)',
      };
  }
}

function cleanPresetTitle(label: string): string {
  return label.replace(/\s*\([^)]*\)\s*/g, ' ').replace(/\s+/g, ' ').trim();
}

function PresetArtboardPreview({
  preset,
  compact = false,
}: {
  preset: DocumentPreset;
  compact?: boolean;
}) {
  const maxW = compact ? 52 : 76;
  const maxH = compact ? 42 : 56;
  const ratio = preset.width / Math.max(1, preset.height);
  let w = maxW;
  let h = w / ratio;
  if (h > maxH) {
    h = maxH;
    w = h * ratio;
  }
  w = Math.max(20, Math.round(w));
  h = Math.max(20, Math.round(h));
  const isPrint = preset.category === 'print';

  return (
    <div
      className={`relative flex w-full items-center justify-center overflow-hidden border-b border-[var(--border-subtle)] bg-[var(--bg-seg-track)] ${
        compact ? 'h-[68px]' : 'h-[88px]'
      }`}
    >
      {/* Paper / Artboard sheet */}
      <div
        style={{ width: w, height: h }}
        className={`relative rounded-[2.5px] shadow-[var(--shadow-artboard)] transition-transform duration-150 group-hover:scale-[1.04] ${
          isPrint
            ? 'bg-gradient-to-b from-[#ffffff] to-[#f1f0ec] ring-1 ring-rose-500/45 ring-offset-2 ring-offset-[var(--bg-seg-track)]'
            : 'bg-paper-panel ring-1 ring-[var(--border-hover)]'
        }`}
      >
        {/* Subtle fold lines for booklets / leaflets */}
        {preset.foldLines?.map((fold, idx) => {
          const offsetPx = mmToPx(fold.offsetMm, preset.dpi);
          const pct =
            fold.axis === 'x'
              ? (offsetPx / Math.max(1, preset.width)) * 100
              : (offsetPx / Math.max(1, preset.height)) * 100;
          if (pct <= 4 || pct >= 96) return null;
          return fold.axis === 'x' ? (
            <span
              key={`fx-${idx}`}
              style={{ left: `${pct}%` }}
              className="absolute inset-y-0 w-px border-l border-dashed border-amber-500/80"
            />
          ) : (
            <span
              key={`fy-${idx}`}
              style={{ top: `${pct}%` }}
              className="absolute inset-x-0 h-px border-t border-dashed border-amber-500/80"
            />
          );
        })}

        {/* Minimal layout hint bars inside digital artboard */}
        {!isPrint && (
          <div className="flex h-full flex-col justify-between p-1.5 opacity-45">
            <div className="h-[3px] w-3/5 rounded-full bg-paper-muted/70" />
            <div className="flex flex-col gap-1">
              <div className="h-[2px] w-4/5 rounded-full bg-paper-muted/45" />
              <div className="h-[2px] w-2/5 rounded-full bg-paper-muted/35" />
            </div>
          </div>
        )}
      </div>

      {/* Category / Color badge */}
      <span
        style={
          isPrint
            ? {
                color: 'var(--badge-print-fg)',
                borderColor: 'var(--badge-print-border)',
              }
            : undefined
        }
        className="absolute top-2 right-2 rounded border border-[var(--border-subtle)] bg-paper-panel/95 px-1.5 py-0.5 font-mono text-[10px] font-semibold leading-none text-paper-muted"
      >
        {isPrint ? 'CMYK' : 'RGB'}
      </span>
    </div>
  );
}

export function HomeScreen({
  isOpen,
  initialSection = 'home',
  initialSettingsTab = null,
  section: controlledSection,
  onSectionChange,
  activeSettingsTab,
  onSettingsTabChange,
  canReturnToCanvas,
  activeDocumentName,
  onReturnToCanvas,
  onCreateDocument,
  onOpenProject,
  onOpenRecentProject,
  onRestoreDraft,
  onStartLiveTutorialStep,
  onOpenTask,
  onOpenDemoScene,
  onLockedFeature,
}: HomeScreenProps) {
  const [localSection, setLocalSection] = useState<HomeSectionId>(initialSection);
  const section = controlledSection ?? localSection;
  const [templateFilter, setTemplateFilter] = useState<'all' | 'digital' | 'print'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [isRecordingShortcut, setIsRecordingShortcut] = useState(false);
  const [recentItems, setRecentItems] = useState<RecentProjectItem[]>([]);
  const [draft, setDraft] = useState<{ scene: Scene; savedAt: number } | null>(null);

  // Inline "Новый документ" builder state (replaces legacy StartModal)
  const [createMode, setCreateMode] = useState<'digital' | 'print'>('digital');
  const [docName, setDocName] = useState('Новый макет');
  const [docWidth, setDocWidth] = useState(1080);
  const [docHeight, setDocHeight] = useState(1080);
  const [docDpi, setDocDpi] = useState(72);
  const [docBackground, setDocBackground] = useState('#ffffff');
  const [docScreenCount, setDocScreenCount] = useState(1);
  const [docBleedMm, setDocBleedMm] = useState(3);
  const [docSafeMm, setDocSafeMm] = useState(5);
  const [docColorMode, setDocColorMode] = useState<'rgb' | 'cmyk'>('cmyk');
  const [docFoldLines, setDocFoldLines] = useState<FoldLine[] | undefined>(undefined);
  const [selectedPresetId, setSelectedPresetId] = useState<string>('square');

  const libraryState = useEducationLibraryStore();
  const managedTasks = useMemo(() => getManagedTasks(libraryState), [libraryState]);
  const managedDemos = useMemo(() => getManagedDemos(libraryState), [libraryState]);

  const changeSection = (next: HomeSectionId) => {
    setSearchQuery('');
    if (next !== 'settings') {
      setIsRecordingShortcut(false);
    }
    setLocalSection(next);
    onSectionChange?.(next);
  };

  useEffect(() => {
    if (!isOpen) {
      setIsRecordingShortcut(false);
      return;
    }
    if (controlledSection === undefined) {
      setLocalSection(initialSection);
    }
    setSearchQuery('');
    setRecentItems(loadRecentProjects());
    const unsubRecent = subscribeRecentProjects(() => {
      setRecentItems(loadRecentProjects());
    });
    let cancelled = false;
    void loadSceneDraft().then((loaded) => {
      if (!cancelled) setDraft(loaded);
    });
    return () => {
      cancelled = true;
      unsubRecent();
    };
  }, [isOpen, initialSection, controlledSection]);

  useEffect(() => {
    setSearchQuery('');
    if (section !== 'settings') {
      setIsRecordingShortcut(false);
    }
  }, [section]);

  const applyBuilderPreset = (preset: DocumentPreset) => {
    setSelectedPresetId(preset.id);
    setDocName(preset.label.split('(')[0].trim() || preset.label);
    setDocDpi(preset.dpi);
    setDocFoldLines(
      preset.foldLines ? preset.foldLines.map((f) => ({ ...f })) : undefined
    );
    if (preset.category === 'print') {
      setCreateMode('print');
      setDocWidth(Math.round(pxToMm(preset.width, preset.dpi)));
      setDocHeight(Math.round(pxToMm(preset.height, preset.dpi)));
      setDocBleedMm(preset.print?.bleedMm ?? 3);
      setDocSafeMm(preset.print?.safeMarginMm ?? 5);
      setDocColorMode(preset.print?.colorMode ?? 'cmyk');
    } else {
      setCreateMode('digital');
      setDocWidth(preset.width);
      setDocHeight(preset.height);
    }
  };

  const handleSubmitCustomDocument = () => {
    const safeDpi = Math.max(72, Math.min(600, Math.round(docDpi) || 72));
    const safeBg = /^#[0-9a-fA-F]{6}$/.test(docBackground) ? docBackground : '#ffffff';
    if (createMode === 'print') {
      const safeWMm = Math.min(2000, Math.max(10, Number(docWidth) || 210));
      const safeHMm = Math.min(2000, Math.max(10, Number(docHeight) || 297));
      const wPx = Math.max(32, Math.round(mmToPx(safeWMm, safeDpi)));
      const hPx = Math.max(32, Math.round(mmToPx(safeHMm, safeDpi)));
      onCreateDocument({
        name: docName.trim() || 'Печатный макет',
        width: wPx,
        height: hPx,
        dpi: safeDpi,
        background: safeBg,
        unit: 'mm',
        print: {
          bleedMm: Math.max(0, docBleedMm),
          safeMarginMm: Math.max(0, docSafeMm),
          colorMode: docColorMode,
        },
        ...(docFoldLines && docFoldLines.length > 0 ? { foldLines: docFoldLines } : {}),
      });
      return;
    }
    onCreateDocument({
      name: docName.trim() || 'Новый макет',
      width: Math.min(16000, Math.max(64, Math.round(docWidth) || 1080)),
      height: Math.min(16000, Math.max(64, Math.round(docHeight) || 1080)),
      dpi: safeDpi,
      background: safeBg,
      unit: 'px',
      screenCount: docScreenCount,
    });
  };

  useEffect(() => {
    if (!isOpen || !canReturnToCanvas || isRecordingShortcut) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (e.defaultPrevented) return;
        onReturnToCanvas();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, canReturnToCanvas, isRecordingShortcut, onReturnToCanvas]);

  const quickPresets = useMemo(() => {
    const preferredIds = ['a4_print', 'portrait_4_5', 'stories', 'presentation_16_9'];
    const resolved: DocumentPreset[] = [];
    for (const id of preferredIds) {
      const found = DOCUMENT_PRESETS.find((p) => p.id === id);
      if (found) resolved.push(found);
    }
    if (resolved.length < 4) {
      for (const p of DOCUMENT_PRESETS) {
        if (!resolved.some((r) => r.id === p.id)) {
          resolved.push(p);
          if (resolved.length >= 4) break;
        }
      }
    }
    return resolved;
  }, []);

  const filteredTemplates = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return DOCUMENT_PRESETS.filter((p) => {
      if (templateFilter !== 'all' && p.category !== templateFilter) return false;
      if (!q) return true;
      return (
        p.label.toLowerCase().includes(q) ||
        formatPresetSubtitle(p).toLowerCase().includes(q)
      );
    });
  }, [templateFilter, searchQuery]);

  const filteredRecent = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return recentItems;
    return recentItems.filter(
      (item) =>
        item.name.toLowerCase().includes(q) ||
        item.format.toLowerCase().includes(q)
    );
  }, [recentItems, searchQuery]);

  if (!isOpen) return null;

  const createFromPreset = (preset: DocumentPreset) => {
    onCreateDocument({
      name: preset.label,
      width: preset.width,
      height: preset.height,
      dpi: preset.dpi,
      background: '#ffffff',
      unit: preset.unit,
      print: preset.print,
      foldLines: preset.foldLines,
    });
  };

  return (
    <div
      data-testid="locus-home-screen"
      className="relative flex min-h-0 flex-1 overflow-hidden bg-[var(--bg-shell)] text-paper-ink"
    >
      {/* Left Navigation Sidebar */}
      <aside className="flex w-[216px] shrink-0 flex-col border-r border-[var(--border-subtle)] bg-[var(--bg-chrome)] p-3">
        <div className="flex flex-col gap-2">
          <button
            type="button"
            aria-current={section === 'create' ? 'page' : undefined}
            onClick={() => changeSection('create')}
            className="ui-cta ui-focus-ring flex h-9 w-full items-center justify-center gap-2 rounded-lg px-3 text-[12.5px] font-semibold"
          >
            <FilePlus2 className="h-3.5 w-3.5" strokeWidth={2.2} />
            Новый документ
          </button>
          <button
            type="button"
            onClick={onOpenProject}
            className={`flex h-9 w-full items-center justify-center gap-2 rounded-lg px-3 text-[12.5px] font-medium ${TACTILE_SECONDARY_BTN}`}
          >
            <FolderOpen className="h-3.5 w-3.5 text-paper-muted" strokeWidth={1.9} />
            Открыть файл…
          </button>
        </div>

        <div className="my-3.5 h-px bg-[var(--border-subtle)]" />

        <nav className="flex flex-col gap-1" aria-label="Разделы домашнего экрана">
          {(
            [
              { id: 'home', label: 'Главная', icon: Home, webLocked: false },
              { id: 'templates', label: 'Шаблоны', icon: LayoutGrid, webLocked: false },
              {
                id: 'practicum',
                label: 'Практикум',
                icon: GraduationCap,
                webLocked: IS_WEB_DEMO,
              },
              { id: 'demo', label: 'Демо-сцены', icon: Sparkles, webLocked: false },
            ] as const
          ).map(({ id, label, icon: Icon, webLocked }) => {
            const active = section === id;
            return (
              <button
                key={id}
                type="button"
                aria-current={active ? 'page' : undefined}
                title={webLocked ? 'Доступно в полной версии для ПК' : undefined}
                onClick={() => {
                  if (webLocked) {
                    onLockedFeature?.('Практикум и задания');
                    return;
                  }
                  changeSection(id);
                }}
                className={`ui-focus-ring flex h-8 w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-[12.5px] transition-colors ui-press ${
                  active
                    ? 'ui-seg-active font-semibold text-paper-ink'
                    : 'text-paper-muted hover:bg-paper-hover hover:text-paper-ink'
                }`}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" strokeWidth={1.85} />
                <span className="truncate">{label}</span>
                {webLocked && (
                  <Lock className="ml-auto h-3 w-3 shrink-0 text-paper-muted" strokeWidth={1.8} />
                )}
              </button>
            );
          })}
        </nav>

        <div className="flex-1" />

        <div className="my-3 h-px bg-[var(--border-subtle)]" />
        <div className="flex flex-col gap-1">
          <button
            type="button"
            aria-current={section === 'settings' ? 'page' : undefined}
            onClick={() => changeSection('settings')}
            className={`ui-focus-ring flex h-8 w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-[12.5px] transition-colors ui-press ${
              section === 'settings'
                ? 'ui-seg-active font-semibold text-paper-ink'
                : 'text-paper-muted hover:bg-paper-hover hover:text-paper-ink'
            }`}
          >
            <Settings className="h-3.5 w-3.5 shrink-0" strokeWidth={1.85} />
            <span>Настройки</span>
          </button>
          <button
            type="button"
            aria-current={section === 'tutorial' ? 'page' : undefined}
            onClick={() => changeSection('tutorial')}
            className={`ui-focus-ring flex h-8 w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-[12.5px] transition-colors ui-press ${
              section === 'tutorial'
                ? 'ui-seg-active font-semibold text-paper-ink'
                : 'text-paper-muted hover:bg-paper-hover hover:text-paper-ink'
            }`}
          >
            <BookOpen className="h-3.5 w-3.5 shrink-0" strokeWidth={1.85} />
            <span>Обучение</span>
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <main className="flex min-w-0 flex-1 flex-col overflow-y-auto px-6 py-6 lg:px-8">
        <div className="mx-auto flex w-full max-w-[1120px] flex-1 flex-col gap-6">
          {/* Header Row */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h1 className="text-[18px] font-semibold tracking-tight text-paper-ink">
                {section === 'home' && 'Начало работы'}
                {section === 'create' && 'Новый документ'}
                {section === 'templates' && 'Шаблоны документов'}
                {section === 'practicum' && 'Практикум'}
                {section === 'demo' && 'Демо-сцены'}
                {section === 'tutorial' && 'Обучение'}
                {section === 'settings' && 'Настройки Locus'}
              </h1>
              <p className="mt-0.5 text-[12px] text-paper-muted">
                {section === 'home' &&
                  'Выберите готовый формат, откройте недавний файл или перетащите проект в окно'}
                {section === 'create' &&
                  'Настройте размеры артборда, разрешение, цвет фона и параметры печати'}
                {section === 'templates' &&
                  'Готовые форматы для диджитала, соцсетей и типографской печати'}
                {section === 'practicum' &&
                  'Учебные задания с автопроверкой и критериями оценки'}
                {section === 'demo' &&
                  'Готовые сцены, чтобы посмотреть возможности векторного движка'}
                {section === 'tutorial' &&
                  'Интерактивное руководство и живая демонстрация инструментов на холсте'}
                {section === 'settings' &&
                  'Оформление, холст, производительность, горячие клавиши и ИИ-провайдеры'}
              </p>
            </div>

            <div className="flex items-center gap-2">
              {(section === 'home' || section === 'templates') && (
                <div className="ui-field flex h-8 w-[210px] items-center gap-2 rounded-lg px-2.5">
                  <Search className="h-3.5 w-3.5 shrink-0 text-paper-muted" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape' && searchQuery) {
                        e.preventDefault();
                        e.stopPropagation();
                        setSearchQuery('');
                      }
                    }}
                    placeholder={
                      section === 'templates' ? 'Поиск шаблонов…' : 'Поиск проектов…'
                    }
                    className="w-full bg-transparent text-[12px] text-paper-ink placeholder:text-paper-muted outline-none"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      aria-label="Очистить поиск"
                      onClick={() => setSearchQuery('')}
                      className="rounded text-paper-muted hover:text-paper-ink ui-focus-ring"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  )}
                </div>
              )}

              {canReturnToCanvas && (
                <button
                  type="button"
                  title="Вернуться к холсту (Esc)"
                  onClick={onReturnToCanvas}
                  className={`flex h-8 items-center gap-2 rounded-lg px-3 text-[12px] font-medium ${TACTILE_SECONDARY_BTN}`}
                >
                  <span className="max-w-[180px] truncate text-paper-muted">
                    {activeDocumentName}
                  </span>
                  <span className="h-3.5 w-px shrink-0 bg-[var(--border-hover)]" />
                  <span className="text-paper-ink">К холсту</span>
                  <ArrowRight className="h-3.5 w-3.5" strokeWidth={2} />
                </button>
              )}
            </div>
          </div>

          {/* Autosave Draft Recovery Banner */}
          {section === 'home' && draft && onRestoreDraft && (
            <div
              style={{ background: 'var(--draft-bg)' }}
              className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--draft-border)] px-4 py-3 shadow-[var(--inner-highlight)]"
            >
              <div className="flex items-center gap-3">
                <RotateCcw
                  className="h-4 w-4 shrink-0"
                  style={{ color: 'var(--draft-icon)' }}
                />
                <div>
                  <div className="text-[12.5px] font-semibold text-paper-ink">
                    Найден автосохранённый черновик «{draft.scene.name}»
                  </div>
                  <div className="text-[11px] text-paper-muted">
                    Сохранён {formatRelativeTime(draft.savedAt)}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => onRestoreDraft(draft.scene)}
                  className="ui-cta ui-focus-ring h-7 rounded-lg px-3 text-[11.5px] font-semibold"
                >
                  Восстановить
                </button>
                <button
                  type="button"
                  aria-label="Удалить черновик"
                  onClick={() => {
                    void clearSceneDraft();
                    setDraft(null);
                  }}
                  title="Удалить черновик"
                  className={`flex h-7 w-7 items-center justify-center rounded-lg ${TACTILE_SECONDARY_BTN}`}
                >
                  <X className="h-3.5 w-3.5 text-paper-muted" />
                </button>
              </div>
            </div>
          )}

          {/* SECTION: HOME */}
          {section === 'home' && (
            <>
              {/* Quick Start Presets */}
              <section>
                <div className="mb-2.5 flex items-baseline justify-between">
                  <h2 className="text-[12.5px] font-semibold text-paper-ink">
                    Быстрый старт
                  </h2>
                  <button
                    type="button"
                    onClick={() => changeSection('templates')}
                    className="rounded px-1 text-[11.5px] text-paper-muted transition-colors hover:text-paper-ink ui-focus-ring"
                  >
                    Все шаблоны →
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-5">
                  {quickPresets.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => createFromPreset(preset)}
                      className={`group flex flex-col overflow-hidden rounded-xl text-left ${TACTILE_CARD_INTERACTIVE}`}
                    >
                      <PresetArtboardPreview preset={preset} compact />
                      <div className="flex flex-col gap-0.5 px-3 py-2.5">
                        <div className="truncate text-[12px] font-semibold text-paper-ink">
                          {cleanPresetTitle(preset.label)}
                        </div>
                        <div className="font-mono text-[10.5px] text-paper-muted">
                          {formatPresetSubtitle(preset)}
                        </div>
                      </div>
                    </button>
                  ))}

                  <button
                    type="button"
                    onClick={() => changeSection('create')}
                    className={`group flex flex-col overflow-hidden rounded-xl text-left ${TACTILE_CARD_INTERACTIVE}`}
                  >
                    <div className="flex h-[68px] w-full items-center justify-center border-b border-[var(--border-subtle)] bg-[var(--bg-seg-track)]">
                      <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-dashed border-[var(--border-hover)] bg-paper-panel/75 text-paper-muted transition-colors group-hover:border-[var(--border-active)] group-hover:text-paper-ink">
                        <SlidersHorizontal className="h-4 w-4" />
                      </div>
                    </div>
                    <div className="flex flex-col gap-0.5 px-3 py-2.5">
                      <div className="text-[12px] font-semibold text-paper-ink">
                        Свой размер
                      </div>
                      <div className="font-mono text-[10.5px] text-paper-muted">
                        Настроить…
                      </div>
                    </div>
                  </button>
                </div>
              </section>

              {/* Recent Projects */}
              <section className="flex-1">
                <div className="mb-2.5 flex items-baseline justify-between">
                  <h2 className="text-[12.5px] font-semibold text-paper-ink">
                    Недавние проекты
                  </h2>
                  {recentItems.length > 0 && (
                    <span className="text-[11px] text-paper-muted tabular-nums">
                      {recentItems.length} шт.
                    </span>
                  )}
                </div>

                {filteredRecent.length === 0 ? (
                  <div className="flex flex-col items-center justify-center gap-2.5 rounded-xl border border-dashed border-[var(--border-hover)] bg-paper-panel/60 px-6 py-10 text-center">
                    <FolderOpen className="h-6 w-6 text-paper-muted" strokeWidth={1.6} />
                    <div className="text-[12.5px] font-medium text-paper-ink">
                      {searchQuery
                        ? 'Ничего не найдено по запросу'
                        : 'Здесь появятся ваши недавние файлы'}
                    </div>
                    <p className="max-w-[380px] text-[11.5px] text-paper-muted">
                      {searchQuery
                        ? 'Попробуйте другое название или очистите строку поиска.'
                        : IS_WEB_DEMO
                          ? 'Откройте .locus или .svg — или просто перетащите файл прямо в окно.'
                          : 'Откройте .locus, .ai, .fig или .svg — или просто перетащите файл прямо в окно.'}
                    </p>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    {filteredRecent.map((item) => {
                      const badge = formatRecentBadge(item.format);
                      const ratio = item.width / Math.max(1, item.height);
                      const previewW =
                        ratio >= 1 ? 92 : Math.max(40, Math.round(70 * ratio));
                      const previewH =
                        ratio >= 1 ? Math.max(40, Math.round(92 / ratio)) : 70;

                      return (
                        <div
                          key={item.id}
                          className={`group relative flex flex-col overflow-hidden rounded-xl ${TACTILE_CARD_STATIC}`}
                        >
                          <button
                            type="button"
                            onClick={() => onOpenRecentProject(item)}
                            className="ui-focus-ring flex flex-1 flex-col rounded-xl text-left"
                          >
                            <div className="relative flex h-[112px] w-full items-center justify-center border-b border-[var(--border-subtle)] bg-[var(--bg-seg-track)] p-3">
                              <span
                                style={{
                                  color: badge.fg,
                                  borderColor: badge.border,
                                }}
                                className="absolute top-2 right-2 z-10 rounded border bg-paper-panel/95 px-1.5 py-0.5 font-mono text-[10px] font-semibold leading-none"
                              >
                                {badge.label}
                              </span>
                              {item.thumbnail ? (
                                <img
                                  src={item.thumbnail}
                                  alt={item.name}
                                  className="max-h-[86px] max-w-[180px] rounded-[3px] border border-[var(--border-subtle)] object-contain shadow-[var(--shadow-artboard)] transition-transform duration-150 group-hover:scale-[1.03]"
                                />
                              ) : (
                                <div
                                  style={{
                                    width: previewW,
                                    height: previewH,
                                    backgroundColor: item.background || '#ffffff',
                                  }}
                                  className="rounded-[3px] border border-[var(--border-subtle)] shadow-[var(--shadow-artboard)] transition-transform duration-150 group-hover:scale-[1.03]"
                                />
                              )}
                            </div>
                            <div className="flex flex-col gap-0.5 px-3 py-2.5">
                              <div className="truncate text-[12.5px] font-semibold text-paper-ink">
                                {item.name}
                              </div>
                              <div className="flex items-center justify-between gap-2 text-[11px] text-paper-muted">
                                <span className="truncate font-mono">
                                  {item.width}×{item.height}
                                  {item.colorMode === 'cmyk' ? ' · CMYK' : ''}
                                </span>
                                <span className="shrink-0">
                                  {formatRelativeTime(item.openedAt)}
                                </span>
                              </div>
                            </div>
                          </button>

                          <button
                            type="button"
                            aria-label="Убрать из недавних"
                            title="Убрать из недавних"
                            onClick={(e) => {
                              e.stopPropagation();
                              setRecentItems(removeRecentProject(item.id));
                            }}
                            className="ui-focus-ring absolute top-2 left-2 z-10 flex h-6 w-6 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-paper-panel/90 text-paper-muted opacity-0 transition-opacity hover:border-[var(--border-hover)] hover:bg-paper-hover hover:text-paper-danger group-hover:opacity-100 focus-visible:opacity-100"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            </>
          )}

          {/* SECTION: CREATE DOCUMENT (Inline builder) */}
          {section === 'create' && (
            <section className="grid grid-cols-1 gap-5 lg:grid-cols-[1.15fr_1fr]">
              {/* Left: Presets list */}
              <div className="flex flex-col gap-3">
                <div className="ui-seg-track inline-flex self-start rounded-lg p-0.5">
                  <button
                    type="button"
                    onClick={() => {
                      setCreateMode('digital');
                      setDocFoldLines(undefined);
                      const first = DOCUMENT_PRESETS.find((p) => p.category === 'digital');
                      if (first) applyBuilderPreset(first);
                    }}
                    className={`ui-focus-ring h-7 rounded-md px-3 text-[12px] transition-colors ${
                      createMode === 'digital'
                        ? 'ui-seg-active font-semibold text-paper-ink'
                        : 'text-paper-muted hover:text-paper-ink'
                    }`}
                  >
                    Диджитал (px)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setCreateMode('print');
                      const first = DOCUMENT_PRESETS.find((p) => p.category === 'print');
                      if (first) applyBuilderPreset(first);
                    }}
                    className={`ui-focus-ring flex h-7 items-center gap-1.5 rounded-md px-3 text-[12px] transition-colors ${
                      createMode === 'print'
                        ? 'ui-seg-active font-semibold text-paper-ink'
                        : 'text-paper-muted hover:text-paper-ink'
                    }`}
                  >
                    <Printer className="h-3.5 w-3.5" />
                    Полиграфия (мм)
                  </button>
                </div>

                <div className="grid max-h-[420px] grid-cols-1 gap-2 overflow-y-auto pr-1 sm:grid-cols-2">
                  {DOCUMENT_PRESETS.filter((p) => p.category === createMode).map((preset) => {
                    const active = selectedPresetId === preset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => applyBuilderPreset(preset)}
                        className={`ui-focus-ring flex items-center justify-between gap-2 rounded-xl px-3 py-2.5 text-left transition-all ui-press ${
                          active
                            ? 'ui-card-active border border-[var(--border-active)]'
                            : 'border border-[var(--border-subtle)] bg-paper-panel hover:border-[var(--border-hover)] hover:bg-paper-hover/70'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="truncate text-[12px] font-semibold text-paper-ink">
                            {cleanPresetTitle(preset.label)}
                          </div>
                          <div className="mt-0.5 font-mono text-[10.5px] text-paper-muted">
                            {formatPresetSubtitle(preset)} · {preset.dpi} DPI
                          </div>
                        </div>
                        <span
                          style={{
                            width: Math.max(
                              12,
                              Math.round(
                                preset.width >= preset.height
                                  ? 24
                                  : (24 * preset.width) / Math.max(1, preset.height)
                              )
                            ),
                            height: Math.max(
                              12,
                              Math.round(
                                preset.width >= preset.height
                                  ? (24 * preset.height) / Math.max(1, preset.width)
                                  : 24
                              )
                            ),
                          }}
                          className={`shrink-0 rounded-[2px] border ${
                            active
                              ? 'border-[var(--border-active)] bg-paper-hover'
                              : 'border-[var(--border-hover)] bg-ui-control'
                          }`}
                        />
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Right: Live Preview + Custom Artboard Parameters */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  handleSubmitCustomDocument();
                }}
                className="flex flex-col gap-3.5 rounded-xl border border-[var(--border-subtle)] bg-paper-panel p-4 ui-surface-shadow"
              >
                {/* Live proportional artboard preview */}
                {(() => {
                  const safeW = Math.max(10, docWidth || 100);
                  const safeH = Math.max(10, docHeight || 100);
                  const ratio = safeW / safeH;
                  let pw = 96;
                  let ph = pw / ratio;
                  if (ph > 64) {
                    ph = 64;
                    pw = ph * ratio;
                  }
                  pw = Math.max(22, Math.round(pw));
                  ph = Math.max(22, Math.round(ph));
                  return (
                    <div className="relative flex h-[92px] items-center justify-center overflow-hidden rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-seg-track)]">
                      <div
                        style={{
                          width: pw,
                          height: ph,
                          backgroundColor: docBackground || '#ffffff',
                        }}
                        className={`rounded-[2.5px] shadow-[var(--shadow-artboard)] transition-all duration-150 ${
                          createMode === 'print' && docBleedMm > 0
                            ? 'ring-1 ring-rose-500/60 ring-offset-2 ring-offset-[var(--bg-seg-track)]'
                            : 'ring-1 ring-[var(--border-hover)]'
                        }`}
                      />
                      <span className="absolute right-2.5 bottom-2 font-mono text-[10px] text-paper-muted">
                        {safeW}×{safeH} {createMode === 'print' ? 'мм' : 'px'} · {docDpi} DPI
                      </span>
                    </div>
                  );
                })()}

                <div className="text-[11px] font-semibold tracking-wider text-paper-muted uppercase">
                  Параметры артборда
                </div>

                <label className="flex flex-col gap-1">
                  <span className="text-[11.5px] text-paper-muted">Название</span>
                  <input
                    type="text"
                    value={docName}
                    onChange={(e) => setDocName(e.target.value)}
                    className="ui-field h-8 rounded-lg px-2.5 text-[12.5px] text-paper-ink outline-none"
                  />
                </label>

                <div className="grid grid-cols-[1fr_auto_1fr] items-end gap-2">
                  <label className="flex flex-col gap-1">
                    <span className="text-[11.5px] text-paper-muted">Ширина</span>
                    <div className="ui-field flex h-8 items-center rounded-lg px-2.5">
                      <input
                        type="number"
                        min={10}
                        max={20000}
                        value={docWidth === 0 ? '' : docWidth}
                        onChange={(e) => {
                          setDocFoldLines(undefined);
                          setDocWidth(Number(e.target.value) || 0);
                        }}
                        onBlur={() => {
                          if (!docWidth || docWidth < 10) {
                            setDocWidth(createMode === 'print' ? 210 : 1080);
                          }
                        }}
                        className="w-full bg-transparent font-mono text-[12.5px] text-paper-ink outline-none"
                      />
                      <span className="ml-1 shrink-0 font-mono text-[10.5px] text-paper-muted">
                        {createMode === 'print' ? 'мм' : 'px'}
                      </span>
                    </div>
                  </label>
                  <button
                    type="button"
                    aria-label="Поменять ширину и высоту"
                    title="Поменять ширину и высоту"
                    onClick={() => {
                      const w = docWidth;
                      setDocFoldLines(undefined);
                      setDocWidth(docHeight);
                      setDocHeight(w);
                    }}
                    className={`flex h-8 w-8 items-center justify-center rounded-lg ${TACTILE_SECONDARY_BTN}`}
                  >
                    <ArrowLeftRight className="h-3.5 w-3.5 text-paper-muted" />
                  </button>
                  <label className="flex flex-col gap-1">
                    <span className="text-[11.5px] text-paper-muted">Высота</span>
                    <div className="ui-field flex h-8 items-center rounded-lg px-2.5">
                      <input
                        type="number"
                        min={10}
                        max={20000}
                        value={docHeight === 0 ? '' : docHeight}
                        onChange={(e) => {
                          setDocFoldLines(undefined);
                          setDocHeight(Number(e.target.value) || 0);
                        }}
                        onBlur={() => {
                          if (!docHeight || docHeight < 10) {
                            setDocHeight(createMode === 'print' ? 297 : 1080);
                          }
                        }}
                        className="w-full bg-transparent font-mono text-[12.5px] text-paper-ink outline-none"
                      />
                      <span className="ml-1 shrink-0 font-mono text-[10.5px] text-paper-muted">
                        {createMode === 'print' ? 'мм' : 'px'}
                      </span>
                    </div>
                  </label>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <label className="flex flex-col gap-1">
                    <span className="text-[11.5px] text-paper-muted">DPI</span>
                    <input
                      type="number"
                      min={72}
                      max={600}
                      value={docDpi}
                      onChange={(e) => setDocDpi(Number(e.target.value) || 72)}
                      className="ui-field h-8 rounded-lg px-2.5 font-mono text-[12.5px] text-paper-ink outline-none"
                    />
                  </label>
                  <div className="flex flex-col gap-1">
                    <span className="text-[11.5px] text-paper-muted">Фон</span>
                    <ColorField value={docBackground} onChange={setDocBackground} />
                  </div>
                </div>

                {createMode === 'digital' ? (
                  <div className="flex flex-col gap-1.5">
                    <span className="text-[11.5px] text-paper-muted">Количество экранов</span>
                    <div className="ui-seg-track grid grid-cols-4 rounded-lg p-0.5">
                      {[1, 2, 3, 4].map((count) => (
                        <button
                          key={count}
                          type="button"
                          onClick={() => setDocScreenCount(count)}
                          className={`ui-focus-ring h-7 rounded-md font-mono text-[12px] transition-colors ${
                            docScreenCount === count
                              ? 'ui-seg-active font-semibold text-paper-ink'
                              : 'text-paper-muted hover:text-paper-ink'
                          }`}
                        >
                          {count}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : (
                  <div className="grid grid-cols-3 gap-2">
                    <label className="flex flex-col gap-1">
                      <span className="text-[11px] text-paper-muted">Вылеты (мм)</span>
                      <input
                        type="number"
                        min={0}
                        max={30}
                        value={docBleedMm}
                        onChange={(e) => setDocBleedMm(Number(e.target.value) || 0)}
                        className="ui-field h-8 rounded-lg px-2 font-mono text-[12px] text-paper-ink outline-none"
                      />
                    </label>
                    <label className="flex flex-col gap-1">
                      <span className="text-[11px] text-paper-muted">Отступ (мм)</span>
                      <input
                        type="number"
                        min={0}
                        max={50}
                        value={docSafeMm}
                        onChange={(e) => setDocSafeMm(Number(e.target.value) || 0)}
                        className="ui-field h-8 rounded-lg px-2 font-mono text-[12px] text-paper-ink outline-none"
                      />
                    </label>
                    <div className="flex flex-col gap-1">
                      <span className="text-[11px] text-paper-muted">Цвет</span>
                      <div className="ui-seg-track grid h-8 grid-cols-2 rounded-lg p-0.5">
                        {(['cmyk', 'rgb'] as const).map((m) => (
                          <button
                            key={m}
                            type="button"
                            onClick={() => setDocColorMode(m)}
                            className={`ui-focus-ring rounded-md text-[10.5px] uppercase transition-colors ${
                              docColorMode === m
                                ? 'ui-seg-active font-semibold text-paper-ink'
                                : 'text-paper-muted hover:text-paper-ink'
                            }`}
                          >
                            {m}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                )}

                <div className="mt-auto pt-2">
                  <button
                    type="submit"
                    className="ui-cta ui-focus-ring flex h-9 w-full items-center justify-center gap-2 rounded-lg px-4 text-[12.5px] font-semibold"
                  >
                    <FilePlus2 className="h-3.5 w-3.5" strokeWidth={2.2} />
                    Создать документ
                  </button>
                </div>
              </form>
            </section>
          )}

          {/* SECTION: TEMPLATES */}
          {section === 'templates' && (
            <section className="flex flex-col gap-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="ui-seg-track inline-flex rounded-lg p-0.5">
                  {(
                    [
                      { id: 'all', label: 'Все' },
                      { id: 'digital', label: 'Диджитал' },
                      { id: 'print', label: 'Печать' },
                    ] as const
                  ).map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setTemplateFilter(f.id)}
                      className={`ui-focus-ring h-7 rounded-md px-3 text-[12px] transition-colors ${
                        templateFilter === f.id
                          ? 'ui-seg-active font-semibold text-paper-ink'
                          : 'text-paper-muted hover:text-paper-ink'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setCreateMode(templateFilter === 'print' ? 'print' : 'digital');
                    changeSection('create');
                  }}
                  className={`flex h-8 items-center gap-1.5 rounded-lg px-3 text-[12px] font-medium ${TACTILE_SECONDARY_BTN}`}
                >
                  <SlidersHorizontal className="h-3.5 w-3.5 text-paper-muted" />
                  Точные настройки…
                </button>
              </div>

              {templateFilter === 'all' && !searchQuery.trim() ? (
                <div className="flex flex-col gap-6">
                  {(
                    [
                      {
                        title: 'Диджитал и экраны',
                        items: DOCUMENT_PRESETS.filter((p) => p.category === 'digital'),
                      },
                      {
                        title: 'Полиграфия и печать',
                        items: DOCUMENT_PRESETS.filter((p) => p.category === 'print'),
                      },
                    ] as const
                  ).map((group) => (
                    <div key={group.title} className="flex flex-col gap-2.5">
                      <div className="flex items-center justify-between">
                        <h3 className="text-[11.5px] font-semibold tracking-wide text-paper-muted uppercase">
                          {group.title}
                        </h3>
                        <span className="font-mono text-[10.5px] text-paper-muted tabular-nums">
                          {group.items.length}
                        </span>
                      </div>
                      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
                        {group.items.map((preset) => (
                          <button
                            key={preset.id}
                            type="button"
                            onClick={() => createFromPreset(preset)}
                            className={`group flex flex-col overflow-hidden rounded-xl text-left ${TACTILE_CARD_INTERACTIVE}`}
                          >
                            <PresetArtboardPreview preset={preset} />
                            <div className="flex flex-col gap-0.5 px-3 py-2.5">
                              <div className="truncate text-[12.5px] font-semibold text-paper-ink">
                                {cleanPresetTitle(preset.label)}
                              </div>
                              <div className="font-mono text-[10.5px] text-paper-muted">
                                {formatPresetSubtitle(preset)} · {preset.dpi} DPI
                              </div>
                            </div>
                          </button>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              ) : filteredTemplates.length === 0 ? (
                <div className="flex flex-col items-center justify-center gap-2.5 rounded-xl border border-dashed border-[var(--border-hover)] bg-paper-panel/60 px-6 py-10 text-center">
                  <Search className="h-5 w-5 text-paper-muted" strokeWidth={1.7} />
                  <div className="text-[12.5px] font-medium text-paper-ink">
                    Шаблоны не найдены
                  </div>
                  <p className="max-w-[360px] text-[11.5px] text-paper-muted">
                    Попробуйте другой запрос или сбросьте поиск, чтобы увидеть все форматы.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery('');
                      setTemplateFilter('all');
                    }}
                    className={`mt-1 h-8 rounded-lg px-3 text-[12px] font-medium ${TACTILE_SECONDARY_BTN}`}
                  >
                    Сбросить поиск
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
                  {filteredTemplates.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => createFromPreset(preset)}
                      className={`group flex flex-col overflow-hidden rounded-xl text-left ${TACTILE_CARD_INTERACTIVE}`}
                    >
                      <PresetArtboardPreview preset={preset} />
                      <div className="flex flex-col gap-0.5 px-3 py-2.5">
                        <div className="truncate text-[12.5px] font-semibold text-paper-ink">
                          {cleanPresetTitle(preset.label)}
                        </div>
                        <div className="font-mono text-[10.5px] text-paper-muted">
                          {formatPresetSubtitle(preset)} · {preset.dpi} DPI
                        </div>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </section>
          )}

          {/* SECTION: PRACTICUM */}
          {section === 'practicum' && (
            <section className="flex flex-col gap-3">
              <div className="flex items-center justify-between">
                <span className="text-[12px] text-paper-muted">
                  Доступно заданий: {managedTasks.length}
                </span>
              </div>

              {managedTasks.length === 0 ? (
                <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-[var(--border-hover)] bg-paper-panel/60 px-6 py-10 text-center">
                  <GraduationCap className="h-6 w-6 text-paper-muted" strokeWidth={1.6} />
                  <div className="text-[12.5px] font-medium text-paper-ink">
                    Учебных заданий пока нет
                  </div>
                  <p className="max-w-[360px] text-[11.5px] text-paper-muted">
                    Откройте файл .locus-task или создайте своё задание через меню «Файл».
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {managedTasks.map((task) => (
                    <div
                      key={task.id}
                      className={`flex flex-col justify-between gap-3 rounded-xl p-4 ${TACTILE_CARD_STATIC}`}
                    >
                      <div>
                        <div className="flex items-center justify-between gap-2">
                          <h3 className="text-[13px] font-semibold text-paper-ink">
                            {task.title}
                          </h3>
                          {task.course && (
                            <span className="rounded-md border border-[var(--border-subtle)] bg-ui-control px-2 py-0.5 text-[10px] font-medium text-paper-muted">
                              {task.course}
                            </span>
                          )}
                        </div>
                        <p className="mt-1 line-clamp-2 text-[11.5px] text-paper-muted">
                          {task.brief}
                        </p>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="font-mono text-[10.5px] text-paper-muted">
                          {task.criteria.length} критериев
                        </span>
                        <button
                          type="button"
                          onClick={() => onOpenTask?.(task)}
                          className={`flex h-7 items-center gap-1.5 rounded-lg px-3 text-[11.5px] font-semibold ${TACTILE_SECONDARY_BTN}`}
                        >
                          <Play className="h-3 w-3" />
                          Начать
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}

          {/* SECTION: DEMO SCENES */}
          {section === 'demo' && (
            <section>
              {managedDemos.length === 0 ? (
                <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-[var(--border-hover)] bg-paper-panel/60 px-6 py-10 text-center">
                  <Sparkles className="h-6 w-6 text-paper-muted" strokeWidth={1.6} />
                  <div className="text-[12.5px] font-medium text-paper-ink">
                    Демо-сцены не найдены
                  </div>
                  <p className="max-w-[360px] text-[11.5px] text-paper-muted">
                    Создайте новый документ или откройте свой макет с диска.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {managedDemos.map((demo) => (
                    <div
                      key={demo.id}
                      className={`flex flex-col justify-between gap-3 rounded-xl p-4 ${TACTILE_CARD_STATIC}`}
                    >
                      <div>
                        <h3 className="text-[13px] font-semibold text-paper-ink">
                          {demo.title}
                        </h3>
                        <p className="mt-1 text-[11.5px] text-paper-muted">
                          {demo.subtitle}
                        </p>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="font-mono text-[10.5px] text-paper-muted">
                          {demo.kind === 'scene'
                            ? `${demo.scene.width}×${demo.scene.height}`
                            : `${demo.task.criteria.length} критериев`}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            if (demo.kind === 'scene') {
                              onOpenDemoScene?.(demo.scene);
                            } else {
                              onOpenTask?.(demo.task);
                            }
                          }}
                          className={`flex h-7 items-center gap-1.5 rounded-lg px-3 text-[11.5px] font-semibold ${TACTILE_SECONDARY_BTN}`}
                        >
                          <Play className="h-3 w-3" />
                          {demo.kind === 'scene' ? 'Открыть сцену' : 'Начать'}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}

          {/* SECTION: TUTORIAL */}
          {section === 'tutorial' && (
            <TutorialWorkspaceView
              onLockedFeature={onLockedFeature}
              onStartLiveDemo={onStartLiveTutorialStep}
            />
          )}

          {/* SECTION: SETTINGS */}
          {section === 'settings' && (
            <SettingsWorkspaceView
              initialTab={initialSettingsTab}
              activeTab={activeSettingsTab}
              onTabChange={onSettingsTabChange}
              onRestoreDraft={onRestoreDraft}
              onLockedFeature={onLockedFeature}
              onRecordingChange={setIsRecordingShortcut}
            />
          )}
        </div>
      </main>
    </div>
  );
}
