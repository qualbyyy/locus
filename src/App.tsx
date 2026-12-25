import { lazy, Suspense, useCallback, useEffect, useMemo, useRef } from 'react';
import { useAppModals } from './app/useAppModals';
import { useAutosaveGuard } from './app/useAutosaveGuard';
import { useCanvasCommands } from './app/useCanvasCommands';
import { useEducationActions } from './app/useEducationActions';
import { resetLaunchFileCacheForTest, useFileHandlers } from './app/useFileHandlers';
import { useGlobalShortcuts } from './app/useGlobalShortcuts';
import { useMcpBridge } from './app/useMcpBridge';
import { useMenuModel } from './app/useMenuModel';
import {
  BOTTOM_PAD,
  EDGE_PAD,
  TOP_PAD,
  useWorkspaceDocking,
} from './app/useWorkspaceDocking';
import { getActiveArtboard, getSceneArtboards } from './core/artboards';
import {
  alignLayers,
  applyTextPathArc,
  createFrameLayer,
  deleteLayers,
  deselectAllLayers,
  duplicateLayers,
  flipLayers,
  loadScene,
  moveLayerTo,
  redoCommand,
  releaseClipMask,
  reorderLayer,
  setClipMask,
  simplifyPathLayers,
  smoothLayers,
  transformTextCase,
  undoCommand,
  updateArtboard,
  updateLayerEffects,
  updateLayers,
  wobbleLayers,
} from './core/commands';
import { flattenLayers } from './core/layerTree';
import {
  isAiDisabled,
  isClassroomModeActive,
  useRuntimePolicyStore,
} from './core/runtimePolicy';
import { uiScaleToTier, useSettingsStore } from './core/settings';
import { tidyUpLayers } from './core/smartSelection';
import { useCanRedo, useCanUndo, useEditorStore } from './core/store';
import type { Scene } from './core/types';
import { useEducationLibraryStore } from './education/libraryStore';
import { useReviewStore } from './education/reviewStore';
import { activateLoadedTask, useTaskStore } from './education/taskStore';
import type { LocusTask } from './education/taskTypes';
import { useDocumentTabsStore } from './core/documentTabs';
import { PaperCanvas, type PaperCanvasHandle } from './engine/PaperCanvas';
import { isCanvasZoomWheel } from './engine/zoom';
import { IS_WEB_DEMO } from './platform/io';
import { useTutorialStore } from './tutorial/store';
import { AppModalsHost } from './ui/AppModalsHost';
import { AssetsPanel } from './ui/AssetsPanel';
import { HomeScreen } from './ui/HomeScreen';
import { Inspector } from './ui/Inspector';
import { LayersPanel } from './ui/LayersPanel';
import { SelectionActionBar } from './ui/SelectionActionBar';
import { StatusBar } from './ui/StatusBar';
import { Toolbar } from './ui/Toolbar';
import { TopBar } from './ui/TopBar';

const TaskPanel = lazy(() =>
  import('./ui/education/TaskPanel').then((m) => ({ default: m.TaskPanel }))
);
const TeacherReviewPanel = lazy(() =>
  import('./ui/education/TeacherReviewPanel').then((m) => ({
    default: m.TeacherReviewPanel,
  }))
);

