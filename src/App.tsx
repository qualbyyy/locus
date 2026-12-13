import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { useAutosaveGuard } from './app/useAutosaveGuard';
import { resetLaunchFileCacheForTest, useFileHandlers } from './app/useFileHandlers';
import { useGlobalShortcuts } from './app/useGlobalShortcuts';
import { useMcpBridge } from './app/useMcpBridge';
import { useMenuModel } from './app/useMenuModel';
import { copySelectedLayers, hasCopiedLayers, pasteLayers } from './core/clipboard';
import type { VectorSaveFormat } from './core/documentFile';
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
  createFrameLayer,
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
  moveLayerTo,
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
import { getActiveArtboard, getSceneArtboards } from './core/artboards';
import { findLayerById, flattenLayers, getParentGroupId } from './core/layerTree';
import {
  PERFORMANCE_TIER_LABELS,
  resolvePerformanceConfig,
} from './core/performance';
import { tidyUpLayers } from './core/smartSelection';
import { formatDimensions } from './core/units';
import {
  isAiDisabled,
  isClassroomModeActive,
  useRuntimePolicyStore,
} from './core/runtimePolicy';
import {
  uiScaleToTier,
  useSettingsStore,
  type ToolbarOrientation,
  type ToolbarPosition,
} from './core/settings';
import { useCanRedo, useCanUndo, useEditorStore } from './core/store';
import type { Artboard, DocumentUnit, PrintSettings, Scene } from './core/types';
import type { BooleanOp } from './engine/booleans';
import { getRasterEffectCacheStats } from './engine/effects/rasterEffectCache';
import type { ImageTraceOptions } from './engine/imageTrace';
import { isCanvasZoomWheel } from './engine/zoom';
import { PaperCanvas, type PaperCanvasHandle } from './engine/PaperCanvas';
import { AiTaskIndicator } from './ui/AiTaskIndicator';
import { CanvasHintBar } from './ui/CanvasHintBar';
import { ContextMenu } from './ui/ContextMenu';
import { isVectorEffectKind, type EffectTarget } from './ui/inspector/EffectControls';
import { HomeScreen, type HomeSectionId } from './ui/HomeScreen';
import { Inspector } from './ui/Inspector';
import { LayersPanel } from './ui/LayersPanel';
import type { SettingsTabId } from './ui/SettingsModal';
import { Toolbar } from './ui/Toolbar';
import { TopBar } from './ui/TopBar';
import { UnsavedChangesModal } from './ui/UnsavedChangesModal';
import { DemoLockedModal } from './ui/DemoLockedModal';
import { WebWelcomeModal } from './ui/WebWelcomeModal';
import { IS_WEB_DEMO, isTauri, pickOpenFiles } from './platform/io';
import { loadReviewBatchFromFiles } from './education/reviewBatch';
import { useReviewStore } from './education/reviewStore';
import { evaluateTask } from './education/taskEvaluator';
import { useEducationLibraryStore } from './education/libraryStore';
import { activateLoadedTask, useTaskStore } from './education/taskStore';
import type { LocusTask } from './education/taskTypes';
import { dismissTutorialWelcome } from './tutorial/progress';
import { useTutorialStore } from './tutorial/store';
import type { TutorialTargetId } from './tutorial/targets';

