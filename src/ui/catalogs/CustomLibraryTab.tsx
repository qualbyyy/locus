import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';
import { ChevronLeft, ChevronRight, FolderPlus, Search, Trash2, Upload, X } from 'lucide-react';
import {
  clearCustomCatalog,
  deleteCustomCatalogItem,
  getCustomCatalogGeometry,
  listCustomCatalog,
  type CustomCatalogMeta,
} from './customStore';
import {
  buildLayerFromSafeSvg,
  type SafeSvgIconData,
  type SvgTone,
} from './safeSvgParser';
import { SafeSvgPreview } from './SafeSvgPreview';
import { normalizeSearchText } from './search';
import { importCustomSvgFiles, type CustomImportReport } from './zipImport';
import { Button } from '../primitives/Button';
import type { GroupLayer, PathLayer } from '../../core/types';

function toneBackdropClass(tone: SvgTone, selected: boolean): string {
  if (selected) {
    return 'bg-paper-accent/15 ring-1 ring-inset ring-paper-accent';
  }
  switch (tone) {
    case 'light':
      return 'bg-[#1f1e1d] text-[#f5f3ef] hover:bg-[#2c2a28]';
    case 'dark':
      return 'bg-[#f4f2ee] text-[#1c1b1a] hover:bg-[#e8e4dc]';
    case 'mixed':
      return 'bg-[#8a8680]/25 hover:bg-[#8a8680]/35';
    default:
      return 'text-paper-ink hover:bg-paper-hover';
  }
}

export interface CustomSelectionMeta {
  name: string;
  fileName: string;
  canInsert: boolean;
}

const CUSTOM_PAGE_SIZE = 60;

