import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';
import { ChevronLeft, ChevronRight, Globe, Search, X } from 'lucide-react';
import {
  fetchIconifySvgs,
  getCachedIconifyCollection,
  POPULAR_ICONIFY_COLLECTIONS,
  searchIconify,
  type IconifyCollectionInfo,
} from './iconifyClient';
import { buildLayerFromSafeSvg, parseSafeSvgIcon, type SafeSvgIconData } from './safeSvgParser';
import { SafeSvgPreview } from './SafeSvgPreview';
import { Select, type SelectOption } from '../controls/Select';
import { Button } from '../primitives/Button';
import type { GroupLayer, PathLayer } from '../../core/types';

const ONLINE_PAGE_SIZE = 64;
const QUICK_QUERIES = ['arrow', 'heart', 'star', 'home', 'user', 'camera', 'phone', 'settings'];

const COLLECTION_OPTIONS: SelectOption[] = POPULAR_ICONIFY_COLLECTIONS.map((c) => ({
  value: c.prefix,
  label: c.label,
}));

export interface OnlineSelectionMeta {
  fullId: string;
  label: string;
  collection: IconifyCollectionInfo | null;
  ready: boolean;
}

export function OnlineCatalogTab({
  size,
  color,
  onInsertLayer,
  onSelectionChange,
  onNotice,
  onRegisterTrigger,
  onSwitchOffline,
  searchRef,
}: {
  size: number;
  color: string;
  onInsertLayer: (layer: PathLayer | GroupLayer, label: string, keepOpen: boolean) => void;
  onSelectionChange: (sel: OnlineSelectionMeta | null) => void;
  onNotice: (msg: string) => void;
  onRegisterTrigger: (fn: ((keepOpen: boolean) => void) | null) => void;
  onSwitchOffline: () => void;
  searchRef: React.RefObject<HTMLInputElement | null>;
}) {
  const [query, setQuery] = useState('');
  const [prefix, setPrefix] = useState('');
  const [page, setPage] = useState(0);
  const [results, setResults] = useState<string[]>([]);
  const [total, setTotal] = useState(0);
  const [parsedMap, setParsedMap] = useState<Record<string, SafeSvgIconData>>({});
  const [failedSet, setFailedSet] = useState<Record<string, true>>({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [retryNonce, setRetryNonce] = useState(0);

  const [hasMore, setHasMore] = useState(false);

  const gridRef = useRef<HTMLDivElement | null>(null);

  const activeQuery = query.trim();

  // Дебаунс + AbortController поиск в Iconify API
  useEffect(() => {
    // Сразу сбрасываем выбор и старые карты, чтобы Enter не вставил иконку прошлого запроса
    setSelectedId(null);
    setResults([]);
    setParsedMap({});
    setFailedSet({});
    setHasMore(false);
    setError(null);

    if (!activeQuery) {
      setTotal(0);
      setLoading(false);
      return;
    }

    const controller = new AbortController();
    setLoading(true);
    const timer = window.setTimeout(async () => {
      try {
        const res = await searchIconify(activeQuery, {
          prefix,
          limit: ONLINE_PAGE_SIZE,
          start: page * ONLINE_PAGE_SIZE,
          signal: controller.signal,
        });
        if (controller.signal.aborted) return;
        setResults(res.icons);
        setTotal(res.total);
        // По спецификации Iconify API: если вернулось limit записей, могут быть ещё страницы
        setHasMore(res.icons.length === ONLINE_PAGE_SIZE || res.total === ONLINE_PAGE_SIZE);
        setSelectedId(res.icons[0] ?? null);

        // Загружаем SVG батчем по префиксу (1 запрос на набор вместо 64)
        const svgMap = await fetchIconifySvgs(res.icons, controller.signal);
        if (controller.signal.aborted) return;
        const nextParsed: Record<string, SafeSvgIconData> = {};
        const nextFailed: Record<string, true> = {};
        for (const fullId of res.icons) {
          const item = svgMap.get(fullId);
          if (!item) {
            nextFailed[fullId] = true;
            continue;
          }
          try {
            nextParsed[fullId] = parseSafeSvgIcon(item.svg);
          } catch {
            nextFailed[fullId] = true;
          }
        }
        setParsedMap(nextParsed);
        setFailedSet(nextFailed);
      } catch (err) {
        if (controller.signal.aborted) return;
        setError(
          err instanceof Error && err.name === 'AbortError'
            ? 'Превышено время ожидания Iconify'
            : 'Нет связи с каталогом Iconify'
        );
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }, 260);

    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [activeQuery, prefix, page, retryNonce]);

  const activeInfo = useMemo<OnlineSelectionMeta | null>(() => {
    if (!selectedId) return null;
    const colon = selectedId.indexOf(':');
    const pfx = colon > 0 ? selectedId.slice(0, colon) : '';
    const name = colon > 0 ? selectedId.slice(colon + 1) : selectedId;
    return {
      fullId: selectedId,
      label: name.replace(/-/g, ' '),
      collection: getCachedIconifyCollection(pfx),
      ready: Boolean(parsedMap[selectedId]),
    };
  }, [selectedId, parsedMap]);

  useEffect(() => {
    onSelectionChange(activeInfo);
  }, [activeInfo, onSelectionChange]);

  const insertSelected = useCallback(
    (fullId: string, keepOpen: boolean) => {
      const data = parsedMap[fullId];
      if (!data) {
        onNotice('Иконка ещё загружается или не поддерживается');
        return;
      }
      try {
        const name = fullId.split(':')[1]?.replace(/-/g, ' ') || fullId;
        const layer = buildLayerFromSafeSvg(data, name, {
          size,
          color,
          centerX: 0,
          centerY: 0,
          fit: 'viewBox',
          idPrefix: 'iconify',
        });
        onInsertLayer(layer, name, keepOpen);
      } catch (err) {
        onNotice(err instanceof Error ? err.message : 'Не удалось вставить иконку');
      }
    },
    [color, onInsertLayer, onNotice, parsedMap, size]
  );

  useEffect(() => {
    if (!selectedId || !parsedMap[selectedId]) {
      onRegisterTrigger(null);
      return;
    }
    onRegisterTrigger((keepOpen) => insertSelected(selectedId, keepOpen));
    return () => onRegisterTrigger(null);
  }, [insertSelected, onRegisterTrigger, parsedMap, selectedId]);

  const showPager = page > 0 || hasMore;

  const handleSearchKeyDown = (e: ReactKeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && selectedId && parsedMap[selectedId]) {
      e.preventDefault();
      insertSelected(selectedId, e.shiftKey);
    }
  };

  return (
    <div className="flex flex-col gap-2.5">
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
            }}
            onKeyDown={handleSearchKeyDown}
            placeholder="Поиск по 200 000+ иконок (на английском: arrow, home, mail...)"
            aria-label="Поиск в онлайн-каталоге"
            className="ui-focus-ring h-9 w-full rounded-lg border border-paper-border bg-ui-control pr-8 pl-9 text-[13px] text-paper-ink placeholder:text-paper-muted/70 outline-none focus:border-paper-accent"
          />
          {query && (
            <button
              type="button"
              aria-label="Очистить поиск"
              onClick={() => {
                setQuery('');
                setPage(0);
                searchRef.current?.focus();
              }}
              className="absolute top-1/2 right-2 flex h-5 w-5 -translate-y-1/2 items-center justify-center rounded text-paper-muted hover:bg-paper-hover hover:text-paper-ink"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        <Select
          value={prefix}
          options={COLLECTION_OPTIONS}
          size="md"
          onChange={(val) => {
            setPrefix(val);
            setPage(0);
          }}
          ariaLabel="Набор иконок Iconify"
          className="w-[144px] shrink-0 sm:w-[176px]"
        />
      </div>

      <div className="flex h-[328px] flex-col">
        {!activeQuery ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 px-4 text-center">
            <Globe className="h-7 w-7 text-paper-muted" strokeWidth={1.6} />
            <div className="flex flex-col gap-1">
              <p className="text-[13px] font-medium text-paper-ink">
                Открытый каталог Iconify (150+ наборов)
              </p>
              <p className="max-w-md text-[11px] text-paper-muted">
                Material Symbols, Phosphor, Tabler, Solar, Remix, Fluent, Simple Icons и другие.
                Запросы идут только когда ты открыл эту вкладку.
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-1.5">
              {QUICK_QUERIES.map((q) => (
                <button
                  key={q}
                  type="button"
                  onClick={() => {
                    setQuery(q);
                    setPage(0);
                  }}
                  className="ui-focus-ring rounded-md border border-paper-border bg-ui-control px-2.5 py-1 text-[11px] text-paper-muted transition-colors hover:bg-paper-hover hover:text-paper-ink"
                >
                  {q}
                </button>
              ))}
            </div>
          </div>
        ) : error ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-2.5 text-center">
            <p className="text-[13px] text-paper-muted">{error}</p>
            <div className="flex items-center gap-2">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setRetryNonce((n) => n + 1)}
              >
                Повторить
              </Button>
              <Button variant="ghost" size="sm" onClick={onSwitchOffline}>
                К встроенным
              </Button>
            </div>
          </div>
        ) : loading ? (
          <div className="flex flex-1 items-center justify-center text-[13px] text-paper-muted">
            Ищу в Iconify...
          </div>
        ) : results.length === 0 ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-2 text-center">
            <p className="text-[13px] text-paper-muted">По запросу "{activeQuery}" ничего не нашлось</p>
            <p className="text-[11px] text-paper-muted">Попробуй короткое слово на английском</p>
          </div>
        ) : (
          <div
            ref={gridRef}
            role="listbox"
            aria-label="Онлайн-иконки"
            className="grid min-h-0 flex-1 grid-cols-4 content-start gap-1 overflow-y-auto pr-1 sm:grid-cols-8"
          >
            {results.map((fullId) => {
              const isSelected = selectedId === fullId;
              const data = parsedMap[fullId];
              const failed = Boolean(failedSet[fullId]);
              const shortName = fullId.split(':')[1] ?? fullId;
              return (
                <button
                  key={fullId}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  aria-label={fullId}
                  title={fullId}
                  disabled={failed}
                  onClick={() => setSelectedId(fullId)}
                  onDoubleClick={() => data && insertSelected(fullId, false)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && data) {
                      e.preventDefault();
                      insertSelected(fullId, e.shiftKey);
                    }
                  }}
                  className={`ui-focus-ring flex aspect-square items-center justify-center rounded-lg transition-colors ${
                    isSelected
                      ? 'bg-paper-accent/15 text-paper-ink ring-1 ring-inset ring-paper-accent'
                      : 'text-paper-ink hover:bg-paper-hover'
                  } ${failed ? 'opacity-30' : ''}`}
                >
                  {data ? (
                    <SafeSvgPreview data={data} className="h-6 w-6" />
                  ) : (
                    <span className="max-w-full truncate px-1 text-[9px] text-paper-muted">
                      {shortName}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        )}

        {activeQuery && !error && results.length > 0 && showPager && (
          <div className="flex shrink-0 items-center justify-between pt-2 text-[11px] text-paper-muted">
            <span>
              {page * ONLINE_PAGE_SIZE + 1}–{page * ONLINE_PAGE_SIZE + results.length}
              {total > results.length ? ` (всего ~${total})` : ''}
            </span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                aria-label="Предыдущая страница"
                disabled={page === 0 || loading}
                onClick={() => {
                  setPage((p) => Math.max(0, p - 1));
                  gridRef.current?.scrollTo?.({ top: 0 });
                }}
                className="ui-focus-ring flex h-6 w-6 items-center justify-center rounded text-paper-muted hover:bg-paper-hover hover:text-paper-ink disabled:opacity-40"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
              <span className="min-w-[36px] text-center tabular-nums">
                Стр. {page + 1}
              </span>
              <button
                type="button"
                aria-label="Следующая страница"
                disabled={!hasMore || loading}
                onClick={() => {
                  setPage((p) => p + 1);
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
