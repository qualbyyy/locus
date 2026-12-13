import { useEffect, useMemo, useRef, useState, type ComponentType } from 'react';
import {
  ArrowRight,
  BookOpen,
  Bot,
  Check,
  ChevronLeft,
  Download,
  Eye,
  GraduationCap,
  Layers,
  Lock,
  MousePointer2,
  Palette,
  PenTool,
  Play,
  Rocket,
  RotateCcw,
  Search,
  Shapes,
  Sparkles,
  Spline,
  Type,
  Wand2,
  X,
} from 'lucide-react';
import { useRuntimePolicyStore } from '../../core/runtimePolicy';
import { useSettingsStore } from '../../core/settings';
import { formatShortcutCombo, getEffectiveShortcut } from '../../core/shortcuts';
import { isTauri } from '../../platform/io';
import {
  TUTORIAL_CHAPTERS,
  TUTORIAL_LESSON_BY_ID,
  type TutorialChapter,
  type TutorialChapterIcon,
  type TutorialLesson,
  type TutorialStep,
} from '../../tutorial/content';
import {
  getChapterStats,
  getLessonStats,
  markLessonCompleted,
  markStepCompleted,
  resetTutorialProgress,
  type TutorialProgress,
} from '../../tutorial/progress';
import { searchTutorial } from '../../tutorial/search';
import { useTutorialStore } from '../../tutorial/store';
import type { TutorialTargetId } from '../../tutorial/targets';

export const WEB_LOCKED_CHAPTERS: Record<string, string> = {
  ai: 'ИИ-ассистент',
  education: 'Практикум и проверка работ',
};

export const WEB_LOCKED_LESSONS: Record<string, string> = {};

export const WEB_LOCKED_STEPS: Record<string, string> = {
  'export.vector.ai': 'Экспорт в Adobe Illustrator',
  'export.raster.psd': 'Экспорт в Photoshop PSD',
};

const CHAPTER_ICONS: Record<
  TutorialChapterIcon,
  ComponentType<{ className?: string; strokeWidth?: number }>
> = {
  start: Rocket,
  shapes: Shapes,
  select: MousePointer2,
  curves: Spline,
  color: Palette,
  text: Type,
  layers: Layers,
  paths: PenTool,
  effects: Wand2,
  automation: Sparkles,
  ai: Bot,
  export: Download,
  education: GraduationCap,
};

export interface TutorialStepContext {
  chapter: TutorialChapter;
  lesson: TutorialLesson;
  steps: TutorialStep[];
  stepIndex: number;
  step: TutorialStep;
}

export function findTutorialStepContext(
  stepId: string | undefined,
  isWebDemo: boolean
): TutorialStepContext | null {
  if (!stepId) return null;
  for (const chapter of TUTORIAL_CHAPTERS) {
    for (const lesson of chapter.lessons) {
      const hasRaw = lesson.steps.some((s) => s.id === stepId);
      if (!hasRaw) continue;
      const steps = isWebDemo
        ? lesson.steps.filter((s) => !(s.id in WEB_LOCKED_STEPS))
        : lesson.steps;
      const idx = steps.findIndex((s) => s.id === stepId);
      if (idx === -1) {
        const rawIdx = lesson.steps.findIndex((s) => s.id === stepId);
        return {
          chapter,
          lesson,
          steps: lesson.steps,
          stepIndex: rawIdx,
          step: lesson.steps[rawIdx],
        };
      }
      return {
        chapter,
        lesson,
        steps,
        stepIndex: idx,
        step: steps[idx],
      };
    }
  }
  return null;
}

const TACTILE_SECONDARY_BTN =
  'bg-ui-control border border-[var(--border-subtle)] text-paper-ink shadow-[var(--shadow-btn)] hover:bg-paper-hover hover:border-[var(--border-hover)] transition-all ui-press ui-focus-ring';

function ProgressBar({ percent }: { percent: number }) {
  return (
    <span className="block h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-seg-track)] border border-[var(--border-subtle)]">
      <span
        className="block h-full rounded-full bg-paper-accent transition-[width] duration-200"
        style={{ width: `${Math.max(0, Math.min(100, percent))}%` }}
      />
    </span>
  );
}

