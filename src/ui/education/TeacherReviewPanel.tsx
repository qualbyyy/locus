import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Circle,
  Copy,
  FileSpreadsheet,
  FolderOpen,
  GraduationCap,
  Lock,
  MapPin,
  Pencil,
  Save,
  ShieldCheck,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import { findArtboardAtPoint } from '../../core/artboards';
import { runPreflightCheck } from '../../core/preflight';
import { useEditorStore } from '../../core/store';
import type { Scene } from '../../core/types';
import {
  appendPinPresetText,
  exportReviewBatchZip,
  exportReviewGradebookCsvFile,
  exportReviewGradebookHtmlFile,
  loadReviewBatchFromFiles,
  REVIEW_PIN_PRESETS,
  REVIEW_STATUS_LABELS,
  saveReviewedSubmissionLocus,
  switchReviewBatchIndex,
} from '../../education/reviewBatch';
import { useReviewStore, type ReviewXrayKey } from '../../education/reviewStore';
import { collectSubmissionTechStats, evaluateTask } from '../../education/taskEvaluator';
import type { ReviewStatus } from '../../education/taskTypes';
import { pickOpenFiles } from '../../platform/io';

const STATUS_DOT_CLASSES: Record<ReviewStatus, string> = {
  pending: 'bg-paper-muted/60',
  approved: 'bg-emerald-500',
  rework: 'bg-amber-400',
};

function formatActiveDuration(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  if (s < 60) return `${s} сек`;
  const mins = Math.round(s / 60);
  if (mins < 60) return `${mins} мин`;
  const hours = Math.floor(mins / 60);
  const remMins = mins % 60;
  return remMins > 0 ? `${hours} ч ${remMins} мин` : `${hours} ч`;
}

interface TeacherReviewPanelProps {
  scene: Scene;
  onFocusLayer: (layerId: string) => void;
  onFocusPoint?: (x: number, y: number) => void;
  onReworkTask?: () => void;
  onNotice?: (message: string) => void;
  onAfterBatchSwitch?: () => void;
}

