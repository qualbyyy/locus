import { memo, useEffect, useRef, useState } from 'react';
import {
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignStartHorizontal,
  AlignStartVertical,
  ClipboardCheck,
  Combine,
  Copy,
  Download,
  Folder,
  Frame,
  GraduationCap,
  Group,
  Image as ImageIcon,
  LayoutGrid,
  Lock,
  Minus,
  Monitor,
  PanelLeft,
  Redo2,
  RotateCcw,
  Scissors,
  Settings,
  Shapes,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Spline,
  Square,
  SquaresIntersect,
  SquaresSubtract,
  SquaresUnite,
  Type,
  Undo2,
  Ungroup,
  X,
} from 'lucide-react';
import { useAiTaskStore } from '../ai/taskStore';
import { useEditorStore } from '../core/store';
import { APP_INFO } from '../core/appInfo';
import type { AlignMode } from '../core/commands';
import {
  UI_SCALE_DEFAULT,
  UI_SCALE_MAX,
  UI_SCALE_MIN,
  UI_SCALE_STEP,
  type PanelArrangement,
  type UiScale,
} from '../core/settings';
import type { Layer, SmartShapePreset, ToolType } from '../core/types';
import { Slider } from './controls';
import type { BooleanOp } from '../engine/booleans';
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

interface TopBarProps {
  documentName: string;
  isDirty: boolean;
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
  selectedCount?: number;
  hasGroupSelected?: boolean;
  hasTextSelected?: boolean;
  canBoolean?: boolean;
  artboardSummary?: string;
  onFocusArtboard?: () => void;
  onGroup?: () => void;
  onUngroup?: () => void;
  onCreateClipMask?: () => void;
  onConvertToOutlines?: () => void;
  onBooleanOp?: (op: BooleanOp) => void;
  onAlign?: (mode: AlignMode) => void;
  onTidyUp?: () => void;
  activeTool?: ToolType;
  smartShapePreset?: SmartShapePreset;
  textToolMode?: 'point' | 'path';
  knifeToolMode?: 'knife' | 'scissors';
  selectedObjectName?: string | null;
  selectedObjectType?: Layer['type'] | null;
  panelsCollapsed?: boolean;
  onTogglePanelsCollapse?: () => void;
}

const CAPSULE_CLS =
  'flex h-8 items-center gap-1';

const ICON_BTN_CLS =
  'ui-press flex h-7 w-7 items-center justify-center rounded-lg text-paper-muted transition-colors hover:bg-ui-control hover:text-paper-ink disabled:opacity-35 disabled:hover:bg-transparent';

const SHAPE_PRESET_LABELS: Record<SmartShapePreset, string> = {
  ellipse: 'Круг / Эллипс',
  rect: 'Прямоугольник',
  polygon: 'Многоугольник',
  star: 'Звезда',
  capsule: 'Капсула',
  blob: 'Клякса',
};

function getToolStatusLabel(
  tool: ToolType,
  smartShapePreset: SmartShapePreset,
  textToolMode: 'point' | 'path',
  knifeToolMode: 'knife' | 'scissors'
): string {
  switch (tool) {
    case 'blob':
      return `Фигура · ${SHAPE_PRESET_LABELS[smartShapePreset]}`;
    case 'text':
      return textToolMode === 'path' ? 'Текст · По контуру' : 'Текст · Обычный';
    case 'knife':
      return knifeToolMode === 'scissors' ? 'Ножницы' : 'Нож';
    case 'pencil':
      return 'Карандаш';
    case 'pen':
      return 'Перо';
    case 'line':
      return 'Линия';
    case 'node':
      return 'Узлы';
    case 'hand':
      return 'Рука';
    case 'zoom':
      return 'Лупа';
    case 'frame':
      return 'Фрейм';
    case 'shapeBuilder':
      return 'Конструктор фигур';
    case 'eyedropper':
      return 'Пипетка';
    default:
      return 'Выбор';
  }
}

