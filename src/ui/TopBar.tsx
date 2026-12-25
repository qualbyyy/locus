import { memo, useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  ClipboardCheck,
  Copy,
  Download,
  FileArchive,
  FileImage,
  GraduationCap,
  Lock,
  Minus,
  Monitor,
  PanelLeft,
  PenTool,
  Plus,
  Printer,
  Redo2,
  RotateCcw,
  Settings,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Spline,
  Square,
  Undo2,
  X,
} from 'lucide-react';
import { useAiTaskStore } from '../ai/taskStore';
import { useEditorStore } from '../core/store';
import { APP_INFO } from '../core/appInfo';
import {
  UI_SCALE_DEFAULT,
  UI_SCALE_MAX,
  UI_SCALE_MIN,
  UI_SCALE_STEP,
  type PanelArrangement,
  type UiScale,
} from '../core/settings';
import { Slider } from './controls';
import { isTauri } from '../platform/io';
import {
  closeAppWindow,
  minimizeAppWindow,
  subscribeWindowMaximized,
  toggleMaximizeAppWindow,
} from '../platform/windowControls';
import { MenuBar, type MenuBarActions, type MenuBarState } from './MenuBar';
import { ExamTimerBadge } from './ExamTimerBadge';

export interface ActiveTaskSummary {
  title: string;
  passed: number;
  total: number;
  isPanelOpen: boolean;
}

export interface TopBarDocumentTab {
  id: string;
  name: string;
  isDirty: boolean;
  currentFilePath: string | null;
}

interface TopBarProps {
  documentName: string;
  isDirty: boolean;
  documentTabs?: TopBarDocumentTab[];
  activeTabId?: string;
  onSelectTab?: (tabId: string) => void;
  onCloseTab?: (tabId: string) => void;
  onNewTab?: () => void;
  zoomPercent?: number;
  canUndo: boolean;
  canRedo: boolean;
  menuState: MenuBarState;
  menuActions: MenuBarActions;
  onRenameDocument: (name: string) => void;
  onUndo: () => void;
  onRedo: () => void;
  onOpenCommandBar: () => void;
  onLockedFeature?: (featureName: string) => void;
  onRunPreflight?: () => void;
  activeTaskSummary?: ActiveTaskSummary | null;
  onToggleTaskPanel?: () => void;
  aiDisabled?: boolean;
  classroomMode?: boolean;
  courseLabel?: string | null;
  examDurationMinutes?: number | null;
  onExamTimeUp?: () => void;
  onOpenSubmitWork?: () => void;
  onFitArtboard: () => void;
  onExportDocument?: () => void;
  onOpenSettings: () => void;
  isHomeOpen?: boolean;
  isSettingsOpen?: boolean;
  panelArrangement?: PanelArrangement;
  onChangePanelArrangement?: (arrangement: PanelArrangement) => void;
  uiScale?: UiScale;
  onChangeUiScale?: (scale: UiScale) => void;
  showToolbar?: boolean;
  onToggleToolbar?: () => void;
  showLayers?: boolean;
  onToggleLayers?: () => void;
  showInspector?: boolean;
  onToggleInspector?: () => void;
  onResetLayout?: () => void;
  panelsCollapsed?: boolean;
  onTogglePanelsCollapse?: () => void;
}

const CAPSULE_CLS = 'flex h-8 items-center gap-1';

const ICON_BTN_CLS =
  'ui-press ui-focus-ring flex h-7 w-7 items-center justify-center rounded-lg text-paper-muted transition-colors hover:bg-ui-control hover:text-paper-ink disabled:opacity-35 disabled:hover:bg-transparent';

const ZoomPercentButton = memo(function ZoomPercentButton({
  overrideZoom,
  onFitArtboard,
}: {
  overrideZoom?: number;
  onFitArtboard: () => void;
}) {
  const storeZoom = useEditorStore((s) => s.zoomPercent);
  const zoom = overrideZoom ?? storeZoom;
  return (
    <button
      type="button"
      data-tour="topbar.zoom"
      onClick={onFitArtboard}
      title="Вписать артборд (Ctrl+0)"
      className="flex h-7 min-w-11 items-center justify-center rounded-lg px-2 font-display text-[12px] text-[var(--text-secondary)] tabular-nums transition-colors hover:bg-ui-control hover:text-paper-ink"
    >
      {zoom}%
    </button>
  );
});

