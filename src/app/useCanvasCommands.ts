import {
  useCallback,
  type Dispatch,
  type MouseEvent as ReactMouseEvent,
  type RefObject,
  type SetStateAction,
} from 'react';
import { copySelectedLayers } from '../core/clipboard';
import { getActiveArtboard } from '../core/artboards';
import {
  addArtboard,
  attachTextToPath,
  booleanLayers,
  clearGuides,
  combineCompoundPathLayers,
  convertTextLayersToOutlines,
  copyGuidesToAllArtboards,
  createCircleTextPreset,
  createClipMaskFromSelection,
  createTextOnPathFromShape,
  deleteArtboard,
  deleteLayers,
  deselectAllLayers,
  detachTextFromPath,
  duplicateArtboard,
  duplicateLayers,
  expandLayerAppearance,
  groupLayers,
  loadScene,
  offsetPathLayers,
  outlineStrokeLayers,
  releaseClipMask,
  reorderLayer,
  resetDocument,
  runCommandBatch,
  selectAllLayers,
  splitCompoundPathLayers,
  splitTextLayers,
  traceImageLayer,
  type TextSplitMode,
  ungroupLayers,
  updateArtboard,
  updateArtboardById,
  updateLayers,
} from '../core/commands';
import {
  runTextContextAction,
  type ContextMenuActionId,
} from '../core/contextMenu';
import { findLayerById, flattenLayers, getParentGroupId } from '../core/layerTree';
import { rasterizeSceneToBytes } from '../export/rasterize';
import { useSettingsStore, type AppSettings } from '../core/settings';
import { useEditorStore } from '../core/store';
import { useDocumentTabsStore } from '../core/documentTabs';
import type {
  Artboard,
  DocumentUnit,
  FoldLine,
  PrintSettings,
  Scene,
  SelectedNodeRef,
  ToolType,
} from '../core/types';
import { useReviewStore } from '../education/reviewStore';
import { useTaskStore } from '../education/taskStore';
import type { BooleanOp } from '../engine/booleans';
import type { ImageTraceOptions } from '../engine/imageTrace';
import type { PaperCanvasHandle } from '../engine/PaperCanvas';
import { useTutorialStore } from '../tutorial/store';
import { isVectorEffectKind, type EffectTarget } from '../ui/inspector/EffectControls';
import type { SettingsTabId } from '../ui/SettingsModal';
import type { AppContextMenuState } from './useAppModals';

function formatArtboardCount(count: number): string {
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (mod10 === 1 && mod100 !== 11) return `${count} артборд`;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) {
    return `${count} артборда`;
  }
  return `${count} артбордов`;
}

export function copyActiveArtboardGuides(showNotice: (message: string) => void): void {
  const st = useEditorStore.getState();
  const activeAb = getActiveArtboard(st.scene, st.activeArtboardId);
  const guides = st.scene.guides ?? [];
  const sourceGuides = guides.filter(
    (g) =>
      g.artboardId === activeAb.id ||
      (!g.artboardId &&
        (g.orientation === 'vertical'
          ? g.position >= activeAb.x && g.position <= activeAb.x + activeAb.width
          : g.position >= activeAb.y && g.position <= activeAb.y + activeAb.height))
  );
  if (sourceGuides.length === 0) {
    showNotice('На активном артборде нет направляющих');
    return;
  }
  const result = copyGuidesToAllArtboards(activeAb.id);
  if (result.copiedCount === 0) {
    showNotice('Направляющие уже скопированы на все артборды');
    return;
  }
  showNotice(
    `Направляющие скопированы на ${formatArtboardCount(result.targetArtboardCount)}`
  );
}

function findEditableElement(target: EventTarget | null): HTMLElement | null {
  if (!(target instanceof HTMLElement)) return null;
  const element = target.closest(
    'input, textarea, select, [contenteditable="true"], [contenteditable=""]'
  );
  return element instanceof HTMLElement ? element : null;
}

export interface UseCanvasCommandsOptions {
  canvasRef: RefObject<PaperCanvasHandle | null>;
  settings: AppSettings;
  updateSettings: (patch: Partial<AppSettings>) => void;
  showNotice: (message: string) => void;
  setSelectedIds: (ids: string[]) => void;
  setSelectedNode: (node: SelectedNodeRef | null) => void;
  setActiveTool: (tool: ToolType) => void;
  setActiveArtboardId: (id: string) => void;
  setEditingGroupId: (groupId: string | null) => void;
  setIsHomeOpen: (open: boolean) => void;
  setEffectModalTarget: (target: EffectTarget | null) => void;
  contextMenu: AppContextMenuState | null;
  setContextMenu: (menu: AppContextMenuState | null) => void;
  setRecolorOpen: (open: boolean) => void;
  setShowToolbar: Dispatch<SetStateAction<boolean>>;
  setShowLayers: Dispatch<SetStateAction<boolean>>;
  setShowInspector: Dispatch<SetStateAction<boolean>>;
  setPanelsCollapsed: (collapsed: boolean) => void;
  openCommandBar: () => void;
  openSettingsTab: (tab?: SettingsTabId | null) => void;
  handleCopySvg: (ids?: string[]) => void;
  handleExportSelectionRaster: (ids?: string[]) => void;
  handlePasteFromClipboard: (inPlace?: boolean) => Promise<void>;
}