export function TeacherReviewPanel({
  scene,
  onFocusLayer,
  onFocusPoint,
  onReworkTask,
  onNotice,
  onAfterBatchSwitch,
}: TeacherReviewPanelProps) {
  const activeSubmission = useReviewStore((s) => s.activeSubmission);
  const isReviewReadOnly = useReviewStore((s) => s.isReviewReadOnly);
  const xrayWireframe = useReviewStore((s) => s.xrayWireframe);
  const xrayPrintZones = useReviewStore((s) => s.xrayPrintZones);
  const xrayDpiBadges = useReviewStore((s) => s.xrayDpiBadges);
  const pinMode = useReviewStore((s) => s.pinMode);
  const activePinId = useReviewStore((s) => s.activePinId);
  const isReviewDirty = useReviewStore((s) => s.isReviewDirty);
  const batchItems = useReviewStore((s) => s.batchItems);
  const activeBatchIndex = useReviewStore((s) => s.activeBatchIndex);
  const setReadOnly = useReviewStore((s) => s.setReadOnly);
  const toggleXrayOption = useReviewStore((s) => s.toggleXrayOption);
  const setPinMode = useReviewStore((s) => s.setPinMode);
  const setActivePinId = useReviewStore((s) => s.setActivePinId);
  const setReviewStatus = useReviewStore((s) => s.setReviewStatus);
  const updateReviewNote = useReviewStore((s) => s.updateReviewNote);
  const deleteReviewNote = useReviewStore((s) => s.deleteReviewNote);
  const closeReview = useReviewStore((s) => s.closeReview);

  const currentFilePath = useEditorStore((s) => s.currentFilePath);
  const [isBusy, setIsBusy] = useState(false);
  const [pendingDiscardAction, setPendingDiscardAction] = useState<null | 'close' | 'batch'>(
    null
  );
  const [batchMenuOpen, setBatchMenuOpen] = useState(false);
  const batchMenuRef = useRef<HTMLDivElement | null>(null);
  const noteTextareaRefs = useRef<Map<string, HTMLTextAreaElement>>(new Map());

  useEffect(() => {
    setBatchMenuOpen(false);
  }, [activeBatchIndex, batchItems.length]);

  useEffect(() => {
    if (!batchMenuOpen) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (batchMenuRef.current && !batchMenuRef.current.contains(e.target as Node)) {
        setBatchMenuOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setBatchMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown, true);
    return () => {
      window.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [batchMenuOpen]);

  useEffect(() => {
    if (!pinMode) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setPinMode(false);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [pinMode, setPinMode]);

  const preflight = useMemo(() => runPreflightCheck(scene), [scene]);
  const errorCount = useMemo(
    () => preflight.issues.filter((i) => i.severity === 'error').length,
    [preflight.issues]
  );
  const warningCount = useMemo(
    () => preflight.issues.filter((i) => i.severity === 'warning').length,
    [preflight.issues]
  );
  const liveStats = useMemo(() => collectSubmissionTechStats(scene), [scene]);

  const taskSummary = useMemo(() => {
    if (!activeSubmission?.task) return null;
    return evaluateTask(
      activeSubmission.task,
      scene,
      new Set(activeSubmission.manualCheckedIds ?? []),
      preflight
    );
  }, [activeSubmission, preflight, scene]);

  if (!activeSubmission) return null;

  const telemetry = activeSubmission.telemetry ?? scene.telemetry;

  const xrayRows: Array<{
    key: ReviewXrayKey;
    label: string;
    hint: string;
    checked: boolean;
    emptyNote?: string;
  }> = [
    {
      key: 'xrayWireframe',
      label: 'Каркас (Wireframe)',
      hint: 'Контурный просмотр всех фигур',
      checked: xrayWireframe,
    },
    {
      key: 'xrayPrintZones',
      label: 'Зоны печати',
      hint: 'Вылеты, поля и линии сгиба поверх холста',
      checked: xrayPrintZones,
      emptyNote:
        xrayPrintZones && liveStats.bleedMm === 0 && liveStats.safeMarginMm === 0
          ? 'У макета не заданы вылеты и поля (0 мм)'
          : undefined,
    },
    {
      key: 'xrayDpiBadges',
      label: 'Бейджи DPI',
      hint: 'Реальный DPI поверх изображений',
      checked: xrayDpiBadges,
      emptyNote:
        xrayDpiBadges && liveStats.imageLayerCount === 0
          ? 'На макете нет растровых изображений'
          : undefined,
    },
  ];

  const submittedDate = (() => {
    const parsed = new Date(activeSubmission.submittedAt);
    return Number.isNaN(parsed.getTime())
      ? activeSubmission.submittedAt
      : parsed.toLocaleString('ru-RU', {
          day: '2-digit',
          month: '2-digit',
          year: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
        });
  })();

  const currentStatus: ReviewStatus = activeSubmission.reviewStatus ?? 'pending';
  const reviewNotes = activeSubmission.reviewNotes ?? [];
  const hasAnyUnsavedReview =
    isReviewDirty || batchItems.some((item) => Boolean(item.hasUnsavedChanges));
  const reviewedCount = batchItems.reduce((acc, item, idx) => {
    const status =
      idx === activeBatchIndex
        ? currentStatus
        : (item.submission.reviewStatus ?? 'pending');
    return status !== 'pending' ? acc + 1 : acc;
  }, 0);
  const activeFilePath =
    (activeBatchIndex >= 0 ? batchItems[activeBatchIndex]?.filePath : undefined) ??
    currentFilePath;
  const activeFileName = activeFilePath
    ? activeFilePath.split(/[\\/]/).pop() || null
    : null;

  const performOpenBatch = async () => {
    setIsBusy(true);
    try {
      const files = await pickOpenFiles({
        title: 'Выберите работы студентов (.locus)',
        filters: [{ name: 'Работы Locus', extensions: ['locus'] }],
      });
      if (files.length === 0) return;
      const { openedCount, skippedCount } = await loadReviewBatchFromFiles(files);
      if (openedCount === 0) {
        onNotice?.('Среди выбранных .locus файлов нет работ со сдачей студента');
        return;
      }
      onAfterBatchSwitch?.();
      const skippedNote =
        skippedCount > 0 ? ` (пропущено без сдачи: ${skippedCount})` : '';
      onNotice?.(`Открыта стопка работ: ${openedCount}${skippedNote}`);
    } catch (err) {
      onNotice?.(err instanceof Error ? err.message : 'Не удалось открыть стопку работ');
    } finally {
      setIsBusy(false);
    }
  };

  const handleOpenBatch = () => {
    if (hasAnyUnsavedReview) {
      setPendingDiscardAction('batch');
      return;
    }
    void performOpenBatch();
  };

  const handleClosePanel = () => {
    if (hasAnyUnsavedReview) {
      setPendingDiscardAction('close');
      return;
    }
    closeReview();
  };

  const handleExportBatchZip = async () => {
    if (batchItems.length === 0) return;
    setIsBusy(true);
    try {
      const target = await exportReviewBatchZip(
        batchItems,
        activeBatchIndex,
        scene,
        activeSubmission
      );
      if (target !== null) {
        onNotice?.(`Проверенные работы сохранены: ${target}`);
      }
    } catch (err) {
      onNotice?.(err instanceof Error ? err.message : 'Не удалось сохранить архив работ');
    } finally {
      setIsBusy(false);
    }
  };

  const handleSwitchBatch = async (nextIdx: number) => {
    setBatchMenuOpen(false);
    setIsBusy(true);
    try {
      const ok = await switchReviewBatchIndex(nextIdx);
      if (ok) onAfterBatchSwitch?.();
    } catch (err) {
      onNotice?.(err instanceof Error ? err.message : 'Не удалось переключить работу');
    } finally {
      setIsBusy(false);
    }
  };

  const handleSaveChecked = async (saveAs = false) => {
    setIsBusy(true);
    try {
      const target = await saveReviewedSubmissionLocus(scene, activeSubmission, {
        saveAs,
      });
      if (target !== null) {
        onNotice?.(
          saveAs
            ? `Проверенная копия сохранена: ${target}`
            : `Проверка сохранена: ${target}`
        );
      }
    } catch (err) {
      onNotice?.(err instanceof Error ? err.message : 'Не удалось сохранить проверку');
    } finally {
      setIsBusy(false);
    }
  };

  const handleExportGradebook = async () => {
    setIsBusy(true);
    try {
      const entries =
        batchItems.length > 0
          ? batchItems.map((item, idx) =>
              idx === activeBatchIndex
                ? {
                    submission: activeSubmission,
                    preflightErrors: errorCount,
                    preflightWarnings: warningCount,
                    criteriaPassed: taskSummary ? taskSummary.passedCount : null,
                    criteriaTotal: taskSummary ? taskSummary.totalCount : null,
                  }
                : {
                    submission: item.submission,
                    preflightErrors: item.preflightErrors,
                    preflightWarnings: item.preflightWarnings,
                    criteriaPassed: item.criteriaPassed,
                    criteriaTotal: item.criteriaTotal,
                  }
            )
          : [
              {
                submission: activeSubmission,
                preflightErrors: errorCount,
                preflightWarnings: warningCount,
                criteriaPassed: taskSummary ? taskSummary.passedCount : null,
                criteriaTotal: taskSummary ? taskSummary.totalCount : null,
              },
            ];
      const target = await exportReviewGradebookCsvFile(entries);
      if (target !== null) {
        onNotice?.(`Ведомость сохранена: ${target}`);
      }
    } catch (err) {
      onNotice?.(err instanceof Error ? err.message : 'Не удалось выгрузить ведомость');
    } finally {
      setIsBusy(false);
    }
  };

  const handleExportGradebookHtml = async () => {
    setIsBusy(true);
    try {
      const entries =
        batchItems.length > 0
          ? batchItems.map((it) => ({
              submission: it.submission,
              preflightErrors: it.preflightErrors,
              preflightWarnings: it.preflightWarnings,
              criteriaPassed: it.criteriaPassed,
              criteriaTotal: it.criteriaTotal,
            }))
          : [
              {
                submission: activeSubmission,
                preflightErrors: errorCount,
                preflightWarnings: warningCount,
                criteriaPassed: taskSummary ? taskSummary.passedCount : null,
                criteriaTotal: taskSummary ? taskSummary.totalCount : null,
              },
            ];
      const target = await exportReviewGradebookHtmlFile(entries);
      if (target !== null) {
        onNotice?.(`Печатная ведомость сохранена: ${target}`);
      }
    } catch (err) {
      onNotice?.(err instanceof Error ? err.message : 'Не удалось выгрузить печатную ведомость');
    } finally {
      setIsBusy(false);
    }
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-paper-panel">
      <div className="flex items-start justify-between gap-2 border-b border-ui-border-soft px-3 py-2.5">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 text-[11px] font-medium text-[var(--canvas-selection)]">
            <GraduationCap className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
            <span className="truncate">Проверка преподавателя</span>
          </div>
          <h2 className="mt-0.5 truncate text-[13px] font-semibold text-paper-ink">
            {activeSubmission.workTitle}
          </h2>
        </div>

        <button
          type="button"
          onClick={handleClosePanel}
          title="Закрыть панель проверки"
          className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg text-paper-muted hover:bg-ui-control hover:text-paper-ink"
        >
          <X className="h-3.5 w-3.5" strokeWidth={1.75} />
        </button>
      </div>

      {pendingDiscardAction && (
        <div className="flex flex-col gap-1.5 border-b border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[11px]">
          <span className="font-medium text-paper-ink">
            Есть несохранённые заметки или статус проверки. Продолжить без сохранения?
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                const action = pendingDiscardAction;
                setPendingDiscardAction(null);
                if (action === 'close') {
                  closeReview();
                } else {
                  void performOpenBatch();
                }
              }}
              className="rounded-md border border-amber-500/40 bg-paper-panel px-2 py-0.5 text-[10.5px] font-medium text-paper-ink hover:bg-paper-hover"
            >
              Продолжить
            </button>
            <button
              type="button"
              onClick={() => setPendingDiscardAction(null)}
              className="rounded-md border border-paper-border bg-paper-bg px-2 py-0.5 text-[10.5px] text-paper-muted hover:text-paper-ink"
            >
              Отмена
            </button>
          </div>
        </div>
      )}

      {/* Стопка работ и ведомость */}
      <div className="space-y-1.5 border-b border-ui-border-soft bg-paper-bg/40 px-3 py-2">
        {batchItems.length > 1 && (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2 text-[11px]">
              <span className="whitespace-nowrap font-medium text-paper-muted tabular-nums">
                Проверено {reviewedCount} из {batchItems.length}
              </span>
              <div className="flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  disabled={isBusy || activeBatchIndex <= 0}
                  onClick={() => void handleSwitchBatch(activeBatchIndex - 1)}
                  aria-label="Предыдущая работа"
                  title="Предыдущая работа (Alt+←)"
                  className="flex h-6 w-6 items-center justify-center rounded-md border border-paper-border bg-paper-panel text-paper-ink hover:bg-paper-hover disabled:opacity-40"
                >
                  <ChevronLeft className="h-3.5 w-3.5" strokeWidth={1.75} />
                </button>
                <span className="min-w-[34px] text-center font-semibold text-paper-ink tabular-nums">
                  {activeBatchIndex + 1} / {batchItems.length}
                </span>
                <button
                  type="button"
                  disabled={isBusy || activeBatchIndex >= batchItems.length - 1}
                  onClick={() => void handleSwitchBatch(activeBatchIndex + 1)}
                  aria-label="Следующая работа"
                  title="Следующая работа (Alt+→)"
                  className="flex h-6 w-6 items-center justify-center rounded-md border border-paper-border bg-paper-panel text-paper-ink hover:bg-paper-hover disabled:opacity-40"
                >
                  <ChevronRight className="h-3.5 w-3.5" strokeWidth={1.75} />
                </button>
              </div>
            </div>

            <div ref={batchMenuRef} className="relative">
              <button
                type="button"
                disabled={isBusy}
                aria-expanded={batchMenuOpen}
                onClick={() => setBatchMenuOpen((prev) => !prev)}
                className="flex h-7 w-full items-center justify-between gap-1.5 rounded-lg border border-paper-border bg-paper-panel px-2 text-left text-[11px] text-paper-ink hover:bg-paper-hover disabled:opacity-50"
              >
                <span className="flex min-w-0 flex-1 items-center gap-1.5">
                  <span
                    className={`h-2 w-2 shrink-0 rounded-full ${STATUS_DOT_CLASSES[currentStatus]}`}
                  />
                  <span className="truncate font-medium">
                    {activeSubmission.studentName} · {activeSubmission.studentGroup}
                  </span>
                </span>
                <span className="flex shrink-0 items-center gap-1">
                  {(batchItems[activeBatchIndex]?.hasUnsavedChanges || isReviewDirty) && (
                    <span
                      title="Есть несохранённые изменения"
                      className="h-1.5 w-1.5 rounded-full bg-amber-500"
                    />
                  )}
                  <ChevronDown
                    className={`h-3.5 w-3.5 text-paper-muted transition-transform ${
                      batchMenuOpen ? 'rotate-180' : ''
                    }`}
                    strokeWidth={1.75}
                  />
                </span>
              </button>

              {batchMenuOpen && (
                <div className="absolute left-0 right-0 top-full z-30 mt-1 max-h-56 overflow-y-auto rounded-xl border border-paper-border bg-paper-panel py-1 ui-surface-shadow">
                  {batchItems.map((item, idx) => {
                    const isCurrent = idx === activeBatchIndex;
                    const itemStatus: ReviewStatus = isCurrent
                      ? currentStatus
                      : (item.submission.reviewStatus ?? 'pending');
                    const itemDirty =
                      Boolean(item.hasUnsavedChanges) || (isCurrent && isReviewDirty);
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          if (isCurrent) {
                            setBatchMenuOpen(false);
                          } else {
                            void handleSwitchBatch(idx);
                          }
                        }}
                        className={`flex w-full items-center justify-between gap-2 px-2.5 py-1.5 text-left text-[11px] ${
                          isCurrent
                            ? 'bg-paper-accent/12 text-paper-ink'
                            : 'text-paper-ink hover:bg-paper-hover'
                        }`}
                      >
                        <div className="flex min-w-0 flex-1 items-center gap-1.5">
                          <span className="w-4 shrink-0 font-display text-[10px] text-paper-muted tabular-nums">
                            {idx + 1}.
                          </span>
                          <span
                            className={`h-2 w-2 shrink-0 rounded-full ${STATUS_DOT_CLASSES[itemStatus]}`}
                          />
                          <div className="min-w-0 flex-1">
                            <div className="truncate font-medium">
                              {item.submission.studentName}
                            </div>
                            <div className="truncate text-[10px] text-paper-muted">
                              {item.submission.studentGroup} · {REVIEW_STATUS_LABELS[itemStatus]}
                            </div>
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-1">
                          {itemDirty && (
                            <span
                              title="Есть несохранённые изменения"
                              className="h-1.5 w-1.5 rounded-full bg-amber-500"
                            />
                          )}
                          {isCurrent && (
                            <Check className="h-3.5 w-3.5 text-paper-accent" strokeWidth={2} />
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            disabled={isBusy}
            onClick={handleOpenBatch}
            title="Открыть стопку студенческих работ (.locus)"
            className="flex h-7 min-w-fit flex-1 items-center justify-center gap-1 whitespace-nowrap rounded-lg border border-paper-border bg-paper-panel px-2 text-[10.5px] font-medium text-paper-ink hover:bg-paper-hover disabled:opacity-50"
          >
            <FolderOpen className="h-3 w-3 shrink-0 text-paper-muted" strokeWidth={1.75} />
            <span>Стопка работ</span>
          </button>
          <button
            type="button"
            disabled={isBusy}
            onClick={() => void handleExportGradebook()}
            title="Выгрузить ведомость для Excel (.csv)"
            className="flex h-7 min-w-fit flex-1 items-center justify-center gap-1 whitespace-nowrap rounded-lg border border-paper-border bg-paper-panel px-2 text-[10.5px] font-medium text-paper-ink hover:bg-paper-hover disabled:opacity-50"
          >
            <FileSpreadsheet className="h-3 w-3 shrink-0 text-paper-muted" strokeWidth={1.75} />
            <span>Ведомость CSV</span>
          </button>
          <button
            type="button"
            disabled={isBusy}
            onClick={() => void handleExportGradebookHtml()}
            title="Выгрузить печатную ведомость (HTML для печати и PDF)"
            className="flex h-7 min-w-fit flex-1 items-center justify-center gap-1 whitespace-nowrap rounded-lg border border-paper-border bg-paper-panel px-2 text-[10.5px] font-medium text-paper-ink hover:bg-paper-hover disabled:opacity-50"
          >
            <FileSpreadsheet className="h-3 w-3 shrink-0 text-paper-muted" strokeWidth={1.75} />
            <span>Печатная (PDF)</span>
          </button>
        </div>
        {batchItems.length > 1 && (
          <button
            type="button"
            disabled={isBusy}
            onClick={() => void handleExportBatchZip()}
            title="Сохранить все проверенные работы в архив ZIP"
            className="flex h-7 w-full items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-paper-border bg-paper-panel px-2 text-[10.5px] font-medium text-paper-ink hover:bg-paper-hover disabled:opacity-50"
          >
            <Save className="h-3 w-3 shrink-0 text-paper-muted" strokeWidth={1.75} />
            <span>Сохранить стопку (.zip)</span>
            {hasAnyUnsavedReview && (
              <span
                title="Есть несохранённые работы в стопке"
                className="h-1.5 w-1.5 shrink-0 rounded-full bg-amber-500"
              />
            )}
          </button>
        )}
      </div>

      <div className="panel-scroll min-h-0 flex-1 space-y-3 p-3 text-[11.5px]">
        {/* Read-only protection action */}
        <div className="space-y-1">
          <button
            type="button"
            onClick={() => setReadOnly(!isReviewReadOnly)}
            className={`flex w-full items-center justify-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-[11.5px] font-medium transition-colors ${
              isReviewReadOnly
                ? 'border-ui-border-soft bg-ui-control/70 text-paper-ink hover:bg-paper-hover'
                : 'border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300 hover:bg-amber-500/15'
            }`}
          >
            {isReviewReadOnly ? (
              <>
                <Lock className="h-3.5 w-3.5 shrink-0 text-[var(--canvas-selection)]" strokeWidth={1.75} />
                <span>Редактировать макет</span>
              </>
            ) : (
              <>
                <Pencil className="h-3.5 w-3.5 shrink-0 text-amber-700 dark:text-amber-300" strokeWidth={1.75} />
                <span>Вернуть защиту просмотра</span>
              </>
            )}
          </button>
          <p className="text-center text-[10px] text-paper-muted">
            {isReviewReadOnly
              ? 'Только просмотр — правки холста отключены'
              : 'Защита снята — изменения можно сохранить'}
          </p>
        </div>

        {/* Student card */}
        <div className="space-y-1 rounded-xl border border-ui-border-soft bg-paper-bg/50 p-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10.5px] text-paper-muted">Студент</span>
            <span className="font-semibold text-paper-ink">
              {activeSubmission.studentName}
            </span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10.5px] text-paper-muted">Группа</span>
            <span className="font-medium text-paper-ink">
              {activeSubmission.studentGroup}
            </span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10.5px] text-paper-muted">Сдано</span>
            <span className="text-[10.5px] text-paper-muted tabular-nums">
              {submittedDate}
            </span>
          </div>
          {telemetry && (
            <div className="mt-1.5 space-y-1 border-t border-ui-border-soft pt-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10.5px] text-paper-muted">Активное время</span>
                <span className="font-medium text-paper-ink tabular-nums">
                  {formatActiveDuration(telemetry.activeSeconds)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10.5px] text-paper-muted">Команд / действий</span>
                <span className="font-medium text-paper-ink tabular-nums">
                  {telemetry.commandCount}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10.5px] text-paper-muted">Сборка</span>
                <span
                  className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${
                    telemetry.importedExternalVector
                      ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                      : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400'
                  }`}
                >
                  {telemetry.importedExternalVector ? 'Импорт SVG/AI' : 'Собрано в Locus'}
                </span>
              </div>
            </div>
          )}
        </div>

        {/* Рентген макета */}
        <div className="space-y-1.5">
          <div className="text-[10.5px] font-semibold uppercase tracking-wider text-paper-muted">
            Рентген макета
          </div>
          <div className="space-y-1 rounded-xl border border-ui-border-soft bg-paper-bg/50 p-2">
            {xrayRows.map((row) => (
              <div key={row.key} className="space-y-0.5">
                <button
                  type="button"
                  role="switch"
                  aria-checked={row.checked}
                  onClick={() => toggleXrayOption(row.key)}
                  className="flex w-full items-center justify-between gap-2 rounded-lg px-1 py-1 text-left hover:bg-paper-hover/60"
                >
                  <div className="min-w-0">
                    <div className="text-[11px] font-medium text-paper-ink">
                      {row.label}
                    </div>
                    <div className="text-[10px] text-paper-muted">{row.hint}</div>
                  </div>
                  <span
                    className={`relative inline-flex h-4 w-7 shrink-0 items-center rounded-full border transition-colors ${
                      row.checked
                        ? 'border-[var(--tool-active-bg)] bg-[var(--tool-active-bg)]'
                        : 'border-paper-border bg-ui-control'
                    }`}
                  >
                    <span
                      className={`inline-block h-3 w-3 rounded-full transition-transform ${
                        row.checked
                          ? 'translate-x-3.5 bg-[var(--tool-active-fg)]'
                          : 'translate-x-0.5 bg-paper-muted'
                      }`}
                    />
                  </span>
                </button>
                {row.emptyNote && (
                  <p className="px-1 text-[10px] text-paper-muted">{row.emptyNote}</p>
                )}
              </div>
            ))}
          </div>
        </div>

        {/* Technical specs */}
        <div className="space-y-1.5">
          <div className="text-[10.5px] font-semibold uppercase tracking-wider text-paper-muted">
            Технические данные
          </div>
          <div className="grid grid-cols-2 gap-1.5 text-[11px] tabular-nums">
            <div className="rounded-lg bg-ui-control/55 px-2 py-1.5">
              <div className="text-[10px] text-paper-muted">Формат</div>
              <div className="font-medium text-paper-ink">
                {liveStats.widthMm} × {liveStats.heightMm} мм
              </div>
            </div>
            <div className="rounded-lg bg-ui-control/55 px-2 py-1.5">
              <div className="text-[10px] text-paper-muted">DPI / Цвет</div>
              <div className="font-medium text-paper-ink">
                {liveStats.dpi} · {liveStats.colorMode.toUpperCase()}
              </div>
            </div>
            <div className="rounded-lg bg-ui-control/55 px-2 py-1.5">
              <div className="text-[10px] text-paper-muted">Вылеты / Поля</div>
              <div className="font-medium text-paper-ink">
                {liveStats.bleedMm} / {liveStats.safeMarginMm} мм
              </div>
            </div>
            <div className="rounded-lg bg-ui-control/55 px-2 py-1.5">
              <div className="text-[10px] text-paper-muted">Слоёв / Фото</div>
              <div className="font-medium text-paper-ink">
                {liveStats.layerCount} / {liveStats.imageLayerCount}
              </div>
            </div>
          </div>
          <div className="rounded-lg bg-ui-control/55 px-2 py-1.5 text-[10.5px]">
            <span className="text-paper-muted">Шрифты: </span>
            <span className="text-paper-ink">
              {liveStats.fonts.length > 0
                ? liveStats.fonts.join(', ')
                : liveStats.textLayerCount === 0
                  ? 'Текст в кривых / отсутствует'
                  : 'Системный'}
            </span>
          </div>
        </div>

        {/* Preflight */}
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-1.5">
            <span className="flex items-center gap-1 text-[10.5px] font-semibold uppercase tracking-wider text-paper-muted">
              <ShieldCheck className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
              <span>Префлайт</span>
            </span>
            {errorCount === 0 && warningCount === 0 ? (
              <span className="whitespace-nowrap rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-medium text-emerald-700 dark:text-emerald-400">
                Ошибок нет
              </span>
            ) : (
              <div className="flex flex-wrap items-center gap-1">
                {errorCount > 0 && (
                  <span className="whitespace-nowrap rounded bg-paper-danger/15 px-1.5 py-0.5 text-[10px] font-medium tabular-nums text-paper-danger">
                    Ошибок: {errorCount}
                  </span>
                )}
                {warningCount > 0 && (
                  <span className="whitespace-nowrap rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-medium tabular-nums text-amber-700 dark:text-amber-300">
                    Предупреждений: {warningCount}
                  </span>
                )}
              </div>
            )}
          </div>

          {preflight.issues.length > 0 && (
            <ul className="space-y-1">
              {preflight.issues.map((issue) => (
                <li key={issue.id}>
                  <button
                    type="button"
                    disabled={!issue.layerId}
                    onClick={() => issue.layerId && onFocusLayer(issue.layerId)}
                    className={`flex w-full items-start gap-1.5 rounded-lg border border-ui-border-soft px-2 py-1.5 text-left text-[11px] ${
                      issue.layerId
                        ? 'bg-paper-bg/60 hover:bg-paper-hover'
                        : 'bg-paper-bg/30 opacity-85'
                    }`}
                  >
                    {issue.severity === 'error' ? (
                      <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-paper-danger" />
                    ) : (
                      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-700 dark:text-amber-300" />
                    )}
                    <div className="min-w-0">
                      <div className="font-medium text-paper-ink">{issue.message}</div>
                      <div className="text-[10px] text-paper-muted">{issue.suggestion}</div>
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Вердикт и возврат студенту */}
        <div className="space-y-1.5">
          <div className="text-[10.5px] font-semibold uppercase tracking-wider text-paper-muted">
            Вердикт проверки
          </div>
          <div className="ui-seg-track grid grid-cols-3 items-stretch gap-1 rounded-lg p-0.5">
            {(
              [
                { id: 'pending', label: 'Проверка', shortcut: 'Alt+1' },
                { id: 'approved', label: 'Принято', shortcut: 'Alt+2' },
                { id: 'rework', label: 'Доработка', shortcut: 'Alt+3' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                title={`${opt.label} (${opt.shortcut})`}
                onClick={() => setReviewStatus(opt.id)}
                className={`flex min-h-6 items-center justify-center whitespace-nowrap rounded-md px-1 text-[10.5px] font-medium transition-colors ${
                  currentStatus === opt.id
                    ? 'ui-seg-active'
                    : 'text-paper-muted hover:text-paper-ink'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
          <button
            type="button"
            disabled={isBusy}
            title={
              activeFileName
                ? `Сохранить проверку в «${activeFileName}» (Ctrl+S)`
                : 'Сохранить проверку (Ctrl+S)'
            }
            onClick={() => void handleSaveChecked(false)}
            className="ui-cta flex h-8 w-full items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 text-[11.5px] font-medium hover:opacity-95 disabled:opacity-50"
          >
            <Save className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
            <span>Сохранить проверку</span>
            {isReviewDirty && (
              <span
                title="Есть несохранённые заметки или статус"
                className="h-1.5 w-1.5 shrink-0 rounded-full bg-amber-500"
              />
            )}
          </button>
          <button
            type="button"
            disabled={isBusy}
            title="Сохранить отдельную копию *_checked.locus (Ctrl+Shift+S)"
            onClick={() => void handleSaveChecked(true)}
            className="flex h-7 w-full items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-paper-border bg-paper-panel px-2.5 text-[11px] font-medium text-paper-ink hover:bg-paper-hover disabled:opacity-50"
          >
            <Copy className="h-3 w-3 shrink-0 text-paper-muted" strokeWidth={1.75} />
            <span>Сохранить копию…</span>
          </button>
          {activeSubmission.task && onReworkTask && (
            <button
              type="button"
              onClick={onReworkTask}
              className="flex h-7 w-full items-center justify-center gap-1.5 rounded-lg border border-paper-border bg-paper-panel px-2.5 text-[11px] font-medium text-paper-ink hover:bg-paper-hover"
            >
              <Pencil className="h-3 w-3 shrink-0 text-paper-accent" strokeWidth={1.75} />
              <span>Доработать и пересдать</span>
            </button>
          )}
        </div>

        {/* Пин-заметки на холсте */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10.5px] font-semibold uppercase tracking-wider text-paper-muted">
              Заметки на холсте ({reviewNotes.length})
            </span>
            <button
              type="button"
              title={
                isReviewReadOnly
                  ? 'Режим булавки (P)'
                  : 'Поставить булавку на холст'
              }
              onClick={() => setPinMode(!pinMode)}
              className={`flex h-6 shrink-0 items-center gap-1 whitespace-nowrap rounded-md border px-2 text-[10.5px] font-medium transition-colors ${
                pinMode
                  ? 'border-[var(--canvas-selection)] bg-[var(--canvas-selection)]/15 text-paper-ink'
                  : 'border-paper-border bg-paper-bg text-paper-ink hover:bg-paper-hover'
              }`}
            >
              <MapPin className="h-3 w-3 shrink-0" strokeWidth={1.75} />
              <span>{pinMode ? 'Отменить' : 'Булавка'}</span>
            </button>
          </div>
          {pinMode && (
            <p className="rounded-lg border border-[var(--canvas-selection)]/40 bg-[var(--canvas-selection)]/10 px-2 py-1 text-[10.5px] text-paper-ink">
              {isReviewReadOnly
                ? 'Кликните в нужное место на холсте, чтобы поставить булавку (P или Esc — отмена).'
                : 'Кликните в нужное место на холсте, чтобы поставить булавку (Esc — отмена).'}
            </p>
          )}
          {reviewNotes.length === 0 ? (
            <p className="text-[10.5px] text-paper-muted">
              Пока нет заметок. Нажмите «Булавка» и кликните по макету.
            </p>
          ) : (
            <ul className="space-y-1.5">
              {reviewNotes.map((note, idx) => {
                const isActive = note.id === activePinId;
                const noteAb = findArtboardAtPoint(scene, note);
                const abPrefix =
                  noteAb && (scene.artboards?.length ?? 1) > 1 ? `${noteAb.name} · ` : '';
                return (
                  <li
                    key={note.id}
                    onClick={() => {
                      setActivePinId(note.id);
                      onFocusPoint?.(note.x, note.y);
                    }}
                    className={`rounded-lg border p-1.5 transition-colors ${
                      isActive
                        ? 'border-[var(--canvas-selection)] bg-paper-bg'
                        : 'border-ui-border-soft bg-paper-bg/50'
                    }`}
                  >
                    <div className="mb-1 flex items-center justify-between gap-1">
                      <span className="truncate font-display text-[10.5px] font-semibold text-paper-ink">
                        #{idx + 1} · {abPrefix}({note.x}, {note.y})
                      </span>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          deleteReviewNote(note.id);
                        }}
                        title="Удалить заметку"
                        className="flex h-5 w-5 items-center justify-center rounded text-paper-muted hover:bg-paper-hover hover:text-paper-ink"
                      >
                        <Trash2 className="h-3 w-3" strokeWidth={1.75} />
                      </button>
                    </div>
                    <textarea
                      ref={(el) => {
                        if (el) noteTextareaRefs.current.set(note.id, el);
                        else noteTextareaRefs.current.delete(note.id);
                      }}
                      rows={2}
                      value={note.text}
                      autoFocus={isActive && note.text === ''}
                      onChange={(e) => updateReviewNote(note.id, e.target.value)}
                      placeholder="Комментарий студенту…"
                      className="w-full resize-none rounded-md border border-paper-border bg-paper-panel px-2 py-1 text-[11px] text-paper-ink outline-none focus:border-[var(--canvas-selection)]"
                    />
                    {isActive && (
                      <div className="mt-1.5 flex flex-wrap gap-1">
                        {REVIEW_PIN_PRESETS.map((preset) => {
                          const hasPreset = note.text
                            .toLowerCase()
                            .includes(preset.toLowerCase());
                          return (
                            <button
                              key={preset}
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                const nextText = appendPinPresetText(note.text, preset);
                                updateReviewNote(note.id, nextText);
                                requestAnimationFrame(() => {
                                  noteTextareaRefs.current.get(note.id)?.focus();
                                });
                              }}
                              className={`whitespace-nowrap rounded-md border px-1.5 py-0.5 text-[10px] font-medium transition-colors ${
                                hasPreset
                                  ? 'border-[var(--canvas-selection)]/50 bg-[var(--canvas-selection)]/12 text-paper-ink'
                                  : 'border-paper-border bg-paper-panel text-paper-muted hover:bg-paper-hover hover:text-paper-ink'
                              }`}
                            >
                              {preset}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {/* Task criteria if submitted from Practicum */}
        {taskSummary && (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[10.5px] font-semibold uppercase tracking-wider text-paper-muted">
              <span>Критерии задания</span>
              <span className="text-paper-ink tabular-nums">
                {taskSummary.passedCount}/{taskSummary.totalCount}
              </span>
            </div>
            <ul className="space-y-1">
              {taskSummary.results.map((r) => (
                <li
                  key={r.criterion.id}
                  className="flex items-start gap-1.5 rounded-lg border border-ui-border-soft bg-paper-bg/50 px-2 py-1.5 text-[11px]"
                >
                  {r.passed ? (
                    <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-700 dark:text-emerald-400" />
                  ) : (
                    <Circle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-paper-muted" />
                  )}
                  <div className="min-w-0">
                    <div className="font-medium text-paper-ink">{r.criterion.title}</div>
                    <div className="text-[10px] text-paper-muted">{r.detail}</div>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </div>
  );
}
