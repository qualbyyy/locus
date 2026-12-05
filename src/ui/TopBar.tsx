import { useEffect, useRef, useState } from 'react';
import {
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignStartHorizontal,
  AlignStartVertical,
  ClipboardCheck,
  Combine,
  GraduationCap,
  Group,
  LayoutGrid,
  LayoutList,
  MinusSquare,
  PanelLeft,
  Redo2,
  RotateCcw,
  Scissors,
  Settings,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Spline,
  SquaresIntersect,
  SquaresSubtract,
  SquaresUnite,
  Undo2,
  Ungroup,
} from 'lucide-react';
import type { AlignMode } from '../core/commands';
import type {
  PanelArrangement,
  ToolbarPosition,
  UiScale,
  WorkspaceLayout,
} from '../core/settings';
import type { BooleanOp } from '../engine/booleans';
import { MenuBar, type MenuBarActions, type MenuBarState } from './MenuBar';

export interface ActiveTaskSummary {
  title: string;
  passed: number;
  total: number;
  isPanelOpen: boolean;
}

interface TopBarProps {
  documentName: string;
  isDirty: boolean;
  zoomPercent: number;
  canUndo: boolean;
  canRedo: boolean;
  menuState: MenuBarState;
  menuActions: MenuBarActions;
  onRenameDocument: (name: string) => void;
  onUndo: () => void;
  onRedo: () => void;
  onOpenCommandBar: () => void;
  onRunPreflight?: () => void;
  activeTaskSummary?: ActiveTaskSummary | null;
  onToggleTaskPanel?: () => void;
  aiDisabled?: boolean;
  classroomMode?: boolean;
  courseLabel?: string | null;
  onFitArtboard: () => void;
  onOpenSettings: () => void;
  workspaceLayout?: WorkspaceLayout;
  onChangeWorkspaceLayout?: (layout: WorkspaceLayout) => void;
  onToggleWorkspaceLayout?: () => void;
  panelArrangement?: PanelArrangement;
  onChangePanelArrangement?: (arrangement: PanelArrangement) => void;
  toolbarPosition?: ToolbarPosition;
  onChangeToolbarPosition?: (pos: ToolbarPosition) => void;
  uiScale?: UiScale;
  onChangeUiScale?: (scale: UiScale) => void;
  showToolbar?: boolean;
  onToggleToolbar?: () => void;
  showLayers?: boolean;
  onToggleLayers?: () => void;
  showInspector?: boolean;
  onToggleInspector?: () => void;
  onResetLayout?: () => void;
  selectedCount?: number;
  hasGroupSelected?: boolean;
  hasTextSelected?: boolean;
  canBoolean?: boolean;
  artboardSummary?: string;
  onFocusArtboard?: () => void;
  onGroup?: () => void;
  onUngroup?: () => void;
  onToggleAutoLayout?: () => void;
  onCreateClipMask?: () => void;
  onConvertToOutlines?: () => void;
  onBooleanOp?: (op: BooleanOp) => void;
  onAlign?: (mode: AlignMode) => void;
  onTidyUp?: () => void;
  panelsCollapsed?: boolean;
  onTogglePanelsCollapse?: () => void;
}

const CAPSULE_CLS =
  'pointer-events-auto flex h-10 items-center gap-1 rounded-xl border border-ui-border-soft bg-paper-panel px-1.5 shadow-sm';

const ICON_BTN_CLS =
  'flex h-7 w-7 items-center justify-center rounded-lg text-paper-muted transition-colors hover:bg-ui-control hover:text-paper-ink disabled:opacity-35 disabled:hover:bg-transparent';