export { resetLaunchFileCacheForTest };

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
  const toggleHandTool = useEditorStore((s) => s.toggleHandTool);
  const setSmartShapeOptions = useEditorStore((s) => s.setSmartShapeOptions);
  const setTextToolMode = useEditorStore((s) => s.setTextToolMode);
  const setKnifeToolMode = useEditorStore((s) => s.setKnifeToolMode);
  const setPencilSmoothness = useEditorStore((s) => s.setPencilSmoothness);
  const setZoomPercent = useEditorStore((s) => s.setZoomPercent);
  const setActiveArtboardId = useEditorStore((s) => s.setActiveArtboardId);
  const setEditingGroupId = useEditorStore((s) => s.setEditingGroupId);

  const canUndo = useCanUndo();
  const canRedo = useCanRedo();

  const documentTabs = useDocumentTabsStore((s) => s.tabs);
  const activeTabId = useDocumentTabsStore((s) => s.activeTabId);

  const settings = useSettingsStore((s) => s.settings);
  const updateSettings = useSettingsStore((s) => s.updateSettings);
  const runtimePolicy = useRuntimePolicyStore((s) => s.policy);
  const aiDisabled = isAiDisabled(runtimePolicy, settings.hideAi, settings.aiLockHash);
  const classroomMode = isClassroomModeActive(runtimePolicy);

  const canvasRef = useRef<PaperCanvasHandle | null>(null);
  const lastWorkInteractionRef = useRef<number>(Date.now());

  const modals = useAppModals({ aiDisabled, hasTutorialHighlight });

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
    void useSettingsStore.getState().loadSettings();
    void useRuntimePolicyStore.getState().loadRuntimePolicy();
    void useEducationLibraryStore.getState().loadLibrary();
  }, []);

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
    showNotice: modals.showNotice,
  });

  const isPasteDisabled = modals.isAnyAppModalOpen || isAcademyOpen || isUnsavedOpen;

  const fileHandlers = useFileHandlers({
    canvasRef,
    guardUnsaved,
    showNotice: modals.showNotice,
    setIsStartModalOpen: modals.setIsStartModalOpen,
    setIsHomeOpen: modals.setIsHomeOpen,
    setActiveTool,
    setSelectedIds,
    setActiveArtboardId,
    openRasterExport: modals.openRasterExport,
    isFontImportOpen: modals.fontImportOpen,
    isPasteDisabled,
  });

  const edu = useEducationActions({
    scene,
    canvasRef,
    showNotice: modals.showNotice,
    guardUnsaved,
    isHomeOpen: modals.isHomeOpen,
    homeSection: modals.homeSection,
    setIsHomeOpen: modals.setIsHomeOpen,
    setHomeSection: modals.setHomeSection,
    setIsStartModalOpen: modals.setIsStartModalOpen,
    setPresentationMode: modals.setPresentationMode,
    panelsCollapsed: modals.panelsCollapsed,
    setPanelsCollapsed: modals.setPanelsCollapsed,
    showLayers: modals.showLayers,
    setShowLayers: modals.setShowLayers,
    leftPanelTab: modals.leftPanelTab,
    setLeftPanelTab: modals.setLeftPanelTab,
  });

  const cmds = useCanvasCommands({
    canvasRef,
    settings,
    updateSettings,
    showNotice: modals.showNotice,
    setSelectedIds,
    setSelectedNode,
    setActiveTool,
    setActiveArtboardId,
    setEditingGroupId,
    setIsHomeOpen: modals.setIsHomeOpen,
    setEffectModalTarget: modals.setEffectModalTarget,
    contextMenu: modals.contextMenu,
    setContextMenu: modals.setContextMenu,
    setRecolorOpen: modals.setRecolorOpen,
    setShowToolbar: modals.setShowToolbar,
    setShowLayers: modals.setShowLayers,
    setShowInspector: modals.setShowInspector,
    setPanelsCollapsed: modals.setPanelsCollapsed,
    openCommandBar: modals.openCommandBar,
    openSettingsTab: modals.openSettingsTab,
    handleCopySvg: fileHandlers.handleCopySvg,
    handleExportSelectionRaster: fileHandlers.handleExportSelectionRaster,
    handlePasteFromClipboard: fileHandlers.handlePasteFromClipboard,
  });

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

  const handleSelectTab = useCallback(
    (tabId: string) => {
      canvasRef.current?.finishActiveTool();
      const wasHomeOpen = modals.isHomeOpen;
      const currentCamera = wasHomeOpen
        ? null
        : (canvasRef.current?.getViewportCamera() ?? null);
      const res = useDocumentTabsStore.getState().switchTab(tabId, currentCamera);
      if (wasHomeOpen) {
        useTutorialStore.getState().closeAcademy();
        modals.setIsHomeOpen(false);
      }
      if (res.switched) {
        requestAnimationFrame(() => {
          if (res.camera) {
            canvasRef.current?.setViewportCamera(res.camera);
          } else {
            canvasRef.current?.fitArtboard();
          }
        });
      }
    },
    [modals]
  );

  const handleNewTab = useCallback(() => {
    canvasRef.current?.finishActiveTool();
    const currentCamera = modals.isHomeOpen
      ? null
      : (canvasRef.current?.getViewportCamera() ?? null);
    useTaskStore.getState().closeTask();
    useReviewStore.getState().closeReview();
    useTutorialStore.getState().closeAcademy();
    useDocumentTabsStore.getState().openBlankTab(currentCamera);
    modals.setIsHomeOpen(false);
    requestAnimationFrame(() => {
      canvasRef.current?.fitArtboard();
    });
  }, [modals]);

  const finishCloseTab = useCallback(
    (tabId: string) => {
      const res = useDocumentTabsStore.getState().closeTab(tabId);
      if (!res.closed) return;
      if (res.closedLast) {
        modals.openHomeSection('home');
        return;
      }
      requestAnimationFrame(() => {
        if (res.camera) {
          canvasRef.current?.setViewportCamera(res.camera);
        } else {
          canvasRef.current?.fitArtboard();
        }
      });
    },
    [modals]
  );

  const handleCloseTab = useCallback(
    (tabId: string) => {
      const tabsState = useDocumentTabsStore.getState();
      const target = tabsState.tabs.find((t) => t.id === tabId);
      if (!target) return;
      const isTargetActive = tabId === tabsState.activeTabId;
      const targetDirty = isTargetActive
        ? useEditorStore.getState().isDirty
        : target.isDirty;
      if (targetDirty) {
        if (!isTargetActive) {
          handleSelectTab(tabId);
        } else if (modals.isHomeOpen) {
          useTutorialStore.getState().closeAcademy();
          modals.setIsHomeOpen(false);
        }
        guardUnsaved(() => finishCloseTab(tabId));
        return;
      }
      finishCloseTab(tabId);
    },
    [finishCloseTab, guardUnsaved, handleSelectTab, modals]
  );

  const handleCycleTab = useCallback(
    (delta: -1 | 1) => {
      const { tabs, activeTabId: curId } = useDocumentTabsStore.getState();
      if (tabs.length < 2) return;
      const idx = tabs.findIndex((t) => t.id === curId);
      if (idx === -1) return;
      const nextIdx = (idx + delta + tabs.length) % tabs.length;
      handleSelectTab(tabs[nextIdx].id);
    },
    [handleSelectTab]
  );

  const { isSpacePanning } = useGlobalShortcuts({
    canvasRef,
    isStartModalOpen: modals.isHomeOpen,
    isSettingsModalOpen: modals.isHomeOpen && modals.homeSection === 'settings',
    isWebWelcomeOpen: modals.isWebWelcomeOpen,
    lockedFeatureName: modals.lockedFeatureName,
    isAcademyOpen,
    isCommandBarOpen: modals.isCommandBarOpen,
    rasterExportOpen: modals.rasterExportOpen,
    vectorExportOpen: modals.vectorExportFormat !== null,
    printExportOpen: modals.printExportOpen,
    preflightOpen: modals.preflightOpen,
    qrModalOpen: modals.qrModalOpen,
    fontImportOpen: modals.fontImportOpen,
    findReplaceOpen: modals.findReplaceOpen,
    recolorOpen: modals.recolorOpen,
    snapshotsOpen: modals.snapshotsOpen,
    batchExportOpen: modals.batchExportOpen,
    taskBuilderOpen: modals.taskBuilderOpen,
    submitWorkOpen: modals.submitWorkOpen,
    presentationMode: modals.presentationMode,
    togglePresentationMode: modals.togglePresentationMode,
    exitPresentationMode: modals.exitPresentationMode,
    openFindReplace: () => modals.setFindReplaceOpen(true),
    aiDisabled,
    isUnsavedOpen,
    effectModalTarget: modals.effectModalTarget,
    setActiveTool,
    setSelectedIds,
    setSelectedNode,
    setEditingGroupId,
    setOutlineMode: modals.setOutlineMode,
    setNotice: modals.setNotice,
    openTutorial: edu.toggleTutorial,
    toggleSettingsModal: modals.toggleSettingsModal,
    openCommandBar: modals.openCommandBar,
    openRasterExport: modals.openRasterExport,
    openVectorExport: () => modals.openSaveAsModal('locus'),
    requestNewProject: fileHandlers.requestNewProject,
    requestOpenProject: fileHandlers.requestOpenProject,
    onNewTab: handleNewTab,
    onCloseActiveTab: () => handleCloseTab(useDocumentTabsStore.getState().activeTabId),
    onCycleTab: handleCycleTab,
    handleSaveProject: fileHandlers.handleSaveProject,
    handlePasteFromClipboard: fileHandlers.handlePasteFromClipboard,
    scheduleNativePasteFallback: fileHandlers.scheduleNativePasteFallback,
    onSaveReviewCopy: edu.handleSaveReviewCopy,
    onSwitchReviewBatch: edu.handleSwitchReviewBatch,
    handlePlaceImage: fileHandlers.handlePlaceImage,
    handleCopySvg: fileHandlers.handleCopySvg,
    handleToggleRulers: cmds.handleToggleRulers,
    handleToggleGrid: cmds.handleToggleGrid,
    handleToggleSnap: cmds.handleToggleSnap,
    handleConvertToOutlines: cmds.handleConvertToOutlines,
    handleCombineCompound: cmds.handleCombineCompound,
    handleSplitCompound: cmds.handleSplitCompound,
    handleGroupLayers: cmds.handleGroupLayers,
    handleUngroupLayers: cmds.handleUngroupLayers,
    handleToggleLock: cmds.handleToggleLock,
    showNotice: modals.showNotice,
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
    outlineMode: modals.outlineMode,
    trimView,
    presentationMode: modals.presentationMode,
    showToolbar: modals.showToolbar,
    showLayers: modals.showLayers,
    showInspector: modals.showInspector,
    hasActiveTask: Boolean(edu.activeTask),
    showTaskPanel: edu.isTaskPanelOpen,
    aiDisabled,
    canvasRef,
    requestNewProject: fileHandlers.requestNewProject,
    requestOpenProject: fileHandlers.requestOpenProject,
    handleSaveProject: fileHandlers.handleSaveProject,
    openSaveAsModal: modals.openSaveAsModal,
    openSnapshotsModal: () => modals.setSnapshotsOpen(true),
    openBatchExportModal: () => modals.setBatchExportOpen(true),
    openQrModal: () => modals.setQrModalOpen(true),
    openIconCatalog: () => modals.openIconCatalog('icons'),
    openRepeatModal: () => modals.setRepeatModalOpen(true),
    openBlendModal: () => modals.setBlendModalOpen(true),
    openPrintCalc: () => modals.setPrintCalcOpen(true),
    openMacrosModal: () => modals.setMacrosModalOpen(true),
    openClassroomConfig: IS_WEB_DEMO ? undefined : () => modals.setClassroomConfigOpen(true),
    openFindReplace: () => modals.setFindReplaceOpen(true),
    openRecolor: () => modals.setRecolorOpen(true),
    handlePlaceImage: fileHandlers.handlePlaceImage,
    handleImportSvg: fileHandlers.handleImportSvg,
    handlePaste: () => void fileHandlers.handlePasteFromClipboard(false),
    handleQuickExportPng: fileHandlers.handleQuickExportPng,
    openRasterExport: modals.openRasterExport,
    openPrintExport: modals.openPrintExport,
    handleExportDocument: fileHandlers.handleExportDocument,
    handleExportSelectionSvg: fileHandlers.handleExportSelectionSvg,
    handleExportSelectionRaster: fileHandlers.handleExportSelectionRaster,
    handleAddArtboard: cmds.handleAddArtboard,
    setShowInspector: modals.setShowInspector,
    handleCopySvg: fileHandlers.handleCopySvg,
    handleGroupLayers: cmds.handleGroupLayers,
    handleUngroupLayers: cmds.handleUngroupLayers,
    handleToggleLock: cmds.handleToggleLock,
    handleUploadFont: modals.openFontImport,
    openSettingsTab: modals.openSettingsTab,
    openTutorial: edu.openTutorial,
    handleOffsetLayers: cmds.handleOffsetLayers,
    handleOutlineStroke: cmds.handleOutlineStroke,
    handleExpandAppearance: cmds.handleExpandAppearance,
    handleTraceImage: cmds.handleTraceImage,
    handleConvertToOutlines: cmds.handleConvertToOutlines,
    handleAttachTextToPath: cmds.handleAttachTextToPath,
    handleCreateTextOnPathFromShape: cmds.handleCreateTextOnPathFromShape,
    handleDetachTextFromPath: cmds.handleDetachTextFromPath,
    handleCreateCircleText: cmds.handleCreateCircleText,
    handleSplitText: cmds.handleSplitText,
    handleOpenEffect: cmds.handleOpenEffect,
    handleFitArtboard: cmds.handleFitArtboard,
    handleToggleGrid: cmds.handleToggleGrid,
    handleToggleRulers: cmds.handleToggleRulers,
    handleToggleGuides: cmds.handleToggleGuides,
    handleTogglePrintMarks: cmds.handleTogglePrintMarks,
    handleToggleSnap: cmds.handleToggleSnap,
    handleToggleSnapToGuides: cmds.handleToggleSnapToGuides,
    handleClearGuides: cmds.handleClearGuides,
    handleCopyGuidesToAllArtboards: cmds.handleCopyGuidesToAllArtboards,
    setOutlineMode: modals.setOutlineMode,
    onToggleTrimView: () => setTrimView(!trimView),
    onTogglePresentationMode: modals.togglePresentationMode,
    setShowToolbar: modals.setShowToolbar,
    setShowLayers: modals.setShowLayers,
    openCommandBar: modals.openCommandBar,
    handleRunPreflight: modals.handleRunPreflight,
    openTaskBuilder: () => {
      modals.setEditingTaskForBuilder(null);
      modals.setTaskBuilderOpen(true);
    },
    openLibraryManager: () => {
      modals.openHomeSection('practicum');
    },
    toggleTaskPanel: () => edu.setTaskPanelOpen(!edu.isTaskPanelOpen),
    openSubmitWork: () => modals.setSubmitWorkOpen(true),
    openReviewBatch: edu.handleOpenReviewBatch,
    showNotice: modals.showNotice,
  });

  const showLeftCard =
    !modals.presentationMode &&
    !modals.panelsCollapsed &&
    (modals.showLayers ||
      (Boolean(edu.activeTask) && edu.isTaskPanelOpen) ||
      (Boolean(edu.activeSubmission) && edu.isReviewPanelOpen));
  const showRightCard = !modals.presentationMode && !modals.panelsCollapsed && modals.showInspector;
  const toolbarVisible = modals.showToolbar && !modals.panelsCollapsed && !modals.presentationMode;

  const docking = useWorkspaceDocking({
    settings,
    updateSettings,
    toolbarVisible,
    showLeftCard,
    showRightCard,
  });

  const hasGroupSel = selectedLayers.some(
    (l) => l.type === 'group' || (l.type === 'path' && !l.locked && l.subpaths.length > 1)
  );
  const hasTextSel = selectedLayers.some((l) => l.type === 'text');
  const pathCountSel = selectedLayers.filter((l) => l.type === 'path').length;
  const singleSelectedLayer = selectedLayers.length === 1 ? selectedLayers[0] : null;

  const masterComponents = useMemo(
    () =>
      flattenLayers(scene.layers).filter(
        (l) => l.type === 'frame' && Boolean(l.isComponent)
      ),
    [scene.layers]
  );

  const memoArtboards = useMemo(() => getSceneArtboards(scene), [scene]);

  const sidePanelSurfaceCls =
    'rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-panel)]';

  const leftCardContent = (
    <>
      <div className="ui-seg-track mx-2 mt-2 flex shrink-0 items-stretch gap-1 rounded-lg p-0.5">
        <button
          type="button"
          onClick={() => modals.setLeftPanelTab('layers')}
          className={`flex min-h-7 min-w-fit flex-1 items-center justify-center rounded-md px-1.5 py-1 text-[11px] font-medium leading-tight whitespace-nowrap transition-colors ${
            modals.leftPanelTab === 'layers'
              ? 'ui-seg-active'
              : 'text-paper-muted hover:text-paper-ink'
          }`}
        >
          <span>Слои</span>
        </button>
        <button
          type="button"
          onClick={() => modals.setLeftPanelTab('assets')}
          title={
            masterComponents.length > 0
              ? `Ассеты (${masterComponents.length})`
              : 'Ассеты'
          }
          className={`flex min-h-7 min-w-fit flex-1 items-center justify-center rounded-md px-1.5 py-1 text-[11px] font-medium leading-tight whitespace-nowrap transition-colors ${
            modals.leftPanelTab === 'assets'
              ? 'ui-seg-active'
              : 'text-paper-muted hover:text-paper-ink'
          }`}
        >
          <span>Ассеты</span>
        </button>
        {edu.activeTask && (
          <button
            type="button"
            title={`Задание (${edu.activeTaskSummary?.passed ?? 0}/${edu.activeTaskSummary?.total ?? 0})`}
            onClick={() => {
              edu.setTaskPanelOpen(true);
              modals.setLeftPanelTab('task');
            }}
            className={`flex min-h-7 min-w-fit flex-1 items-center justify-center rounded-md px-1.5 py-1 text-[11px] font-medium leading-tight whitespace-nowrap transition-colors ${
              modals.leftPanelTab === 'task'
                ? 'ui-seg-active'
                : 'text-paper-muted hover:text-paper-ink'
            }`}
          >
            <span>Задание</span>
          </button>
        )}
        {edu.activeSubmission && (
          <button
            type="button"
            onClick={() => {
              useReviewStore.getState().setPanelOpen(true);
              modals.setLeftPanelTab('review');
            }}
            className={`flex min-h-7 min-w-fit flex-1 items-center justify-center rounded-md px-1.5 py-1 text-[11px] font-medium leading-tight whitespace-nowrap transition-colors ${
              modals.leftPanelTab === 'review'
                ? 'ui-seg-active'
                : 'text-paper-muted hover:text-paper-ink'
            }`}
          >
            <span>Проверка</span>
          </button>
        )}
      </div>

      {edu.activeSubmission && modals.leftPanelTab === 'review' ? (
        <Suspense fallback={null}>
          <TeacherReviewPanel
            scene={scene}
            onNotice={modals.showNotice}
            onFocusPoint={(x, y) => {
              canvasRef.current?.focusPoint(x, y);
            }}
            onReworkTask={edu.handleReworkSubmission}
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
      ) : edu.activeTask && modals.leftPanelTab === 'task' ? (
        <Suspense fallback={null}>
          <TaskPanel
            scene={scene}
            embedded
            onRunPreflight={modals.handleRunPreflight}
            onOpenDocSetup={() => {
              deselectAllLayers();
              modals.setPanelsCollapsed(false);
              modals.setShowInspector(true);
              requestAnimationFrame(() => {
                const scroller = document.querySelector(
                  '[data-tour="inspector.root"] .panel-scroll'
                );
                if (scroller instanceof HTMLElement) {
                  scroller.scrollTop = 0;
                }
              });
              modals.showNotice('Параметры листа открыты в Инспекторе справа');
            }}
            onOpenInspector={() => {
              modals.setPanelsCollapsed(false);
              modals.setShowInspector(true);
            }}
            onOpenLayers={() => {
              modals.setPanelsCollapsed(false);
              modals.setShowLayers(true);
              modals.setLeftPanelTab('layers');
            }}
            onNotice={modals.showNotice}
          />
        </Suspense>
      ) : modals.leftPanelTab === 'assets' ? (
        <AssetsPanel
          scene={scene}
          selectedIds={selectedIds}
          onSelectMaster={(masterId) => {
            setSelectedIds([masterId]);
            setSelectedNode(null);
            requestAnimationFrame(() => canvasRef.current?.zoomToSelection());
          }}
          onNotice={modals.showNotice}
        />
      ) : (
        <LayersPanel
          layers={scene.layers}
          artboards={memoArtboards}
          activeArtboardId={activeArtboardId}
          selectedIds={selectedIds}
          editingGroupId={editingGroupId}
          onSelectArtboard={cmds.handleSelectArtboardFromPanel}
          onAddArtboard={cmds.handleAddArtboardFromPanel}
          onDuplicateArtboard={cmds.handleDuplicateArtboardFromPanel}
          onDeleteArtboard={cmds.handleDeleteArtboardFromPanel}
          onSelectLayer={cmds.handleSelectLayer}
          onEnterGroup={cmds.handleEnterGroup}
          onToggleVisible={cmds.handleToggleLayerVisible}
          onToggleLocked={cmds.handleToggleLayerLocked}
          onRenameLayer={cmds.handleRenameLayer}
          onMoveLayer={cmds.handleMoveLayer}
          onMoveLayerTo={moveLayerTo}
          onDeleteLayer={cmds.handleDeleteLayerById}
          onDeleteSelected={deleteLayers}
          onReleaseMask={cmds.handleReleaseMaskById}
          onGroupSelected={cmds.handleGroupSelectedLayers}
          onCreateClipMask={cmds.handleCreateClipMaskSelected}
        />
      )}
    </>
  );

  return (
    <div
      onContextMenu={cmds.handleRootContextMenu}
      onDragOver={fileHandlers.handleDragOver}
      onDragLeave={fileHandlers.handleDragLeave}
      onDrop={fileHandlers.handleDrop}
      className="flex h-dvh w-screen flex-col overflow-hidden bg-[var(--bg-shell)] text-paper-ink"
    >
      {!modals.presentationMode && (
        <TopBar
          documentName={scene.name}
          isDirty={isDirty}
          documentTabs={documentTabs}
          activeTabId={activeTabId}
          onSelectTab={handleSelectTab}
          onCloseTab={handleCloseTab}
          onNewTab={handleNewTab}
          canUndo={canUndo}
          canRedo={canRedo}
          menuState={menuState}
          menuActions={{
            ...menuActions,
            onOpenHome: () => modals.openHomeSection('home'),
            onLockedFeature: modals.setLockedFeatureName,
          }}
          onRenameDocument={(name) => updateArtboard({ name })}
          onUndo={undoCommand}
          onRedo={redoCommand}
          onOpenCommandBar={modals.openCommandBar}
          onLockedFeature={modals.setLockedFeatureName}
          onRunPreflight={modals.handleRunPreflight}
          activeTaskSummary={edu.activeTaskSummary}
          onToggleTaskPanel={edu.handleToggleTaskPanel}
          aiDisabled={aiDisabled}
          classroomMode={classroomMode}
          courseLabel={runtimePolicy.courseLabel}
          examDurationMinutes={runtimePolicy.examDurationMinutes}
          onExamTimeUp={() =>
            modals.showNotice('Время демонстрационного экзамена вышло — сохраните и сдайте работу')
          }
          onOpenSubmitWork={IS_WEB_DEMO ? undefined : () => modals.setSubmitWorkOpen(true)}
          onFitArtboard={cmds.handleFitArtboard}
          onExportDocument={() => modals.openRasterExport('png', 'artboard')}
          onOpenSettings={() => modals.openSettingsTab(null)}
          isHomeOpen={modals.isHomeOpen}
          isSettingsOpen={modals.isHomeOpen && modals.homeSection === 'settings'}
          panelArrangement={settings.panelArrangement}
          onChangePanelArrangement={(panelArrangement) => updateSettings({ panelArrangement })}
          uiScale={settings.uiScale}
          onChangeUiScale={(uiScale) => updateSettings({ uiScale })}
          showToolbar={modals.showToolbar}
          onToggleToolbar={() => modals.setShowToolbar((v) => !v)}
          showLayers={modals.showLayers}
          onToggleLayers={() => modals.setShowLayers((v) => !v)}
          showInspector={modals.showInspector}
          onToggleInspector={() => modals.setShowInspector((v) => !v)}
          onResetLayout={() => {
            updateSettings({
              panelArrangement: 'standard',
              toolbarPosition: 'left',
              uiScale: 100,
              layersWidth: null,
              inspectorWidth: null,
            });
            modals.setShowToolbar(true);
            modals.setShowLayers(true);
            modals.setShowInspector(true);
            modals.setPanelsCollapsed(false);
          }}
          panelsCollapsed={modals.panelsCollapsed}
          onTogglePanelsCollapse={modals.togglePanelsCollapse}
        />
      )}

      {modals.isHomeOpen && (
        <HomeScreen
          isOpen={modals.isHomeOpen}
          section={modals.homeSection}
          onSectionChange={(nextSection) => {
            if (nextSection === 'tutorial') {
              edu.openTutorial();
              return;
            }
            useTutorialStore.getState().closeAcademy();
            modals.setHomeSection(nextSection);
          }}
          activeSettingsTab={modals.activeSettingsTab}
          onSettingsTabChange={modals.setActiveSettingsTab}
          canReturnToCanvas
          activeDocumentName={scene.name}
          onReturnToCanvas={() => {
            useTutorialStore.getState().closeAcademy();
            modals.setIsHomeOpen(false);
          }}
          onCreateDocument={(opts) => cmds.handleCreateDocument(opts)}
          onOpenProject={fileHandlers.requestOpenProject}
          onOpenRecentProject={fileHandlers.handleOpenRecentProject}
          onRestoreDraft={(draftScene) => cmds.handleRestoreDraft(draftScene)}
          onOpenTutorial={edu.openTutorial}
          onStartLiveTutorialStep={edu.handleStartLiveTutorialStep}
          onLockedFeature={modals.setLockedFeatureName}
          onOpenTask={(task: LocusTask) => {
            useTutorialStore.getState().closeAcademy();
            useDocumentTabsStore
              .getState()
              .prepareSlotForIncomingDocument(null, canvasRef.current?.getViewportCamera() ?? null);
            activateLoadedTask(task);
            modals.setIsHomeOpen(false);
            requestAnimationFrame(() => {
              canvasRef.current?.fitArtboard();
            });
            modals.showNotice(`Задание «${task.title}» открыто`);
          }}
          onOpenDemoScene={(demoScene: Scene) => {
            useTutorialStore.getState().closeAcademy();
            useTaskStore.getState().closeTask();
            useReviewStore.getState().closeReview();
            useDocumentTabsStore
              .getState()
              .prepareSlotForIncomingDocument(null, canvasRef.current?.getViewportCamera() ?? null);
            loadScene(structuredClone(demoScene));
            modals.setIsHomeOpen(false);
            requestAnimationFrame(() => {
              canvasRef.current?.fitArtboard();
            });
            modals.showNotice(`Открыта демо-сцена «${demoScene.name}»`);
          }}
        />
      )}

      <div
        className={
          modals.isHomeOpen
            ? 'hidden'
            : 'relative flex min-h-0 flex-1 overflow-hidden'
        }
      >
        {/* Persistent Canvas Viewport (never unmounts when switching Dock/Island/Free or panels) */}
        <div
          style={
            modals.presentationMode
              ? { top: 0, left: 0, right: 0, bottom: 0 }
              : {
                  top: TOP_PAD,
                  left: docking.dockLeftInset,
                  right: docking.dockRightInset,
                  bottom: docking.dockBottomInset,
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
            outlineMode={modals.outlineMode || edu.reviewXrayWireframe}
            hudOffset={{ left: 0, bottom: 0, top: 0 }}
            onZoomChange={setZoomPercent}
            onColorSampled={(hex, target) =>
              modals.showNotice(
                target === 'stroke'
                  ? `Цвет обводки: ${hex}`
                  : `Цвет заливки: ${hex}`
              )
            }
            onOpenContextMenu={({ x, y, layerId }) => {
              const store = useEditorStore.getState();
              let nextLayerIds: string[] = [];
              if (layerId) {
                if (store.selectedIds.includes(layerId)) {
                  nextLayerIds = store.selectedIds;
                } else {
                  store.setSelectedIds([layerId]);
                  nextLayerIds = [layerId];
                }
              }
              modals.setContextMenu({
                x,
                y,
                area: 'canvas',
                layerIds: nextLayerIds,
                editableElement: null,
              });
            }}
          />
        </div>

        {modals.presentationMode && (
          <button
            type="button"
            onClick={() => modals.setPresentationMode(false)}
            className="fixed top-3 right-3 z-30 flex items-center gap-1.5 rounded-xl border border-ui-border-soft bg-paper-panel/90 px-3 py-1.5 text-[11.5px] font-medium text-paper-ink opacity-50 transition-opacity hover:opacity-100 ui-surface-shadow"
          >
            <span>Выйти из презентации</span>
            <span className="font-display text-[10px] text-paper-muted">Tab · Esc</span>
          </button>
        )}

        {/* Island / Floating Toolbar */}
        <div
          ref={docking.toolbarWrapRef}
          aria-hidden={!toolbarVisible}
          style={
            docking.isFloatingToolbar
              ? {
                  position: 'fixed',
                  left: docking.floatingToolbarX,
                  top: docking.floatingToolbarY,
                  zIndex: docking.toolbarDrag ? 40 : 32,
                  transform: docking.toolbarDrag
                    ? `translate3d(${docking.toolbarDrag.dx}px, ${docking.toolbarDrag.dy}px, 0)`
                    : 'translate3d(0, 0, 0)',
                  transition: 'opacity 140ms ease',
                }
              : {
                  top: TOP_PAD,
                  bottom: BOTTOM_PAD,
                  ...(settings.toolbarPosition === 'right'
                    ? { right: EDGE_PAD }
                    : { left: EDGE_PAD }),
                  transform: docking.toolbarDrag
                    ? `translate3d(${docking.toolbarDrag.dx}px, ${docking.toolbarDrag.dy}px, 0)`
                    : toolbarVisible
                      ? 'translate3d(0, 0, 0)'
                      : settings.toolbarPosition === 'right'
                        ? 'translate3d(64px, 0, 0)'
                        : 'translate3d(-64px, 0, 0)',
                  ...(docking.toolbarDrag || docking.toolbarSkipMotion
                    ? { transition: 'none', zIndex: 40 }
                    : {}),
                }
          }
          className={`${
            docking.isFloatingToolbar || docking.toolbarDrag || docking.toolbarSkipMotion
              ? ''
              : 'panel-motion '
          }${docking.isFloatingToolbar ? 'fixed' : 'absolute z-20'} ${
            toolbarVisible
              ? 'pointer-events-auto opacity-100'
              : 'pointer-events-none opacity-0'
          }`}
        >
          <Toolbar
            activeTool={activeTool}
            showGrid={settings.showGrid}
            snapEnabled={snapEnabled}
            showRulers={settings.showRulers}
            showPrintMarks={settings.showPrintMarks}
            outlineMode={modals.outlineMode}
            smartShapePreset={smartShapeOptions.preset}
            textToolMode={textToolMode}
            knifeToolMode={knifeToolMode}
            orientation={docking.toolbarOrientation}
            floating={docking.isFloatingToolbar}
            popoverSide={docking.toolbarPopoverSide}
            size={uiScaleToTier(settings.uiScale)}
            onGripPointerDown={docking.handleToolbarGripPointerDown}
            onGripDoubleClick={docking.handleToolbarGripDoubleClick}
            onSelectTool={setActiveTool}
            onToggleHand={toggleHandTool}
            onSelectShapePreset={(preset) => setSmartShapeOptions({ preset })}
            onSelectTextMode={setTextToolMode}
            onCreateCircleText={cmds.handleCreateCircleText}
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
              modals.showNotice(`Создан фрейм «${preset.name}» (${preset.width}×${preset.height})`);
            }}
            onPlaceImage={() => void fileHandlers.handlePlaceImage()}
            onOpenQrModal={() => modals.setQrModalOpen(true)}
            onOpenIconCatalog={(tab) => modals.openIconCatalog(tab ?? 'icons')}
            onToggleGrid={cmds.handleToggleGrid}
            onToggleSnap={cmds.handleToggleSnap}
            onToggleRulers={cmds.handleToggleRulers}
            onTogglePrintMarks={cmds.handleTogglePrintMarks}
            onToggleOutline={() => modals.setOutlineMode((v) => !v)}
            onFitArtboard={cmds.handleFitArtboard}
          />
        </div>

        {/* Floating contextual selection bar (multi-selection / group / text outlines) */}
        {!modals.presentationMode && (
          <SelectionActionBar
            selectedCount={selectedIds.length}
            selectedObjectName={singleSelectedLayer?.name ?? null}
            selectedObjectType={singleSelectedLayer?.type ?? null}
            hasGroupSelected={hasGroupSel}
            hasTextSelected={hasTextSel}
            canBoolean={pathCountSel >= 2}
            onGroup={() => cmds.handleGroupLayers(selectedIds)}
            onUngroup={() => cmds.handleUngroupLayers(selectedIds)}
            onCreateClipMask={() => cmds.handleCreateClipMask(selectedIds)}
            onConvertToOutlines={() => void cmds.handleConvertToOutlines(selectedIds)}
            onBooleanOp={(op) => cmds.handleBooleanOp(selectedIds, op)}
            onAlign={(mode) => alignLayers(selectedIds, mode)}
            onTidyUp={() => tidyUpLayers(selectedIds)}
          />
        )}

        {/* Drop-zone preview while dragging Toolbar toward left or right edge */}
        {docking.toolbarDrag && docking.toolbarDrag.snapTarget !== 'floating' && (
          <div
            className={`pointer-events-none fixed top-14 bottom-8 z-30 flex items-center justify-center rounded-xl border-2 border-dashed border-[var(--border-active)] bg-[var(--bg-panel)]/60 w-12 ${
              docking.toolbarDrag.snapTarget === 'left' ? 'left-1.5' : 'right-1.5'
            }`}
          />
        )}

        {/* Drop-zone preview while dragging Side Panel */}
        {docking.panelDrag && (
          <div
            className={`pointer-events-none fixed top-14 bottom-8 z-30 flex items-center justify-center rounded-2xl border-2 border-dashed border-[var(--border-active)] bg-[var(--bg-panel)]/50 text-[12px] font-medium text-paper-ink ${
              (docking.panelDrag.targetArrangement === 'standard' &&
                docking.panelDrag.panel === 'layers') ||
              (docking.panelDrag.targetArrangement === 'swapped' &&
                docking.panelDrag.panel === 'inspector')
                ? 'left-14 w-60'
                : 'right-3 w-64'
            }`}
          >
            <span className="rounded-lg border border-[var(--border-subtle)] bg-paper-panel px-3 py-1.5">
              {docking.panelDrag.targetArrangement === 'standard' ? 'Классика' : 'Зеркало'}
            </span>
          </div>
        )}

        {/* Layers / Assets / Task Dock Card */}
        <aside
          aria-hidden={!showLeftCard}
          style={{
            top: TOP_PAD,
            bottom: BOTTOM_PAD,
            width: docking.layersWidth,
            ...(docking.layersLeftPx !== null
              ? { left: docking.layersLeftPx }
              : { right: docking.layersRightPx ?? EDGE_PAD }),
            transform:
              docking.panelDrag?.panel === 'layers'
                ? `translate3d(${docking.panelDrag.dx}px, ${docking.panelDrag.dy}px, 0)`
                : showLeftCard
                  ? 'translate3d(0, 0, 0)'
                  : docking.layersSlotSide === 'right'
                    ? 'translate3d(28px, 0, 0)'
                    : 'translate3d(-28px, 0, 0)',
            ...(docking.panelDrag?.panel === 'layers' ? { transition: 'none', zIndex: 35 } : {}),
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
            onPointerDown={(e) => docking.handlePanelGripPointerDown('layers', e)}
            className="group flex h-3.5 w-full shrink-0 cursor-grab touch-none items-center justify-center active:cursor-grabbing"
          >
            <span className="h-1 w-9 rounded-full bg-paper-muted/35 transition-colors group-hover:bg-paper-ink/70" />
          </div>
          {leftCardContent}
          <div
            onPointerDown={(e) =>
              docking.handlePanelResizePointerDown(
                'layers',
                docking.layersSlotSide,
                docking.layersWidth,
                e
              )
            }
            onDoubleClick={() => updateSettings({ layersWidth: null })}
            title="Потяните, чтобы изменить ширину (двойной клик — сбросить)"
            className={`absolute top-0 bottom-0 z-10 w-1.5 cursor-col-resize transition-colors hover:bg-paper-accent/50 ${
              docking.layersSlotSide === 'left' ? 'right-0' : 'left-0'
            }`}
          />
        </aside>

        {/* Inspector Dock Card */}
        <aside
          aria-hidden={!showRightCard}
          style={{
            top: TOP_PAD,
            bottom: BOTTOM_PAD,
            width: docking.inspectorWidth,
            ...(docking.inspectorLeftPx !== null
              ? { left: docking.inspectorLeftPx }
              : { right: docking.inspectorRightPx ?? EDGE_PAD }),
            transform:
              docking.panelDrag?.panel === 'inspector'
                ? `translate3d(${docking.panelDrag.dx}px, ${docking.panelDrag.dy}px, 0)`
                : showRightCard
                  ? 'translate3d(0, 0, 0)'
                  : docking.inspectorSlotSide === 'right'
                    ? 'translate3d(28px, 0, 0)'
                    : 'translate3d(-28px, 0, 0)',
            ...(docking.panelDrag?.panel === 'inspector' ? { transition: 'none', zIndex: 35 } : {}),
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
            onPointerDown={(e) => docking.handlePanelGripPointerDown('inspector', e)}
            className="group flex h-3.5 w-full shrink-0 cursor-grab touch-none items-center justify-center active:cursor-grabbing"
          >
            <span className="h-1 w-9 rounded-full bg-paper-muted/35 transition-colors group-hover:bg-paper-ink/70" />
          </div>
          <Inspector
            scene={scene}
            selectedIds={selectedIds}
            activeArtboardId={activeArtboardId}
            activeTool={activeTool}
            smartShapeOptions={smartShapeOptions}
            pencilSmoothness={pencilSmoothness}
            onChangeSmartShapeOptions={setSmartShapeOptions}
            onChangePencilSmoothness={setPencilSmoothness}
            onSelectArtboard={cmds.handleSelectArtboard}
            onAddArtboard={cmds.handleAddArtboard}
            onDuplicateArtboard={cmds.handleDuplicateArtboard}
            onDeleteArtboard={cmds.handleDeleteArtboard}
            onUpdateArtboard={cmds.handleUpdateActiveArtboard}
            showPrintMarks={settings.showPrintMarks}
            onTogglePrintMarks={cmds.handleTogglePrintMarks}
            onExportArtboard={fileHandlers.handleExportArtboard}
            onImportBackgroundImage={() => void fileHandlers.handleImportBackgroundImage()}
            onUpdateLayers={updateLayers}
            onGroupLayers={cmds.handleGroupLayers}
            onUngroupLayers={cmds.handleUngroupLayers}
            onEnterGroup={cmds.handleEnterGroup}
            onUploadFont={modals.openFontImport}
            onSmoothLayers={(ids) => smoothLayers(ids, 1)}
            onWobbleLayers={(ids, intensity) => wobbleLayers(ids, intensity)}
            onDuplicateLayers={(ids) => duplicateLayers(ids, 16, 16)}
            onDeleteLayers={deleteLayers}
            onReorderLayer={(id, mode) => reorderLayer(id, mode)}
            onAlignLayers={alignLayers}
            onFlipLayers={flipLayers}
            onBooleanOp={cmds.handleBooleanOp}
            onCreateClipMask={cmds.handleCreateClipMask}
            onReleaseClipMask={(maskId) => releaseClipMask(maskId)}
            onDetachFromMask={(layerId) => setClipMask(null, [layerId])}
            onReplaceImage={(layerId) => void fileHandlers.handleReplaceImage(layerId)}
            onTraceImage={cmds.handleTraceImage}
            onEditTextOnCanvas={(layerId) =>
              canvasRef.current?.startTextEditing(layerId, false)
            }
            onTransformTextCase={transformTextCase}
            onConvertToOutlines={(ids) => void cmds.handleConvertToOutlines(ids)}
            onSplitText={cmds.handleSplitText}
            onAttachTextToPath={cmds.handleAttachTextToPath}
            onDetachTextFromPath={cmds.handleDetachTextFromPath}
            onApplyTextPathArc={(layerId, arc) => applyTextPathArc(layerId, arc)}
            onCreateTextOnPath={cmds.handleCreateTextOnPathFromShape}
            onSplitCompound={cmds.handleSplitCompound}
            onCombineCompound={cmds.handleCombineCompound}
            onOffsetLayers={cmds.handleOffsetLayers}
            onOutlineStroke={cmds.handleOutlineStroke}
            onSimplifyLayers={(ids) => simplifyPathLayers(ids, 2.5)}
            focusedEffect={modals.focusedEffect}
            onConsumeFocusedEffect={() => modals.setFocusedEffect(null)}
            onUpdateEffects={updateLayerEffects}
            onExpandAppearance={cmds.handleExpandAppearance}
            onCopySvg={() => fileHandlers.handleCopySvg()}
            onExportSelectionRaster={() => fileHandlers.handleExportSelectionRaster()}
            onOpenRecolor={() => modals.setRecolorOpen(true)}
          />
          <div
            onPointerDown={(e) =>
              docking.handlePanelResizePointerDown(
                'inspector',
                docking.inspectorSlotSide,
                docking.inspectorWidth,
                e
              )
            }
            onDoubleClick={() => updateSettings({ inspectorWidth: null })}
            title="Потяните, чтобы изменить ширину (двойной клик — сбросить)"
            className={`absolute top-0 bottom-0 z-10 w-1.5 cursor-col-resize transition-colors hover:bg-paper-accent/50 ${
              docking.inspectorSlotSide === 'left' ? 'right-0' : 'left-0'
            }`}
          />
        </aside>
      </div>

      {!modals.presentationMode && !modals.isHomeOpen && (
        <StatusBar
          scene={scene}
          activeArtboardId={activeArtboardId}
          showPerfStats={settings.showPerfStats}
          performanceMode={settings.performanceMode}
          trimView={trimView}
          onToggleTrimView={() => setTrimView(!trimView)}
          activeTool={activeTool}
          smartShapePreset={smartShapeOptions.preset}
          selectedCount={selectedIds.length}
        />
      )}

      <AppModalsHost
        scene={scene}
        selectedIds={selectedIds}
        selectedLayers={selectedLayers}
        activeArtboardId={activeArtboardId}
        canvasRef={canvasRef}
        aiDisabled={aiDisabled}
        toolbarPosition={settings.toolbarPosition}
        toolbarOrientation={docking.toolbarOrientation}
        showToolbar={modals.showToolbar}
        showLayers={modals.showLayers}
        showInspector={modals.showInspector}
        isFileDragHover={fileHandlers.isFileDragHover}
        notice={modals.notice}
        setNotice={modals.setNotice}
        showNotice={modals.showNotice}
        contextMenu={modals.contextMenu}
        setContextMenu={modals.setContextMenu}
        onContextMenuAction={cmds.handleContextMenuAction}
        isCommandBarOpen={modals.isCommandBarOpen}
        setIsCommandBarOpen={modals.setIsCommandBarOpen}
        preflightTrigger={modals.preflightTrigger}
        setPreflightTrigger={modals.setPreflightTrigger}
        openCommandBar={modals.openCommandBar}
        closeCommandBar={modals.closeCommandBar}
        openSettingsTab={modals.openSettingsTab}
        isWebWelcomeOpen={modals.isWebWelcomeOpen}
        setIsWebWelcomeOpen={modals.setIsWebWelcomeOpen}
        openHomeSection={modals.openHomeSection}
        requestOpenProject={fileHandlers.requestOpenProject}
        onCreateDocument={(opts) =>
          guardUnsaved(() => cmds.handleCreateDocument(opts))
        }
        hasTutorialHighlight={hasTutorialHighlight}
        setPanelsCollapsed={modals.setPanelsCollapsed}
        setShowToolbar={modals.setShowToolbar}
        setShowLayers={modals.setShowLayers}
        setShowInspector={modals.setShowInspector}
        openTutorial={edu.openTutorial}
        rasterExportOpen={modals.rasterExportOpen}
        setRasterExportOpen={modals.setRasterExportOpen}
        rasterExportFormat={modals.rasterExportFormat}
        rasterExportScope={modals.rasterExportScope}
        preflightOpen={modals.preflightOpen}
        setPreflightOpen={modals.setPreflightOpen}
        setSelectedIds={setSelectedIds}
        setSelectedNode={setSelectedNode}
        onConvertToOutlines={cmds.handleConvertToOutlines}
        openPrintExport={modals.openPrintExport}
        printExportOpen={modals.printExportOpen}
        setPrintExportOpen={modals.setPrintExportOpen}
        submitWorkOpen={modals.submitWorkOpen}
        setSubmitWorkOpen={modals.setSubmitWorkOpen}
        taskBuilderOpen={modals.taskBuilderOpen}
        setTaskBuilderOpen={modals.setTaskBuilderOpen}
        editingTaskForBuilder={modals.editingTaskForBuilder}
        setEditingTaskForBuilder={modals.setEditingTaskForBuilder}
        isUnsavedOpen={isUnsavedOpen}
        isSavingBeforeAction={isSavingBeforeAction}
        cancelUnsaved={cancelUnsaved}
        resolveUnsaved={resolveUnsaved}
        effectModalTarget={modals.effectModalTarget}
        setEffectModalTarget={modals.setEffectModalTarget}
        vectorExportFormat={modals.vectorExportFormat}
        setVectorExportFormat={modals.setVectorExportFormat}
        lockedFeatureName={modals.lockedFeatureName}
        setLockedFeatureName={modals.setLockedFeatureName}
        snapshotsOpen={modals.snapshotsOpen}
        setSnapshotsOpen={modals.setSnapshotsOpen}
        recolorOpen={modals.recolorOpen}
        setRecolorOpen={modals.setRecolorOpen}
        batchExportOpen={modals.batchExportOpen}
        setBatchExportOpen={modals.setBatchExportOpen}
        qrModalOpen={modals.qrModalOpen}
        setQrModalOpen={modals.setQrModalOpen}
        iconCatalogOpen={modals.iconCatalogOpen}
        setIconCatalogOpen={modals.setIconCatalogOpen}
        iconCatalogTab={modals.iconCatalogTab}
        repeatModalOpen={modals.repeatModalOpen}
        setRepeatModalOpen={modals.setRepeatModalOpen}
        blendModalOpen={modals.blendModalOpen}
        setBlendModalOpen={modals.setBlendModalOpen}
        printCalcOpen={modals.printCalcOpen}
        setPrintCalcOpen={modals.setPrintCalcOpen}
        macrosModalOpen={modals.macrosModalOpen}
        setMacrosModalOpen={modals.setMacrosModalOpen}
        classroomConfigOpen={modals.classroomConfigOpen}
        setClassroomConfigOpen={modals.setClassroomConfigOpen}
        setActiveTool={setActiveTool}
        fontImportOpen={modals.fontImportOpen}
        setFontImportOpen={modals.setFontImportOpen}
        findReplaceOpen={modals.findReplaceOpen}
        setFindReplaceOpen={modals.setFindReplaceOpen}
      />
    </div>
  );
}

export default App;
