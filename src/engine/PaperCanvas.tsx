import {
  forwardRef,
  useCallback,
  useImperativeHandle,
  useRef,
} from 'react';
import { Check, ChevronRight, Crop, FolderOpen, X } from 'lucide-react';
import { useCanvasBackdropStore } from '../core/canvasBackdrop';
import { findArtboardAtPoint } from '../core/artboards';
import { addGuide, cancelImageCrop, commitImageCrop } from '../core/commands';
import {
  findLayerPath,
  getParentGroupId,
} from '../core/layerTree';
import { useSettingsStore } from '../core/settings';
import { useEditorStore } from '../core/store';
import type { Scene, SelectedNodeRef, ToolType } from '../core/types';
import { useReviewStore } from '../education/reviewStore';
import { CanvasRulers } from '../ui/CanvasRulers';
import { CanvasScrollbars } from '../ui/CanvasScrollbars';
import { InlineTextEditor, useInlineTextEditing } from './canvas/InlineTextEditor';
import { useCanvasPointerRouter } from './canvas/useCanvasPointerRouter';
import { useCanvasViewport } from './canvas/useCanvasViewport';
import { type PaperRig, usePaperRig } from './canvas/usePaperRig';

export interface PaperCanvasHandle {
  fitArtboard: () => void;
  fitAllArtboards: () => void;
  focusArtboard: (artboardId: string) => void;
  focusPoint: (x: number, y: number) => void;
  zoomToSelection: () => void;
  resetZoom100: () => void;
  zoomIn: () => void;
  zoomOut: () => void;
  getViewportCamera: () => { zoom: number; centerX: number; centerY: number } | null;
  setViewportCamera: (camera: { zoom: number; centerX: number; centerY: number }) => void;
  finishActiveTool: () => boolean;
  cancelActiveTool: () => boolean;
  startTextEditing: (layerId: string, selectAll?: boolean) => void;
}

interface PaperCanvasProps {
  scene: Scene;
  selectedIds: string[];
  selectedNode: SelectedNodeRef | null;
  activeTool: ToolType;
  isSpacePanning: boolean;
  outlineMode?: boolean;
  hudOffset?: { left?: number; bottom?: number; top?: number };
  onZoomChange: (zoomPercent: number) => void;
  onColorSampled?: (hex: string, target: 'fill' | 'stroke') => void;
  onOpenContextMenu?: (payload: {
    x: number;
    y: number;
    layerId: string | null;
  }) => void;
}

