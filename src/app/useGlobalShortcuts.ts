import {
  useEffect,
  useRef,
  useState,
  type Dispatch,
  type RefObject,
  type SetStateAction,
} from 'react';
import {
  computeAcceleratedArrowStep,
  createArrowHoldState,
  isArrowKey,
  resetArrowHoldState,
  type ArrowHoldState,
} from '../core/arrowAcceleration';
import {
  copyLayerStyle,
  copySelectedLayers,
  pasteLayers,
  pasteLayerStyle,
} from '../core/clipboard';
import {
  cancelImageCrop,
  commitImageCrop,
  createComponentFromSelection,
  deleteAnchor,
  deleteLayers,
  detachInstance,
  duplicateLayers,
  nudgeLayers,
  outlineStrokeLayers,
  redoCommand,
  reorderLayer,
  runCommandBatch,
  selectAllLayers,
  toggleAutoLayout,
  undoCommand,
} from '../core/commands';
import { flattenLayers, getParentGroupId } from '../core/layerTree';
import { useSettingsStore } from '../core/settings';
import { matchShortcut } from '../core/shortcuts';
import { useEditorStore } from '../core/store';
import type { SelectedNodeRef, ToolType } from '../core/types';
import { useReviewStore } from '../education/reviewStore';
import type { PaperCanvasHandle } from '../engine/PaperCanvas';
import { useTutorialStore } from '../tutorial/store';
import type { EffectTarget } from '../ui/inspector/EffectControls';

function isEditableElement(target: EventTarget | null): boolean {
  const candidates = [document.activeElement, target];
  for (const item of candidates) {
    if (!(item instanceof HTMLElement)) continue;
    const tag = item.tagName;
    if (
      tag === 'INPUT' ||
      tag === 'TEXTAREA' ||
      tag === 'SELECT' ||
      item.isContentEditable
    ) {
      return true;
    }
  }
  return false;
}

const TAB_CONTROL_SELECTOR =
  'button, a, [role="slider"], [role="combobox"], [role="checkbox"], [role="tab"], [tabindex]';
const TAB_CONTAINER_SELECTOR =
  'aside, section, [role="dialog"], [aria-modal="true"]';

function isTabOnPanelControl(): boolean {
  const active = document.activeElement;
  if (!(active instanceof HTMLElement)) return false;
  const control = active.closest(TAB_CONTROL_SELECTOR);
  if (!control) return false;
  return Boolean(control.closest(TAB_CONTAINER_SELECTOR));
}

function getModBracketReorderMode(
  event: KeyboardEvent
): 'front' | 'back' | 'forward' | 'backward' | null {
  if (!event.ctrlKey && !event.metaKey) return null;
  if (event.altKey) return null;
  if (event.code !== 'BracketLeft' && event.code !== 'BracketRight') return null;
  const forward = event.code === 'BracketRight';
  if (event.shiftKey) return forward ? 'front' : 'back';
  return forward ? 'forward' : 'backward';
}

function reorderSelectedLayers(
  mode: 'front' | 'back' | 'forward' | 'backward'
): void {
  const st = useEditorStore.getState();
  const idSet = new Set(st.selectedIds);
  if (idSet.size === 0) return;
  const selectedInOrder = flattenLayers(st.scene.layers)
    .filter((layer) => idSet.has(layer.id))
    .map((layer) => layer.id);
  if (selectedInOrder.length === 0) return;
  const ordered =
    mode === 'forward' || mode === 'back'
      ? [...selectedInOrder].reverse()
      : selectedInOrder;
  runCommandBatch(() => {
    for (const id of ordered) {
      reorderLayer(id, mode);
    }
  });
}

