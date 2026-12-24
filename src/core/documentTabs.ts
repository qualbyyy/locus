import { create } from 'zustand';
import { getSceneArtboards } from './artboards';
import {
  resetHistoryPause,
  sanitizeWorkTelemetry,
  useEditorStore,
  withHistoryPaused,
} from './store';
import { createDefaultScene, type Scene, type WorkTelemetry } from './types';

export interface TabViewportCamera {
  zoom: number;
  centerX: number;
  centerY: number;
}

export interface DocumentTabSnapshot {
  scene: Scene;
  isDirty: boolean;
  currentFilePath: string | null;
  activeArtboardId: string;
  selectedIds: string[];
  zoomPercent: number;
  trimView: boolean;
  workTelemetry: WorkTelemetry;
  pastStates: Array<Partial<{ scene: Scene }>>;
  futureStates: Array<Partial<{ scene: Scene }>>;
  camera: TabViewportCamera | null;
}

export interface DocumentTabEntry {
  id: string;
  name: string;
  isDirty: boolean;
  currentFilePath: string | null;
  /** null для активной вкладки (живое состояние хранится в useEditorStore). */
  snapshot: DocumentTabSnapshot | null;
}

interface DocumentTabsState {
  tabs: DocumentTabEntry[];
  activeTabId: string;

  /**
   * Снимает снимок активной вкладки и переключается на tabId.
   * Возвращает сохранённую камеру целевой вкладки (или null, если её нужно вписать).
   */
  switchTab: (
    tabId: string,
    currentCamera?: TabViewportCamera | null
  ) => { switched: boolean; camera: TabViewportCamera | null };

  /**
   * Создаёт новую пустую вкладку и делает её активной.
   * Возвращает id новой вкладки.
   */
  openBlankTab: (currentCamera?: TabViewportCamera | null) => string;

  /**
   * Готовит слот под входящий документ (открытие файла, создание с главной, демо-сцена).
   * - Если filePath уже открыт в другой вкладке — переключается на неё и возвращает 'existing'.
   * - Если текущая единственная вкладка — нетронутый пустой холст — заменяет её ('replaced').
   * - Иначе сохраняет текущую вкладку и создаёт новую активную вкладку ('created').
   */
  prepareSlotForIncomingDocument: (
    filePath?: string | null,
    currentCamera?: TabViewportCamera | null
  ) => {
    outcome: 'existing' | 'replaced' | 'created';
    tabId: string;
    camera: TabViewportCamera | null;
  };

  /**
   * Закрывает вкладку без диалога (проверка несохранённых изменений — на вызывающей стороне).
   */
  closeTab: (
    tabId: string,
    currentCamera?: TabViewportCamera | null
  ) => {
    closed: boolean;
    closedLast: boolean;
    camera: TabViewportCamera | null;
  };

  /** Проверяет, есть ли несохранённые изменения в любой открытой вкладке. */
  hasAnyDirtyTab: () => boolean;

  /** Возвращает id первой вкладки с несохранёнными изменениями (или null). */
  getFirstDirtyTabId: () => string | null;

  /** Сбрасывает список вкладок к одной активной (для тестов). */
  resetTabsForTest: () => void;
}

let tabCounter = 1;

function nextTabId(): string {
  tabCounter += 1;
  return `doc_tab_${tabCounter}`;
}

function captureActiveSnapshot(camera: TabViewportCamera | null = null): DocumentTabSnapshot {
  const ed = useEditorStore.getState();
  const temp = useEditorStore.temporal.getState();
  return {
    scene: ed.scene,
    isDirty: ed.isDirty,
    currentFilePath: ed.currentFilePath,
    activeArtboardId: ed.activeArtboardId,
    selectedIds: [...ed.selectedIds],
    zoomPercent: ed.zoomPercent,
    trimView: ed.trimView,
    workTelemetry: sanitizeWorkTelemetry(ed.workTelemetry),
    pastStates: temp.pastStates.slice(),
    futureStates: temp.futureStates.slice(),
    camera,
  };
}

function restoreSnapshotIntoEditor(snapshot: DocumentTabSnapshot): void {
  withHistoryPaused(() => {
    useEditorStore.setState((state) => ({
      scene: snapshot.scene,
      documentSessionId: state.documentSessionId + 1,
      selectedIds: [...snapshot.selectedIds],
      selectedNode: null,
      selectedNodes: [],
      textSelection: null,
      editingGroupId: null,
      croppingImageId: null,
      cropAspectRatio: null,
      activeArtboardId:
        snapshot.activeArtboardId || getSceneArtboards(snapshot.scene)[0].id,
      zoomPercent: snapshot.zoomPercent,
      isDirty: snapshot.isDirty,
      currentFilePath: snapshot.currentFilePath,
      trimView: snapshot.trimView,
      livePreview: null,
      cameraFocusRequest: null,
      workTelemetry: sanitizeWorkTelemetry(snapshot.workTelemetry),
    }));
  });
  useEditorStore.temporal.setState({
    pastStates: snapshot.pastStates.slice(),
    futureStates: snapshot.futureStates.slice(),
  });
  resetHistoryPause();
}

