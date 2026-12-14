import { memo, type DragEvent, type MutableRefObject, type RefObject } from 'react';
import {
  ChevronDown,
  ChevronRight,
  ChevronUp,
  CornerDownRight,
  Eye,
  EyeOff,
  Folder,
  FolderOpen,
  Frame,
  Image as ImageIcon,
  Lock,
  Shapes,
  Trash2,
  Type,
  Unlink,
  Unlock,
} from 'lucide-react';
import type { Layer } from '../../core/types';
import { isContainerLayer } from '../../core/layerTree';
import type { DropPosition, FlatLayerRow } from './layerPanelUtils';

function LayerTypeIcon({ layer, expanded }: { layer: Layer; expanded?: boolean }) {
  if (layer.type === 'frame') {
    if (layer.isComponent) {
      return (
        <span className="flex h-3.5 w-3.5 shrink-0 items-center justify-center text-[11px] leading-none text-purple-400">
          ❖
        </span>
      );
    }
    return (
      <Frame
        className="h-3.5 w-3.5 shrink-0 text-paper-muted"
        strokeWidth={1.75}
      />
    );
  }
  if (layer.type === 'instance') {
    return (
      <span className="flex h-3.5 w-3.5 shrink-0 items-center justify-center text-[11px] leading-none text-purple-400">
        ◇
      </span>
    );
  }
  if (layer.type === 'group') {
    const Icon = expanded ? FolderOpen : Folder;
    return <Icon className="h-3.5 w-3.5 shrink-0 text-paper-muted" strokeWidth={1.75} />;
  }
  if (layer.type === 'text') {
    return (
      <Type className="h-3.5 w-3.5 shrink-0 text-paper-muted" strokeWidth={1.75} />
    );
  }
  if (layer.type === 'image') {
    return (
      <ImageIcon
        className="h-3.5 w-3.5 shrink-0 text-paper-muted"
        strokeWidth={1.75}
      />
    );
  }
  return (
    <Shapes className="h-3.5 w-3.5 shrink-0 text-paper-muted" strokeWidth={1.75} />
  );
}

export interface LayerRowProps {
  row: FlatLayerRow;
  isSelected: boolean;
  isIsolationActive: boolean;
  isMask: boolean;
  isEditing: boolean;
  isExpanded: boolean;
  draftName: string;
  renameInputRef: RefObject<HTMLInputElement | null>;
  renameCancelledRef: MutableRefObject<boolean>;
  onSelectLayer: (id: string, additive: boolean) => void;
  onStartRename: (layer: Layer) => void;
  onDraftNameChange: (val: string) => void;
  onCommitRename: (layer: Layer) => void;
  onCancelRename: () => void;
  onToggleCollapsed: (id: string) => void;
  onEnterGroup?: (id: string | null) => void;
  onToggleVisible: (id: string) => void;
  onToggleLocked: (id: string) => void;
  onMoveLayer: (id: string, direction: 'up' | 'down', toExtreme?: boolean) => void;
  onDeleteLayer: (id: string) => void;
  onDeleteSelected?: (ids: string[]) => void;
  onReleaseMask?: (maskId: string) => void;
  canDrag: boolean;
  isDraggingSelf: boolean;
  dropPosition: DropPosition | null;
  onRowDragStart: (e: DragEvent<HTMLLIElement>, row: FlatLayerRow) => void;
  onRowDragOver: (e: DragEvent<HTMLLIElement>, row: FlatLayerRow) => void;
  onRowDrop: (e: DragEvent<HTMLLIElement>, row: FlatLayerRow) => void;
  onRowDragEnd: () => void;
}