function SelectedTypeIcon({ type }: { type: Layer['type'] | null | undefined }) {
  switch (type) {
    case 'text':
      return <Type className="h-3.5 w-3.5 shrink-0 text-paper-muted" strokeWidth={1.75} />;
    case 'image':
      return <ImageIcon className="h-3.5 w-3.5 shrink-0 text-paper-muted" strokeWidth={1.75} />;
    case 'group':
      return <Folder className="h-3.5 w-3.5 shrink-0 text-paper-muted" strokeWidth={1.75} />;
    case 'frame':
      return <Frame className="h-3.5 w-3.5 shrink-0 text-paper-muted" strokeWidth={1.75} />;
    default:
      return <Shapes className="h-3.5 w-3.5 shrink-0 text-paper-muted" strokeWidth={1.75} />;
  }
}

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
  selectedCount = 0,
  hasGroupSelected = false,
  hasTextSelected = false,
  canBoolean = false,
  artboardSummary,
  onGroup,
  onUngroup,
  onCreateClipMask,
  onConvertToOutlines,
  onBooleanOp,
  onAlign,
  onTidyUp,
  activeTool = 'select',
  smartShapePreset = 'ellipse',
  textToolMode = 'point',
  knifeToolMode = 'knife',
  selectedObjectName = null,
  selectedObjectType = null,
  panelsCollapsed = false,
  onTogglePanelsCollapse,
}: TopBarProps) {
  const showMultiSelectionBar = selectedCount >= 2;
  const aiRunning = useAiTaskStore((s) => s.status === 'running');
  const [isEditingName, setIsEditingName] = useState(false);
  const [draftName, setDraftName] = useState(documentName);
  const [layoutMenuOpen, setLayoutMenuOpen] = useState(false);
  const [uiScalePreview, setUiScalePreview] = useState<number | null>(null);
  const [isMaximized, setIsMaximized] = useState(false);
  const nameInputRef = useRef<HTMLInputElement | null>(null);
  const layoutMenuRef = useRef<HTMLDivElement | null>(null);
  const desktopWindow = isTauri();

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
    setUiScalePreview(null);
  }, [uiScale]);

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

  if (isHomeOpen) {
    return (
      <header className="grid h-[44px] shrink-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-2 border-b border-[var(--border-subtle)] bg-[var(--bg-chrome)] px-2">
        <div className="flex min-w-0 items-center justify-start self-stretch">
          <div className={`${CAPSULE_CLS} min-w-0 max-w-full`}>
            <MenuBar state={menuState} actions={menuActions} compact />
          </div>
          <div
            data-tauri-drag-region={desktopWindow ? true : undefined}
            onDoubleClick={() => {
              if (desktopWindow) void toggleMaximizeAppWindow();
            }}
            className="min-w-4 flex-1 self-stretch"
          />
        </div>

        <div className="flex items-center justify-end gap-1.5">
          <div className={CAPSULE_CLS}>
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
        </div>
      </header>
    );
  }

  return (
    <header className="grid h-[44px] shrink-0 grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 border-b border-[var(--border-subtle)] bg-[var(--bg-chrome)] px-2">
      {/* Left: Locus Menu + Document Name + Undo/Redo */}
      <div className="flex min-w-0 items-center justify-start self-stretch">
        <div className={`${CAPSULE_CLS} min-w-0 max-w-full`}>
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
              className="h-7 w-[220px] rounded-lg border border-paper-accent bg-ui-control px-2 text-[12px] font-medium text-paper-ink outline-none lg:w-[260px]"
            />
          ) : (
            <button
              type="button"
              onClick={() => setIsEditingName(true)}
              title="Нажмите, чтобы переименовать документ"
              className="max-w-[230px] truncate rounded-lg px-2 py-1 text-[12px] font-medium text-paper-ink transition-colors hover:bg-ui-control lg:max-w-[280px]"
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
        <div
          data-tauri-drag-region={desktopWindow ? true : undefined}
          onDoubleClick={() => {
            if (desktopWindow) void toggleMaximizeAppWindow();
          }}
          className="min-w-2 flex-1 self-stretch"
        />
      </div>

      {/* Center: selection name/actions or active tool/artboard status */}
      <div
        data-tauri-drag-region={desktopWindow ? true : undefined}
        onDoubleClick={() => {
          if (desktopWindow) void toggleMaximizeAppWindow();
        }}
        className="flex items-center justify-center self-stretch"
      >
        {showMultiSelectionBar ? (
          <div
            onDoubleClick={(e) => e.stopPropagation()}
            className={`${CAPSULE_CLS} animate-fade-in hidden md:flex`}
          >
            <span className="mr-1 rounded-md bg-ui-control px-2 py-0.5 text-[11px] font-medium text-paper-muted tabular-nums">
              Выделено: {selectedCount}
            </span>
            <div className="flex items-center gap-0.5">
              {onGroup && (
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
              {onCreateClipMask && (
                <button
                  type="button"
                  onClick={onCreateClipMask}
                  title="Маска по форме"
                  className={ICON_BTN_CLS}
                >
                  <Scissors className="h-3.5 w-3.5" strokeWidth={1.75} />
                </button>
              )}
              {hasTextSelected && onConvertToOutlines && (
                <button
                  type="button"
                  onClick={onConvertToOutlines}
                  title="Перевести текст в фигуры (Ctrl+Shift+O)"
                  className="flex h-7 items-center gap-1 rounded-lg px-2 text-[11px] font-medium text-paper-muted transition-colors hover:bg-ui-control hover:text-paper-ink"
                >
                  <Spline className="h-3.5 w-3.5" strokeWidth={1.75} />
                  <span className="hidden xl:inline">В фигуры</span>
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
              {onAlign && (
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
            </div>
          </div>
        ) : selectedCount === 1 && selectedObjectName ? (
          <div
            onDoubleClick={(e) => e.stopPropagation()}
            className="animate-fade-in hidden items-center gap-1.5 md:flex"
          >
            <div
              title={selectedObjectName}
              className="flex h-7 items-center gap-1.5 rounded-lg bg-ui-control/75 px-2.5 text-[12px] font-medium text-paper-ink"
            >
              <SelectedTypeIcon type={selectedObjectType} />
              <span className="max-w-[220px] truncate">{selectedObjectName}</span>
            </div>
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
            {hasTextSelected && onConvertToOutlines && (
              <button
                type="button"
                onClick={onConvertToOutlines}
                title="Перевести текст в фигуры (Ctrl+Shift+O)"
                className="flex h-7 items-center gap-1 rounded-lg px-2 text-[11px] font-medium text-paper-muted transition-colors hover:bg-ui-control hover:text-paper-ink"
              >
                <Spline className="h-3.5 w-3.5" strokeWidth={1.75} />
                <span className="hidden xl:inline">В фигуры</span>
              </button>
            )}
          </div>
        ) : (
          <span className="pointer-events-none hidden max-w-[260px] truncate rounded-lg px-2.5 py-1 text-[11.5px] text-paper-muted md:inline-block">
            {activeTool === 'select' && artboardSummary
              ? artboardSummary
              : getToolStatusLabel(activeTool, smartShapePreset, textToolMode, knifeToolMode)}
          </span>
        )}
      </div>

      {/* Right: Task, Preflight, AI, Zoom, Layout, Export CTA, Settings, Window Controls */}
      <div className="flex min-w-0 items-center justify-end self-stretch">
        <div
          data-tauri-drag-region={desktopWindow ? true : undefined}
          onDoubleClick={() => {
            if (desktopWindow) void toggleMaximizeAppWindow();
          }}
          className="min-w-2 flex-1 self-stretch"
        />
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
            <kbd className="rounded bg-ui-control px-1 py-0.2 font-display text-[10px] text-paper-muted">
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
          <Settings className="h-4 w-4" strokeWidth={1.75} />
        </button>

        {onExportDocument && (
          <button
            type="button"
            data-tour="topbar.export"
            onClick={onExportDocument}
            title="Экспорт макета (PNG, SVG, PDF)"
            className="ui-cta flex h-7 items-center gap-1.5 rounded-lg px-2.5 text-[12px] font-medium transition-opacity"
          >
            <Download className="h-3.5 w-3.5" strokeWidth={1.75} />
            <span>Экспорт</span>
          </button>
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
