import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';
import { ChevronLeft, ChevronRight, ExternalLink, Search, X } from 'lucide-react';
import { getLastViewportCenter } from '../core/artboards';
import { addLayers } from '../core/commands';
import { useSettingsStore } from '../core/settings';
import { useEditorStore } from '../core/store';
import type { GroupLayer, PathLayer } from '../core/types';
import {
  buildCatalogLayer,
  CATALOG_CATEGORIES,
  catalogEntryToSvgPathD,
  computeCatalogInsertCenter,
  computeDefaultInsertColor,
  computeDefaultInsertSize,
  filterCatalogEntries,
  getCatalogPackMeta,
  loadCatalogPack,
  type CatalogEntry,
  type CatalogIconStyle,
  type CatalogPackId,
  type CatalogPrimitive,
  type CatalogTab,
} from './catalogs';
import { CustomLibraryTab, type CustomSelectionMeta } from './catalogs/CustomLibraryTab';
import { getCatalogLicenseInfo } from './catalogs/licenses';
import { OnlineCatalogTab, type OnlineSelectionMeta } from './catalogs/OnlineCatalogTab';

type CatalogModalTab = CatalogTab | 'online' | 'custom';

function toSizeTab(t: CatalogModalTab): CatalogTab {
  return t === 'shapes' ? 'shapes' : 'icons';
}
import { ColorField } from './controls/ColorField';
import { Select, type SelectOption } from './controls/Select';
import { Button } from './primitives/Button';
import { Dialog } from './primitives/Dialog';

const PAGE_SIZE = 64;
const ICON_COLS = 8;
const SHAPE_COLS = 7;

const CATEGORY_OPTIONS: SelectOption[] = [
  { value: 'all', label: 'Все категории' },
  ...CATALOG_CATEGORIES.filter((c) => c.id !== 'shapes').map((c) => ({
    value: c.id,
    label: c.label,
  })),
];

// Память ручного размера в рамках открытого документа (сбрасывается при смене размера/документа)
const rememberedManualSizes = new Map<string, number>();

function getDocumentSizeKey(tab: CatalogModalTab): string {
  const st = useEditorStore.getState();
  const ab =
    st.scene.artboards?.find((a) => a.id === st.activeArtboardId) ??
    st.scene.artboards?.[0];
  const w = ab ? Math.round(ab.width) : Math.round(st.scene.width);
  const h = ab ? Math.round(ab.height) : Math.round(st.scene.height);
  return `${st.scene.name}:${ab?.id ?? 'scene'}:${w}x${h}:${toSizeTab(tab)}`;
}

function getActiveArtboardContext() {
  const st = useEditorStore.getState();
  const ab =
    st.scene.artboards?.find((a) => a.id === st.activeArtboardId) ??
    st.scene.artboards?.[0];
  const width = ab ? ab.width : st.scene.width;
  const height = ab ? ab.height : st.scene.height;
  const bg = ab?.background ?? st.scene.background ?? '#ffffff';
  const preferredFill = typeof st.defaultFill === 'string' ? st.defaultFill : '#1c1b1a';
  return { st, ab, width, height, bg, preferredFill };
}

function renderSafePrimitive(prim: CatalogPrimitive, idx: number) {
  switch (prim.tag) {
    case 'path':
      return <path key={idx} d={prim.d} fillRule={prim.fillRule} />;
    case 'circle':
      return <circle key={idx} cx={prim.cx} cy={prim.cy} r={prim.r} />;
    case 'ellipse':
      return <ellipse key={idx} cx={prim.cx} cy={prim.cy} rx={prim.rx} ry={prim.ry} />;
    case 'rect':
      return (
        <rect
          key={idx}
          x={prim.x}
          y={prim.y}
          width={prim.width}
          height={prim.height}
          rx={prim.rx}
          ry={prim.ry}
        />
      );
    case 'line':
      return <line key={idx} x1={prim.x1} y1={prim.y1} x2={prim.x2} y2={prim.y2} />;
    case 'polyline':
      return <polyline key={idx} points={prim.points} />;
    case 'polygon':
      return <polygon key={idx} points={prim.points} />;
  }
}

