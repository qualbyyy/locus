import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ComponentType,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { createPortal } from 'react-dom';
import {
  Check,
  Circle,
  Combine,
  Crop,
  Frame,
  Grid3x3,
  Hand,
  Hexagon,
  ImagePlus,
  LayoutTemplate,
  Magnet,
  Maximize2,
  Monitor,
  MoreHorizontal,
  MousePointer,
  MousePointer2,
  PenTool,
  Pencil,
  Pipette,
  QrCode,
  Ruler,
  Scan,
  Scissors,
  Shapes,
  Slash,
  Smartphone,
  Spline,
  Split,
  Square,
  Squircle,
  Star,
  Tablet,
  Type,
  ZoomIn,
} from 'lucide-react';
import { UI_SCREEN_PRESETS, type SmartShapePreset, type ToolType } from '../core/types';

type ToolbarIcon = ComponentType<{ className?: string; strokeWidth?: number }>;

export interface ToolbarProps {
  activeTool: ToolType;
  showGrid: boolean;
  snapEnabled: boolean;
  showRulers?: boolean;
  showPrintMarks?: boolean;
  outlineMode?: boolean;
  smartShapePreset?: SmartShapePreset;
  textToolMode?: 'point' | 'path';
  knifeToolMode?: 'knife' | 'scissors';
  orientation?: 'vertical' | 'horizontal';
  floating?: boolean;
  popoverSide?: 'right' | 'left' | 'top' | 'bottom';
  size?: 'compact' | 'normal' | 'large';
  onGripPointerDown?: (e: ReactPointerEvent<HTMLDivElement>) => void;
  onGripDoubleClick?: () => void;
  onSelectTool: (tool: ToolType) => void;
  onToggleHand?: () => void;
  onSelectShapePreset?: (preset: SmartShapePreset) => void;
  onSelectTextMode?: (mode: 'point' | 'path') => void;
  onCreateCircleText?: () => void;
  onSelectKnifeMode?: (mode: 'knife' | 'scissors') => void;
  onCreatePresetFrame?: (preset: { name: string; width: number; height: number }) => void;
  onPlaceImage: () => void;
  onOpenQrModal?: () => void;
  onOpenIconCatalog?: (tab?: 'icons' | 'shapes') => void;
  onToggleGrid: () => void;
  onToggleSnap: () => void;
  onToggleRulers?: () => void;
  onTogglePrintMarks?: () => void;
  onToggleOutline?: () => void;
  onFitArtboard: () => void;
}

interface ToolButtonDef {
  id: ToolType;
  label: string;
  shortcut: string;
  Icon: ToolbarIcon;
}

interface SubToolAction {
  id: string;
  label: string;
  shortcut?: string;
  Icon: ToolbarIcon;
  active?: boolean;
  onSelect: () => void;
}

const SHAPE_PRESET_ICONS: Record<SmartShapePreset, { Icon: ToolbarIcon; label: string }> = {
  ellipse: { Icon: Circle, label: 'Круг / Эллипс' },
  rect: { Icon: Square, label: 'Прямоугольник' },
  polygon: { Icon: Hexagon, label: 'Многоугольник' },
  star: { Icon: Star, label: 'Звезда' },
  capsule: { Icon: Squircle, label: 'Капсула' },
  blob: { Icon: Shapes, label: 'Клякса' },
};

const VISIBLE_SHAPE_PRESETS: SmartShapePreset[] = [
  'ellipse',
  'rect',
  'polygon',
  'star',
  'capsule',
];

const GROUP_1_TOOLS: ToolButtonDef[] = [
  { id: 'select', label: 'Выбор', shortcut: 'V', Icon: MousePointer2 },
  { id: 'node', label: 'Узлы', shortcut: 'A', Icon: MousePointer },
  { id: 'frame', label: 'Артборд / Фрейм', shortcut: 'F', Icon: Frame },
];

const GROUP_2_TOOLS: ToolButtonDef[] = [
  { id: 'blob', label: 'Фигура', shortcut: 'B', Icon: Circle },
  { id: 'text', label: 'Текст', shortcut: 'T', Icon: Type },
];

