import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type FormEvent,
} from 'react';
import { Globe, Link2, Loader2, Type, Upload, X } from 'lucide-react';
import {
  FONT_FILE_REGEX,
  applyImportedFontsToSelection,
  importLocalFontEntries,
} from '../core/fonts';
import {
  importFontFromUrl,
  importGoogleFont,
  POPULAR_GOOGLE_FONTS,
} from '../core/remoteFonts';
import {
  isTauri,
  pickOpenFiles,
  readFileBytes,
  subscribeFileDrop,
} from '../platform/io';
import { Checkbox } from './controls';
import { SegmentedButton } from './InspectorControls';

export type FontImportTabId = 'google' | 'url' | 'local';

export interface FontImportModalProps {
  isOpen: boolean;
  onClose: () => void;
  onImported: (message: string) => void;
}

const CATEGORY_LABELS: Record<
  (typeof POPULAR_GOOGLE_FONTS)[number]['category'],
  string
> = {
  sans: 'гротеск',
  serif: 'антиква',
  display: 'акцидентный',
  handwriting: 'рукописный',
  mono: 'моно',
};

export function FontImportModal({
  isOpen,
  onClose,
  onImported,
}: FontImportModalProps) {
  const [tab, setTab] = useState<FontImportTabId>('google');
  const [googleFamily, setGoogleFamily] = useState('');
  const [weightRegular, setWeightRegular] = useState(true);
  const [weightBold, setWeightBold] = useState(true);
  const [includeItalic, setIncludeItalic] = useState(false);

  const [fontUrl, setFontUrl] = useState('');
  const [familyOverride, setFamilyOverride] = useState('');

  const [isDragActive, setIsDragActive] = useState(false);
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const googleInputRef = useRef<HTMLInputElement | null>(null);
  const urlInputRef = useRef<HTMLInputElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const isBusyRef = useRef(isBusy);
  isBusyRef.current = isBusy;

  useEffect(() => {
    if (!isOpen) return;
    setError(null);
    setIsDragActive(false);
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    setError(null);
    requestAnimationFrame(() => {
      if (tab === 'google') {
        googleInputRef.current?.focus();
      } else if (tab === 'url') {
        urlInputRef.current?.focus();
      }
    });
  }, [isOpen, tab]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        if (!isBusyRef.current) {
          onCloseRef.current();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [isOpen]);

  const importLocalEntries = useCallback(
    async (files: Array<{ name: string; bytes: Uint8Array }>) => {
      if (!files.some((f) => FONT_FILE_REGEX.test(f.name))) {
        setError('Поддерживаются только файлы шрифтов .ttf, .otf и .woff2');
        return;
      }

      setIsBusy(true);
      setError(null);
      try {
        const { imported, errors, notice } = await importLocalFontEntries(files);

        if (notice) {
          onImported(notice);
        }

        if (errors.length > 0) {
          setError(errors.join(' · '));
        } else if (imported.length > 0) {
          onCloseRef.current();
        }
      } finally {
        setIsBusy(false);
      }
    },
    [onImported]
  );

  useEffect(() => {
    if (!isOpen || !isTauri()) return;
    let disposed = false;
    let unlisten: (() => void) | undefined;

    void subscribeFileDrop(
      (paths) => {
        if (disposed || isBusyRef.current) return;
        const fontPaths = paths.filter((p) => FONT_FILE_REGEX.test(p));
        if (fontPaths.length === 0) return;
        setTab('local');
        void (async () => {
          try {
            const files = await Promise.all(
              fontPaths.map(async (p) => ({
                name: p.split(/[\\/]/).pop() || 'font.ttf',
                bytes: await readFileBytes(p),
              }))
            );
            if (!disposed) {
              await importLocalEntries(files);
            }
          } catch (err) {
            if (!disposed) {
              setError(
                err instanceof Error
                  ? err.message
                  : 'Не удалось прочитать перетащенный файл шрифта'
              );
            }
          }
        })();
      },
      (hovering) => {
        if (!disposed) setIsDragActive(hovering);
      }
    )
      .then((fn) => {
        if (disposed) {
          fn();
        } else {
          unlisten = fn;
        }
      })
      .catch(() => {});

    return () => {
      disposed = true;
      unlisten?.();
    };
  }, [importLocalEntries, isOpen]);

  const filteredGoogleFonts = useMemo(() => {
    const query = googleFamily.trim().toLowerCase();
    if (!query) return POPULAR_GOOGLE_FONTS;
    const exactMatch = POPULAR_GOOGLE_FONTS.some(
      (f) => f.family.toLowerCase() === query
    );
    if (exactMatch) return POPULAR_GOOGLE_FONTS;
    return POPULAR_GOOGLE_FONTS.filter((f) =>
      f.family.toLowerCase().includes(query)
    );
  }, [googleFamily]);

  if (!isOpen) return null;

  const handleGoogleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (isBusy) return;
    const weights: Array<400 | 700> = [];
    if (weightRegular) weights.push(400);
    if (weightBold) weights.push(700);
    if (weights.length === 0) weights.push(400);

    setIsBusy(true);
    setError(null);
    try {
      const entries = await importGoogleFont({
        family: googleFamily,
        weights,
        includeItalic,
      });
      const notice = applyImportedFontsToSelection(entries);
      onImported(notice);
      onClose();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Не удалось загрузить шрифт из Google Fonts'
      );
    } finally {
      setIsBusy(false);
    }
  };

  const handleUrlSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (isBusy) return;
    setIsBusy(true);
    setError(null);
    try {
      const entries = await importFontFromUrl({
        url: fontUrl,
        familyOverride: familyOverride.trim() || undefined,
      });
      const notice = applyImportedFontsToSelection(entries);
      onImported(notice);
      onClose();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Не удалось загрузить шрифт по ссылке'
      );
    } finally {
      setIsBusy(false);
    }
  };

  const handlePickLocalFiles = async () => {
    if (isBusy) return;
    setError(null);
    try {
      const files = await pickOpenFiles({
        title: 'Загрузить шрифты в проект',
        filters: [{ name: 'Шрифты', extensions: ['ttf', 'otf', 'woff2'] }],
      });
      if (files.length === 0) return;
      await importLocalEntries(files.map((f) => ({ name: f.name, bytes: f.bytes })));
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Не удалось выбрать файлы шрифтов'
      );
    }
  };

  const handleDropZoneDragOver = (e: DragEvent<HTMLDivElement>) => {
    if (isTauri()) return;
    if (e.dataTransfer?.types.includes('Files')) {
      e.preventDefault();
      e.stopPropagation();
      setIsDragActive(true);
    }
  };

  const handleDropZoneDragLeave = (e: DragEvent<HTMLDivElement>) => {
    if (isTauri()) return;
    if (
      e.currentTarget === e.target ||
      !e.currentTarget.contains(e.relatedTarget as Node)
    ) {
      setIsDragActive(false);
    }
  };

  const handleDropZoneDrop = (e: DragEvent<HTMLDivElement>) => {
    if (isTauri()) return;
    e.preventDefault();
    e.stopPropagation();
    setIsDragActive(false);
    if (isBusy) return;
    const dropped = Array.from(e.dataTransfer?.files ?? []);
    if (dropped.length === 0) return;
    void (async () => {
      try {
        const files = await Promise.all(
          dropped.map(async (file) => ({
            name: file.name,
            bytes: new Uint8Array(await file.arrayBuffer()),
          }))
        );
        await importLocalEntries(files);
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : 'Не удалось прочитать перетащенные файлы'
        );
      }
    })();
  };

  return (
    <div
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !isBusy) onClose();
      }}
      className="animate-fade-in ui-backdrop fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Загрузить шрифт"
        className="animate-modal-in flex max-h-[88vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-ui-border-soft bg-paper-panel text-paper-ink ui-surface-shadow"
      >
        <div className="flex shrink-0 items-center justify-between border-b border-paper-border px-4 py-2.5">
          <div className="flex items-center gap-2">
            <Type className="h-4 w-4 text-paper-accent" strokeWidth={1.75} />
            <h2 className="text-[13px] font-semibold">Загрузить шрифт в проект</h2>
          </div>
          <button
            type="button"
            onClick={() => {
              if (!isBusy) onClose();
            }}
            disabled={isBusy}
            aria-label="Закрыть"
            title="Закрыть (Esc)"
            className="flex h-6 w-6 items-center justify-center rounded-lg text-paper-muted hover:bg-paper-hover hover:text-paper-ink disabled:opacity-45"
          >
            <X className="h-4 w-4" strokeWidth={1.75} />
          </button>
        </div>

        <div className="shrink-0 border-b border-paper-border px-4 py-2.5">
          <div className="grid grid-cols-3 gap-1">
            <SegmentedButton
              active={tab === 'google'}
              label="Google Fonts"
              onClick={() => setTab('google')}
              disabled={isBusy}
            />
            <SegmentedButton
              active={tab === 'url'}
              label="По ссылке"
              onClick={() => setTab('url')}
              disabled={isBusy}
            />
            <SegmentedButton
              active={tab === 'local'}
              label="С компьютера"
              onClick={() => setTab('local')}
              disabled={isBusy}
            />
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto p-4">
          {tab === 'google' && (
            <form
              id="font-import-google-form"
              onSubmit={(e) => void handleGoogleSubmit(e)}
              className="flex flex-col gap-3.5"
            >
              <div className="flex flex-col gap-1">
                <label
                  htmlFor="google-font-family"
                  className="flex items-center gap-1.5 text-[11px] font-medium text-paper-muted"
                >
                  <Globe className="h-3.5 w-3.5" strokeWidth={1.75} />
                  Название семейства в Google Fonts
                </label>
                <input
                  id="google-font-family"
                  ref={googleInputRef}
                  type="text"
                  value={googleFamily}
                  onChange={(e) => setGoogleFamily(e.target.value)}
                  disabled={isBusy}
                  placeholder="Например: Montserrat, PT Serif, Jura"
                  className="ui-field h-8 rounded-lg px-2.5 text-[12px] text-paper-ink outline-none"
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <span className="text-[11px] font-medium text-paper-muted">
                  Начертания
                </span>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                  <Checkbox
                    checked={weightRegular}
                    onChange={(checked) => {
                      if (!checked && !weightBold) return;
                      setWeightRegular(checked);
                    }}
                    disabled={isBusy}
                    label="Обычный (400)"
                  />
                  <Checkbox
                    checked={weightBold}
                    onChange={(checked) => {
                      if (!checked && !weightRegular) return;
                      setWeightBold(checked);
                    }}
                    disabled={isBusy}
                    label="Жирный (700)"
                  />
                  <Checkbox
                    checked={includeItalic}
                    onChange={setIncludeItalic}
                    disabled={isBusy}
                    label="Курсив (Italic)"
                  />
                </div>
              </div>

              <div className="flex flex-col gap-1.5">
                <span className="text-[11px] font-medium text-paper-muted">
                  Популярные с кириллицей
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {filteredGoogleFonts.map((item) => {
                    const selected =
                      googleFamily.trim().toLowerCase() ===
                      item.family.toLowerCase();
                    return (
                      <button
                        key={item.family}
                        type="button"
                        disabled={isBusy}
                        onClick={() => setGoogleFamily(item.family)}
                        title={`${item.family} (${CATEGORY_LABELS[item.category]})`}
                        className={`rounded-lg border px-2.5 py-1 text-[11.5px] transition-colors disabled:opacity-45 ${
                          selected
                            ? 'border-paper-accent bg-paper-accent/15 font-medium text-paper-accent'
                            : 'border-paper-border bg-ui-control/50 text-paper-ink hover:bg-paper-hover'
                        }`}
                      >
                        {item.family}
                      </button>
                    );
                  })}
                  {filteredGoogleFonts.length === 0 && (
                    <span className="text-[11px] text-paper-muted">
                      Нажмите «Загрузить», чтобы скачать «{googleFamily.trim()}» напрямую из Google Fonts.
                    </span>
                  )}
                </div>
              </div>
            </form>
          )}

          {tab === 'url' && (
            <form
              id="font-import-url-form"
              onSubmit={(e) => void handleUrlSubmit(e)}
              className="flex flex-col gap-3.5"
            >
              <div className="flex flex-col gap-1">
                <label
                  htmlFor="font-import-url"
                  className="flex items-center gap-1.5 text-[11px] font-medium text-paper-muted"
                >
                  <Link2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                  Прямая ссылка на шрифт или CSS (@font-face)
                </label>
                <input
                  id="font-import-url"
                  ref={urlInputRef}
                  type="url"
                  value={fontUrl}
                  onChange={(e) => setFontUrl(e.target.value)}
                  disabled={isBusy}
                  placeholder="https://example.com/fonts/MyFont.ttf или https://fonts.googleapis.com/css2?..."
                  className="ui-field h-8 rounded-lg px-2.5 text-[12px] text-paper-ink outline-none"
                />
              </div>

              <div className="flex flex-col gap-1">
                <label
                  htmlFor="font-import-family-override"
                  className="text-[11px] font-medium text-paper-muted"
                >
                  Название семейства (необязательно)
                </label>
                <input
                  id="font-import-family-override"
                  type="text"
                  value={familyOverride}
                  onChange={(e) => setFamilyOverride(e.target.value)}
                  disabled={isBusy}
                  placeholder="Определится автоматически из метаданных файла или CSS"
                  className="ui-field h-8 rounded-lg px-2.5 text-[12px] text-paper-ink outline-none"
                />
              </div>

              <p className="rounded-lg border border-paper-border bg-ui-control/40 px-3 py-2 text-[11px] leading-relaxed text-paper-muted">
                Поддерживаются прямые ссылки на <span className="font-medium text-paper-ink">.ttf</span>,{' '}
                <span className="font-medium text-paper-ink">.otf</span>,{' '}
                <span className="font-medium text-paper-ink">.woff2</span> (до 10 МБ) и таблицы стилей CSS с правилами{' '}
                <span className="font-mono text-[10.5px] text-paper-ink">@font-face</span>.
              </p>
            </form>
          )}

          {tab === 'local' && (
            <div className="flex flex-col gap-3">
              <div
                onDragOver={handleDropZoneDragOver}
                onDragLeave={handleDropZoneDragLeave}
                onDrop={handleDropZoneDrop}
                onClick={() => void handlePickLocalFiles()}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    void handlePickLocalFiles();
                  }
                }}
                className={`flex cursor-pointer flex-col items-center justify-center gap-2.5 rounded-xl border-2 border-dashed px-4 py-8 text-center transition-colors ${
                  isDragActive
                    ? 'border-paper-accent bg-paper-accent/10'
                    : 'border-paper-border bg-ui-control/35 hover:border-paper-accent/60 hover:bg-paper-hover/60'
                }`}
              >
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-paper-accent/15 text-paper-accent">
                  {isBusy ? (
                    <Loader2 className="h-5 w-5 animate-spin" strokeWidth={1.75} />
                  ) : (
                    <Upload className="h-5 w-5" strokeWidth={1.75} />
                  )}
                </div>
                <div className="flex flex-col gap-0.5">
                  <span className="text-[12.5px] font-medium text-paper-ink">
                    {isDragActive
                      ? 'Отпустите файлы, чтобы загрузить шрифты'
                      : 'Перетащите файлы шрифтов сюда или нажмите для выбора'}
                  </span>
                  <span className="text-[11px] text-paper-muted">
                    Форматы .ttf, .otf, .woff2 · можно несколько начертаний сразу · до 10 МБ
                  </span>
                </div>
                <span className="mt-1 inline-flex h-7 items-center rounded-lg border border-paper-border bg-paper-panel px-3 text-[11.5px] font-medium text-paper-ink">
                  Выбрать файлы…
                </span>
              </div>
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="mt-3 rounded-lg border border-paper-danger/40 bg-paper-danger/10 px-3 py-2 text-[11.5px] text-paper-danger"
            >
              {error}
            </div>
          )}
        </div>

        <div className="flex shrink-0 items-center justify-between gap-2 border-t border-paper-border px-4 py-3">
          <span className="text-[11px] text-paper-muted">
            Шрифты встраиваются в проект .locus и работают офлайн.
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              disabled={isBusy}
              className="h-7 rounded-lg border border-paper-border px-3 text-[12px] text-paper-ink hover:bg-paper-hover disabled:opacity-45"
            >
              Отмена
            </button>
            {tab === 'google' && (
              <button
                type="submit"
                form="font-import-google-form"
                disabled={isBusy || !googleFamily.trim()}
                className="ui-cta inline-flex h-7 items-center gap-1.5 rounded-lg px-3.5 text-[12px] font-medium hover:opacity-90 disabled:opacity-45"
              >
                {isBusy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                {isBusy ? 'Загрузка…' : 'Загрузить'}
              </button>
            )}
            {tab === 'url' && (
              <button
                type="submit"
                form="font-import-url-form"
                disabled={isBusy || !fontUrl.trim()}
                className="ui-cta inline-flex h-7 items-center gap-1.5 rounded-lg px-3.5 text-[12px] font-medium hover:opacity-90 disabled:opacity-45"
              >
                {isBusy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                {isBusy ? 'Загрузка…' : 'Загрузить'}
              </button>
            )}
            {tab === 'local' && (
              <button
                type="button"
                onClick={() => void handlePickLocalFiles()}
                disabled={isBusy}
                className="ui-cta inline-flex h-7 items-center gap-1.5 rounded-lg px-3.5 text-[12px] font-medium hover:opacity-90 disabled:opacity-45"
              >
                {isBusy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                {isBusy ? 'Загрузка…' : 'Выбрать файлы…'}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