export const LayerRow = memo(function LayerRow({
  row,
  isSelected,
  isIsolationActive,
  isMask,
  isEditing,
  isExpanded,
  draftName,
  renameInputRef,
  renameCancelledRef,
  onSelectLayer,
  onStartRename,
  onDraftNameChange,
  onCommitRename,
  onCancelRename,
  onToggleCollapsed,
  onEnterGroup,
  onToggleVisible,
  onToggleLocked,
  onMoveLayer,
  onDeleteLayer,
  onReleaseMask,
  canDrag,
  isDraggingSelf,
  dropPosition,
  onRowDragStart,
  onRowDragOver,
  onRowDrop,
  onRowDragEnd,
}: LayerRowProps) {
  const { layer, depth, isTop, isBottom } = row;
  const isGroup = isContainerLayer(layer);
  const draggable = canDrag && !isEditing && !layer.locked;

  return (
    <li
      data-layer-id={layer.id}
      draggable={draggable}
      onDragStart={draggable ? (e) => onRowDragStart(e, row) : undefined}
      onDragOver={canDrag ? (e) => onRowDragOver(e, row) : undefined}
      onDrop={canDrag ? (e) => onRowDrop(e, row) : undefined}
      onDragEnd={canDrag ? onRowDragEnd : undefined}
      onClick={(e) => onSelectLayer(layer.id, e.shiftKey)}
      onDoubleClick={(e) => {
        e.stopPropagation();
        onStartRename(layer);
      }}
      className={`relative flex h-[30px] items-center px-1.5 ${
        isDraggingSelf ? 'opacity-45' : ''
      }`}
    >
      {dropPosition === 'above' && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute left-2 right-2 top-0 z-10 h-0.5 rounded-full bg-paper-accent"
        />
      )}
      {dropPosition === 'below' && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute bottom-0 left-2 right-2 z-10 h-0.5 rounded-full bg-paper-accent"
        />
      )}
      <div
        style={{ paddingLeft: `${10 + depth * 14}px` }}
        className={`group flex h-7 w-full cursor-pointer items-center justify-between gap-1 rounded-lg pr-1.5 text-[12px] transition-colors ${
          dropPosition === 'inside'
            ? 'bg-paper-accent/18 text-paper-ink ring-2 ring-inset ring-paper-accent'
            : isSelected
              ? 'bg-paper-accent/18 font-medium text-paper-ink'
              : isIsolationActive
                ? 'bg-paper-accent/8 text-paper-ink ring-1 ring-inset ring-paper-accent/30'
                : 'text-paper-ink hover:bg-ui-control/70'
        }`}
      >
        <div className="flex min-w-0 flex-1 items-center gap-1">
          {isGroup ? (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onToggleCollapsed(layer.id);
              }}
              onDoubleClick={(e) => e.stopPropagation()}
              title={isExpanded ? 'Свернуть группу' : 'Развернуть группу'}
              className="flex h-4 w-4 shrink-0 items-center justify-center rounded-lg text-paper-muted hover:bg-paper-bg hover:text-paper-ink"
            >
              {isExpanded ? (
                <ChevronDown className="h-3 w-3" strokeWidth={1.75} />
              ) : (
                <ChevronRight className="h-3 w-3" strokeWidth={1.75} />
              )}
            </button>
          ) : (
            depth > 0 && <span className="w-4 shrink-0" />
          )}
          {layer.clipMaskId && (
            <CornerDownRight
              className="h-3 w-3 shrink-0 text-paper-muted"
              strokeWidth={1.75}
            />
          )}
          <LayerTypeIcon layer={layer} expanded={isExpanded} />
          {isEditing ? (
            <input
              ref={renameInputRef}
              type="text"
              value={draftName}
              onClick={(e) => e.stopPropagation()}
              onDoubleClick={(e) => e.stopPropagation()}
              onChange={(e) => onDraftNameChange(e.target.value)}
              onBlur={() => {
                if (renameCancelledRef.current) {
                  renameCancelledRef.current = false;
                  return;
                }
                onCommitRename(layer);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  e.stopPropagation();
                  onCommitRename(layer);
                } else if (e.key === 'Escape') {
                  e.preventDefault();
                  e.stopPropagation();
                  renameCancelledRef.current = true;
                  onCancelRename();
                }
              }}
              className="h-5 min-w-0 flex-1 rounded-lg border border-paper-accent bg-paper-bg px-1 text-[12px] text-paper-ink outline-none"
            />
          ) : (
            <span
              className={`truncate ${
                !layer.visible ? 'text-paper-muted line-through' : ''
              }`}
            >
              {layer.name}
            </span>
          )}
          {isGroup && !isEditing && (
            <span className="shrink-0 rounded-lg bg-paper-bg px-1 font-display text-[9px] text-paper-muted">
              {layer.children.length}
            </span>
          )}
          {isMask &&
            (onReleaseMask ? (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onReleaseMask(layer.id);
                }}
                onDoubleClick={(e) => e.stopPropagation()}
                title="Снять обтравочную маску"
                className="flex shrink-0 items-center gap-0.5 rounded-lg border border-paper-border bg-paper-bg px-1 font-display text-[9px] text-paper-muted hover:border-paper-accent hover:text-paper-accent"
              >
                <Unlink className="h-2.5 w-2.5" strokeWidth={1.75} />
                <span>Mask</span>
              </button>
            ) : (
              <span className="shrink-0 rounded-lg border border-paper-border bg-paper-bg px-1 font-display text-[9px] text-paper-muted">
                Mask
              </span>
            ))}
        </div>

        <div
          onDoubleClick={(e) => e.stopPropagation()}
          className="flex shrink-0 items-center gap-0.5"
        >
          {isGroup && onEnterGroup && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onEnterGroup(isIsolationActive ? null : layer.id);
              }}
              title={isIsolationActive ? 'Выйти из изоляции' : 'Войти в группу'}
              className={`h-5 w-5 items-center justify-center rounded-lg hover:bg-paper-bg hover:text-paper-ink ${
                isIsolationActive
                  ? 'flex text-paper-accent'
                  : 'hidden text-paper-muted group-hover:flex'
              }`}
            >
              <FolderOpen className="h-3 w-3" strokeWidth={1.75} />
            </button>
          )}
          <button
            type="button"
            disabled={isTop}
            onClick={(e) => {
              e.stopPropagation();
              onMoveLayer(layer.id, 'up', e.shiftKey);
            }}
            title="Выше (], с Shift — на передний план)"
            className="hidden h-5 w-5 items-center justify-center rounded-lg text-paper-muted hover:bg-paper-bg hover:text-paper-ink disabled:opacity-30 group-hover:flex"
          >
            <ChevronUp className="h-3 w-3" strokeWidth={1.75} />
          </button>
          <button
            type="button"
            disabled={isBottom}
            onClick={(e) => {
              e.stopPropagation();
              onMoveLayer(layer.id, 'down', e.shiftKey);
            }}
            title="Ниже ([, с Shift — на задний план)"
            className="hidden h-5 w-5 items-center justify-center rounded-lg text-paper-muted hover:bg-paper-bg hover:text-paper-ink disabled:opacity-30 group-hover:flex"
          >
            <ChevronDown className="h-3 w-3" strokeWidth={1.75} />
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onToggleVisible(layer.id);
            }}
            title={layer.visible ? 'Скрыть' : 'Показать'}
            className={`flex h-5 w-5 items-center justify-center rounded-lg hover:bg-paper-bg hover:text-paper-ink ${
              layer.visible
                ? 'text-paper-muted opacity-0 transition-opacity group-hover:opacity-100'
                : 'text-paper-ink opacity-100'
            }`}
          >
            {layer.visible ? (
              <Eye className="h-3 w-3" strokeWidth={1.75} />
            ) : (
              <EyeOff className="h-3 w-3" strokeWidth={1.75} />
            )}
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onToggleLocked(layer.id);
            }}
            title={layer.locked ? 'Разблокировать' : 'Заблокировать'}
            className={`flex h-5 w-5 items-center justify-center rounded-lg hover:bg-paper-bg hover:text-paper-ink ${
              layer.locked
                ? 'text-paper-accent opacity-100'
                : 'text-paper-muted opacity-0 transition-opacity group-hover:opacity-100'
            }`}
          >
            {layer.locked ? (
              <Lock className="h-3 w-3" strokeWidth={1.75} />
            ) : (
              <Unlock className="h-3 w-3" strokeWidth={1.75} />
            )}
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onDeleteLayer(layer.id);
            }}
            title="Удалить слой"
            className="hidden h-5 w-5 items-center justify-center rounded-lg text-paper-muted hover:bg-paper-bg hover:text-paper-danger group-hover:flex"
          >
            <Trash2 className="h-3 w-3" strokeWidth={1.75} />
          </button>
        </div>
      </div>
    </li>
  );
});
