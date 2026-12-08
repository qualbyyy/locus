import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Circle,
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
import type { Scene } from '../../core/types';
import {
  exportReviewBatchZip,
  exportReviewGradebookCsvFile,
  loadReviewBatchFromFiles,
  REVIEW_STATUS_LABELS,
  saveReviewedSubmissionLocus,
  switchReviewBatchIndex,
} from '../../education/reviewBatch';
import { useReviewStore, type ReviewXrayKey } from '../../education/reviewStore';
import { collectSubmissionTechStats, evaluateTask } from '../../education/taskEvaluator';
import type { ReviewStatus } from '../../education/taskTypes';
import { pickOpenFiles } from '../../platform/io';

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

  const [isBusy, setIsBusy] = useState(false);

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
  const [pendingDiscardAction, setPendingDiscardAction] = useState<null | 'close' | 'batch'>(
    null
  );
  const hasAnyUnsavedReview =
    isReviewDirty || batchItems.some((item) => Boolean(item.hasUnsavedChanges));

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

  const handleSaveChecked = async () => {
    setIsBusy(true);
    try {
      const target = await saveReviewedSubmissionLocus(scene, activeSubmission);
      if (target !== null) {
        onNotice?.(`Проверенная работа сохранена: ${target}`);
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
          <div className="space-y-1">
            <div className="flex items-center justify-between gap-1 text-[11px]">
              <span className="font-semibold text-paper-ink tabular-nums">
                Работа {activeBatchIndex + 1} из {batchItems.length}
              </span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  disabled={isBusy || activeBatchIndex <= 0}
                  onClick={() => void handleSwitchBatch(activeBatchIndex - 1)}
                  title="Предыдущая работа"
                  className="flex h-6 items-center gap-0.5 rounded-md border border-paper-border bg-paper-panel px-1.5 text-[10.5px] text-paper-ink hover:bg-paper-hover disabled:opacity-40"
                >
                  <ChevronLeft className="h-3 w-3" strokeWidth={1.75} />
                  <span>Пред.</span>
                </button>
                <button
                  type="button"
                  disabled={isBusy || activeBatchIndex >= batchItems.length - 1}
                  onClick={() => void handleSwitchBatch(activeBatchIndex + 1)}
                  title="Следующая работа"
                  className="flex h-6 items-center gap-0.5 rounded-md border border-paper-border bg-paper-panel px-1.5 text-[10.5px] text-paper-ink hover:bg-paper-hover disabled:opacity-40"
                >
                  <span>След.</span>
                  <ChevronRight className="h-3 w-3" strokeWidth={1.75} />
                </button>
              </div>
            </div>
            <div className="truncate text-[10.5px] text-paper-muted">
              {activeSubmission.studentName} · {activeSubmission.studentGroup} ·{' '}
              {REVIEW_STATUS_LABELS[currentStatus]}
              {batchItems[activeBatchIndex]?.hasUnsavedChanges && (
                <span
                  title="Есть несохранённые изменения"
                  className="ml-1.5 inline-block h-1.5 w-1.5 rounded-full bg-amber-500 align-middle"
                />
              )}
            </div>
          </div>
        )}
        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            disabled={isBusy}
            onClick={handleOpenBatch}
            className="flex h-7 items-center justify-center gap-1 rounded-lg border border-paper-border bg-paper-panel px-2 text-[10.5px] font-medium text-paper-ink hover:bg-paper-hover disabled:opacity-50"
          >
            <FolderOpen className="h-3 w-3 shrink-0 text-paper-muted" strokeWidth={1.75} />
            <span className="truncate">Стопка (.locus)</span>
          </button>
          <button
            type="button"
            disabled={isBusy}
            onClick={() => void handleExportGradebook()}
            className="flex h-7 items-center justify-center gap-1 rounded-lg border border-paper-border bg-paper-panel px-2 text-[10.5px] font-medium text-paper-ink hover:bg-paper-hover disabled:opacity-50"
          >
            <FileSpreadsheet className="h-3 w-3 shrink-0 text-paper-muted" strokeWidth={1.75} />
            <span className="truncate">Ведомость (.csv)</span>
          </button>
        </div>
        {batchItems.length > 1 && (
          <button
            type="button"
            disabled={isBusy}
            onClick={() => void handleExportBatchZip()}
            className="flex h-7 w-full items-center justify-center gap-1.5 rounded-lg border border-paper-border bg-paper-panel px-2 text-[10.5px] font-medium text-paper-ink hover:bg-paper-hover disabled:opacity-50"
          >
            <Save className="h-3 w-3 shrink-0 text-paper-muted" strokeWidth={1.75} />
            <span>Сохранить все проверенные (.zip)</span>
            {hasAnyUnsavedReview && (
              <span
                title="Есть несохранённые работы в стопке"
                className="h-1.5 w-1.5 rounded-full bg-amber-500"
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
                : 'border-amber-500/40 bg-amber-500/10 text-amber-300 hover:bg-amber-500/15'
            }`}
          >
            {isReviewReadOnly ? (
              <>
                <Lock className="h-3.5 w-3.5 shrink-0 text-[var(--canvas-selection)]" strokeWidth={1.75} />
                <span>Редактировать макет</span>
              </>
            ) : (
              <>
                <Pencil className="h-3.5 w-3.5 shrink-0 text-amber-400" strokeWidth={1.75} />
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
                      ? 'bg-amber-500/15 text-amber-400'
                      : 'bg-emerald-500/15 text-emerald-400'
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
              <div className="text-[10px] text-paper-muted">Слои / Фото</div>
              <div className="font-medium text-paper-ink">
                {liveStats.layerCount} сл. · {liveStats.imageLayerCount} фото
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
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1 text-[10.5px] font-semibold uppercase tracking-wider text-paper-muted">
              <ShieldCheck className="h-3.5 w-3.5" strokeWidth={1.75} />
              <span>Префлайт</span>
            </span>
            <span
              className={`rounded px-1.5 py-0.5 text-[10px] font-medium tabular-nums ${
                errorCount === 0 && warningCount === 0
                  ? 'bg-emerald-500/15 text-emerald-400'
                  : errorCount > 0
                    ? 'bg-paper-danger/15 text-paper-danger'
                    : 'bg-amber-500/15 text-amber-400'
              }`}
            >
              {errorCount === 0 && warningCount === 0
                ? 'Ошибок нет'
                : `${errorCount} ош. · ${warningCount} пред.`}
            </span>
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
                      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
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
                { id: 'pending', label: 'Проверка' },
                { id: 'approved', label: 'Принято' },
                { id: 'rework', label: 'Доработка' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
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
            onClick={() => void handleSaveChecked()}
            className="ui-cta flex h-8 w-full items-center justify-center gap-1.5 rounded-lg px-2.5 text-[11.5px] font-medium hover:opacity-95 disabled:opacity-50"
          >
            <Save className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
            <span>Сохранить с проверкой (.locus)</span>
            {isReviewDirty && (
              <span
                title="Есть несохранённые заметки или статус"
                className="h-1.5 w-1.5 rounded-full bg-amber-500"
              />
            )}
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
              onClick={() => setPinMode(!pinMode)}
              className={`flex h-6 items-center gap-1 rounded-md border px-2 text-[10.5px] font-medium transition-colors ${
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
              Кликните в нужное место на холсте, чтобы поставить булавку.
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
                      rows={2}
                      value={note.text}
                      autoFocus={isActive && note.text === ''}
                      onChange={(e) => updateReviewNote(note.id, e.target.value)}
                      placeholder="Комментарий студенту…"
                      className="w-full resize-none rounded-md border border-paper-border bg-paper-panel px-2 py-1 text-[11px] text-paper-ink outline-none focus:border-[var(--canvas-selection)]"
                    />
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
                    <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" />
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
