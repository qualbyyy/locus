import { useCallback, useEffect, useMemo, useRef, type Dispatch, type RefObject, type SetStateAction } from 'react';
import { useSettingsStore } from '../core/settings';
import { useEditorStore } from '../core/store';
import type { Scene } from '../core/types';
import {
  loadReviewBatchFromFiles,
  saveReviewedSubmissionLocus,
  switchReviewBatchIndex,
} from '../education/reviewBatch';
import { useReviewStore } from '../education/reviewStore';
import { evaluateTask } from '../education/taskEvaluator';
import { useTaskStore } from '../education/taskStore';
import type { PaperCanvasHandle } from '../engine/PaperCanvas';
import { pickOpenFiles } from '../platform/io';
import { dismissTutorialWelcome } from '../tutorial/progress';
import { useTutorialStore } from '../tutorial/store';
import type { TutorialTargetId } from '../tutorial/targets';
import type { HomeSectionId } from '../ui/HomeScreen';
import type { LeftPanelTab } from './useAppModals';

export interface UseEducationActionsOptions {
  scene: Scene;
  canvasRef: RefObject<PaperCanvasHandle | null>;
  showNotice: (message: string) => void;
  guardUnsaved: (action: () => void) => void;
  isHomeOpen: boolean;
  homeSection: HomeSectionId;
  setIsHomeOpen: (open: boolean) => void;
  setHomeSection: (section: HomeSectionId) => void;
  setIsStartModalOpen: (open: boolean) => void;
  setPresentationMode: (open: boolean) => void;
  panelsCollapsed: boolean;
  setPanelsCollapsed: (collapsed: boolean) => void;
  showLayers: boolean;
  setShowLayers: (show: boolean) => void;
  leftPanelTab: LeftPanelTab;
  setLeftPanelTab: Dispatch<SetStateAction<LeftPanelTab>>;
}

