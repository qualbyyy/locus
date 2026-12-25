import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronRight, Lock } from 'lucide-react';
import type { TextCaseMode, TextSplitMode } from '../core/commands';
import type { ExportKind, VectorSaveFormat } from '../core/documentFile';
import { LocusMark } from './LocusMark';
import { isTauri } from '../platform/io';
import type { WarpStyle } from '../core/types';
import type { BooleanOp } from '../engine/booleans';
import type { EffectTarget } from './inspector/InspectorEffects';

export interface MenuBarState {
  hasSelection: boolean;
  hasMultiSelection: boolean;
  hasPathSelection: boolean;
  hasTextSelection: boolean;
  hasImageSelection: boolean;
  hasGroupSelection: boolean;
  canAttachTextToPath: boolean;
  canDetachTextFromPath: boolean;
  canSplitTextChars: boolean;
  canSplitTextLines: boolean;
  hasEffects: boolean;
  canUndo: boolean;
  canRedo: boolean;
  showGrid: boolean;
  showRulers: boolean;
  showGuides: boolean;
  showPrintMarks: boolean;
  snapEnabled: boolean;
  snapToGuides: boolean;
  hasGuides: boolean;
  canCopyGuidesToAllArtboards?: boolean;
  outlineMode: boolean;
  trimView?: boolean;
  presentationMode?: boolean;
  showToolbar: boolean;
  showLayers: boolean;
  showInspector: boolean;
  hasActiveTask?: boolean;
  showTaskPanel?: boolean;
  aiDisabled?: boolean;
}

export interface MenuBarActions {
  onOpenHome?: () => void;
  onNewDocument: () => void;
  onOpenDocument: () => void;
  onSaveDocument: () => void;
  onOpenSaveAs?: (format?: VectorSaveFormat) => void;
  onOpenSnapshots?: () => void;
  onOpenBatchExport?: () => void;
  onOpenQrModal?: () => void;
  onOpenIconCatalog?: () => void;
  onOpenRepeatModal?: () => void;
  onOpenBlendModal?: () => void;
  onOpenPrintCalc?: () => void;
  onOpenMacrosModal?: () => void;
  onOpenClassroomConfig?: () => void;
  onOpenFindReplace?: () => void;
  onOpenRecolor?: () => void;
  onImportImage: () => void;
  onImportSvg: () => void;
  onQuickExportPng: () => void;
  onOpenRasterExport: (format?: 'png' | 'jpg' | 'webp') => void;
  onOpenPrintExport: () => void;
  onExportDocument: (format: ExportKind) => void;
  onExportSelectionSvg: () => void;
  onExportSelectionRaster: () => void;
  onAddArtboard: () => void;
  onOpenDocSetup: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onCut: () => void;
  onCopy: () => void;
  onCopySvg: () => void;
  onPaste: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
  onGroup: () => void;
  onUngroup: () => void;
  onToggleLock: () => void;
  onUploadFont: () => void;
  onOpenSettings: () => void;
  onOpenTutorial: () => void;
  onOpenShortcuts: () => void;
  onOpenAbout: () => void;
  onRotateBy: (deg: number) => void;
  onFlip: (axis: 'horizontal' | 'vertical') => void;
  onReorder: (mode: 'front' | 'forward' | 'backward' | 'back') => void;
  onBooleanOp: (op: BooleanOp) => void;
  onOffsetPath: () => void;
  onOutlineStroke: () => void;
  onSimplifyPath: () => void;
  onCreateClipMask: () => void;
  onExpandAppearance: () => void;
  onTraceImage: () => void;
  onConvertToOutlines: () => void;
  onAttachTextToPath: () => void;
  onDetachTextFromPath: () => void;
  onCreateCircleText: () => void;
  onSplitText: (mode: TextSplitMode) => void;
  onTransformTextCase: (mode: TextCaseMode) => void;
  onSelectAll: () => void;
  onDeselect: () => void;
  onInvertSelection: () => void;
  onSelectSimilar: (criterion: 'fill' | 'stroke' | 'type' | 'font') => void;
  onOpenEffect: (target: EffectTarget) => void;
  onClearEffects: () => void;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onFitArtboard: () => void;
  onZoomToSelection: () => void;
  onResetZoom100: () => void;
  onToggleGrid: () => void;
  onToggleRulers: () => void;
  onToggleGuides: () => void;
  onTogglePrintMarks: () => void;
  onToggleSnap: () => void;
  onToggleSnapToGuides: () => void;
  onClearGuides: () => void;
  onCopyGuidesToAllArtboards?: () => void;
  onToggleOutline: () => void;
  onToggleTrimView?: () => void;
  onTogglePresentationMode?: () => void;
  onToggleToolbar: () => void;
  onToggleLayers: () => void;
  onToggleInspector: () => void;
  onOpenCommandBar: () => void;
  onRunPreflight: () => void;
  onOpenTaskBuilder?: () => void;
  onOpenLibraryManager?: () => void;
  onToggleTaskPanel?: () => void;
  onOpenSubmitWork?: () => void;
  onOpenReviewBatch?: () => void;
  onLockedFeature?: (featureName: string) => void;
}

