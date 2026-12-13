import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type UIEvent,
} from 'react';
import {
  ChevronDown,
  ChevronRight,
  ChevronUp,
  ChevronsDownUp,
  ChevronsUpDown,
  Copy,
  CornerDownRight,
  Eye,
  EyeOff,
  Folder,
  FolderOpen,
  Frame,
  Group,
  Image as ImageIcon,
  Layers,
  Lock,
  MonitorSmartphone,
  Plus,
  Scissors,
  Search,
  Shapes,
  Trash2,
  Type,
  Unlink,
  Unlock,
  X,
} from 'lucide-react';
import { UI_SCREEN_PRESETS, type Artboard, type Layer } from '../core/types';
import { findLayerById, flattenLayers, isContainerLayer } from '../core/layerTree';
import { HintTooltip } from './HintTooltip';

interface LayersPanelProps {
  layers: Layer[];
  artboards?: Artboard[];
  activeArtboardId?: string;
  selectedIds: string[];
  editingGroupId?: string | null;
  onSelectArtboard?: (id: string) => void;
  onAddArtboard?: (preset?: { name: string; width: number; height: number }) => void;
  onDuplicateArtboard?: (id: string) => void;
  onDeleteArtboard?: (id: string) => void;
  onSelectLayer: (id: string, additive: boolean) => void;
  onEnterGroup?: (id: string | null) => void;
  onToggleVisible: (id: string) => void;
  onToggleLocked: (id: string) => void;
  onRenameLayer: (id: string, name: string) => void;
  onMoveLayer: (id: string, direction: 'up' | 'down', toExtreme?: boolean) => void;
  onMoveLayerTo?: (layerId: string, targetParentId: string | null, targetIndex: number) => boolean;
  onDeleteLayer: (id: string) => void;
  onDeleteSelected?: (ids: string[]) => void;
  onReleaseMask?: (maskId: string) => void;
  onGroupSelected?: () => void;
  onCreateClipMask?: () => void;
}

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

interface FlatLayerRow {
  layer: Layer;
  parentId: string | null;
  siblingIndex: number;
  depth: number;
  isTop: boolean;
  isBottom: boolean;
}

type DropPosition = 'above' | 'inside' | 'below';

interface DropIndicator {
  targetId: string;
  position: DropPosition;
}

type LayerTypeFilter = 'all' | 'text' | 'path' | 'image' | 'hidden';

const LAYER_TYPE_FILTERS: Array<{ id: LayerTypeFilter; label: string }> = [
  { id: 'all', label: 'Все' },
  { id: 'text', label: 'Текст' },
  { id: 'path', label: 'Вектор' },
  { id: 'image', label: 'Фото' },
  { id: 'hidden', label: 'Скрытые' },
];

function matchesTypeFilter(layer: Layer, filter: LayerTypeFilter): boolean {
  if (filter === 'all') return true;
  if (filter === 'text') return layer.type === 'text';
  if (filter === 'path') return layer.type === 'path';
  if (filter === 'image') return layer.type === 'image';
  return !layer.visible;
}

const ROW_HEIGHT = 30;
const VIRTUALIZE_THRESHOLD = 40;
const OVERSCAN = 8;