function WorkspaceLayoutIcon({
  layout,
  className = 'h-3.5 w-3.5',
}: {
  layout: WorkspaceLayout;
  className?: string;
}) {
  if (layout === 'island') {
    return (
      <svg
        viewBox="0 0 16 16"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
        className={className}
        aria-hidden="true"
      >
        <rect x="1.5" y="2.5" width="3.5" height="11" rx="1.2" />
        <rect x="11" y="2.5" width="3.5" height="11" rx="1.2" />
        <rect x="6.5" y="10.5" width="3" height="2.8" rx="0.9" />
      </svg>
    );
  }
  if (layout === 'free') {
    return (
      <svg
        viewBox="0 0 16 16"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
        className={className}
        aria-hidden="true"
      >
        <rect x="1.75" y="2" width="6" height="7" rx="1.5" />
        <rect x="8.25" y="6.5" width="6" height="7.5" rx="1.5" />
        <path d="M11.25 2v3M9.75 3.5h3" />
      </svg>
    );
  }
  return (
    <svg
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <rect x="1.5" y="2" width="13" height="12" rx="2" />
      <path d="M5.25 2v12M10.75 2v12" />
    </svg>
  );
}

export function TopBar({
  documentName,
  isDirty,
  zoomPercent,
  canUndo,
  canRedo,
  menuState,
  menuActions,
  onRenameDocument,
  onUndo,
  onRedo,
  onOpenCommandBar,
  onRunPreflight,
  activeTaskSummary,
  onToggleTaskPanel,
  aiDisabled = false,
  classroomMode = false,
  courseLabel = null,
  onFitArtboard,
  onOpenSettings,
  workspaceLayout = 'dock',
  onChangeWorkspaceLayout,
  onToggleWorkspaceLayout,
  panelArrangement = 'standard',
  onChangePanelArrangement,
  toolbarPosition = 'left',
  onChangeToolbarPosition,
  uiScale = 'normal',
  onChangeUiScale,
  showToolbar = true,
  onToggleToolbar,
  showLayers = true,
  onToggleLayers,
  showInspector = true,
  onToggleInspector,
  onResetLayout,
  selectedCount = 0,
  hasGroupSelected = false,
  hasTextSelected = false,
  canBoolean = false,
  artboardSummary,
  onFocusArtboard,
  onGroup,
  onUngroup,
  onToggleAutoLayout,
  onCreateClipMask,
  onConvertToOutlines,
  onBooleanOp,
  onAlign,
  onTidyUp,
  panelsCollapsed = false,
  onTogglePanelsCollapse,
}: TopBarProps) {
  const [isEditingName, setIsEditingName] = useState(false);
  const [draftName, setDraftName] = useState(documentName);
  const [layoutMenuOpen, setLayoutMenuOpen] = useState(false);
  const nameInputRef = useRef<HTMLInputElement | null>(null);
  const layoutMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!layoutMenuOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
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
    setDraftName(documentName);
  }, [documentName]);

  useEffect(() => {
    if (isEditingName) {
      nameInputRef.current?.select();
    }
  }, [isEditingName]);

  const commitName = () => {
    const trimmed = draftName.trim();
    if (trimmed) {
      onRenameDocument(trimmed);
    } else {
      setDraftName(documentName);
    }
    setIsEditingName(false);
  };

  const isFloatingChrome = workspaceLayout === 'island' || workspaceLayout === 'free';
  const isFreeLayout = workspaceLayout === 'free';

  return (
    <header
      className={
        isFloatingChrome
          ? 'pointer-events-none fixed inset-x-0 top-0 z-30 flex items-center justify-between gap-2 px-3 pt-2.5'
          : 'flex h-11 shrink-0 items-center justify-between gap-2 bg-ui-shell px-1.5 pt-1.5'
      }
    >
      {/* Left Capsule: Locus Menu + Document Name + Undo/Redo */}
      <div className={CAPSULE_CLS}>
        <MenuBar state={menuState} actions={menuActions} compact />

        <span className="h-4 w-px shrink-0 bg-ui-border-soft" />

        <div data-tour="topbar.document" className="flex min-w-0 shrink-0 items-center gap-1">
          {isEditingName ? (
            <input
              ref={nameInputRef}
              type="text"
              value={draftName}
              onChange={(e) => setDraftName(e.target.value)}
              onBlur={commitName}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  commitName();
                } else if (e.key === 'Escape') {
                  setDraftName(documentName);
                  setIsEditingName(false);
                }
              }}
              className="h-7 w-32 rounded-lg border border-paper-accent bg-ui-control px-2 text-[12px] font-medium text-paper-ink outline-none"
            />
          ) : (
            <button
              type="button"
              onClick={() => setIsEditingName(true)}
              title="Нажмите, чтобы переименовать документ"
              className="max-w-36 truncate rounded-lg px-2 py-1 text-[12px] font-medium text-paper-ink transition-colors hover:bg-ui-control"
            >
              {documentName}
            </button>
          )}
          {isDirty && (
            <span
              className="inline-block h-1.5 w-1.5 shrink-0 rounded-full bg-paper-accent"
              title="Есть несохранённые изменения"
            />
          )}
        </div>

        <span className="h-4 w-px shrink-0 bg-ui-border-soft" />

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
      </div>

      {/* Center Contextual Capsule: Figma-style Object Actions or Artboard Format */}
      <div className={`${CAPSULE_CLS} hidden md:flex`}>
        {selectedCount > 0 ? (
          <div className="flex items-center gap-0.5">
            {selectedCount >= 2 && onGroup && (
              <button
                type="button"
                onClick={onGroup}
                title="Сгруппировать (Ctrl+G)"
                className={ICON_BTN_CLS}
              >
                <Group className="h-3.5 w-3.5" strokeWidth={1.75} />
              </button>
            )}
            {hasGroupSelected && onUngroup && (
              <button
                type="button"
                onClick={onUngroup}
                title="Разгруппировать (Ctrl+Shift+G)"
                className={ICON_BTN_CLS}
              >
                <Ungroup className="h-3.5 w-3.5" strokeWidth={1.75} />
              </button>
            )}
            {onToggleAutoLayout && (
              <button
                type="button"
                onClick={onToggleAutoLayout}
                title="Автолэйаут (Shift+A)"
                className="flex h-7 items-center gap-1 rounded-lg px-2 text-[11px] font-medium text-paper-muted transition-colors hover:bg-ui-control hover:text-paper-ink"
              >
                <LayoutList className="h-3.5 w-3.5 text-paper-accent" strokeWidth={1.75} />
                <span className="hidden xl:inline">Автолэйаут</span>
              </button>
            )}
            {selectedCount >= 2 && onCreateClipMask && (
              <button
                type="button"
                onClick={onCreateClipMask}
                title="Создать обтравочную маску"
                className={ICON_BTN_CLS}
              >
                <Scissors className="h-3.5 w-3.5" strokeWidth={1.75} />
              </button>
            )}
            {hasTextSelected && onConvertToOutlines && (
              <button
                type="button"
                onClick={onConvertToOutlines}
                title="Перевести текст в кривые (Ctrl+Shift+O)"
                className="flex h-7 items-center gap-1 rounded-lg px-2 text-[11px] font-medium text-paper-muted transition-colors hover:bg-ui-control hover:text-paper-ink"
              >
                <Spline className="h-3.5 w-3.5" strokeWidth={1.75} />
                <span className="hidden xl:inline">В кривые</span>
              </button>
            )}
            {canBoolean && onBooleanOp && (
              <>
                <span className="mx-0.5 h-4 w-px bg-ui-border-soft" />
                <button
                  type="button"
                  onClick={() => onBooleanOp('unite')}
                  title="Объединить (Unite)"
                  className={ICON_BTN_CLS}
                >
                  <SquaresUnite className="h-3.5 w-3.5" strokeWidth={1.75} />
                </button>
                <button
                  type="button"
                  onClick={() => onBooleanOp('subtract')}
                  title="Вычесть (Subtract)"
                  className={ICON_BTN_CLS}
                >
                  <SquaresSubtract className="h-3.5 w-3.5" strokeWidth={1.75} />
                </button>
                <button
                  type="button"
                  onClick={() => onBooleanOp('intersect')}
                  title="Пересечь (Intersect)"
                  className={ICON_BTN_CLS}
                >
                  <SquaresIntersect className="h-3.5 w-3.5" strokeWidth={1.75} />
                </button>
                <button
                  type="button"
                  onClick={() => onBooleanOp('exclude')}
                  title="Исключить (Exclude)"
                  className={ICON_BTN_CLS}
                >
                  <Combine className="h-3.5 w-3.5" strokeWidth={1.75} />
                </button>
              </>
            )}
            {selectedCount >= 2 && onAlign && (
              <>
                <span className="mx-0.5 hidden h-4 w-px bg-ui-border-soft lg:block" />
                <div className="hidden items-center gap-0.5 lg:flex">
                  <button
                    type="button"
                    onClick={() => onAlign('left')}
                    title="Выровнять по левому краю"
                    className={ICON_BTN_CLS}
                  >
                    <AlignStartVertical className="h-3.5 w-3.5" strokeWidth={1.75} />
                  </button>
                  <button
                    type="button"
                    onClick={() => onAlign('center')}
                    title="Выровнять по центру (горизонталь)"
                    className={ICON_BTN_CLS}
                  >
                    <AlignCenterVertical className="h-3.5 w-3.5" strokeWidth={1.75} />
                  </button>
                  <button
                    type="button"
                    onClick={() => onAlign('right')}
                    title="Выровнять по правому краю"
                    className={ICON_BTN_CLS}
                  >
                    <AlignEndVertical className="h-3.5 w-3.5" strokeWidth={1.75} />
                  </button>
                  <button
                    type="button"
                    onClick={() => onAlign('top')}
                    title="Выровнять по верхнему краю"
                    className={ICON_BTN_CLS}
                  >
                    <AlignStartHorizontal className="h-3.5 w-3.5" strokeWidth={1.75} />
                  </button>
                  <button
                    type="button"
                    onClick={() => onAlign('middle')}
                    title="Выровнять по центру (вертикаль)"
                    className={ICON_BTN_CLS}
                  >
                    <AlignCenterHorizontal className="h-3.5 w-3.5" strokeWidth={1.75} />
                  </button>
                  <button
                    type="button"
                    onClick={() => onAlign('bottom')}
                    title="Выровнять по нижнему краю"
                    className={ICON_BTN_CLS}
                  >
                    <AlignEndHorizontal className="h-3.5 w-3.5" strokeWidth={1.75} />
                  </button>
                </div>
              </>
            )}
            {selectedCount >= 3 && onTidyUp && (
              <button
                type="button"
                onClick={onTidyUp}
                title="Выровнять сеткой (Tidy Up)"
                className="flex h-7 items-center gap-1 rounded-lg px-2 text-[11px] font-medium text-paper-accent transition-colors hover:bg-ui-control"
              >
                <LayoutGrid className="h-3.5 w-3.5" strokeWidth={1.75} />
                <span className="hidden xl:inline">Сеткой</span>
              </button>
            )}
            {selectedCount === 1 && !hasTextSelected && !hasGroupSelected && (
              <span className="px-2 text-[11px] text-paper-muted">
                Выделен 1 объект
              </span>
            )}
          </div>
        ) : (
          <button
            type="button"
            onClick={onFocusArtboard}
            title="Настроить формат и размеры артборда"
            className="flex h-7 items-center gap-1.5 rounded-lg px-2.5 text-[11px] text-paper-muted transition-colors hover:bg-ui-control hover:text-paper-ink"
          >
            <MinusSquare className="h-3.5 w-3.5 text-paper-accent" strokeWidth={1.75} />
            <span className="font-medium text-paper-ink">
              {artboardSummary || 'Артборд'}
            </span>
          </button>
        )}
      </div>

      {/* Right Capsule: Classroom, Task, Preflight, AI, Zoom, Dock/Island, Settings */}
      <div className={CAPSULE_CLS}>
        {classroomMode && (
          <span
            title="Включён учебный режим (без ИИ)"
            className="hidden h-7 items-center gap-1 rounded-lg bg-ui-control px-2 text-[11px] font-medium text-paper-muted xl:flex"
          >
            <GraduationCap className="h-3.5 w-3.5 text-paper-accent" strokeWidth={1.75} />
            <span className="whitespace-nowrap">{courseLabel || 'Учебный режим'}</span>
          </span>
        )}

        {activeTaskSummary && onToggleTaskPanel && (
          <button
            type="button"
            onClick={onToggleTaskPanel}
            title={`Задание: ${activeTaskSummary.title}`}
            className={`flex h-7 items-center gap-1.5 rounded-lg px-2 text-[12px] font-medium transition-colors ${
              activeTaskSummary.isPanelOpen
                ? 'bg-paper-accent text-white'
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
            onClick={onRunPreflight}
            title="Проверка макета перед печатью (Preflight)"
            className="flex h-7 items-center gap-1.5 rounded-lg bg-ui-control px-2 text-[12px] text-paper-ink transition-colors hover:bg-paper-hover"
          >
            <ShieldCheck className="h-3.5 w-3.5 text-paper-accent" strokeWidth={1.75} />
            <span className="hidden whitespace-nowrap xl:inline">Проверка</span>
          </button>
        )}

        {!aiDisabled && (
          <button
            type="button"
            data-tour="topbar.commandBar"
            onClick={onOpenCommandBar}
            title="Командная строка и ИИ (Ctrl+K)"
            className="flex h-7 items-center gap-1.5 rounded-lg bg-ui-control px-2 text-[12px] text-paper-ink transition-colors hover:bg-paper-hover"
          >
            <Sparkles className="h-3.5 w-3.5 text-paper-accent" strokeWidth={1.75} />
            <span className="hidden whitespace-nowrap text-paper-muted lg:inline">
              ИИ…
            </span>
            <kbd className="rounded-lg bg-paper-panel px-1 py-0.2 font-display text-[10px] text-paper-muted">
              Ctrl+K
            </kbd>
          </button>
        )}

        <span className="h-4 w-px bg-ui-border-soft" />

        <button
          type="button"
          data-tour="topbar.zoom"
          onClick={onFitArtboard}
          title="Вписать артборд (Ctrl+0)"
          className="flex h-7 min-w-12 items-center justify-center rounded-lg bg-ui-control px-2 font-display text-[12px] text-paper-ink tabular-nums transition-colors hover:bg-paper-hover"
        >
          {zoomPercent}%
        </button>

        {(onChangeWorkspaceLayout || onToggleWorkspaceLayout || onChangePanelArrangement) && (
          <div ref={layoutMenuRef} className="relative">
            <button
              type="button"
              onClick={() => setLayoutMenuOpen((v) => !v)}
              title="Расстановка интерфейса и панелей"
              aria-haspopup="true"
              aria-expanded={layoutMenuOpen}
              className={`${ICON_BTN_CLS} ${layoutMenuOpen || isFloatingChrome ? 'text-paper-accent' : ''}`}
            >
              <WorkspaceLayoutIcon layout={workspaceLayout} className="h-3.5 w-3.5" />
            </button>

            {layoutMenuOpen && (
              <div className="animate-menu-in absolute right-0 top-full z-50 mt-1.5 w-72 rounded-xl border border-ui-border-soft bg-paper-panel p-2.5 text-[11px] text-paper-ink ui-surface-shadow">
                <div className="mb-2 flex items-center justify-between">
                  <span className="flex items-center gap-1.5 font-semibold text-paper-ink">
                    <SlidersHorizontal className="h-3.5 w-3.5 text-paper-accent" strokeWidth={1.75} />
                    <span>Расстановка интерфейса</span>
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
                  <div>
                    <div className="mb-1 text-[10px] font-medium uppercase tracking-wider text-paper-muted">
                      Режим
                    </div>
                    <div className="grid grid-cols-3 gap-1 rounded-lg bg-ui-control p-0.5">
                      {([
                        { id: 'dock' as const, label: 'Dock' },
                        { id: 'island' as const, label: 'Island' },
                        { id: 'free' as const, label: 'Свободный' },
                      ]).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() =>
                            onChangeWorkspaceLayout
                              ? onChangeWorkspaceLayout(opt.id)
                              : opt.id !== workspaceLayout && onToggleWorkspaceLayout?.()
                          }
                          className={`flex items-center justify-center gap-1 rounded-lg py-1 font-medium transition-colors ${
                            workspaceLayout === opt.id
                              ? 'bg-paper-panel text-paper-ink shadow-xs'
                              : 'text-paper-muted hover:text-paper-ink'
                          }`}
                        >
                          <WorkspaceLayoutIcon layout={opt.id} className="h-3 w-3 shrink-0" />
                          <span>{opt.label}</span>
                        </button>
                      ))}
                    </div>
                  </div>

                  {isFreeLayout ? (
                    <div className="rounded-lg border border-ui-border-soft bg-ui-control/50 px-2.5 py-2 text-[11px] leading-snug text-paper-muted">
                      Свободный режим: тяните любую панель за капсулу в любую точку экрана, а край — для изменения размера.
                    </div>
                  ) : (
                    <>
                      {onChangePanelArrangement && (
                        <div>
                          <div className="mb-1 text-[10px] font-medium uppercase tracking-wider text-paper-muted">
                            Панели
                          </div>
                          <div className="grid grid-cols-2 gap-1">
                            {([
                              { id: 'standard' as const, label: 'Классика' },
                              { id: 'swapped' as const, label: 'Зеркало' },
                              { id: 'right-stack' as const, label: 'Обе справа' },
                              { id: 'left-stack' as const, label: 'Обе слева' },
                            ]).map((opt) => (
                              <button
                                key={opt.id}
                                type="button"
                                onClick={() => onChangePanelArrangement(opt.id)}
                                className={`rounded-lg border px-2 py-1 text-left transition-colors ${
                                  panelArrangement === opt.id
                                    ? 'border-paper-accent bg-paper-accent/15 font-medium text-paper-ink'
                                    : 'border-ui-border-soft bg-ui-control/60 text-paper-muted hover:text-paper-ink'
                                }`}
                              >
                                {opt.label}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}

                      {onChangeToolbarPosition && (
                        <div>
                          <div className="mb-1 text-[10px] font-medium uppercase tracking-wider text-paper-muted">
                            Инструменты
                          </div>
                          <div className="grid grid-cols-2 gap-1">
                            {([
                              { id: 'left' as const, label: 'Слева' },
                              { id: 'right' as const, label: 'Справа' },
                              { id: 'bottom' as const, label: 'Снизу' },
                              { id: 'floating' as const, label: 'Плавающая' },
                            ]).map((opt) => (
                              <button
                                key={opt.id}
                                type="button"
                                onClick={() => onChangeToolbarPosition(opt.id)}
                                className={`rounded-lg border px-2 py-1 text-left transition-colors ${
                                  toolbarPosition === opt.id
                                    ? 'border-paper-accent bg-paper-accent/15 font-medium text-paper-ink'
                                    : 'border-ui-border-soft bg-ui-control/60 text-paper-muted hover:text-paper-ink'
                                }`}
                              >
                                {opt.label}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}
                    </>
                  )}

                  {onChangeUiScale && (
                    <div>
                      <div className="mb-1 text-[10px] font-medium uppercase tracking-wider text-paper-muted">
                        Размер интерфейса
                      </div>
                      <div className="grid grid-cols-3 gap-1 rounded-lg bg-ui-control p-0.5">
                        {([
                          { id: 'compact' as const, label: 'Комп.' },
                          { id: 'normal' as const, label: 'Обычн.' },
                          { id: 'large' as const, label: 'Крупн.' },
                        ]).map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => onChangeUiScale(opt.id)}
                            className={`rounded-md py-1 font-medium transition-colors ${
                              uiScale === opt.id
                                ? 'bg-paper-panel text-paper-ink shadow-xs'
                                : 'text-paper-muted hover:text-paper-ink'
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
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
            title="Свернуть/развернуть панели (Tab)"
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
          <Settings className="h-4 w-4" strokeWidth={1.75} />
        </button>
      </div>
    </header>
  );
}