function loadFreshSceneIntoEditor(scene: Scene): void {
  const firstArtboardId = getSceneArtboards(scene)[0].id;
  withHistoryPaused(() => {
    useEditorStore.setState((state) => ({
      scene,
      documentSessionId: state.documentSessionId + 1,
      selectedIds: [],
      selectedNode: null,
      selectedNodes: [],
      textSelection: null,
      editingGroupId: null,
      croppingImageId: null,
      cropAspectRatio: null,
      activeArtboardId: firstArtboardId,
      zoomPercent: 100,
      isDirty: false,
      currentFilePath: null,
      trimView: false,
      livePreview: null,
      cameraFocusRequest: null,
      workTelemetry: {
        activeSeconds: 0,
        commandCount: 0,
        importedExternalVector: false,
      },
    }));
  });
  useEditorStore.temporal.getState().clear();
  resetHistoryPause();
}

function isPristineActiveDocument(tabsCount: number): boolean {
  if (tabsCount !== 1) return false;
  const ed = useEditorStore.getState();
  const temp = useEditorStore.temporal.getState();
  return (
    !ed.isDirty &&
    !ed.currentFilePath &&
    ed.scene.layers.length === 0 &&
    temp.pastStates.length === 0
  );
}

function computeNextUntitledName(existingTabs: DocumentTabEntry[]): string {
  const names = new Set(existingTabs.map((t) => t.name.trim()));
  if (!names.has('Без названия')) return 'Без названия';
  for (let i = 2; i < 999; i += 1) {
    const candidate = `Без названия ${i}`;
    if (!names.has(candidate)) return candidate;
  }
  return `Без названия ${existingTabs.length + 1}`;
}