const CatalogPreviewSvg = memo(function CatalogPreviewSvg({
  entry,
  className,
}: {
  entry: CatalogEntry;
  className: string;
}) {
  const vb = entry.viewBox;
  const viewBox = `${vb.minX} ${vb.minY} ${vb.width} ${vb.height}`;
  const isStroke = entry.style === 'stroke';

  const cubicD = useMemo(() => {
    if (!entry.cubics || entry.cubics.length === 0) return null;
    return catalogEntryToSvgPathD(entry);
  }, [entry]);

  return (
    <svg
      viewBox={viewBox}
      aria-hidden="true"
      className={className}
      fill={isStroke ? 'none' : 'currentColor'}
      stroke={isStroke ? 'currentColor' : 'none'}
      strokeWidth={isStroke ? entry.strokeWidth ?? 2 : undefined}
      strokeLinecap={isStroke ? 'round' : undefined}
      strokeLinejoin={isStroke ? 'round' : undefined}
    >
      {entry.primitives
        ? entry.primitives.map((prim, idx) => renderSafePrimitive(prim, idx))
        : cubicD
          ? <path d={cubicD} />
          : null}
    </svg>
  );
});

export interface IconCatalogModalProps {
  initialTab?: CatalogModalTab;
  onClose: () => void;
  onNotice: (msg: string) => void;
  onInserted?: (msg: string) => void;
}

