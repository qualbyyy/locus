import {
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignStartHorizontal,
  AlignStartVertical,
  Combine,
  Folder,
  Frame,
  Group,
  Image as ImageIcon,
  LayoutGrid,
  Scissors,
  Shapes,
  Spline,
  SquaresIntersect,
  SquaresSubtract,
  SquaresUnite,
  Type,
  Ungroup,
} from 'lucide-react';
import type { AlignMode } from '../core/commands';
import type { Layer } from '../core/types';
import type { BooleanOp } from '../engine/booleans';

const ICON_BTN_CLS =
  'ui-press flex h-7 w-7 items-center justify-center rounded-lg text-paper-muted transition-colors hover:bg-ui-control hover:text-paper-ink disabled:opacity-35 disabled:hover:bg-transparent';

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

export interface SelectionActionBarProps {
  selectedCount: number;
  selectedObjectName?: string | null;
  selectedObjectType?: Layer['type'] | null;
  hasGroupSelected?: boolean;
  hasTextSelected?: boolean;
  canBoolean?: boolean;
  onGroup?: () => void;
  onUngroup?: () => void;
  onCreateClipMask?: () => void;
  onConvertToOutlines?: () => void;
  onBooleanOp?: (op: BooleanOp) => void;
  onAlign?: (mode: AlignMode) => void;
  onTidyUp?: () => void;
}

export function SelectionActionBar({
  selectedCount,
  selectedObjectName = null,
  selectedObjectType = null,
  hasGroupSelected = false,
  hasTextSelected = false,
  canBoolean = false,
  onGroup,
  onUngroup,
  onCreateClipMask,
  onConvertToOutlines,
  onBooleanOp,
  onAlign,
  onTidyUp,
}: SelectionActionBarProps) {
  const showMulti = selectedCount >= 2;
  const showSingleActions =
    selectedCount === 1 &&
    Boolean(selectedObjectName) &&
    Boolean((hasGroupSelected && onUngroup) || (hasTextSelected && onConvertToOutlines));

  if (!showMulti && !showSingleActions) return null;

  return (
    <div
      onPointerDown={(e) => e.stopPropagation()}
      className="animate-fade-in pointer-events-auto absolute left-1/2 top-2.5 z-20 hidden -translate-x-1/2 items-center gap-1 rounded-xl border border-paper-border bg-paper-panel/95 px-2 py-1 backdrop-blur-md ui-surface-shadow md:flex"
    >
      {showMulti ? (
        <>
          <span className="mr-0.5 rounded-md bg-ui-control px-2 py-0.5 text-[11px] font-medium text-paper-muted tabular-nums">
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
        </>
      ) : (
        <>
          <div
            title={selectedObjectName ?? undefined}
            className="flex h-7 items-center gap-1.5 rounded-lg bg-ui-control/75 px-2 text-[12px] font-medium text-paper-ink"
          >
            <SelectedTypeIcon type={selectedObjectType} />
            <span className="max-w-[180px] truncate">{selectedObjectName}</span>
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
              <span>В фигуры</span>
            </button>
          )}
        </>
      )}
    </div>
  );
}