function normalizePath(path?: string | null): string | null {
  if (!path) return null;
  const trimmed = path.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function createInitialTab(): DocumentTabEntry {
  const ed = useEditorStore.getState();
  return {
    id: 'doc_tab_1',
    name: ed.scene.name || 'Без названия',
    isDirty: ed.isDirty,
    currentFilePath: ed.currentFilePath,
    snapshot: null,
  };
}

export const useDocumentTabsStore = create<DocumentTabsState>((set, get) => ({
  tabs: [createInitialTab()],
  activeTabId: 'doc_tab_1',

  switchTab: (tabId, currentCamera = null) => {
    const state = get();
    if (tabId === state.activeTabId) {
      return { switched: false, camera: null };
    }
    const target = state.tabs.find((t) => t.id === tabId);
    if (!target || !target.snapshot) {
      return { switched: false, camera: null };
    }

    const activeSnapshot = captureActiveSnapshot(currentCamera);
    const targetSnapshot = target.snapshot;

    restoreSnapshotIntoEditor(targetSnapshot);

    set({
      activeTabId: tabId,
      tabs: state.tabs.map((tab) => {
        if (tab.id === state.activeTabId) {
          return {
            ...tab,
            name: activeSnapshot.scene.name || tab.name,
            isDirty: activeSnapshot.isDirty,
            currentFilePath: activeSnapshot.currentFilePath,
            snapshot: activeSnapshot,
          };
        }
        if (tab.id === tabId) {
          return {
            ...tab,
            name: targetSnapshot.scene.name || tab.name,
            isDirty: targetSnapshot.isDirty,
            currentFilePath: targetSnapshot.currentFilePath,
            snapshot: null,
          };
        }
        return tab;
      }),
    });

    return { switched: true, camera: targetSnapshot.camera };
  },

  openBlankTab: (currentCamera = null) => {
    const state = get();
    const activeSnapshot = captureActiveSnapshot(currentCamera);
    const newId = nextTabId();
    const newName = computeNextUntitledName(state.tabs);
    const freshScene: Scene = {
      ...createDefaultScene(),
      name: newName,
    };

    loadFreshSceneIntoEditor(freshScene);

    const updatedTabs = state.tabs.map((tab) =>
      tab.id === state.activeTabId
        ? {
            ...tab,
            name: activeSnapshot.scene.name || tab.name,
            isDirty: activeSnapshot.isDirty,
            currentFilePath: activeSnapshot.currentFilePath,
            snapshot: activeSnapshot,
          }
        : tab
    );

    updatedTabs.push({
      id: newId,
      name: newName,
      isDirty: false,
      currentFilePath: null,
      snapshot: null,
    });

    set({
      tabs: updatedTabs,
      activeTabId: newId,
    });

    return newId;
  },

  prepareSlotForIncomingDocument: (filePath = null, currentCamera = null) => {
    const state = get();
    const normalized = normalizePath(filePath);

    if (normalized) {
      const existing = state.tabs.find((tab) => {
        const tabPath =
          tab.id === state.activeTabId
            ? useEditorStore.getState().currentFilePath
            : tab.currentFilePath;
        return tabPath === normalized;
      });
      if (existing) {
        if (existing.id !== state.activeTabId) {
          const res = get().switchTab(existing.id, currentCamera);
          return { outcome: 'existing', tabId: existing.id, camera: res.camera };
        }
        return { outcome: 'existing', tabId: existing.id, camera: null };
      }
    }

    if (isPristineActiveDocument(state.tabs.length)) {
      return {
        outcome: 'replaced',
        tabId: state.activeTabId,
        camera: null,
      };
    }

    const activeSnapshot = captureActiveSnapshot(currentCamera);
    const newId = nextTabId();
    const updatedTabs = state.tabs.map((tab) =>
      tab.id === state.activeTabId
        ? {
            ...tab,
            name: activeSnapshot.scene.name || tab.name,
            isDirty: activeSnapshot.isDirty,
            currentFilePath: activeSnapshot.currentFilePath,
            snapshot: activeSnapshot,
          }
        : tab
    );
    updatedTabs.push({
      id: newId,
      name: 'Без названия',
      isDirty: false,
      currentFilePath: normalized,
      snapshot: null,
    });

    set({
      tabs: updatedTabs,
      activeTabId: newId,
    });

    return { outcome: 'created', tabId: newId, camera: null };
  },

  closeTab: (tabId) => {
    const state = get();
    const idx = state.tabs.findIndex((t) => t.id === tabId);
    if (idx === -1) {
      return { closed: false, closedLast: false, camera: null };
    }

    // Закрытие неактивной вкладки — активная остаётся нетронутой
    if (tabId !== state.activeTabId) {
      set({
        tabs: state.tabs.filter((t) => t.id !== tabId),
      });
      return { closed: true, closedLast: false, camera: null };
    }

    // Закрытие последней оставшейся вкладки — создаём чистый документ
    if (state.tabs.length === 1) {
      const freshScene = createDefaultScene();
      loadFreshSceneIntoEditor(freshScene);
      const newId = nextTabId();
      set({
        tabs: [
          {
            id: newId,
            name: freshScene.name,
            isDirty: false,
            currentFilePath: null,
            snapshot: null,
          },
        ],
        activeTabId: newId,
      });
      return { closed: true, closedLast: true, camera: null };
    }

    // Закрытие активной вкладки при наличии других — переходим на соседнюю
    const nextIdx = idx > 0 ? idx - 1 : 1;
    const nextTab = state.tabs[nextIdx];
    const remaining = state.tabs.filter((t) => t.id !== tabId);

    if (nextTab.snapshot) {
      const targetSnapshot = nextTab.snapshot;
      restoreSnapshotIntoEditor(targetSnapshot);
      set({
        activeTabId: nextTab.id,
        tabs: remaining.map((t) =>
          t.id === nextTab.id
            ? {
                ...t,
                name: targetSnapshot.scene.name || t.name,
                isDirty: targetSnapshot.isDirty,
                currentFilePath: targetSnapshot.currentFilePath,
                snapshot: null,
              }
            : t
        ),
      });
      return { closed: true, closedLast: false, camera: targetSnapshot.camera };
    }

    set({
      activeTabId: nextTab.id,
      tabs: remaining,
    });
    return { closed: true, closedLast: false, camera: null };
  },

  hasAnyDirtyTab: () => {
    const { tabs, activeTabId } = get();
    const liveDirty = useEditorStore.getState().isDirty;
    return tabs.some((tab) =>
      tab.id === activeTabId ? liveDirty : tab.isDirty
    );
  },

  getFirstDirtyTabId: () => {
    const { tabs, activeTabId } = get();
    const liveDirty = useEditorStore.getState().isDirty;
    if (liveDirty) return activeTabId;
    const dirtyBg = tabs.find((tab) => tab.id !== activeTabId && tab.isDirty);
    return dirtyBg ? dirtyBg.id : null;
  },

  resetTabsForTest: () => {
    tabCounter = 1;
    set({
      tabs: [createInitialTab()],
      activeTabId: 'doc_tab_1',
    });
  },
}));

// Держим метаданные активной вкладки (имя, dirty, путь) синхронизированными с useEditorStore
useEditorStore.subscribe((ed) => {
  const { tabs, activeTabId } = useDocumentTabsStore.getState();
  const active = tabs.find((t) => t.id === activeTabId);
  if (!active) return;
  const nextName = ed.scene.name || 'Без названия';
  if (
    active.name === nextName &&
    active.isDirty === ed.isDirty &&
    active.currentFilePath === ed.currentFilePath
  ) {
    return;
  }
  useDocumentTabsStore.setState({
    tabs: tabs.map((t) =>
      t.id === activeTabId
        ? {
            ...t,
            name: nextName,
            isDirty: ed.isDirty,
            currentFilePath: ed.currentFilePath,
          }
        : t
    ),
  });
});
