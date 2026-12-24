import { useCallback, useEffect, useRef, useState } from 'react';
import { saveProjectDialog } from '../core/documentFile';
import { resolvePerformanceConfig } from '../core/performance';
import { clearSceneDraft, saveSceneDraft, useSettingsStore } from '../core/settings';
import { useEditorStore } from '../core/store';
import { useDocumentTabsStore } from '../core/documentTabs';
import type { Scene } from '../core/types';
import { useReviewStore } from '../education/reviewStore';
import { isTauri } from '../platform/io';

function scheduleIdle(fn: () => void, timeoutMs: number): () => void {
  const win = typeof window !== 'undefined'
    ? (window as Window & {
        requestIdleCallback?: (
          cb: () => void,
          opts?: { timeout?: number }
        ) => number;
        cancelIdleCallback?: (id: number) => void;
      })
    : undefined;

  if (win && typeof win.requestIdleCallback === 'function') {
    const id = win.requestIdleCallback(fn, { timeout: timeoutMs });
    return () => {
      win.cancelIdleCallback?.(id);
    };
  }
  const timer = window.setTimeout(fn, 50);
  return () => {
    window.clearTimeout(timer);
  };
}

export interface UseAutosaveGuardOptions {
  scene: Scene;
  isDirty: boolean;
  autosaveEnabled: boolean;
  autosaveIntervalSec: number;
  showNotice: (message: string) => void;
}

