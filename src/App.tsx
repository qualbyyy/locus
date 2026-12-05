import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { BookOpen, X } from 'lucide-react';
import { useAutosaveGuard } from './app/useAutosaveGuard';
import { resetLaunchFileCacheForTest, useFileHandlers } from './app/useFileHandlers';
import { useGlobalShortcuts } from './app/useGlobalShortcuts';
import { useMenuModel } from './app/useMenuModel';
import { copySelectedLayers, hasCopiedLayers, pasteLayers } from './core/clipboard';
import {
  buildContextMenuModel,
  runTextContextAction,
  type ContextMenuActionId,
  type ContextMenuArea,
} from './core/contextMenu';
import {
  addArtboard,
  alignLayers,
  applyTextPathArc,
  attachTextToPath,
  booleanLayers,
  clearGuides,
  combineCompoundPathLayers,
  convertTextLayersToOutlines,
  createCircleTextPreset,
  createClipMaskFromSelection,
  createInstance,
  createTextOnPathFromShape,
  deleteArtboard,
  deleteLayers,
  deselectAllLayers,
  detachTextFromPath,
  duplicateArtboard,
  duplicateLayers,
  expandLayerAppearance,
  flipLayers,
  groupLayers,
  loadScene,
  offsetPathLayers,
  outlineStrokeLayers,
  redoCommand,
  releaseClipMask,
  reorderLayer,
  resetDocument,
  runCommandBatch,
  selectAllLayers,
  setClipMask,
  simplifyPathLayers,
  smoothLayers,
  splitCompoundPathLayers,
  splitTextLayers,
  traceImageLayer,
  transformTextCase,
  type TextSplitMode,
  undoCommand,
  ungroupLayers,
  updateArtboard,
  updateArtboardById,
  updateLayerEffects,
  updateLayers,
  wobbleLayers,
} from './core/commands';
import { findLayerById, flattenLayers, getParentGroupId } from './core/layerTree';
import { tidyUpLayers } from './core/smartSelection';
import { getUnitLabel, pxToUnit } from './core/units';
import {
  isAiDisabled,
  isClassroomModeActive,
  useRuntimePolicyStore,
} from './core/runtimePolicy';
import {
  useSettingsStore,
  type PanelArrangement,
  type ToolbarPosition,
} from './core/settings';
import { useCanRedo, useCanUndo, useEditorStore } from './core/store';
import type { Artboard, DocumentUnit, PrintSettings, Scene } from './core/types';
import type { BooleanOp } from './engine/booleans';
import type { ImageTraceOptions } from './engine/imageTrace';
import { isCanvasZoomWheel } from './engine/zoom';
import { PaperCanvas, type PaperCanvasHandle } from './engine/PaperCanvas';
import { AiTaskIndicator } from './ui/AiTaskIndicator';
import { CommandBar } from './ui/CommandBar';
import { ContextMenu } from './ui/ContextMenu';
import { isVectorEffectKind, type EffectTarget } from './ui/inspector/EffectControls';
import { EffectModal } from './ui/inspector/EffectModal';
import { Inspector } from './ui/Inspector';
import { LayersPanel } from './ui/LayersPanel';
import { PreflightModal } from './ui/PreflightModal';
import { PrintExportModal } from './ui/PrintExportModal';
import { RasterExportModal } from './ui/RasterExportModal';
import { SettingsModal, type SettingsTabId } from './ui/SettingsModal';
import { StartModal } from './ui/StartModal';
import { Toolbar } from './ui/Toolbar';
import { TopBar } from './ui/TopBar';
import { UnsavedChangesModal } from './ui/UnsavedChangesModal';
import { TaskBuilderModal } from './ui/education/TaskBuilderModal';
import { TaskPanel } from './ui/education/TaskPanel';
import { evaluateTask } from './education/taskEvaluator';
import { useEducationLibraryStore } from './education/libraryStore';
import { activateLoadedTask, useTaskStore } from './education/taskStore';
import type { LocusTask } from './education/taskTypes';
import { TutorialModal } from './ui/tutorial/TutorialModal';
import { TutorialSpotlight } from './ui/tutorial/TutorialSpotlight';
import { dismissTutorialWelcome } from './tutorial/progress';
import { useTutorialStore } from './tutorial/store';

export { resetLaunchFileCacheForTest };

function findEditableElement(target: EventTarget | null): HTMLElement | null {
  if (!(target instanceof HTMLElement)) return null;
  const element = target.closest(
    'input, textarea, select, [contenteditable="true"], [contenteditable=""]'
  );
  return element instanceof HTMLElement ? element : null;
}