const GROUP_3_TOOLS: ToolButtonDef[] = [
  { id: 'pen', label: 'Перо', shortcut: 'P', Icon: PenTool },
  { id: 'line', label: 'Линия', shortcut: 'L', Icon: Slash },
  { id: 'pencil', label: 'Карандаш', shortcut: 'N', Icon: Pencil },
  { id: 'shapeBuilder', label: 'Конструктор фигур', shortcut: 'M', Icon: Combine },
  { id: 'knife', label: 'Нож / Ножницы', shortcut: 'C', Icon: Scissors },
  { id: 'eyedropper', label: 'Пипетка', shortcut: 'E', Icon: Pipette },
];

const SECONDARY_TOOL_IDS = new Set<ToolType>();

const HOLD_DELAY_MS = 280;
const VIEWPORT_PADDING = 8;

function clampPopoverPosition(
  anchorRect: DOMRect,
  panelWidth: number,
  panelHeight: number,
  side: 'right' | 'left' | 'top' | 'bottom' = 'right'
) {
  if (side === 'left') {
    const left = Math.max(VIEWPORT_PADDING, anchorRect.left - panelWidth - 6);
    const top = Math.max(
      VIEWPORT_PADDING,
      Math.min(window.innerHeight - panelHeight - VIEWPORT_PADDING, anchorRect.top)
    );
    return { left, top };
  }
  if (side === 'top') {
    const left = Math.max(
      VIEWPORT_PADDING,
      Math.min(
        window.innerWidth - panelWidth - VIEWPORT_PADDING,
        anchorRect.left + anchorRect.width / 2 - panelWidth / 2
      )
    );
    const top = Math.max(VIEWPORT_PADDING, anchorRect.top - panelHeight - 6);
    return { left, top };
  }
  if (side === 'bottom') {
    const left = Math.max(
      VIEWPORT_PADDING,
      Math.min(
        window.innerWidth - panelWidth - VIEWPORT_PADDING,
        anchorRect.left + anchorRect.width / 2 - panelWidth / 2
      )
    );
    const top = Math.min(
      window.innerHeight - panelHeight - VIEWPORT_PADDING,
      anchorRect.bottom + 6
    );
    return { left, top };
  }
  const left = Math.min(
    window.innerWidth - panelWidth - VIEWPORT_PADDING,
    anchorRect.right + 6
  );
  const top = Math.max(
    VIEWPORT_PADDING,
    Math.min(window.innerHeight - panelHeight - VIEWPORT_PADDING, anchorRect.top)
  );
  return { left, top };
}