type MenuItem =
  | { type: 'sep' }
  | {
      type?: 'item';
      label: string;
      shortcut?: string;
      disabled?: boolean;
      locked?: boolean;
      checked?: boolean;
      onClick?: () => void;
      submenu?: MenuItem[];
    };

interface MenuGroup {
  id: string;
  label: string;
  items: MenuItem[];
}

const WARP_MENU_ITEMS: Array<{ style: WarpStyle; label: string }> = [
  { style: 'flag', label: 'Флаг (Flag)…' },
  { style: 'wave', label: 'Волна (Wave)…' },
  { style: 'arc', label: 'Дуга (Arc)…' },
  { style: 'arch', label: 'Арка (Arch)…' },
  { style: 'bulge', label: 'Выпуклость (Bulge)…' },
  { style: 'fisheye', label: 'Рыбий глаз (Fisheye)…' },
  { style: 'twist', label: 'Скручивание (Twist)…' },
  { style: 'squeeze', label: 'Сжатие (Squeeze)…' },
  { style: 'rise', label: 'Подъём (Rise)…' },
];

function MenuDropdown({
  items,
  onSelectDone,
  className = 'animate-menu-in absolute left-0 top-full z-50 mt-1 min-w-56 rounded-xl border border-paper-border bg-paper-panel py-1 text-[12px] ui-surface-shadow',
}: {
  items: MenuItem[];
  onSelectDone: () => void;
  className?: string;
}) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  return (
    <div className={className}>
      {items.map((item, idx) => {
        if (item.type === 'sep') {
          return <div key={`sep-${idx}`} className="my-1 h-px bg-paper-border" />;
        }

        const hasSub = Boolean(item.submenu && item.submenu.length > 0);
        const subOpen = hasSub && !item.disabled && hoveredIdx === idx;
        return (
          <div
            key={item.label}
            className="relative"
            onMouseEnter={() => setHoveredIdx(idx)}
            onMouseLeave={() => setHoveredIdx((cur) => (cur === idx ? null : cur))}
          >
            <button
              type="button"
              disabled={item.disabled}
              title={item.locked ? 'Недоступно в демо-версии' : undefined}
              onClick={() => {
                if (item.disabled) return;
                if (hasSub) {
                  setHoveredIdx(idx);
                  return;
                }
                item.onClick?.();
                onSelectDone();
              }}
              onKeyDown={(e) => {
                if (hasSub && !item.disabled && e.key === 'ArrowRight') {
                  e.preventDefault();
                  setHoveredIdx(idx);
                } else if (subOpen && e.key === 'ArrowLeft') {
                  e.preventDefault();
                  setHoveredIdx(null);
                }
              }}
              className={`flex w-full items-center justify-between gap-4 px-3 py-1.5 text-left hover:bg-paper-hover disabled:cursor-default disabled:opacity-40 disabled:hover:bg-transparent ${
                item.locked ? 'text-paper-muted' : 'text-paper-ink'
              }`}
            >
              <span className="flex items-center gap-2 whitespace-nowrap">
                {item.checked !== undefined && (
                  <span className="flex h-3.5 w-3.5 items-center justify-center text-paper-accent">
                    {item.checked && <Check className="h-3.5 w-3.5" strokeWidth={2.2} />}
                  </span>
                )}
                <span>{item.label}</span>
              </span>
              {hasSub ? (
                <ChevronRight className="h-3.5 w-3.5 text-paper-muted" strokeWidth={1.75} />
              ) : item.locked ? (
                <Lock className="h-3 w-3 shrink-0 text-paper-muted" strokeWidth={1.8} />
              ) : (
                item.shortcut && (
                  <span className="font-display text-[10px] text-paper-muted">
                    {item.shortcut}
                  </span>
                )
              )}
            </button>

            {subOpen && item.submenu && (
              <div className="absolute left-full top-0 z-50 pl-1">
                <MenuDropdown
                  items={item.submenu}
                  onSelectDone={onSelectDone}
                  className="animate-menu-in min-w-52 rounded-xl border border-paper-border bg-paper-panel py-1 text-[12px] ui-surface-shadow"
                />
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

export function MenuBar({
  state,
  actions,
  compact = false,
}: {
  state: MenuBarState;
  actions: MenuBarActions;
  compact?: boolean;
}) {
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [compactOpen, setCompactOpen] = useState(false);
  const rootRef = useRef<HTMLElement | null>(null);
  const hoverSwitchedRef = useRef(false);

  useEffect(() => {
    if (!openMenuId && !compactOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpenMenuId(null);
        setCompactOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setOpenMenuId(null);
        setCompactOpen(false);
      }
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [openMenuId, compactOpen]);

  const menus: MenuGroup[] = useMemo(
    () => [
      {
        id: 'file',
        label: 'Файл',
        items: [
          ...(actions.onOpenHome
            ? [{ label: 'Домашний экран', onClick: actions.onOpenHome }]
            : []),
          { label: 'Новый…', shortcut: isTauri() ? 'Ctrl+N' : undefined, onClick: actions.onNewDocument },
          {
            label: isTauri()
              ? 'Открыть (.locus, .svg, .ai, .fig)…'
              : 'Открыть (.locus, .svg)…',
            shortcut: 'Ctrl+O',
            onClick: actions.onOpenDocument,
          },
          { type: 'sep' },
          { label: 'Сохранить', shortcut: 'Ctrl+S', onClick: actions.onSaveDocument },
          { label: 'Сохранить как…', shortcut: 'Ctrl+Shift+S', onClick: () => actions.onOpenSaveAs?.('locus') },
          { label: 'Снимки версий…', onClick: () => actions.onOpenSnapshots?.() },
          { label: 'Вставить QR-код (вектор)…', onClick: () => actions.onOpenQrModal?.() },
          { label: 'Иконки и фигуры…', onClick: () => actions.onOpenIconCatalog?.() },
          ...(actions.onOpenSubmitWork
            ? [
                isTauri()
                  ? { label: 'Сдать преподавателю…', onClick: actions.onOpenSubmitWork }
                  : {
                      label: 'Сдать преподавателю…',
                      locked: true,
                      onClick: () => actions.onLockedFeature?.('Сдать преподавателю'),
                    },
              ]
            : []),
          ...(actions.onOpenReviewBatch
            ? [
                isTauri()
                  ? {
                      label: 'Проверить работы (стопка .locus)…',
                      onClick: actions.onOpenReviewBatch,
                    }
                  : {
                      label: 'Проверить работы (стопка .locus)…',
                      locked: true,
                      onClick: () =>
                        actions.onLockedFeature?.('Проверка работ студентов'),
                    },
              ]
            : []),
          { label: 'Импорт изображения…', onClick: actions.onImportImage },
          { label: 'Импорт SVG (вектор)…', onClick: actions.onImportSvg },
          { type: 'sep' },
          {
            label: 'Экспорт',
            submenu: [
              { label: 'Быстрый экспорт PNG', onClick: actions.onQuickExportPng },
              {
                label: 'Экспорт в растр (PNG / JPG / WebP)…',
                shortcut: 'Ctrl+Shift+E',
                onClick: () => actions.onOpenRasterExport('png'),
              },
              {
                label: 'Экспорт в WebP…',
                onClick: () => actions.onOpenRasterExport('webp'),
              },
              {
                label: 'Пакетный экспорт (.zip)…',
                onClick: () => actions.onOpenBatchExport?.(),
              },
              { type: 'sep' },
              { label: 'Вектор SVG (.svg)…', onClick: () => (actions.onOpenSaveAs ? actions.onOpenSaveAs('svg') : actions.onExportDocument('svg')) },
              isTauri()
                ? { label: 'Figma (.fig)…', onClick: () => (actions.onOpenSaveAs ? actions.onOpenSaveAs('fig') : actions.onExportDocument('fig')) }
                : {
                    label: 'Figma (.fig)…',
                    locked: true,
                    onClick: () => actions.onLockedFeature?.('Экспорт в Figma (.fig)'),
                  },
              isTauri()
                ? { label: 'Photoshop PSD (.psd)', onClick: () => actions.onExportDocument('psd') }
                : {
                    label: 'Photoshop PSD (.psd)',
                    locked: true,
                    onClick: () => actions.onLockedFeature?.('Экспорт в Photoshop PSD'),
                  },
              isTauri()
                ? { label: 'Adobe Illustrator (.ai)…', onClick: () => (actions.onOpenSaveAs ? actions.onOpenSaveAs('ai') : actions.onExportDocument('ai')) }
                : {
                    label: 'Adobe Illustrator (.ai)…',
                    locked: true,
                    onClick: () => actions.onLockedFeature?.('Экспорт в Adobe Illustrator'),
                  },
              isTauri()
                ? { label: 'Печатный PDF (для типографии)…', onClick: actions.onOpenPrintExport }
                : {
                    label: 'Печатный PDF (для типографии)…',
                    locked: true,
                    onClick: () =>
                      actions.onLockedFeature?.('Печатный PDF (для типографии)'),
                  },
              { type: 'sep' },
              {
                label: 'Выделенное в SVG…',
                disabled: !state.hasSelection,
                onClick: actions.onExportSelectionSvg,
              },
              {
                label: 'Выделенное в PNG/JPG/WebP…',
                disabled: !state.hasSelection,
                onClick: actions.onExportSelectionRaster,
              },
            ],
          },
          { type: 'sep' },
          { label: 'Добавить артборд', onClick: actions.onAddArtboard },
          { label: 'Параметры документа…', onClick: actions.onOpenDocSetup },
          { label: 'Проверка макета (Preflight)…', onClick: actions.onRunPreflight },
          ...(actions.onOpenTaskBuilder || (isTauri() && actions.onOpenLibraryManager)
            ? [
                { type: 'sep' as const },
                ...(actions.onOpenTaskBuilder
                  ? [
                      isTauri()
                        ? { label: 'Создать задание (.locus-task)…', onClick: actions.onOpenTaskBuilder }
                        : {
                            label: 'Создать задание (.locus-task)…',
                            locked: true,
                            onClick: () => actions.onLockedFeature?.('Конструктор заданий'),
                          },
                    ]
                  : []),
                ...(isTauri() && actions.onOpenLibraryManager
                  ? [{ label: 'Управление практикумами и демо…', onClick: actions.onOpenLibraryManager }]
                  : []),
              ]
            : []),
        ],
      },
      {
        id: 'edit',
        label: 'Правка',
        items: [
          { label: 'Отменить', shortcut: 'Ctrl+Z', disabled: !state.canUndo, onClick: actions.onUndo },
          { label: 'Повторить', shortcut: 'Ctrl+Shift+Z', disabled: !state.canRedo, onClick: actions.onRedo },
          { type: 'sep' },
          { label: 'Вырезать', shortcut: 'Ctrl+X', disabled: !state.hasSelection, onClick: actions.onCut },
          { label: 'Копировать', shortcut: 'Ctrl+C', disabled: !state.hasSelection, onClick: actions.onCopy },
          {
            label: 'Копировать как SVG',
            shortcut: 'Ctrl+Shift+C',
            disabled: !state.hasSelection,
            onClick: actions.onCopySvg,
          },
          { label: 'Вставить', shortcut: 'Ctrl+V', onClick: actions.onPaste },
          { label: 'Дублировать', shortcut: 'Ctrl+D', disabled: !state.hasSelection, onClick: actions.onDuplicate },
          { label: 'Удалить', shortcut: 'Del', disabled: !state.hasSelection, onClick: actions.onDelete },
          { label: 'Найти и заменить текст…', shortcut: 'Ctrl+F', onClick: () => actions.onOpenFindReplace?.() },
          { label: 'Перекрасить макет…', onClick: () => actions.onOpenRecolor?.() },
          { type: 'sep' },
          { label: 'Настройки…', shortcut: 'Ctrl+,', onClick: actions.onOpenSettings },
        ],
      },
      {
        id: 'object',
        label: 'Объект',
        items: [
          {
            label: 'Трансформация',
            disabled: !state.hasSelection,
            submenu: [
              { label: 'Повернуть на 90° по час.', onClick: () => actions.onRotateBy(90) },
              { label: 'Повернуть на 90° против час.', onClick: () => actions.onRotateBy(-90) },
              { type: 'sep' },
              { label: 'Отразить по горизонтали', onClick: () => actions.onFlip('horizontal') },
              { label: 'Отразить по вертикали', onClick: () => actions.onFlip('vertical') },
            ],
          },
          {
            label: 'Порядок',
            disabled: !state.hasSelection,
            submenu: [
              { label: 'На передний план', shortcut: 'Ctrl+Shift+]', onClick: () => actions.onReorder('front') },
              { label: 'Вперёд', shortcut: 'Ctrl+]', onClick: () => actions.onReorder('forward') },
              { label: 'Назад', shortcut: 'Ctrl+[', onClick: () => actions.onReorder('backward') },
              { label: 'На задний план', shortcut: 'Ctrl+Shift+[', onClick: () => actions.onReorder('back') },
            ],
          },
          { type: 'sep' },
          { label: 'Сгруппировать', shortcut: 'Ctrl+G', disabled: !state.hasSelection, onClick: actions.onGroup },
          { label: 'Разгруппировать', shortcut: 'Ctrl+Shift+G', disabled: !state.hasGroupSelection, onClick: actions.onUngroup },
          ...(actions.onOpenRepeatModal
            ? [{ label: 'Повтор и зеркало…', disabled: !state.hasSelection, onClick: () => actions.onOpenRepeatModal?.() }]
            : []),
          ...(actions.onOpenBlendModal
            ? [{ label: 'Переход (Blend)…', disabled: !state.hasMultiSelection, onClick: () => actions.onOpenBlendModal?.() }]
            : []),
          { label: 'Заблокировать / разблокировать', shortcut: 'Ctrl+L', disabled: !state.hasSelection, onClick: actions.onToggleLock },
          { type: 'sep' },
          {
            label: 'Обработка контуров',
            disabled: !state.hasMultiSelection,
            submenu: [
              { label: 'Объединить (Unite)', onClick: () => actions.onBooleanOp('unite') },
              { label: 'Вычесть (Subtract)', onClick: () => actions.onBooleanOp('subtract') },
              { label: 'Пересечение (Intersect)', onClick: () => actions.onBooleanOp('intersect') },
              { label: 'Исключить (Exclude)', onClick: () => actions.onBooleanOp('exclude') },
              { label: 'Разделить (Divide)', onClick: () => actions.onBooleanOp('divide') },
            ],
          },
          { label: 'Сместить контур (+8 px)', disabled: !state.hasPathSelection, onClick: actions.onOffsetPath },
          { label: 'Преобразовать обводку в кривую', disabled: !state.hasPathSelection, onClick: actions.onOutlineStroke },
          { label: 'Упростить контур', disabled: !state.hasPathSelection, onClick: actions.onSimplifyPath },
          { type: 'sep' },
          { label: 'Создать обтравочную маску', disabled: !state.hasMultiSelection, onClick: actions.onCreateClipMask },
          { label: 'Разобрать оформление (Expand)', disabled: !state.hasPathSelection, onClick: actions.onExpandAppearance },
          { label: 'Векторизовать изображение (Image Trace)', disabled: !state.hasImageSelection, onClick: actions.onTraceImage },
          { type: 'sep' },
          { label: 'Вставить QR-код (вектор)…', onClick: () => actions.onOpenQrModal?.() },
          { label: 'Иконки и фигуры…', onClick: () => actions.onOpenIconCatalog?.() },
        ],
      },
      {
        id: 'text',
        label: 'Текст',
        items: [
          { label: 'Создать текст по кругу', onClick: actions.onCreateCircleText },
          {
            label: 'Пустить текст по контуру',
            disabled: !state.canAttachTextToPath && !state.hasPathSelection,
            onClick: actions.onAttachTextToPath,
          },
          {
            label: 'Открепить текст от контура',
            disabled: !state.canDetachTextFromPath,
            onClick: actions.onDetachTextFromPath,
          },
          { type: 'sep' },
          { label: 'Разбить на буквы', disabled: !state.canSplitTextChars, onClick: () => actions.onSplitText('chars') },
          { label: 'Разбить на строки', disabled: !state.canSplitTextLines, onClick: () => actions.onSplitText('lines') },
          { label: 'Перевести текст в фигуры', disabled: !state.hasTextSelection, onClick: actions.onConvertToOutlines },
          { type: 'sep' },
          {
            label: 'Регистр',
            disabled: !state.hasTextSelection,
            submenu: [
              { label: 'ВЕРХНИЙ РЕГИСТР', onClick: () => actions.onTransformTextCase('upper') },
              { label: 'нижний регистр', onClick: () => actions.onTransformTextCase('lower') },
              { label: 'Каждое Слово С Заглавной', onClick: () => actions.onTransformTextCase('title') },
            ],
          },
          { type: 'sep' },
          { label: 'Загрузить шрифт…', onClick: actions.onUploadFont },
        ],
      },
      {
        id: 'select',
        label: 'Выделение',
        items: [
          { label: 'Выделить всё', shortcut: 'Ctrl+A', onClick: actions.onSelectAll },
          { label: 'Снять выделение', shortcut: 'Esc', disabled: !state.hasSelection, onClick: actions.onDeselect },
          { label: 'Инвертировать выделение', onClick: actions.onInvertSelection },
          { type: 'sep' },
          {
            label: 'Выделить похожие',
            disabled: !state.hasSelection,
            submenu: [
              { label: 'С тем же цветом заливки', onClick: () => actions.onSelectSimilar('fill') },
              { label: 'С тем же цветом обводки', onClick: () => actions.onSelectSimilar('stroke') },
              { label: 'С тем же шрифтом', onClick: () => actions.onSelectSimilar('font') },
              { label: 'Того же типа слоя', onClick: () => actions.onSelectSimilar('type') },
            ],
          },
        ],
      },
      {
        id: 'effect',
        label: 'Эффекты',
        items: [
          {
            label: 'Размытие',
            submenu: [
              { label: 'Размытие по Гауссу…', onClick: () => actions.onOpenEffect({ kind: 'blur' }) },
              { label: 'Размытие в движении (Motion)…', onClick: () => actions.onOpenEffect({ kind: 'motionBlur' }) },
            ],
          },
          {
            label: 'Свет и тень',
            submenu: [
              { label: 'Падающая тень (Drop Shadow)…', onClick: () => actions.onOpenEffect({ kind: 'dropShadow' }) },
              { label: 'Внутренняя тень (Inner Shadow)…', onClick: () => actions.onOpenEffect({ kind: 'innerShadow' }) },
              { label: 'Внешнее свечение (Outer Glow)…', onClick: () => actions.onOpenEffect({ kind: 'outerGlow' }) },
              { label: 'Внутреннее свечение (Inner Glow)…', onClick: () => actions.onOpenEffect({ kind: 'innerGlow' }) },
              { label: 'Растушёвка краёв (Feather)…', onClick: () => actions.onOpenEffect({ kind: 'feather' }) },
            ],
          },
          {
            label: 'Деформация и форма',
            submenu: [
              {
                label: 'Деформация (Warp)',
                submenu: WARP_MENU_ITEMS.map((w) => ({
                  label: w.label,
                  onClick: () => actions.onOpenEffect({ kind: 'warp', initialWarpStyle: w.style }),
                })),
              },
              { label: 'Зигзаг (Zig Zag)…', onClick: () => actions.onOpenEffect({ kind: 'zigzag' }) },
              { label: 'Загрубление (Roughen)…', onClick: () => actions.onOpenEffect({ kind: 'roughen' }) },
              { label: 'Скругление углов…', onClick: () => actions.onOpenEffect({ kind: 'roundCorners' }) },
              { label: 'Втягивание и раздувание…', onClick: () => actions.onOpenEffect({ kind: 'puckerBloat' }) },
              { label: 'Живой сдвиг (Tweak)…', onClick: () => actions.onOpenEffect({ kind: 'tweak' }) },
              { label: 'Штриховка (Scribble)…', onClick: () => actions.onOpenEffect({ kind: 'scribble' }) },
              { type: 'sep' },
              { label: 'Повтор-трансформация…', onClick: () => actions.onOpenEffect({ kind: 'liveTransform' }) },
              { label: 'Живой сдвиг контура…', onClick: () => actions.onOpenEffect({ kind: 'liveOffset' }) },
            ],
          },
          {
            label: '3D и объём',
            submenu: [
              { label: '3D Поворот (перспектива)…', onClick: () => actions.onOpenEffect({ kind: '3d-rotate' }) },
              { label: '3D Выдавливание (Extrude)…', onClick: () => actions.onOpenEffect({ kind: '3d-extrude' }) },
            ],
          },
          {
            label: 'Цвет и стилизация',
            submenu: [
              { label: 'Цветокоррекция…', onClick: () => actions.onOpenEffect({ kind: 'colorAdjust' }) },
              { label: 'Зерно (Grain)…', onClick: () => actions.onOpenEffect({ kind: 'grain' }) },
              { label: 'Постеризация…', onClick: () => actions.onOpenEffect({ kind: 'posterize' }) },
              { label: 'Дуотон (Duotone)…', onClick: () => actions.onOpenEffect({ kind: 'duotone' }) },
            ],
          },
          { type: 'sep' },
          { label: 'Очистить все эффекты слоя', disabled: !state.hasEffects, onClick: actions.onClearEffects },
        ],
      },
      {
        id: 'view',
        label: 'Просмотр',
        items: [
          { label: 'Увеличить', shortcut: 'Ctrl+=', onClick: actions.onZoomIn },
          { label: 'Уменьшить', shortcut: 'Ctrl+-', onClick: actions.onZoomOut },
          { label: 'Вписать артборд', shortcut: 'Ctrl+0', onClick: actions.onFitArtboard },
          { label: 'Приблизить к выделению', shortcut: 'Ctrl+2', disabled: !state.hasSelection, onClick: actions.onZoomToSelection },
          { label: 'Реальный размер (100%)', shortcut: 'Ctrl+1', onClick: actions.onResetZoom100 },
          { type: 'sep' },
          { label: 'Линейки', shortcut: 'Ctrl+R', checked: state.showRulers, onClick: actions.onToggleRulers },
          { label: 'Показать направляющие', checked: state.showGuides, onClick: actions.onToggleGuides },
          { label: 'Вылеты и зоны печати', checked: state.showPrintMarks, onClick: actions.onTogglePrintMarks },
          { label: 'Привязка к направляющим', checked: state.snapToGuides, onClick: actions.onToggleSnapToGuides },
          { label: 'Очистить направляющие', disabled: !state.hasGuides, onClick: actions.onClearGuides },
          {
            label: 'Копировать направляющие на все артборды',
            disabled: !state.canCopyGuidesToAllArtboards,
            onClick: () => actions.onCopyGuidesToAllArtboards?.(),
          },
          { type: 'sep' },
          { label: 'Показать сетку', shortcut: "Ctrl+'", checked: state.showGrid, onClick: actions.onToggleGrid },
          { label: 'Привязка к объектам', shortcut: "Ctrl+Shift+'", checked: state.snapEnabled, onClick: actions.onToggleSnap },
          { label: 'Режим каркаса (Outline)', shortcut: 'Ctrl+Y', checked: state.outlineMode, onClick: actions.onToggleOutline },
          { label: 'Режим обрезки (Trim View)', shortcut: 'Shift+W', checked: Boolean(state.trimView), onClick: () => actions.onToggleTrimView?.() },
          { label: 'Режим презентации (Чистый холст)', shortcut: 'Tab', checked: Boolean(state.presentationMode), onClick: () => actions.onTogglePresentationMode?.() },
        ],
      },
      {
        id: 'window',
        label: 'Окно',
        items: [
          { label: 'Панель инструментов', checked: state.showToolbar, onClick: actions.onToggleToolbar },
          { label: 'Слои', checked: state.showLayers, onClick: actions.onToggleLayers },
          { label: 'Инспектор', checked: state.showInspector, onClick: actions.onToggleInspector },
          ...(actions.onToggleTaskPanel
            ? [
                isTauri()
                  ? {
                      label: 'Панель задания (Практикум)',
                      checked: Boolean(state.showTaskPanel),
                      disabled: !state.hasActiveTask,
                      onClick: actions.onToggleTaskPanel,
                    }
                  : {
                      label: 'Панель задания (Практикум)',
                      locked: true,
                      onClick: () =>
                        actions.onLockedFeature?.('Практикум и задания'),
                    },
              ]
            : []),
          { type: 'sep' },
          ...(!state.aiDisabled
            ? [{ label: 'Командная строка ИИ', shortcut: 'Ctrl+K', onClick: actions.onOpenCommandBar }]
            : !isTauri()
              ? [
                  {
                    label: 'Командная строка ИИ',
                    locked: true,
                    onClick: () => actions.onLockedFeature?.('ИИ-ассистент'),
                  },
                ]
              : []),
          { label: 'Проверка макета (Preflight)…', onClick: actions.onRunPreflight },
          ...(actions.onOpenPrintCalc
            ? [{ label: 'Калькулятор полиграфиста…', onClick: () => actions.onOpenPrintCalc?.() }]
            : []),
          ...(actions.onOpenMacrosModal
            ? [{ label: 'Свои действия (макросы)…', onClick: () => actions.onOpenMacrosModal?.() }]
            : []),
          ...(actions.onOpenClassroomConfig
            ? [{ label: 'Генератор classroom.json…', onClick: () => actions.onOpenClassroomConfig?.() }]
            : []),
        ],
      },
      {
        id: 'help',
        label: 'Справка',
        items: [
          { label: 'Обучение', shortcut: 'F1', onClick: actions.onOpenTutorial },
          { label: 'Горячие клавиши', onClick: actions.onOpenShortcuts },
          { type: 'sep' },
          { label: 'О приложении', onClick: actions.onOpenAbout },
        ],
      },
    ],
    [actions, state]
  );

  if (compact) {
    return (
      <nav ref={rootRef} className="relative flex items-center">
        <button
          type="button"
          data-tour="menu.root"
          onClick={() => {
            setCompactOpen((prev) => !prev);
            setOpenMenuId(null);
          }}
          title="Меню Locus"
          className={`flex h-7 items-center gap-1.5 rounded-lg px-1.5 text-[12px] font-semibold transition-colors ${
            compactOpen
              ? 'bg-ui-control text-paper-ink'
              : 'text-paper-ink hover:bg-ui-control'
          }`}
        >
          <LocusMark variant="flat" size={17} className="text-[var(--text-primary)]" />
          <span className="hidden font-brand font-bold tracking-tight sm:inline">Locus</span>
          {!isTauri() && (
            <span
              title="Демо в браузере: без ИИ, экспорта AI/FIG/PSD/PDF, практикумов и системных шрифтов"
              className="rounded-full bg-paper-accent px-1.5 py-[1px] text-[9px] font-bold uppercase tracking-[0.06em] leading-tight text-[var(--tool-active-fg)]"
            >
              DEMO
            </span>
          )}
          <ChevronRight
            className={`h-3 w-3 text-paper-muted transition-transform ${compactOpen ? 'rotate-90' : ''}`}
            strokeWidth={1.75}
          />
        </button>

        {compactOpen && (
          <div className="animate-menu-in absolute left-0 top-full z-50 mt-1.5 min-w-44 rounded-xl border border-paper-border bg-paper-panel py-1 text-[12px] ui-surface-shadow">
            {menus.map((menu) => {
              const isOpen = openMenuId === menu.id;
              return (
                <div
                  key={menu.id}
                  className="relative"
                  onMouseEnter={() => setOpenMenuId(menu.id)}
                >
                  <button
                    type="button"
                    data-tour={menu.id === 'effect' ? 'menu.effects' : `menu.${menu.id}`}
                    onClick={() => setOpenMenuId(menu.id)}
                    className={`flex h-7 w-full items-center justify-between gap-3 px-2.5 text-left transition-colors ${
                      isOpen ? 'bg-paper-hover text-paper-ink' : 'text-paper-ink hover:bg-paper-hover'
                    }`}
                  >
                    <span>{menu.label}</span>
                    <ChevronRight className="h-3.5 w-3.5 text-paper-muted" strokeWidth={1.75} />
                  </button>

                  {isOpen && (
                    <MenuDropdown
                      items={menu.items}
                      className="animate-menu-in absolute left-full top-0 z-50 ml-1 min-w-56 rounded-xl border border-paper-border bg-paper-panel py-1 text-[12px] ui-surface-shadow"
                      onSelectDone={() => {
                        setOpenMenuId(null);
                        setCompactOpen(false);
                      }}
                    />
                  )}
                </div>
              );
            })}
          </div>
        )}
      </nav>
    );
  }

  return (
    <nav ref={rootRef} className="flex items-center gap-0.5">
      {menus.map((menu) => {
        const isOpen = openMenuId === menu.id;
        return (
          <div key={menu.id} className="relative">
            <button
              type="button"
              data-tour={menu.id === 'effect' ? 'menu.effects' : `menu.${menu.id}`}
              onClick={() => {
                if (hoverSwitchedRef.current) {
                  hoverSwitchedRef.current = false;
                  setOpenMenuId(menu.id);
                  return;
                }
                setOpenMenuId((cur) => (cur === menu.id ? null : menu.id));
              }}
              onMouseEnter={() => {
                if (openMenuId && openMenuId !== menu.id) {
                  hoverSwitchedRef.current = true;
                  setOpenMenuId(menu.id);
                }
              }}
              onMouseLeave={() => {
                hoverSwitchedRef.current = false;
              }}
              className={`h-7 whitespace-nowrap rounded-lg px-2 text-[12px] transition-colors ${
                isOpen
                  ? 'bg-paper-hover font-medium text-paper-ink'
                  : 'text-paper-ink hover:bg-paper-hover'
              }`}
            >
              {menu.label}
            </button>

            {isOpen && (
              <MenuDropdown
                items={menu.items}
                onSelectDone={() => setOpenMenuId(null)}
              />
            )}
          </div>
        );
      })}
    </nav>
  );
}