const CommandBar = lazy(() =>
  import('./ui/CommandBar').then((m) => ({ default: m.CommandBar }))
);
const EffectModal = lazy(() =>
  import('./ui/inspector/EffectModal').then((m) => ({ default: m.EffectModal }))
);
const PreflightModal = lazy(() =>
  import('./ui/PreflightModal').then((m) => ({ default: m.PreflightModal }))
);
const PrintExportModal = lazy(() =>
  import('./ui/PrintExportModal').then((m) => ({ default: m.PrintExportModal }))
);
const RasterExportModal = lazy(() =>
  import('./ui/RasterExportModal').then((m) => ({ default: m.RasterExportModal }))
);
const VectorExportModal = lazy(() =>
  import('./ui/VectorExportModal').then((m) => ({ default: m.VectorExportModal }))
);
const SnapshotsModal = lazy(() =>
  import('./ui/SnapshotsModal').then((m) => ({ default: m.SnapshotsModal }))
);
const RecolorModal = lazy(() =>
  import('./ui/RecolorModal').then((m) => ({ default: m.RecolorModal }))
);
const BatchExportModal = lazy(() =>
  import('./ui/BatchExportModal').then((m) => ({ default: m.BatchExportModal }))
);
const QrCodeModal = lazy(() =>
  import('./ui/QrCodeModal').then((m) => ({ default: m.QrCodeModal }))
);
const FindReplacePanel = lazy(() =>
  import('./ui/FindReplacePanel').then((m) => ({ default: m.FindReplacePanel }))
);
const SubmitWorkModal = lazy(() =>
  import('./ui/education/SubmitWorkModal').then((m) => ({ default: m.SubmitWorkModal }))
);
const TaskBuilderModal = lazy(() =>
  import('./ui/education/TaskBuilderModal').then((m) => ({ default: m.TaskBuilderModal }))
);
const TaskPanel = lazy(() =>
  import('./ui/education/TaskPanel').then((m) => ({ default: m.TaskPanel }))
);
const TeacherReviewPanel = lazy(() =>
  import('./ui/education/TeacherReviewPanel').then((m) => ({
    default: m.TeacherReviewPanel,
  }))
);
const TutorialSpotlight = lazy(() =>
  import('./ui/tutorial/TutorialSpotlight').then((m) => ({
    default: m.TutorialSpotlight,
  }))
);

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
  const isDirty = useEditorStore((s) => s.isDirty);
  const trimView = useEditorStore((s) => s.trimView);
  const setTrimView = useEditorStore((s) => s.setTrimView);
  const activeArtboardId = useEditorStore((s) => s.activeArtboardId);
  const editingGroupId = useEditorStore((s) => s.editingGroupId);
  const isAcademyOpen = useTutorialStore((state) => state.isAcademyOpen);
  const hasTutorialHighlight = useTutorialStore((state) => state.highlight !== null);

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
  const aiDisabled = isAiDisabled(runtimePolicy, settings.hideAi, settings.aiLockHash);
  const classroomMode = isClassroomModeActive(runtimePolicy);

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

  const [isHomeOpen, setIsHomeOpen] = useState(() => isTauri());
  const [homeSection, setHomeSection] = useState<HomeSectionId>('home');
  const openHomeSection = useCallback((section: HomeSectionId) => {
    if (section === 'tutorial') {
      useTutorialStore.getState().openAcademy();
    } else {
      useTutorialStore.getState().closeAcademy();
    }
    setHomeSection(section);
    setIsHomeOpen(true);
  }, []);
  const setIsStartModalOpen = useCallback((open: boolean) => {
    if (open) {
      useTutorialStore.getState().closeAcademy();
      setHomeSection('create');
      setIsHomeOpen(true);
    } else {
      useTutorialStore.getState().closeAcademy();
      setIsHomeOpen(false);
    }
  }, []);
  const [isWebWelcomeOpen, setIsWebWelcomeOpen] = useState(() => !isTauri());
  const [lockedFeatureName, setLockedFeatureName] = useState<string | null>(null);
  const [editingTaskForBuilder, setEditingTaskForBuilder] = useState<LocusTask | null>(null);
  const [activeSettingsTab, setActiveSettingsTab] =
    useState<SettingsTabId>('appearance');
  const [isCommandBarOpen, setIsCommandBarOpen] = useState(false);
  const [preflightTrigger, setPreflightTrigger] = useState(0);
  const [rasterExportOpen, setRasterExportOpen] = useState(false);
  const [vectorExportFormat, setVectorExportFormat] = useState<VectorSaveFormat | null>(null);
  const [snapshotsOpen, setSnapshotsOpen] = useState(false);
  const [batchExportOpen, setBatchExportOpen] = useState(false);
  const [printExportOpen, setPrintExportOpen] = useState(false);
  const [preflightOpen, setPreflightOpen] = useState(false);
  const [taskBuilderOpen, setTaskBuilderOpen] = useState(false);
  const [submitWorkOpen, setSubmitWorkOpen] = useState(false);
  const [qrModalOpen, setQrModalOpen] = useState(false);
  const [findReplaceOpen, setFindReplaceOpen] = useState(false);
  const [recolorOpen, setRecolorOpen] = useState(false);
  const [rasterExportFormat, setRasterExportFormat] = useState<'png' | 'jpg' | 'webp'>('png');
  const [rasterExportScope, setRasterExportScope] =
    useState<'artboard' | 'selection'>('artboard');
  const [focusedEffect, setFocusedEffect] = useState<EffectTarget | null>(null);
  const [effectModalTarget, setEffectModalTarget] = useState<EffectTarget | null>(null);
  const [showToolbar, setShowToolbar] = useState(true);
  const [showLayers, setShowLayers] = useState(true);
  const [showInspector, setShowInspector] = useState(true);
  const [panelsCollapsed, setPanelsCollapsed] = useState(false);
  const [presentationMode, setPresentationMode] = useState(false);
  const [leftPanelTab, setLeftPanelTab] = useState<'layers' | 'assets' | 'task' | 'review'>('layers');
  const [outlineMode, setOutlineMode] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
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
  const [toolbarSkipMotion, setToolbarSkipMotion] = useState(false);

  const [viewportSize, setViewportSize] = useState(() => ({
    w: typeof window !== 'undefined' ? window.innerWidth : 1280,
    h: typeof window !== 'undefined' ? window.innerHeight : 800,
  }));

  const [panelDrag, setPanelDrag] = useState<{
    panel: 'layers' | 'inspector';
    dx: number;
    dy: number;
    targetArrangement: 'standard' | 'swapped';
  } | null>(null);

  const [panelResizePreview, setPanelResizePreview] = useState<{
    panel: 'layers' | 'inspector';
    width: number;
  } | null>(null);

  const canvasRef = useRef<PaperCanvasHandle | null>(null);
  const toolbarWrapRef = useRef<HTMLDivElement | null>(null);
  const toolbarMotionRafRef = useRef<number | null>(null);
  const noticeTimerRef = useRef<number | null>(null);
  const lastWorkInteractionRef = useRef<number>(Date.now());

  useEffect(() => {
    const markInteraction = () => {
      lastWorkInteractionRef.current = Date.now();
    };
    window.addEventListener('pointerdown', markInteraction, { passive: true });
    window.addEventListener('keydown', markInteraction, { passive: true });
    window.addEventListener('wheel', markInteraction, { passive: true });
    const timer = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
      if (useReviewStore.getState().isReviewReadOnly) return;
      if (Date.now() - lastWorkInteractionRef.current < 60_000) {
        useEditorStore.getState().tickActiveWorkTime(5);
      }
    }, 5_000);
    return () => {
      window.removeEventListener('pointerdown', markInteraction);
      window.removeEventListener('keydown', markInteraction);
      window.removeEventListener('wheel', markInteraction);
      window.clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    const onResize = () => {
      setViewportSize({ w: window.innerWidth, h: window.innerHeight });
    };
    window.addEventListener('resize', onResize);
    return () => {
      window.removeEventListener('resize', onResize);
      if (toolbarMotionRafRef.current !== null) {
        cancelAnimationFrame(toolbarMotionRafRef.current);
      }
    };
  }, []);

  const openSettingsTab = useCallback((tab: SettingsTabId | null = null) => {
    useTutorialStore.getState().closeAcademy();
    if (tab) {
      setActiveSettingsTab(tab);
    }
    setHomeSection('settings');
    setIsHomeOpen(true);
  }, []);

  const toggleSettingsModal = useCallback(() => {
    if (isHomeOpen && homeSection === 'settings') {
      setIsHomeOpen(false);
      return;
    }
    useTutorialStore.getState().closeAcademy();
    setHomeSection('settings');
    setIsHomeOpen(true);
  }, [homeSection, isHomeOpen]);

  const togglePanelsCollapse = useCallback(() => {
    setPanelsCollapsed((prev) => !prev);
  }, []);

  const togglePresentationMode = useCallback(() => {
    setPresentationMode((prev) => !prev);
  }, []);

  const exitPresentationMode = useCallback(() => {
    setPresentationMode(false);
  }, []);

  useEffect(() => {
    if (activeTask && isTaskPanelOpen) {
      setLeftPanelTab('task');
    } else if (!activeTask) {
      setLeftPanelTab((prev) => (prev === 'task' ? 'layers' : prev));
    }
  }, [activeTask, isTaskPanelOpen]);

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
    const st = useSettingsStore.getState();
    if (!st.settings.tutorial.welcomeDismissed) {
      st.updateSettings({
        tutorial: dismissTutorialWelcome(st.settings.tutorial),
      });
    }
    useTutorialStore.getState().openAcademy();
    setHomeSection('tutorial');
    setIsHomeOpen(true);
  }, []);

  const toggleTutorial = useCallback(() => {
    if (isHomeOpen && homeSection === 'tutorial') {
      useTutorialStore.getState().closeAcademy();
      setIsHomeOpen(false);
      return;
    }
    openTutorial();
  }, [homeSection, isHomeOpen, openTutorial]);

  const handleStartLiveTutorialStep = useCallback(
    (targetId: TutorialTargetId | null, stepId: string) => {
      setPresentationMode(false);
      setIsHomeOpen(false);
      useTutorialStore.getState().highlightTarget(targetId, stepId);
    },
    []
  );

  useEffect(() => {
    if (hasTutorialHighlight) {
      setPresentationMode(false);
      setIsHomeOpen(false);
    }
  }, [hasTutorialHighlight]);

  useEffect(() => {
    void useSettingsStore.getState().loadSettings();
    void useRuntimePolicyStore.getState().loadRuntimePolicy();
    void useEducationLibraryStore.getState().loadLibrary();
  }, []);

  useEffect(() => {
    if (reviewFocusKey) {
      setLeftPanelTab('review');
      setPanelsCollapsed(false);
      setShowLayers(true);
    } else {
      setLeftPanelTab((prev) => (prev === 'review' ? 'layers' : prev));
    }
  }, [reviewFocusKey]);

  useEffect(() => {
    if (activePinId && activeSubmission) {
      setLeftPanelTab('review');
      setPanelsCollapsed(false);
      setShowLayers(true);
    }
  }, [activePinId, activeSubmission]);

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

  useEffect(() => {
    let lastToastAt = 0;
    const notifyError = (rawMessage: string) => {
      if (/ResizeObserver loop/i.test(rawMessage)) return;
      const now = Date.now();
      if (now - lastToastAt < 4000) return;
      lastToastAt = now;
      const clean = rawMessage.trim().slice(0, 90);
      showNotice(clean ? `Ошибка: ${clean}` : 'Произошла непредвиденная ошибка');
    };

    const handleWindowError = (event: ErrorEvent) => {
      const msg = event.error instanceof Error ? event.error.message : event.message || '';
      console.error('[GlobalError]', event.error ?? msg);
      notifyError(msg);
    };

    const handleUnhandledRejection = (event: PromiseRejectionEvent) => {
      const reason = event.reason;
      const msg =
        reason instanceof Error
          ? reason.message
          : typeof reason === 'string'
            ? reason
            : 'Необработанная ошибка промиса';
      console.error('[UnhandledRejection]', reason);
      notifyError(msg);
    };

    window.addEventListener('error', handleWindowError);
    window.addEventListener('unhandledrejection', handleUnhandledRejection);
    return () => {
      window.removeEventListener('error', handleWindowError);
      window.removeEventListener('unhandledrejection', handleUnhandledRejection);
    };
  }, [showNotice]);

  const openRasterExport = useCallback(
    (format: 'png' | 'jpg' | 'webp', scope: 'artboard' | 'selection' = 'artboard') => {
      setRasterExportScope(scope);
      setRasterExportFormat(format);
      setRasterExportOpen(true);
    },
    []
  );

  const openPrintExport = useCallback(() => {
    if (!isTauri()) {
      setLockedFeatureName('Печатный PDF (для типографии)');
      return;
    }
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

  useMcpBridge();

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

  const {
    isFileDragHover,
    handleOpenRecentProject,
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
    setIsHomeOpen,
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
      if (isCanvasZoomWheel(event)) {
        event.preventDefault();
      }
    };
    const preventGesture = (event: Event) => {
      event.preventDefault();
    };

    window.addEventListener('wheel', preventWebviewZoom, {
      passive: false,
      capture: true,
    });
    window.addEventListener('gesturestart', preventGesture, { passive: false });
    window.addEventListener('gesturechange', preventGesture, { passive: false });
    window.addEventListener('gestureend', preventGesture, { passive: false });
    return () => {
      window.removeEventListener('wheel', preventWebviewZoom, { capture: true });
      window.removeEventListener('gesturestart', preventGesture);
      window.removeEventListener('gesturechange', preventGesture);
      window.removeEventListener('gestureend', preventGesture);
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
      useTutorialStore.getState().closeAcademy();
      setIsHomeOpen(false);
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
    screenCount?: number;
    foldLines?: import('./core/types').FoldLine[];
  }) => {
    useTaskStore.getState().closeTask();
    useReviewStore.getState().closeReview();
    useTutorialStore.getState().closeAcademy();
    resetDocument(opts);
    setIsHomeOpen(false);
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
        Pick<
          Artboard,
          | 'name'
          | 'x'
          | 'y'
          | 'width'
          | 'height'
          | 'background'
          | 'layoutGrid'
          | 'foldLines'
          | 'compositionOverlay'
        >
      > & { dpi?: number; unit?: DocumentUnit; print?: PrintSettings }
    ) => {
      const abPatch: Partial<
        Pick<
          Artboard,
          | 'name'
          | 'x'
          | 'y'
          | 'width'
          | 'height'
          | 'background'
          | 'layoutGrid'
          | 'foldLines'
          | 'compositionOverlay'
        >
      > = {};
      if (patch.name !== undefined) abPatch.name = patch.name;
      if (patch.x !== undefined) abPatch.x = patch.x;
      if (patch.y !== undefined) abPatch.y = patch.y;
      if (patch.width !== undefined) abPatch.width = patch.width;
      if (patch.height !== undefined) abPatch.height = patch.height;
      if (patch.background !== undefined) abPatch.background = patch.background;
      if (patch.layoutGrid !== undefined) abPatch.layoutGrid = patch.layoutGrid;
      if (patch.foldLines !== undefined) abPatch.foldLines = patch.foldLines;
      if (patch.compositionOverlay !== undefined) {
        abPatch.compositionOverlay = patch.compositionOverlay;
      }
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

  const openSaveAsModal = useCallback((format: VectorSaveFormat = 'locus') => {
    setVectorExportFormat(format);
  }, []);

  const { isSpacePanning } = useGlobalShortcuts({
    canvasRef,
    isStartModalOpen: isHomeOpen,
    isAcademyOpen,
    isCommandBarOpen,
    rasterExportOpen,
    vectorExportOpen: vectorExportFormat !== null,
    printExportOpen,
    preflightOpen,
    qrModalOpen,
    findReplaceOpen,
    recolorOpen,
    snapshotsOpen,
    batchExportOpen,
    taskBuilderOpen,
    submitWorkOpen,
    presentationMode,
    togglePresentationMode,
    exitPresentationMode,
    openFindReplace: () => setFindReplaceOpen(true),
    aiDisabled,
    isUnsavedOpen,
    effectModalTarget,
    setActiveTool,
    setSelectedIds,
    setSelectedNode,
    setEditingGroupId,
    setOutlineMode,
    setNotice,
    openTutorial: toggleTutorial,
    toggleSettingsModal,
    openCommandBar,
    openRasterExport,
    openVectorExport: () => openSaveAsModal('locus'),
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
  }, [guardUnsaved, showNotice]);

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
  }, [showNotice]);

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
    trimView,
    presentationMode,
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
    openSaveAsModal,
    openSnapshotsModal: () => setSnapshotsOpen(true),
    openBatchExportModal: () => setBatchExportOpen(true),
    openQrModal: () => setQrModalOpen(true),
    openFindReplace: () => setFindReplaceOpen(true),
    openRecolor: () => setRecolorOpen(true),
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
    onToggleTrimView: () => setTrimView(!trimView),
    onTogglePresentationMode: togglePresentationMode,
    setShowToolbar,
    setShowLayers,
    openCommandBar,
    handleRunPreflight,
    openTaskBuilder: () => {
      setEditingTaskForBuilder(null);
      setTaskBuilderOpen(true);
    },
    openLibraryManager: () => {
      openHomeSection('practicum');
    },
    toggleTaskPanel: () => setTaskPanelOpen(!isTaskPanelOpen),
    openSubmitWork: () => setSubmitWorkOpen(true),
    openReviewBatch: handleOpenReviewBatch,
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
    const targetEl = event.target as HTMLElement | null;
    const editableElement = findEditableElement(targetEl);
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
    const row = targetEl?.closest('[data-layer-id]');
    const rowId =
      row instanceof HTMLElement ? row.dataset.layerId ?? null : null;
    if (rowId) {
      const current = useEditorStore.getState().selectedIds;
      const layerIds = current.includes(rowId) ? current : [rowId];
      setContextMenu({
        x: event.clientX,
        y: event.clientY,
        area: 'layer',
        layerIds,
        editableElement: null,
      });
      return;
    }
    if (targetEl?.closest('[data-tour="toolbar.root"]')) {
      setContextMenu({
        x: event.clientX,
        y: event.clientY,
        area: 'toolbar',
        layerIds: [],
        editableElement: null,
      });
      return;
    }
    if (targetEl?.closest('header')) {
      setContextMenu({
        x: event.clientX,
        y: event.clientY,
        area: 'topbar',
        layerIds: [],
        editableElement: null,
      });
      return;
    }
    setContextMenu(null);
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
        case 'recolor':
          if (ids.length > 0 && !ids.every((id) => useEditorStore.getState().selectedIds.includes(id))) {
            setSelectedIds(ids);
          }
          setRecolorOpen(true);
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
        case 'toolbarLeft':
          updateSettings({ toolbarPosition: 'left' });
          return;
        case 'toolbarRight':
          updateSettings({ toolbarPosition: 'right' });
          return;
        case 'toolbarFloat':
          updateSettings({
            toolbarPosition: 'floating',
            toolbarFloatingPos: settings.toolbarFloatingPos ?? { x: 16, y: 84 },
          });
          return;
        case 'toolbarFlipOrientation': {
          const cur = settings.toolbarFloatingOrientation ?? 'vertical';
          updateSettings({
            toolbarFloatingOrientation: cur === 'horizontal' ? 'vertical' : 'horizontal',
          });
          return;
        }
        case 'toggleToolbar':
          setShowToolbar((v) => !v);
          return;
        case 'toggleLayers':
          setShowLayers((v) => !v);
          return;
        case 'toggleInspector':
          setShowInspector((v) => !v);
          return;
        case 'resetLayout':
          updateSettings({
            panelArrangement: 'standard',
            toolbarPosition: 'left',
            uiScale: 100,
            layersWidth: null,
            inspectorWidth: null,
          });
          setShowToolbar(true);
          setShowLayers(true);
          setShowInspector(true);
          setPanelsCollapsed(false);
          return;
        case 'openSettings':
          openSettingsTab(null);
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
      openSettingsTab,
      settings.toolbarFloatingOrientation,
      settings.toolbarFloatingPos,
      showNotice,
      updateSettings,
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

  const showLeftCard =
    !presentationMode &&
    !panelsCollapsed &&
    (showLayers ||
      (Boolean(activeTask) && isTaskPanelOpen) ||
      (Boolean(activeSubmission) && isReviewPanelOpen));
  const showRightCard = !presentationMode && !panelsCollapsed && showInspector;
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

  const memoArtboards = useMemo(() => getSceneArtboards(scene), [scene]);
  const handleSelectArtboardFromPanel = useCallback((id: string) => {
    setActiveArtboardId(id);
    canvasRef.current?.focusArtboard(id);
  }, [setActiveArtboardId]);
  const handleAddArtboardFromPanel = useCallback(
    (preset?: { name: string; width: number; height: number }) => {
      const created = preset
        ? addArtboard({
            name: preset.name,
            width: preset.width,
            height: preset.height,
          })
        : addArtboard();
      requestAnimationFrame(() => {
        canvasRef.current?.focusArtboard(created.id);
      });
      showNotice(`Добавлен экран «${created.name}»`);
    },
    [showNotice]
  );
  const handleDuplicateArtboardFromPanel = useCallback(
    (id: string) => {
      const created = duplicateArtboard(id, true);
      if (created) {
        requestAnimationFrame(() => {
          canvasRef.current?.focusArtboard(created.id);
        });
        showNotice(`Дублирован экран «${created.name}»`);
      }
    },
    [showNotice]
  );
  const handleDeleteArtboardFromPanel = useCallback(
    (id: string) => {
      if (deleteArtboard(id)) {
        showNotice('Экран удалён');
      }
    },
    [showNotice]
  );
  const handleToggleLayerVisible = useCallback((id: string) => {
    const target = findLayerById(useEditorStore.getState().scene.layers, id);
    if (target) updateLayers([id], { visible: !target.visible });
  }, []);
  const handleToggleLayerLocked = useCallback((id: string) => {
    const target = findLayerById(useEditorStore.getState().scene.layers, id);
    if (target) updateLayers([id], { locked: !target.locked });
  }, []);
  const handleRenameLayer = useCallback((id: string, name: string) => {
    updateLayers([id], { name });
  }, []);
  const handleMoveLayer = useCallback(
    (id: string, dir: 'up' | 'down', toExtreme?: boolean) => {
      reorderLayer(
        id,
        toExtreme
          ? dir === 'up'
            ? 'front'
            : 'back'
          : dir === 'up'
            ? 'forward'
            : 'backward'
      );
    },
    []
  );
  const handleDeleteLayerById = useCallback((id: string) => {
    deleteLayers([id]);
  }, []);
  const handleReleaseMaskById = useCallback((maskId: string) => {
    releaseClipMask(maskId);
  }, []);
  const handleGroupSelectedLayers = useCallback(() => {
    handleGroupLayers(useEditorStore.getState().selectedIds);
  }, [handleGroupLayers]);
  const handleCreateClipMaskSelected = useCallback(() => {
    handleCreateClipMask(useEditorStore.getState().selectedIds);
  }, [handleCreateClipMask]);

  const leftCardContent = (
    <>
      <div className="ui-seg-track mx-2 mt-2 flex shrink-0 items-stretch gap-1 rounded-lg p-0.5">
        <button
          type="button"
          onClick={() => setLeftPanelTab('layers')}
          className={`flex min-h-7 min-w-0 flex-1 items-center justify-center rounded-md px-1.5 py-1 text-[11px] font-medium leading-tight whitespace-nowrap transition-colors ${
            leftPanelTab === 'layers'
              ? 'ui-seg-active'
              : 'text-paper-muted hover:text-paper-ink'
          }`}
        >
          <span className="truncate">Слои</span>
        </button>
        <button
          type="button"
          onClick={() => setLeftPanelTab('assets')}
          title={
            masterComponents.length > 0
              ? `Ассеты (${masterComponents.length})`
              : 'Ассеты'
          }
          className={`flex min-h-7 min-w-0 flex-1 items-center justify-center rounded-md px-1.5 py-1 text-[11px] font-medium leading-tight whitespace-nowrap transition-colors ${
            leftPanelTab === 'assets'
              ? 'ui-seg-active'
              : 'text-paper-muted hover:text-paper-ink'
          }`}
        >
          <span className="truncate">
            Ассеты{masterComponents.length > 0 ? ` (${masterComponents.length})` : ''}
          </span>
        </button>
        {activeTask && (
          <button
            type="button"
            title={`Задание (${activeTaskSummary?.passed ?? 0}/${activeTaskSummary?.total ?? 0})`}
            onClick={() => {
              setTaskPanelOpen(true);
              setLeftPanelTab('task');
            }}
            className={`flex min-h-7 min-w-0 flex-1 items-center justify-center rounded-md px-1.5 py-1 text-[11px] font-medium leading-tight whitespace-nowrap transition-colors ${
              leftPanelTab === 'task'
                ? 'ui-seg-active'
                : 'text-paper-muted hover:text-paper-ink'
            }`}
          >
            <span className="truncate">Задание</span>
          </button>
        )}
        {activeSubmission && (
          <button
            type="button"
            onClick={() => {
              useReviewStore.getState().setPanelOpen(true);
              setLeftPanelTab('review');
            }}
            className={`flex min-h-7 min-w-0 flex-1 items-center justify-center rounded-md px-1.5 py-1 text-[11px] font-medium leading-tight whitespace-nowrap transition-colors ${
              leftPanelTab === 'review'
                ? 'ui-seg-active'
                : 'text-paper-muted hover:text-paper-ink'
            }`}
          >
            <span className="truncate">Проверка</span>
          </button>
        )}
      </div>

      {activeSubmission && leftPanelTab === 'review' ? (
        <Suspense fallback={null}>
          <TeacherReviewPanel
            scene={scene}
            onNotice={showNotice}
            onFocusPoint={(x, y) => {
              canvasRef.current?.focusPoint(x, y);
            }}
            onReworkTask={handleReworkSubmission}
            onAfterBatchSwitch={() => {
              requestAnimationFrame(() => {
                canvasRef.current?.fitArtboard();
              });
            }}
            onFocusLayer={(layerId) => {
              setSelectedIds([layerId]);
              setSelectedNode(null);
              requestAnimationFrame(() => {
                canvasRef.current?.zoomToSelection();
              });
            }}
          />
        </Suspense>
      ) : activeTask && leftPanelTab === 'task' ? (
        <Suspense fallback={null}>
          <TaskPanel
            scene={scene}
            embedded
            onRunPreflight={handleRunPreflight}
            onOpenDocSetup={() => {
              deselectAllLayers();
              setPanelsCollapsed(false);
              setShowInspector(true);
              requestAnimationFrame(() => {
                const scroller = document.querySelector(
                  '[data-tour="inspector.root"] .panel-scroll'
                );
                if (scroller instanceof HTMLElement) {
                  scroller.scrollTop = 0;
                }
              });
              showNotice('Параметры листа открыты в Инспекторе справа');
            }}
            onOpenInspector={() => {
              setPanelsCollapsed(false);
              setShowInspector(true);
            }}
            onOpenLayers={() => {
              setPanelsCollapsed(false);
              setShowLayers(true);
              setLeftPanelTab('layers');
            }}
            onNotice={showNotice}
          />
        </Suspense>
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
          artboards={memoArtboards}
          activeArtboardId={activeArtboardId}
          selectedIds={selectedIds}
          editingGroupId={editingGroupId}
          onSelectArtboard={handleSelectArtboardFromPanel}
          onAddArtboard={handleAddArtboardFromPanel}
          onDuplicateArtboard={handleDuplicateArtboardFromPanel}
          onDeleteArtboard={handleDeleteArtboardFromPanel}
          onSelectLayer={handleSelectLayer}
          onEnterGroup={handleEnterGroup}
          onToggleVisible={handleToggleLayerVisible}
          onToggleLocked={handleToggleLayerLocked}
          onRenameLayer={handleRenameLayer}
          onMoveLayer={handleMoveLayer}
          onMoveLayerTo={moveLayerTo}
          onDeleteLayer={handleDeleteLayerById}
          onDeleteSelected={deleteLayers}
          onReleaseMask={handleReleaseMaskById}
          onGroupSelected={handleGroupSelectedLayers}
          onCreateClipMask={handleCreateClipMaskSelected}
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
      onOpenRecolor={() => setRecolorOpen(true)}
    />
  );

  const isFloatingToolbar = settings.toolbarPosition === 'floating';
  const toolbarOrientation: ToolbarOrientation = isFloatingToolbar
    ? settings.toolbarFloatingOrientation
    : 'vertical';

  const floatingToolbarX = useMemo(
    () => Math.max(12, Math.min(viewportSize.w - 64, settings.toolbarFloatingPos.x)),
    [settings.toolbarFloatingPos.x, viewportSize.w]
  );
  const floatingToolbarY = useMemo(
    () => Math.max(52, Math.min(viewportSize.h - 64, settings.toolbarFloatingPos.y)),
    [settings.toolbarFloatingPos.y, viewportSize.h]
  );

  const handleToolbarGripPointerDown = useCallback(
    (e: ReactPointerEvent<HTMLDivElement>) => {
      if (e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();

      const startX = e.clientX;
      const startY = e.clientY;
      const originRect = toolbarWrapRef.current?.getBoundingClientRect();
      const originX = originRect ? originRect.left : floatingToolbarX;
      const originY = originRect ? originRect.top : floatingToolbarY;
      let moved = false;

      const resolveSnap = (clientX: number): ToolbarPosition => {
        if (clientX < 72) return 'left';
        if (clientX > window.innerWidth - 72) return 'right';
        return 'floating';
      };

      const onMove = (ev: PointerEvent) => {
        const dx = ev.clientX - startX;
        const dy = ev.clientY - startY;
        if (!moved && Math.hypot(dx, dy) < 5) return;
        moved = true;
        setToolbarDrag({ dx, dy, snapTarget: resolveSnap(ev.clientX) });
      };

      const onUp = (ev: PointerEvent) => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onUp);
        if (!moved) {
          setToolbarDrag(null);
          return;
        }
        setToolbarSkipMotion(true);
        if (toolbarMotionRafRef.current !== null) {
          cancelAnimationFrame(toolbarMotionRafRef.current);
        }
        toolbarMotionRafRef.current = requestAnimationFrame(() => {
          toolbarMotionRafRef.current = requestAnimationFrame(() => {
            toolbarMotionRafRef.current = null;
            setToolbarSkipMotion(false);
          });
        });
        setToolbarDrag(null);
        const dx = ev.clientX - startX;
        const dy = ev.clientY - startY;
        const snap = resolveSnap(ev.clientX);
        if (snap === 'floating') {
          const nextX = Math.round(
            Math.max(12, Math.min(window.innerWidth - 64, originX + dx))
          );
          const nextY = Math.round(
            Math.max(52, Math.min(window.innerHeight - 64, originY + dy))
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
      Math.max(
        12,
        Math.min(
          (typeof window !== 'undefined' ? window.innerWidth : 1280) - 64,
          rect ? rect.left + 12 : 24
        )
      )
    );
    const y = Math.round(
      Math.max(
        52,
        Math.min(
          (typeof window !== 'undefined' ? window.innerHeight : 800) - 64,
          rect ? rect.top + 12 : 76
        )
      )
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

      const resolveArrangement = (clientX: number): 'standard' | 'swapped' => {
        const isLeftHalf = clientX < window.innerWidth / 2;
        if (panel === 'layers') {
          return isLeftHalf ? 'standard' : 'swapped';
        }
        return isLeftHalf ? 'swapped' : 'standard';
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

  const toolbarPopoverSide: 'left' | 'right' | 'top' | 'bottom' =
    settings.toolbarPosition === 'right'
      ? 'left'
      : settings.toolbarPosition === 'left'
        ? 'right'
        : toolbarOrientation === 'horizontal'
          ? floatingToolbarY > viewportSize.h / 2
            ? 'top'
            : 'bottom'
          : floatingToolbarX > viewportSize.w / 2
            ? 'left'
            : 'right';

  const toolbarNode = (
    <Toolbar
      activeTool={activeTool}
      showGrid={settings.showGrid}
      snapEnabled={snapEnabled}
      showRulers={settings.showRulers}
      showPrintMarks={settings.showPrintMarks}
      outlineMode={outlineMode}
      smartShapePreset={smartShapeOptions.preset}
      textToolMode={textToolMode}
      knifeToolMode={knifeToolMode}
      orientation={toolbarOrientation}
      floating={isFloatingToolbar}
      popoverSide={toolbarPopoverSide}
      size={uiScaleToTier(settings.uiScale)}
      onGripPointerDown={handleToolbarGripPointerDown}
      onGripDoubleClick={handleToolbarGripDoubleClick}
      onSelectTool={setActiveTool}
      onSelectShapePreset={(preset) => setSmartShapeOptions({ preset })}
      onSelectTextMode={setTextToolMode}
      onCreateCircleText={handleCreateCircleText}
      onSelectKnifeMode={setKnifeToolMode}
      onCreatePresetFrame={(preset) => {
        const activeAb = getActiveArtboard(scene, activeArtboardId);
        const created = createFrameLayer({
          name: preset.name,
          x: activeAb.x + activeAb.width / 2,
          y: activeAb.y + activeAb.height / 2,
          width: preset.width,
          height: preset.height,
          fill: '#ffffff',
        });
        setSelectedIds([created.id]);
        setActiveTool('select');
        showNotice(`Создан фрейм «${preset.name}» (${preset.width}×${preset.height})`);
      }}
      onPlaceImage={() => void handlePlaceImage()}
      onOpenQrModal={() => setQrModalOpen(true)}
      onToggleGrid={handleToggleGrid}
      onToggleSnap={handleToggleSnap}
      onToggleRulers={handleToggleRulers}
      onTogglePrintMarks={handleTogglePrintMarks}
      onToggleOutline={() => setOutlineMode((v) => !v)}
      onFitArtboard={handleFitArtboard}
    />
  );

  const toolbarVisible = showToolbar && !panelsCollapsed && !presentationMode;
  const arrangement = settings.panelArrangement;

  const layersSlotSide: 'left' | 'right' =
    arrangement === 'swapped' ? 'right' : 'left';
  const inspectorSlotSide: 'left' | 'right' =
    arrangement === 'swapped' ? 'left' : 'right';

  const uiScaleRatio = settings.uiScale / 100;
  const TOOLBAR_W = 48;
  const BASE_LAYERS_W = Math.round(248 * uiScaleRatio);
  const BASE_INSPECTOR_W = Math.round(264 * uiScaleRatio);

  const LAYERS_W =
    panelResizePreview?.panel === 'layers'
      ? panelResizePreview.width
      : (settings.layersWidth ?? BASE_LAYERS_W);
  const INSPECTOR_W =
    panelResizePreview?.panel === 'inspector'
      ? panelResizePreview.width
      : (settings.inspectorWidth ?? BASE_INSPECTOR_W);

  const PANEL_GAP = 6;
  const EDGE_PAD = 6;
  const TOP_PAD = 6;
  const BOTTOM_PAD = 6;

  const statusArtboards = getSceneArtboards(scene);
  const statusActiveAb = getActiveArtboard(scene, activeArtboardId);
  const singleSelectedLayer = selectedLayers.length === 1 ? selectedLayers[0] : null;
  const topBarArtboardSummary = `${statusActiveAb.name} · ${formatDimensions(
    statusActiveAb.width,
    statusActiveAb.height,
    scene.unit ?? 'px',
    scene.dpi
  )}`;
  const statusLayers = settings.showPerfStats ? flattenLayers(scene.layers) : [];
  const statusAnchors = settings.showPerfStats
    ? statusLayers.reduce(
        (sum, layer) =>
          sum +
          (layer.type === 'path'
            ? layer.subpaths.reduce((s, sp) => s + sp.anchors.length, 0)
            : 0),
        0
      )
    : 0;

  const leftSideStart =
    EDGE_PAD + (toolbarVisible && settings.toolbarPosition === 'left' ? TOOLBAR_W + PANEL_GAP : 0);
  const rightSideStart =
    EDGE_PAD + (toolbarVisible && settings.toolbarPosition === 'right' ? TOOLBAR_W + PANEL_GAP : 0);

  const layersLeftPx = arrangement === 'standard' ? leftSideStart : null;
  const layersRightPx = arrangement === 'swapped' ? rightSideStart : null;
  const inspectorLeftPx = arrangement === 'swapped' ? leftSideStart : null;
  const inspectorRightPx = arrangement === 'standard' ? rightSideStart : null;

  let dockLeftInset = EDGE_PAD;
  let dockRightInset = EDGE_PAD;
  const dockBottomInset = EDGE_PAD;
  if (toolbarVisible) {
    if (settings.toolbarPosition === 'left') dockLeftInset += TOOLBAR_W + PANEL_GAP;
    else if (settings.toolbarPosition === 'right') dockRightInset += TOOLBAR_W + PANEL_GAP;
  }
  if (showLeftCard) {
    if (layersSlotSide === 'left') dockLeftInset += LAYERS_W + PANEL_GAP;
    else dockRightInset += LAYERS_W + PANEL_GAP;
  }
  if (showRightCard) {
    if (inspectorSlotSide === 'left') dockLeftInset += INSPECTOR_W + PANEL_GAP;
    else dockRightInset += INSPECTOR_W + PANEL_GAP;
  }

  const sidePanelSurfaceCls =
    'rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-panel)]';

  return (
    <div
      onContextMenu={handleRootContextMenu}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      className="flex h-dvh w-screen flex-col overflow-hidden bg-[var(--bg-shell)] text-paper-ink"
    >
      {!presentationMode && (
        <TopBar
          documentName={scene.name}
          isDirty={isDirty}
          canUndo={canUndo}
          canRedo={canRedo}
          menuState={menuState}
          menuActions={{
            ...menuActions,
            onOpenHome: () => openHomeSection('home'),
            onLockedFeature: setLockedFeatureName,
          }}
          onRenameDocument={(name) => updateArtboard({ name })}
          onUndo={undoCommand}
          onRedo={redoCommand}
          onOpenCommandBar={openCommandBar}
          onLockedFeature={setLockedFeatureName}
          onRunPreflight={handleRunPreflight}
          activeTaskSummary={activeTaskSummary}
          onToggleTaskPanel={handleToggleTaskPanel}
          aiDisabled={aiDisabled}
          classroomMode={classroomMode}
          courseLabel={runtimePolicy.courseLabel}
          examDurationMinutes={runtimePolicy.examDurationMinutes}
          onExamTimeUp={() => showNotice('Время демонстрационного экзамена вышло — сохраните и сдайте работу')}
          onOpenSubmitWork={IS_WEB_DEMO ? undefined : () => setSubmitWorkOpen(true)}
          onFitArtboard={handleFitArtboard}
          onExportDocument={() => openRasterExport('png', 'artboard')}
          onOpenSettings={() => openSettingsTab(null)}
          isHomeOpen={isHomeOpen}
          isSettingsOpen={isHomeOpen && homeSection === 'settings'}
          panelArrangement={settings.panelArrangement}
          onChangePanelArrangement={(panelArrangement) => updateSettings({ panelArrangement })}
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
              panelArrangement: 'standard',
              toolbarPosition: 'left',
              uiScale: 100,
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
          artboardSummary={topBarArtboardSummary}
          selectedObjectName={singleSelectedLayer?.name ?? null}
          selectedObjectType={singleSelectedLayer?.type ?? null}
          onGroup={() => handleGroupLayers(selectedIds)}
          onUngroup={() => handleUngroupLayers(selectedIds)}
          onCreateClipMask={() => handleCreateClipMask(selectedIds)}
          onConvertToOutlines={() => void handleConvertToOutlines(selectedIds)}
          onBooleanOp={(op) => handleBooleanOp(selectedIds, op)}
          onAlign={(mode) => alignLayers(selectedIds, mode)}
          onTidyUp={() => tidyUpLayers(selectedIds)}
          activeTool={activeTool}
          smartShapePreset={smartShapeOptions.preset}
          textToolMode={textToolMode}
          knifeToolMode={knifeToolMode}
          panelsCollapsed={panelsCollapsed}
          onTogglePanelsCollapse={togglePanelsCollapse}
        />
      )}

      {isHomeOpen && (
        <HomeScreen
          isOpen={isHomeOpen}
          section={homeSection}
          onSectionChange={(nextSection) => {
            if (nextSection === 'tutorial') {
              openTutorial();
              return;
            }
            useTutorialStore.getState().closeAcademy();
            setHomeSection(nextSection);
          }}
          activeSettingsTab={activeSettingsTab}
          onSettingsTabChange={setActiveSettingsTab}
          canReturnToCanvas
          activeDocumentName={scene.name}
          onReturnToCanvas={() => {
            useTutorialStore.getState().closeAcademy();
            setIsHomeOpen(false);
          }}
          onCreateDocument={handleCreateDocument}
          onOpenProject={requestOpenProject}
          onOpenRecentProject={handleOpenRecentProject}
          onRestoreDraft={handleRestoreDraft}
          onOpenTutorial={openTutorial}
          onStartLiveTutorialStep={handleStartLiveTutorialStep}
          onLockedFeature={setLockedFeatureName}
          onOpenTask={(task: LocusTask) => {
            useTutorialStore.getState().closeAcademy();
            activateLoadedTask(task);
            setIsHomeOpen(false);
            requestAnimationFrame(() => {
              canvasRef.current?.fitArtboard();
            });
            showNotice(`Задание «${task.title}» открыто`);
          }}
          onOpenDemoScene={(demoScene: Scene) => {
            useTutorialStore.getState().closeAcademy();
            useTaskStore.getState().closeTask();
            useReviewStore.getState().closeReview();
            loadScene(structuredClone(demoScene));
            setIsHomeOpen(false);
            requestAnimationFrame(() => {
              canvasRef.current?.fitArtboard();
            });
            showNotice(`Открыта демо-сцена «${demoScene.name}»`);
          }}
        />
      )}

      <div
        className={
          isHomeOpen
            ? 'hidden'
            : 'relative flex min-h-0 flex-1 overflow-hidden'
        }
      >
        {/* Persistent Canvas Viewport (never unmounts when switching Dock/Island/Free or panels) */}
        <div
          style={
            presentationMode
              ? { top: 0, left: 0, right: 0, bottom: 0 }
              : {
                  top: TOP_PAD,
                  left: dockLeftInset,
                  right: dockRightInset,
                  bottom: dockBottomInset,
                }
          }
          className="dock-canvas-frame absolute flex overflow-hidden bg-paper-canvas"
        >
          <PaperCanvas
            ref={canvasRef}
            scene={scene}
            selectedIds={selectedIds}
            selectedNode={selectedNode}
            activeTool={activeTool}
            isSpacePanning={isSpacePanning}
            outlineMode={outlineMode || reviewXrayWireframe}
            hudOffset={{
              left: 0,
              bottom: 0,
              top: 0,
            }}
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

        {presentationMode && (
          <button
            type="button"
            onClick={() => setPresentationMode(false)}
            className="fixed top-3 right-3 z-30 flex items-center gap-1.5 rounded-xl border border-ui-border-soft bg-paper-panel/90 px-3 py-1.5 text-[11.5px] font-medium text-paper-ink opacity-50 transition-opacity hover:opacity-100 ui-surface-shadow"
          >
            <span>Выйти из презентации</span>
            <span className="font-display text-[10px] text-paper-muted">Tab · Esc</span>
          </button>
        )}

        {/* Island / Floating Toolbar */}
        <div
          ref={toolbarWrapRef}
          aria-hidden={!toolbarVisible}
          style={
            isFloatingToolbar
              ? {
                  position: 'fixed',
                  left: floatingToolbarX,
                  top: floatingToolbarY,
                  zIndex: toolbarDrag ? 40 : 32,
                  transform: toolbarDrag
                    ? `translate3d(${toolbarDrag.dx}px, ${toolbarDrag.dy}px, 0)`
                    : 'translate3d(0, 0, 0)',
                  transition: 'opacity 140ms ease',
                }
              : {
                  top: TOP_PAD,
                  bottom: BOTTOM_PAD,
                  ...(settings.toolbarPosition === 'right'
                    ? { right: EDGE_PAD }
                    : { left: EDGE_PAD }),
                  transform: toolbarDrag
                    ? `translate3d(${toolbarDrag.dx}px, ${toolbarDrag.dy}px, 0)`
                    : toolbarVisible
                      ? 'translate3d(0, 0, 0)'
                      : settings.toolbarPosition === 'right'
                        ? 'translate3d(64px, 0, 0)'
                        : 'translate3d(-64px, 0, 0)',
                  ...(toolbarDrag || toolbarSkipMotion ? { transition: 'none', zIndex: 40 } : {}),
                }
          }
          className={`${
            isFloatingToolbar || toolbarDrag || toolbarSkipMotion ? '' : 'panel-motion '
          }${isFloatingToolbar ? 'fixed' : 'absolute z-20'} ${
            toolbarVisible
              ? 'pointer-events-auto opacity-100'
              : 'pointer-events-none opacity-0'
          }`}
        >
          {toolbarNode}
        </div>

        {/* Drop-zone preview while dragging Toolbar toward left or right edge */}
        {toolbarDrag && toolbarDrag.snapTarget !== 'floating' && (
          <div
            className={`pointer-events-none fixed top-14 bottom-8 z-30 flex items-center justify-center rounded-xl border-2 border-dashed border-[var(--border-active)] bg-[var(--bg-panel)]/60 w-12 ${
              toolbarDrag.snapTarget === 'left' ? 'left-1.5' : 'right-1.5'
            }`}
          />
        )}

        {/* Drop-zone preview while dragging Side Panel */}
        {panelDrag && (
          <div
            className={`pointer-events-none fixed top-14 bottom-8 z-30 flex items-center justify-center rounded-2xl border-2 border-dashed border-[var(--border-active)] bg-[var(--bg-panel)]/50 text-[12px] font-medium text-paper-ink ${
              (panelDrag.targetArrangement === 'standard' && panelDrag.panel === 'layers') ||
              (panelDrag.targetArrangement === 'swapped' && panelDrag.panel === 'inspector')
                ? 'left-14 w-60'
                : 'right-3 w-64'
            }`}
          >
            <span className="rounded-lg border border-[var(--border-subtle)] bg-paper-panel px-3 py-1.5">
              {panelDrag.targetArrangement === 'standard' ? 'Классика' : 'Зеркало'}
            </span>
          </div>
        )}

        {/* Layers / Assets / Task Dock Card */}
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
            ...(panelDrag?.panel === 'layers' ? { transition: 'none', zIndex: 35 } : {}),
          }}
          className={`panel-motion absolute z-20 flex flex-col overflow-hidden ${sidePanelSurfaceCls} ${
            showLeftCard
              ? 'pointer-events-auto opacity-100'
              : 'pointer-events-none opacity-0'
          }`}
        >
          <div
            role="button"
            tabIndex={-1}
            aria-label="Переместить панель слоёв"
            title="Потяните, чтобы поменять панели местами"
            onPointerDown={(e) => handlePanelGripPointerDown('layers', e)}
            className="group flex h-3.5 w-full shrink-0 cursor-grab touch-none items-center justify-center active:cursor-grabbing"
          >
            <span className="h-1 w-9 rounded-full bg-paper-muted/35 transition-colors group-hover:bg-paper-ink/70" />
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

        {/* Inspector Dock Card */}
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
            ...(panelDrag?.panel === 'inspector' ? { transition: 'none', zIndex: 35 } : {}),
          }}
          className={`panel-motion absolute z-20 flex flex-col overflow-hidden ${sidePanelSurfaceCls} ${
            showRightCard
              ? 'pointer-events-auto opacity-100'
              : 'pointer-events-none opacity-0'
          }`}
        >
          <div
            role="button"
            tabIndex={-1}
            aria-label="Переместить инспектор"
            title="Потяните, чтобы поменять панели местами"
            onPointerDown={(e) => handlePanelGripPointerDown('inspector', e)}
            className="group flex h-3.5 w-full shrink-0 cursor-grab touch-none items-center justify-center active:cursor-grabbing"
          >
            <span className="h-1 w-9 rounded-full bg-paper-muted/35 transition-colors group-hover:bg-paper-ink/70" />
          </div>
          {inspectorNode}
          <div
            onPointerDown={(e) =>
              handlePanelResizePointerDown('inspector', inspectorSlotSide, INSPECTOR_W, e)
            }
            onDoubleClick={() => updateSettings({ inspectorWidth: null })}
            title="Потяните, чтобы изменить ширину (двойной клик — сбросить)"
            className={`absolute top-0 bottom-0 z-10 w-1.5 cursor-col-resize transition-colors hover:bg-paper-accent/50 ${
              inspectorSlotSide === 'left' ? 'right-0' : 'left-0'
            }`}
          />
        </aside>
      </div>

      {/* Slim Bottom Status Bar */}
      {!presentationMode && !isHomeOpen && (
      <footer className="pointer-events-none flex h-6 shrink-0 items-center justify-between bg-[var(--bg-shell)] px-3 font-display text-[11px] tabular-nums text-paper-muted/85">
        <div className="flex min-w-0 items-center gap-1.5">
          {statusArtboards.length > 1 && (
            <>
              <span className="max-w-44 truncate font-medium text-paper-ink/85">
                {statusActiveAb.name}
              </span>
              <span className="opacity-45">·</span>
            </>
          )}
          <span>
            {formatDimensions(
              statusActiveAb.width,
              statusActiveAb.height,
              scene.unit ?? 'px',
              scene.dpi
            )}
          </span>
          <span className="opacity-45">·</span>
          <span>{scene.dpi} DPI</span>
          {scene.print && (
            <>
              <span className="opacity-45">·</span>
              <span>{scene.print.colorMode.toUpperCase()}</span>
              {scene.print.bleedMm > 0 && (
                <>
                  <span className="opacity-45">·</span>
                  <span>вылеты {scene.print.bleedMm} мм</span>
                </>
              )}
            </>
          )}
          {settings.showPerfStats && (
            <>
              <span className="opacity-45">·</span>
              <span>{statusLayers.length} сл.</span>
              <span className="opacity-45">·</span>
              <span>{statusAnchors} узл.</span>
              <span className="opacity-45">·</span>
              <span>
                {PERFORMANCE_TIER_LABELS[resolvePerformanceConfig(settings.performanceMode).tier]}
              </span>
              {(() => {
                const stats = getRasterEffectCacheStats();
                if (stats.bytes <= 0) return null;
                return (
                  <>
                    <span className="opacity-45">·</span>
                    <span>кэш {(stats.bytes / (1024 * 1024)).toFixed(1)} МБ</span>
                  </>
                );
              })()}
            </>
          )}
          <button
            type="button"
            aria-pressed={trimView}
            onClick={() => setTrimView(!trimView)}
            title="Режим обрезки (Trim View · Shift+W)"
            className={`ml-1.5 inline-flex cursor-pointer items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10px] font-medium leading-none transition-colors ${
              trimView
                ? 'border-[var(--tool-active-bg)] bg-[var(--tool-active-bg)] text-[var(--tool-active-fg)]'
                : 'border-paper-border bg-paper-bg/80 text-paper-ink/80 hover:border-paper-accent/50 hover:bg-paper-hover hover:text-paper-ink'
            }`}
          >
            <span
              aria-hidden="true"
              className={`h-1.5 w-1.5 rounded-full transition-colors ${
                trimView ? 'bg-[var(--tool-active-fg)]' : 'bg-paper-muted/60'
              }`}
            />
            <span>Trim</span>
          </button>
        </div>
        <CanvasHintBar
          activeTool={activeTool}
          smartShapePreset={smartShapeOptions.preset}
          selectedCount={selectedIds.length}
        />
      </footer>
      )}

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
            toolbarPosition: settings.toolbarPosition,
            toolbarOrientation,
            showToolbar,
            showLayers,
            showInspector,
          })}
          onAction={handleContextMenuAction}
          onClose={() => setContextMenu(null)}
        />
      )}

      {isFileDragHover && (
        <div className="pointer-events-none fixed inset-3 z-50 flex items-center justify-center rounded-2xl border border-dashed border-paper-accent bg-paper-bg/85">
          <div className="rounded-xl border border-ui-border-soft bg-paper-panel px-4 py-2 text-[13px] font-medium text-paper-ink ui-surface-shadow">
            Отпустите .locus, .svg, .ai, .fig или изображение (PNG, JPEG, WebP)
          </div>
        </div>
      )}

      {notice && (
        <div
          onClick={() => setNotice(null)}
          className="animate-rise fixed bottom-8 left-1/2 z-40 -translate-x-1/2 cursor-pointer rounded-xl border border-ui-border-soft bg-ui-elevated px-3.5 py-2 text-[12px] font-medium text-paper-ink ui-surface-shadow"
        >
          {notice}
        </div>
      )}

      {!IS_WEB_DEMO && !aiDisabled && (isCommandBarOpen || preflightTrigger > 0) && (
        <Suspense fallback={null}>
          <CommandBar
            isOpen={isCommandBarOpen}
            preflightTrigger={preflightTrigger}
            onPreflightConsumed={() => setPreflightTrigger(0)}
            onClose={closeCommandBar}
            onOpenSettings={(tab) => {
              setIsCommandBarOpen(false);
              openSettingsTab(tab ?? null);
            }}
          />
        </Suspense>
      )}

      {!IS_WEB_DEMO && !aiDisabled && <AiTaskIndicator onOpen={openCommandBar} />}

      <WebWelcomeModal
        isOpen={isWebWelcomeOpen}
        onStartNewDocument={() => {
          setIsWebWelcomeOpen(false);
          openHomeSection('create');
        }}
        onOpenProject={() => {
          setIsWebWelcomeOpen(false);
          requestOpenProject();
        }}
        onQuickCreatePreset={(preset) => {
          setIsWebWelcomeOpen(false);
          handleCreateDocument({
            name: preset.name,
            width: preset.width,
            height: preset.height,
            dpi: 72,
            background: '#ffffff',
            unit: 'px',
            screenCount: 1,
          });
        }}
        onDismiss={() => setIsWebWelcomeOpen(false)}
      />

      {hasTutorialHighlight && (
        <Suspense fallback={null}>
          <TutorialSpotlight
            onEnsurePanel={(panel) => {
              if (panel) setPanelsCollapsed(false);
              if (panel === 'toolbar') setShowToolbar(true);
              else if (panel === 'layers') setShowLayers(true);
              else if (panel === 'inspector') setShowInspector(true);
            }}
            onReturnToLesson={openTutorial}
            onLessonCompleted={(title) => showNotice(`Урок «${title}» пройден!`)}
          />
        </Suspense>
      )}

      {rasterExportOpen && (
        <Suspense fallback={null}>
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
        </Suspense>
      )}

      {preflightOpen && (
        <Suspense fallback={null}>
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
        </Suspense>
      )}

      {!IS_WEB_DEMO && (
        <Suspense fallback={null}>
          {printExportOpen && (
            <PrintExportModal
              isOpen={printExportOpen}
              scene={scene}
              activeArtboardId={activeArtboardId}
              onClose={() => setPrintExportOpen(false)}
              onExported={(target) => showNotice(`Экспортирован печатный PDF: ${target}`)}
              onError={(msg) => showNotice(msg)}
            />
          )}

          {submitWorkOpen && (
            <SubmitWorkModal
              isOpen={submitWorkOpen}
              scene={scene}
              onClose={() => setSubmitWorkOpen(false)}
              onNotice={showNotice}
            />
          )}

          {taskBuilderOpen && (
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
          )}
        </Suspense>
      )}

      <UnsavedChangesModal
        isOpen={isUnsavedOpen}
        documentName={scene.name}
        isSaving={isSavingBeforeAction}
        onCancel={cancelUnsaved}
        onDiscard={() => void resolveUnsaved('discard')}
        onSave={() => void resolveUnsaved('save')}
      />

      {effectModalTarget && (
        <Suspense fallback={null}>
          <EffectModal
            target={effectModalTarget}
            layers={selectedLayers}
            onClose={() => setEffectModalTarget(null)}
            onApply={(ids, patch) => {
              updateLayerEffects(ids, patch);
            }}
          />
        </Suspense>
      )}

      {vectorExportFormat !== null && (
        <Suspense fallback={null}>
          <VectorExportModal
            isOpen={vectorExportFormat !== null}
            initialFormat={vectorExportFormat}
            scene={scene}
            activeArtboardId={activeArtboardId}
            onClose={() => setVectorExportFormat(null)}
            onSaved={(target, formatLabel) => {
              showNotice(`Сохранено (${formatLabel}): ${target}`);
            }}
            onError={showNotice}
            onLockedFeature={setLockedFeatureName}
          />
        </Suspense>
      )}

      {snapshotsOpen && (
        <Suspense fallback={null}>
          <SnapshotsModal
            open={snapshotsOpen}
            onClose={() => setSnapshotsOpen(false)}
            onNotice={showNotice}
          />
        </Suspense>
      )}

      {recolorOpen && (
        <Suspense fallback={null}>
          <RecolorModal
            open={recolorOpen}
            onClose={() => setRecolorOpen(false)}
            onNotice={showNotice}
          />
        </Suspense>
      )}

      {batchExportOpen && (
        <Suspense fallback={null}>
          <BatchExportModal
            open={batchExportOpen}
            onClose={() => setBatchExportOpen(false)}
            onNotice={showNotice}
            onLockedFeature={setLockedFeatureName}
          />
        </Suspense>
      )}

      {qrModalOpen && (
        <Suspense fallback={null}>
          <QrCodeModal
            isOpen={qrModalOpen}
            scene={scene}
            activeArtboardId={activeArtboardId}
            onClose={() => setQrModalOpen(false)}
            onInserted={(msg) => {
              setActiveTool('select');
              showNotice(msg);
            }}
          />
        </Suspense>
      )}

      {findReplaceOpen && (
        <Suspense fallback={null}>
          <FindReplacePanel
            isOpen={findReplaceOpen}
            scene={scene}
            onClose={() => setFindReplaceOpen(false)}
            onFocusLayer={(layerId) => {
              setSelectedIds([layerId]);
              setSelectedNode(null);
              requestAnimationFrame(() => {
                canvasRef.current?.zoomToSelection();
              });
            }}
            onNotice={showNotice}
          />
        </Suspense>
      )}

      <DemoLockedModal
        featureName={lockedFeatureName}
        onClose={() => setLockedFeatureName(null)}
      />
    </div>
  );
}

export default App;
