import { useMemo, useState, type DragEvent } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  Circle,
  ClipboardCheck,
  Download,
  HelpCircle,
  ImagePlus,
  PanelLeftClose,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import { documentFileBaseName } from '../../core/documentFile';
import type { Scene } from '../../core/types';
import {
  buildTaskSubmissionLocus,
  evaluateTask,
  getCriterionGuidance,
} from '../../education/taskEvaluator';
import {
  loadTracingReferenceFromBytes,
  TRACING_IMAGE_FILE_REGEX,
  useTaskStore,
} from '../../education/taskStore';
import { Slider } from '../controls';
import type { TaskCriterionActionTarget } from '../../education/taskTypes';
import { isTauri, pickOpenFile, saveFileBytes } from '../../platform/io';

interface TaskPanelProps {
  scene: Scene;
  embedded?: boolean;
  onRunPreflight: () => void;
  onOpenDocSetup: () => void;
  onOpenInspector?: () => void;
  onOpenLayers?: () => void;
  onNotice: (message: string) => void;
}

export function TaskPanel({
  scene,
  embedded = false,
  onRunPreflight,
  onOpenDocSetup,
  onOpenInspector,
  onOpenLayers,
  onNotice,
}: TaskPanelProps) {
  const activeTask = useTaskStore((s) => s.activeTask);
  const isPanelOpen = useTaskStore((s) => s.isPanelOpen);
  const manualCheckedIds = useTaskStore((s) => s.manualCheckedIds);
  const studentName = useTaskStore((s) => s.studentName);
  const studentGroup = useTaskStore((s) => s.studentGroup);
  const setPanelOpen = useTaskStore((s) => s.setPanelOpen);
  const closeTask = useTaskStore((s) => s.closeTask);
  const toggleManualCriterion = useTaskStore((s) => s.toggleManualCriterion);
  const setStudentInfo = useTaskStore((s) => s.setStudentInfo);
  const tracingReference = useTaskStore((s) => s.tracingReference);
  const updateTracingReference = useTaskStore((s) => s.updateTracingReference);
  const clearTracingReference = useTaskStore((s) => s.clearTracingReference);

  const [isExporting, setIsExporting] = useState(false);
  const [expandedHintId, setExpandedHintId] = useState<string | null>(null);
  const [isTracingDragActive, setIsTracingDragActive] = useState(false);

  const handlePickReference = async () => {
    try {
      const picked = await pickOpenFile({
        title: 'Выберите эталон для кальки',
        filters: [{ name: 'Изображения', extensions: ['png', 'jpg', 'jpeg', 'webp'] }],
      });
      if (!picked) return;
      const ref = loadTracingReferenceFromBytes(picked.name, picked.bytes);
      onNotice(`Эталон загружен: ${ref.name}`);
    } catch (err) {
      onNotice(err instanceof Error ? err.message : 'Не удалось загрузить эталон');
    }
  };

  const handleTracingDragOver = (e: DragEvent<HTMLDivElement>) => {
    if (isTauri()) return;
    if (e.dataTransfer?.types.includes('Files')) {
      e.preventDefault();
      setIsTracingDragActive(true);
    }
  };

  const handleTracingDragLeave = (e: DragEvent<HTMLDivElement>) => {
    if (isTauri()) return;
    if (
      e.currentTarget === e.target ||
      !e.currentTarget.contains(e.relatedTarget as Node)
    ) {
      setIsTracingDragActive(false);
    }
  };

  const handleTracingDrop = (e: DragEvent<HTMLDivElement>) => {
    if (isTauri()) return;
    e.preventDefault();
    e.stopPropagation();
    setIsTracingDragActive(false);
    const files = Array.from(e.dataTransfer?.files ?? []);
    if (files.length === 0) return;
    const targetFile =
      files.find((f) => TRACING_IMAGE_FILE_REGEX.test(f.name)) ?? files[0];
    void (async () => {
      try {
        const bytes = new Uint8Array(await targetFile.arrayBuffer());
        const ref = loadTracingReferenceFromBytes(targetFile.name, bytes);
        onNotice(`Эталон загружен: ${ref.name}`);
      } catch (err) {
        onNotice(err instanceof Error ? err.message : 'Не удалось загрузить эталон');
      }
    })();
  };

  const handleCriterionTarget = (target: TaskCriterionActionTarget) => {
    if (target === 'doc_setup') onOpenDocSetup();
    else if (target === 'preflight') onRunPreflight();
    else if (target === 'inspector') (onOpenInspector ?? onOpenDocSetup)();
    else if (target === 'layers') onOpenLayers?.();
  };

  const manualSet = useMemo(() => new Set(manualCheckedIds), [manualCheckedIds]);

  const summary = useMemo(() => {
    if (!activeTask) return null;
    return evaluateTask(activeTask, scene, manualSet);
  }, [activeTask, manualSet, scene]);

  if (!activeTask || (!embedded && !isPanelOpen) || !summary) return null;

  const progressPct =
    summary.totalCount > 0
      ? Math.round((summary.passedCount / summary.totalCount) * 100)
      : 0;

  const handleSubmit = async () => {
    const trimmedName = studentName.trim();
    const trimmedGroup = studentGroup.trim();
    if (!trimmedName) {
      onNotice('Укажите ФИО студента перед сдачей работы');
      return;
    }

    setIsExporting(true);
    try {
      const locusBytes = await buildTaskSubmissionLocus(
        activeTask,
        scene,
        { name: trimmedName, group: trimmedGroup || 'Без группы' },
        manualSet
      );
      const base = documentFileBaseName(activeTask.title);
      const who = documentFileBaseName(trimmedName);
      const target = await saveFileBytes(locusBytes, {
        defaultName: `${base}_${who}.locus`,
        filters: [{ name: 'Файл сдачи Locus', extensions: ['locus'] }],
      });
      if (target !== null) {
        onNotice(`Файл сдачи сохранён: ${target}`);
      }
    } catch (err) {
      onNotice(
        err instanceof Error ? err.message : 'Не удалось сохранить файл сдачи'
      );
    } finally {
      setIsExporting(false);
    }
  };

  const innerContent = (
    <>
      <div className="flex items-start justify-between gap-2 border-b border-ui-border-soft px-3 py-2.5">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 text-[11px] font-medium text-paper-accent">
            <ClipboardCheck className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
            <span className="truncate">{activeTask.course || 'Практикум'}</span>
          </div>
          <h2 className="mt-0.5 text-[13px] font-semibold leading-snug text-paper-ink">
            {activeTask.title}
          </h2>
        </div>

        <div className="flex shrink-0 items-center gap-0.5">
          {!embedded && (
            <button
              type="button"
              onClick={() => setPanelOpen(false)}
              title="Свернуть панель задания"
              className="flex h-6 w-6 items-center justify-center rounded-lg text-paper-muted hover:bg-ui-control hover:text-paper-ink"
            >
              <PanelLeftClose className="h-3.5 w-3.5" strokeWidth={1.75} />
            </button>
          )}
          <button
            type="button"
            onClick={closeTask}
            title="Закрыть задание"
            className="flex h-6 w-6 items-center justify-center rounded-lg text-paper-muted hover:bg-ui-control hover:text-paper-ink"
          >
            <X className="h-3.5 w-3.5" strokeWidth={1.75} />
          </button>
        </div>
      </div>

      <div className="flex-1 space-y-3 overflow-y-auto px-3 py-2.5">
        <div className="rounded-xl bg-ui-control/70 p-2.5 text-[12px] leading-relaxed text-paper-ink">
          {activeTask.brief}
        </div>

        <div>
          <div className="mb-1.5 flex items-center justify-between text-[11px]">
            <span className="font-medium text-paper-muted">Критерии оценки</span>
            <span
              className={`font-semibold ${
                summary.allPassed ? 'text-emerald-600' : 'text-paper-ink'
              }`}
            >
              {summary.passedCount} / {summary.totalCount}
            </span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-paper-border">
            <div
              className={`h-full transition-[width] duration-200 ${
                summary.allPassed ? 'bg-emerald-500' : 'bg-paper-accent'
              }`}
              style={{ width: `${progressPct}%` }}
            />
          </div>

          <ul className="mt-2.5 space-y-1.5">
            {summary.results.map(({ criterion, passed, detail }) => {
              const isManual = criterion.kind === 'custom_checklist';
              const content = (
                <div className="flex items-start gap-2 text-left">
                  {passed ? (
                    <CheckCircle2
                      className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600"
                      strokeWidth={2}
                    />
                  ) : (
                    <Circle
                      className="mt-0.5 h-3.5 w-3.5 shrink-0 text-paper-muted"
                      strokeWidth={1.75}
                    />
                  )}
                  <div className="min-w-0 flex-1">
                    <div
                      className={`text-[12px] font-medium leading-snug ${
                        passed ? 'text-paper-ink' : 'text-paper-ink'
                      }`}
                    >
                      {criterion.title}
                    </div>
                    <div className="mt-0.5 text-[11px] leading-snug text-paper-muted">
                      {detail}
                    </div>
                  </div>
                </div>
              );

              const isHintOpen = !passed && expandedHintId === criterion.id;
              const guidance = !passed ? getCriterionGuidance(criterion) : null;

              return (
                <li
                  key={criterion.id}
                  className={`rounded-lg border px-2 py-1.5 ${
                    passed
                      ? 'border-emerald-500/35 bg-emerald-500/5'
                      : 'border-paper-border bg-paper-bg'
                  }`}
                >
                  {isManual ? (
                    <button
                      type="button"
                      onClick={() => toggleManualCriterion(criterion.id)}
                      className="w-full cursor-pointer text-left"
                    >
                      {content}
                    </button>
                  ) : (
                    content
                  )}
                  {!passed && guidance && (
                    <div className="mt-1.5 pl-5">
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedHintId((prev) =>
                            prev === criterion.id ? null : criterion.id
                          )
                        }
                        className="inline-flex items-center gap-1 text-[10.5px] font-medium text-paper-muted hover:text-paper-ink"
                      >
                        <HelpCircle className="h-3 w-3" strokeWidth={1.75} />
                        <span>Как сделать?</span>
                        <ChevronDown
                          className={`h-3 w-3 transition-transform ${
                            isHintOpen ? 'rotate-180' : ''
                          }`}
                          strokeWidth={1.75}
                        />
                      </button>
                      {isHintOpen && (
                        <div className="mt-1.5 space-y-1.5 rounded-lg border border-ui-border-soft bg-ui-control/60 p-2 text-[10.5px] leading-relaxed text-paper-muted">
                          <p>{guidance.hint}</p>
                          <button
                            type="button"
                            onClick={() => handleCriterionTarget(guidance.actionTarget)}
                            className="inline-flex items-center rounded-md border border-paper-border bg-paper-panel px-2 py-0.5 text-[10.5px] font-medium text-paper-ink hover:bg-paper-hover"
                          >
                            {guidance.actionLabel}
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </div>

        <div
          data-tracing-dropzone="true"
          onDragOver={handleTracingDragOver}
          onDragLeave={handleTracingDragLeave}
          onDrop={handleTracingDrop}
          className={`space-y-2 rounded-xl border p-2.5 transition-colors data-[tauri-drop-active=true]:border-dashed data-[tauri-drop-active=true]:border-paper-accent data-[tauri-drop-active=true]:bg-paper-accent/10 ${
            isTracingDragActive
              ? 'border-dashed border-paper-accent bg-paper-accent/10'
              : 'border-paper-border bg-paper-bg/60'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-medium text-paper-ink">
              Калька / Эталон
            </span>
            <div className="flex shrink-0 items-center gap-1">
              {tracingReference && (
                <button
                  type="button"
                  onClick={clearTracingReference}
                  title="Убрать эталон"
                  className="flex h-6 w-6 items-center justify-center rounded-md text-paper-muted hover:bg-paper-hover hover:text-paper-ink"
                >
                  <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                </button>
              )}
              <button
                type="button"
                onClick={() => void handlePickReference()}
                className="flex h-6 shrink-0 items-center gap-1 whitespace-nowrap rounded-md border border-paper-border bg-paper-panel px-2 text-[10.5px] font-medium text-paper-ink hover:bg-paper-hover"
              >
                <ImagePlus className="h-3 w-3 shrink-0 text-paper-muted" strokeWidth={1.75} />
                <span>{tracingReference ? 'Заменить' : 'Загрузить'}</span>
              </button>
            </div>
          </div>

          {tracingReference ? (
            <div className="space-y-2">
              <div className="overflow-hidden rounded-lg border border-ui-border-soft bg-paper-canvas">
                <img
                  src={tracingReference.dataUrl}
                  alt={tracingReference.name}
                  className="max-h-40 w-full object-contain"
                />
              </div>
              <div className="truncate text-[10.5px] text-paper-muted">
                {tracingReference.name}
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] text-paper-ink">Показать на артборде</span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={tracingReference.visible}
                  onClick={() =>
                    updateTracingReference({ visible: !tracingReference.visible })
                  }
                  className={`relative h-5 w-9 shrink-0 rounded-full transition-colors ${
                    tracingReference.visible
                      ? 'bg-[var(--tool-active-bg)]'
                      : 'bg-ui-control'
                  }`}
                >
                  <span
                    className={`absolute top-0.5 h-4 w-4 rounded-full transition-transform ${
                      tracingReference.visible
                        ? 'left-[18px] bg-[var(--tool-active-fg)]'
                        : 'left-0.5 bg-paper-muted'
                    }`}
                  />
                </button>
              </div>
              {tracingReference.visible && (
                <>
                  <label className="flex flex-col gap-1">
                    <div className="flex items-center justify-between text-[10.5px] text-paper-muted">
                      <span>Прозрачность</span>
                      <span className="font-display tabular-nums text-paper-ink">
                        {Math.round(tracingReference.opacity * 100)}%
                      </span>
                    </div>
                    <Slider
                      min={10}
                      max={90}
                      step={5}
                      size="sm"
                      ariaLabel="Прозрачность референса"
                      value={Math.round(tracingReference.opacity * 100)}
                      onChange={(val) =>
                        updateTracingReference({ opacity: val / 100 })
                      }
                    />
                  </label>
                  <div className="ui-seg-track grid grid-cols-2 items-stretch gap-1 rounded-lg p-0.5">
                    <button
                      type="button"
                      onClick={() => updateTracingReference({ placement: 'under' })}
                      className={`flex min-h-6 items-center justify-center whitespace-nowrap rounded-md text-[10.5px] font-medium transition-colors ${
                        tracingReference.placement === 'under'
                          ? 'ui-seg-active'
                          : 'text-paper-muted hover:text-paper-ink'
                      }`}
                    >
                      Под макетом
                    </button>
                    <button
                      type="button"
                      onClick={() => updateTracingReference({ placement: 'over' })}
                      className={`flex min-h-6 items-center justify-center whitespace-nowrap rounded-md text-[10.5px] font-medium transition-colors ${
                        tracingReference.placement === 'over'
                          ? 'ui-seg-active'
                          : 'text-paper-muted hover:text-paper-ink'
                      }`}
                    >
                      Поверх макета
                    </button>
                  </div>
                  <p className="text-[10px] leading-snug text-paper-muted">
                    Референс виден только на холсте — не попадает в экспорт и проверку печати.
                  </p>
                </>
              )}
            </div>
          ) : (
            <p className="text-[10.5px] leading-snug text-paper-muted">
              Перетащите образец сюда или нажмите «Загрузить» (PNG, JPG, WebP, до 2 МБ).
            </p>
          )}
        </div>

        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={onRunPreflight}
            title="Префлайт — проверка макета перед печатью"
            className="flex min-w-fit flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-paper-border bg-paper-bg px-2.5 py-1.5 text-[11px] font-medium text-paper-ink hover:border-paper-accent hover:bg-paper-hover"
          >
            <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-paper-accent" strokeWidth={1.75} />
            <span>Префлайт</span>
          </button>
          <button
            type="button"
            onClick={onOpenDocSetup}
            title="Параметры листа, DPI и вылетов"
            className="flex min-w-fit flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-paper-border bg-paper-bg px-2.5 py-1.5 text-[11px] font-medium text-paper-ink hover:border-paper-accent hover:bg-paper-hover"
          >
            <SlidersHorizontal className="h-3.5 w-3.5 shrink-0 text-paper-muted" strokeWidth={1.75} />
            <span>Параметры листа</span>
          </button>
        </div>

        <div className="space-y-2 border-t border-paper-border pt-3">
          <div className="text-[11px] font-medium text-paper-muted">
            Сдача работы преподавателю (.locus)
          </div>
          <input
            type="text"
            value={studentName}
            onChange={(e) => setStudentInfo({ name: e.target.value })}
            placeholder="ФИО студента"
            className="h-7 w-full rounded-lg border border-paper-border bg-paper-bg px-2 text-[12px] text-paper-ink outline-none focus:border-paper-accent"
          />
          <input
            type="text"
            value={studentGroup}
            onChange={(e) => setStudentInfo({ group: e.target.value })}
            placeholder="Группа (например, Д-21)"
            className="h-7 w-full rounded-lg border border-paper-border bg-paper-bg px-2 text-[12px] text-paper-ink outline-none focus:border-paper-accent"
          />
          <button
            type="button"
            disabled={isExporting}
            onClick={() => void handleSubmit()}
            className="flex h-8 w-full items-center justify-center gap-1.5 rounded-lg ui-cta px-3 text-[12px] font-medium  hover:opacity-95 disabled:opacity-50"
          >
            <Download className="h-3.5 w-3.5" strokeWidth={1.75} />
            {isExporting ? 'Сохранение…' : 'Сдать работу (.locus)'}
          </button>
          <p className="text-[10px] leading-snug text-paper-muted">
            Сохраняет единый файл .locus с макетом, вашими данными и критериями для режима проверки преподавателя.
          </p>
        </div>
      </div>
    </>
  );

  if (embedded) {
    return (
      <div className="flex min-h-0 flex-1 flex-col text-paper-ink">
        {innerContent}
      </div>
    );
  }

  return (
    <aside className="animate-slide-in-left flex w-[264px] shrink-0 flex-col rounded-xl border border-ui-border-soft bg-paper-panel text-paper-ink">
      {innerContent}
    </aside>
  );
}
