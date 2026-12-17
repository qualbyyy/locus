import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Check, Eye, X } from 'lucide-react';
import { useSettingsStore } from '../../core/settings';
import { formatShortcutCombo, getEffectiveShortcut } from '../../core/shortcuts';
import { isTauri } from '../../platform/io';
import { TUTORIAL_STEP_BY_ID } from '../../tutorial/content';
import { markLessonCompleted, markStepCompleted } from '../../tutorial/progress';
import { useTutorialStore } from '../../tutorial/store';
import {
  TUTORIAL_TARGETS,
  type TutorialTargetDefinition,
  type TutorialTargetId,
} from '../../tutorial/targets';
import { findTutorialStepContext } from './TutorialWorkspaceView';

interface SpotlightRect {
  top: number;
  left: number;
  width: number;
  height: number;
  fallbackUsed: boolean;
}

function isEditableElement(target: EventTarget | null): boolean {
  const candidates = [typeof document !== 'undefined' ? document.activeElement : null, target];
  for (const item of candidates) {
    if (!(item instanceof HTMLElement)) continue;
    const tag = item.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || item.isContentEditable) {
      return true;
    }
  }
  return false;
}

function resolveTargetRect(targetId: TutorialTargetId): SpotlightRect | null {
  const def = TUTORIAL_TARGETS[targetId];
  let el = document.querySelector(def.selector);
  let fallbackUsed = false;

  if (!el && def.panel === 'inspector') {
    el = document.querySelector(TUTORIAL_TARGETS['inspector.root'].selector);
    fallbackUsed = Boolean(el);
  }
  if (!el && targetId.startsWith('menu.')) {
    el = document.querySelector('[data-tour="menu.root"]');
    fallbackUsed = Boolean(el);
  }
  if (!el) return null;

  if (typeof el.scrollIntoView === 'function') {
    el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
  const rect = el.getBoundingClientRect();
  if (rect.width <= 0 && rect.height <= 0) return null;
  return {
    top: rect.top,
    left: rect.left,
    width: rect.width,
    height: rect.height,
    fallbackUsed,
  };
}

export function TutorialSpotlight({
  onEnsurePanel,
  onReturnToLesson,
  onLessonCompleted,
}: {
  onEnsurePanel: (panel: TutorialTargetDefinition['panel']) => void;
  onReturnToLesson?: () => void;
  onLessonCompleted?: (lessonTitle: string) => void;
}) {
  const highlight = useTutorialStore((state) => state.highlight);
  const clearHighlight = useTutorialStore((state) => state.clearHighlight);
  const highlightTarget = useTutorialStore((state) => state.highlightTarget);
  const openAcademy = useTutorialStore((state) => state.openAcademy);
  const customShortcuts = useSettingsStore((state) => state.settings.customShortcuts);
  const [rect, setRect] = useState<SpotlightRect | null>(null);

  const isWebDemo = !isTauri();
  const context = findTutorialStepContext(highlight?.stepId, isWebDemo);
  const step =
    context?.step ??
    (highlight?.stepId ? TUTORIAL_STEP_BY_ID[highlight.stepId] : undefined);

  const prevStep =
    context && context.stepIndex > 0 ? context.steps[context.stepIndex - 1] : null;
  const nextStep =
    context && context.stepIndex + 1 < context.steps.length
      ? context.steps[context.stepIndex + 1]
      : null;

  const onEnsurePanelRef = useRef(onEnsurePanel);
  onEnsurePanelRef.current = onEnsurePanel;

  useEffect(() => {
    if (!highlight || !highlight.targetId) {
      setRect(null);
      return;
    }

    const targetId = highlight.targetId;
    const def = TUTORIAL_TARGETS[targetId];
    onEnsurePanelRef.current(def.panel);

    const measure = () => {
      setRect(resolveTargetRect(targetId));
    };

    const raf = window.requestAnimationFrame(measure);
    // Re-measure after panel expand transitions settle
    const settleTimer = window.setTimeout(measure, 220);
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, true);

    return () => {
      window.cancelAnimationFrame(raf);
      window.clearTimeout(settleTimer);
      window.removeEventListener('resize', measure);
      window.removeEventListener('scroll', measure, true);
    };
  }, [highlight]);

  const handleGoPrev = () => {
    if (!prevStep) return;
    highlightTarget(prevStep.target ?? null, prevStep.id);
  };

  const handleGoNext = () => {
    if (!nextStep) return;
    if (step) {
      const curProgress = useSettingsStore.getState().settings.tutorial;
      useSettingsStore.getState().updateSettings({
        tutorial: markStepCompleted(curProgress, step.id),
      });
    }
    highlightTarget(nextStep.target ?? null, nextStep.id);
  };

  const handleFinish = () => {
    const curProgress = useSettingsStore.getState().settings.tutorial;
    const nextProgress = context?.lesson
      ? markLessonCompleted(curProgress, context.lesson)
      : step
        ? markStepCompleted(curProgress, step.id)
        : curProgress;
    if (nextProgress !== curProgress) {
      useSettingsStore.getState().updateSettings({ tutorial: nextProgress });
    }
    clearHighlight();
    if (context?.lesson) {
      onLessonCompleted?.(context.lesson.title);
    }
  };

  const navRef = useRef({ handleGoNext, handleGoPrev, nextStep, prevStep, clearHighlight });
  navRef.current = { handleGoNext, handleGoPrev, nextStep, prevStep, clearHighlight };

  useEffect(() => {
    if (!highlight) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        navRef.current.clearHighlight();
        return;
      }
      if (isEditableElement(event.target)) return;
      if (event.key === 'ArrowRight' && navRef.current.nextStep) {
        event.preventDefault();
        event.stopPropagation();
        navRef.current.handleGoNext();
      } else if (event.key === 'ArrowLeft' && navRef.current.prevStep) {
        event.preventDefault();
        event.stopPropagation();
        navRef.current.handleGoPrev();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [highlight]);

  if (!highlight) return null;

  const combo = step?.shortcutActionId
    ? formatShortcutCombo(
        getEffectiveShortcut(step.shortcutActionId, customShortcuts)
      )
    : null;

  const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
  const cardWidth = Math.min(344, Math.max(260, vw - 32));
  const isLargeTarget = rect ? rect.height > vh * 0.55 : false;
  const useBottomDock = !rect || isLargeTarget;

  const cardLeft = useBottomDock
    ? Math.max(16, Math.round((vw - cardWidth) / 2))
    : Math.max(16, Math.min(vw - cardWidth - 16, Math.round(rect.left)));
  const placeAbove =
    !useBottomDock && rect
      ? rect.top + rect.height + 210 > vh && rect.top > 210
      : false;
  const cardTop =
    !useBottomDock && rect
      ? placeAbove
        ? Math.max(16, Math.round(rect.top - 196))
        : Math.min(vh - 220, Math.round(rect.top + rect.height + 12))
      : undefined;

  return (
    <div
      data-testid="tutorial-spotlight"
      className="pointer-events-none fixed inset-0 z-[70]"
    >
      {rect && highlight.targetId && (
        <div
          aria-hidden="true"
          style={{
            top: Math.max(0, rect.top - 4),
            left: Math.max(0, rect.left - 4),
            width: rect.width + 8,
            height: rect.height + 8,
            boxShadow: 'var(--spotlight-ring-glow)',
          }}
          className="pointer-events-none fixed rounded-xl border-2 border-[var(--canvas-selection)] bg-[var(--canvas-selection)]/10 transition-[top,left,width,height,opacity] duration-150"
        />
      )}

      <div
        role="dialog"
        aria-label="Живая демонстрация обучения"
        style={{
          left: cardLeft,
          width: cardWidth,
          ...(useBottomDock ? { bottom: 28 } : { top: cardTop }),
        }}
        className="animate-rise pointer-events-auto fixed z-[71] rounded-2xl border border-[var(--border-hover)] bg-paper-panel p-4 ui-surface-shadow"
      >
        {/* Top metadata row */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <span className="truncate text-[11px] font-medium text-paper-muted">
              {context?.lesson.title ?? 'Живая демонстрация'}
            </span>
            {context && (
              <span className="shrink-0 rounded-md border border-[var(--border-subtle)] bg-ui-control px-1.5 py-0.5 font-mono text-[10px] font-semibold text-paper-ink tabular-nums">
                Шаг {context.stepIndex + 1} из {context.steps.length}
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={clearHighlight}
            title="Закрыть подсказку (Esc)"
            aria-label="Закрыть подсказку"
            className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg text-paper-muted transition-colors hover:bg-paper-hover hover:text-paper-ink ui-focus-ring"
          >
            <X className="h-3.5 w-3.5" strokeWidth={1.85} />
          </button>
        </div>

        {/* Step progress bar */}
        {context && context.steps.length > 1 && (
          <div className="mt-2 h-1 w-full overflow-hidden rounded-full bg-[var(--bg-seg-track)]">
            <div
              className="h-full rounded-full bg-[var(--canvas-selection)] transition-[width] duration-200"
              style={{
                width: `${Math.round(((context.stepIndex + 1) / context.steps.length) * 100)}%`,
              }}
            />
          </div>
        )}

        {/* Step Title & Shortcut */}
        <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
          <Eye className="h-3.5 w-3.5 shrink-0 text-[var(--canvas-selection)]" strokeWidth={1.85} />
          <span className="text-[13px] font-semibold text-paper-ink">
            {step?.title ?? 'Элемент интерфейса'}
          </span>
          {combo && (
            <kbd className="rounded-md border border-[var(--border-subtle)] bg-ui-control px-1.5 py-0.5 font-mono text-[10px] text-paper-muted">
              {combo}
            </kbd>
          )}
        </div>

        {/* Step Description */}
        {step?.body && (
          <p className="mt-1.5 text-[12px] leading-relaxed text-paper-muted">
            {step.body}
          </p>
        )}

        {step?.tip && (
          <p className="mt-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-chrome)]/80 px-2.5 py-1.5 text-[11px] leading-relaxed text-paper-ink">
            {step.tip}
          </p>
        )}

        {rect?.fallbackUsed && (
          <p className="mt-2 text-[11px] text-[var(--canvas-selection)]">
            Выделите подходящий слой на холсте, чтобы увидеть этот раздел инспектора.
          </p>
        )}

        {/* Controls */}
        <div className="mt-3.5 flex items-center justify-between gap-2 border-t border-[var(--border-subtle)] pt-3">
          <div className="flex items-center gap-1.5">
            {context && (
              <button
                type="button"
                disabled={!prevStep}
                onClick={handleGoPrev}
                aria-label="Предыдущий шаг"
                title="Предыдущий шаг (←)"
                className="flex h-7 w-7 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-ui-control text-paper-ink shadow-[var(--shadow-btn)] transition-colors hover:bg-paper-hover disabled:opacity-40 disabled:hover:bg-ui-control ui-focus-ring"
              >
                <ArrowLeft className="h-3.5 w-3.5" strokeWidth={1.85} />
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                if (onReturnToLesson) {
                  onReturnToLesson();
                } else {
                  openAcademy();
                }
              }}
              className="h-7 rounded-lg border border-[var(--border-subtle)] bg-ui-control px-2.5 text-[11.5px] font-medium text-paper-ink shadow-[var(--shadow-btn)] transition-colors hover:bg-paper-hover ui-focus-ring"
            >
              К уроку
            </button>
          </div>

          {nextStep ? (
            <button
              type="button"
              onClick={handleGoNext}
              className="ui-cta ui-focus-ring flex h-7 items-center gap-1 rounded-lg px-3 text-[11.5px] font-semibold"
            >
              <span>Далее</span>
              <ArrowRight className="h-3.5 w-3.5" strokeWidth={2} />
            </button>
          ) : (
            <button
              type="button"
              onClick={handleFinish}
              className="ui-cta ui-focus-ring flex h-7 items-center gap-1 rounded-lg px-3 text-[11.5px] font-semibold"
            >
              <Check className="h-3.5 w-3.5" strokeWidth={2.2} />
              <span>Готово</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