export function useCanvasCommands({
  canvasRef,
  settings,
  updateSettings,
  showNotice,
  setSelectedIds,
  setSelectedNode,
  setActiveTool,
  setActiveArtboardId,
  setEditingGroupId,
  setIsHomeOpen,
  setEffectModalTarget,
  contextMenu,
  setContextMenu,
  setRecolorOpen,
  setShowToolbar,
  setShowLayers,
  setShowInspector,
  setPanelsCollapsed,
  openCommandBar,
  openSettingsTab,
  handleCopySvg,
  handleExportSelectionRaster,
  handlePasteFromClipboard,
}: UseCanvasCommandsOptions) {
  const handleFitArtboard = useCallback(() => {
    canvasRef.current?.fitArtboard();
  }, [canvasRef]);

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
    showNotice(next ? 'Вылеты и зоны печати показаны' : 'Вылеты и зоны печати скрыты');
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

  const handleCopyGuidesToAllArtboards = useCallback(() => {
    copyActiveArtboardGuides(showNotice);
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
      useDocumentTabsStore
        .getState()
        .prepareSlotForIncomingDocument(null, canvasRef.current?.getViewportCamera() ?? null);
      loadScene(draftScene);
      useEditorStore.getState().setDirty(true);
      useTutorialStore.getState().closeAcademy();
      setIsHomeOpen(false);
      requestAnimationFrame(() => {
        canvasRef.current?.fitArtboard();
      });
      showNotice('Черновик восстановлен');
    },
    [canvasRef, setIsHomeOpen, showNotice]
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

  const handleCreateDocument = useCallback(
    (opts: {
      name: string;
      width: number;
      height: number;
      dpi: number;
      background: string;
      unit?: DocumentUnit;
      print?: PrintSettings;
      screenCount?: number;
      foldLines?: FoldLine[];
    }) => {
      useTaskStore.getState().closeTask();
      useReviewStore.getState().closeReview();
      useTutorialStore.getState().closeAcademy();
      useDocumentTabsStore
        .getState()
        .prepareSlotForIncomingDocument(null, canvasRef.current?.getViewportCamera() ?? null);
      resetDocument(opts);
      setIsHomeOpen(false);
      requestAnimationFrame(() => {
        canvasRef.current?.fitArtboard();
      });
    },
    [canvasRef, setIsHomeOpen]
  );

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
    [setEffectModalTarget, showNotice]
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
    [canvasRef, setActiveArtboardId]
  );

  const handleAddArtboard = useCallback(() => {
    const ab = addArtboard();
    requestAnimationFrame(() => canvasRef.current?.focusArtboard(ab.id));
    showNotice(`Добавлен «${ab.name}»`);
  }, [canvasRef, showNotice]);

  const handleDuplicateArtboard = useCallback(
    (id: string) => {
      const ab = duplicateArtboard(id);
      if (ab) {
        requestAnimationFrame(() => canvasRef.current?.focusArtboard(ab.id));
        showNotice(`Дублирован «${ab.name}»`);
      }
    },
    [canvasRef, showNotice]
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
    [canvasRef, showNotice]
  );

  const handleCreateCircleText = useCallback(() => {
    const created = createCircleTextPreset();
    setActiveTool('select');
    showNotice('Создан текст по кругу');
    requestAnimationFrame(() => {
      canvasRef.current?.startTextEditing(created.id, true);
    });
  }, [canvasRef, setActiveTool, showNotice]);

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

  const handleBooleanOp = useCallback(
    (ids: string[], operation: BooleanOp) => {
      const result = booleanLayers(ids, operation);
      if (!result) {
        showNotice('Фигуры не пересекаются или результат пуст');
      }
    },
    [showNotice]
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

  const handleSelectLayer = useCallback(
    (id: string, additive: boolean) => {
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
    },
    [setEditingGroupId, setSelectedIds, setSelectedNode]
  );

  const handleSelectArtboardFromPanel = useCallback(
    (id: string) => {
      setActiveArtboardId(id);
      canvasRef.current?.focusArtboard(id);
    },
    [canvasRef, setActiveArtboardId]
  );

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
    [canvasRef, showNotice]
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
    [canvasRef, showNotice]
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

  const handleRootContextMenu = useCallback(
    (event: ReactMouseEvent) => {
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
    },
    [setContextMenu]
  );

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
        case 'copyPng': {
          const targetIds = ids.length > 0 ? ids : useEditorStore.getState().selectedIds;
          const scene = useEditorStore.getState().scene;
          const artboardId = useEditorStore.getState().activeArtboardId ?? undefined;
          void (async () => {
            try {
              const { bytes } = await rasterizeSceneToBytes(scene, {
                format: 'png',
                scale: 2,
                quality: 1,
                transparent: targetIds.length > 0,
                backgroundColor: scene.background || '#ffffff',
                scope: targetIds.length > 0 ? 'selection' : 'artboard',
                selectedIds: targetIds.length > 0 ? targetIds : undefined,
                artboardId: targetIds.length > 0 ? undefined : artboardId,
              });
              if (
                typeof ClipboardItem !== 'undefined' &&
                navigator.clipboard?.write
              ) {
                const copyBuf = new ArrayBuffer(bytes.byteLength);
                new Uint8Array(copyBuf).set(bytes);
                const blob = new Blob([copyBuf], { type: 'image/png' });
                await navigator.clipboard.write([
                  new ClipboardItem({ 'image/png': blob }),
                ]);
                showNotice('PNG скопирован в буфер обмена (2×)');
              } else {
                showNotice('Буфер обмена не поддерживает вставку PNG в этом браузере');
              }
            } catch (err) {
              showNotice(
                err instanceof Error
                  ? `Не удалось скопировать PNG: ${err.message}`
                  : 'Не удалось скопировать PNG'
              );
            }
          })();
          return;
        }
        case 'exportSelection':
          handleExportSelectionRaster(ids);
          return;
        case 'recolor':
          if (
            ids.length > 0 &&
            !ids.every((id) => useEditorStore.getState().selectedIds.includes(id))
          ) {
            setSelectedIds(ids);
          }
          setRecolorOpen(true);
          return;
        case 'cut': {
          if (copySelectedLayers(ids) > 0) deleteLayers(ids);
          return;
        }
        case 'paste': {
          void handlePasteFromClipboard(false);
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
        case 'bringToFront':
          if (ids.length > 0) {
            runCommandBatch(() => {
              ids.forEach((id) => reorderLayer(id, 'front'));
            });
          }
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
        case 'sendToBack':
          if (ids.length > 0) {
            runCommandBatch(() => {
              ids.forEach((id) => reorderLayer(id, 'back'));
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
      handlePasteFromClipboard,
      handleUngroupLayers,
      openCommandBar,
      openSettingsTab,
      setContextMenu,
      setPanelsCollapsed,
      setRecolorOpen,
      setSelectedIds,
      setShowInspector,
      setShowLayers,
      setShowToolbar,
      settings.toolbarFloatingOrientation,
      settings.toolbarFloatingPos,
      showNotice,
      updateSettings,
    ]
  );

  return {
    handleFitArtboard,
    handleConvertToOutlines,
    handleGroupLayers,
    handleUngroupLayers,
    handleSplitCompound,
    handleCombineCompound,
    handleOffsetLayers,
    handleOutlineStroke,
    handleToggleGrid,
    handleToggleRulers,
    handleToggleGuides,
    handleTogglePrintMarks,
    handleToggleSnapToGuides,
    handleClearGuides,
    handleCopyGuidesToAllArtboards,
    handleToggleSnap,
    handleRestoreDraft,
    handleToggleLock,
    handleCreateDocument,
    handleOpenEffect,
    handleEnterGroup,
    handleSelectArtboard,
    handleAddArtboard,
    handleDuplicateArtboard,
    handleDeleteArtboard,
    handleUpdateActiveArtboard,
    handleExpandAppearance,
    handleTraceImage,
    handleAttachTextToPath,
    handleDetachTextFromPath,
    handleCreateTextOnPathFromShape,
    handleCreateCircleText,
    handleSplitText,
    handleBooleanOp,
    handleCreateClipMask,
    handleSelectLayer,
    handleSelectArtboardFromPanel,
    handleAddArtboardFromPanel,
    handleDuplicateArtboardFromPanel,
    handleDeleteArtboardFromPanel,
    handleToggleLayerVisible,
    handleToggleLayerLocked,
    handleRenameLayer,
    handleMoveLayer,
    handleDeleteLayerById,
    handleReleaseMaskById,
    handleGroupSelectedLayers,
    handleCreateClipMaskSelected,
    handleRootContextMenu,
    handleContextMenuAction,
  };
}