function findNextUnlockedLesson(
  chapters: TutorialChapter[],
  currentChapterId: string,
  currentLessonId: string
): TutorialLesson | null {
  const chIdx = chapters.findIndex((c) => c.id === currentChapterId);
  if (chIdx === -1) return null;
  const curChapter = chapters[chIdx];
  const lIdx = curChapter.lessons.findIndex((l) => l.id === currentLessonId);
  if (lIdx !== -1 && lIdx + 1 < curChapter.lessons.length) {
    return curChapter.lessons[lIdx + 1];
  }
  for (let i = chIdx + 1; i < chapters.length; i += 1) {
    if (chapters[i].lessons.length > 0) {
      return chapters[i].lessons[0];
    }
  }
  return null;
}

export interface TutorialWorkspaceViewProps {
  onLockedFeature?: (featureName: string) => void;
  onStartLiveDemo?: (targetId: TutorialTargetId | null, stepId: string) => void;
}

export function TutorialWorkspaceView({
  onLockedFeature,
  onStartLiveDemo,
}: TutorialWorkspaceViewProps) {
  const isWebDemo = !isTauri();
  const activeChapterId = useTutorialStore((s) => s.activeChapterId);
  const activeLessonId = useTutorialStore((s) => s.activeLessonId);
  const search = useTutorialStore((s) => s.search);
  const selectChapter = useTutorialStore((s) => s.selectChapter);
  const openLesson = useTutorialStore((s) => s.openLesson);
  const backToChapter = useTutorialStore((s) => s.backToChapter);
  const setSearch = useTutorialStore((s) => s.setSearch);
  const highlightTarget = useTutorialStore((s) => s.highlightTarget);

  const settings = useSettingsStore((s) => s.settings);
  const updateSettings = useSettingsStore((s) => s.updateSettings);
  const runtimePolicy = useRuntimePolicyStore((s) => s.policy);
  const aiHiddenByPolicy =
    runtimePolicy.classroomMode || settings.hideAi || Boolean(settings.aiLockHash);

  const [confirmReset, setConfirmReset] = useState(false);
  const contentScrollRef = useRef<HTMLDivElement | null>(null);

  const chapters = useMemo(
    () =>
      aiHiddenByPolicy
        ? TUTORIAL_CHAPTERS.filter((c) => c.id !== 'ai')
        : TUTORIAL_CHAPTERS,
    [aiHiddenByPolicy]
  );

  const unlockedChapters = useMemo(
    () =>
      isWebDemo
        ? chapters
            .filter((chapter) => !(chapter.id in WEB_LOCKED_CHAPTERS))
            .map((chapter) => ({
              ...chapter,
              lessons: chapter.lessons.filter(
                (lesson) => !(lesson.id in WEB_LOCKED_LESSONS)
              ),
            }))
        : chapters,
    [chapters, isWebDemo]
  );

  const unlockedChapterMap = useMemo(
    () => new Map(unlockedChapters.map((c) => [c.id, c])),
    [unlockedChapters]
  );

  const progress: TutorialProgress = settings.tutorial;

  const chapterStats = useMemo(
    () => unlockedChapters.map((chapter) => getChapterStats(progress, chapter)),
    [unlockedChapters, progress]
  );

  const completedChapters = chapterStats.filter(
    (stats) => stats.totalLessons > 0 && stats.completedLessons === stats.totalLessons
  ).length;
  const chapterPercent =
    unlockedChapters.length === 0
      ? 100
      : Math.round((completedChapters / unlockedChapters.length) * 100);

  const results = useMemo(
    () => searchTutorial(unlockedChapters, search),
    [unlockedChapters, search]
  );

  const activeChapter =
    (activeChapterId &&
      !(isWebDemo && activeChapterId in WEB_LOCKED_CHAPTERS) &&
      chapters.find((item) => item.id === activeChapterId)) ||
    unlockedChapters[0] ||
    chapters[0];

  const activeLesson =
    activeLessonId && !(isWebDemo && activeLessonId in WEB_LOCKED_LESSONS)
      ? TUTORIAL_LESSON_BY_ID[activeLessonId] ?? null
      : null;

  const isSearching = search.trim().length > 0;

  useEffect(() => {
    if (contentScrollRef.current) {
      contentScrollRef.current.scrollTop = 0;
    }
  }, [activeChapter?.id, activeLesson?.id]);

  const launchDemoAtStep = (step: TutorialStep) => {
    if (onStartLiveDemo) {
      onStartLiveDemo(step.target ?? null, step.id);
    } else {
      highlightTarget(step.target ?? null, step.id);
    }
  };

  const handleStartLessonTour = (lesson: TutorialLesson) => {
    const unlockedSteps = isWebDemo
      ? lesson.steps.filter((s) => !(s.id in WEB_LOCKED_STEPS))
      : lesson.steps;
    if (unlockedSteps.length === 0) {
      const firstLocked = lesson.steps[0];
      if (firstLocked && WEB_LOCKED_STEPS[firstLocked.id]) {
        onLockedFeature?.(WEB_LOCKED_STEPS[firstLocked.id]);
      }
      return;
    }
    const nextIncomplete = unlockedSteps.find(
      (s) => !progress.completedStepIds.includes(s.id)
    );
    launchDemoAtStep(nextIncomplete ?? unlockedSteps[0]);
  };

  const handleMarkStepDone = (stepId: string) => {
    updateSettings({ tutorial: markStepCompleted(progress, stepId) });
  };

  const handleCompleteLesson = (lesson: TutorialLesson) => {
    updateSettings({ tutorial: markLessonCompleted(progress, lesson) });
  };

  const nextLesson =
    activeLesson && activeChapter
      ? findNextUnlockedLesson(unlockedChapters, activeChapter.id, activeLesson.id)
      : null;

  return (
    <section
      data-testid="home-tutorial-view"
      className="mx-auto flex w-full max-w-[1040px] flex-col gap-4"
    >
      {/* Top Progress + Search Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--border-subtle)] bg-paper-panel px-4 py-3 shadow-[var(--shadow-card)]">
        <div className="flex min-w-[200px] flex-1 items-center gap-3">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-ui-control text-paper-ink">
            <BookOpen className="h-4 w-4" strokeWidth={1.85} />
          </div>
          <div className="min-w-0 flex-1 max-w-[300px]">
            <div className="flex items-center justify-between gap-2 text-[12px]">
              <span className="font-medium text-paper-ink">
                Пройдено глав: {completedChapters} из {unlockedChapters.length}
              </span>
              <span className="font-mono text-[11px] font-semibold text-paper-muted tabular-nums">
                {chapterPercent}%
              </span>
            </div>
            <div className="mt-1.5">
              <ProgressBar percent={chapterPercent} />
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="ui-field flex h-8 w-[220px] items-center gap-2 rounded-lg px-2.5">
            <Search className="h-3.5 w-3.5 shrink-0 text-paper-muted" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape' && search) {
                  e.preventDefault();
                  e.stopPropagation();
                  setSearch('');
                }
              }}
              placeholder="Поиск по урокам…"
              className="w-full bg-transparent text-[12px] text-paper-ink placeholder:text-paper-muted outline-none"
            />
            {search && (
              <button
                type="button"
                aria-label="Очистить поиск"
                onClick={() => setSearch('')}
                className="text-paper-muted hover:text-paper-ink ui-focus-ring rounded"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </div>

          {confirmReset ? (
            <div className="flex items-center gap-1.5">
              <span className="text-[11.5px] text-paper-ink">Сбросить прогресс?</span>
              <button
                type="button"
                onClick={() => {
                  updateSettings({ tutorial: resetTutorialProgress() });
                  setConfirmReset(false);
                }}
                className="h-8 rounded-lg bg-paper-danger px-2.5 text-[11.5px] font-medium text-white hover:opacity-90 ui-focus-ring"
              >
                Сбросить
              </button>
              <button
                type="button"
                onClick={() => setConfirmReset(false)}
                className={`h-8 rounded-lg px-2.5 text-[11.5px] font-medium ${TACTILE_SECONDARY_BTN}`}
              >
                Отмена
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmReset(true)}
              className={`flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-[11.5px] font-medium ${TACTILE_SECONDARY_BTN}`}
            >
              <RotateCcw className="h-3.5 w-3.5 text-paper-muted" strokeWidth={1.75} />
              <span>Сбросить прогресс</span>
            </button>
          )}
        </div>
      </div>

      {/* Split Chapters + Lesson Detail */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[240px_minmax(0,1fr)]">
        {/* Left: Chapters Sidebar */}
        <nav
          aria-label="Главы обучения"
          className="flex flex-row gap-1 overflow-x-auto rounded-2xl border border-[var(--border-subtle)] bg-paper-panel p-2 shadow-[var(--shadow-card)] lg:flex-col lg:overflow-x-visible"
        >
          {chapters.map((chapter) => {
            const lockedFeature = isWebDemo ? WEB_LOCKED_CHAPTERS[chapter.id] : undefined;
            const effectiveChapter = unlockedChapterMap.get(chapter.id) ?? chapter;
            const stats = getChapterStats(progress, effectiveChapter);
            const active = !lockedFeature && !isSearching && chapter.id === activeChapter?.id;
            const Icon = CHAPTER_ICONS[chapter.icon];
            const isComplete = !lockedFeature && stats.completedLessons === stats.totalLessons;

            return (
              <button
                key={chapter.id}
                type="button"
                aria-current={active ? 'page' : undefined}
                title={lockedFeature ? 'Недоступно в веб-демо' : chapter.summary}
                onClick={() => {
                  if (lockedFeature) {
                    onLockedFeature?.(lockedFeature);
                    return;
                  }
                  selectChapter(chapter.id);
                }}
                className={`flex shrink-0 items-center gap-2.5 rounded-xl px-2.5 py-2 text-left transition-all ui-press ui-focus-ring lg:w-full ${
                  active
                    ? 'ui-seg-active font-medium text-paper-ink'
                    : lockedFeature
                      ? 'text-paper-muted hover:bg-paper-hover/60'
                      : 'text-paper-muted hover:bg-paper-hover hover:text-paper-ink'
                }`}
              >
                <Icon
                  className={`h-4 w-4 shrink-0 ${
                    active ? 'text-paper-ink' : 'text-paper-muted'
                  }`}
                  strokeWidth={1.85}
                />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[12px] font-medium text-paper-ink">
                    {chapter.title}
                  </span>
                  <span className="block text-[10.5px] text-paper-muted tabular-nums">
                    {lockedFeature
                      ? 'Только на ПК'
                      : `${stats.completedLessons}/${stats.totalLessons} уроков`}
                  </span>
                </span>
                {lockedFeature ? (
                  <Lock className="h-3 w-3 shrink-0 text-paper-muted" strokeWidth={1.8} />
                ) : (
                  isComplete && (
                    <Check
                      className="h-3.5 w-3.5 shrink-0 text-[var(--badge-svg-fg)]"
                      strokeWidth={2.2}
                    />
                  )
                )}
              </button>
            );
          })}
        </nav>

        {/* Right: Content Surface */}
        <div
          ref={contentScrollRef}
          className="rounded-2xl border border-[var(--border-subtle)] bg-paper-panel p-6 ui-surface-shadow"
        >
          {isSearching ? (
            <div className="flex flex-col gap-3">
              <div className="flex items-center justify-between">
                <span className="text-[12px] font-medium text-paper-muted">
                  Найдено уроков: {results.length}
                </span>
              </div>

              {results.length === 0 ? (
                <div className="flex flex-col items-center justify-center gap-2.5 rounded-xl border border-dashed border-[var(--border-hover)] bg-[var(--bg-chrome)]/60 px-6 py-10 text-center">
                  <Search className="h-5 w-5 text-paper-muted" strokeWidth={1.7} />
                  <div className="text-[13px] font-medium text-paper-ink">
                    Ничего не найдено
                  </div>
                  <p className="max-w-[340px] text-[12px] text-paper-muted">
                    Попробуйте запрос «маска», «перо», «шрифт» или «экспорт».
                  </p>
                  <button
                    type="button"
                    onClick={() => setSearch('')}
                    className={`mt-1 h-8 rounded-lg px-3 text-[12px] font-medium ${TACTILE_SECONDARY_BTN}`}
                  >
                    Очистить поиск
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-2.5">
                  {results.map((result) => {
                    const stats = getLessonStats(progress, result.lesson);
                    return (
                      <button
                        key={result.lesson.id}
                        type="button"
                        onClick={() => openLesson(result.lesson.id)}
                        className="flex flex-col gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-chrome)]/75 px-4 py-3 text-left shadow-[var(--shadow-card)] transition-all hover:border-[var(--border-hover)] hover:bg-paper-hover/70 ui-press ui-focus-ring"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[10.5px] font-semibold uppercase tracking-wider text-paper-muted">
                            {result.chapter.title}
                          </span>
                          <span className="font-mono text-[10.5px] text-paper-muted tabular-nums">
                            {stats.completed ? 'Пройдено' : `${stats.completedSteps}/${stats.totalSteps}`}
                          </span>
                        </div>
                        <span className="text-[13px] font-semibold text-paper-ink">
                          {result.lesson.title}
                        </span>
                        <span className="text-[11.5px] text-paper-muted">
                          {result.matchedStepIds.length > 0
                            ? `Совпадений в шагах: ${result.matchedStepIds.length}`
                            : result.lesson.summary}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          ) : activeLesson && activeChapter ? (
            <div className="flex flex-col gap-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <button
                    type="button"
                    onClick={backToChapter}
                    className="mb-2 inline-flex items-center gap-1 rounded-md px-1 py-0.5 text-[11.5px] font-medium text-paper-muted transition-colors hover:text-paper-ink ui-focus-ring"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" strokeWidth={1.85} />
                    <span>К главе «{activeChapter.title}»</span>
                  </button>
                  <h2 className="text-[17px] font-semibold tracking-tight text-paper-ink">
                    {activeLesson.title}
                  </h2>
                  <p className="mt-1 text-[12.5px] leading-relaxed text-paper-muted">
                    {activeLesson.summary}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => handleStartLessonTour(activeLesson)}
                  className="ui-cta ui-focus-ring flex h-9 shrink-0 items-center gap-2 rounded-xl px-3.5 text-[12.5px] font-semibold"
                >
                  <Play className="h-3.5 w-3.5 fill-current" strokeWidth={2} />
                  <span>Живая демонстрация</span>
                </button>
              </div>

              {(() => {
                const stats = getLessonStats(progress, activeLesson);
                return (
                  <div className="flex flex-col gap-2">
                    <div className="flex flex-wrap items-center gap-3 text-[11.5px] text-paper-muted">
                      <span>{activeLesson.durationMin} мин</span>
                      <span>·</span>
                      <span className="tabular-nums">
                        {stats.completedSteps} из {stats.totalSteps} шагов
                      </span>
                      {stats.completed && (
                        <>
                          <span>·</span>
                          <span className="inline-flex items-center gap-1 font-medium text-[var(--badge-svg-fg)]">
                            <Check className="h-3.5 w-3.5" strokeWidth={2.2} />
                            Пройдено
                          </span>
                        </>
                      )}
                    </div>
                    <ProgressBar percent={stats.percent} />
                  </div>
                );
              })()}

              <ol className="flex flex-col gap-2.5">
                {activeLesson.steps.map((step, index) => {
                  const done = progress.completedStepIds.includes(step.id);
                  const lockedFeature = isWebDemo ? WEB_LOCKED_STEPS[step.id] : undefined;
                  const combo = step.shortcutActionId
                    ? formatShortcutCombo(
                        getEffectiveShortcut(step.shortcutActionId, settings.customShortcuts)
                      )
                    : null;

                  return (
                    <li
                      key={step.id}
                      className={`flex gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-chrome)]/75 px-3.5 py-3 transition-colors ${
                        lockedFeature ? 'opacity-75' : ''
                      }`}
                    >
                      <button
                        type="button"
                        disabled={Boolean(lockedFeature)}
                        aria-label={
                          done ? 'Шаг выполнен' : `Отметить шаг «${step.title}» выполненным`
                        }
                        onClick={() => handleMarkStepDone(step.id)}
                        className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border text-[11px] font-semibold transition-colors ui-focus-ring ${
                          done
                            ? 'border-[var(--tool-active-bg)] bg-[var(--tool-active-bg)] text-[var(--tool-active-fg)]'
                            : 'border-[var(--border-hover)] bg-paper-panel text-paper-muted hover:border-[var(--border-active)] hover:text-paper-ink'
                        }`}
                      >
                        {done ? <Check className="h-3.5 w-3.5" strokeWidth={2.5} /> : index + 1}
                      </button>

                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-[13px] font-semibold text-paper-ink">
                              {step.title}
                            </span>
                            {combo && (
                              <kbd className="rounded-md border border-[var(--border-subtle)] bg-paper-panel px-1.5 py-0.5 font-mono text-[10.5px] text-paper-muted">
                                {combo}
                              </kbd>
                            )}
                          </div>

                          {lockedFeature ? (
                            <button
                              type="button"
                              onClick={() => onLockedFeature?.(lockedFeature)}
                              title="Недоступно в веб-демо"
                              className={`flex h-7 shrink-0 items-center gap-1 rounded-lg px-2.5 text-[11px] font-medium ${TACTILE_SECONDARY_BTN}`}
                            >
                              <Lock className="h-3 w-3 text-paper-muted" strokeWidth={1.8} />
                              <span>Только на ПК</span>
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => launchDemoAtStep(step)}
                              title="Показать этот шаг на холсте"
                              className={`flex h-7 shrink-0 items-center gap-1.5 rounded-lg px-2.5 text-[11px] font-medium ${TACTILE_SECONDARY_BTN}`}
                            >
                              <Eye className="h-3 w-3 text-paper-muted" strokeWidth={1.85} />
                              <span>Показать</span>
                            </button>
                          )}
                        </div>

                        <p className="mt-1 text-[12.5px] leading-relaxed text-paper-muted">
                          {step.body}
                        </p>

                        {step.tip && (
                          <p className="mt-2 rounded-lg border border-[var(--border-subtle)] bg-paper-panel/75 px-2.5 py-1.5 text-[11.5px] leading-relaxed text-paper-ink">
                            {step.tip}
                          </p>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ol>

              {(() => {
                const stats = getLessonStats(progress, activeLesson);
                return (
                  <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-subtle)] pt-4">
                    <span className="text-[11.5px] text-paper-muted">
                      {stats.completed
                        ? 'Урок пройден — можно пересмотреть или перейти дальше.'
                        : 'Пройдите живую демонстрацию или отметьте урок вручную.'}
                    </span>

                    <div className="flex items-center gap-2">
                      {!stats.completed && (
                        <button
                          type="button"
                          onClick={() => handleCompleteLesson(activeLesson)}
                          className={`flex h-8 items-center gap-1.5 rounded-lg px-3 text-[12px] font-medium ${TACTILE_SECONDARY_BTN}`}
                        >
                          <Check className="h-3.5 w-3.5" strokeWidth={2} />
                          <span>Отметить пройденным</span>
                        </button>
                      )}
                      {nextLesson && (
                        <button
                          type="button"
                          onClick={() => openLesson(nextLesson.id)}
                          className={`flex h-8 items-center gap-1.5 rounded-lg px-3 text-[12px] font-medium ${TACTILE_SECONDARY_BTN}`}
                        >
                          <span>Следующий урок</span>
                          <ArrowRight className="h-3.5 w-3.5" strokeWidth={2} />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })()}
            </div>
          ) : activeChapter ? (
            <div className="flex flex-col gap-4">
              <div>
                <h2 className="text-[17px] font-semibold tracking-tight text-paper-ink">
                  {activeChapter.title}
                </h2>
                <p className="mt-1 text-[12.5px] text-paper-muted">
                  {activeChapter.summary}
                </p>
              </div>

              <div className="flex flex-col gap-2.5">
                {activeChapter.lessons.map((lesson) => {
                  const lockedFeature = isWebDemo ? WEB_LOCKED_LESSONS[lesson.id] : undefined;
                  const stats = getLessonStats(progress, lesson);

                  return (
                    <button
                      key={lesson.id}
                      type="button"
                      onClick={() => {
                        if (lockedFeature) {
                          onLockedFeature?.(lockedFeature);
                          return;
                        }
                        openLesson(lesson.id);
                      }}
                      title={lockedFeature ? 'Недоступно в веб-демо' : undefined}
                      className={`flex flex-col gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-chrome)]/75 px-4 py-3 text-left shadow-[var(--shadow-card)] transition-all hover:border-[var(--border-hover)] hover:bg-paper-hover/70 ui-press ui-focus-ring ${
                        lockedFeature ? 'opacity-75' : ''
                      }`}
                    >
                      <div className="flex items-center justify-between gap-3">
                        <span className="text-[13px] font-semibold text-paper-ink">
                          {lesson.title}
                        </span>
                        <span className="flex shrink-0 items-center gap-2 text-[11px] text-paper-muted tabular-nums">
                          <span>{lesson.durationMin} мин</span>
                          <span>·</span>
                          {lockedFeature ? (
                            <span className="inline-flex items-center gap-1">
                              <Lock className="h-3 w-3" strokeWidth={1.8} />
                              <span>Только на ПК</span>
                            </span>
                          ) : stats.completed ? (
                            <span className="inline-flex items-center gap-1 font-medium text-[var(--badge-svg-fg)]">
                              <Check className="h-3.5 w-3.5" strokeWidth={2.2} />
                              <span>Пройдено</span>
                            </span>
                          ) : (
                            <span className="font-mono">
                              {stats.completedSteps}/{stats.totalSteps}
                            </span>
                          )}
                        </span>
                      </div>
                      <span className="text-[12px] text-paper-muted">
                        {lesson.summary}
                      </span>
                      {!lockedFeature && <ProgressBar percent={stats.percent} />}
                    </button>
                  );
                })}
              </div>
            </div>
          ) : null}
        </div>
      </div>

      <p className="text-center text-[11px] text-paper-muted">
        Прогресс обучения сохраняется автоматически · F1
      </p>
    </section>
  );
}
