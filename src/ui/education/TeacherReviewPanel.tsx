import { useMemo } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Circle,
  GraduationCap,
  Lock,
  Pencil,
  ShieldCheck,
  X,
  XCircle,
} from 'lucide-react';
import { runPreflightCheck } from '../../core/preflight';
import type { Scene } from '../../core/types';
import { useReviewStore } from '../../education/reviewStore';
import { collectSubmissionTechStats, evaluateTask } from '../../education/taskEvaluator';

interface TeacherReviewPanelProps {
  scene: Scene;
  onFocusLayer: (layerId: string) => void;
}

export function TeacherReviewPanel({
  scene,
  onFocusLayer,
}: TeacherReviewPanelProps) {
  const activeSubmission = useReviewStore((s) => s.activeSubmission);
  const isReviewReadOnly = useReviewStore((s) => s.isReviewReadOnly);
  const setReadOnly = useReviewStore((s) => s.setReadOnly);
  const closeReview = useReviewStore((s) => s.closeReview);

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
          onClick={closeReview}
          title="Закрыть панель проверки"
          className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg text-paper-muted hover:bg-ui-control hover:text-paper-ink"
        >
          <X className="h-3.5 w-3.5" strokeWidth={1.75} />
        </button>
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