export function useAutosaveGuard({
  scene,
  isDirty,
  autosaveEnabled,
  autosaveIntervalSec,
  showNotice,
}: UseAutosaveGuardOptions) {
  const [isUnsavedOpen, setIsUnsavedOpen] = useState(false);
  const [isSavingBeforeAction, setIsSavingBeforeAction] = useState(false);
  const pendingActionRef = useRef<(() => void) | null>(null);
  const lastSavedSceneRef = useRef<Scene | null>(null);
  const isWritingRef = useRef(false);
  const pendingRescheduleRef = useRef(false);
  const cancelIdleRef = useRef<(() => void) | null>(null);

  const performanceMode = useSettingsStore((s) => s.settings.performanceMode);
  const autosaveDebounceMs = resolvePerformanceConfig(performanceMode).autosaveDebounceMs;
  const isReviewDirty = useReviewStore(
    (s) => s.isReviewDirty || s.batchItems.some((item) => Boolean(item.hasUnsavedChanges))
  );

  const runIdleSave = useCallback(() => {
    cancelIdleRef.current?.();
    cancelIdleRef.current = scheduleIdle(() => {
      cancelIdleRef.current = null;
      const st = useEditorStore.getState();
      if (!st.isDirty || st.scene.layers.length === 0) return;
      if (st.scene === lastSavedSceneRef.current) return;
      if (isWritingRef.current) {
        pendingRescheduleRef.current = true;
        return;
      }
      const targetScene = st.scene;
      isWritingRef.current = true;
      void saveSceneDraft(targetScene).then((savedAt) => {
        if (savedAt !== null) {
          lastSavedSceneRef.current = targetScene;
        }
      }).finally(() => {
        isWritingRef.current = false;
        if (pendingRescheduleRef.current) {
          pendingRescheduleRef.current = false;
          runIdleSave();
        }
      });
    }, 4000);
  }, []);

  useEffect(() => {
    return () => {
      cancelIdleRef.current?.();
      cancelIdleRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!autosaveEnabled) return;
    const intervalMs = Math.max(15, autosaveIntervalSec) * 1000;
    const timer = window.setInterval(() => {
      runIdleSave();
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [autosaveEnabled, autosaveIntervalSec, runIdleSave]);

  useEffect(() => {
    if (!autosaveEnabled || !isDirty || scene.layers.length === 0) return;
    const timer = window.setTimeout(() => {
      runIdleSave();
    }, autosaveDebounceMs);
    return () => window.clearTimeout(timer);
  }, [autosaveDebounceMs, autosaveEnabled, isDirty, runIdleSave, scene]);

  useEffect(() => {
    const flushDraft = () => {
      cancelIdleRef.current?.();
      cancelIdleRef.current = null;
      const currentAutosave = useSettingsStore.getState().settings.autosaveEnabled;
      if (!currentAutosave) return;
      const st = useEditorStore.getState();
      if (st.isDirty && st.scene.layers.length > 0 && st.scene !== lastSavedSceneRef.current) {
        if (isWritingRef.current) {
          pendingRescheduleRef.current = true;
          return;
        }
        const targetScene = st.scene;
        isWritingRef.current = true;
        void saveSceneDraft(targetScene)
          .then((savedAt) => {
            if (savedAt !== null) {
              lastSavedSceneRef.current = targetScene;
            }
          })
          .finally(() => {
            isWritingRef.current = false;
            if (pendingRescheduleRef.current) {
              pendingRescheduleRef.current = false;
              runIdleSave();
            }
          });
      }
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') flushDraft();
    };
    window.addEventListener('pagehide', flushDraft);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.removeEventListener('pagehide', flushDraft);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, []);

  const hasAnyDirtyTab = useDocumentTabsStore((s) =>
    s.tabs.some((tab) => (tab.id === s.activeTabId ? isDirty : tab.isDirty))
  );

  useEffect(() => {
    if (isTauri() || (!hasAnyDirtyTab && !isReviewDirty)) return;
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [hasAnyDirtyTab, isReviewDirty]);

  const guardUnsaved = useCallback((action: () => void) => {
    const state = useEditorStore.getState();
    const review = useReviewStore.getState();
    const hasUnsavedReview =
      review.isReviewDirty || review.batchItems.some((i) => Boolean(i.hasUnsavedChanges));
    if (!state.isDirty && !hasUnsavedReview) {
      action();
      return;
    }
    pendingActionRef.current = action;
    setIsUnsavedOpen(true);
  }, []);

  const resolveUnsaved = useCallback(
    async (choice: 'discard' | 'save') => {
      const action = pendingActionRef.current;
      if (choice === 'discard') {
        pendingActionRef.current = null;
        setIsUnsavedOpen(false);
        await clearSceneDraft().catch((err) => {
          console.warn('[Locus] Не удалось очистить черновик сцены', err);
        });
        action?.();
        return;
      }

      setIsSavingBeforeAction(true);
      try {
        const target = await saveProjectDialog();
        if (target === null) return;
        pendingActionRef.current = null;
        setIsUnsavedOpen(false);
        action?.();
      } catch (err) {
        showNotice(
          err instanceof Error ? err.message : 'Не удалось сохранить проект'
        );
      } finally {
        setIsSavingBeforeAction(false);
      }
    },
    [showNotice]
  );

  const cancelUnsaved = useCallback(() => {
    pendingActionRef.current = null;
    setIsUnsavedOpen(false);
  }, []);

  useEffect(() => {
    if (!isTauri()) return;
    let disposed = false;
    let unlisten: (() => void) | undefined;

    void (async () => {
      try {
        const { getCurrentWindow } = await import('@tauri-apps/api/window');
        const win = getCurrentWindow();
        const off = await win.onCloseRequested((event) => {
          const review = useReviewStore.getState();
          const hasUnsavedReview =
            review.isReviewDirty || review.batchItems.some((i) => Boolean(i.hasUnsavedChanges));
          const tabsStore = useDocumentTabsStore.getState();
          const dirtyTabId = tabsStore.getFirstDirtyTabId();
          if (!dirtyTabId && !hasUnsavedReview) return;
          event.preventDefault();
          if (dirtyTabId && dirtyTabId !== tabsStore.activeTabId) {
            tabsStore.switchTab(dirtyTabId);
          }
          pendingActionRef.current = () => {
            void win.destroy();
          };
          setIsUnsavedOpen(true);
        });
        if (disposed) {
          off();
        } else {
          unlisten = off;
        }
      } catch (err) {
        // В не-окружении Tauri подписка недоступна — логируем и оставляем стандартное закрытие.
        console.warn('[Locus] Не удалось подписаться на закрытие окна', err);
      }
    })();

    return () => {
      disposed = true;
      unlisten?.();
    };
  }, []);

  return {
    isUnsavedOpen,
    isSavingBeforeAction,
    guardUnsaved,
    resolveUnsaved,
    cancelUnsaved,
  };
}