export function useEducationActions({
  scene,
  canvasRef,
  showNotice,
  guardUnsaved,
  isHomeOpen,
  homeSection,
  setIsHomeOpen,
  setHomeSection,
  setIsStartModalOpen,
  setPresentationMode,
  panelsCollapsed,
  setPanelsCollapsed,
  showLayers,
  setShowLayers,
  leftPanelTab,
  setLeftPanelTab,
}: UseEducationActionsOptions) {
  const activeTask = useTaskStore((s) => s.activeTask);
  const isTaskPanelOpen = useTaskStore((s) => s.isPanelOpen);
  const manualCheckedIds = useTaskStore((s) => s.manualCheckedIds);
  const setTaskPanelOpen = useTaskStore((s) => s.setPanelOpen);
  const activeSubmission = useReviewStore((s) => s.activeSubmission);
  const activeBatchIndex = useReviewStore((s) => s.activeBatchIndex);
  const activePinId = useReviewStore((s) => s.activePinId);
  const reviewXrayWireframe = useReviewStore((s) =>
    Boolean(s.activeSubmission && s.xrayWireframe)
  );
  const isReviewPanelOpen = useReviewStore((s) => s.isPanelOpen);
  const reviewFocusKey =
    activeSubmission && isReviewPanelOpen
      ? `${activeBatchIndex}:${activeSubmission.submittedAt}:${activeSubmission.studentName}`
      : null;

  const reviewSwitchingRef = useRef(false);

  const activeTaskSummary = useMemo(() => {
    if (!activeTask) return null;
    const summary = evaluateTask(activeTask, scene, new Set(manualCheckedIds));
    return {
      title: activeTask.title,
      passed: summary.passedCount,
      total: summary.totalCount,
      isPanelOpen: isTaskPanelOpen,
    };
  }, [activeTask, isTaskPanelOpen, manualCheckedIds, scene]);

  useEffect(() => {
    if (activeTask && isTaskPanelOpen) {
      setLeftPanelTab('task');
    } else if (!activeTask) {
      setLeftPanelTab((prev) => (prev === 'task' ? 'layers' : prev));
    }
  }, [activeTask, isTaskPanelOpen, setLeftPanelTab]);

  useEffect(() => {
    if (reviewFocusKey) {
      setLeftPanelTab('review');
      setPanelsCollapsed(false);
      setShowLayers(true);
    } else {
      setLeftPanelTab((prev) => (prev === 'review' ? 'layers' : prev));
    }
  }, [reviewFocusKey, setLeftPanelTab, setPanelsCollapsed, setShowLayers]);

  useEffect(() => {
    if (activePinId && activeSubmission) {
      setLeftPanelTab('review');
      setPanelsCollapsed(false);
      setShowLayers(true);
    }
  }, [activePinId, activeSubmission, setLeftPanelTab, setPanelsCollapsed, setShowLayers]);

  const handleToggleTaskPanel = useCallback(() => {
    if (!activeTask) return;
    if (panelsCollapsed) setPanelsCollapsed(false);
    if (!showLayers) setShowLayers(true);
    if (leftPanelTab === 'task' && isTaskPanelOpen) {
      setTaskPanelOpen(false);
      setLeftPanelTab('layers');
    } else {
      setTaskPanelOpen(true);
      setLeftPanelTab('task');
    }
  }, [
    activeTask,
    isTaskPanelOpen,
    leftPanelTab,
    panelsCollapsed,
    setLeftPanelTab,
    setPanelsCollapsed,
    setShowLayers,
    setTaskPanelOpen,
    showLayers,
  ]);

  const openTutorial = useCallback(() => {
    const st = useSettingsStore.getState();
    if (!st.settings.tutorial.welcomeDismissed) {
      st.updateSettings({
        tutorial: dismissTutorialWelcome(st.settings.tutorial),
      });
    }
    useTutorialStore.getState().openAcademy();
    setHomeSection('tutorial');
    setIsHomeOpen(true);
  }, [setHomeSection, setIsHomeOpen]);

  const toggleTutorial = useCallback(() => {
    if (isHomeOpen && homeSection === 'tutorial') {
      useTutorialStore.getState().closeAcademy();
      setIsHomeOpen(false);
      return;
    }
    openTutorial();
  }, [homeSection, isHomeOpen, openTutorial, setIsHomeOpen]);

  const handleStartLiveTutorialStep = useCallback(
    (targetId: TutorialTargetId | null, stepId: string) => {
      setPresentationMode(false);
      setIsHomeOpen(false);
      useTutorialStore.getState().highlightTarget(targetId, stepId);
    },
    [setIsHomeOpen, setPresentationMode]
  );

  const handleSaveReviewCopy = useCallback(async () => {
    const sub = useReviewStore.getState().activeSubmission;
    if (!sub) return;
    try {
      const target = await saveReviewedSubmissionLocus(
        useEditorStore.getState().scene,
        sub,
        { saveAs: true }
      );
      if (target !== null) {
        showNotice(`Проверенная копия сохранена: ${target}`);
      }
    } catch (err) {
      showNotice(
        err instanceof Error ? err.message : 'Не удалось сохранить копию проверки'
      );
    }
  }, [showNotice]);

  const handleSwitchReviewBatch = useCallback(
    async (delta: -1 | 1) => {
      if (reviewSwitchingRef.current) return;
      const st = useReviewStore.getState();
      if (st.batchItems.length <= 1) return;
      const nextIdx = st.activeBatchIndex + delta;
      if (nextIdx < 0 || nextIdx >= st.batchItems.length) return;
      reviewSwitchingRef.current = true;
      try {
        const ok = await switchReviewBatchIndex(nextIdx);
        if (ok) {
          requestAnimationFrame(() => {
            canvasRef.current?.fitArtboard();
          });
          const nextState = useReviewStore.getState();
          const who = nextState.activeSubmission?.studentName;
          showNotice(
            who
              ? `Работа ${nextIdx + 1} из ${nextState.batchItems.length}: ${who}`
              : `Работа ${nextIdx + 1} из ${nextState.batchItems.length}`
          );
        }
      } catch (err) {
        showNotice(
          err instanceof Error ? err.message : 'Не удалось переключить работу'
        );
      } finally {
        reviewSwitchingRef.current = false;
      }
    },
    [canvasRef, showNotice]
  );

  const handleOpenReviewBatch = useCallback(() => {
    guardUnsaved(() => {
      void (async () => {
        try {
          const files = await pickOpenFiles({
            title: 'Выберите работы студентов (.locus)',
            filters: [{ name: 'Работы Locus', extensions: ['locus'] }],
          });
          if (files.length === 0) return;
          const { openedCount, skippedCount } = await loadReviewBatchFromFiles(files);
          if (openedCount === 0) {
            showNotice('Среди выбранных .locus файлов нет работ со сдачей студента');
            return;
          }
          setIsHomeOpen(false);
          setIsStartModalOpen(false);
          requestAnimationFrame(() => {
            canvasRef.current?.fitArtboard();
          });
          const skippedNote =
            skippedCount > 0 ? ` (пропущено без сдачи: ${skippedCount})` : '';
          showNotice(`Открыта стопка работ: ${openedCount}${skippedNote}`);
        } catch (err) {
          showNotice(
            err instanceof Error ? err.message : 'Не удалось открыть стопку работ'
          );
        }
      })();
    });
  }, [canvasRef, guardUnsaved, setIsHomeOpen, setIsStartModalOpen, showNotice]);

  const handleReworkSubmission = useCallback(() => {
    const sub = useReviewStore.getState().activeSubmission;
    if (!sub?.task) return;
    useReviewStore.getState().setReadOnly(false);
    const taskStore = useTaskStore.getState();
    taskStore.openTask(sub.task);
    useTaskStore.setState({
      manualCheckedIds: [...(sub.manualCheckedIds ?? [])],
      studentName: sub.studentName || '',
      studentGroup: sub.studentGroup || '',
    });
    setLeftPanelTab('task');
    setPanelsCollapsed(false);
    setShowLayers(true);
    showNotice('Режим доработки: правьте макет по замечаниям и сдайте заново');
  }, [setLeftPanelTab, setPanelsCollapsed, setShowLayers, showNotice]);

  return {
    activeTask,
    isTaskPanelOpen,
    setTaskPanelOpen,
    activeSubmission,
    reviewXrayWireframe,
    isReviewPanelOpen,
    activeTaskSummary,
    handleToggleTaskPanel,
    openTutorial,
    toggleTutorial,
    handleStartLiveTutorialStep,
    handleSaveReviewCopy,
    handleSwitchReviewBatch,
    handleOpenReviewBatch,
    handleReworkSubmission,
  };
}