export interface UseGlobalShortcutsOptions {
  canvasRef: RefObject<PaperCanvasHandle | null>;
  isStartModalOpen: boolean;
  isSettingsModalOpen?: boolean;
  isWebWelcomeOpen?: boolean;
  lockedFeatureName?: string | null;
  isAcademyOpen: boolean;
  isCommandBarOpen: boolean;
  rasterExportOpen: boolean;
  vectorExportOpen?: boolean;
  printExportOpen?: boolean;
  preflightOpen?: boolean;
  qrModalOpen?: boolean;
  fontImportOpen?: boolean;
  findReplaceOpen?: boolean;
  recolorOpen?: boolean;
  snapshotsOpen?: boolean;
  batchExportOpen?: boolean;
  taskBuilderOpen?: boolean;
  submitWorkOpen?: boolean;
  presentationMode?: boolean;
  togglePresentationMode?: () => void;
  exitPresentationMode?: () => void;
  openFindReplace?: () => void;
  aiDisabled?: boolean;
  isUnsavedOpen: boolean;
  effectModalTarget: EffectTarget | null;
  setActiveTool: (tool: ToolType) => void;
  setSelectedIds: (ids: string[]) => void;
  setSelectedNode: (node: SelectedNodeRef | null) => void;
  setEditingGroupId: (id: string | null) => void;
  setOutlineMode: Dispatch<SetStateAction<boolean>>;
  setNotice: (message: string | null) => void;
  openTutorial: () => void;
  toggleSettingsModal: () => void;
  openCommandBar: () => void;
  openRasterExport: (format: 'png' | 'jpg' | 'webp', scope?: 'artboard' | 'selection') => void;
  openVectorExport: () => void;
  requestNewProject: () => void;
  requestOpenProject: () => void;
  onNewTab?: () => void;
  onCloseActiveTab?: () => void;
  onCycleTab?: (delta: -1 | 1) => void;
  handleSaveProject: () => Promise<void> | void;
  handlePasteFromClipboard?: (inPlace?: boolean) => Promise<void> | void;
  scheduleNativePasteFallback?: () => void;
  onSaveReviewCopy?: () => Promise<void> | void;
  onSwitchReviewBatch?: (delta: -1 | 1) => Promise<void> | void;
  handlePlaceImage: () => Promise<void> | void;
  handleCopySvg: (ids?: string[]) => void;
  handleToggleRulers: () => void;
  handleToggleGrid: () => void;
  handleToggleSnap: () => void;
  handleConvertToOutlines: (ids: string[]) => Promise<void> | void;
  handleCombineCompound: (ids: string[]) => void;
  handleSplitCompound: (ids: string[]) => void;
  handleGroupLayers: (ids: string[]) => void;
  handleUngroupLayers: (ids: string[]) => void;
  handleToggleLock: () => void;
  showNotice: (message: string) => void;
}

