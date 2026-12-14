import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Check,
  CheckCircle2,
  Lock,
  Printer,
  RefreshCw,
  ShieldCheck,
  Type,
  X,
} from 'lucide-react';
import { isContainerLayer } from '../core/layerTree';
import {
  runPreflightCheck,
  type PreflightCategory,
  type PreflightIssue,
} from '../core/preflight';
import type { Layer, Scene } from '../core/types';
import { useReviewStore } from '../education/reviewStore';
import { isTauri } from '../platform/io';

interface PreflightModalProps {
  isOpen: boolean;
  scene: Scene;
  activeArtboardId: string;
  onClose: () => void;
  onFocusLayer: (layerId: string) => void;
  onFixPureBlack: (layerId: string) => void;
  onOutlineAllText: (textLayerIds: string[]) => Promise<void> | void;
  onOpenPrintExport: () => void;
}

const CATEGORY_LABELS: Record<PreflightCategory, string> = {
  contrast: 'Контраст',
  typography: 'Шрифт',
  bounds: 'Границы',
  dpi: 'Качество фото',
  bleed: 'Вылеты',
  safe_margin: 'Охранная зона',
  color: 'Цвет CMYK',
};

export function PreflightModal({
  isOpen,
  scene,
  activeArtboardId,
  onClose,
  onFocusLayer,
  onFixPureBlack,
  onOutlineAllText,
  onOpenPrintExport,
}: PreflightModalProps) {
  const [refreshTick, setRefreshTick] = useState(0);
  const [isOutlining, setIsOutlining] = useState(false);
  const [justChecked, setJustChecked] = useState(false);
  const checkTimerRef = useRef<number | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const isReviewReadOnly = useReviewStore((s) => s.isReviewReadOnly);

  useEffect(() => {
    if (!isOpen) {
      if (checkTimerRef.current !== null) {
        window.clearTimeout(checkTimerRef.current);
        checkTimerRef.current = null;
      }
      setJustChecked(false);
    }
  }, [isOpen]);

  useEffect(() => {
    return () => {
      if (checkTimerRef.current !== null) {
        window.clearTimeout(checkTimerRef.current);
        checkTimerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onCloseRef.current();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen]);

  const report = useMemo(() => {
    if (!isOpen) return null;
    void refreshTick;
    return runPreflightCheck(scene, activeArtboardId);
  }, [activeArtboardId, isOpen, refreshTick, scene]);

  const unlockedTextIds = useMemo(() => {
    if (!isOpen) return [];
    const ids: string[] = [];
    const visit = (layers: Layer[]) => {
      for (const layer of layers) {
        if (!layer.visible || layer.locked) continue;
        if (layer.type === 'text') {
          ids.push(layer.id);
        } else if (isContainerLayer(layer)) {
          visit(layer.children);
        }
      }
    };
    visit(scene.layers);
    return ids;
  }, [isOpen, scene.layers]);

  if (!isOpen || !report) return null;

  const errorCount = report.issues.filter((i) => i.severity === 'error').length;
  const warningCount = report.issues.filter((i) => i.severity === 'warning').length;

  const handleOutlineAll = async () => {
    if (unlockedTextIds.length === 0) return;
    setIsOutlining(true);
    try {
      await onOutlineAllText(unlockedTextIds);
      setRefreshTick((n) => n + 1);
    } finally {
      setIsOutlining(false);
    }
  };

  return (
    <div
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="animate-fade-in ui-backdrop fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4"
    >
      <div className="animate-modal-in flex h-[min(520px,84vh)] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-ui-border-soft bg-paper-panel text-paper-ink ui-surface-shadow">
        <div className="flex items-center justify-between border-b border-paper-border px-4 py-2.5">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-paper-accent" strokeWidth={1.75} />
            <div>
              <h2 className="text-[13px] font-semibold">
                Проверка макета перед печатью (Preflight)
              </h2>
              <p className="text-[11px] text-paper-muted">
                Автономная проверка контраста, кегля, качества фото, вылетов и CMYK — работает без ИИ и интернета
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-6 w-6 items-center justify-center rounded-lg text-paper-muted hover:bg-paper-hover hover:text-paper-ink"
          >
            <X className="h-4 w-4" strokeWidth={1.75} />
          </button>
        </div>

        <div className="flex items-center justify-between border-b border-paper-border bg-paper-bg/70 px-4 py-2 text-[12px]">
          <div className="flex items-center gap-2">
            {report.issues.length === 0 ? (
              <CheckCircle2 className="h-4 w-4 text-emerald-600" strokeWidth={2} />
            ) : errorCount > 0 ? (
              <AlertCircle className="h-4 w-4 text-paper-danger" strokeWidth={2} />
            ) : (
              <AlertTriangle className="h-4 w-4 text-paper-accent" strokeWidth={2} />
            )}
            <span className="font-medium">{report.summary}</span>
          </div>
          <div className="flex items-center gap-2 text-[11px] text-paper-muted">
            {errorCount > 0 && (
              <span className="rounded-lg bg-paper-danger/15 px-1.5 py-0.5 font-medium text-paper-danger">
                Ошибок: {errorCount}
              </span>
            )}
            {warningCount > 0 && (
              <span className="rounded-lg bg-paper-accent/15 px-1.5 py-0.5 font-medium text-paper-accent">
                Предупреждений: {warningCount}
              </span>
            )}
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto p-4">
          {report.issues.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-2 rounded-lg border border-paper-border bg-paper-bg/50 px-6 py-10 text-center">
              <CheckCircle2 className="h-8 w-8 text-emerald-600" strokeWidth={1.75} />
              <div className="text-[13px] font-medium text-paper-ink">
                Макет готов к экспорту и печати
              </div>
              <div className="max-w-md text-[11px] text-paper-muted">
                Все слои в границах артборда, шрифты читаемы, а изображения и вылеты соответствуют настройкам документа.
              </div>
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              {report.issues.map((issue: PreflightIssue) => {
                const isError = issue.severity === 'error';
                const layerId = issue.layerId;
                return (
                  <div
                    key={issue.id}
                    onClick={() => {
                      if (layerId) onFocusLayer(layerId);
                    }}
                    className={`flex flex-col gap-1 rounded-lg border p-3 transition-colors ${
                      layerId ? 'cursor-pointer hover:bg-paper-hover/60' : ''
                    } ${
                      isError
                        ? 'border-paper-danger/40 bg-paper-danger/5'
                        : 'border-paper-border bg-paper-bg/60'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2">
                        {isError ? (
                          <AlertCircle className="h-3.5 w-3.5 shrink-0 text-paper-danger" strokeWidth={2} />
                        ) : (
                          <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-paper-accent" strokeWidth={2} />
                        )}
                        <span className="rounded-lg border border-paper-border bg-paper-panel px-1.5 py-0.5 text-[10px] font-medium text-paper-muted">
                          {CATEGORY_LABELS[issue.category]}
                        </span>
                        <span className="text-[12px] font-medium text-paper-ink">
                          {issue.message}
                        </span>
                      </div>

                      {issue.fixAction === 'pure_black' && layerId && (
                        <button
                          type="button"
                          disabled={isReviewReadOnly}
                          title={
                            isReviewReadOnly
                              ? 'Снимите режим «Только просмотр» в панели проверки'
                              : undefined
                          }
                          onClick={(e) => {
                            e.stopPropagation();
                            onFixPureBlack(layerId);
                          }}
                          className="shrink-0 rounded-lg border border-paper-accent bg-paper-panel px-2 py-0.5 text-[11px] font-medium text-paper-accent hover:bg-[var(--tool-active-bg)] hover:text-[var(--tool-active-fg)] disabled:opacity-45 disabled:pointer-events-none"
                        >
                          Сделать 100% Black
                        </button>
                      )}
                    </div>

                    <div className="pl-5 text-[11px] text-paper-muted">
                      {issue.suggestion}
                      {layerId && (
                        <span className="ml-1.5 text-paper-accent">· Нажмите, чтобы перейти к слою</span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-paper-border px-4 py-2.5">
          <div className="flex items-center gap-2">
            {unlockedTextIds.length > 0 && (
              <button
                type="button"
                disabled={isOutlining || isReviewReadOnly}
                title={
                  isReviewReadOnly
                    ? 'Снимите режим «Только просмотр» в панели проверки'
                    : undefined
                }
                onClick={() => void handleOutlineAll()}
                className="flex h-7 items-center gap-1.5 rounded-lg border border-paper-border bg-paper-bg px-2.5 text-[11px] text-paper-ink hover:bg-paper-hover disabled:opacity-50"
              >
                <Type className="h-3.5 w-3.5 text-paper-muted" strokeWidth={1.75} />
                <span>
                  {isOutlining
                    ? 'Перевод…'
                    : `Перевести весь текст в кривые (${unlockedTextIds.length})`}
                </span>
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setRefreshTick((n) => n + 1);
                if (checkTimerRef.current !== null) {
                  window.clearTimeout(checkTimerRef.current);
                }
                setJustChecked(true);
                checkTimerRef.current = window.setTimeout(() => {
                  setJustChecked(false);
                  checkTimerRef.current = null;
                }, 2000);
              }}
              className={`flex h-7 items-center gap-1.5 rounded-lg border px-2.5 text-[11px] transition-colors ${
                justChecked
                  ? 'border-emerald-500/40 bg-emerald-500/10 font-medium text-emerald-600 dark:text-emerald-400'
                  : 'border-paper-border bg-paper-bg text-paper-ink hover:bg-paper-hover'
              }`}
            >
              {justChecked ? (
                <>
                  <Check className="h-3.5 w-3.5" strokeWidth={2} />
                  <span>Проверено</span>
                </>
              ) : (
                <>
                  <RefreshCw className="h-3.5 w-3.5 text-paper-muted" strokeWidth={1.75} />
                  <span>Проверить снова</span>
                </>
              )}
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenPrintExport();
              }}
              title={isTauri() ? undefined : 'Печатный PDF доступен в полной версии для ПК'}
              className={`flex h-7 items-center gap-1.5 rounded-lg px-3 text-[12px] font-medium ${
                isTauri()
                  ? 'ui-cta hover:opacity-90'
                  : 'border border-paper-border bg-paper-bg text-paper-muted hover:bg-paper-hover hover:text-paper-ink'
              }`}
            >
              <Printer className="h-3.5 w-3.5" strokeWidth={1.75} />
              <span>Печатный PDF…</span>
              {!isTauri() && <Lock className="h-3 w-3 opacity-80" strokeWidth={1.8} />}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="h-7 rounded-lg border border-paper-border bg-paper-bg px-3 text-[12px] text-paper-ink hover:bg-paper-hover"
            >
              Закрыть
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