export function TopBar({
  documentName,
  isDirty,
  documentTabs,
  activeTabId,
  onSelectTab,
  onCloseTab,
  onNewTab,
  zoomPercent,
  canUndo,
  canRedo,
  menuState,
  menuActions,
  onRenameDocument,
  onUndo,
  onRedo,
  onOpenCommandBar,
  onLockedFeature,
  onRunPreflight,
  activeTaskSummary,
  onToggleTaskPanel,
  aiDisabled = false,
  classroomMode = false,
  courseLabel = null,
  examDurationMinutes = null,
  onExamTimeUp,
  onOpenSubmitWork,
  onFitArtboard,
  onExportDocument,
  onOpenSettings,
  isHomeOpen = false,
  isSettingsOpen = false,
  panelArrangement = 'standard',
  onChangePanelArrangement,
  uiScale = 100,
  onChangeUiScale,
  showToolbar = true,
  onToggleToolbar,
  showLayers = true,
  onToggleLayers,
  showInspector = true,
  onToggleInspector,
  onResetLayout,
  panelsCollapsed = false,
  onTogglePanelsCollapse,
}: TopBarProps) {
  const aiRunning = useAiTaskStore((s) => s.status === 'running');
  const [editingTabId, setEditingTabId] = useState<string | null>(null);
  const [draftName, setDraftName] = useState(documentName);
  const [layoutMenuOpen, setLayoutMenuOpen] = useState(false);
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const [uiScalePreview, setUiScalePreview] = useState<number | null>(null);
  const [isMaximized, setIsMaximized] = useState(false);
  const nameInputRef = useRef<HTMLInputElement | null>(null);
  const layoutMenuRef = useRef<HTMLDivElement | null>(null);
  const exportMenuRef = useRef<HTMLDivElement | null>(null);
  const exportBtnRef = useRef<HTMLButtonElement | null>(null);
  const desktopWindow = isTauri();

  const resolvedTabs: TopBarDocumentTab[] =
    documentTabs && documentTabs.length > 0
      ? documentTabs
      : [{ id: activeTabId ?? 'single', name: documentName, isDirty, currentFilePath: null }];
  const resolvedActiveTabId = activeTabId ?? resolvedTabs[0].id;

  useEffect(() => {
    if (!desktopWindow) return;
    let active = true;
    let unlisten: (() => void) | undefined;
    void subscribeWindowMaximized((max) => {
      if (active) setIsMaximized(max);
    }).then((fn) => {
      if (active) {
        unlisten = fn;
      } else {
        fn();
      }
    });
    return () => {
      active = false;
      unlisten?.();
    };
  }, [desktopWindow]);

  useEffect(() => {
    if (!layoutMenuOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Tab') {
        setExportMenuOpen(false);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setLayoutMenuOpen(false);
      }
    };
    const handlePointerDown = (e: PointerEvent) => {
      if (layoutMenuRef.current && !layoutMenuRef.current.contains(e.target as Node)) {
        setLayoutMenuOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    window.addEventListener('pointerdown', handlePointerDown, true);
    return () => {
      window.removeEventListener('keydown', handleKeyDown, true);
      window.removeEventListener('pointerdown', handlePointerDown, true);
    };
  }, [layoutMenuOpen]);

  useEffect(() => {
    if (!exportMenuOpen) return;
    const container = exportMenuRef.current;
    const getItems = () =>
      container
        ? Array.from(
            container.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)')
          )
        : [];
    const frameId = requestAnimationFrame(() => {
      getItems()[0]?.focus();
    });
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Tab') {
        setExportMenuOpen(false);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setExportMenuOpen(false);
        exportBtnRef.current?.focus();
        return;
      }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Home' || e.key === 'End') {
        const items = getItems();
        if (items.length === 0) return;
        e.preventDefault();
        const activeIdx = items.indexOf(document.activeElement as HTMLButtonElement);
        let nextIdx = 0;
        if (e.key === 'Home') {
          nextIdx = 0;
        } else if (e.key === 'End') {
          nextIdx = items.length - 1;
        } else if (e.key === 'ArrowDown') {
          nextIdx = activeIdx >= 0 ? (activeIdx + 1) % items.length : 0;
        } else {
          nextIdx = activeIdx > 0 ? activeIdx - 1 : items.length - 1;
        }
        items[nextIdx]?.focus();
      }
    };
    const handlePointerDown = (e: PointerEvent) => {
      if (exportMenuRef.current && !exportMenuRef.current.contains(e.target as Node)) {
        setExportMenuOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    window.addEventListener('pointerdown', handlePointerDown, true);
    return () => {
      cancelAnimationFrame(frameId);
      window.removeEventListener('keydown', handleKeyDown, true);
      window.removeEventListener('pointerdown', handlePointerDown, true);
    };
  }, [exportMenuOpen]);

  useEffect(() => {
    setDraftName(documentName);
  }, [documentName]);

  useEffect(() => {
    setEditingTabId(null);
  }, [resolvedActiveTabId, isHomeOpen]);

  useEffect(() => {
    setUiScalePreview(null);
  }, [uiScale]);

  useEffect(() => {
    if (editingTabId) {
      nameInputRef.current?.select();
    }
  }, [editingTabId]);

  const commitName = () => {
    const trimmed = draftName.trim();
    if (trimmed) {
      onRenameDocument(trimmed);
    } else {
      setDraftName(documentName);
    }
    setEditingTabId(null);
  };

  const renderAttachedTabsStrip = () => (
    <div
      data-tour="topbar.document"
      className="flex h-full min-w-0 flex-1 items-end overflow-hidden"
    >
      <div
        role="tablist"
        aria-label="Открытые документы"
        onWheel={(e) => {
          const el = e.currentTarget;
          if (el.scrollWidth > el.clientWidth && Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
            e.preventDefault();
            el.scrollLeft += e.deltaY;
          }
        }}
        onKeyDown={(e) => {
          if (editingTabId || !onSelectTab || resolvedTabs.length < 2) return;
          if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
          const idx = resolvedTabs.findIndex((t) => t.id === resolvedActiveTabId);
          if (idx === -1) return;
          e.preventDefault();
          const nextIdx =
            e.key === 'ArrowRight'
              ? (idx + 1) % resolvedTabs.length
              : (idx - 1 + resolvedTabs.length) % resolvedTabs.length;
          onSelectTab(resolvedTabs[nextIdx].id);
        }}
        className="flex h-full min-w-0 max-w-full items-end gap-0.5 overflow-x-auto pt-[7px] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {resolvedTabs.map((tab, index) => {
          const isActive = !isHomeOpen && tab.id === resolvedActiveTabId;
          const isEditingThis = isActive && editingTabId === tab.id;
          const prevTab = index > 0 ? resolvedTabs[index - 1] : null;
          const prevIsActive = Boolean(prevTab && !isHomeOpen && prevTab.id === resolvedActiveTabId);
          const showLeftDivider = index > 0 && !isActive && !prevIsActive;

          const tooltipLines = [tab.name];
          if (tab.currentFilePath && tab.currentFilePath !== tab.name) {
            tooltipLines.push(tab.currentFilePath);
          }
          const hints: string[] = [];
          if (tab.isDirty) hints.push('не сохранено');
          if (isActive) hints.push('двойной клик — переименовать');
          if (onCloseTab) hints.push('средняя кнопка — закрыть');
          if (hints.length > 0) tooltipLines.push(hints.join(' · '));

          return (
            <div key={tab.id} className="flex h-full shrink-0 items-end">
              {showLeftDivider && (
                <span className="mb-[10px] mr-0.5 h-3.5 w-px shrink-0 bg-[var(--border-subtle)]" />
              )}
              <div
                role="tab"
                tabIndex={isActive ? 0 : -1}
                aria-selected={isActive}
                title={tooltipLines.join('\n')}
                onClick={() => {
                  if (!isActive) {
                    onSelectTab?.(tab.id);
                  }
                }}
                onDoubleClick={(e) => {
                  e.stopPropagation();
                  if (isActive) {
                    setDraftName(tab.name);
                    setEditingTabId(tab.id);
                  } else {
                    onSelectTab?.(tab.id);
                  }
                }}
                onAuxClick={(e) => {
                  if (e.button === 1 && onCloseTab) {
                    e.preventDefault();
                    e.stopPropagation();
                    onCloseTab(tab.id);
                  }
                }}
                className={`group relative flex h-[37px] min-w-[92px] max-w-[196px] cursor-pointer select-none items-center gap-1.5 rounded-t-[9px] border border-b-0 pl-2.5 pr-1.5 text-[12px] font-medium transition-colors ${
                  isActive
                    ? 'z-10 border-[var(--border-subtle)] bg-[var(--bg-chrome)] text-paper-ink after:pointer-events-none after:absolute after:inset-x-0 after:-bottom-[1px] after:h-[2px] after:bg-[var(--bg-chrome)]'
                    : 'border-transparent bg-transparent text-paper-muted hover:bg-ui-control/55 hover:text-paper-ink'
                }`}
              >
                {tab.isDirty && !isEditingThis && (
                  <span
                    aria-label="Несохранённые изменения"
                    className="h-1.5 w-1.5 shrink-0 rounded-full bg-paper-accent"
                  />
                )}

                {isEditingThis ? (
                  <input
                    ref={nameInputRef}
                    type="text"
                    value={draftName}
                    onClick={(e) => e.stopPropagation()}
                    onDoubleClick={(e) => e.stopPropagation()}
                    onChange={(e) => setDraftName(e.target.value)}
                    onBlur={commitName}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        commitName();
                      } else if (e.key === 'Escape') {
                        setDraftName(tab.name);
                        setEditingTabId(null);
                      }
                    }}
                    className="h-6 min-w-0 flex-1 rounded-md border border-paper-accent bg-ui-control px-1.5 text-[12px] font-medium text-paper-ink outline-none"
                  />
                ) : (
                  <span className="min-w-0 flex-1 truncate pb-[1px] text-left leading-none">
                    {tab.name}
                  </span>
                )}

                {onCloseTab && !isEditingThis && (
                  <button
                    type="button"
                    aria-label={`Закрыть вкладку ${tab.name}`}
                    title="Закрыть вкладку (Ctrl+W, средняя кнопка)"
                    onClick={(e) => {
                      e.stopPropagation();
                      onCloseTab(tab.id);
                    }}
                    className="flex h-5 w-5 shrink-0 items-center justify-center rounded-[5px] text-paper-muted transition-colors hover:bg-ui-control hover:text-paper-ink"
                  >
                    <X
                      className={`h-3 w-3 transition-opacity ${
                        isActive
                          ? 'opacity-55 group-hover:opacity-100'
                          : 'opacity-0 group-hover:opacity-85'
                      }`}
                      strokeWidth={2}
                    />
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {onNewTab && (
        <button
          type="button"
          aria-label="Новая вкладка"
          title="Новая вкладка (Ctrl+T)"
          onClick={onNewTab}
          className="mb-[5.5px] ml-1 flex h-[26px] w-[26px] shrink-0 items-center justify-center rounded-[7px] text-paper-muted transition-colors hover:bg-ui-control hover:text-paper-ink"
        >
          <Plus className="h-3.5 w-3.5" strokeWidth={2} />
        </button>
      )}

      <div
        data-tauri-drag-region={desktopWindow ? true : undefined}
        onDoubleClick={() => {
          if (desktopWindow) void toggleMaximizeAppWindow();
        }}
        className="min-w-3 flex-1 self-stretch"
      />
    </div>
  );

  if (isHomeOpen) {
    return (
      <header className="flex h-[44px] shrink-0 items-center gap-1.5 border-b border-[var(--border-subtle)] bg-[var(--bg-shell)] px-2">
        <div className="flex h-full shrink-0 items-center gap-1">
          <MenuBar state={menuState} actions={menuActions} compact />
          <span className="mx-0.5 h-4 w-px shrink-0 bg-[var(--border-subtle)]" />
        </div>

        {renderAttachedTabsStrip()}

        <div className="flex h-full shrink-0 items-center gap-1">
          <button
            type="button"
            data-tour="topbar.settings"
            aria-label="Настройки"
            aria-pressed={isSettingsOpen}
            onClick={onOpenSettings}
            title="Настройки (Ctrl+,)"
            className={`ui-press ui-focus-ring flex h-7 w-7 items-center justify-center rounded-lg transition-colors ${
              isSettingsOpen
                ? 'ui-seg-active text-paper-ink'
                : 'text-paper-muted hover:bg-ui-control hover:text-paper-ink'
            }`}
          >
            <Settings className="h-4 w-4" strokeWidth={1.75} />
          </button>

          {desktopWindow && (
            <>
              <span className="mx-0.5 h-4 w-px bg-[var(--border-subtle)]" />
              <div className="flex items-center gap-0.5">
                <button
                  type="button"
                  aria-label="Свернуть окно"
                  title="Свернуть"
                  onClick={() => void minimizeAppWindow()}
                  className={ICON_BTN_CLS}
                >
                  <Minus className="h-3.5 w-3.5" strokeWidth={1.75} />
                </button>
                <button
                  type="button"
                  aria-label={isMaximized ? 'Восстановить окно' : 'Развернуть окно'}
                  title={isMaximized ? 'Восстановить' : 'Развернуть'}
                  onClick={() => {
                    void toggleMaximizeAppWindow().then(setIsMaximized);
                  }}
                  className={ICON_BTN_CLS}
                >
                  {isMaximized ? (
                    <Copy className="h-3 w-3" strokeWidth={1.75} />
                  ) : (
                    <Square className="h-3 w-3" strokeWidth={1.75} />
                  )}
                </button>
                <button
                  type="button"
                  aria-label="Закрыть окно"
                  title="Закрыть"
                  onClick={() => void closeAppWindow()}
                  className="flex h-7 w-7 items-center justify-center rounded-lg text-paper-muted transition-colors hover:bg-paper-danger/20 hover:text-paper-danger"
                >
                  <X className="h-3.5 w-3.5" strokeWidth={1.75} />
                </button>
              </div>
            </>
          )}
        </div>
      </header>
    );
  }

  return (
    <header className="flex h-[44px] shrink-0 items-center gap-1.5 border-b border-[var(--border-subtle)] bg-[var(--bg-shell)] px-2">
      {/* Left: Locus Menu + Undo/Redo */}
      <div className="flex h-full shrink-0 items-center gap-1">
        <MenuBar state={menuState} actions={menuActions} compact />

        <span className="mx-0.5 h-4 w-px shrink-0 bg-[var(--border-subtle)]" />

        <div className="flex shrink-0 items-center gap-0.5">
          <button
            type="button"
            data-tour="topbar.undo"
            onClick={onUndo}
            disabled={!canUndo}
            title="Отменить (Ctrl+Z)"
            className={ICON_BTN_CLS}
          >
            <Undo2 className="h-3.5 w-3.5" strokeWidth={1.75} />
          </button>
          <button
            type="button"
            data-tour="topbar.redo"
            onClick={onRedo}
            disabled={!canRedo}
            title="Повторить (Ctrl+Shift+Z)"
            className={ICON_BTN_CLS}
          >
            <Redo2 className="h-3.5 w-3.5" strokeWidth={1.75} />
          </button>
        </div>

        <span className="mx-0.5 h-4 w-px shrink-0 bg-[var(--border-subtle)]" />
      </div>

      {/* Attached Document Tabs (Variant B) + Window Drag Region */}
      {renderAttachedTabsStrip()}

      {/* Right: Task, Preflight, AI, Zoom, Layout, Export CTA, Settings, Window Controls */}
      <div className="flex h-full shrink-0 items-center justify-end">
        <div className={CAPSULE_CLS}>
        {classroomMode && (
          <span
            title={courseLabel ? `${courseLabel} — учебный режим (без ИИ)` : 'Включён учебный режим (без ИИ)'}
            className="hidden h-7 max-w-[180px] items-center gap-1 rounded-lg bg-ui-control px-2 text-[11px] font-medium text-paper-muted xl:flex"
          >
            <GraduationCap className="h-3.5 w-3.5 shrink-0 text-paper-accent" strokeWidth={1.75} />
            <span className="truncate">{courseLabel || 'Учебный режим'}</span>
          </span>
        )}

        {examDurationMinutes && examDurationMinutes > 0 && (
          <ExamTimerBadge
            durationMinutes={examDurationMinutes}
            onTimeUp={onExamTimeUp}
            onOpenSubmit={onOpenSubmitWork}
          />
        )}

        {activeTaskSummary && onToggleTaskPanel && (
          <button
            type="button"
            onClick={onToggleTaskPanel}
            title={`Задание: ${activeTaskSummary.title}`}
            className={`flex h-7 items-center gap-1.5 rounded-lg px-2 text-[12px] font-medium transition-colors ${
              activeTaskSummary.isPanelOpen
                ? 'ui-seg-active'
                : 'bg-ui-control text-paper-ink hover:bg-paper-hover'
            }`}
          >
            <ClipboardCheck className="h-3.5 w-3.5" strokeWidth={1.75} />
            <span className="whitespace-nowrap tabular-nums">
              {activeTaskSummary.passed}/{activeTaskSummary.total}
            </span>
          </button>
        )}

        {onRunPreflight && (
          <button
            type="button"
            data-tour="topbar.preflight"
            onClick={onRunPreflight}
            title="Проверка макета перед печатью (Preflight)"
            className="flex h-7 items-center gap-1.5 rounded-lg px-2 text-[12px] text-[var(--text-secondary)] transition-colors hover:bg-ui-control hover:text-paper-ink"
          >
            <ShieldCheck className="h-3.5 w-3.5" strokeWidth={1.75} />
            <span className="hidden whitespace-nowrap xl:inline">Проверка</span>
          </button>
        )}

        {!aiDisabled ? (
          <button
            type="button"
            data-tour="topbar.commandBar"
            onClick={onOpenCommandBar}
            title="Командная строка и ИИ (Ctrl+K)"
            className={`ui-press relative flex h-7 items-center gap-1.5 rounded-lg px-2 text-[12px] transition-colors hover:bg-ui-control hover:text-paper-ink ${
              aiRunning ? 'bg-ui-control text-paper-ink' : 'text-[var(--text-secondary)]'
            }`}
          >
            <Sparkles
              className={`h-3.5 w-3.5 ${aiRunning ? 'animate-ai-pulse text-paper-accent' : ''}`}
              strokeWidth={1.75}
            />
            <span className="hidden whitespace-nowrap lg:inline">
              {aiRunning ? 'ИИ работает' : 'ИИ'}
            </span>
            <kbd className="hidden rounded bg-ui-control px-1 py-0.2 font-display text-[10px] text-paper-muted xl:inline-block">
              Ctrl+K
            </kbd>
          </button>
        ) : (
          !desktopWindow &&
          onLockedFeature && (
            <button
              type="button"
              onClick={() => onLockedFeature('ИИ-ассистент')}
              title="ИИ-ассистент — недоступно в демо-версии"
              className="flex h-7 items-center gap-1.5 rounded-lg px-2 text-[12px] text-paper-muted transition-colors hover:bg-ui-control hover:text-paper-ink"
            >
              <Sparkles className="h-3.5 w-3.5" strokeWidth={1.75} />
              <span className="hidden whitespace-nowrap lg:inline">ИИ</span>
              <Lock className="h-3 w-3 text-paper-muted/80" strokeWidth={1.8} />
            </button>
          )
        )}

        <span className="h-4 w-px bg-[var(--border-subtle)]" />

        <ZoomPercentButton overrideZoom={zoomPercent} onFitArtboard={onFitArtboard} />

        {(onChangePanelArrangement || onChangeUiScale) && (
          <div ref={layoutMenuRef} className="relative">
            <button
              type="button"
              onClick={() => setLayoutMenuOpen((v) => !v)}
              title="Расстановка панелей и масштаб"
              aria-haspopup="true"
              aria-expanded={layoutMenuOpen}
              className={`${ICON_BTN_CLS} ${layoutMenuOpen ? 'bg-ui-control text-paper-ink' : ''}`}
            >
              <SlidersHorizontal className="h-3.5 w-3.5" strokeWidth={1.75} />
            </button>

            {layoutMenuOpen && (
              <div className="animate-menu-in absolute right-0 top-full z-50 mt-1.5 w-[276px] rounded-xl border border-paper-border bg-paper-panel p-2.5 text-[11px] text-paper-ink ui-surface-shadow">
                <div className="mb-2 flex items-center justify-between">
                  <span className="font-semibold text-paper-ink">
                    Вид и панели
                  </span>
                  {onResetLayout && (
                    <button
                      type="button"
                      onClick={() => {
                        onResetLayout();
                        setLayoutMenuOpen(false);
                      }}
                      title="Сбросить расстановку по умолчанию"
                      className="flex items-center gap-1 rounded-lg px-1.5 py-0.5 text-[10px] text-paper-muted hover:bg-ui-control hover:text-paper-ink"
                    >
                      <RotateCcw className="h-3 w-3" strokeWidth={1.75} />
                      <span>Сброс</span>
                    </button>
                  )}
                </div>

                <div className="space-y-2.5">
                  {onChangePanelArrangement && (
                    <div>
                      <div className="mb-1 text-[10px] font-medium uppercase tracking-wider text-paper-muted">
                        Сторона панелей
                      </div>
                      <div className="ui-seg-track grid grid-cols-2 items-stretch gap-1 rounded-lg p-0.5">
                        {([
                          { id: 'standard' as const, label: 'Классика' },
                          { id: 'swapped' as const, label: 'Зеркало' },
                        ]).map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => onChangePanelArrangement(opt.id)}
                            className={`rounded-md px-2 py-1 text-center transition-colors ${
                              panelArrangement === opt.id
                                ? 'ui-seg-active font-medium'
                                : 'text-paper-muted hover:text-paper-ink'
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {onChangeUiScale && (
                    <div>
                      <div className="mb-1 flex items-center justify-between text-[10px] font-medium uppercase tracking-wider text-paper-muted">
                        <span>Размер интерфейса</span>
                        <div className="flex items-center gap-2">
                          {uiScale !== 100 && (
                            <button
                              type="button"
                              onClick={() => onChangeUiScale(100)}
                              className="text-[10px] font-medium normal-case tracking-normal text-paper-ink underline-offset-2 hover:underline"
                            >
                              Сброс
                            </button>
                          )}
                          <span className="text-paper-ink tabular-nums">
                            {uiScalePreview ?? uiScale}%
                          </span>
                        </div>
                      </div>
                      <div className="rounded-lg bg-ui-control px-2.5 py-2">
                        <Slider
                          min={UI_SCALE_MIN}
                          max={UI_SCALE_MAX}
                          step={UI_SCALE_STEP}
                          size="md"
                          value={uiScale}
                          ariaLabel="Размер интерфейса"
                          formatValue={(v) => `${v}%`}
                          onPreviewChange={setUiScalePreview}
                          onChange={(val) => {
                            setUiScalePreview(null);
                            onChangeUiScale(val);
                          }}
                        />
                        <div className="mt-1 flex justify-between text-[9.5px] text-paper-muted tabular-nums">
                          <span>{UI_SCALE_MIN}%</span>
                          <span>{UI_SCALE_DEFAULT}%</span>
                          <span>{UI_SCALE_MAX}%</span>
                        </div>
                      </div>
                    </div>
                  )}

                  {(onToggleToolbar || onToggleLayers || onToggleInspector) && (
                    <div>
                      <div className="mb-1 text-[10px] font-medium uppercase tracking-wider text-paper-muted">
                        Видимость
                      </div>
                      <div className="grid grid-cols-3 gap-1">
                        {onToggleToolbar && (
                          <button
                            type="button"
                            onClick={onToggleToolbar}
                            className={`rounded-lg border py-1 text-center transition-colors ${
                              showToolbar
                                ? 'border-paper-accent/60 bg-paper-accent/12 text-paper-ink'
                                : 'border-ui-border-soft bg-ui-control/50 text-paper-muted'
                            }`}
                          >
                            Тулбар
                          </button>
                        )}
                        {onToggleLayers && (
                          <button
                            type="button"
                            onClick={onToggleLayers}
                            className={`rounded-lg border py-1 text-center transition-colors ${
                              showLayers
                                ? 'border-paper-accent/60 bg-paper-accent/12 text-paper-ink'
                                : 'border-ui-border-soft bg-ui-control/50 text-paper-muted'
                            }`}
                          >
                            Слои
                          </button>
                        )}
                        {onToggleInspector && (
                          <button
                            type="button"
                            onClick={onToggleInspector}
                            className={`rounded-lg border py-1 text-center transition-colors ${
                              showInspector
                                ? 'border-paper-accent/60 bg-paper-accent/12 text-paper-ink'
                                : 'border-ui-border-soft bg-ui-control/50 text-paper-muted'
                            }`}
                          >
                            Инспектор
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        )}

        {onTogglePanelsCollapse && (
          <button
            type="button"
            onClick={onTogglePanelsCollapse}
            title="Свернуть/развернуть панели"
            className={`${ICON_BTN_CLS} ${panelsCollapsed ? 'text-paper-accent' : ''}`}
          >
            <PanelLeft className="h-3.5 w-3.5" strokeWidth={1.75} />
          </button>
        )}

        <button
          type="button"
          data-tour="topbar.settings"
          onClick={onOpenSettings}
          title="Настройки (Ctrl+,)"
          className={ICON_BTN_CLS}
        >
          <Settings className="h-3.5 w-3.5" strokeWidth={1.75} />
        </button>

        {onExportDocument && (
          <div ref={exportMenuRef} className="relative ml-1 flex items-center">
            <button
              ref={exportBtnRef}
              type="button"
              data-tour="topbar.export"
              aria-haspopup="menu"
              aria-expanded={exportMenuOpen}
              onClick={() => {
                setLayoutMenuOpen(false);
                setExportMenuOpen((v) => !v);
              }}
              title="Экспорт макета (растр, пакетный .zip, вектор, PDF)"
              className="ui-cta ui-focus-ring flex h-7 items-center gap-1 rounded-lg pl-3 pr-2 text-[12px] font-semibold transition-opacity"
            >
              <span>Экспорт</span>
              <ChevronDown
                className={`h-3 w-3 opacity-85 transition-transform duration-150 ${exportMenuOpen ? 'rotate-180' : ''}`}
                strokeWidth={2}
              />
            </button>

            {exportMenuOpen && (
              <div
                role="menu"
                aria-label="Варианты экспорта"
                className="animate-fade-in ui-surface-shadow absolute right-0 top-[calc(100%+6px)] z-40 w-[264px] rounded-xl border border-[var(--border-subtle)] bg-paper-panel p-1.5 text-[12px]"
              >
                {menuState.hasSelection && (
                  <>
                    <div className="px-2.5 pb-1 pt-1 text-[10.5px] font-medium text-paper-muted">
                      Выделенное
                    </div>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setExportMenuOpen(false);
                        menuActions.onExportSelectionSvg();
                      }}
                      className="ui-focus-ring flex h-[30px] w-full items-center gap-2 rounded-lg px-2.5 text-left text-paper-ink transition-colors hover:bg-ui-control"
                    >
                      <Spline className="h-3.5 w-3.5 shrink-0 text-paper-muted" strokeWidth={1.75} />
                      <span className="flex-1 truncate">Выделенное в SVG…</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setExportMenuOpen(false);
                        menuActions.onExportSelectionRaster();
                      }}
                      className="ui-focus-ring flex h-[30px] w-full items-center gap-2 rounded-lg px-2.5 text-left text-paper-ink transition-colors hover:bg-ui-control"
                    >
                      <FileImage className="h-3.5 w-3.5 shrink-0 text-paper-muted" strokeWidth={1.75} />
                      <span className="flex-1 truncate">Выделенное в растр…</span>
                    </button>
                    <div className="my-1 h-px bg-[var(--border-subtle)]" />
                  </>
                )}

                <div className="px-2.5 pb-1 pt-1 text-[10.5px] font-medium text-paper-muted">
                  Изображение
                </div>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setExportMenuOpen(false);
                    menuActions.onQuickExportPng();
                  }}
                  className="ui-focus-ring flex h-[30px] w-full items-center gap-2 rounded-lg px-2.5 text-left text-paper-ink transition-colors hover:bg-ui-control"
                >
                  <FileImage className="h-3.5 w-3.5 shrink-0 text-paper-muted" strokeWidth={1.75} />
                  <span className="flex-1 truncate">Быстрый экспорт PNG</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setExportMenuOpen(false);
                    menuActions.onOpenRasterExport('png');
                  }}
                  className="ui-focus-ring flex h-[30px] w-full items-center gap-2 rounded-lg px-2.5 text-left text-paper-ink transition-colors hover:bg-ui-control"
                >
                  <Download className="h-3.5 w-3.5 shrink-0 text-paper-muted" strokeWidth={1.75} />
                  <span className="flex-1 truncate">PNG / JPG / WebP…</span>
                  <span className="text-[10px] text-paper-muted">Ctrl+Shift+E</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setExportMenuOpen(false);
                    menuActions.onOpenBatchExport?.();
                  }}
                  className="ui-focus-ring flex h-[30px] w-full items-center gap-2 rounded-lg px-2.5 text-left text-paper-ink transition-colors hover:bg-ui-control"
                >
                  <FileArchive className="h-3.5 w-3.5 shrink-0 text-paper-muted" strokeWidth={1.75} />
                  <span className="flex-1 truncate">Пакетный экспорт (.zip)…</span>
                </button>

                <div className="my-1 h-px bg-[var(--border-subtle)]" />

                <div className="px-2.5 pb-1 pt-0.5 text-[10.5px] font-medium text-paper-muted">
                  Вектор и печать
                </div>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setExportMenuOpen(false);
                    if (menuActions.onOpenSaveAs) {
                      menuActions.onOpenSaveAs('svg');
                    } else {
                      menuActions.onExportDocument('svg');
                    }
                  }}
                  className="ui-focus-ring flex h-[30px] w-full items-center gap-2 rounded-lg px-2.5 text-left text-paper-ink transition-colors hover:bg-ui-control"
                >
                  <Spline className="h-3.5 w-3.5 shrink-0 text-paper-muted" strokeWidth={1.75} />
                  <span className="flex-1 truncate">Вектор SVG (.svg)…</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setExportMenuOpen(false);
                    if (desktopWindow) {
                      if (menuActions.onOpenSaveAs) {
                        menuActions.onOpenSaveAs('fig');
                      } else {
                        menuActions.onExportDocument('fig');
                      }
                    } else {
                      menuActions.onLockedFeature?.('Экспорт в Figma (.fig)');
                    }
                  }}
                  className="ui-focus-ring flex h-[30px] w-full items-center gap-2 rounded-lg px-2.5 text-left text-paper-ink transition-colors hover:bg-ui-control"
                >
                  <svg
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.75"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                    className="h-3.5 w-3.5 shrink-0 text-paper-muted"
                  >
                    <path d="M5 5.5A3.5 3.5 0 0 1 8.5 2H12v7H8.5A3.5 3.5 0 0 1 5 5.5Z" />
                    <path d="M12 2h3.5a3.5 3.5 0 1 1 0 7H12V2Z" />
                    <path d="M12 12.5a3.5 3.5 0 1 1 7 0 3.5 3.5 0 1 1-7 0Z" />
                    <path d="M5 19.5A3.5 3.5 0 0 1 8.5 16H12v3.5a3.5 3.5 0 1 1-7 0Z" />
                    <path d="M5 12.5A3.5 3.5 0 0 1 8.5 9H12v7H8.5A3.5 3.5 0 0 1 5 12.5Z" />
                  </svg>
                  <span className="flex-1 truncate">Figma (.fig)…</span>
                  {!desktopWindow && <Lock className="h-3 w-3 shrink-0 text-paper-muted" />}
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setExportMenuOpen(false);
                    if (desktopWindow) {
                      menuActions.onExportDocument('psd');
                    } else {
                      menuActions.onLockedFeature?.('Экспорт в Photoshop PSD');
                    }
                  }}
                  className="ui-focus-ring flex h-[30px] w-full items-center gap-2 rounded-lg px-2.5 text-left text-paper-ink transition-colors hover:bg-ui-control"
                >
                  <FileImage className="h-3.5 w-3.5 shrink-0 text-paper-muted" strokeWidth={1.75} />
                  <span className="flex-1 truncate">Photoshop PSD (.psd)</span>
                  {!desktopWindow && <Lock className="h-3 w-3 shrink-0 text-paper-muted" />}
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setExportMenuOpen(false);
                    if (desktopWindow) {
                      if (menuActions.onOpenSaveAs) {
                        menuActions.onOpenSaveAs('ai');
                      } else {
                        menuActions.onExportDocument('ai');
                      }
                    } else {
                      menuActions.onLockedFeature?.('Экспорт в Adobe Illustrator');
                    }
                  }}
                  className="ui-focus-ring flex h-[30px] w-full items-center gap-2 rounded-lg px-2.5 text-left text-paper-ink transition-colors hover:bg-ui-control"
                >
                  <PenTool className="h-3.5 w-3.5 shrink-0 text-paper-muted" strokeWidth={1.75} />
                  <span className="flex-1 truncate">Adobe Illustrator (.ai)…</span>
                  {!desktopWindow && <Lock className="h-3 w-3 shrink-0 text-paper-muted" />}
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setExportMenuOpen(false);
                    if (desktopWindow) {
                      menuActions.onOpenPrintExport();
                    } else {
                      menuActions.onLockedFeature?.('Печатный PDF (для типографии)');
                    }
                  }}
                  className="ui-focus-ring flex h-[30px] w-full items-center gap-2 rounded-lg px-2.5 text-left text-paper-ink transition-colors hover:bg-ui-control"
                >
                  <Printer className="h-3.5 w-3.5 shrink-0 text-paper-muted" strokeWidth={1.75} />
                  <span className="flex-1 truncate">Печатный PDF (CMYK)…</span>
                  {!desktopWindow && <Lock className="h-3 w-3 shrink-0 text-paper-muted" />}
                </button>
              </div>
            )}
          </div>
        )}

        {desktopWindow ? (
          <>
            <span className="mx-0.5 h-4 w-px bg-[var(--border-subtle)]" />
            <div className="flex items-center gap-0.5">
              <button
                type="button"
                aria-label="Свернуть окно"
                title="Свернуть"
                onClick={() => void minimizeAppWindow()}
                className={ICON_BTN_CLS}
              >
                <Minus className="h-3.5 w-3.5" strokeWidth={1.75} />
              </button>
              <button
                type="button"
                aria-label={isMaximized ? 'Восстановить окно' : 'Развернуть окно'}
                title={isMaximized ? 'Восстановить' : 'Развернуть'}
                onClick={() => {
                  void toggleMaximizeAppWindow().then(setIsMaximized);
                }}
                className={ICON_BTN_CLS}
              >
                {isMaximized ? (
                  <Copy className="h-3 w-3" strokeWidth={1.75} />
                ) : (
                  <Square className="h-3 w-3" strokeWidth={1.75} />
                )}
              </button>
              <button
                type="button"
                aria-label="Закрыть окно"
                title="Закрыть"
                onClick={() => void closeAppWindow()}
                className="flex h-7 w-7 items-center justify-center rounded-lg text-paper-muted transition-colors hover:bg-paper-danger/20 hover:text-paper-danger"
              >
                <X className="h-3.5 w-3.5" strokeWidth={1.75} />
              </button>
            </div>
          </>
        ) : (
          <>
            <span className="mx-0.5 h-4 w-px bg-[var(--border-subtle)]" />
            <a
              href={`${APP_INFO.repository}/releases`}
              target="_blank"
              rel="noopener noreferrer"
              title="Скачать полную версию Locus для ПК (с ИИ, автосейвом и системными шрифтами)"
              className="flex h-7 items-center gap-1.5 rounded-lg border border-paper-border bg-ui-control px-2.5 text-[12px] font-medium text-paper-ink transition-colors hover:bg-paper-hover"
            >
              <Monitor className="h-3.5 w-3.5 text-paper-muted" strokeWidth={1.75} />
              <span>Скачать</span>
            </a>
          </>
        )}
      </div>
      </div>
    </header>
  );
}