export function useGlobalShortcuts(options: UseGlobalShortcutsOptions) {
  const [isSpacePanning, setIsSpacePanning] = useState(false);
  const arrowHoldRef = useRef<ArrowHoldState>(createArrowHoldState());
  const optionsRef = useRef(options);
  optionsRef.current = options;

  useEffect(() => {
    const resetArrowHold = () => {
      resetArrowHoldState(arrowHoldRef.current);
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      const {
        canvasRef,
        isStartModalOpen,
        isSettingsModalOpen = false,
        isWebWelcomeOpen = false,
        lockedFeatureName = null,
        isAcademyOpen,
        isCommandBarOpen,
        rasterExportOpen,
        vectorExportOpen = false,
        printExportOpen = false,
        preflightOpen = false,
        qrModalOpen = false,
        fontImportOpen = false,
        findReplaceOpen = false,
        recolorOpen = false,
        snapshotsOpen = false,
        batchExportOpen = false,
        taskBuilderOpen = false,
        submitWorkOpen = false,
        presentationMode = false,
        togglePresentationMode,
        exitPresentationMode,
        openFindReplace,
        aiDisabled = false,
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
        openVectorExport,
        requestNewProject,
        requestOpenProject,
        onNewTab,
        onCloseActiveTab,
        onCycleTab,
        handleSaveProject,
        handlePasteFromClipboard,
        scheduleNativePasteFallback,
        onSaveReviewCopy,
        onSwitchReviewBatch,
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
      } = optionsRef.current;

      const isBlockingModal =
        isUnsavedOpen ||
        effectModalTarget !== null ||
        lockedFeatureName !== null ||
        isWebWelcomeOpen;
      if (isBlockingModal) {
        resetArrowHold();
        return;
      }

      const currentSettings = useSettingsStore.getState().settings;
      const action = matchShortcut(event, currentSettings.customShortcuts);
      const editable = isEditableElement(event.target);

      if (action === 'app.openTutorial') {
        event.preventDefault();
        if (isCommandBarOpen || rasterExportOpen || printExportOpen || preflightOpen) return;
        openTutorial();
        return;
      }

      if (
        action === 'app.openSettings' &&
        !editable &&
        !isCommandBarOpen &&
        !rasterExportOpen &&
        !vectorExportOpen &&
        !printExportOpen &&
        !preflightOpen &&
        !qrModalOpen &&
        !fontImportOpen &&
        !recolorOpen &&
        !snapshotsOpen &&
        !batchExportOpen &&
        !taskBuilderOpen &&
        !submitWorkOpen
      ) {
        event.preventDefault();
        useTutorialStore.getState().closeAcademy();
        toggleSettingsModal();
        return;
      }

      if (
        action === 'app.commandBar' &&
        !aiDisabled &&
        !isStartModalOpen &&
        !isSettingsModalOpen &&
        !isAcademyOpen &&
        !isCommandBarOpen
      ) {
        event.preventDefault();
        openCommandBar();
        return;
      }

      if (
        isStartModalOpen ||
        isSettingsModalOpen ||
        isAcademyOpen ||
        isCommandBarOpen ||
        findReplaceOpen ||
        rasterExportOpen ||
        vectorExportOpen ||
        printExportOpen ||
        preflightOpen ||
        qrModalOpen ||
        fontImportOpen ||
        recolorOpen ||
        snapshotsOpen ||
        batchExportOpen ||
        taskBuilderOpen ||
        submitWorkOpen
      ) {
        return;
      }

      if (action === 'edit.findReplace' && openFindReplace) {
        event.preventDefault();
        openFindReplace();
        return;
      }

      if (findReplaceOpen) {
        return;
      }

      const modKey = event.ctrlKey || event.metaKey;
      if (modKey && !event.altKey) {
        if (event.shiftKey && event.code === 'KeyE') {
          event.preventDefault();
          openRasterExport('png', 'artboard');
          return;
        }
        if (!event.shiftKey && event.code === 'KeyN') {
          event.preventDefault();
          requestNewProject();
          return;
        }
        if (!event.shiftKey && !event.altKey && event.code === 'KeyT' && onNewTab) {
          event.preventDefault();
          onNewTab();
          return;
        }
        if (!event.shiftKey && !event.altKey && event.code === 'KeyW' && onCloseActiveTab) {
          event.preventDefault();
          onCloseActiveTab();
          return;
        }
        if (!event.altKey && event.key === 'Tab' && onCycleTab) {
          event.preventDefault();
          onCycleTab(event.shiftKey ? -1 : 1);
          return;
        }
        if (!editable && !event.shiftKey && event.code === 'KeyA') {
          event.preventDefault();
          selectAllLayers();
          return;
        }
        if (!editable && !event.shiftKey && event.code === 'KeyX') {
          event.preventDefault();
          if (useReviewStore.getState().isReviewReadOnly) return;
          const st = useEditorStore.getState();
          if (st.selectedIds.length > 0) {
            copySelectedLayers(st.selectedIds);
            deleteLayers(st.selectedIds);
          }
          return;
        }
        if (!editable && (event.code === 'Equal' || event.code === 'NumpadAdd')) {
          event.preventDefault();
          canvasRef.current?.zoomIn();
          return;
        }
        if (!editable && (event.code === 'Minus' || event.code === 'NumpadSubtract')) {
          event.preventDefault();
          canvasRef.current?.zoomOut();
          return;
        }
      }

      if (action === 'view.fitArtboard') {
        event.preventDefault();
        canvasRef.current?.fitArtboard();
        return;
      }

      if (action === 'view.zoomToSelection') {
        event.preventDefault();
        canvasRef.current?.zoomToSelection();
        return;
      }

      if (action === 'view.zoom100') {
        event.preventDefault();
        canvasRef.current?.resetZoom100();
        return;
      }

      if (action === 'view.toggleRulers') {
        event.preventDefault();
        if (!editable) handleToggleRulers();
        return;
      }

      if (action === 'file.save') {
        event.preventDefault();
        void handleSaveProject();
        return;
      }

      if (action === 'file.saveAs') {
        event.preventDefault();
        if (useReviewStore.getState().activeSubmission && onSaveReviewCopy) {
          void onSaveReviewCopy();
          return;
        }
        openVectorExport();
        return;
      }

      if (action === 'file.open') {
        event.preventDefault();
        requestOpenProject();
        return;
      }

      if (editable) {
        resetArrowHold();
        return;
      }

      const reviewState = useReviewStore.getState();
      if (reviewState.activeSubmission) {
        if (
          event.altKey &&
          !event.ctrlKey &&
          !event.metaKey &&
          !event.shiftKey
        ) {
          if (event.code === 'ArrowLeft' || event.code === 'ArrowRight') {
            if (reviewState.batchItems.length > 1 && onSwitchReviewBatch) {
              event.preventDefault();
              void onSwitchReviewBatch(event.code === 'ArrowLeft' ? -1 : 1);
              return;
            }
          } else if (
            event.code === 'Digit1' ||
            event.code === 'Digit2' ||
            event.code === 'Digit3'
          ) {
            event.preventDefault();
            const nextStatus =
              event.code === 'Digit1'
                ? 'pending'
                : event.code === 'Digit2'
                  ? 'approved'
                  : 'rework';
            reviewState.setReviewStatus(nextStatus);
            const statusLabel =
              nextStatus === 'pending'
                ? 'На проверке'
                : nextStatus === 'approved'
                  ? 'Принято'
                  : 'На доработку';
            showNotice(`Вердикт: ${statusLabel}`);
            return;
          }
        }
        if (
          reviewState.isReviewReadOnly &&
          !event.ctrlKey &&
          !event.metaKey &&
          !event.altKey &&
          !event.shiftKey &&
          event.code === 'KeyP'
        ) {
          event.preventDefault();
          if (!event.repeat) {
            const nextPin = !reviewState.pinMode;
            reviewState.setPinMode(nextPin);
            showNotice(
              nextPin
                ? 'Режим булавки: кликните по макету (Esc — отмена)'
                : 'Режим булавки выключен'
            );
          }
          return;
        }
      }

      if (action) {
        const readOnlyBlocked = new Set([
          'edit.undo',
          'edit.redo',
          'edit.delete',
          'edit.duplicate',
          'edit.paste',
          'edit.pasteInPlace',
          'edit.pasteStyle',
          'vector.textToOutlines',
          'vector.outlineStroke',
          'vector.combineCompound',
          'vector.splitCompound',
          'layer.backward',
          'layer.forward',
          'layer.back',
          'layer.front',
          'layer.group',
          'layer.ungroup',
          'layer.autoLayout',
          'layer.createComponent',
          'layer.detachInstance',
          'layer.toggleLock',
          'action.placeImage',
        ]);
        if (useReviewStore.getState().isReviewReadOnly && readOnlyBlocked.has(action)) {
          event.preventDefault();
          return;
        }
        if (action === 'view.togglePresentation' && isTabOnPanelControl()) {
          return;
        }
        const isNativePasteKey =
          (event.ctrlKey || event.metaKey) &&
          !event.altKey &&
          !event.shiftKey &&
          event.code === 'KeyV';
        if (action === 'edit.paste' && isNativePasteKey) {
          scheduleNativePasteFallback?.();
          return;
        }
        event.preventDefault();
        const st = useEditorStore.getState();
        switch (action) {
          case 'tool.select':
            setActiveTool('select');
            return;
          case 'tool.hand':
            if (!event.repeat) {
              st.toggleHandTool();
            }
            return;
          case 'tool.zoom':
            setActiveTool('zoom');
            return;
          case 'tool.node':
            setActiveTool('node');
            return;
          case 'tool.frame':
            setActiveTool('frame');
            return;
          case 'tool.pen':
            setActiveTool('pen');
            return;
          case 'tool.line':
            setActiveTool('line');
            return;
          case 'tool.blob':
            setActiveTool('blob');
            return;
          case 'tool.text':
            setActiveTool('text');
            return;
          case 'tool.eyedropper':
            setActiveTool('eyedropper');
            return;
          case 'tool.shapeBuilder':
            setActiveTool('shapeBuilder');
            return;
          case 'tool.pencil':
            setActiveTool('pencil');
            return;
          case 'tool.knife':
            setActiveTool('knife');
            return;
          case 'action.placeImage':
            void handlePlaceImage();
            return;
          case 'edit.undo':
            undoCommand();
            return;
          case 'edit.redo':
            redoCommand();
            return;
          case 'edit.duplicate':
            if (st.selectedIds.length > 0) {
              duplicateLayers(st.selectedIds, 16, 16);
            }
            return;
          case 'edit.copy': {
            const count = copySelectedLayers(st.selectedIds);
            if (count > 0) {
              showNotice(`Скопировано слоёв: ${count}`);
            }
            return;
          }
          case 'edit.copySvg':
            handleCopySvg(st.selectedIds);
            return;
          case 'edit.paste': {
            if (handlePasteFromClipboard) {
              void handlePasteFromClipboard(false);
              return;
            }
            const created = pasteLayers({ inPlace: false });
            if (created.length === 0) {
              showNotice('Буфер обмена пуст');
            }
            return;
          }
          case 'edit.pasteInPlace': {
            const created = pasteLayers({ inPlace: true });
            if (created.length === 0) {
              showNotice('Буфер обмена пуст');
            }
            return;
          }
          case 'edit.copyStyle': {
            if (copyLayerStyle()) {
              showNotice('Стиль слоя скопирован');
            }
            return;
          }
          case 'edit.pasteStyle': {
            const count = pasteLayerStyle(st.selectedIds);
            if (count === 0) {
              showNotice('Нет скопированного стиля или выделения');
            }
            return;
          }
          case 'view.toggleGrid':
            handleToggleGrid();
            return;
          case 'view.toggleSnap':
            handleToggleSnap();
            return;
          case 'view.toggleOutline':
            setOutlineMode((prev) => !prev);
            return;
          case 'view.toggleTrimView':
            useEditorStore.getState().setTrimView(!useEditorStore.getState().trimView);
            return;
          case 'view.togglePresentation':
            togglePresentationMode?.();
            return;
          case 'vector.textToOutlines':
            void handleConvertToOutlines(st.selectedIds);
            return;
          case 'vector.outlineStroke': {
            const created = outlineStrokeLayers(st.selectedIds);
            if (created.length === 0) {
              showNotice('Выберите слой с видимой обводкой');
            }
            return;
          }
          case 'vector.combineCompound':
            handleCombineCompound(st.selectedIds);
            return;
          case 'vector.splitCompound':
            handleSplitCompound(st.selectedIds);
            return;
          case 'layer.backward':
          case 'layer.forward':
            reorderSelectedLayers(
              action === 'layer.backward' ? 'backward' : 'forward'
            );
            return;
          case 'layer.group':
            handleGroupLayers(st.selectedIds);
            return;
          case 'layer.ungroup':
            handleUngroupLayers(st.selectedIds);
            return;
          case 'layer.autoLayout':
            toggleAutoLayout(st.selectedIds);
            return;
          case 'layer.createComponent':
            createComponentFromSelection(st.selectedIds);
            return;
          case 'layer.detachInstance':
            if (st.selectedIds.length === 1) {
              detachInstance(st.selectedIds[0]);
            }
            return;
          case 'layer.toggleLock':
            handleToggleLock();
            return;
        }
      }

      const modBracketMode = getModBracketReorderMode(event);
      if (modBracketMode) {
        event.preventDefault();
        if (!useReviewStore.getState().isReviewReadOnly) {
          reorderSelectedLayers(modBracketMode);
        }
        return;
      }

      const mod = event.ctrlKey || event.metaKey;

      if (event.code === 'Space' && !mod && !event.altKey) {
        event.preventDefault();
        if (!event.repeat) {
          setIsSpacePanning(true);
        }
        return;
      }

      if (mod || event.altKey) {
        return;
      }

      if (isArrowKey(event.key)) {
        if (useReviewStore.getState().isReviewReadOnly) {
          resetArrowHold();
          return;
        }
        const ids = useEditorStore.getState().selectedIds;
        if (ids.length > 0) {
          event.preventDefault();
          const baseStep = event.shiftKey
            ? currentSettings.nudgeShiftStep
            : currentSettings.nudgeStep;
          const step = computeAcceleratedArrowStep(arrowHoldRef.current, {
            key: event.key,
            shiftKey: event.shiftKey,
            repeat: event.repeat,
            baseStep,
            now: performance.now(),
          });
          const dx =
            event.key === 'ArrowLeft' ? -step : event.key === 'ArrowRight' ? step : 0;
          const dy =
            event.key === 'ArrowUp' ? -step : event.key === 'ArrowDown' ? step : 0;
          nudgeLayers(ids, dx, dy);
        } else {
          resetArrowHold();
        }
        return;
      }

      if (event.key !== 'Shift') {
        resetArrowHold();
      }

      switch (event.code) {
        case 'Delete':
        case 'Backspace': {
          event.preventDefault();
          if (useReviewStore.getState().isReviewReadOnly) break;
          const st = useEditorStore.getState();
          if (st.activeTool === 'node' && st.selectedNode) {
            deleteAnchor(
              st.selectedNode.layerId,
              st.selectedNode.subpathIndex,
              st.selectedNode.anchorIndex
            );
          } else if (st.selectedIds.length > 0) {
            deleteLayers(st.selectedIds);
          }
          break;
        }
        case 'Enter': {
          if (useEditorStore.getState().croppingImageId) {
            event.preventDefault();
            commitImageCrop();
            break;
          }
          if (canvasRef.current?.finishActiveTool()) {
            event.preventDefault();
          }
          break;
        }
        case 'Escape': {
          if (useEditorStore.getState().croppingImageId) {
            event.preventDefault();
            cancelImageCrop();
            canvasRef.current?.cancelActiveTool();
            break;
          }
          const handled = canvasRef.current?.cancelActiveTool();
          if (!handled) {
            const st = useEditorStore.getState();
            if (presentationMode && exitPresentationMode) {
              exitPresentationMode();
            } else if (st.selectedIds.length > 0 || st.selectedNode) {
              setSelectedIds([]);
              setSelectedNode(null);
            } else if (st.editingGroupId) {
              setEditingGroupId(getParentGroupId(st.scene.layers, st.editingGroupId));
            } else if (st.activeTool === 'hand') {
              st.toggleHandTool();
            }
            setNotice(null);
          }
          break;
        }
      }
    };

    const handleKeyUp = (event: KeyboardEvent) => {
      if (event.code === 'Space') {
        setIsSpacePanning(false);
      }
      if (
        isArrowKey(event.key) &&
        (arrowHoldRef.current.key === event.key || arrowHoldRef.current.key === null)
      ) {
        resetArrowHold();
      } else if (event.key === 'Shift') {
        resetArrowHold();
      }
    };

    const handleBlur = () => {
      setIsSpacePanning(false);
      resetArrowHold();
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState !== 'visible') {
        setIsSpacePanning(false);
        resetArrowHold();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    window.addEventListener('blur', handleBlur);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      resetArrowHold();
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
      window.removeEventListener('blur', handleBlur);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, []);

  return { isSpacePanning };
}