interface LayerRowProps {
  row: FlatLayerRow;
  isSelected: boolean;
  isIsolationActive: boolean;
  isMask: boolean;
  isEditing: boolean;
  isExpanded: boolean;
  draftName: string;
  renameInputRef: React.RefObject<HTMLInputElement | null>;
  renameCancelledRef: React.MutableRefObject<boolean>;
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

const LayerRow = memo(function LayerRow({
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

export const LayersPanel = memo(function LayersPanel({
  layers,
  artboards = [],
  activeArtboardId,
  selectedIds,
  editingGroupId = null,
  onSelectArtboard,
  onAddArtboard,
  onDuplicateArtboard,
  onDeleteArtboard,
  onSelectLayer,
  onEnterGroup,
  onToggleVisible,
  onToggleLocked,
  onRenameLayer,
  onMoveLayer,
  onMoveLayerTo,
  onDeleteLayer,
  onDeleteSelected,
  onReleaseMask,
  onGroupSelected,
  onCreateClipMask,
}: LayersPanelProps) {
  const allLayersFlat = useMemo(() => flattenLayers(layers), [layers]);
  const totalLayers = allLayersFlat.length;
  const referencedMaskIds = useMemo(() => {
    const ids = new Set<string>();
    for (const item of allLayersFlat) {
      if (item.clipMaskId) ids.add(item.clipMaskId);
    }
    return ids;
  }, [allLayersFlat]);
  const selectedIdSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const editingGroup = useMemo(
    () => (editingGroupId ? findLayerById(layers, editingGroupId) : undefined),
    [editingGroupId, layers]
  );
  const [collapsedIds, setCollapsedIds] = useState<Set<string>>(() => new Set());
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftName, setDraftName] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<LayerTypeFilter>('all');
  const [screenMenuOpen, setScreenMenuOpen] = useState(false);
  const [draggedId, setDraggedId] = useState<string | null>(null);
  const [dropIndicator, setDropIndicator] = useState<DropIndicator | null>(null);
  const draggedIdRef = useRef<string | null>(null);
  const [viewportHeight, setViewportHeight] = useState(0);
  const [windowRange, setWindowRange] = useState<{ start: number; end: number }>({
    start: 0,
    end: 50,
  });
  const screenMenuRef = useRef<HTMLDivElement | null>(null);
  const listRef = useRef<HTMLUListElement | null>(null);
  const renameInputRef = useRef<HTMLInputElement | null>(null);
  const renameCancelledRef = useRef(false);

  useEffect(() => {
    if (!screenMenuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (screenMenuRef.current && !screenMenuRef.current.contains(e.target as Node)) {
        setScreenMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setScreenMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [screenMenuOpen]);

  const normalizedQuery = searchQuery.trim().toLowerCase();
  const isFilterActive = normalizedQuery.length > 0 || typeFilter !== 'all';

  const collapsibleContainerIds = useMemo(
    () =>
      allLayersFlat
        .filter((layer) => isContainerLayer(layer) && layer.children.length > 0)
        .map((layer) => layer.id),
    [allLayersFlat]
  );

  const matchedIds = useMemo(() => {
    if (!normalizedQuery && typeFilter === 'all') return null;
    const matched = new Set<string>();
    const visit = (list: Layer[]): boolean => {
      let anyMatch = false;
      for (const layer of list) {
        const selfNameMatch =
          !normalizedQuery || layer.name.toLowerCase().includes(normalizedQuery);
        const selfTypeMatch = matchesTypeFilter(layer, typeFilter);
        const childMatch = isContainerLayer(layer) ? visit(layer.children) : false;
        if ((selfNameMatch && selfTypeMatch) || childMatch) {
          matched.add(layer.id);
          anyMatch = true;
        }
      }
      return anyMatch;
    };
    visit(layers);
    return matched;
  }, [layers, normalizedQuery, typeFilter]);

  const visibleRows = useMemo(() => {
    const flat: FlatLayerRow[] = [];
    const visit = (list: Layer[], parentId: string | null, depth: number) => {
      const indexed = list.map((layer, siblingIndex) => ({ layer, siblingIndex })).reverse();
      const ordered = matchedIds
        ? indexed.filter((item) => matchedIds.has(item.layer.id))
        : indexed;
      for (let i = 0; i < ordered.length; i += 1) {
        const { layer, siblingIndex } = ordered[i];
        flat.push({
          layer,
          parentId,
          siblingIndex,
          depth,
          isTop: i === 0,
          isBottom: i === ordered.length - 1,
        });
        const isGroup = isContainerLayer(layer);
        if (isGroup && !collapsedIds.has(layer.id) && layer.children.length > 0) {
          visit(layer.children, layer.id, depth + 1);
        }
      }
    };
    visit(layers, null, 0);
    return flat;
  }, [collapsedIds, layers, matchedIds]);

  const canDragLayers = Boolean(onMoveLayerTo) && !isFilterActive && editingId === null;

  const rowById = useMemo(
    () => new Map(visibleRows.map((r) => [r.layer.id, r] as const)),
    [visibleRows]
  );

  const handleRowDragStart = useCallback(
    (e: DragEvent<HTMLLIElement>, row: FlatLayerRow) => {
      draggedIdRef.current = row.layer.id;
      setDraggedId(row.layer.id);
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', row.layer.id);
    },
    []
  );

  const computeDropPos = (
    e: DragEvent<HTMLLIElement>,
    targetLayer: Layer
  ): DropPosition => {
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = rect.height > 0 ? (e.clientY - rect.top) / rect.height : 0.5;
    const acceptsChildren =
      (targetLayer.type === 'group' || targetLayer.type === 'frame') &&
      !targetLayer.locked;
    if (acceptsChildren) {
      if (ratio < 0.25) return 'above';
      if (ratio > 0.75) return 'below';
      return 'inside';
    }
    return ratio < 0.5 ? 'above' : 'below';
  };

  const handleRowDragOver = useCallback(
    (e: DragEvent<HTMLLIElement>, row: FlatLayerRow) => {
      const sourceId = draggedIdRef.current;
      if (!sourceId || sourceId === row.layer.id) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      const position = computeDropPos(e, row.layer);
      setDropIndicator((prev) =>
        prev && prev.targetId === row.layer.id && prev.position === position
          ? prev
          : { targetId: row.layer.id, position }
      );
    },
    []
  );

  const handleRowDragEnd = useCallback(() => {
    draggedIdRef.current = null;
    setDraggedId(null);
    setDropIndicator(null);
  }, []);

  const handleRowDrop = useCallback(
    (e: DragEvent<HTMLLIElement>, row: FlatLayerRow) => {
      e.preventDefault();
      const sourceId = draggedIdRef.current || e.dataTransfer.getData('text/plain');
      draggedIdRef.current = null;
      setDraggedId(null);
      setDropIndicator(null);

      if (!sourceId || !onMoveLayerTo || sourceId === row.layer.id) return;

      const position = computeDropPos(e, row.layer);
      if (
        position === 'inside' &&
        (row.layer.type === 'group' || row.layer.type === 'frame') &&
        !row.layer.locked
      ) {
        const ok = onMoveLayerTo(sourceId, row.layer.id, row.layer.children.length);
        if (ok) {
          setCollapsedIds((prev) => {
            if (!prev.has(row.layer.id)) return prev;
            const next = new Set(prev);
            next.delete(row.layer.id);
            return next;
          });
        }
        return;
      }

      const targetParentId = row.parentId;
      const sourceRow = rowById.get(sourceId);
      const sameParent = sourceRow?.parentId === targetParentId;
      let finalIndex: number;
      if (position === 'above') {
        finalIndex =
          sameParent && sourceRow && sourceRow.siblingIndex < row.siblingIndex
            ? row.siblingIndex
            : row.siblingIndex + 1;
      } else {
        finalIndex =
          sameParent && sourceRow && sourceRow.siblingIndex < row.siblingIndex
            ? Math.max(0, row.siblingIndex - 1)
            : row.siblingIndex;
      }
      onMoveLayerTo(sourceId, targetParentId, finalIndex);
    },
    [onMoveLayerTo, rowById]
  );

  const computeWindowForScroll = useCallback(
    (scrollTop: number, height: number, total: number) => {
      if (height <= 0 || total <= VIRTUALIZE_THRESHOLD) {
        return { start: 0, end: total };
      }
      const start = Math.max(0, Math.floor(scrollTop / ROW_HEIGHT) - OVERSCAN);
      const visibleCount = Math.ceil(height / ROW_HEIGHT) + OVERSCAN * 2;
      const end = Math.min(total, start + visibleCount);
      return { start, end };
    },
    []
  );

  useEffect(() => {
    const el = listRef.current;
    if (!el) return;
    const updateViewport = (nextHeight: number) => {
      setViewportHeight((prev) => (prev === nextHeight ? prev : nextHeight));
      const next = computeWindowForScroll(el.scrollTop, nextHeight, visibleRows.length);
      setWindowRange((prev) =>
        prev.start === next.start && prev.end === next.end ? prev : next
      );
    };
    updateViewport(el.clientHeight);
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      updateViewport(Math.round(entry.contentRect.height));
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [computeWindowForScroll, visibleRows.length]);

  const handleListScroll = useCallback(
    (e: UIEvent<HTMLUListElement>) => {
      if (visibleRows.length <= VIRTUALIZE_THRESHOLD || viewportHeight <= 0) return;
      const next = computeWindowForScroll(
        e.currentTarget.scrollTop,
        viewportHeight,
        visibleRows.length
      );
      setWindowRange((prev) =>
        prev.start === next.start && prev.end === next.end ? prev : next
      );
    },
    [computeWindowForScroll, viewportHeight, visibleRows.length]
  );

  useEffect(() => {
    if (editingId) {
      renameInputRef.current?.select();
    }
  }, [editingId]);

  const toggleCollapsed = useCallback((id: string) => {
    setCollapsedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const handleStartRename = useCallback((layer: Layer) => {
    renameCancelledRef.current = false;
    setEditingId(layer.id);
    setDraftName(layer.name);
  }, []);

  const handleCancelRename = useCallback(() => {
    setEditingId(null);
  }, []);

  const commitRename = useCallback(
    (layer: Layer) => {
      const trimmed = draftName.trim();
      if (trimmed && trimmed !== layer.name) {
        onRenameLayer(layer.id, trimmed);
      }
      setEditingId(null);
    },
    [draftName, onRenameLayer]
  );

  const isVirtualized =
    visibleRows.length > VIRTUALIZE_THRESHOLD && viewportHeight > 0;
  const sliceStart = isVirtualized
    ? Math.min(windowRange.start, visibleRows.length)
    : 0;
  const sliceEnd = isVirtualized
    ? Math.min(Math.max(windowRange.end, sliceStart), visibleRows.length)
    : visibleRows.length;
  const renderedRows = visibleRows.slice(sliceStart, sliceEnd);
  const topSpacerHeight = sliceStart * ROW_HEIGHT;
  const bottomSpacerHeight = (visibleRows.length - sliceEnd) * ROW_HEIGHT;

  const primarySelectedId = selectedIds[0] ?? null;

  return (
    <section
      data-tour="layers.root"
      className="flex min-h-0 flex-1 flex-col bg-paper-panel"
    >
      <div className="flex h-9 shrink-0 items-center justify-between gap-2 border-b border-ui-border-soft px-3">
        <div className="flex min-w-0 items-center gap-1.5">
          <Layers className="h-3.5 w-3.5 shrink-0 text-paper-muted" strokeWidth={1.75} />
          <span className="text-[12px] font-semibold text-paper-ink">Слои</span>
          {editingGroup && onEnterGroup && (
            <button
              type="button"
              onClick={() => onEnterGroup(null)}
              title={`Выйти из группы «${editingGroup.name}»`}
              className="truncate rounded-md bg-paper-accent/15 px-1.5 py-0.5 text-[10px] font-medium text-paper-accent hover:bg-paper-accent/25"
            >
              Выйти
            </button>
          )}
        </div>
        <div className="flex items-center gap-1">
          {collapsibleContainerIds.length > 0 && (
            <>
              <button
                type="button"
                onClick={() => setCollapsedIds(new Set(collapsibleContainerIds))}
                title="Свернуть все группы"
                aria-label="Свернуть все группы"
                className="flex h-5 w-5 items-center justify-center rounded-md text-paper-muted hover:bg-ui-control hover:text-paper-ink"
              >
                <ChevronsDownUp className="h-3 w-3" strokeWidth={1.75} />
              </button>
              <button
                type="button"
                onClick={() => setCollapsedIds(new Set())}
                title="Развернуть все группы"
                aria-label="Развернуть все группы"
                className="flex h-5 w-5 items-center justify-center rounded-md text-paper-muted hover:bg-ui-control hover:text-paper-ink"
              >
                <ChevronsUpDown className="h-3 w-3" strokeWidth={1.75} />
              </button>
            </>
          )}
          <span className="shrink-0 rounded-md bg-ui-control px-1.5 py-0.5 font-display text-[10px] text-paper-muted">
            {totalLayers}
          </span>
        </div>
      </div>

      {artboards.length > 0 && onSelectArtboard && onAddArtboard && (
        <div className="shrink-0 border-b border-ui-border-soft px-2 py-1.5">
          <div className="flex items-center justify-between gap-1">
            <span className="flex items-center gap-1 text-[10px] font-medium uppercase tracking-wider text-paper-muted">
              <MonitorSmartphone className="h-3 w-3" strokeWidth={1.75} />
              <span>Экраны ({artboards.length})</span>
            </span>
            <div ref={screenMenuRef} className="relative">
              <button
                type="button"
                onClick={() => setScreenMenuOpen((v) => !v)}
                title="Добавить экран"
                className="flex h-5 items-center gap-0.5 rounded-md bg-ui-control px-1.5 text-[10px] font-medium text-paper-ink transition-colors hover:bg-paper-hover"
              >
                <Plus className="h-3 w-3 text-paper-accent" strokeWidth={2} />
                <span>Экран</span>
              </button>
              {screenMenuOpen && (
                <div className="animate-menu-in absolute right-0 top-full z-40 mt-1 w-48 rounded-xl border border-ui-border-soft bg-paper-panel p-1 text-[11px] ui-surface-shadow">
                  <button
                    type="button"
                    onClick={() => {
                      onAddArtboard();
                      setScreenMenuOpen(false);
                    }}
                    className="flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-left text-paper-ink hover:bg-ui-control"
                  >
                    <span className="font-medium">Как текущий</span>
                    <span className="font-display text-[10px] text-paper-muted">Копия</span>
                  </button>
                  <div className="my-1 h-px bg-ui-border-soft" />
                  {UI_SCREEN_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => {
                        onAddArtboard({
                          name: preset.label,
                          width: preset.width,
                          height: preset.height,
                        });
                        setScreenMenuOpen(false);
                      }}
                      className="flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-left text-paper-ink hover:bg-ui-control"
                    >
                      <span>{preset.label}</span>
                      <span className="font-display text-[10px] tabular-nums text-paper-muted">
                        {preset.width}×{preset.height}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          {artboards.length > 1 && (
            <div className="panel-scroll mt-1.5 flex max-h-28 flex-col gap-0.5 pr-1">
              {artboards.map((ab) => {
                const isActive = ab.id === activeArtboardId;
                return (
                  <div
                    key={ab.id}
                    onClick={() => onSelectArtboard(ab.id)}
                    className={`group flex h-6 cursor-pointer items-center gap-1 rounded-lg px-1.5 text-[11px] transition-colors ${
                      isActive
                        ? 'bg-paper-accent/15 font-medium text-paper-ink'
                        : 'text-paper-muted hover:bg-ui-control hover:text-paper-ink'
                    }`}
                  >
                    <span className="min-w-0 flex-1 truncate">{ab.name}</span>
                    <span className="shrink-0 font-display text-[9px] tabular-nums text-paper-muted">
                      {ab.width}×{ab.height}
                    </span>
                    {onDuplicateArtboard && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onDuplicateArtboard(ab.id);
                        }}
                        title="Дублировать экран"
                        className="hidden h-4 w-4 shrink-0 items-center justify-center rounded-md text-paper-muted hover:bg-paper-panel hover:text-paper-ink group-hover:flex"
                      >
                        <Copy className="h-2.5 w-2.5" strokeWidth={1.75} />
                      </button>
                    )}
                    {onDeleteArtboard && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onDeleteArtboard(ab.id);
                        }}
                        title="Удалить экран"
                        className="hidden h-4 w-4 shrink-0 items-center justify-center rounded-md text-paper-muted hover:bg-paper-panel hover:text-paper-danger group-hover:flex"
                      >
                        <Trash2 className="h-2.5 w-2.5" strokeWidth={1.75} />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {layers.length > 0 && (
        <div className="flex shrink-0 flex-col gap-1.5 px-2 pt-2 pb-1">
          <div className="flex h-7 items-center gap-1.5 rounded-lg bg-ui-control px-2">
            <Search className="h-3 w-3 shrink-0 text-paper-muted" strokeWidth={1.75} />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Поиск слоёв…"
              className="min-w-0 flex-1 bg-transparent text-[11px] text-paper-ink placeholder:text-paper-muted outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                title="Очистить поиск"
                className="text-paper-muted hover:text-paper-ink"
              >
                <X className="h-3 w-3" strokeWidth={1.75} />
              </button>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-1">
            {LAYER_TYPE_FILTERS.map((flt) => {
              const active = typeFilter === flt.id;
              return (
                <button
                  key={flt.id}
                  type="button"
                  onClick={() => setTypeFilter(flt.id)}
                  className={`rounded-md px-1.5 py-0.5 text-[10px] font-medium transition-colors ${
                    active
                      ? 'bg-paper-accent/20 text-paper-ink ring-1 ring-inset ring-paper-accent/40'
                      : 'bg-ui-control/70 text-paper-muted hover:text-paper-ink'
                  }`}
                >
                  {flt.label}
                </button>
              );
            })}
          </div>
        </div>
      )}

      <div className="flex h-9 shrink-0 items-center justify-between gap-1 border-b border-[var(--border-subtle)] px-2">
        <div className="flex items-center gap-1">
          {onGroupSelected && (
            <HintTooltip
              title="Сгруппировать"
              shortcut="Ctrl+G"
              description="Объединяет выбранные слои в одну папку"
              disabled={selectedIds.length < 2}
              disabledReason="Выделите 2 или больше слоёв (Shift + клик)"
            >
              <button
                type="button"
                disabled={selectedIds.length < 2}
                onClick={onGroupSelected}
                className="flex h-6 items-center gap-1 rounded-md px-1.5 text-[11px] text-paper-muted transition-colors hover:bg-ui-control hover:text-paper-ink disabled:opacity-35 disabled:hover:bg-transparent"
              >
                <Group className="h-3 w-3" strokeWidth={1.75} />
                <span>Группа</span>
              </button>
            </HintTooltip>
          )}
          {onCreateClipMask && (
            <HintTooltip
              title="Маска по форме"
              description="Обрезает нижний слой по форме верхней фигуры (обтравочная маска)"
              disabled={selectedIds.length < 2}
              disabledReason="Выделите фигуру и слой под ней (2+ слоя)"
            >
              <button
                type="button"
                disabled={selectedIds.length < 2}
                onClick={onCreateClipMask}
                className="flex h-6 items-center gap-1 rounded-md px-1.5 text-[11px] text-paper-muted transition-colors hover:bg-ui-control hover:text-paper-ink disabled:opacity-35 disabled:hover:bg-transparent"
              >
                <Scissors className="h-3 w-3" strokeWidth={1.75} />
                <span>Маска</span>
              </button>
            </HintTooltip>
          )}
        </div>
        <div className="flex items-center gap-0.5">
          <HintTooltip
            title="Выше"
            shortcut="]"
            description="Поднимает слой ближе к зрителю"
            disabled={!primarySelectedId}
            disabledReason="Сначала выберите слой"
          >
            <button
              type="button"
              disabled={!primarySelectedId}
              onClick={() => primarySelectedId && onMoveLayer(primarySelectedId, 'up', false)}
              aria-label="Выше (])"
              className="flex h-6 w-6 items-center justify-center rounded-md text-paper-muted hover:bg-ui-control hover:text-paper-ink disabled:opacity-35 disabled:hover:bg-transparent"
            >
              <ChevronUp className="h-3.5 w-3.5" strokeWidth={1.75} />
            </button>
          </HintTooltip>
          <HintTooltip
            title="Ниже"
            shortcut="["
            description="Опускает слой под другие"
            disabled={!primarySelectedId}
            disabledReason="Сначала выберите слой"
          >
            <button
              type="button"
              disabled={!primarySelectedId}
              onClick={() => primarySelectedId && onMoveLayer(primarySelectedId, 'down', false)}
              aria-label="Ниже ([)"
              className="flex h-6 w-6 items-center justify-center rounded-md text-paper-muted hover:bg-ui-control hover:text-paper-ink disabled:opacity-35 disabled:hover:bg-transparent"
            >
              <ChevronDown className="h-3.5 w-3.5" strokeWidth={1.75} />
            </button>
          </HintTooltip>
          <HintTooltip
            title="Удалить слой"
            shortcut="Delete"
            disabled={!primarySelectedId}
            disabledReason="Сначала выберите слой"
          >
            <button
              type="button"
              disabled={!primarySelectedId}
              onClick={() => {
                if (selectedIds.length > 1 && onDeleteSelected) {
                  onDeleteSelected(selectedIds);
                } else if (primarySelectedId) {
                  onDeleteLayer(primarySelectedId);
                }
              }}
              aria-label="Удалить (Delete)"
              className="flex h-6 w-6 items-center justify-center rounded-md text-paper-muted hover:bg-ui-control hover:text-paper-danger disabled:opacity-35 disabled:hover:bg-transparent"
            >
              <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
            </button>
          </HintTooltip>
        </div>
      </div>

      {layers.length === 0 ? (
        <div
          data-tour="layers.list"
          className="flex flex-1 flex-col items-center justify-center px-4 text-center"
        >
          <p className="text-[12px] font-medium text-paper-muted">Слоёв пока нет</p>
          <p className="mt-1 text-[11px] text-paper-muted/80">
            Выберите B, P, T или I, чтобы добавить фигуру, текст или картинку
          </p>
          <p className="mt-2 text-[10.5px] text-paper-muted/70">
            Слои выше в списке перекрывают слои ниже
          </p>
        </div>
      ) : visibleRows.length === 0 && isFilterActive ? (
        <div
          data-tour="layers.list"
          className="flex flex-1 flex-col items-center justify-center px-4 text-center"
        >
          <p className="text-[12px] font-medium text-paper-muted">Ничего не найдено</p>
          <button
            type="button"
            onClick={() => {
              setSearchQuery('');
              setTypeFilter('all');
            }}
            className="mt-2 rounded-lg bg-ui-control px-2.5 py-1 text-[11px] font-medium text-paper-ink hover:bg-paper-hover"
          >
            Сбросить фильтр
          </button>
        </div>
      ) : (
        <ul
          ref={listRef}
          onScroll={handleListScroll}
          onDragLeave={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node)) {
              setDropIndicator(null);
            }
          }}
          data-tour="layers.list"
          className="panel-scroll flex-1 py-1 pr-1.5"
        >
          {topSpacerHeight > 0 && (
            <li aria-hidden="true" style={{ height: topSpacerHeight }} />
          )}
          {renderedRows.map((row) => {
            const { layer } = row;
            const isMask =
              layer.type === 'path' &&
              (Boolean(layer.isClipMask) || referencedMaskIds.has(layer.id));
            return (
              <LayerRow
                key={layer.id}
                row={row}
                isSelected={selectedIdSet.has(layer.id)}
                isIsolationActive={editingGroupId === layer.id}
                isMask={isMask}
                isEditing={editingId === layer.id}
                isExpanded={isContainerLayer(layer) && !collapsedIds.has(layer.id)}
                draftName={draftName}
                renameInputRef={renameInputRef}
                renameCancelledRef={renameCancelledRef}
                onSelectLayer={onSelectLayer}
                onStartRename={handleStartRename}
                onDraftNameChange={setDraftName}
                onCommitRename={commitRename}
                onCancelRename={handleCancelRename}
                onToggleCollapsed={toggleCollapsed}
                onEnterGroup={onEnterGroup}
                onToggleVisible={onToggleVisible}
                onToggleLocked={onToggleLocked}
                onMoveLayer={onMoveLayer}
                onDeleteLayer={onDeleteLayer}
                onReleaseMask={onReleaseMask}
                canDrag={canDragLayers}
                isDraggingSelf={draggedId === layer.id}
                dropPosition={
                  dropIndicator?.targetId === layer.id ? dropIndicator.position : null
                }
                onRowDragStart={handleRowDragStart}
                onRowDragOver={handleRowDragOver}
                onRowDrop={handleRowDrop}
                onRowDragEnd={handleRowDragEnd}
              />
            );
          })}
          {bottomSpacerHeight > 0 && (
            <li aria-hidden="true" style={{ height: bottomSpacerHeight }} />
          )}
          {layers.length <= 2 && (
            <li className="px-3 pt-2 text-[10.5px] text-paper-muted/70">
              Слои выше в списке перекрывают слои ниже
            </li>
          )}
        </ul>
      )}
    </section>
  );
});