export function CustomLibraryTab({
  size,
  color,
  onInsertLayer,
  onSelectionChange,
  onNotice,
  onRegisterTrigger,
  searchRef,
}: {
  size: number;
  color: string;
  onInsertLayer: (layer: PathLayer | GroupLayer, label: string, keepOpen: boolean) => void;
  onSelectionChange: (sel: CustomSelectionMeta | null) => void;
  onNotice: (msg: string) => void;
  onRegisterTrigger: (fn: ((keepOpen: boolean) => void) | null) => void;
  searchRef: React.RefObject<HTMLInputElement | null>;
}) {
  const [items, setItems] = useState<CustomCatalogMeta[]>([]);
  const [geoMap, setGeoMap] = useState<Record<string, SafeSvgIconData>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(0);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const [progress, setProgress] = useState<{ cur: number; total: number } | null>(null);
  const [report, setReport] = useState<CustomImportReport | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const gridRef = useRef<HTMLDivElement | null>(null);
  const attemptedGeoRef = useRef<Set<string>>(new Set());

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await Promise.race([
        listCustomCatalog(),
        new Promise<never>((_, reject) =>
          window.setTimeout(() => reject(new Error('Таймаут чтения локальной библиотеки')), 6000)
        ),
      ]);
      setItems(list);
      const inline: Record<string, SafeSvgIconData> = {};
      for (const m of list) {
        if (m.inlinePreview) inline[m.id] = m.inlinePreview;
      }
      if (Object.keys(inline).length > 0) {
        setGeoMap((prev) => ({ ...inline, ...prev }));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось открыть библиотеку');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const filtered = useMemo(() => {
    const q = normalizeSearchText(query);
    if (!q) return items;
    const tokens = q.split(' ');
    return items.filter((item) => {
      const hay = normalizeSearchText(`${item.name} ${item.fileName}`);
      return tokens.every((t) => hay.includes(t));
    });
  }, [items, query]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / CUSTOM_PAGE_SIZE));
  const safePage = Math.min(page, totalPages - 1);
  const pageItems = useMemo(
    () => filtered.slice(safePage * CUSTOM_PAGE_SIZE, (safePage + 1) * CUSTOM_PAGE_SIZE),
    [filtered, safePage]
  );

  // Ленивая подгрузка геометрии строго для элементов текущей видимой страницы (без повторов ошибок)
  useEffect(() => {
    const missing = pageItems.filter((m) => !geoMap[m.id] && !attemptedGeoRef.current.has(m.id));
    if (missing.length === 0) return;
    let cancelled = false;
    (async () => {
      const loaded: Record<string, SafeSvgIconData> = {};
      for (const m of missing) {
        const data = await getCustomCatalogGeometry(m.id).catch(() => null);
        if (cancelled) return;
        // Отмечаем попытку только после фактического завершения (не на отмене)
        attemptedGeoRef.current.add(m.id);
        if (data) loaded[m.id] = data;
      }
      if (!cancelled && Object.keys(loaded).length > 0) {
        setGeoMap((prev) => ({ ...prev, ...loaded }));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [pageItems, geoMap]);

  const activeMeta = useMemo(
    () => (selectedId ? filtered.find((i) => i.id === selectedId) ?? null : null),
    [filtered, selectedId]
  );

  const activeReady = Boolean(activeMeta && geoMap[activeMeta.id]);

  useEffect(() => {
    if (activeMeta) {
      onSelectionChange({
        name: activeMeta.name,
        fileName: activeMeta.fileName,
        canInsert: activeReady,
      });
    } else {
      onSelectionChange(null);
    }
  }, [activeMeta, activeReady, onSelectionChange]);

  const insertItem = useCallback(
    async (meta: CustomCatalogMeta, keepOpen: boolean) => {
      try {
        const data = geoMap[meta.id] ?? (await getCustomCatalogGeometry(meta.id));
        if (!data) {
          onNotice('Не удалось прочитать геометрию файла');
          return;
        }
        const layer = buildLayerFromSafeSvg(data, meta.name, {
          size,
          color,
          centerX: 0,
          centerY: 0,
          fit: 'viewBox',
          idPrefix: 'custom',
        });
        onInsertLayer(layer, meta.name, keepOpen);
      } catch (err) {
        onNotice(err instanceof Error ? err.message : 'Ошибка вставки SVG');
      }
    },
    [color, geoMap, onInsertLayer, onNotice, size]
  );

  useEffect(() => {
    if (!activeMeta) {
      onRegisterTrigger(null);
      return;
    }
    onRegisterTrigger((keepOpen) => {
      void insertItem(activeMeta, keepOpen);
    });
    return () => onRegisterTrigger(null);
  }, [activeMeta, insertItem, onRegisterTrigger]);

  const handleFiles = useCallback(
    async (fileList: FileList | File[]) => {
      const files = Array.from(fileList);
      if (files.length === 0 || importing) return;
      setImporting(true);
      setReport(null);
      setProgress({ cur: 0, total: files.length });
      try {
        const res = await importCustomSvgFiles(files, (cur, total) => {
          setProgress({ cur, total });
        });
        setReport(res);
        if (res.added > 0) {
          await refresh();
          setSelectedId(res.saved[0]?.id ?? null);
          onNotice(`Добавлено ${res.added} из ${res.total}`);
        } else if (res.skipped.length > 0) {
          onNotice(`Не добавлено: ${res.skipped[0].reason}`);
        }
      } catch (err) {
        onNotice(err instanceof Error ? err.message : 'Ошибка импорта');
      } finally {
        setImporting(false);
        setProgress(null);
      }
    },
    [importing, onNotice, refresh]
  );

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      void handleFiles(e.dataTransfer.files);
    }
  };

  const handleDelete = async (meta: CustomCatalogMeta) => {
    try {
      await deleteCustomCatalogItem(meta.id);
      attemptedGeoRef.current.delete(meta.id);
      setItems((prev) => prev.filter((i) => i.id !== meta.id));
      setGeoMap((prev) => {
        if (!(meta.id in prev)) return prev;
        const next = { ...prev };
        delete next[meta.id];
        return next;
      });
      if (selectedId === meta.id) setSelectedId(null);
      onNotice(`Удалено "${meta.name}"`);
    } catch (err) {
      onNotice(err instanceof Error ? err.message : 'Не удалось удалить файл');
    }
  };

  const handleClear = async () => {
    try {
      await clearCustomCatalog();
      setItems([]);
      setGeoMap({});
      setSelectedId(null);
      setConfirmClear(false);
      setReport(null);
      onNotice('Библиотека очищена');
    } catch (err) {
      onNotice(err instanceof Error ? err.message : 'Не удалось очистить библиотеку');
    }
  };

  const handleSearchKeyDown = (e: ReactKeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && activeMeta) {
      e.preventDefault();
      void insertItem(activeMeta, e.shiftKey);
    }
  };

  return (
    <div
      className="flex flex-col gap-2.5"
      onDragOver={(e) => {
        e.preventDefault();
        setDragActive(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node)) {
          setDragActive(false);
        }
      }}
      onDrop={handleDrop}
    >
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept=".svg,.zip"
        className="hidden"
        onChange={(e) => {
          if (e.target.files) void handleFiles(e.target.files);
          e.target.value = '';
        }}
      />

      <div className="flex items-center gap-2">
        <div className="relative min-w-0 flex-1">
          <Search
            className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-paper-muted"
            strokeWidth={1.8}
          />
          <input
            ref={searchRef}
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setPage(0);
              if (!e.target.value.trim()) setSelectedId(null);
            }}
            onKeyDown={handleSearchKeyDown}
            placeholder="Поиск по своим файлам..."
            aria-label="Поиск в своих файлах"
            className="ui-focus-ring h-9 w-full rounded-lg border border-paper-border bg-ui-control pr-8 pl-9 text-[13px] text-paper-ink placeholder:text-paper-muted/70 outline-none focus:border-paper-accent"
          />
          {query && (
            <button
              type="button"
              aria-label="Очистить поиск"
              onClick={() => {
                setQuery('');
                setSelectedId(null);
                searchRef.current?.focus();
              }}
              className="absolute top-1/2 right-2 flex h-5 w-5 -translate-y-1/2 items-center justify-center rounded text-paper-muted hover:bg-paper-hover hover:text-paper-ink"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        <Button
          variant="secondary"
          size="sm"
          disabled={importing}
          onClick={() => fileInputRef.current?.click()}
          className="h-9 shrink-0 px-3"
        >
          <Upload className="h-3.5 w-3.5" />
          <span>{importing ? 'Импорт...' : 'SVG / ZIP'}</span>
        </Button>

        {items.length > 0 && !confirmClear && (
          <button
            type="button"
            onClick={() => setConfirmClear(true)}
            title="Очистить библиотеку"
            aria-label="Очистить библиотеку"
            className="ui-focus-ring flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-paper-border bg-ui-control text-paper-muted transition-colors hover:bg-paper-hover hover:text-paper-danger"
          >
            <Trash2 className="h-4 w-4" />
          </button>
        )}
        {confirmClear && (
          <div className="flex shrink-0 items-center gap-1">
            <Button variant="danger" size="sm" onClick={() => void handleClear()}>
              Очистить
            </Button>
            <Button variant="ghost" size="sm" onClick={() => setConfirmClear(false)}>
              Нет
            </Button>
          </div>
        )}
      </div>

      {progress && (
        <div className="rounded-lg border border-ui-border-soft bg-ui-control px-3 py-1.5 text-[11px] text-paper-muted">
          Разбираю файлы: {progress.cur} из {progress.total}...
        </div>
      )}

      {report && report.skipped.length > 0 && (
        <div className="flex flex-col gap-1 rounded-lg border border-ui-border-soft bg-ui-control px-3 py-2 text-[11px]">
          <div className="flex items-center justify-between text-paper-ink">
            <span>
              Добавлено {report.added} из {report.total}. Пропущено: {report.skipped.length}
            </span>
            <button
              type="button"
              onClick={() => setReport(null)}
              className="text-paper-muted hover:text-paper-ink"
              aria-label="Скрыть отчёт"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="max-h-16 overflow-y-auto text-paper-muted">
            {report.skipped.slice(0, 12).map((s, i) => (
              <div key={`${s.name}-${i}`} className="truncate">
                {s.name}: {s.reason}
              </div>
            ))}
          </div>
        </div>
      )}

      <div
        className={`flex h-[328px] flex-col rounded-lg transition-colors ${
          dragActive ? 'bg-paper-accent/10 ring-1 ring-inset ring-paper-accent' : ''
        }`}
      >
        {error ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-2.5 text-center">
            <p className="text-[13px] text-paper-muted">{error}</p>
            <Button variant="secondary" size="sm" onClick={() => void refresh()}>
              Повторить
            </Button>
          </div>
        ) : loading ? (
          <div className="flex flex-1 items-center justify-center text-[13px] text-paper-muted">
            Открываю библиотеку...
          </div>
        ) : items.length === 0 ? (
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="ui-focus-ring flex flex-1 flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-paper-border px-6 text-center transition-colors hover:border-paper-accent hover:bg-paper-hover/40"
          >
            <FolderPlus className="h-7 w-7 text-paper-muted" strokeWidth={1.6} />
            <span className="text-[13px] font-medium text-paper-ink">
              Перетащи сюда файлы SVG или ZIP
            </span>
            <span className="max-w-sm text-[11px] text-paper-muted">
              Сохраняются локально без сети. В документ вставляются обычным редактируемым вектором.
              Лимит: до 256 КБ на файл и до 256 файлов за раз.
            </span>
          </button>
        ) : filtered.length === 0 ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-2 text-center">
            <p className="text-[13px] text-paper-muted">Ничего не нашлось</p>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                setQuery('');
                searchRef.current?.focus();
              }}
            >
              Сбросить поиск
            </Button>
          </div>
        ) : (
          <div
            ref={gridRef}
            role="listbox"
            aria-label="Свои иконки"
            className="grid min-h-0 flex-1 grid-cols-4 content-start gap-1.5 overflow-y-auto pr-1 sm:grid-cols-6"
          >
            {pageItems.map((meta) => {
              const isSelected = activeMeta?.id === meta.id;
              const geo = geoMap[meta.id];
              return (
                <div key={meta.id} className="group relative">
                  <button
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    aria-label={meta.name}
                    title={meta.fileName}
                    onClick={() => setSelectedId(meta.id)}
                    onDoubleClick={() => geo && void insertItem(meta, false)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && geo) {
                        e.preventDefault();
                        void insertItem(meta, e.shiftKey);
                      }
                    }}
                    className={`ui-focus-ring flex aspect-square w-full flex-col items-center justify-center gap-1 rounded-lg p-2 transition-colors ${toneBackdropClass(
                      meta.tone,
                      isSelected
                    )}`}
                  >
                    {geo ? (
                      <SafeSvgPreview data={geo} className="h-8 w-8" />
                    ) : (
                      <span className="h-8 w-8 rounded bg-ui-control/50" />
                    )}
                    <span className="w-full truncate text-center text-[10px] leading-tight opacity-80">
                      {meta.name}
                    </span>
                  </button>
                  <button
                    type="button"
                    aria-label={`Удалить ${meta.name}`}
                    title="Удалить из библиотеки"
                    onClick={(e) => {
                      e.stopPropagation();
                      void handleDelete(meta);
                    }}
                    className="absolute top-1 right-1 flex h-5 w-5 items-center justify-center rounded bg-[var(--bg-elevated)]/90 text-paper-muted opacity-0 transition-opacity hover:text-paper-danger group-hover:opacity-100 focus:opacity-100"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              );
            })}
          </div>
        )}
        {totalPages > 1 && pageItems.length > 0 && (
          <div className="flex shrink-0 items-center justify-between pt-2 text-[11px] text-paper-muted">
            <span>
              {safePage * CUSTOM_PAGE_SIZE + 1}–{Math.min((safePage + 1) * CUSTOM_PAGE_SIZE, filtered.length)} из{' '}
              {filtered.length}
            </span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                aria-label="Предыдущая страница"
                disabled={safePage === 0}
                onClick={() => {
                  setPage((p) => Math.max(0, p - 1));
                  gridRef.current?.scrollTo?.({ top: 0 });
                }}
                className="ui-focus-ring flex h-6 w-6 items-center justify-center rounded text-paper-muted hover:bg-paper-hover hover:text-paper-ink disabled:opacity-40"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
              <span className="min-w-[44px] text-center tabular-nums">
                {safePage + 1} / {totalPages}
              </span>
              <button
                type="button"
                aria-label="Следующая страница"
                disabled={safePage >= totalPages - 1}
                onClick={() => {
                  setPage((p) => Math.min(totalPages - 1, p + 1));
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
    </div>
  );
}