export function Toolbar({
  activeTool,
  showGrid,
  snapEnabled,
  showRulers = false,
  showPrintMarks = true,
  outlineMode = false,
  smartShapePreset = 'ellipse',
  textToolMode = 'point',
  knifeToolMode = 'knife',
  orientation = 'vertical',
  floating = false,
  popoverSide = 'right',
  size = 'normal',
  onGripPointerDown,
  onGripDoubleClick,
  onSelectTool,
  onToggleHand,
  onSelectShapePreset,
  onSelectTextMode,
  onCreateCircleText,
  onSelectKnifeMode,
  onCreatePresetFrame,
  onPlaceImage,
  onOpenQrModal,
  onOpenIconCatalog,
  onToggleGrid,
  onToggleSnap,
  onToggleRulers,
  onTogglePrintMarks,
  onToggleOutline,
  onFitArtboard,
}: ToolbarProps) {
  const [flyoutTool, setFlyoutTool] = useState<ToolType | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [hoveredItemId, setHoveredItemId] = useState<string | null>(null);
  const [popoverCoords, setPopoverCoords] = useState<{ left: number; top: number } | null>(null);

  const buttonRefs = useRef<Partial<Record<ToolType | 'more', HTMLButtonElement | null>>>({});
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const holdTimerRef = useRef<number | null>(null);
  const openedByHoldRef = useRef(false);
  const hoveredItemIdRef = useRef<string | null>(null);
  hoveredItemIdRef.current = hoveredItemId;

  const closeMenus = useCallback(() => {
    setFlyoutTool(null);
    setDrawerOpen(false);
    setHoveredItemId(null);
  }, []);

  const clearHoldTimer = useCallback(() => {
    if (holdTimerRef.current !== null) {
      window.clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
  }, []);

  const subToolsByTool = useMemo((): Partial<Record<ToolType, SubToolAction[]>> => {
    const selectShape = (preset: SmartShapePreset) => {
      onSelectShapePreset?.(preset);
      onSelectTool('blob');
    };
    const selectTextMode = (mode: 'point' | 'path') => {
      onSelectTextMode?.(mode);
      onSelectTool('text');
    };
    const selectKnifeMode = (mode: 'knife' | 'scissors') => {
      onSelectKnifeMode?.(mode);
      onSelectTool('knife');
    };

    return {
      ...(onCreatePresetFrame
        ? {
            frame: [
              {
                id: 'frame:free',
                label: 'Свободный фрейм',
                shortcut: 'F',
                Icon: Frame,
                active: activeTool === 'frame',
                onSelect: () => onSelectTool('frame'),
              },
              ...UI_SCREEN_PRESETS.map((preset) => ({
                id: `frame:${preset.id}`,
                label: `${preset.label} (${preset.width}×${preset.height})`,
                Icon:
                  preset.width < 500
                    ? Smartphone
                    : preset.width < 1000
                      ? Tablet
                      : Monitor,
                onSelect: () =>
                  onCreatePresetFrame({
                    name: preset.label,
                    width: preset.width,
                    height: preset.height,
                  }),
              })),
              {
                id: 'frame:card',
                label: 'Карточка UI (320×200)',
                Icon: LayoutTemplate,
                onSelect: () =>
                  onCreatePresetFrame({
                    name: 'Карточка',
                    width: 320,
                    height: 200,
                  }),
              },
            ],
          }
        : {}),
      blob: [
        ...VISIBLE_SHAPE_PRESETS.map((preset) => ({
          id: `shape:${preset}`,
          label: SHAPE_PRESET_ICONS[preset].label,
          shortcut: 'B',
          Icon: SHAPE_PRESET_ICONS[preset].Icon,
          active: activeTool === 'blob' && smartShapePreset === preset,
          onSelect: () => selectShape(preset),
        })),
        ...(onOpenIconCatalog
          ? [
              {
                id: 'shape:more-catalog',
                label: 'Больше фигур…',
                Icon: Shapes,
                onSelect: () => onOpenIconCatalog('shapes'),
              },
            ]
          : []),
      ],
      text: [
        {
          id: 'text:point',
          label: 'Обычный текст',
          shortcut: 'T',
          Icon: Type,
          active: activeTool === 'text' && textToolMode === 'point',
          onSelect: () => selectTextMode('point'),
        },
        {
          id: 'text:path',
          label: 'Текст по контуру (вокруг фигуры)',
          shortcut: 'T',
          Icon: Spline,
          active: activeTool === 'text' && textToolMode === 'path',
          onSelect: () => selectTextMode('path'),
        },
        ...(onCreateCircleText
          ? [
              {
                id: 'text:circle',
                label: 'Создать текст по кругу',
                Icon: Circle,
                onSelect: () => onCreateCircleText(),
              },
            ]
          : []),
      ],
      knife: [
        {
          id: 'knife:knife',
          label: 'Нож (срез линией)',
          shortcut: 'C',
          Icon: Scissors,
          active: activeTool === 'knife' && knifeToolMode === 'knife',
          onSelect: () => selectKnifeMode('knife'),
        },
        {
          id: 'knife:scissors',
          label: 'Ножницы (разрез точки контура)',
          shortcut: 'C',
          Icon: Split,
          active: activeTool === 'knife' && knifeToolMode === 'scissors',
          onSelect: () => selectKnifeMode('scissors'),
        },
      ],
    };
  }, [
    activeTool,
    knifeToolMode,
    onCreateCircleText,
    onCreatePresetFrame,
    onOpenIconCatalog,
    onSelectKnifeMode,
    onSelectShapePreset,
    onSelectTextMode,
    onSelectTool,
    smartShapePreset,
    textToolMode,
  ]);

  const activeFlyoutItems = flyoutTool ? subToolsByTool[flyoutTool] ?? null : null;
  const anyMenuOpen = Boolean(activeFlyoutItems || drawerOpen);

  useLayoutEffect(() => {
    if (!anyMenuOpen) {
      setPopoverCoords(null);
      return;
    }
    const anchorKey: ToolType | 'more' | null = drawerOpen ? 'more' : flyoutTool;
    const anchorEl = anchorKey ? buttonRefs.current[anchorKey] : null;
    if (!anchorEl) return;
    const anchorRect = anchorEl.getBoundingClientRect();
    const popRect = popoverRef.current?.getBoundingClientRect();
    setPopoverCoords(
      clampPopoverPosition(
        anchorRect,
        popRect?.width ?? (drawerOpen ? 236 : 220),
        popRect?.height ?? (drawerOpen ? 360 : 180),
        popoverSide
      )
    );
  }, [anyMenuOpen, drawerOpen, flyoutTool, popoverSide]);

  useEffect(() => {
    if (!anyMenuOpen) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation();
        closeMenus();
      }
    };

    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (!target) return;
      if (popoverRef.current?.contains(target)) return;
      const anchorKey: ToolType | 'more' | null = drawerOpen ? 'more' : flyoutTool;
      if (anchorKey && buttonRefs.current[anchorKey]?.contains(target)) return;
      closeMenus();
    };

    const handlePointerMove = (event: PointerEvent) => {
      if (!openedByHoldRef.current) return;
      const el = document.elementFromPoint(event.clientX, event.clientY) as HTMLElement | null;
      const itemBtn = el?.closest('[data-flyout-item-id]') as HTMLElement | null;
      const nextId = itemBtn?.dataset.flyoutItemId ?? null;
      setHoveredItemId((cur) => (cur === nextId ? cur : nextId));
    };

    const handlePointerUp = (event: PointerEvent) => {
      if (!openedByHoldRef.current) return;
      openedByHoldRef.current = false;
      const el = document.elementFromPoint(event.clientX, event.clientY) as HTMLElement | null;
      const itemBtn = el?.closest('[data-flyout-item-id]') as HTMLElement | null;
      const targetId = itemBtn?.dataset.flyoutItemId ?? hoveredItemIdRef.current;
      if (targetId && activeFlyoutItems) {
        const matched = activeFlyoutItems.find((item) => item.id === targetId);
        if (matched) {
          matched.onSelect();
          closeMenus();
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown, true);
    window.addEventListener('pointerdown', handlePointerDown, true);
    window.addEventListener('pointermove', handlePointerMove, true);
    window.addEventListener('pointerup', handlePointerUp, true);
    return () => {
      window.removeEventListener('keydown', handleKeyDown, true);
      window.removeEventListener('pointerdown', handlePointerDown, true);
      window.removeEventListener('pointermove', handlePointerMove, true);
      window.removeEventListener('pointerup', handlePointerUp, true);
    };
  }, [activeFlyoutItems, anyMenuOpen, closeMenus, drawerOpen, flyoutTool]);

  useEffect(() => () => clearHoldTimer(), [clearHoldTimer]);

  const handleToolPointerDown = (
    event: ReactPointerEvent<HTMLButtonElement>,
    id: ToolType,
    hasFlyout: boolean
  ) => {
    if (!hasFlyout || event.button !== 0) return;
    clearHoldTimer();
    openedByHoldRef.current = false;
    holdTimerRef.current = window.setTimeout(() => {
      holdTimerRef.current = null;
      openedByHoldRef.current = true;
      setHoveredItemId(null);
      setDrawerOpen(false);
      setFlyoutTool(id);
    }, HOLD_DELAY_MS);
  };

  const resolveDynamicIcon = (def: ToolButtonDef): { Icon: ToolbarIcon; title: string } => {
    if (def.id === 'blob') {
      const preset = SHAPE_PRESET_ICONS[smartShapePreset];
      return {
        Icon: preset.Icon,
        title: `${preset.label} [${def.shortcut}] — удерживайте для выбора фигуры`,
      };
    }
    if (def.id === 'text') {
      return textToolMode === 'path'
        ? {
            Icon: Spline,
            title: `Текст по контуру [${def.shortcut}] — удерживайте для выбора режима`,
          }
        : {
            Icon: Type,
            title: `${def.label} [${def.shortcut}] — удерживайте для выбора режима`,
          };
    }
    if (def.id === 'knife') {
      return knifeToolMode === 'scissors'
        ? {
            Icon: Split,
            title: `Ножницы (разрез точки) [${def.shortcut}] — удерживайте для смены`,
          }
        : {
            Icon: Scissors,
            title: `${def.label} [${def.shortcut}] — удерживайте для смены`,
          };
    }
    return { Icon: def.Icon, title: `${def.label} [${def.shortcut}]` };
  };

  const extendedSections: Array<{ title: string; items: SubToolAction[] }> = useMemo(
    () => [
      {
        title: 'Фигуры (B)',
        items: subToolsByTool.blob ?? [],
      },
      {
        title: 'Текст и кривые (T)',
        items: subToolsByTool.text ?? [],
      },
      {
        title: 'Резка и рисование',
        items: [
          ...(subToolsByTool.knife ?? []),
          {
            id: 'extra:shapeBuilder',
            label: 'Конструктор фигур',
            shortcut: 'M',
            Icon: Combine,
            active: activeTool === 'shapeBuilder',
            onSelect: () => onSelectTool('shapeBuilder'),
          },
          {
            id: 'extra:pen',
            label: 'Перо (кривые Безье)',
            shortcut: 'P',
            Icon: PenTool,
            active: activeTool === 'pen',
            onSelect: () => onSelectTool('pen'),
          },
          {
            id: 'extra:pencil',
            label: 'Карандаш (от руки)',
            shortcut: 'N',
            Icon: Pencil,
            active: activeTool === 'pencil',
            onSelect: () => onSelectTool('pencil'),
          },
          {
            id: 'extra:eyedropper',
            label: 'Пипетка (взять стиль)',
            shortcut: 'E',
            Icon: Pipette,
            active: activeTool === 'eyedropper',
            onSelect: () => onSelectTool('eyedropper'),
          },
        ],
      },
    ],
    [activeTool, onSelectTool, subToolsByTool]
  );

  const btnDim = 'h-8 w-8';
  const iconDim = size === 'large' ? 'h-[17px] w-[17px]' : 'h-4 w-4';
  const secondaryToolActive = SECONDARY_TOOL_IDS.has(activeTool);

  const renderToolButton = (def: ToolButtonDef) => {
    const { id } = def;
    const active = activeTool === id;
    const hasFlyout = Boolean(subToolsByTool[id]);
    const { Icon, title } = resolveDynamicIcon(def);
    return (
      <button
        key={id}
        ref={(el) => {
          buttonRefs.current[id] = el;
        }}
        type="button"
        data-tour={`tool.${id}`}
        onPointerDown={(e) => handleToolPointerDown(e, id, hasFlyout)}
        onPointerUp={clearHoldTimer}
        onPointerCancel={clearHoldTimer}
        onClick={() => {
          clearHoldTimer();
          if (openedByHoldRef.current) {
            openedByHoldRef.current = false;
            return;
          }
          closeMenus();
          onSelectTool(id);
        }}
        onContextMenu={
          hasFlyout
            ? (e) => {
                e.preventDefault();
                e.stopPropagation();
                clearHoldTimer();
                openedByHoldRef.current = false;
                setDrawerOpen(false);
                setFlyoutTool((prev) => (prev === id ? null : id));
              }
            : undefined
        }
        title={title}
        aria-haspopup={hasFlyout ? 'menu' : undefined}
        aria-expanded={hasFlyout ? flyoutTool === id : undefined}
        className={`ui-press relative flex ${btnDim} items-center justify-center rounded-lg transition-colors ${
          active
            ? 'bg-[var(--tool-active-bg)] text-[var(--tool-active-fg)]'
            : 'text-paper-muted hover:bg-ui-control hover:text-paper-ink'
        }`}
      >
        <Icon className={iconDim} strokeWidth={1.65} />
        {hasFlyout && (
          <svg
            aria-hidden="true"
            viewBox="0 0 6 6"
            className={`pointer-events-none absolute bottom-1 right-1 h-1.5 w-1.5 ${
              active ? 'text-[var(--tool-active-fg)] opacity-75' : 'text-paper-muted opacity-65'
            }`}
          >
            <polygon points="6,0 6,6 0,6" fill="currentColor" />
          </svg>
        )}
      </button>
    );
  };

  const isHorizontal = orientation === 'horizontal';
  const sepCls = isHorizontal
    ? 'mx-1 h-5 w-px bg-[var(--border-subtle)]'
    : 'my-1 h-px w-5 bg-[var(--border-subtle)]';

  return (
    <aside
      data-tour="toolbar.root"
      className={`flex shrink-0 items-center rounded-xl border bg-[var(--bg-panel)] ${
        floating
          ? 'border-[var(--border-active)]'
          : 'border-[var(--border-subtle)]'
      } ${
        isHorizontal
          ? 'h-12 w-max flex-row gap-1 px-2'
          : `w-12 flex-col overflow-y-auto py-1.5 ${floating ? 'max-h-[calc(100vh-5rem)] gap-1' : 'h-full justify-between'}`
      }`}
    >
      <div className={`flex items-center ${isHorizontal ? 'flex-row gap-1' : 'flex-col gap-0.5'}`}>
        {onGripPointerDown && (
          <div
            role="button"
            tabIndex={-1}
            aria-label="Переместить панель инструментов"
            title="Потяните, чтобы перенести панель инструментов куда угодно · Двойной клик — открепить/повернуть"
            onPointerDown={onGripPointerDown}
            onDoubleClick={onGripDoubleClick}
            className={`group flex shrink-0 cursor-grab touch-none items-center justify-center active:cursor-grabbing ${
              isHorizontal ? 'mr-0.5 h-7 w-3' : 'mb-0.5 h-3 w-7'
            }`}
          >
            <span
              className={`rounded-full bg-paper-muted/35 transition-colors group-hover:bg-paper-ink/70 ${
                isHorizontal ? 'h-5 w-1' : 'h-1 w-5'
              }`}
            />
          </div>
        )}
        {GROUP_1_TOOLS.map(renderToolButton)}

        <span className={sepCls} />

        {GROUP_2_TOOLS.map(renderToolButton)}

        <button
          type="button"
          onClick={() => {
            closeMenus();
            onPlaceImage();
          }}
          title="Изображение · I"
          className={`relative flex ${btnDim} items-center justify-center rounded-lg text-paper-muted transition-colors hover:bg-ui-control hover:text-paper-ink`}
        >
          <ImagePlus className={iconDim} strokeWidth={1.65} />
        </button>

        {onOpenQrModal && (
          <button
            type="button"
            onClick={() => {
              closeMenus();
              onOpenQrModal();
            }}
            title="Вставить векторный QR-код"
            className={`relative flex ${btnDim} items-center justify-center rounded-lg text-paper-muted transition-colors hover:bg-ui-control hover:text-paper-ink`}
          >
            <QrCode className={iconDim} strokeWidth={1.65} />
          </button>
        )}

        {onOpenIconCatalog && (
          <button
            type="button"
            onClick={() => {
              closeMenus();
              onOpenIconCatalog('icons');
            }}
            aria-label="Иконки и фигуры"
            title="Иконки и фигуры"
            className={`relative flex ${btnDim} items-center justify-center rounded-lg text-paper-muted transition-colors hover:bg-ui-control hover:text-paper-ink`}
          >
            <Shapes className={iconDim} strokeWidth={1.65} />
          </button>
        )}

        <span className={sepCls} />

        {GROUP_3_TOOLS.map(renderToolButton)}

        <button
          ref={(el) => {
            buttonRefs.current.more = el;
          }}
          type="button"
          data-tour="toolbar.more"
          aria-label="Расширенные инструменты"
          aria-haspopup="menu"
          aria-expanded={drawerOpen}
          onClick={() => {
            setFlyoutTool(null);
            setDrawerOpen((prev) => !prev);
          }}
          onContextMenu={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setFlyoutTool(null);
            setDrawerOpen((prev) => !prev);
          }}
          title="Ещё инструменты (Карандаш · N, Конструктор · M, Нож · C)"
          className={`flex ${btnDim} items-center justify-center rounded-lg transition-colors ${
            secondaryToolActive
              ? 'bg-[var(--tool-active-bg)] text-[var(--tool-active-fg)]'
              : drawerOpen
                ? 'bg-ui-control text-paper-ink'
                : 'text-paper-muted hover:bg-ui-control hover:text-paper-ink'
          }`}
        >
          <MoreHorizontal className={iconDim} strokeWidth={1.65} />
        </button>
      </div>

      <div className={`flex items-center ${isHorizontal ? 'flex-row gap-1' : 'flex-col gap-0.5'}`}>
        <span className={sepCls} />
        <button
          type="button"
          data-tour="toolbar.snap"
          onClick={onToggleSnap}
          title="Привязка и направляющие (Ctrl+Shift+')"
          aria-pressed={snapEnabled}
          className={`flex ${btnDim} items-center justify-center rounded-lg transition-colors ${
            snapEnabled
              ? 'bg-paper-accent/18 text-paper-ink ring-1 ring-inset ring-paper-border'
              : 'text-paper-muted hover:bg-ui-control hover:text-paper-ink'
          }`}
        >
          <Magnet className={iconDim} strokeWidth={1.65} />
        </button>
        <button
          type="button"
          data-tour="toolbar.grid"
          onClick={onToggleGrid}
          title="Сетка холста (Ctrl+')"
          aria-pressed={showGrid}
          className={`flex ${btnDim} items-center justify-center rounded-lg transition-colors ${
            showGrid
              ? 'bg-paper-accent/18 text-paper-ink ring-1 ring-inset ring-paper-border'
              : 'text-paper-muted hover:bg-ui-control hover:text-paper-ink'
          }`}
        >
          <Grid3x3 className={iconDim} strokeWidth={1.65} />
        </button>
        {onToggleRulers && (
          <button
            type="button"
            onClick={onToggleRulers}
            title="Линейки (Ctrl+R)"
            aria-pressed={showRulers}
            className={`flex ${btnDim} items-center justify-center rounded-lg transition-colors ${
              showRulers
                ? 'bg-paper-accent/18 text-paper-ink ring-1 ring-inset ring-paper-border'
                : 'text-paper-muted hover:bg-ui-control hover:text-paper-ink'
            }`}
          >
            <Ruler className={iconDim} strokeWidth={1.65} />
          </button>
        )}
        {onTogglePrintMarks && (
          <button
            type="button"
            onClick={onTogglePrintMarks}
            title="Вылеты и зоны печати"
            aria-pressed={showPrintMarks}
            className={`flex ${btnDim} items-center justify-center rounded-lg transition-colors ${
              showPrintMarks
                ? 'bg-paper-accent/18 text-paper-ink ring-1 ring-inset ring-paper-border'
                : 'text-paper-muted hover:bg-ui-control hover:text-paper-ink'
            }`}
          >
            <Crop className={iconDim} strokeWidth={1.65} />
          </button>
        )}
        {onToggleOutline && (
          <button
            type="button"
            onClick={onToggleOutline}
            title="Каркас (Ctrl+Y)"
            aria-pressed={outlineMode}
            className={`flex ${btnDim} items-center justify-center rounded-lg transition-colors ${
              outlineMode
                ? 'bg-paper-accent/18 text-paper-ink ring-1 ring-inset ring-paper-border'
                : 'text-paper-muted hover:bg-ui-control hover:text-paper-ink'
            }`}
          >
            <Scan className={iconDim} strokeWidth={1.65} />
          </button>
        )}
        <button
          type="button"
          onClick={() => {
            closeMenus();
            if (onToggleHand) {
              onToggleHand();
            } else {
              onSelectTool('hand');
            }
          }}
          title={
            activeTool === 'hand'
              ? 'Рука активна — нажмите снова или H, чтобы вернуться к предыдущему инструменту'
              : 'Рука — перетаскивать холст (H)'
          }
          aria-pressed={activeTool === 'hand'}
          className={`flex ${btnDim} items-center justify-center rounded-lg transition-colors ${
            activeTool === 'hand'
              ? 'bg-paper-accent/18 text-paper-ink ring-1 ring-inset ring-paper-border'
              : 'text-paper-muted hover:bg-ui-control hover:text-paper-ink'
          }`}
        >
          <Hand className={iconDim} strokeWidth={1.65} />
        </button>
        <button
          type="button"
          onClick={() => onSelectTool('zoom')}
          title="Лупа — клик: приблизить, Alt+клик: отдалить, рамка: область (Z)"
          aria-pressed={activeTool === 'zoom'}
          className={`flex ${btnDim} items-center justify-center rounded-lg transition-colors ${
            activeTool === 'zoom'
              ? 'bg-paper-accent/18 text-paper-ink ring-1 ring-inset ring-paper-border'
              : 'text-paper-muted hover:bg-ui-control hover:text-paper-ink'
          }`}
        >
          <ZoomIn className={iconDim} strokeWidth={1.65} />
        </button>
        <button
          type="button"
          data-tour="toolbar.fit"
          onClick={onFitArtboard}
          title="Вписать артборд (Ctrl+0)"
          className={`flex ${btnDim} items-center justify-center rounded-lg text-paper-muted transition-colors hover:bg-ui-control hover:text-paper-ink`}
        >
          <Maximize2 className={iconDim} strokeWidth={1.65} />
        </button>
      </div>

      {anyMenuOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={popoverRef}
            role="menu"
            aria-label={drawerOpen ? 'Расширенные инструменты' : 'Варианты инструмента'}
            data-toolbar-popover="true"
            style={{
              left: popoverCoords ? `${popoverCoords.left}px` : '-9999px',
              top: popoverCoords ? `${popoverCoords.top}px` : '-9999px',
            }}
            className="animate-menu-in fixed z-[80] min-w-[228px] max-w-[264px] rounded-xl border border-paper-border bg-paper-panel p-1.5 text-[12px] text-paper-ink ui-surface-shadow"
          >
            {drawerOpen ? (
              <div className="flex flex-col gap-2">
                {extendedSections.map((section, sectionIdx) => (
                  <div
                    key={section.title}
                    className={sectionIdx > 0 ? 'border-t border-paper-border pt-1.5' : ''}
                  >
                    <div className="px-2 pb-1 text-[10px] font-semibold uppercase tracking-wider text-paper-muted">
                      {section.title}
                    </div>
                    <div className="flex flex-col gap-0.5">
                      {section.items.map((item) => {
                        const isFocused =
                          hoveredItemId === item.id ||
                          (hoveredItemId === null && Boolean(item.active));
                        return (
                          <button
                            key={item.id}
                            type="button"
                            role="menuitem"
                            data-flyout-item-id={item.id}
                            onPointerEnter={() => setHoveredItemId(item.id)}
                            onPointerLeave={() =>
                              setHoveredItemId((cur) => (cur === item.id ? null : cur))
                            }
                            onClick={() => {
                              item.onSelect();
                              closeMenus();
                            }}
                            className={`flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left transition-colors ${
                              isFocused
                                ? 'bg-paper-hover font-medium text-paper-ink'
                                : 'text-paper-ink'
                            }`}
                          >
                            <span className="flex min-w-0 items-center gap-2">
                              <item.Icon className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
                              <span className="truncate">{item.label}</span>
                            </span>
                            <span className="flex shrink-0 items-center gap-1.5">
                              {item.active && (
                                <Check className="h-3 w-3 text-paper-ink" strokeWidth={2.25} />
                              )}
                              {item.shortcut && (
                                <span className="font-display text-[10px] text-paper-muted">
                                  {item.shortcut}
                                </span>
                              )}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="flex flex-col gap-0.5">
                {activeFlyoutItems?.map((item) => {
                  const isFocused =
                    hoveredItemId === item.id ||
                    (hoveredItemId === null && Boolean(item.active));
                  return (
                    <button
                      key={item.id}
                      type="button"
                      role="menuitem"
                      data-flyout-select="true"
                      data-flyout-item-id={item.id}
                      onPointerEnter={() => setHoveredItemId(item.id)}
                      onPointerLeave={() =>
                        setHoveredItemId((cur) => (cur === item.id ? null : cur))
                      }
                      onClick={() => {
                        item.onSelect();
                        closeMenus();
                      }}
                      className={`flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left transition-colors ${
                        isFocused
                          ? 'bg-paper-hover font-medium text-paper-ink'
                          : 'text-paper-ink'
                      }`}
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <item.Icon className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
                        <span className="truncate">{item.label}</span>
                      </span>
                      <span className="flex shrink-0 items-center gap-1.5">
                        {item.active && (
                          <Check className="h-3 w-3 text-paper-ink" strokeWidth={2.25} />
                        )}
                        {item.shortcut && (
                          <span className="font-display text-[10px] text-paper-muted">
                            {item.shortcut}
                          </span>
                        )}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>,
          document.body
        )}
    </aside>
  );
}
