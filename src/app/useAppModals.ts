import { useCallback, useEffect, useRef, useState } from 'react';
import type { ContextMenuArea } from '../core/contextMenu';
import type { VectorSaveFormat } from '../core/documentFile';
import type { LocusTask } from '../education/taskTypes';
import { isTauri } from '../platform/io';
import { useTutorialStore } from '../tutorial/store';
import type { HomeSectionId } from '../ui/HomeScreen';
import type { EffectTarget } from '../ui/inspector/EffectControls';
import type { SettingsTabId } from '../ui/SettingsModal';

export interface AppContextMenuState {
  x: number;
  y: number;
  area: ContextMenuArea;
  layerIds: string[];
  editableElement: HTMLElement | null;
}

export type LeftPanelTab = 'layers' | 'assets' | 'task' | 'review';

export interface UseAppModalsOptions {
  aiDisabled: boolean;
  hasTutorialHighlight: boolean;
}

export function useAppModals({
  aiDisabled,
  hasTutorialHighlight,
}: UseAppModalsOptions) {
  const [isHomeOpen, setIsHomeOpen] = useState(() => isTauri());
  const [homeSection, setHomeSection] = useState<HomeSectionId>('home');
  const [isWebWelcomeOpen, setIsWebWelcomeOpen] = useState(() => !isTauri());
  const [lockedFeatureName, setLockedFeatureName] = useState<string | null>(null);
  const [editingTaskForBuilder, setEditingTaskForBuilder] = useState<LocusTask | null>(null);
  const [activeSettingsTab, setActiveSettingsTab] = useState<SettingsTabId>('appearance');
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
  const [iconCatalogOpen, setIconCatalogOpen] = useState(false);
  const [iconCatalogTab, setIconCatalogTab] = useState<'icons' | 'shapes'>('icons');
  const [repeatModalOpen, setRepeatModalOpen] = useState(false);
  const [blendModalOpen, setBlendModalOpen] = useState(false);
  const [printCalcOpen, setPrintCalcOpen] = useState(false);
  const [macrosModalOpen, setMacrosModalOpen] = useState(false);
  const [classroomConfigOpen, setClassroomConfigOpen] = useState(false);
  const [fontImportOpen, setFontImportOpen] = useState(false);
  const [findReplaceOpen, setFindReplaceOpen] = useState(false);
  const [recolorOpen, setRecolorOpen] = useState(false);
  const [rasterExportFormat, setRasterExportFormat] = useState<'png' | 'jpg' | 'webp'>('png');
  const [rasterExportScope, setRasterExportScope] = useState<'artboard' | 'selection'>('artboard');
  const [focusedEffect, setFocusedEffect] = useState<EffectTarget | null>(null);
  const [effectModalTarget, setEffectModalTarget] = useState<EffectTarget | null>(null);
  const [showToolbar, setShowToolbar] = useState(true);
  const [showLayers, setShowLayers] = useState(true);
  const [showInspector, setShowInspector] = useState(true);
  const [panelsCollapsed, setPanelsCollapsed] = useState(false);
  const [presentationMode, setPresentationMode] = useState(false);
  const [leftPanelTab, setLeftPanelTab] = useState<LeftPanelTab>('layers');
  const [outlineMode, setOutlineMode] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [contextMenu, setContextMenu] = useState<AppContextMenuState | null>(null);

  const noticeTimerRef = useRef<number | null>(null);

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

  const openIconCatalog = useCallback((tab: 'icons' | 'shapes' = 'icons') => {
    setIconCatalogTab(tab);
    setIconCatalogOpen(true);
  }, []);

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
    if (hasTutorialHighlight) {
      setPresentationMode(false);
      setIsHomeOpen(false);
    }
  }, [hasTutorialHighlight]);

  useEffect(() => {
    if (aiDisabled) {
      setIsCommandBarOpen(false);
    }
  }, [aiDisabled]);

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

  const openSaveAsModal = useCallback((format: VectorSaveFormat = 'locus') => {
    setVectorExportFormat(format);
  }, []);

  const openFontImport = useCallback(() => {
    setContextMenu(null);
    setFontImportOpen(true);
  }, []);

  const isAnyAppModalOpen =
    isHomeOpen ||
    isWebWelcomeOpen ||
    isCommandBarOpen ||
    rasterExportOpen ||
    vectorExportFormat !== null ||
    printExportOpen ||
    preflightOpen ||
    qrModalOpen ||
    iconCatalogOpen ||
    repeatModalOpen ||
    blendModalOpen ||
    printCalcOpen ||
    macrosModalOpen ||
    classroomConfigOpen ||
    fontImportOpen ||
    findReplaceOpen ||
    recolorOpen ||
    snapshotsOpen ||
    batchExportOpen ||
    taskBuilderOpen ||
    submitWorkOpen ||
    effectModalTarget !== null ||
    lockedFeatureName !== null;

  return {
    isHomeOpen,
    setIsHomeOpen,
    homeSection,
    setHomeSection,
    openHomeSection,
    setIsStartModalOpen,
    isWebWelcomeOpen,
    setIsWebWelcomeOpen,
    lockedFeatureName,
    setLockedFeatureName,
    editingTaskForBuilder,
    setEditingTaskForBuilder,
    activeSettingsTab,
    setActiveSettingsTab,
    openSettingsTab,
    toggleSettingsModal,
    isCommandBarOpen,
    setIsCommandBarOpen,
    preflightTrigger,
    setPreflightTrigger,
    openCommandBar,
    closeCommandBar,
    rasterExportOpen,
    setRasterExportOpen,
    rasterExportFormat,
    rasterExportScope,
    openRasterExport,
    vectorExportFormat,
    setVectorExportFormat,
    openSaveAsModal,
    snapshotsOpen,
    setSnapshotsOpen,
    batchExportOpen,
    setBatchExportOpen,
    printExportOpen,
    setPrintExportOpen,
    openPrintExport,
    preflightOpen,
    setPreflightOpen,
    handleRunPreflight,
    taskBuilderOpen,
    setTaskBuilderOpen,
    submitWorkOpen,
    setSubmitWorkOpen,
    qrModalOpen,
    setQrModalOpen,
    iconCatalogOpen,
    setIconCatalogOpen,
    iconCatalogTab,
    setIconCatalogTab,
    openIconCatalog,
    repeatModalOpen,
    setRepeatModalOpen,
    blendModalOpen,
    setBlendModalOpen,
    printCalcOpen,
    setPrintCalcOpen,
    macrosModalOpen,
    setMacrosModalOpen,
    classroomConfigOpen,
    setClassroomConfigOpen,
    fontImportOpen,
    setFontImportOpen,
    openFontImport,
    findReplaceOpen,
    setFindReplaceOpen,
    recolorOpen,
    setRecolorOpen,
    focusedEffect,
    setFocusedEffect,
    effectModalTarget,
    setEffectModalTarget,
    showToolbar,
    setShowToolbar,
    showLayers,
    setShowLayers,
    showInspector,
    setShowInspector,
    panelsCollapsed,
    setPanelsCollapsed,
    togglePanelsCollapse,
    presentationMode,
    setPresentationMode,
    togglePresentationMode,
    exitPresentationMode,
    leftPanelTab,
    setLeftPanelTab,
    outlineMode,
    setOutlineMode,
    notice,
    setNotice,
    showNotice,
    contextMenu,
    setContextMenu,
    isAnyAppModalOpen,
  };
}