export function IconCatalogModal({
  initialTab = 'icons',
  onClose,
  onNotice,
  onInserted,
}: IconCatalogModalProps) {
  const onlineIconsEnabled = useSettingsStore((s) => s.settings.onlineIconsEnabled);
  const [tab, setTab] = useState<CatalogModalTab>(() =>
    initialTab === 'online' && !useSettingsStore.getState().settings.onlineIconsEnabled
      ? 'icons'
      : initialTab
  );
  const [iconStyle, setIconStyle] = useState<CatalogIconStyle>('stroke');
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<string>('all');
  const [page, setPage] = useState(0);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [showBusyLabel, setShowBusyLabel] = useState(false);
  const [licenseOpen, setLicenseOpen] = useState(false);
  const [repeatIndex, setRepeatIndex] = useState(0);
  const [onlineSelection, setOnlineSelection] = useState<OnlineSelectionMeta | null>(null);
  const [customSelection, setCustomSelection] = useState<CustomSelectionMeta | null>(null);
  const externalInsertRef = useRef<((keepOpen: boolean) => void) | null>(null);
  const externalSearchRef = useRef<HTMLInputElement | null>(null);
  const isBuiltInTab = tab === 'icons' || tab === 'shapes';

  const registerExternalTrigger = useCallback((fn: ((keepOpen: boolean) => void) | null) => {
    externalInsertRef.current = fn;
  }, []);

  const [packData, setPackData] = useState<
    Partial<Record<CatalogPackId, ReadonlyArray<CatalogEntry>>>
  >({});
  const [packError, setPackError] = useState<Partial<Record<CatalogPackId, boolean>>>({});
  const [loadingPack, setLoadingPack] = useState<CatalogPackId | null>(null);
  const [showLoadingText, setShowLoadingText] = useState(false);
  const [reloadNonce, setReloadNonce] = useState(0);

  const activePackId: CatalogPackId =
    tab === 'shapes'
      ? 'material-expressive'
      : iconStyle === 'stroke'
        ? 'lucide'
        : 'heroicons-solid';

  const activePackMeta = useMemo(() => getCatalogPackMeta(activePackId), [activePackId]);
  const activeLicense = useMemo(() => getCatalogLicenseInfo(activePackId), [activePackId]);

  const computeInitialSize = useCallback((targetTab: CatalogModalTab) => {
    const key = getDocumentSizeKey(targetTab);
    const saved = rememberedManualSizes.get(key);
    if (saved !== undefined && Number.isFinite(saved) && saved >= 8) {
      return saved;
    }
    const { width, height } = getActiveArtboardContext();
    return computeDefaultInsertSize(toSizeTab(targetTab), { width, height });
  }, []);

  const [sizeInput, setSizeInput] = useState<string>(() =>
    String(computeInitialSize(initialTab))
  );

  const [color, setColor] = useState<string>(() => {
    const { bg, preferredFill } = getActiveArtboardContext();
    return computeDefaultInsertColor(preferredFill, bg);
  });

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const gridRef = useRef<HTMLDivElement | null>(null);
  const tileRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const pendingFocusIdRef = useRef<string | null>(null);

  // При отключении онлайн-каталога в настройках возвращаем пользователя на встроенные иконки
  useEffect(() => {
    if (!onlineIconsEnabled && tab === 'online') {
      setTab('icons');
    }
  }, [onlineIconsEnabled, tab]);

  // При переключении вкладки подставляем умный размер для неё
  useEffect(() => {
    setSizeInput(String(computeInitialSize(tab)));
    setPage(0);
    setSelectedId(null);
    externalInsertRef.current = null;
    if (tab === 'online' || tab === 'custom') {
      window.setTimeout(() => externalSearchRef.current?.focus(), 0);
    }
  }, [tab, computeInitialSize]);

  // Загрузка активного ленивого набора
  useEffect(() => {
    if (!isBuiltInTab) return;
    if (packData[activePackId]) {
      setLoadingPack(null);
      setShowLoadingText(false);
      return;
    }

    let cancelled = false;
    setLoadingPack(activePackId);
    setShowLoadingText(false);
    setPackError((prev) => (prev[activePackId] ? { ...prev, [activePackId]: false } : prev));

    const timer = window.setTimeout(() => {
      if (!cancelled) setShowLoadingText(true);
    }, 150);

    loadCatalogPack(activePackId)
      .then((entries) => {
        if (cancelled) return;
        setPackData((prev) => ({ ...prev, [activePackId]: entries }));
        setLoadingPack((cur) => (cur === activePackId ? null : cur));
      })
      .catch(() => {
        if (cancelled) return;
        setPackError((prev) => ({ ...prev, [activePackId]: true }));
        setLoadingPack((cur) => (cur === activePackId ? null : cur));
      })
      .finally(() => {
        window.clearTimeout(timer);
      });

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [activePackId, isBuiltInTab, packData, reloadNonce]);

  const activeEntries = packData[activePackId] ?? [];
  const isCurrentLoading = !packData[activePackId] && loadingPack === activePackId;
  const isCurrentError = !packData[activePackId] && Boolean(packError[activePackId]);

  const filtered = useMemo(() => {
    return filterCatalogEntries(
      activeEntries,
      query,
      tab === 'icons' ? category : undefined
    );
  }, [activeEntries, query, category, tab]);

  // При непустом поиске с нулём результатов подгружаем соседние наборы для подсказки
  useEffect(() => {
    if (!query.trim() || filtered.length > 0 || isCurrentLoading) return;
    const missing: CatalogPackId[] = (
      ['lucide', 'heroicons-solid', 'material-expressive'] as CatalogPackId[]
    ).filter((id) => id !== activePackId && !packData[id] && !packError[id]);
    if (missing.length === 0) return;

    let cancelled = false;
    for (const id of missing) {
      loadCatalogPack(id)
        .then((entries) => {
          if (!cancelled) {
            setPackData((prev) => ({ ...prev, [id]: entries }));
          }
        })
        .catch(() => {
          // тихо пропускаем фоновый подсчёт
        });
    }
    return () => {
      cancelled = true;
    };
  }, [query, filtered.length, isCurrentLoading, activePackId, packData, packError]);

  const crossTabHints = useMemo(() => {
    const q = query.trim();
    if (!q || filtered.length > 0) return [];
    const hints: Array<{ label: string; count: number; targetTab: CatalogTab; targetStyle?: CatalogIconStyle }> = [];

    if (tab === 'icons') {
      const altStyle: CatalogIconStyle = iconStyle === 'stroke' ? 'fill' : 'stroke';
      const altPack: CatalogPackId = altStyle === 'stroke' ? 'lucide' : 'heroicons-solid';
      const altEntries = packData[altPack];
      if (altEntries) {
        const count = filterCatalogEntries(altEntries, q).length;
        if (count > 0) {
          hints.push({
            label: altStyle === 'stroke' ? `В контурных иконках: ${count}` : `В залитых иконках: ${count}`,
            count,
            targetTab: 'icons',
            targetStyle: altStyle,
          });
        }
      }
      const shapesEntries = packData['material-expressive'];
      if (shapesEntries) {
        const count = filterCatalogEntries(shapesEntries, q).length;
        if (count > 0) {
          hints.push({
            label: `В фигурах нашлось: ${count}`,
            count,
            targetTab: 'shapes',
          });
        }
      }
    } else {
      const lucideEntries = packData.lucide;
      const heroEntries = packData['heroicons-solid'];
      const lucideCount = lucideEntries ? filterCatalogEntries(lucideEntries, q).length : 0;
      const heroCount = heroEntries ? filterCatalogEntries(heroEntries, q).length : 0;
      if (lucideCount > 0) {
        hints.push({
          label: `В иконках (контур): ${lucideCount}`,
          count: lucideCount,
          targetTab: 'icons',
          targetStyle: 'stroke',
        });
      } else if (heroCount > 0) {
        hints.push({
          label: `В иконках (заливка): ${heroCount}`,
          count: heroCount,
          targetTab: 'icons',
          targetStyle: 'fill',
        });
      }
    }
    return hints;
  }, [query, filtered.length, tab, iconStyle, packData]);

  // При вводе текста автоматически выделяем первый результат
  useEffect(() => {
    setPage(0);
    if (query.trim()) {
      setSelectedId(filtered[0]?.id ?? null);
    } else if (selectedId && !filtered.some((item) => item.id === selectedId)) {
      setSelectedId(null);
    }
  }, [query, category, iconStyle]);

  // Если переключились на вкладку/категорию с активным поиском и список обновился
  useEffect(() => {
    if (query.trim() && filtered.length > 0 && (!selectedId || !filtered.some((i) => i.id === selectedId))) {
      setSelectedId(filtered[0].id);
    }
  }, [filtered, query, selectedId]);

  const totalPages = tab === 'icons' ? Math.max(1, Math.ceil(filtered.length / PAGE_SIZE)) : 1;
  const safePage = Math.min(page, totalPages - 1);
  const pageItems = useMemo(() => {
    if (tab === 'shapes') return filtered;
    const start = safePage * PAGE_SIZE;
    return filtered.slice(start, start + PAGE_SIZE);
  }, [filtered, safePage, tab]);

  const activeEntry = useMemo(() => {
    if (!selectedId) return null;
    return filtered.find((item) => item.id === selectedId) ?? null;
  }, [filtered, selectedId]);

  // После переключения страницы фокусируем нужную плитку
  useEffect(() => {
    const pendingId = pendingFocusIdRef.current;
    if (!pendingId) return;
    const el = tileRefs.current.get(pendingId);
    if (el) {
      el.focus();
      pendingFocusIdRef.current = null;
    }
  }, [pageItems, selectedId]);

  const cols = tab === 'shapes' ? SHAPE_COLS : ICON_COLS;

  const parseTargetSize = useCallback((): number => {
    const parsed = Number(sizeInput.replace(',', '.').trim());
    if (Number.isFinite(parsed) && parsed >= 8 && parsed <= 4096) {
      return parsed;
    }
    return computeInitialSize(tab);
  }, [sizeInput, computeInitialSize, tab]);

  const handleSizeChange = (val: string) => {
    setSizeInput(val);
    const num = Number(val.replace(',', '.').trim());
    if (Number.isFinite(num) && num >= 8 && num <= 4096) {
      rememberedManualSizes.set(getDocumentSizeKey(tab), Math.round(num));
    }
  };

  const insertEntry = useCallback(
    (entry: CatalogEntry, keepOpen: boolean) => {
      if (busy) return;
      setBusy(true);
      setShowBusyLabel(false);
      const busyTimer = window.setTimeout(() => setShowBusyLabel(true), 150);

      try {
        const { st, ab } = getActiveArtboardContext();
        const size = parseTargetSize();
        const center = computeCatalogInsertCenter(ab, getLastViewportCenter(), repeatIndex);
        const layer = buildCatalogLayer(entry, {
          size,
          color,
          centerX: center.x,
          centerY: center.y,
        });
        addLayers([layer], {
          select: true,
          parentGroupId: st.editingGroupId ?? null,
        });
        setRepeatIndex((prev) => prev + 1);
        const msg =
          entry.pack === 'material-expressive'
            ? `Вставлена фигура "${entry.ru}"`
            : `Вставлена иконка "${entry.ru}"`;

        if (keepOpen) {
          onNotice(msg);
        } else {
          if (onInserted) {
            onInserted(msg);
          } else {
            onNotice(msg);
          }
          onClose();
        }
      } catch (err) {
        const details = err instanceof Error ? err.message : 'неизвестная ошибка';
        onNotice(`Не удалось вставить объект: ${details}`);
      } finally {
        window.clearTimeout(busyTimer);
        setShowBusyLabel(false);
        setBusy(false);
      }
    },
    [busy, color, onClose, onInserted, onNotice, parseTargetSize, repeatIndex]
  );

  const insertExternalLayer = useCallback(
    (layer: PathLayer | GroupLayer, label: string, keepOpen: boolean) => {
      if (busy) return;
      setBusy(true);
      try {
        const { st, ab } = getActiveArtboardContext();
        const center = computeCatalogInsertCenter(ab, getLastViewportCenter(), repeatIndex);
        const placed: PathLayer | GroupLayer =
          layer.type === 'path'
            ? { ...layer, x: layer.x + center.x, y: layer.y + center.y }
            : {
                ...layer,
                x: layer.x + center.x,
                y: layer.y + center.y,
              };
        addLayers([placed], {
          select: true,
          parentGroupId: st.editingGroupId ?? null,
        });
        setRepeatIndex((prev) => prev + 1);
        const msg = `Вставлена иконка "${label}"`;
        if (keepOpen) {
          onNotice(msg);
        } else {
          if (onInserted) onInserted(msg);
          else onNotice(msg);
          onClose();
        }
      } catch (err) {
        const details = err instanceof Error ? err.message : 'неизвестная ошибка';
        onNotice(`Не удалось вставить объект: ${details}`);
      } finally {
        setBusy(false);
      }
    },
    [busy, onClose, onInserted, onNotice, repeatIndex]
  );

  // Собственная обработка Escape: под-окно лицензии -> очистка поиска -> закрытие окна
  useEffect(() => {
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || licenseOpen) return;
      if (busy) return;
      event.preventDefault();
      event.stopPropagation();
      if (isBuiltInTab && query.trim().length > 0) {
        setQuery('');
        setSelectedId(null);
        searchInputRef.current?.focus();
        return;
      }
      if (!isBuiltInTab && externalSearchRef.current && externalSearchRef.current.value.trim().length > 0) {
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
        setter?.call(externalSearchRef.current, '');
        externalSearchRef.current.dispatchEvent(new Event('input', { bubbles: true }));
        externalSearchRef.current.focus();
        return;
      }
      onClose();
    };
    window.addEventListener('keydown', handleEscape);
    return () => window.removeEventListener('keydown', handleEscape);
  }, [busy, isBuiltInTab, licenseOpen, onClose, query]);

  const moveSelection = useCallback(
    (delta: number) => {
      if (filtered.length === 0) return;
      const curGlobalIdx = selectedId ? filtered.findIndex((i) => i.id === selectedId) : -1;
      const nextGlobalIdx =
        curGlobalIdx === -1
          ? 0
          : Math.max(0, Math.min(filtered.length - 1, curGlobalIdx + delta));
      const nextItem = filtered[nextGlobalIdx];
      if (!nextItem) return;

      const nextPage = tab === 'icons' ? Math.floor(nextGlobalIdx / PAGE_SIZE) : 0;
      setSelectedId(nextItem.id);
      if (nextPage !== safePage) {
        setPage(nextPage);
        pendingFocusIdRef.current = nextItem.id;
      } else {
        const el = tileRefs.current.get(nextItem.id);
        if (el) {
          el.focus();
          el.scrollIntoView({ block: 'nearest' });
        }
      }
    },
    [filtered, safePage, selectedId, tab]
  );

  const handleSearchKeyDown = (e: ReactKeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && activeEntry) {
      e.preventDefault();
      insertEntry(activeEntry, e.shiftKey);
      return;
    }
    if (e.key === 'ArrowDown' && pageItems.length > 0) {
      e.preventDefault();
      const targetId = activeEntry?.id ?? pageItems[0].id;
      setSelectedId(targetId);
      const el = tileRefs.current.get(targetId);
      if (el) el.focus();
    }
  };

  const handleGridKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      moveSelection(1);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      moveSelection(-1);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      moveSelection(cols);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      const curIdx = selectedId ? filtered.findIndex((i) => i.id === selectedId) : 0;
      if (curIdx < cols) {
        searchInputRef.current?.focus();
      } else {
        moveSelection(-cols);
      }
    } else if (e.key === 'Enter' && activeEntry) {
      e.preventDefault();
      insertEntry(activeEntry, e.shiftKey);
    } else if (
      e.key.length === 1 &&
      !e.ctrlKey &&
      !e.metaKey &&
      !e.altKey
    ) {
      searchInputRef.current?.focus();
    }
  };

  const packShortName =
    activePackId === 'material-expressive'
      ? 'Material 3'
      : activePackId === 'heroicons-solid'
        ? 'Heroicons'
        : 'Lucide';

  const canInsert = isBuiltInTab
    ? Boolean(activeEntry)
    : tab === 'online'
      ? Boolean(onlineSelection?.ready)
      : Boolean(customSelection?.canInsert);

  const footerAttributionText = isBuiltInTab
    ? activeEntry
      ? `${activeEntry.ru} · ${packShortName}`
      : `${activePackMeta.label} · ${activePackMeta.license}`
    : tab === 'online'
      ? onlineSelection
        ? `${onlineSelection.label} · ${onlineSelection.collection?.name ?? 'Iconify'}${
            onlineSelection.collection?.licenseTitle ? ` (${onlineSelection.collection.licenseTitle})` : ''
          }`
        : 'Iconify · открытые наборы векторов'
      : customSelection
        ? `${customSelection.name} · Ваш файл`
        : 'Мои SVG и ZIP · локальная библиотека';

  const handlePrimaryInsert = (keepOpen: boolean) => {
    if (isBuiltInTab) {
      if (activeEntry) insertEntry(activeEntry, keepOpen);
    } else {
      externalInsertRef.current?.(keepOpen);
    }
  };

  return (
    <>
      <Dialog
        open
        title="Иконки и фигуры"
        size="lg"
        busy={busy}
        dismissOnEscape={false}
        initialFocusRef={isBuiltInTab ? searchInputRef : externalSearchRef}
        onClose={onClose}
        bodyClassName="flex min-h-0 flex-1 flex-col gap-3 p-4"
        footer={
          <div className="flex w-full items-center justify-between gap-3">
            {isBuiltInTab ? (
              <button
                type="button"
                onClick={() => setLicenseOpen(true)}
                className="ui-focus-ring min-w-0 truncate rounded px-1 py-0.5 text-left text-[11px] text-paper-muted transition-colors hover:text-paper-ink"
                title="Открыть сведения об авторе и лицензии"
              >
                {footerAttributionText}
              </button>
            ) : (
              <span className="min-w-0 truncate px-1 py-0.5 text-left text-[11px] text-paper-muted">
                {footerAttributionText}
              </span>
            )}
            <div className="flex shrink-0 items-center gap-2">
              <Button variant="ghost" size="sm" onClick={onClose} disabled={busy}>
                Отмена
              </Button>
              <Button
                variant="primary"
                size="sm"
                className="min-w-[88px]"
                disabled={!canInsert || busy}
                title="Enter: вставить и закрыть · Shift+Enter: вставить и оставить окно открытым"
                onClick={(e) => handlePrimaryInsert(e.shiftKey)}
              >
                {showBusyLabel ? 'Вставляю…' : 'Вставить'}
              </Button>
            </div>
          </div>
        }
      >
        <div className="flex flex-col gap-2.5">
          {/* Вкладки по смыслу + переключатель стиля внутри иконок */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="ui-seg-track flex items-center gap-0.5 rounded-lg p-0.5" role="tablist" aria-label="Раздел каталога">
              {(
                [
                  { id: 'icons', label: 'Иконки' },
                  { id: 'shapes', label: 'Фигуры' },
                  ...(onlineIconsEnabled ? [{ id: 'online' as const, label: 'Онлайн' }] : []),
                  { id: 'custom', label: 'Мои' },
                ] as ReadonlyArray<{ id: CatalogModalTab; label: string }>
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={tab === item.id}
                  onClick={() => setTab(item.id)}
                  className={`ui-focus-ring rounded-md px-3 py-1 text-[12px] font-medium transition-colors ${
                    tab === item.id
                      ? 'ui-seg-active text-paper-ink'
                      : 'text-paper-muted hover:text-paper-ink'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>

            {tab === 'icons' && (
              <div
                className="ui-seg-track flex items-center gap-0.5 rounded-lg p-0.5"
                role="radiogroup"
                aria-label="Стиль иконок"
              >
                <button
                  type="button"
                  role="radio"
                  aria-checked={iconStyle === 'stroke'}
                  onClick={() => setIconStyle('stroke')}
                  className={`ui-focus-ring rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors ${
                    iconStyle === 'stroke'
                      ? 'ui-seg-active text-paper-ink'
                      : 'text-paper-muted hover:text-paper-ink'
                  }`}
                >
                  Контур
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={iconStyle === 'fill'}
                  onClick={() => setIconStyle('fill')}
                  className={`ui-focus-ring rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors ${
                    iconStyle === 'fill'
                      ? 'ui-seg-active text-paper-ink'
                      : 'text-paper-muted hover:text-paper-ink'
                  }`}
                >
                  Заливка
                </button>
              </div>
            )}
          </div>

          {tab === 'online' && onlineIconsEnabled && (
            <OnlineCatalogTab
              size={parseTargetSize()}
              color={color}
              onInsertLayer={insertExternalLayer}
              onSelectionChange={setOnlineSelection}
              onNotice={onNotice}
              onRegisterTrigger={registerExternalTrigger}
              onSwitchOffline={() => setTab('icons')}
              searchRef={externalSearchRef}
            />
          )}

          {tab === 'custom' && (
            <CustomLibraryTab
              size={parseTargetSize()}
              color={color}
              onInsertLayer={insertExternalLayer}
              onSelectionChange={setCustomSelection}
              onNotice={onNotice}
              onRegisterTrigger={registerExternalTrigger}
              searchRef={externalSearchRef}
            />
          )}

          {isBuiltInTab && (
            <>
          {/* Поиск + категории */}
          <div className="flex items-center gap-2">
            <div className="relative min-w-0 flex-1">
              <Search
                className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-paper-muted"
                strokeWidth={1.8}
              />
              <input
                ref={searchInputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={handleSearchKeyDown}
                placeholder={
                  tab === 'shapes'
                    ? 'Поиск фигур (печенье, звезда, облако...)'
                    : 'Поиск по-русски или по-английски (стрелка, сердце, mail...)'
                }
                aria-label="Поиск в каталоге"
                className="ui-focus-ring h-9 w-full rounded-lg border border-paper-border bg-ui-control pr-8 pl-9 text-[13px] text-paper-ink placeholder:text-paper-muted/70 outline-none focus:border-paper-accent"
              />
              {query && (
                <button
                  type="button"
                  aria-label="Очистить поиск"
                  onClick={() => {
                    setQuery('');
                    setSelectedId(null);
                    searchInputRef.current?.focus();
                  }}
                  className="absolute top-1/2 right-2 flex h-5 w-5 -translate-y-1/2 items-center justify-center rounded text-paper-muted hover:bg-paper-hover hover:text-paper-ink"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            {tab === 'icons' && (
              <Select
                value={category}
                options={CATEGORY_OPTIONS}
                size="md"
                onChange={(val) => setCategory(val)}
                ariaLabel="Категория иконок"
                className="w-[136px] shrink-0 sm:w-[156px]"
              />
            )}
          </div>

          {/* Фиксированная область сетки (высота не прыгает при смене вкладок и поиске) */}
          <div className="flex h-[328px] flex-col">
            {isCurrentError ? (
              <div className="flex flex-1 flex-col items-center justify-center gap-2.5 text-center">
                <p className="text-[13px] text-paper-muted">Не удалось открыть набор</p>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => setReloadNonce((n) => n + 1)}
                >
                  Повторить
                </Button>
              </div>
            ) : isCurrentLoading ? (
              <div className="flex flex-1 items-center justify-center text-[13px] text-paper-muted">
                {showLoadingText
                  ? tab === 'shapes'
                    ? 'Загружаю фигуры…'
                    : 'Загружаю иконки…'
                  : null}
              </div>
            ) : pageItems.length === 0 ? (
              <div className="flex flex-1 flex-col items-center justify-center gap-2.5 text-center">
                <p className="text-[13px] text-paper-muted">Ничего не нашлось</p>
                <div className="flex flex-wrap items-center justify-center gap-2">
                  {(query || category !== 'all') && (
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => {
                        setQuery('');
                        setCategory('all');
                        setSelectedId(null);
                        searchInputRef.current?.focus();
                      }}
                    >
                      Сбросить поиск
                    </Button>
                  )}
                  {crossTabHints.map((hint) => (
                    <Button
                      key={hint.label}
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        setTab(hint.targetTab);
                        if (hint.targetStyle) setIconStyle(hint.targetStyle);
                        setCategory('all');
                      }}
                    >
                      {hint.label}
                    </Button>
                  ))}
                </div>
              </div>
            ) : (
              <div
                ref={gridRef}
                role="listbox"
                aria-label={tab === 'shapes' ? 'Фигуры' : 'Иконки'}
                tabIndex={-1}
                onKeyDown={handleGridKeyDown}
                className={`grid min-h-0 flex-1 content-start gap-1 overflow-y-auto pr-1 outline-none ${
                  tab === 'shapes'
                    ? 'grid-cols-5 sm:grid-cols-7'
                    : 'grid-cols-4 sm:grid-cols-8'
                }`}
              >
                {pageItems.map((entry, idx) => {
                  const isSelected = activeEntry?.id === entry.id;
                  const isTabStop = activeEntry
                    ? activeEntry.id === entry.id
                    : idx === 0;
                  const isFillEntry = entry.style === 'fill';

                  return (
                    <button
                      key={`${entry.pack}:${entry.id}`}
                      ref={(node) => {
                        if (node) tileRefs.current.set(entry.id, node);
                        else tileRefs.current.delete(entry.id);
                      }}
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      aria-label={entry.ru}
                      tabIndex={isTabStop ? 0 : -1}
                      title={`${entry.ru} (${entry.name})`}
                      onClick={() => setSelectedId(entry.id)}
                      onDoubleClick={() => insertEntry(entry, false)}
                      className={`ui-focus-ring flex aspect-square items-center justify-center rounded-lg transition-colors ${
                        isSelected
                          ? 'bg-paper-accent/15 text-paper-ink ring-1 ring-inset ring-paper-accent'
                          : isFillEntry
                            ? 'text-paper-muted hover:bg-paper-hover hover:text-paper-ink'
                            : 'text-paper-ink hover:bg-paper-hover'
                      }`}
                    >
                      <CatalogPreviewSvg
                        entry={entry}
                        className={tab === 'shapes' ? 'h-10 w-10' : 'h-6 w-6'}
                      />
                    </button>
                  );
                })}
              </div>
            )}

            {/* Пагинация (показывается только при > 64 отфильтрованных иконках) */}
            {totalPages > 1 && pageItems.length > 0 && (
              <div className="flex shrink-0 items-center justify-between pt-2 text-[11px] text-paper-muted">
                <span>
                  {safePage * PAGE_SIZE + 1}–{Math.min((safePage + 1) * PAGE_SIZE, filtered.length)} из{' '}
                  {filtered.length}
                </span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    aria-label="Предыдущая страница"
                    disabled={safePage === 0}
                    onClick={() => {
                      const prev = Math.max(0, safePage - 1);
                      setPage(prev);
                      gridRef.current?.scrollTo?.({ top: 0 });
                    }}
                    className="ui-focus-ring flex h-6 w-6 items-center justify-center rounded text-paper-muted hover:bg-paper-hover hover:text-paper-ink disabled:opacity-40"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" />
                  </button>
                  <span className="min-w-[40px] text-center tabular-nums">
                    {safePage + 1} / {totalPages}
                  </span>
                  <button
                    type="button"
                    aria-label="Следующая страница"
                    disabled={safePage >= totalPages - 1}
                    onClick={() => {
                      const next = Math.min(totalPages - 1, safePage + 1);
                      setPage(next);
                      gridRef.current?.scrollTo?.({ top: 0 });
                    }}
                    className="ui-focus-ring flex h-6 w-6 items-center justify-center rounded text-paper-muted hover:bg-paper-hover hover:text-paper-ink disabled:opacity-40"
                  >
                    <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            )}
          </div>
            </>
          )}

          {/* Одна компактная строка настроек вставки */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-ui-border-soft pt-2.5">
            <div className="flex items-center gap-4">
              <label
                className="flex items-center gap-2 text-[12px] text-paper-muted"
                title={
                  tab === 'icons'
                    ? 'Размер вместе с авторскими полями внутри квадрата иконки'
                    : 'Размер по габаритам контура фигуры'
                }
              >
                <span>Размер</span>
                <div className="flex items-center gap-1">
                  <input
                    type="number"
                    min={8}
                    max={4096}
                    step={8}
                    value={sizeInput}
                    onChange={(e) => handleSizeChange(e.target.value)}
                    aria-label="Размер в пикселях"
                    className="ui-focus-ring h-7 w-[68px] rounded-md border border-paper-border bg-ui-control px-2 text-right text-[12px] text-paper-ink tabular-nums outline-none focus:border-paper-accent"
                  />
                  <span className="text-[11px] text-paper-muted">px</span>
                </div>
              </label>

              <div className="flex items-center gap-2 text-[12px] text-paper-muted">
                <span>Цвет</span>
                <ColorField
                  value={color}
                  onChange={setColor}
                  ariaLabel="Цвет вставки"
                />
              </div>
            </div>

            <span className="hidden text-[11px] text-paper-muted sm:inline">
              Enter: вставить · Shift+Enter: не закрывать
            </span>
          </div>
        </div>
      </Dialog>

      {licenseOpen && (
        <Dialog
          open
          layer="confirm"
          size="md"
          title={`Лицензия: ${activeLicense.packName}`}
          onClose={() => setLicenseOpen(false)}
          footer={
            <div className="flex w-full items-center justify-end gap-2">
              <Button variant="primary" size="sm" onClick={() => setLicenseOpen(false)}>
                Понятно
              </Button>
            </div>
          }
        >
          <div className="flex flex-col gap-2.5 text-[12px] text-paper-ink">
            <p className="rounded-lg bg-ui-control px-3 py-2 text-paper-ink">
              {activeLicense.summaryRu}.
            </p>
            <div className="grid grid-cols-[76px_1fr] gap-y-1 text-[12px]">
              <span className="text-paper-muted">Автор</span>
              <span>{activeLicense.author}</span>
              <span className="text-paper-muted">Лицензия</span>
              <span>{activeLicense.license}</span>
              <span className="text-paper-muted">Источник</span>
              <a
                href={activeLicense.attributionUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex min-w-0 items-center gap-1 truncate text-paper-accent hover:underline"
              >
                <span className="truncate">{activeLicense.attributionUrl}</span>
                <ExternalLink className="h-3 w-3 shrink-0" />
              </a>
            </div>
            <pre className="max-h-[200px] overflow-auto rounded-lg border border-ui-border-soft bg-ui-control p-2.5 font-mono text-[10px] leading-relaxed whitespace-pre-wrap text-paper-muted">
              {activeLicense.licenseText}
            </pre>
          </div>
        </Dialog>
      )}
    </>
  );
}