export const PaperCanvas = forwardRef<PaperCanvasHandle, PaperCanvasProps>(
  function PaperCanvas(
    {
      scene,
      selectedIds,
      selectedNode,
      activeTool,
      isSpacePanning,
      outlineMode = false,
      hudOffset,
      onZoomChange,
      onColorSampled,
      onOpenContextMenu,
    },
    ref
  ) {
    const showRulers = useSettingsStore((s) => s.settings.showRulers);
    const showGuides = useSettingsStore((s) => s.settings.showGuides);
    const updateSettings = useSettingsStore((s) => s.updateSettings);
    const canvasBackdrop = useCanvasBackdropStore((s) => s.meta?.url ?? null);
    const activeGradientTarget = useEditorStore((s) => s.activeGradientTarget);
    const editingGroupId = useEditorStore((s) => s.editingGroupId);
    const croppingImageId = useEditorStore((s) => s.croppingImageId);
    const activeArtboardId = useEditorStore((s) => s.activeArtboardId);
    const setEditingGroupId = useEditorStore((s) => s.setEditingGroupId);
    const editorPinMode = useEditorStore((s) => s.pinMode);
    const reviewPinMode =
      useReviewStore((s) => Boolean(s.activeSubmission && s.pinMode)) ||
      editorPinMode;

    const onBeforeDestroyRef = useRef<((rig: PaperRig) => void) | null>(null);
    const inlineText = useInlineTextEditing(scene);

    const rigState = usePaperRig({
      scene,
      selectedIds,
      selectedNode,
      activeTool,
      activeGradientTarget,
      editingGroupId,
      activeArtboardId,
      outlineMode,
      isSpacePanning,
      editingText: inlineText.editingText,
      editingTextRef: inlineText.editingTextRef,
      onZoomChange,
      onColorSampled,
      onOpenContextMenu,
      onBeforeDestroyRef,
    });

    const viewport = useCanvasViewport({
      containerRef: rigState.containerRef,
      canvasRef: rigState.canvasRef,
      rigRef: rigState.rigRef,
      sceneRef: rigState.sceneRef,
      selectedIdsRef: rigState.selectedIdsRef,
      activeArtboardIdRef: rigState.activeArtboardIdRef,
      onZoomChangeRef: rigState.onZoomChangeRef,
      redrawOverlayFromRefs: rigState.redrawOverlayFromRefs,
      updateArtboardBorderWidth: rigState.updateArtboardBorderWidth,
    });

    const pointer = useCanvasPointerRouter({
      containerRef: rigState.containerRef,
      canvasRef: rigState.canvasRef,
      rigRef: rigState.rigRef,
      overlayExtrasRef: rigState.overlayExtrasRef,
      sceneRef: rigState.sceneRef,
      selectedIds,
      selectedNode,
      activeTool,
      activeToolRef: rigState.activeToolRef,
      editingGroupIdRef: rigState.editingGroupIdRef,
      outlineModeRef: rigState.outlineModeRef,
      isSpacePanningRef: rigState.isSpacePanningRef,
      onColorSampledRef: rigState.onColorSampledRef,
      onOpenContextMenuRef: rigState.onOpenContextMenuRef,
      editingTextRef: inlineText.editingTextRef,
      commitTextEditing: inlineText.commitTextEditing,
      startTextEditing: inlineText.startTextEditing,
      redrawOverlayFromRefs: rigState.redrawOverlayFromRefs,
      showRulers,
      rulerViewToProject: viewport.rulerViewToProject,
      zoomAtViewPoint: viewport.zoomAtViewPoint,
      zoomByFactorAtViewPoint: viewport.zoomByFactorAtViewPoint,
      zoomToWorldBox: viewport.zoomToWorldBox,
      panByViewDelta: viewport.panByViewDelta,
      flushPendingViewport: viewport.flushPendingViewport,
      onBeforeDestroyRef,
    });

    useImperativeHandle(
      ref,
      () => ({
        fitArtboard: viewport.fitArtboard,
        fitAllArtboards: viewport.fitAllArtboards,
        focusArtboard: viewport.focusArtboard,
        focusPoint: viewport.focusPoint,
        zoomToSelection: viewport.zoomToSelection,
        resetZoom100: viewport.resetZoom100,
        zoomIn: viewport.zoomIn,
        zoomOut: viewport.zoomOut,
        getViewportCamera: viewport.getViewportCamera,
        setViewportCamera: viewport.setViewportCamera,
        finishActiveTool: pointer.finishActiveTool,
        cancelActiveTool: pointer.cancelActiveTool,
        startTextEditing: inlineText.startTextEditing,
      }),
      [
        inlineText.startTextEditing,
        pointer.finishActiveTool,
        pointer.cancelActiveTool,
        viewport.fitArtboard,
        viewport.fitAllArtboards,
        viewport.focusArtboard,
        viewport.focusPoint,
        viewport.resetZoom100,
        viewport.zoomIn,
        viewport.zoomOut,
        viewport.getViewportCamera,
        viewport.setViewportCamera,
        viewport.zoomToSelection,
      ]
    );

    const handleCreateGuide = useCallback(
      (
        orientation: 'horizontal' | 'vertical',
        position: number,
        dropPoint?: { x: number; y: number }
      ) => {
        const dropAb = dropPoint
          ? findArtboardAtPoint(useEditorStore.getState().scene, dropPoint)
          : null;
        addGuide(orientation, position, dropAb?.id);
      },
      []
    );

    const cursorClass = pointer.isDraggingPan
      ? 'cursor-grabbing'
      : isSpacePanning || activeTool === 'hand'
        ? 'cursor-grab'
        : activeTool === 'zoom'
          ? 'cursor-zoom-in'
          : reviewPinMode
          ? 'cursor-crosshair'
          : activeTool === 'text'
          ? 'cursor-text'
          : activeTool === 'pen' ||
              activeTool === 'line' ||
              activeTool === 'blob' ||
              activeTool === 'eyedropper' ||
              activeTool === 'shapeBuilder' ||
              activeTool === 'pencil' ||
              activeTool === 'knife'
            ? 'cursor-crosshair'
            : 'cursor-default';

    const groupTrail = editingGroupId
      ? (findLayerPath(scene.layers, editingGroupId)?.filter(
          (l) => l.type === 'group'
        ) ?? [])
      : [];

    const hudLeft = (hudOffset?.left ?? 0) + 12;
    const hudTop = (hudOffset?.top ?? 0) + (showRulers ? 28 : 12);

    return (
      <div
        ref={rigState.containerRef}
        data-tour="canvas.root"
        onPointerMove={pointer.handleContainerPointerMove}
        onPointerLeave={pointer.handleContainerPointerLeave}
        className={`relative isolate h-full w-full flex-1 overflow-hidden bg-paper-canvas touch-none ${cursorClass}`}
        style={
          canvasBackdrop
            ? {
                backgroundImage: `url(${canvasBackdrop})`,
                backgroundSize: 'cover',
                backgroundPosition: 'center',
              }
            : undefined
        }
      >
        <canvas ref={rigState.canvasRef} className="block h-full w-full touch-none outline-none" />
        {showRulers && (
          <CanvasRulers
            unit={scene.unit ?? 'px'}
            dpi={scene.dpi}
            viewToProject={viewport.rulerViewToProject}
            projectToView={viewport.rulerProjectToView}
            viewTick={viewport.viewTick}
            cursorProjectPos={pointer.cursorProjectPos}
            showGuides={showGuides}
            onToggleGuides={() => updateSettings({ showGuides: !showGuides })}
            onPreviewGuide={rigState.handlePreviewGuide}
            onCreateGuide={handleCreateGuide}
          />
        )}
        <CanvasScrollbars
          showRulers={showRulers}
          viewTick={viewport.viewTick}
          getScrollMetrics={viewport.getScrollMetrics}
          onScrollToCenter={viewport.setViewCenter}
        />
        <InlineTextEditor
          scope={rigState.rigRef.current?.scope ?? null}
          sceneLayer={rigState.rigRef.current?.sceneLayer ?? null}
          overlayLayer={rigState.rigRef.current?.overlayLayer ?? null}
          scene={scene}
          editingText={inlineText.editingText}
          setEditingText={inlineText.setEditingText}
          textareaRef={inlineText.textareaRef}
          viewTick={viewport.viewTick}
          commitTextEditing={inlineText.commitTextEditing}
        />

        {groupTrail.length > 0 && editingGroupId && (
          <div
            style={{
              left: hudLeft + (showRulers ? 16 : 0),
              top: hudTop,
            }}
            className="animate-rise absolute z-20 flex max-w-[calc(100%-32px)] items-center gap-1 rounded-lg border border-ui-border-soft bg-paper-panel px-2 py-1 text-[11px] text-paper-ink ui-surface-shadow"
          >
            <FolderOpen className="h-3.5 w-3.5 shrink-0 text-paper-accent" strokeWidth={1.75} />
            <button
              type="button"
              onClick={() => {
                setEditingGroupId(null);
                useEditorStore.getState().setSelectedIds([]);
              }}
              className="rounded px-1 text-paper-muted hover:bg-paper-hover hover:text-paper-ink"
            >
              Сцена
            </button>
            {groupTrail.map((grp, idx) => {
              const isCurrent = idx === groupTrail.length - 1;
              return (
                <span key={grp.id} className="flex items-center gap-1">
                  <ChevronRight className="h-3 w-3 text-paper-muted" strokeWidth={1.75} />
                  <button
                    type="button"
                    disabled={isCurrent}
                    onClick={() => {
                      setEditingGroupId(grp.id);
                      useEditorStore.getState().setSelectedIds([]);
                    }}
                    className={`max-w-32 truncate rounded px-1 ${
                      isCurrent
                        ? 'font-medium text-paper-ink'
                        : 'text-paper-muted hover:bg-paper-hover hover:text-paper-ink'
                    }`}
                  >
                    {grp.name}
                  </button>
                </span>
              );
            })}
            <button
              type="button"
              title="Выйти из группы (Esc)"
              onClick={() => {
                const parentId = getParentGroupId(scene.layers, editingGroupId);
                setEditingGroupId(parentId);
                useEditorStore.getState().setSelectedIds([]);
              }}
              className="ml-1 flex h-5 w-5 items-center justify-center rounded text-paper-muted hover:bg-paper-hover hover:text-paper-ink"
            >
              <X className="h-3 w-3" strokeWidth={1.75} />
            </button>
          </div>
        )}
        {croppingImageId && (
          <div
            style={{
              left: hudLeft + (showRulers ? 16 : 0),
              top: hudTop + (groupTrail.length > 0 && editingGroupId ? 36 : 0),
            }}
            className="animate-rise absolute z-20 flex items-center gap-1.5 rounded-lg border border-ui-border-soft bg-paper-panel px-2.5 py-1 text-[11px] text-paper-ink ui-surface-shadow"
          >
            <Crop className="h-3.5 w-3.5 shrink-0 text-paper-accent" strokeWidth={1.75} />
            <span className="font-medium">Обрезка изображения</span>
            <button
              type="button"
              onClick={() => commitImageCrop()}
              className="ml-1 flex items-center gap-1 rounded ui-cta px-2 py-0.5 text-[11px] font-medium hover:opacity-90"
            >
              <Check className="h-3 w-3" strokeWidth={2} />
              <span>Готово</span>
            </button>
            <button
              type="button"
              title="Отмена (Esc)"
              onClick={() => cancelImageCrop()}
              className="flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[11px] text-paper-muted hover:bg-paper-hover hover:text-paper-ink"
            >
              <X className="h-3 w-3" strokeWidth={1.75} />
              <span>Отмена</span>
            </button>
          </div>
        )}
      </div>
    );
  }
);