export function App() {
  const scene = useEditorStore((s) => s.scene);
  const selectedIds = useEditorStore((s) => s.selectedIds);
  const selectedNode = useEditorStore((s) => s.selectedNode);
  const activeTool = useEditorStore((s) => s.activeTool);
  const smartShapeOptions = useEditorStore((s) => s.smartShapeOptions);
  const textToolMode = useEditorStore((s) => s.textToolMode);
  const knifeToolMode = useEditorStore((s) => s.knifeToolMode);
  const pencilSmoothness = useEditorStore((s) => s.pencilSmoothness);
  const zoomPercent = useEditorStore((s) => s.zoomPercent);
  const isDirty = useEditorStore((s) => s.isDirty);
  const activeArtboardId = useEditorStore((s) => s.activeArtboardId);
  const editingGroupId = useEditorStore((s) => s.editingGroupId);
  const isAcademyOpen = useTutorialStore((state) => state.isAcademyOpen);

  const setSelectedIds = useEditorStore((s) => s.setSelectedIds);
  const setSelectedNode = useEditorStore((s) => s.setSelectedNode);
  const setActiveTool = useEditorStore((s) => s.setActiveTool);
  const setSmartShapeOptions = useEditorStore((s) => s.setSmartShapeOptions);
  const setTextToolMode = useEditorStore((s) => s.setTextToolMode);
  const setKnifeToolMode = useEditorStore((s) => s.setKnifeToolMode);
  const setPencilSmoothness = useEditorStore((s) => s.setPencilSmoothness);
  const setZoomPercent = useEditorStore((s) => s.setZoomPercent);
  const setActiveArtboardId = useEditorStore((s) => s.setActiveArtboardId);
  const setEditingGroupId = useEditorStore((s) => s.setEditingGroupId);

  const canUndo = useCanUndo();
  const canRedo = useCanRedo();

  const settings = useSettingsStore((s) => s.settings);
  const updateSettings = useSettingsStore((s) => s.updateSettings);
  const runtimePolicy = useRuntimePolicyStore((s) => s.policy);
  const aiDisabled = isAiDisabled(runtimePolicy, settings.hideAi);
  const classroomMode = isClassroomModeActive(runtimePolicy);

  const activeTask = useTaskStore((s) => s.activeTask);
  const isTaskPanelOpen = useTaskStore((s) => s.isPanelOpen);
  const manualCheckedIds = useTaskStore((s) => s.manualCheckedIds);
  const setTaskPanelOpen = useTaskStore((s) => s.setPanelOpen);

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

  const [isStartModalOpen, setIsStartModalOpen] = useState(true);
  const [startModalInitialTab, setStartModalInitialTab] =
    useState<'digital' | 'print' | 'practicum' | 'demo'>('digital');
  const [editingTaskForBuilder, setEditingTaskForBuilder] = useState<LocusTask | null>(null);
  const [isSettingsModalOpen, setIsSettingsModalOpen] = useState(false);
  const [settingsInitialTab, setSettingsInitialTab] =
    useState<SettingsTabId | null>(null);
  const [isCommandBarOpen, setIsCommandBarOpen] = useState(false);
  const [preflightTrigger, setPreflightTrigger] = useState(0);
  const [rasterExportOpen, setRasterExportOpen] = useState(false);
  const [printExportOpen, setPrintExportOpen] = useState(false);
  const [preflightOpen, setPreflightOpen] = useState(false);
  const [taskBuilderOpen, setTaskBuilderOpen] = useState(false);
  const [rasterExportFormat, setRasterExportFormat] = useState<'png' | 'jpg'>('png');
  const [rasterExportScope, setRasterExportScope] =
    useState<'artboard' | 'selection'>('artboard');
  const [focusedEffect, setFocusedEffect] = useState<EffectTarget | null>(null);
  const [effectModalTarget, setEffectModalTarget] = useState<EffectTarget | null>(null);
  const [showToolbar, setShowToolbar] = useState(true);
  const [showLayers, setShowLayers] = useState(true);
  const [showInspector, setShowInspector] = useState(true);
  const [panelsCollapsed, setPanelsCollapsed] = useState(false);
  const [leftPanelTab, setLeftPanelTab] = useState<'layers' | 'assets' | 'task'>('layers');
  const [outlineMode, setOutlineMode] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [showTutorialHint, setShowTutorialHint] = useState(false);
  const [contextMenu, setContextMenu] = useState<{
    x: number;
    y: number;
    area: ContextMenuArea;
    layerIds: string[];
    editableElement: HTMLElement | null;
  } | null>(null);

  const [toolbarDrag, setToolbarDrag] = useState<{
    dx: number;
    dy: number;
    snapTarget: ToolbarPosition;
  } | null>(null);

  const [panelDrag, setPanelDrag] = useState<{
    panel: 'layers' | 'inspector';
    dx: number;
    dy: number;
    targetArrangement: PanelArrangement;
  } | null>(null);

  const [panelResizePreview, setPanelResizePreview] = useState<{
    panel: 'layers' | 'inspector';
    width: number;
  } | null>(null);

  const toolbarWrapRef = useRef<HTMLDivElement | null>(null);

  const canvasRef = useRef<PaperCanvasHandle | null>(null);
  const noticeTimerRef = useRef<number | null>(null);

  const openSettingsTab = useCallback((tab: SettingsTabId | null = null) => {
    setSettingsInitialTab(tab);
    setIsSettingsModalOpen(true);
  }, []);

  const toggleSettingsModal = useCallback(() => {
    setSettingsInitialTab(null);
    setIsSettingsModalOpen((open) => !open);
  }, []);

  const toggleWorkspaceLayout = useCallback(() => {
    const next = settings.workspaceLayout === 'dock' ? 'island' : 'dock';
    updateSettings({ workspaceLayout: next });
  }, [settings.workspaceLayout, updateSettings]);

  const togglePanelsCollapse = useCallback(() => {
    setPanelsCollapsed((prev) => !prev);
  }, []);

  useEffect(() => {
    if (activeTask && isTaskPanelOpen) {
      setLeftPanelTab('task');
    } else if (!activeTask) {
      setLeftPanelTab('layers');
    }
  }, [activeTask, isTaskPanelOpen]);

  const activeArtboardSummary = useMemo(() => {
    const ab =
      scene.artboards?.find((item) => item.id === activeArtboardId) ??
      scene.artboards?.[0];
    const wPx = ab ? ab.width : scene.width;
    const hPx = ab ? ab.height : scene.height;
    const name = ab ? ab.name : 'Артборд';
    const unit = scene.unit ?? 'px';
    const fmt = (px: number) => {
      const val = pxToUnit(px, unit, scene.dpi);
      return unit === 'px' ? String(Math.round(val)) : String(Number(val.toFixed(1)));
    };
    return `${name} · ${fmt(wPx)} × ${fmt(hPx)} ${getUnitLabel(unit)}`;
  }, [activeArtboardId, scene.artboards, scene.dpi, scene.height, scene.unit, scene.width]);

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
  }, [activeTask, isTaskPanelOpen, leftPanelTab, panelsCollapsed, setTaskPanelOpen, showLayers]);

  const openTutorial = useCallback(() => {
    setIsStartModalOpen(false);
    setIsSettingsModalOpen(false);
    setSettingsInitialTab(null);
    setShowTutorialHint(false);
    const st = useSettingsStore.getState();
    if (!st.settings.tutorial.welcomeDismissed) {
      st.updateSettings({
        tutorial: dismissTutorialWelcome(st.settings.tutorial),
      });
    }
    useTutorialStore.getState().openAcademy();
  }, []);

  useEffect(() => {
    void useSettingsStore.getState().loadSettings();
    void useRuntimePolicyStore.getState().loadRuntimePolicy();
    void useEducationLibraryStore.getState().loadLibrary();
  }, []);

  useEffect(() => {
    if (aiDisabled) {
      setIsCommandBarOpen(false);
    }
  }, [aiDisabled]);

  const showNotice = useCallback((message: string) => {
    setNotice(message);
    if (noticeTimerRef.current !== null) {
      window.clearTimeout(noticeTimerRef.current);
    }
    noticeTimerRef.current = window.setTimeout(() => {
      setNotice(null);
      noticeTimerRef.current = null;
    }, 3200);
  }, []);

  useEffect(() => {
    return () => {
      if (noticeTimerRef.current !== null) {
        window.clearTimeout(noticeTimerRef.current);
      }
    };
  }, []);

  const openRasterExport = useCallback(
    (format: 'png' | 'jpg', scope: 'artboard' | 'selection' = 'artboard') => {
      setRasterExportScope(scope);
      setRasterExportFormat(format);
      setRasterExportOpen(true);
    },
    []
  );

  const openPrintExport = useCallback(() => {
    setContextMenu(null);
    setPrintExportOpen(true);
  }, []);

  const handleFitArtboard = useCallback(() => {
    canvasRef.current?.fitArtboard();
  }, []);

  const openCommandBar = useCallback(() => {
    setContextMenu(null);
    if (aiDisabled) return;
    setIsCommandBarOpen(true);
  }, [aiDisabled]);

  const closeCommandBar = useCallback(() => {
    setIsCommandBarOpen(false);
  }, []);

  const handleRunPreflight = useCallback(() => {
    setContextMenu(null);
    setPreflightOpen(true);
  }, []);

  const {
    isUnsavedOpen,
    isSavingBeforeAction,
    guardUnsaved,
    resolveUnsaved,
    cancelUnsaved,
  } = useAutosaveGuard({
    scene,
    isDirty,
    autosaveEnabled: settings.autosaveEnabled,
    autosaveIntervalSec: settings.autosaveIntervalSec,
    showNotice,
  });

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Tab' || e.ctrlKey || e.metaKey || e.altKey) return;
      if (findEditableElement(e.target) || findEditableElement(document.activeElement)) return;
      if (
        isStartModalOpen ||
        isSettingsModalOpen ||
        isAcademyOpen ||
        isCommandBarOpen ||
        rasterExportOpen ||
        printExportOpen ||
        preflightOpen ||
        taskBuilderOpen ||
        isUnsavedOpen ||
        effectModalTarget
      ) {
        return;
      }
      e.preventDefault();
      setPanelsCollapsed((prev) => !prev);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    effectModalTarget,
    isAcademyOpen,
    isCommandBarOpen,
    isSettingsModalOpen,
    isStartModalOpen,
    isUnsavedOpen,
    preflightOpen,
    printExportOpen,
    rasterExportOpen,
    taskBuilderOpen,
  ]);

  const {
    isFileDragHover,
    requestOpenProject,
    requestNewProject,
    handleSaveProject,
    handleCopySvg,
    handleExportSelectionSvg,
    handleExportSelectionRaster,
    handleImportBackgroundImage,
    handlePlaceImage,
    handleImportSvg,
    handleReplaceImage,
    handleExportDocument,
    handleQuickExportPng,
    handleUploadFont,
    handleExportArtboard,
    handleDragOver,
    handleDragLeave,
    handleDrop,
  } = useFileHandlers({
    canvasRef,
    guardUnsaved,
    showNotice,
    setIsStartModalOpen,
    setActiveTool,
    setSelectedIds,
    setActiveArtboardId,
    openRasterExport,
  });

  const handleConvertToOutlines = useCallback(
    async (ids: string[]) => {
      if (ids.length === 0) return;
      try {
        const created = await convertTextLayersToOutlines(ids);
        if (created.length === 0) {
          showNotice('Выберите разблокированный текстовый слой');
        }
      } catch (err) {
        showNotice(
          err instanceof Error
            ? err.message
            : 'Не удалось перевести текст в кривые'
        );
      }
    },
    [showNotice]
  );

  const handleGroupLayers = useCallback(
    (ids: string[]) => {
      const group = groupLayers(ids);
      if (!group) {
        showNotice('Выберите хотя бы один незаблокированный слой');
      }
    },
    [showNotice]
  );

  const handleUngroupLayers = useCallback(
    (ids: string[]) => {
      const released = ungroupLayers(ids);
      if (released.length === 0) {
        showNotice('Среди выделенных слоёв нет групп');
      }
    },
    [showNotice]
  );

  const handleSplitCompound = useCallback(
    (ids: string[]) => {
      if (ids.length === 0) return;
      const parts = splitCompoundPathLayers(ids);
      if (parts.length === 0) {
        showNotice('Контур уже состоит из одной части');
      }
    },
    [showNotice]
  );

  const handleCombineCompound = useCallback(
    (ids: string[]) => {
      if (ids.length < 2) return;
      const combined = combineCompoundPathLayers(ids);
      if (!combined) {
        showNotice('Выберите 2+ разблокированных векторных слоя');
      }
    },
    [showNotice]
  );

  const handleOffsetLayers = useCallback(
    (ids: string[], distance: number, copyBehind: boolean) => {
      const result = offsetPathLayers(ids, distance, { copyBehind });
      if (result.length === 0) {
        showNotice('Не удалось построить параллельный контур');
      }
    },
    [showNotice]
  );

  const handleOutlineStroke = useCallback(
    (ids: string[]) => {
      const result = outlineStrokeLayers(ids);
      if (result.length === 0) {
        showNotice('У выделенного слоя нет видимой обводки');
      }
    },
    [showNotice]
  );

  useEffect(() => {
    const preventWebviewZoom = (event: WheelEvent) => {
      if (
        isCanvasZoomWheel(event) &&
        !(event.target instanceof HTMLCanvasElement)
      ) {
        event.preventDefault();
      }
    };
    const preventGesture = (event: Event) => {
      event.preventDefault();
    };

    window.addEventListener('wheel', preventWebviewZoom, { passive: false });
    window.addEventListener('gesturestart', preventGesture);
    return () => {
      window.removeEventListener('wheel', preventWebviewZoom);
      window.removeEventListener('gesturestart', preventGesture);
    };
  }, []);

  const handleToggleGrid = useCallback(() => {
    const next = !useSettingsStore.getState().settings.showGrid;
    updateSettings({ showGrid: next });
    showNotice(next ? 'Сетка включена' : 'Сетка скрыта');
  }, [showNotice, updateSettings]);

  const handleToggleRulers = useCallback(() => {
    const next = !useSettingsStore.getState().settings.showRulers;
    updateSettings({ showRulers: next });
    showNotice(next ? 'Линейки включены' : 'Линейки скрыты');
  }, [showNotice, updateSettings]);

  const handleToggleGuides = useCallback(() => {
    const next = !useSettingsStore.getState().settings.showGuides;
    updateSettings({ showGuides: next });
    showNotice(next ? 'Направляющие показаны' : 'Направляющие скрыты');
  }, [showNotice, updateSettings]);

  const handleTogglePrintMarks = useCallback(() => {
    const next = !useSettingsStore.getState().settings.showPrintMarks;
    updateSettings({ showPrintMarks: next });
    showNotice(next ? 'Разметка печати показана' : 'Разметка печати скрыта');
  }, [showNotice, updateSettings]);

  const handleToggleSnapToGuides = useCallback(() => {
    const next = !useSettingsStore.getState().settings.snapToGuides;
    updateSettings({ snapToGuides: next });
    showNotice(next ? 'Привязка к направляющим включена' : 'Привязка к направляющим выключена');
  }, [showNotice, updateSettings]);

  const handleClearGuides = useCallback(() => {
    clearGuides();
    showNotice('Направляющие очищены');
  }, [showNotice]);

  const handleToggleSnap = useCallback(() => {
    const cur = useSettingsStore.getState().settings;
    const isAnyEnabled =
      cur.snapToGrid || cur.snapToObjects || cur.snapToArtboard || cur.snapToGuides;
    if (isAnyEnabled) {
      updateSettings({
        snapToGrid: false,
        snapToObjects: false,
        snapToArtboard: false,
        snapToGuides: false,
      });
      showNotice('Привязка выключена');
    } else {
      updateSettings({
        snapToObjects: true,
        snapToArtboard: true,
        snapToGuides: true,
      });
      showNotice('Привязка включена');
    }
  }, [showNotice, updateSettings]);

  const handleRestoreDraft = useCallback(
    (draftScene: Scene) => {
      loadScene(draftScene);
      useEditorStore.getState().setDirty(true);
      setIsStartModalOpen(false);
      setIsSettingsModalOpen(false);
      requestAnimationFrame(() => {
        canvasRef.current?.fitArtboard();
      });
      showNotice('Черновик восстановлен');
    },
    [showNotice]
  );

  const handleToggleLock = useCallback(() => {
    const st = useEditorStore.getState();
    if (st.selectedIds.length === 0) return;
    const idSet = new Set(st.selectedIds);
    const selected = flattenLayers(st.scene.layers).filter((l) => idSet.has(l.id));
    if (selected.length === 0) return;
    const shouldLock = selected.some((l) => !l.locked);
    updateLayers(
      selected.map((l) => l.id),
      { locked: shouldLock }
    );
  }, []);

  const handleCreateDocument = (opts: {
    name: string;
    width: number;
    height: number;
    dpi: number;
    background: string;
    unit?: DocumentUnit;
    print?: PrintSettings;
  }) => {
    useTaskStore.getState().closeTask();
    resetDocument(opts);
    const showWelcomeHintOnce = () => {
      const st = useSettingsStore.getState();
      if (st.settings.tutorial.welcomeDismissed) return;
      st.updateSettings({
        tutorial: dismissTutorialWelcome(st.settings.tutorial),
      });
      setShowTutorialHint(true);
    };
    if (useSettingsStore.getState().loaded) {
      showWelcomeHintOnce();
    } else {
      void useSettingsStore.getState().loadSettings().then(showWelcomeHintOnce);
    }
    setIsStartModalOpen(false);
    requestAnimationFrame(() => {
      canvasRef.current?.fitArtboard();
    });
  };

  const handleOpenEffect = useCallback(
    (target: EffectTarget) => {
      const st = useEditorStore.getState();
      if (st.selectedIds.length === 0) {
        showNotice('Сначала выберите слой для применения эффекта');
        return;
      }
      const idSet = new Set(st.selectedIds);
      const selected = flattenLayers(st.scene.layers).filter((l) => idSet.has(l.id));
      if (selected.length === 0) {
        showNotice('Сначала выберите слой для применения эффекта');
        return;
      }
      if (
        isVectorEffectKind(target.kind) &&
        !selected.some((l) => l.type === 'path' || l.type === 'text')
      ) {
        showNotice('Векторные эффекты доступны только для фигур и текста');
        return;
      }
      setEffectModalTarget(target);
    },
    [showNotice]
  );

  const handleEnterGroup = useCallback(
    (groupId: string | null) => {
      setEditingGroupId(groupId);
      setSelectedIds([]);
      setSelectedNode(null);
    },
    [setEditingGroupId, setSelectedIds, setSelectedNode]
  );

  const handleSelectArtboard = useCallback(
    (id: string) => {
      setActiveArtboardId(id);
      requestAnimationFrame(() => canvasRef.current?.focusArtboard(id));
    },
    [setActiveArtboardId]
  );

  const handleAddArtboard = useCallback(() => {
    const ab = addArtboard();
    requestAnimationFrame(() => canvasRef.current?.focusArtboard(ab.id));
    showNotice(`Добавлен «${ab.name}»`);
  }, [showNotice]);

  const handleDuplicateArtboard = useCallback(
    (id: string) => {
      const ab = duplicateArtboard(id);
      if (ab) {
        requestAnimationFrame(() => canvasRef.current?.focusArtboard(ab.id));
        showNotice(`Дублирован «${ab.name}»`);
      }
    },
    [showNotice]
  );

  const handleDeleteArtboard = useCallback(
    (id: string) => {
      if (deleteArtboard(id)) {
        showNotice('Артборд удалён');
      }
    },
    [showNotice]
  );

  const handleUpdateActiveArtboard = useCallback(
    (
      patch: Partial<
        Pick<Artboard, 'name' | 'x' | 'y' | 'width' | 'height' | 'background' | 'layoutGrid'>
      > & { dpi?: number; unit?: DocumentUnit; print?: PrintSettings }
    ) => {
      const abPatch: Partial<
        Pick<Artboard, 'name' | 'x' | 'y' | 'width' | 'height' | 'background' | 'layoutGrid'>
      > = {};
      if (patch.name !== undefined) abPatch.name = patch.name;
      if (patch.x !== undefined) abPatch.x = patch.x;
      if (patch.y !== undefined) abPatch.y = patch.y;
      if (patch.width !== undefined) abPatch.width = patch.width;
      if (patch.height !== undefined) abPatch.height = patch.height;
      if (patch.background !== undefined) abPatch.background = patch.background;
      if (patch.layoutGrid !== undefined) abPatch.layoutGrid = patch.layoutGrid;
      const hasAbPatch = Object.keys(abPatch).length > 0;
      const hasScenePatch =
        patch.dpi !== undefined || patch.unit !== undefined || patch.print !== undefined;
      if (!hasScenePatch && !hasAbPatch) return;
      runCommandBatch(() => {
        if (hasScenePatch) {
          updateArtboard({
            ...(patch.dpi !== undefined ? { dpi: patch.dpi } : {}),
            ...(patch.unit !== undefined ? { unit: patch.unit } : {}),
            ...(patch.print !== undefined ? { print: patch.print } : {}),
          });
        }
        if (hasAbPatch) {
          updateArtboardById(useEditorStore.getState().activeArtboardId, abPatch);
        }
      });
    },
    []
  );

  const handleExpandAppearance = useCallback(
    (ids: string[]) => {
      const out = expandLayerAppearance(ids);
      if (out.length === 0) {
        showNotice('Нет векторных эффектов для разбора');
      } else {
        showNotice('Оформление разобрано в векторные кривые');
      }
    },
    [showNotice]
  );

  const handleTraceImage = useCallback(
    (layerId: string, options: Partial<ImageTraceOptions> = { mode: 'bw' }) => {
      const result = traceImageLayer(layerId, options);
      if (!result) {
        showNotice('Не удалось векторизовать изображение');
      } else {
        showNotice(`Изображение переведено в вектор: «${result.name}»`);
      }
    },
    [showNotice]
  );

  const handleAttachTextToPath = useCallback(
    (textLayerId: string, pathLayerId: string) => {
      const result = attachTextToPath(textLayerId, pathLayerId);
      if (!result) {
        showNotice('Выберите текстовый слой и векторный контур');
      } else {
        showNotice('Текст привязан к контуру');
      }
    },
    [showNotice]
  );

  const handleDetachTextFromPath = useCallback(
    (textLayerId: string) => {
      if (detachTextFromPath(textLayerId)) {
        showNotice('Текст откреплён от контура');
      }
    },
    [showNotice]
  );

  const handleCreateTextOnPathFromShape = useCallback(
    (pathLayerId: string) => {
      const created = createTextOnPathFromShape(pathLayerId);
      if (!created) {
        showNotice('Выберите разблокированный векторный контур');
        return;
      }
      showNotice('Текст создан по контуру');
      requestAnimationFrame(() => {
        canvasRef.current?.startTextEditing(created.id, true);
      });
    },
    [showNotice]
  );

  const handleCreateCircleText = useCallback(() => {
    const created = createCircleTextPreset();
    setActiveTool('select');
    showNotice('Создан текст по кругу');
    requestAnimationFrame(() => {
      canvasRef.current?.startTextEditing(created.id, true);
    });
  }, [setActiveTool, showNotice]);

  const handleSplitText = useCallback(
    (ids: string[], mode: TextSplitMode) => {
      const created = splitTextLayers(ids, mode);
      if (created.length === 0) {
        showNotice(
          mode === 'lines'
            ? 'Нужен многострочный свободный текст'
            : 'Нужен текстовый слой минимум с двумя символами'
        );
        return;
      }
      showNotice(
        mode === 'lines'
          ? 'Текст разбит на отдельные строки'
          : 'Текст разбит на отдельные буквы'
      );
    },
    [showNotice]
  );

  const snapEnabled =
    settings.snapToGrid ||
    settings.snapToObjects ||
    settings.snapToArtboard ||
    settings.snapToGuides;

  const selectedLayers = useMemo(() => {
    if (selectedIds.length === 0) return [];
    const idSet = new Set(selectedIds);
    return flattenLayers(scene.layers).filter((l) => idSet.has(l.id));
  }, [scene.layers, selectedIds]);

  const { isSpacePanning } = useGlobalShortcuts({
    canvasRef,
    isStartModalOpen,
    isSettingsModalOpen,
    isAcademyOpen,
    isCommandBarOpen,
    rasterExportOpen,
    printExportOpen,
    preflightOpen,
    aiDisabled,
    isUnsavedOpen,
    effectModalTarget,
    setActiveTool,
    setSelectedIds,
    setSelectedNode,
    setEditingGroupId,
    setOutlineMode,
    setNotice,
    openTutorial,
    toggleSettingsModal,
    openCommandBar,
    openRasterExport,
    requestNewProject,
    requestOpenProject,
    handleSaveProject,
    handlePlaceImage,
    handleCopySvg,
    handleToggleRulers,
    handleToggleGrid,
    handleToggleSnap,
    handleConvertToOutlines,
    handleCombineCompound,
    handleSplitCompound,
    handleGroupLayers,
    handleUngroupLayers,
    handleToggleLock,
    showNotice,
  });

  const { menuState, menuActions } = useMenuModel({
    sceneGuides: scene.guides,
    selectedLayers,
    canUndo,
    canRedo,
    showGrid: settings.showGrid,
    showRulers: settings.showRulers,
    showGuides: settings.showGuides,
    showPrintMarks: settings.showPrintMarks,
    snapEnabled,
    snapToGuides: settings.snapToGuides,
    outlineMode,
    workspaceLayout: settings.workspaceLayout,
    showToolbar,
    showLayers,
    showInspector,
    hasActiveTask: Boolean(activeTask),
    showTaskPanel: isTaskPanelOpen,
    aiDisabled,
    canvasRef,
    requestNewProject,
    requestOpenProject,
    handleSaveProject,
    handlePlaceImage,
    handleImportSvg,
    handleQuickExportPng,
    openRasterExport,
    openPrintExport,
    handleExportDocument,
    handleExportSelectionSvg,
    handleExportSelectionRaster,
    handleAddArtboard,
    setShowInspector,
    handleCopySvg,
    handleGroupLayers,
    handleUngroupLayers,
    handleToggleLock,
    handleUploadFont,
    openSettingsTab,
    openTutorial,
    handleOffsetLayers,
    handleOutlineStroke,
    handleExpandAppearance,
    handleTraceImage,
    handleConvertToOutlines,
    handleAttachTextToPath,
    handleCreateTextOnPathFromShape,
    handleDetachTextFromPath,
    handleCreateCircleText,
    handleSplitText,
    handleOpenEffect,
    handleFitArtboard,
    handleToggleGrid,
    handleToggleRulers,
    handleToggleGuides,
    handleTogglePrintMarks,
    handleToggleSnap,
    handleToggleSnapToGuides,
    handleClearGuides,
    setOutlineMode,
    onToggleWorkspaceLayout: toggleWorkspaceLayout,
    setShowToolbar,
    setShowLayers,
    openCommandBar,
    handleRunPreflight,
    openTaskBuilder: () => {
      setEditingTaskForBuilder(null);
      setTaskBuilderOpen(true);
    },
    openLibraryManager: () => {
      setStartModalInitialTab('practicum');
      setIsStartModalOpen(true);
    },
    toggleTaskPanel: () => setTaskPanelOpen(!isTaskPanelOpen),
    showNotice,
  });

  const handleBooleanOp = useCallback(
    (ids: string[], operation: BooleanOp) => {
      const result = booleanLayers(ids, operation);
      if (!result) {
        showNotice('Фигуры не пересекаются или результат пуст');
      }
    },
    [showNotice]
  );

  const handleRootContextMenu = useCallback((event: ReactMouseEvent) => {
    event.preventDefault();
    const editableElement = findEditableElement(event.target);
    if (editableElement) {
      setContextMenu({
        x: event.clientX,
        y: event.clientY,
        area: 'editable',
        layerIds: [],
        editableElement,
      });
      return;
    }
    const row = (event.target as HTMLElement | null)?.closest('[data-layer-id]');
    const rowId =
      row instanceof HTMLElement ? row.dataset.layerId ?? null : null;
    const current = useEditorStore.getState().selectedIds;
    const layerIds = rowId
      ? current.includes(rowId)
        ? current
        : [rowId]
      : current;
    setContextMenu({
      x: event.clientX,
      y: event.clientY,
      area: 'app',
      layerIds,
      editableElement: null,
    });
  }, []);

  const handleContextMenuAction = useCallback(
    (action: ContextMenuActionId) => {
      const menu = contextMenu;
      setContextMenu(null);
      if (!menu) return;

      if (menu.area === 'editable' && menu.editableElement) {
        if (
          action === 'cut' ||
          action === 'copy' ||
          action === 'paste' ||
          action === 'selectAll'
        ) {
          void runTextContextAction(action, menu.editableElement);
        }
        return;
      }

      const ids = menu.layerIds;
      switch (action) {
        case 'copy': {
          const count = copySelectedLayers(ids);
          if (count > 0) showNotice(`Скопировано слоёв: ${count}`);
          return;
        }
        case 'copySvg':
          handleCopySvg(ids);
          return;
        case 'exportSelection':
          handleExportSelectionRaster(ids);
          return;
        case 'cut': {
          if (copySelectedLayers(ids) > 0) deleteLayers(ids);
          return;
        }
        case 'paste': {
          if (pasteLayers({ inPlace: false }).length === 0) {
            showNotice('Буфер обмена пуст');
          }
          return;
        }
        case 'duplicate':
          if (ids.length > 0) duplicateLayers(ids, 16, 16);
          return;
        case 'delete':
          if (ids.length > 0) deleteLayers(ids);
          return;
        case 'group':
          handleGroupLayers(ids);
          return;
        case 'ungroup':
          handleUngroupLayers(ids);
          return;
        case 'bringForward':
          if (ids.length > 0) {
            runCommandBatch(() => {
              ids.forEach((id) => reorderLayer(id, 'forward'));
            });
          }
          return;
        case 'sendBackward':
          if (ids.length > 0) {
            runCommandBatch(() => {
              ids.forEach((id) => reorderLayer(id, 'backward'));
            });
          }
          return;
        case 'selectAll':
          selectAllLayers();
          return;
        case 'deselect':
          deselectAllLayers();
          return;
        case 'ai':
          if (ids.length > 0) {
            useEditorStore.setState({ selectedIds: ids, selectedNode: null });
          }
          openCommandBar();
          return;
      }
    },
    [
      contextMenu,
      handleCopySvg,
      handleExportSelectionRaster,
      handleGroupLayers,
      handleUngroupLayers,
      openCommandBar,
      showNotice,
    ]
  );

  const handleCreateClipMask = useCallback(
    (ids: string[]) => {
      const result = createClipMaskFromSelection(ids);
      if (!result) {
        showNotice('Для маски нужен векторный контур и слой под ним');
      }
    },
    [showNotice]
  );

  const handleSelectLayer = (id: string, additive: boolean) => {
    const st = useEditorStore.getState();
    const parentId = getParentGroupId(st.scene.layers, id);
    if (parentId !== st.editingGroupId) {
      setEditingGroupId(parentId);
      setSelectedIds([id]);
      setSelectedNode(null);
      return;
    }
    if (additive) {
      if (st.selectedIds.includes(id)) {
        setSelectedIds(st.selectedIds.filter((item) => item !== id));
      } else {
        setSelectedIds([...st.selectedIds, id]);
      }
    } else {
      setSelectedIds([id]);
    }
  };

  const isIsland = settings.workspaceLayout === 'island';
  const showLeftCard = !panelsCollapsed && (showLayers || (Boolean(activeTask) && isTaskPanelOpen));
  const showRightCard = !panelsCollapsed && showInspector;
  const hasGroupSel = selectedLayers.some((l) => l.type === 'group');
  const hasTextSel = selectedLayers.some((l) => l.type === 'text');
  const pathCountSel = selectedLayers.filter((l) => l.type === 'path').length;

  const masterComponents = useMemo(
    () =>
      flattenLayers(scene.layers).filter(
        (l) => l.type === 'frame' && Boolean(l.isComponent)
      ),
    [scene.layers]
  );

  const leftCardContent = (
    <>
      <div className="mx-2 mt-2 flex shrink-0 items-center gap-1 rounded-lg bg-ui-control p-0.5">
        <button
          type="button"
          onClick={() => setLeftPanelTab('layers')}
          className={`flex-1 rounded-md py-1 text-[11px] font-medium transition-colors ${
            leftPanelTab === 'layers'
              ? 'bg-paper-panel text-paper-ink shadow-xs'
              : 'text-paper-muted hover:text-paper-ink'
          }`}
        >
          Слои
        </button>
        <button
          type="button"
          onClick={() => setLeftPanelTab('assets')}
          className={`flex-1 rounded-md py-1 text-[11px] font-medium transition-colors ${
            leftPanelTab === 'assets'
              ? 'bg-paper-panel text-paper-ink shadow-xs'
              : 'text-paper-muted hover:text-paper-ink'
          }`}
        >
          Ассеты{masterComponents.length > 0 ? ` (${masterComponents.length})` : ''}
        </button>
        {activeTask && (
          <button
            type="button"
            onClick={() => {
              setTaskPanelOpen(true);
              setLeftPanelTab('task');
            }}
            className={`flex-1 rounded-md py-1 text-[11px] font-medium transition-colors ${
              leftPanelTab === 'task'
                ? 'bg-paper-panel text-paper-ink shadow-xs'
                : 'text-paper-muted hover:text-paper-ink'
            }`}
          >
            Задание ({activeTaskSummary?.passed ?? 0}/{activeTaskSummary?.total ?? 0})
          </button>
        )}
      </div>

      {activeTask && leftPanelTab === 'task' ? (
        <TaskPanel
          scene={scene}
          embedded
          onRunPreflight={handleRunPreflight}
          onOpenDocSetup={() => {
            deselectAllLayers();
            setPanelsCollapsed(false);
            setShowInspector(true);
          }}
          onNotice={showNotice}
        />
      ) : leftPanelTab === 'assets' ? (
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto p-2.5">
          {masterComponents.length === 0 ? (
            <div className="flex flex-1 flex-col items-center justify-center px-3 text-center">
              <span className="mb-1 text-lg text-purple-400">❖</span>
              <p className="text-[12px] font-medium text-paper-muted">Нет компонентов</p>
              <p className="mt-1 text-[11px] text-paper-muted/80">
                Выберите фрейм или объекты и нажмите Ctrl+Alt+K
              </p>
            </div>
          ) : (
            <div className="flex flex-col gap-1.5">
              {masterComponents.map((comp) => (
                <div
                  key={comp.id}
                  className="flex items-center justify-between gap-2 rounded-lg bg-ui-control/70 px-2.5 py-2"
                >
                  <div className="flex min-w-0 items-center gap-1.5">
                    <span className="text-[11px] text-purple-400">❖</span>
                    <span className="truncate text-[12px] font-medium text-paper-ink">
                      {comp.name}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      createInstance(comp.id);
                      showNotice(`Вставлен экземпляр «${comp.name}»`);
                    }}
                    className="shrink-0 rounded-md bg-paper-accent px-2 py-1 text-[10px] font-medium text-white hover:bg-paper-accent-hover"
                  >
                    + Вставить
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : (
        <LayersPanel
          layers={scene.layers}
          selectedIds={selectedIds}
          editingGroupId={editingGroupId}
          onSelectLayer={handleSelectLayer}
          onEnterGroup={handleEnterGroup}
          onToggleVisible={(id) => {
            const target = findLayerById(scene.layers, id);
            if (target) updateLayers([id], { visible: !target.visible });
          }}
          onToggleLocked={(id) => {
            const target = findLayerById(scene.layers, id);
            if (target) updateLayers([id], { locked: !target.locked });
          }}
          onRenameLayer={(id, name) => updateLayers([id], { name })}
          onMoveLayer={(id, dir, toExtreme) =>
            reorderLayer(
              id,
              toExtreme
                ? dir === 'up'
                  ? 'front'
                  : 'back'
                : dir === 'up'
                  ? 'forward'
                  : 'backward'
            )
          }
          onDeleteLayer={(id) => deleteLayers([id])}
          onReleaseMask={(maskId) => releaseClipMask(maskId)}
          onGroupSelected={() => handleGroupLayers(selectedIds)}
          onCreateClipMask={() => handleCreateClipMask(selectedIds)}
        />
      )}
    </>
  );

  const inspectorNode = (
    <Inspector
      scene={scene}
      selectedIds={selectedIds}
      activeArtboardId={activeArtboardId}
      activeTool={activeTool}
      smartShapeOptions={smartShapeOptions}
      pencilSmoothness={pencilSmoothness}
      onChangeSmartShapeOptions={setSmartShapeOptions}
      onChangePencilSmoothness={setPencilSmoothness}
      onSelectArtboard={handleSelectArtboard}
      onAddArtboard={handleAddArtboard}
      onDuplicateArtboard={handleDuplicateArtboard}
      onDeleteArtboard={handleDeleteArtboard}
      onUpdateArtboard={handleUpdateActiveArtboard}
      showPrintMarks={settings.showPrintMarks}
      onTogglePrintMarks={handleTogglePrintMarks}
      onExportArtboard={handleExportArtboard}
      onImportBackgroundImage={() => void handleImportBackgroundImage()}
      onUpdateLayers={updateLayers}
      onGroupLayers={handleGroupLayers}
      onUngroupLayers={handleUngroupLayers}
      onEnterGroup={handleEnterGroup}
      onUploadFont={() => void handleUploadFont()}
      onSmoothLayers={(ids) => smoothLayers(ids, 1)}
      onWobbleLayers={(ids, intensity) => wobbleLayers(ids, intensity)}
      onDuplicateLayers={(ids) => duplicateLayers(ids, 16, 16)}
      onDeleteLayers={deleteLayers}
      onReorderLayer={(id, mode) => reorderLayer(id, mode)}
      onAlignLayers={alignLayers}
      onFlipLayers={flipLayers}
      onBooleanOp={handleBooleanOp}
      onCreateClipMask={handleCreateClipMask}
      onReleaseClipMask={(maskId) => releaseClipMask(maskId)}
      onDetachFromMask={(layerId) => setClipMask(null, [layerId])}
      onReplaceImage={(layerId) => void handleReplaceImage(layerId)}
      onTraceImage={handleTraceImage}
      onEditTextOnCanvas={(layerId) =>
        canvasRef.current?.startTextEditing(layerId, false)
      }
      onTransformTextCase={transformTextCase}
      onConvertToOutlines={(ids) => void handleConvertToOutlines(ids)}
      onSplitText={handleSplitText}
      onAttachTextToPath={handleAttachTextToPath}
      onDetachTextFromPath={handleDetachTextFromPath}
      onApplyTextPathArc={(layerId, arc) => applyTextPathArc(layerId, arc)}
      onCreateTextOnPath={handleCreateTextOnPathFromShape}
      onSplitCompound={handleSplitCompound}
      onCombineCompound={handleCombineCompound}
      onOffsetLayers={handleOffsetLayers}
      onOutlineStroke={handleOutlineStroke}
      onSimplifyLayers={(ids) => simplifyPathLayers(ids, 2.5)}
      focusedEffect={focusedEffect}
      onConsumeFocusedEffect={() => setFocusedEffect(null)}
      onUpdateEffects={updateLayerEffects}
      onExpandAppearance={handleExpandAppearance}
      onCopySvg={() => handleCopySvg()}
      onExportSelectionRaster={() => handleExportSelectionRaster()}
    />
  );

  const isFloatingToolbar = settings.toolbarPosition === 'floating';
  const toolbarOrientation =
    settings.toolbarPosition === 'bottom'
      ? 'horizontal'
      : isFloatingToolbar
        ? settings.toolbarFloatingOrientation
        : 'vertical';

  const floatingToolbarX = useMemo(() => {
    if (typeof window === 'undefined') return settings.toolbarFloatingPos.x;
    return Math.max(12, Math.min(window.innerWidth - 64, settings.toolbarFloatingPos.x));
  }, [settings.toolbarFloatingPos.x]);

  const floatingToolbarY = useMemo(() => {
    if (typeof window === 'undefined') return settings.toolbarFloatingPos.y;
    return Math.max(56, Math.min(window.innerHeight - 64, settings.toolbarFloatingPos.y));
  }, [settings.toolbarFloatingPos.y]);

  const handleToolbarGripPointerDown = useCallback(
    (e: ReactPointerEvent<HTMLDivElement>) => {
      if (e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();

      const startX = e.clientX;
      const startY = e.clientY;
      const rect = toolbarWrapRef.current?.getBoundingClientRect();
      const originX = rect ? rect.left : floatingToolbarX;
      const originY = rect ? rect.top : floatingToolbarY;
      let moved = false;

      const resolveSnap = (clientX: number, clientY: number): ToolbarPosition => {
        if (clientX <= 72) return 'left';
        if (clientX >= window.innerWidth - 72) return 'right';
        if (clientY >= window.innerHeight - 72) return 'bottom';
        return 'floating';
      };

      const onMove = (ev: PointerEvent) => {
        const dx = ev.clientX - startX;
        const dy = ev.clientY - startY;
        if (!moved && Math.hypot(dx, dy) < 4) return;
        moved = true;
        setToolbarDrag({
          dx,
          dy,
          snapTarget: resolveSnap(ev.clientX, ev.clientY),
        });
      };

      const onUp = (ev: PointerEvent) => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onUp);
        setToolbarDrag(null);
        if (!moved) return;

        const dx = ev.clientX - startX;
        const dy = ev.clientY - startY;
        const snap = resolveSnap(ev.clientX, ev.clientY);
        if (snap === 'floating') {
          const nextX = Math.round(
            Math.max(12, Math.min(window.innerWidth - 68, originX + dx))
          );
          const nextY = Math.round(
            Math.max(56, Math.min(window.innerHeight - 68, originY + dy))
          );
          updateSettings({
            toolbarPosition: 'floating',
            toolbarFloatingPos: { x: nextX, y: nextY },
          });
        } else {
          updateSettings({ toolbarPosition: snap });
        }
      };

      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onUp);
    },
    [floatingToolbarX, floatingToolbarY, updateSettings]
  );

  const handleToolbarGripDoubleClick = useCallback(() => {
    if (settings.toolbarPosition === 'floating') {
      updateSettings({
        toolbarFloatingOrientation:
          settings.toolbarFloatingOrientation === 'vertical' ? 'horizontal' : 'vertical',
      });
      return;
    }
    const rect = toolbarWrapRef.current?.getBoundingClientRect();
    const x = Math.round(
      Math.max(16, Math.min((typeof window !== 'undefined' ? window.innerWidth : 1280) - 80, rect ? rect.left + 14 : 24))
    );
    const y = Math.round(
      Math.max(58, Math.min((typeof window !== 'undefined' ? window.innerHeight : 800) - 80, rect ? rect.top + 14 : 68))
    );
    updateSettings({
      toolbarPosition: 'floating',
      toolbarFloatingPos: { x, y },
    });
  }, [settings.toolbarFloatingOrientation, settings.toolbarPosition, updateSettings]);

  const handlePanelGripPointerDown = useCallback(
    (panel: 'layers' | 'inspector', e: ReactPointerEvent<HTMLDivElement>) => {
      if (e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();

      const startX = e.clientX;
      const startY = e.clientY;
      let moved = false;

      const resolveArrangement = (clientX: number): PanelArrangement => {
        const ratio = clientX / Math.max(1, window.innerWidth);
        if (ratio < 0.25) return panel === 'layers' ? 'standard' : 'swapped';
        if (ratio < 0.5) return 'left-stack';
        if (ratio < 0.75) return 'right-stack';
        return panel === 'layers' ? 'swapped' : 'standard';
      };

      const onMove = (ev: PointerEvent) => {
        const dx = ev.clientX - startX;
        const dy = ev.clientY - startY;
        if (!moved && Math.hypot(dx, dy) < 5) return;
        moved = true;
        setPanelDrag({
          panel,
          dx,
          dy,
          targetArrangement: resolveArrangement(ev.clientX),
        });
      };

      const onUp = (ev: PointerEvent) => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onUp);
        setPanelDrag(null);
        if (!moved) return;
        updateSettings({ panelArrangement: resolveArrangement(ev.clientX) });
      };

      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onUp);
    },
    [updateSettings]
  );

  const handlePanelResizePointerDown = useCallback(
    (
      panel: 'layers' | 'inspector',
      side: 'left' | 'right',
      currentWidth: number,
      e: ReactPointerEvent<HTMLDivElement>
    ) => {
      if (e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();

      const startX = e.clientX;
      const minW = panel === 'layers' ? 200 : 240;
      const maxW = panel === 'layers' ? 380 : 440;
      let latestWidth = currentWidth;

      const onMove = (ev: PointerEvent) => {
        const delta = ev.clientX - startX;
        const next = Math.round(
          Math.min(maxW, Math.max(minW, side === 'left' ? currentWidth + delta : currentWidth - delta))
        );
        latestWidth = next;
        setPanelResizePreview({ panel, width: next });
      };

      const onUp = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onUp);
        setPanelResizePreview(null);
        updateSettings(
          panel === 'layers' ? { layersWidth: latestWidth } : { inspectorWidth: latestWidth }
        );
      };

      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onUp);
    },
    [updateSettings]
  );

  const toolbarPopoverSide =
    settings.toolbarPosition === 'right'
      ? 'left'
      : settings.toolbarPosition === 'bottom'
        ? 'top'
        : isFloatingToolbar
          ? toolbarOrientation === 'horizontal'
            ? floatingToolbarY > 240
              ? 'top'
              : 'bottom'
            : floatingToolbarX >
                (typeof window !== 'undefined' ? window.innerWidth / 2 : 640)
              ? 'left'
              : 'right'
          : 'right';

  const toolbarNode = (
    <Toolbar
      activeTool={activeTool}
      showGrid={settings.showGrid}
      snapEnabled={snapEnabled}
      smartShapePreset={smartShapeOptions.preset}
      textToolMode={textToolMode}
      knifeToolMode={knifeToolMode}
      orientation={toolbarOrientation}
      popoverSide={toolbarPopoverSide}
      size={settings.uiScale}
      floating={isFloatingToolbar}
      onGripPointerDown={handleToolbarGripPointerDown}
      onGripDoubleClick={handleToolbarGripDoubleClick}
      onSelectTool={setActiveTool}
      onSelectShapePreset={(preset) => setSmartShapeOptions({ preset })}
      onSelectTextMode={setTextToolMode}
      onCreateCircleText={handleCreateCircleText}
      onSelectKnifeMode={setKnifeToolMode}
      onPlaceImage={() => void handlePlaceImage()}
      onToggleGrid={handleToggleGrid}
      onToggleSnap={handleToggleSnap}
      onFitArtboard={handleFitArtboard}
    />
  );

  const toolbarVisible = showToolbar && !panelsCollapsed;
  const toolbarPos = settings.toolbarPosition;
  const arrangement = settings.panelArrangement;

  const layersSlotSide: 'left' | 'right' =
    arrangement === 'swapped' || arrangement === 'right-stack' ? 'right' : 'left';
  const inspectorSlotSide: 'left' | 'right' =
    arrangement === 'swapped' || arrangement === 'left-stack' ? 'left' : 'right';

  const TOOLBAR_W =
    settings.uiScale === 'compact' ? 38 : settings.uiScale === 'large' ? 50 : 44;
  const BASE_LAYERS_W =
    settings.uiScale === 'compact' ? 220 : settings.uiScale === 'large' ? 284 : 248;
  const BASE_INSPECTOR_W =
    settings.uiScale === 'compact' ? 248 : settings.uiScale === 'large' ? 312 : 276;

  const LAYERS_W =
    panelResizePreview?.panel === 'layers'
      ? panelResizePreview.width
      : (settings.layersWidth ?? BASE_LAYERS_W);
  const INSPECTOR_W =
    panelResizePreview?.panel === 'inspector'
      ? panelResizePreview.width
      : (settings.inspectorWidth ?? BASE_INSPECTOR_W);

  const PANEL_GAP = 6;
  const EDGE_PAD = isIsland ? 12 : 6;
  const TOP_PAD = isIsland ? 56 : 6;
  const BOTTOM_PAD = isIsland ? 12 : 6;

  const toolbarLeftPx = toolbarPos === 'left' ? EDGE_PAD : null;
  const toolbarRightPx = toolbarPos === 'right' ? EDGE_PAD : null;

  const leftSideStart =
    EDGE_PAD + (toolbarVisible && toolbarPos === 'left' ? TOOLBAR_W + PANEL_GAP : 0);
  const rightSideStart =
    EDGE_PAD + (toolbarVisible && toolbarPos === 'right' ? TOOLBAR_W + PANEL_GAP : 0);

  let layersLeftPx: number | null = null;
  let layersRightPx: number | null = null;
  let inspectorLeftPx: number | null = null;
  let inspectorRightPx: number | null = null;

  if (arrangement === 'standard') {
    layersLeftPx = leftSideStart;
    inspectorRightPx = rightSideStart;
  } else if (arrangement === 'swapped') {
    inspectorLeftPx = leftSideStart;
    layersRightPx = rightSideStart;
  } else if (arrangement === 'left-stack') {
    layersLeftPx = leftSideStart;
    inspectorLeftPx = leftSideStart + (showLeftCard ? LAYERS_W + PANEL_GAP : 0);
  } else {
    inspectorRightPx = rightSideStart;
    layersRightPx = rightSideStart + (showRightCard ? INSPECTOR_W + PANEL_GAP : 0);
  }

  let dockLeftInset = EDGE_PAD;
  let dockRightInset = EDGE_PAD;
  let dockBottomInset = EDGE_PAD;
  if (!isIsland) {
    if (toolbarVisible && toolbarPos === 'left') dockLeftInset += TOOLBAR_W + PANEL_GAP;
    if (toolbarVisible && toolbarPos === 'right') dockRightInset += TOOLBAR_W + PANEL_GAP;
    if (toolbarVisible && toolbarPos === 'bottom') dockBottomInset += TOOLBAR_W + PANEL_GAP;
    if (showLeftCard) {
      if (layersSlotSide === 'left') dockLeftInset += LAYERS_W + PANEL_GAP;
      else dockRightInset += LAYERS_W + PANEL_GAP;
    }
    if (showRightCard) {
      if (inspectorSlotSide === 'left') dockLeftInset += INSPECTOR_W + PANEL_GAP;
      else dockRightInset += INSPECTOR_W + PANEL_GAP;
    }
  }

  const sidePanelSurfaceCls = isIsland
    ? 'rounded-2xl border border-ui-border-soft bg-paper-panel ui-surface-shadow'
    : 'rounded-xl border border-ui-border-soft bg-paper-panel';

  return (
    <div
      onContextMenu={handleRootContextMenu}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      className={`flex h-screen w-screen flex-col overflow-hidden text-paper-ink ${
        isIsland ? 'bg-paper-canvas' : 'bg-ui-shell'
      }`}
    >
      <TopBar
        documentName={scene.name}
        isDirty={isDirty}
        zoomPercent={zoomPercent}
        canUndo={canUndo}
        canRedo={canRedo}
        menuState={menuState}
        menuActions={menuActions}
        onRenameDocument={(name) => updateArtboard({ name })}
        onUndo={undoCommand}
        onRedo={redoCommand}
        onOpenCommandBar={openCommandBar}
        onRunPreflight={handleRunPreflight}
        activeTaskSummary={activeTaskSummary}
        onToggleTaskPanel={handleToggleTaskPanel}
        aiDisabled={aiDisabled}
        classroomMode={classroomMode}
        courseLabel={runtimePolicy.courseLabel}
        onFitArtboard={handleFitArtboard}
        onOpenSettings={() => openSettingsTab(null)}
        workspaceLayout={settings.workspaceLayout}
        onChangeWorkspaceLayout={(workspaceLayout) => updateSettings({ workspaceLayout })}
        onToggleWorkspaceLayout={toggleWorkspaceLayout}
        panelArrangement={settings.panelArrangement}
        onChangePanelArrangement={(panelArrangement) => updateSettings({ panelArrangement })}
        toolbarPosition={settings.toolbarPosition}
        onChangeToolbarPosition={(toolbarPosition) => updateSettings({ toolbarPosition })}
        uiScale={settings.uiScale}
        onChangeUiScale={(uiScale) => updateSettings({ uiScale })}
        showToolbar={showToolbar}
        onToggleToolbar={() => setShowToolbar((v) => !v)}
        showLayers={showLayers}
        onToggleLayers={() => setShowLayers((v) => !v)}
        showInspector={showInspector}
        onToggleInspector={() => setShowInspector((v) => !v)}
        onResetLayout={() => {
          updateSettings({
            workspaceLayout: 'dock',
            panelArrangement: 'standard',
            toolbarPosition: 'left',
            toolbarFloatingOrientation: 'vertical',
            uiScale: 'normal',
            layersWidth: null,
            inspectorWidth: null,
          });
          setShowToolbar(true);
          setShowLayers(true);
          setShowInspector(true);
          setPanelsCollapsed(false);
        }}
        selectedCount={selectedIds.length}
        hasGroupSelected={hasGroupSel}
        hasTextSelected={hasTextSel}
        canBoolean={pathCountSel >= 2}
        artboardSummary={activeArtboardSummary}
        onFocusArtboard={() => {
          deselectAllLayers();
          setPanelsCollapsed(false);
          setShowInspector(true);
        }}
        onGroup={() => handleGroupLayers(selectedIds)}
        onUngroup={() => handleUngroupLayers(selectedIds)}
        onCreateClipMask={() => handleCreateClipMask(selectedIds)}
        onConvertToOutlines={() => void handleConvertToOutlines(selectedIds)}
        onBooleanOp={(op) => handleBooleanOp(selectedIds, op)}
        onAlign={(mode) => alignLayers(selectedIds, mode)}
        onTidyUp={() => tidyUpLayers(selectedIds)}
        panelsCollapsed={panelsCollapsed}
        onTogglePanelsCollapse={togglePanelsCollapse}
      />

      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        {/* Persistent Canvas Viewport (never unmounts when switching Dock/Island or panels) */}
        <div
          style={
            isIsland
              ? undefined
              : {
                  top: 6,
                  left: dockLeftInset,
                  right: dockRightInset,
                  bottom: dockBottomInset,
                }
          }
          className={
            isIsland
              ? 'relative flex min-w-0 flex-1 overflow-hidden bg-paper-canvas'
              : 'smoothing-corners absolute overflow-hidden bg-paper-canvas'
          }
        >
          <PaperCanvas
            ref={canvasRef}
            scene={scene}
            selectedIds={selectedIds}
            selectedNode={selectedNode}
            activeTool={activeTool}
            isSpacePanning={isSpacePanning}
            outlineMode={outlineMode}
            onZoomChange={setZoomPercent}
            onColorSampled={(hex, target) =>
              showNotice(
                target === 'stroke'
                  ? `Цвет обводки: ${hex}`
                  : `Цвет заливки: ${hex}`
              )
            }
            onOpenContextMenu={({ x, y, layerId }) =>
              setContextMenu({
                x,
                y,
                area: 'canvas',
                layerIds: layerId ? [layerId] : [],
                editableElement: null,
              })
            }
          />
        </div>

        {/* Snap-zone preview while dragging Toolbar */}
        {toolbarDrag && toolbarDrag.snapTarget !== 'floating' && (
          <div
            className={`pointer-events-none fixed z-30 rounded-2xl border-2 border-dashed border-paper-accent bg-paper-accent/12 ${
              toolbarDrag.snapTarget === 'left'
                ? 'bottom-3 left-3 top-14 w-11'
                : toolbarDrag.snapTarget === 'right'
                  ? 'bottom-3 right-3 top-14 w-11'
                  : 'bottom-3 left-1/2 h-11 w-96 -translate-x-1/2'
            }`}
          />
        )}

        {/* Drop-zone preview while dragging Side Panel */}
        {panelDrag && (
          <div
            className={`pointer-events-none fixed top-14 bottom-3 z-30 flex items-center justify-center rounded-2xl border-2 border-dashed border-paper-accent bg-paper-accent/10 text-[12px] font-medium text-paper-ink ${
              panelDrag.targetArrangement === 'standard'
                ? panelDrag.panel === 'layers'
                  ? 'left-3 w-56'
                  : 'right-3 w-64'
                : panelDrag.targetArrangement === 'swapped'
                  ? panelDrag.panel === 'layers'
                    ? 'right-3 w-56'
                    : 'left-3 w-64'
                  : panelDrag.targetArrangement === 'left-stack'
                    ? 'left-3 w-80'
                    : 'right-3 w-80'
            }`}
          >
            <span className="rounded-lg bg-paper-panel px-3 py-1.5 ui-surface-shadow">
              {panelDrag.targetArrangement === 'standard'
                ? 'Классика'
                : panelDrag.targetArrangement === 'swapped'
                  ? 'Зеркало'
                  : panelDrag.targetArrangement === 'left-stack'
                    ? 'Обе панели слева'
                    : 'Обе панели справа'}
            </span>
          </div>
        )}

        {/* Animated / Floating Toolbar */}
        <div
          ref={toolbarWrapRef}
          aria-hidden={!toolbarVisible}
          style={
            toolbarDrag
              ? {
                  ...(isFloatingToolbar
                    ? { left: floatingToolbarX, top: floatingToolbarY }
                    : toolbarPos === 'bottom'
                      ? { bottom: BOTTOM_PAD, left: '50%' }
                      : {
                          top: TOP_PAD,
                          bottom: BOTTOM_PAD,
                          ...(toolbarLeftPx !== null
                            ? { left: toolbarLeftPx }
                            : { right: toolbarRightPx ?? EDGE_PAD }),
                        }),
                  transform:
                    toolbarPos === 'bottom'
                      ? `translate3d(calc(-50% + ${toolbarDrag.dx}px), ${toolbarDrag.dy}px, 0)`
                      : `translate3d(${toolbarDrag.dx}px, ${toolbarDrag.dy}px, 0)`,
                  transition: 'none',
                }
              : isFloatingToolbar
                ? {
                    left: floatingToolbarX,
                    top: floatingToolbarY,
                    transform: toolbarVisible
                      ? 'translate3d(0, 0, 0)'
                      : 'translate3d(0, -12px, 0)',
                  }
                : toolbarPos === 'bottom'
                  ? {
                      bottom: BOTTOM_PAD,
                      left: '50%',
                      transform: toolbarVisible
                        ? 'translate3d(-50%, 0, 0)'
                        : 'translate3d(-50%, 18px, 0)',
                    }
                  : {
                      top: TOP_PAD,
                      bottom: BOTTOM_PAD,
                      ...(toolbarLeftPx !== null
                        ? { left: toolbarLeftPx }
                        : { right: toolbarRightPx ?? EDGE_PAD }),
                      transform: toolbarVisible
                        ? 'translate3d(0, 0, 0)'
                        : toolbarPos === 'right'
                          ? 'translate3d(24px, 0, 0)'
                          : 'translate3d(-24px, 0, 0)',
                    }
          }
          className={`panel-motion ${
            isIsland || isFloatingToolbar || toolbarDrag ? 'fixed z-30' : 'absolute z-20'
          } ${
            toolbarVisible
              ? 'pointer-events-auto opacity-100'
              : 'pointer-events-none opacity-0'
          }`}
        >
          {toolbarNode}
        </div>

        {/* Animated Left Card (Layers / Assets / Task) */}
        <aside
          aria-hidden={!showLeftCard}
          style={{
            top: TOP_PAD,
            bottom: BOTTOM_PAD,
            width: LAYERS_W,
            ...(layersLeftPx !== null
              ? { left: layersLeftPx }
              : { right: layersRightPx ?? EDGE_PAD }),
            transform:
              panelDrag?.panel === 'layers'
                ? `translate3d(${panelDrag.dx}px, ${panelDrag.dy}px, 0)`
                : showLeftCard
                  ? 'translate3d(0, 0, 0)'
                  : layersSlotSide === 'right'
                    ? 'translate3d(28px, 0, 0)'
                    : 'translate3d(-28px, 0, 0)',
            ...(panelDrag?.panel === 'layers' ? { transition: 'none' } : {}),
          }}
          className={`panel-motion ${
            isIsland || panelDrag?.panel === 'layers' ? 'fixed z-20' : 'absolute z-20'
          } flex flex-col overflow-hidden ${sidePanelSurfaceCls} ${
            showLeftCard
              ? 'pointer-events-auto opacity-100'
              : 'pointer-events-none opacity-0'
          }`}
        >
          <div
            role="button"
            tabIndex={-1}
            aria-label="Переместить панель слоёв"
            title="Потяните за капсулу, чтобы переместить панель"
            onPointerDown={(e) => handlePanelGripPointerDown('layers', e)}
            className="group flex h-3.5 w-full shrink-0 cursor-grab touch-none items-center justify-center border-b border-ui-border-soft/50 active:cursor-grabbing"
          >
            <span className="h-1 w-9 rounded-full bg-paper-muted/35 transition-colors group-hover:bg-paper-accent" />
          </div>
          {leftCardContent}
          <div
            onPointerDown={(e) =>
              handlePanelResizePointerDown('layers', layersSlotSide, LAYERS_W, e)
            }
            onDoubleClick={() => updateSettings({ layersWidth: null })}
            title="Потяните, чтобы изменить ширину (двойной клик — сбросить)"
            className={`absolute top-0 bottom-0 z-10 w-1.5 cursor-col-resize transition-colors hover:bg-paper-accent/50 ${
              layersSlotSide === 'left' ? 'right-0' : 'left-0'
            }`}
          />
        </aside>

        {/* Animated Inspector Card */}
        <aside
          aria-hidden={!showRightCard}
          style={{
            top: TOP_PAD,
            bottom: BOTTOM_PAD,
            width: INSPECTOR_W,
            ...(inspectorLeftPx !== null
              ? { left: inspectorLeftPx }
              : { right: inspectorRightPx ?? EDGE_PAD }),
            transform:
              panelDrag?.panel === 'inspector'
                ? `translate3d(${panelDrag.dx}px, ${panelDrag.dy}px, 0)`
                : showRightCard
                  ? 'translate3d(0, 0, 0)'
                  : inspectorSlotSide === 'right'
                    ? 'translate3d(28px, 0, 0)'
                    : 'translate3d(-28px, 0, 0)',
            ...(panelDrag?.panel === 'inspector' ? { transition: 'none' } : {}),
          }}
          className={`panel-motion ${
            isIsland || panelDrag?.panel === 'inspector' ? 'fixed z-20' : 'absolute z-20'
          } flex flex-col overflow-hidden ${sidePanelSurfaceCls} ${
            showRightCard
              ? 'pointer-events-auto opacity-100'
              : 'pointer-events-none opacity-0'
          }`}
        >
          <div
            role="button"
            tabIndex={-1}
            aria-label="Переместить инспектор"
            title="Потяните за капсулу, чтобы переместить панель"
            onPointerDown={(e) => handlePanelGripPointerDown('inspector', e)}
            className="group flex h-3.5 w-full shrink-0 cursor-grab touch-none items-center justify-center border-b border-ui-border-soft/50 active:cursor-grabbing"
          >
            <span className="h-1 w-9 rounded-full bg-paper-muted/35 transition-colors group-hover:bg-paper-accent" />
          </div>
          {inspectorNode}
          <div
            onPointerDown={(e) =>
              handlePanelResizePointerDown(
                'inspector',
                inspectorSlotSide,
                INSPECTOR_W,
                e
              )
            }
            onDoubleClick={() => updateSettings({ inspectorWidth: null })}
            title="Потяните, чтобы изменить ширину (двойной клик — сбросить)"
            className={`absolute top-0 bottom-0 z-10 w-1.5 cursor-col-resize transition-colors hover:bg-paper-accent/50 ${
              inspectorSlotSide === 'left' ? 'right-0' : 'left-0'
            }`}
          />
        </aside>
      </div>

      {contextMenu && (
        <ContextMenu
          x={contextMenu.x}
          y={contextMenu.y}
          items={buildContextMenuModel({
            area: contextMenu.area,
            layerIds: contextMenu.layerIds,
            hasCopiedLayers: hasCopiedLayers(),
            hasGroupSelected: contextMenu.layerIds.some(
              (id) => findLayerById(scene.layers, id)?.type === 'group'
            ),
            aiDisabled,
          })}
          onAction={handleContextMenuAction}
          onClose={() => setContextMenu(null)}
        />
      )}

      {isFileDragHover && (
        <div className="pointer-events-none fixed inset-3 z-50 flex items-center justify-center rounded border border-dashed border-paper-accent bg-paper-bg/85">
          <div className="rounded border border-paper-border bg-paper-panel px-4 py-2 text-[13px] font-medium text-paper-ink">
            Отпустите PNG, JPEG, WebP или SVG для вставки на холст
          </div>
        </div>
      )}

      {showTutorialHint && (
        <div className="animate-rise fixed bottom-4 left-4 z-40 flex max-w-[calc(100vw-32px)] items-center gap-2 rounded border border-paper-border bg-paper-panel px-3 py-2 text-[12px] text-paper-ink">
          <BookOpen className="h-3.5 w-3.5 shrink-0 text-paper-accent" strokeWidth={1.75} />
          <span className="whitespace-nowrap">Не знаете с чего начать?</span>
          <button
            type="button"
            onClick={openTutorial}
            className="shrink-0 font-medium text-paper-accent hover:underline"
          >
            Открыть обучение
          </button>
          <button
            type="button"
            onClick={() => {
              setShowTutorialHint(false);
              const st = useSettingsStore.getState();
              if (!st.settings.tutorial.welcomeDismissed) {
                st.updateSettings({
                  tutorial: dismissTutorialWelcome(st.settings.tutorial),
                });
              }
            }}
            title="Скрыть"
            className="ml-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded text-paper-muted hover:bg-paper-hover hover:text-paper-ink"
          >
            <X className="h-3.5 w-3.5" strokeWidth={1.75} />
          </button>
        </div>
      )}

      {notice && (
        <div
          onClick={() => setNotice(null)}
          className="animate-rise fixed bottom-4 left-1/2 z-40 -translate-x-1/2 cursor-pointer rounded-xl border border-ui-border-soft bg-ui-elevated px-3.5 py-2 text-[12px] font-medium text-paper-ink ui-surface-shadow"
        >
          {notice}
        </div>
      )}

      <CommandBar
        isOpen={!aiDisabled && isCommandBarOpen}
        preflightTrigger={preflightTrigger}
        onPreflightConsumed={() => setPreflightTrigger(0)}
        onClose={closeCommandBar}
        onOpenSettings={(tab) => {
          setIsCommandBarOpen(false);
          openSettingsTab(tab ?? null);
        }}
      />

      {!aiDisabled && <AiTaskIndicator onOpen={openCommandBar} />}

      <StartModal
        isOpen={isStartModalOpen}
        initialTab={startModalInitialTab}
        currentScene={scene}
        onClose={() => {
          setIsStartModalOpen(false);
          setStartModalInitialTab('digital');
        }}
        onCreateDocument={handleCreateDocument}
        onOpenProject={requestOpenProject}
        onRestoreDraft={handleRestoreDraft}
        onOpenTutorial={openTutorial}
        onOpenTask={(task: LocusTask) => {
          activateLoadedTask(task);
          setIsStartModalOpen(false);
          requestAnimationFrame(() => {
            canvasRef.current?.fitArtboard();
          });
          showNotice(`Задание «${task.title}» открыто`);
        }}
        onOpenDemoScene={(demoScene: Scene) => {
          useTaskStore.getState().closeTask();
          loadScene(structuredClone(demoScene));
          setIsStartModalOpen(false);
          requestAnimationFrame(() => {
            canvasRef.current?.fitArtboard();
          });
          showNotice(`Демо «${demoScene.name}» открыто`);
        }}
        onCreateTaskInBuilder={() => {
          setIsStartModalOpen(false);
          setEditingTaskForBuilder(null);
          setTaskBuilderOpen(true);
        }}
        onEditTaskInBuilder={(task: LocusTask) => {
          setIsStartModalOpen(false);
          setEditingTaskForBuilder(task);
          setTaskBuilderOpen(true);
        }}
        onNotice={showNotice}
      />

      <SettingsModal
        isOpen={isSettingsModalOpen}
        initialTab={settingsInitialTab}
        onClose={() => {
          setIsSettingsModalOpen(false);
          setSettingsInitialTab(null);
        }}
        onRestoreDraft={handleRestoreDraft}
        onOpenTutorial={openTutorial}
      />

      <TutorialModal />

      <TutorialSpotlight
        onEnsurePanel={(panel) => {
          if (panel === 'toolbar') setShowToolbar(true);
          else if (panel === 'layers') setShowLayers(true);
          else if (panel === 'inspector') setShowInspector(true);
        }}
      />

      <RasterExportModal
        isOpen={rasterExportOpen}
        scene={scene}
        selectedIds={selectedIds}
        activeArtboardId={activeArtboardId}
        initialFormat={rasterExportFormat}
        initialScope={rasterExportScope}
        onClose={() => setRasterExportOpen(false)}
        onExported={(target) => showNotice(`Экспортировано: ${target}`)}
        onError={(msg) => showNotice(msg)}
      />

      <PrintExportModal
        isOpen={printExportOpen}
        scene={scene}
        activeArtboardId={activeArtboardId}
        onClose={() => setPrintExportOpen(false)}
        onExported={(target) => showNotice(`Экспортирован печатный PDF: ${target}`)}
        onError={(msg) => showNotice(msg)}
      />

      <PreflightModal
        isOpen={preflightOpen}
        scene={scene}
        activeArtboardId={activeArtboardId}
        onClose={() => setPreflightOpen(false)}
        onFocusLayer={(layerId) => {
          setSelectedIds([layerId]);
          setSelectedNode(null);
          requestAnimationFrame(() => {
            canvasRef.current?.zoomToSelection();
          });
        }}
        onFixPureBlack={(layerId) => {
          updateLayers([layerId], { fill: '#000000' });
          showNotice('Применён чистый чёрный 100% Black (0/0/0/100)');
        }}
        onOutlineAllText={async (ids) => {
          await handleConvertToOutlines(ids);
          showNotice('Текст переведён в кривые');
        }}
        onOpenPrintExport={openPrintExport}
      />

      <TaskBuilderModal
        isOpen={taskBuilderOpen}
        currentScene={scene}
        editingTask={editingTaskForBuilder}
        onClose={() => {
          setTaskBuilderOpen(false);
          setEditingTaskForBuilder(null);
        }}
        onSaveToLibrary={(task) => {
          const saved = useEducationLibraryStore.getState().saveTask(task);
          showNotice(`Задание «${saved.title}» сохранено в практикум`);
        }}
        onSaved={(target) => showNotice(`Задание сохранено: ${target}`)}
        onError={showNotice}
      />

      <UnsavedChangesModal
        isOpen={isUnsavedOpen}
        documentName={scene.name}
        isSaving={isSavingBeforeAction}
        onCancel={cancelUnsaved}
        onDiscard={() => void resolveUnsaved('discard')}
        onSave={() => void resolveUnsaved('save')}
      />

      <EffectModal
        target={effectModalTarget}
        layers={selectedLayers}
        onClose={() => setEffectModalTarget(null)}
        onApply={(ids, patch) => {
          updateLayerEffects(ids, patch);
        }}
      />
    </div>
  );
}

export default App;
