import { useCallback, useEffect, useRef } from 'react';
import paper from 'paper/dist/paper-core';
import { getActiveArtboard, getSceneArtboards } from '../../core/artboards';
import { getAllAssets, subscribeAssets } from '../../core/assets';
import { subscribeTextFaces } from '../textFaces';
import { findLayerById, mapLayerTree } from '../../core/layerTree';
import { clamp } from '../../core/math';
import {
  getEffectiveCanvasDpr,
  resolvePerformanceConfig,
} from '../../core/performance';
import { useSettingsStore } from '../../core/settings';
import { useEditorStore } from '../../core/store';
import { getCanvasSelectionColor } from '../../core/themes';
import type { Layer, Scene, SelectedNodeRef, ToolType } from '../../core/types';
import { useReviewStore } from '../../education/reviewStore';
import { useTaskStore, type TracingReferenceState } from '../../education/taskStore';
import {
  bumpEffectCacheAssetEpoch,
  bumpEffectCacheFontEpoch,
  clearRasterEffectCache,
  releaseEffectCacheScope,
} from '../effects/rasterEffectCache';
import { renderOverlay } from '../overlay';
import { clearSyncSceneCache, syncSceneToPaper } from '../sync';
import type { OverlayExtras } from '../tools/types';
import type { EditingTextState } from './InlineTextEditor';

export interface ArtboardLabelLayout {
  visible: boolean;
  content: string;
  screenFontSize: number;
}

/**
 * Подбирает текст и размер подписи артборда в зависимости от видимой ширины на экране,
 * чтобы при сильном отдалении подписи не наезжали на соседние артборды.
 */
export function computeArtboardLabelLayout(
  name: string,
  artboardWidth: number,
  artboardHeight: number,
  zoom: number,
  isActive: boolean
): ArtboardLabelLayout {
  const safeZoom = Math.max(0.005, zoom);
  const screenWidth = artboardWidth * safeZoom;
  const availPx = screenWidth - 6;

  if (screenWidth < 34 || availPx < 24) {
    return { visible: false, content: '', screenFontSize: 11 };
  }

  const screenFontSize = screenWidth >= 92 ? 11 : screenWidth >= 58 ? 10 : 9;
  const charWidthPx = screenFontSize * (isActive ? 0.64 : 0.6);

  const fullText = `${name} · ${artboardWidth}×${artboardHeight}`;
  if (fullText.length * charWidthPx <= availPx) {
    return { visible: true, content: fullText, screenFontSize };
  }

  if (name.length * charWidthPx <= availPx) {
    return { visible: true, content: name, screenFontSize };
  }

  const maxChars = Math.floor(availPx / charWidthPx);
  if (maxChars >= 3) {
    const trimmed = name.slice(0, maxChars - 1).trimEnd();
    if (trimmed.length > 0) {
      return { visible: true, content: `${trimmed}…`, screenFontSize };
    }
  }

  return { visible: false, content: '', screenFontSize };
}

function applyArtboardLabelLayout(
  scope: paper.PaperScope,
  label: paper.PointText,
  zoom: number
): void {
  const data = label.data as
    | {
        artboardX?: number;
        artboardY?: number;
        artboardWidth?: number;
        artboardHeight?: number;
        artboardName?: string;
        isActive?: boolean;
      }
    | undefined;
  if (
    !data ||
    typeof data.artboardY !== 'number' ||
    typeof data.artboardWidth !== 'number' ||
    typeof data.artboardHeight !== 'number' ||
    typeof data.artboardName !== 'string'
  ) {
    label.fontSize = 11 / zoom;
    return;
  }

  const layout = computeArtboardLabelLayout(
    data.artboardName,
    data.artboardWidth,
    data.artboardHeight,
    zoom,
    Boolean(data.isActive)
  );
  label.visible = layout.visible;
  if (!layout.visible) {
    label.content = '';
    return;
  }

  label.fontSize = layout.screenFontSize / zoom;
  label.content = layout.content;
  label.point = new scope.Point(
    typeof data.artboardX === 'number' ? data.artboardX : label.point.x,
    data.artboardY - 6 / zoom
  );

  // Дополнительная проверка по реальным метрикам шрифта в Canvas/Paper.js
  const maxWorldWidth = Math.max(0, data.artboardWidth - 6 / zoom);
  if (label.bounds && label.bounds.width > maxWorldWidth && maxWorldWidth > 0) {
    const name = data.artboardName;
    if (label.content !== name) {
      label.content = name;
    }
    if (label.bounds.width > maxWorldWidth) {
      let lo = 1;
      let hi = Math.max(1, name.length - 1);
      let best = '';
      while (lo <= hi) {
        const mid = Math.floor((lo + hi) / 2);
        const cand = `${name.slice(0, mid).trimEnd()}…`;
        label.content = cand;
        if (label.bounds.width <= maxWorldWidth) {
          best = cand;
          lo = mid + 1;
        } else {
          hi = mid - 1;
        }
      }
      if (best.length >= 2) {
        label.content = best;
      } else {
        label.content = '';
        label.visible = false;
      }
    }
  }
}

export function applyPaperPixelRatio(
  scope: paper.PaperScope,
  targetDpr: number
): boolean {
  const view = scope.view as unknown as {
    _pixelRatio?: number;
    _viewSize?: { width: number; height: number };
    _setElementSize?: (width: number, height: number) => void;
    getContext?: () => CanvasRenderingContext2D | null;
  };
  if (!view || typeof view._setElementSize !== 'function') return false;
  const currentDpr = view._pixelRatio || 1;
  if (Math.abs(currentDpr - targetDpr) < 0.01) return false;

  const vw = view._viewSize?.width ?? scope.view.viewSize.width;
  const vh = view._viewSize?.height ?? scope.view.viewSize.height;
  view._pixelRatio = targetDpr;
  if (vw > 0 && vh > 0) {
    view._setElementSize(vw, vh);
    const ctx = view.getContext?.();
    if (ctx) {
      ctx.setTransform(targetDpr, 0, 0, targetDpr, 0, 0);
    }
    scope.view.update(true);
  }
  return true;
}

export function applyLivePreviewToScene(
  scene: Scene,
  livePreview: { layerIds: string[]; patch: Partial<Layer> } | null
): Scene {
  if (!livePreview || livePreview.layerIds.length === 0) return scene;
  const idSet = new Set(livePreview.layerIds);
  const nextLayers = mapLayerTree(scene.layers, (layer) =>
    idSet.has(layer.id) ? ({ ...layer, ...livePreview.patch } as Layer) : layer
  );
  return nextLayers === scene.layers ? scene : { ...scene, layers: nextLayers };
}

export interface ReferenceImageCacheEntry {
  dataUrl: string;
  img: HTMLImageElement;
  loaded: boolean;
}

export function renderReferenceLayer(
  rig: Pick<PaperRig, 'scope' | 'artboardLayer' | 'referenceLayer' | 'sceneLayer'>,
  targetScene: Scene,
  activeAbId: string,
  refState: TracingReferenceState | null,
  refImageCacheRef: { current: ReferenceImageCacheEntry | null },
  onAsyncImageLoaded?: (dataUrl: string) => void
): void {
  const { scope, artboardLayer, referenceLayer, sceneLayer } = rig;
  scope.activate();
  referenceLayer.removeChildren();

  if (!refState || !refState.visible || !refState.dataUrl) {
    if (!refState || !refState.dataUrl) {
      refImageCacheRef.current = null;
    }
    referenceLayer.visible = false;
    sceneLayer.activate();
    scope.view.update(true);
    return;
  }

  referenceLayer.visible = true;
  // Reposition before activating: Paper.js insertAbove detaches and switches activeLayer
  if (refState.placement === 'over') {
    referenceLayer.insertAbove(sceneLayer);
  } else {
    referenceLayer.insertAbove(artboardLayer);
  }
  referenceLayer.activate();

  const ab = getActiveArtboard(targetScene, activeAbId);
  const fitRaster = (raster: paper.Raster, w: number, h: number) => {
    if (raster.parent !== referenceLayer) {
      referenceLayer.addChild(raster);
    }
    const scale = Math.min(
      ab.width / Math.max(1, w),
      ab.height / Math.max(1, h)
    );
    raster.applyMatrix = false;
    raster.scaling = new scope.Point(scale, scale);
    raster.position = new scope.Point(ab.x + ab.width / 2, ab.y + ab.height / 2);
    raster.opacity = clamp(refState.opacity, 0.1, 0.9);
    raster.locked = true;
  };

  const cached = refImageCacheRef.current;
  if (cached && cached.dataUrl === refState.dataUrl) {
    if (cached.loaded) {
      const raster = new scope.Raster(cached.img);
      fitRaster(raster, cached.img.naturalWidth || 100, cached.img.naturalHeight || 100);
    }
    sceneLayer.activate();
    scope.view.update(true);
    return;
  }
  if (typeof Image !== 'undefined') {
    const img = new Image();
    const entry: ReferenceImageCacheEntry = {
      dataUrl: refState.dataUrl,
      img,
      loaded: false,
    };
    refImageCacheRef.current = entry;
    img.onload = () => {
      if (refImageCacheRef.current !== entry || entry.loaded) return;
      entry.loaded = true;
      onAsyncImageLoaded?.(refState.dataUrl);
    };
    img.onerror = () => {
      if (refImageCacheRef.current === entry) {
        refImageCacheRef.current = null;
      }
    };
    img.src = refState.dataUrl;
    if (img.complete && img.naturalWidth > 0) {
      entry.loaded = true;
      img.onload = null;
      const raster = new scope.Raster(img);
      fitRaster(raster, img.naturalWidth, img.naturalHeight);
    }
  } else {
    const raster = new scope.Raster(refState.dataUrl);
    if (raster.parent !== referenceLayer) {
      referenceLayer.addChild(raster);
    }
    raster.applyMatrix = false;
    raster.opacity = clamp(refState.opacity, 0.1, 0.9);
    raster.locked = true;
    if (raster.loaded) {
      fitRaster(raster, raster.width || 100, raster.height || 100);
    } else {
      raster.onLoad = () => {
        if (!raster.project) return;
        fitRaster(raster, raster.width || 100, raster.height || 100);
        scope.view?.update(true);
      };
    }
  }

  sceneLayer.activate();
  scope.view.update(true);
}

export interface PaperRig {
  scope: paper.PaperScope;
  artboardLayer: paper.Layer;
  referenceLayer: paper.Layer;
  sceneLayer: paper.Layer;
  trimMaskLayer: paper.Layer;
  overlayLayer: paper.Layer;
  artboardRects: paper.Path.Rectangle[];
  artboardLabels: paper.PointText[];
  itemMap: Map<string, paper.Item>;
}

interface UsePaperRigParams {
  scene: Scene;
  selectedIds: string[];
  selectedNode: SelectedNodeRef | null;
  activeTool: ToolType;
  activeGradientTarget: 'fill' | 'stroke';
  editingGroupId: string | null;
  activeArtboardId: string;
  outlineMode: boolean;
  isSpacePanning: boolean;
  editingText: EditingTextState | null;
  editingTextRef: React.MutableRefObject<EditingTextState | null>;
  onZoomChange: (zoomPercent: number) => void;
  onColorSampled?: (hex: string, target: 'fill' | 'stroke') => void;
  onOpenContextMenu?: (payload: {
    x: number;
    y: number;
    layerId: string | null;
  }) => void;
  onBeforeDestroyRef: React.MutableRefObject<((rig: PaperRig) => void) | null>;
}

export function usePaperRig({
  scene,
  selectedIds,
  selectedNode,
  activeTool,
  activeGradientTarget,
  editingGroupId,
  activeArtboardId,
  outlineMode,
  isSpacePanning,
  editingText,
  editingTextRef,
  onZoomChange,
  onColorSampled,
  onOpenContextMenu,
  onBeforeDestroyRef,
}: UsePaperRigParams) {
  const showGrid = useSettingsStore((s) => s.settings.showGrid);
  const gridSize = useSettingsStore((s) => s.settings.gridSize);
  const gridOpacity = useSettingsStore((s) => s.settings.gridOpacity);
  const showGuides = useSettingsStore((s) => s.settings.showGuides);
  const showPrintMarks = useSettingsStore((s) => s.settings.showPrintMarks);
  const showHoverPreview = useSettingsStore((s) => s.settings.showHoverPreview);
  const themeId = useSettingsStore((s) => s.settings.themeId);
  const trimView = useEditorStore((s) => s.trimView);
  const croppingImageId = useEditorStore((s) => s.croppingImageId);
  const livePreview = useEditorStore((s) => s.livePreview);
  const performanceMode = useSettingsStore((s) => s.settings.performanceMode);
  const perfConfig = resolvePerformanceConfig(performanceMode);
  const perfConfigRef = useRef(perfConfig);
  perfConfigRef.current = perfConfig;
  const tracingReference = useTaskStore((s) => s.tracingReference);
  const reviewXrayPrintZones = useReviewStore((s) =>
    Boolean(s.activeSubmission && s.xrayPrintZones)
  );
  const reviewXrayDpiBadges = useReviewStore((s) =>
    Boolean(s.activeSubmission && s.xrayDpiBadges)
  );
  const reviewNotes = useReviewStore((s) => s.activeSubmission?.reviewNotes);
  const activeReviewPinId = useReviewStore((s) => s.activePinId);
  const editorActivePinId = useEditorStore((s) => s.activePinId);
  const showResolvedPins = useEditorStore((s) => s.showResolvedPins);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rigRef = useRef<PaperRig | null>(null);
  const refImageCacheRef = useRef<ReferenceImageCacheEntry | null>(null);
  const artboardSigRef = useRef<string>('');
  const trimMaskSigRef = useRef<string>('');

  const sceneRef = useRef(scene);
  const selectedIdsRef = useRef(selectedIds);
  const selectedNodeRef = useRef(selectedNode);
  const activeToolRef = useRef(activeTool);
  const activeGradientTargetRef = useRef(activeGradientTarget);
  const editingGroupIdRef = useRef(editingGroupId);
  const croppingImageIdRef = useRef(croppingImageId);
  const activeArtboardIdRef = useRef(activeArtboardId);
  const outlineModeRef = useRef(outlineMode);
  const isSpacePanningRef = useRef(isSpacePanning);
  const onZoomChangeRef = useRef(onZoomChange);
  const onColorSampledRef = useRef(onColorSampled);
  const onOpenContextMenuRef = useRef(onOpenContextMenu);
  const overlayExtrasRef = useRef<OverlayExtras>({});

  sceneRef.current = scene;
  selectedIdsRef.current = selectedIds;
  selectedNodeRef.current = selectedNode;
  activeToolRef.current = activeTool;
  activeGradientTargetRef.current = activeGradientTarget;
  editingGroupIdRef.current = editingGroupId;
  croppingImageIdRef.current = croppingImageId;
  activeArtboardIdRef.current = activeArtboardId;
  outlineModeRef.current = outlineMode;
  isSpacePanningRef.current = isSpacePanning;
  onZoomChangeRef.current = onZoomChange;
  onColorSampledRef.current = onColorSampled;
  onOpenContextMenuRef.current = onOpenContextMenu;

  const redrawOverlayFromRefs = useCallback(
    (rig: PaperRig, extras?: OverlayExtras) => {
      if (extras) {
        overlayExtrasRef.current = {
          ...overlayExtrasRef.current,
          ...extras,
        };
      }

      const settings = useSettingsStore.getState().settings;
      const reviewState = useReviewStore.getState();
      renderOverlay(rig.scope, rig.overlayLayer, {
        scene: sceneRef.current,
        selectedIds: selectedIdsRef.current,
        selectedNode: selectedNodeRef.current,
        editingGroupId: editingGroupIdRef.current,
        croppingImageId: croppingImageIdRef.current,
        activeArtboardId: activeArtboardIdRef.current,
        activeTool: activeToolRef.current,
        activeGradientTarget: activeGradientTargetRef.current,
        draftOverrides: overlayExtrasRef.current.draftOverrides,
        marquee: overlayExtrasRef.current.marquee,
        penDraft: overlayExtrasRef.current.penDraft,
        shapeDraft: overlayExtrasRef.current.shapeDraft,
        shapeBuilder: overlayExtrasRef.current.shapeBuilder,
        freehandDraft: overlayExtrasRef.current.freehandDraft,
        hoveredLayerId: settings.showHoverPreview
          ? overlayExtrasRef.current.hoveredLayerId
          : null,
        hoveredMaskId: overlayExtrasRef.current.hoveredMaskId,
        hoveredTextPathId: overlayExtrasRef.current.hoveredTextPathId,
        editingTextCaret: overlayExtrasRef.current.editingTextCaret,
        dragLodActive: overlayExtrasRef.current.dragLodActive,
        accentColor: getCanvasSelectionColor(settings.themeId),
        grid: {
          show: settings.showGrid,
          size: settings.gridSize,
          opacity: settings.gridOpacity,
        },
        guides: overlayExtrasRef.current.guides,
        showGuides: settings.showGuides,
        showPrintMarks: settings.showPrintMarks,
        forceShowPrintZones: Boolean(
          reviewState.activeSubmission && reviewState.xrayPrintZones
        ),
        showDpiBadges: Boolean(
          reviewState.activeSubmission && reviewState.xrayDpiBadges
        ),
        reviewNotes:
          sceneRef.current.reviewPins ?? reviewState.activeSubmission?.reviewNotes,
        activeReviewPinId:
          useEditorStore.getState().activePinId ?? reviewState.activePinId,
        showResolvedPins: useEditorStore.getState().showResolvedPins,
        draggingGuide: overlayExtrasRef.current.draggingGuide,
        trimView: useEditorStore.getState().trimView,
      });
    },
    []
  );

  const updateArtboardBorderWidth = useCallback((rig: PaperRig) => {
    const zoom = Math.max(0.05, rig.scope.view.zoom);
    for (const rect of rig.artboardRects) {
      rect.strokeWidth = (rect.data?.isActiveArtboard ? 1.5 : 1) / zoom;
    }
    for (const label of rig.artboardLabels) {
      applyArtboardLabelLayout(rig.scope, label, zoom);
    }
  }, []);

  const drawArtboard = useCallback(
    (rig: PaperRig, targetScene: Scene, activeAbId: string) => {
      const { scope, artboardLayer, sceneLayer } = rig;
      const curThemeId = useSettingsStore.getState().settings.themeId;
      const artboards = getSceneArtboards(targetScene);
      const nextSig = `${curThemeId}|${activeAbId}|${artboards
        .map(
          (ab) =>
            `${ab.id}:${ab.name}:${ab.x}:${ab.y}:${ab.width}:${ab.height}:${ab.background || '#ffffff'}`
        )
        .join(';')}`;
      if (artboardSigRef.current === nextSig) {
        return;
      }
      artboardSigRef.current = nextSig;

      scope.activate();
      artboardLayer.activate();
      artboardLayer.removeChildren();

      const zoom = Math.max(0.05, scope.view.zoom);
      const accentHex = getCanvasSelectionColor(curThemeId);
      const rects: paper.Path.Rectangle[] = [];
      const labels: paper.PointText[] = [];

      for (const ab of artboards) {
        const isActive = ab.id === activeAbId;
        const highlightActive = artboards.length > 1 && isActive;
        const rect = new scope.Path.Rectangle(
          new scope.Rectangle(ab.x, ab.y, ab.width, ab.height)
        );
        rect.applyMatrix = false;
        rect.fillColor = new scope.Color(ab.background || '#ffffff');
        rect.strokeColor = new scope.Color(highlightActive ? accentHex : '#c8c0b2');
        rect.strokeWidth = (highlightActive ? 1.5 : 1) / zoom;
        rect.data = { isActiveArtboard: highlightActive };
        rect.locked = true;
        rects.push(rect);

        if (artboards.length > 1) {
          const label = new scope.PointText({
            point: new scope.Point(ab.x, ab.y - 6 / zoom),
            content: `${ab.name} · ${ab.width}×${ab.height}`,
            fontFamily: 'Inter',
            fontWeight: isActive ? 'bold' : 'normal',
            fontSize: 11 / zoom,
            fillColor: new scope.Color(isActive ? accentHex : '#7b746a'),
            applyMatrix: false,
          });
          label.data = {
            artboardX: ab.x,
            artboardY: ab.y,
            artboardWidth: ab.width,
            artboardHeight: ab.height,
            artboardName: ab.name,
            isActive,
          };
          applyArtboardLabelLayout(scope, label, zoom);
          label.locked = true;
          labels.push(label);
        }
      }

      rig.artboardRects = rects;
      rig.artboardLabels = labels;

      sceneLayer.activate();
    },
    []
  );

  const drawTrimMask = useCallback(
    (rig: PaperRig, targetScene: Scene, enabled: boolean) => {
      const { scope, trimMaskLayer, sceneLayer } = rig;
      const curThemeId = useSettingsStore.getState().settings.themeId;
      const artboards = enabled ? getSceneArtboards(targetScene) : [];
      const nextSig = enabled
        ? `1|${curThemeId}|${artboards.map((ab) => `${ab.x}:${ab.y}:${ab.width}:${ab.height}`).join(';')}`
        : '0';
      if (trimMaskSigRef.current === nextSig) {
        return;
      }
      trimMaskSigRef.current = nextSig;

      scope.activate();
      trimMaskLayer.activate();
      trimMaskLayer.removeChildren();
      trimMaskLayer.visible = enabled;

      if (enabled) {
        const styles =
          typeof document !== 'undefined'
            ? getComputedStyle(document.documentElement)
            : null;
        const bgHex =
          styles?.getPropertyValue('--bg-canvas').trim() || '#09090b';
        const outer = new scope.Path.Rectangle(
          new scope.Rectangle(-500000, -500000, 1000000, 1000000)
        );
        const holes = artboards.map(
          (ab) =>
            new scope.Path.Rectangle(new scope.Rectangle(ab.x, ab.y, ab.width, ab.height))
        );
        const mask = new scope.CompoundPath({
          children: [outer, ...holes],
          fillRule: 'evenodd',
          applyMatrix: false,
        });
        mask.fillColor = new scope.Color(bgHex);
        mask.locked = true;
      }

      sceneLayer.activate();
    },
    []
  );

  const drawReferenceLayer = useCallback(
    (
      rig: PaperRig,
      targetScene: Scene,
      activeAbId: string,
      refState: TracingReferenceState | null
    ) => {
      renderReferenceLayer(
        rig,
        targetScene,
        activeAbId,
        refState,
        refImageCacheRef,
        (loadedDataUrl) => {
          const latest = useTaskStore.getState().tracingReference;
          if (
            rigRef.current === rig &&
            latest?.visible &&
            latest.dataUrl === loadedDataUrl
          ) {
            drawReferenceLayer(
              rig,
              sceneRef.current,
              activeArtboardIdRef.current,
              latest
            );
          }
        }
      );
    },
    []
  );

  // Эффект монтирования PaperScope — держит стабильные зависимости, чтобы холст не пересоздавался
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const scope = new paper.PaperScope();
    scope.settings.applyMatrix = false;
    scope.setup(canvas);
    applyPaperPixelRatio(scope, getEffectiveCanvasDpr(perfConfigRef.current));
    scope.project.clear();

    const artboardLayer = new scope.Layer({ name: 'artboardLayer' });
    artboardLayer.applyMatrix = false;
    const referenceLayer = new scope.Layer({ name: 'referenceLayer' });
    referenceLayer.applyMatrix = false;
    referenceLayer.locked = true;
    const sceneLayer = new scope.Layer({ name: 'sceneLayer' });
    sceneLayer.applyMatrix = false;
    const trimMaskLayer = new scope.Layer({ name: 'trimMaskLayer' });
    trimMaskLayer.applyMatrix = false;
    trimMaskLayer.locked = true;
    trimMaskLayer.visible = false;
    const overlayLayer = new scope.Layer({ name: 'overlayLayer' });
    overlayLayer.applyMatrix = false;

    sceneLayer.activate();

    const rig: PaperRig = {
      scope,
      artboardLayer,
      referenceLayer,
      sceneLayer,
      trimMaskLayer,
      overlayLayer,
      artboardRects: [],
      artboardLabels: [],
      itemMap: new Map(),
    };
    rigRef.current = rig;
    artboardSigRef.current = '';
    trimMaskSigRef.current = '';
    drawArtboard(rig, sceneRef.current, activeArtboardIdRef.current);
    drawTrimMask(rig, sceneRef.current, useEditorStore.getState().trimView);
    drawReferenceLayer(
      rig,
      sceneRef.current,
      activeArtboardIdRef.current,
      useTaskStore.getState().tracingReference
    );
    rig.itemMap = syncSceneToPaper(scope, sceneLayer, sceneRef.current, {
      editingTextLayerId: editingTextRef.current?.layerId ?? null,
      outlineMode: outlineModeRef.current,
      editingGroupId: editingGroupIdRef.current,
      croppingImageId: croppingImageIdRef.current,
      effectMaxDim: perfConfigRef.current.effectMaxDim,
    });
    redrawOverlayFromRefs(rig);
    scope.view.update();

    return () => {
      onBeforeDestroyRef.current?.(rig);
      rigRef.current = null;
      refImageCacheRef.current = null;
      artboardSigRef.current = '';
      trimMaskSigRef.current = '';
      releaseEffectCacheScope(sceneLayer);
      clearSyncSceneCache(sceneLayer);
      scope.project?.remove();
      scope.remove();
    };
  }, [
    drawArtboard,
    drawReferenceLayer,
    editingTextRef,
    onBeforeDestroyRef,
    redrawOverlayFromRefs,
  ]);

  useEffect(() => {
    let cancelled = false;
    let flushScheduled = false;
    let pendingAssets = false;

    const resync = () => {
      if (cancelled) return;
      if (pendingAssets) {
        if (getAllAssets().length === 0) {
          clearRasterEffectCache();
        }
        pendingAssets = false;
      }
      const rig = rigRef.current;
      if (!rig) return;
      rig.itemMap = syncSceneToPaper(rig.scope, rig.sceneLayer, sceneRef.current, {
        editingTextLayerId: editingTextRef.current?.layerId ?? null,
        editingTextDraft: editingTextRef.current
          ? {
              layerId: editingTextRef.current.layerId,
              content: editingTextRef.current.draft,
            }
          : null,
        outlineMode: outlineModeRef.current,
        editingGroupId: editingGroupIdRef.current,
        croppingImageId: croppingImageIdRef.current,
        effectMaxDim: perfConfigRef.current.effectMaxDim,
        forceRebuild: true,
      });
      redrawOverlayFromRefs(rig);
      rig.scope.view.update();
    };

    const scheduleResync = () => {
      if (flushScheduled || cancelled) return;
      flushScheduled = true;
      queueMicrotask(() => {
        flushScheduled = false;
        if (cancelled) return;
        resync();
      });
    };

    const unsubAssets = subscribeAssets(() => {
      bumpEffectCacheAssetEpoch();
      pendingAssets = true;
      scheduleResync();
    });
    const onFontsReady = () => {
      bumpEffectCacheFontEpoch();
      scheduleResync();
    };
    const unsubFaces = subscribeTextFaces(onFontsReady);
    return () => {
      cancelled = true;
      unsubAssets();
      unsubFaces();
    };
  }, [editingTextRef, redrawOverlayFromRefs]);

  useEffect(() => {
    const rig = rigRef.current;
    if (!rig) return;
    const effectiveScene = applyLivePreviewToScene(scene, livePreview);
    drawArtboard(rig, effectiveScene, activeArtboardIdRef.current);
    drawTrimMask(rig, effectiveScene, useEditorStore.getState().trimView);
    const curEdit = editingTextRef.current;
    overlayExtrasRef.current.editingTextCaret = curEdit
      ? {
          layerId: curEdit.layerId,
          content: curEdit.draft,
          caretIndex: curEdit.caretIndex,
        }
      : null;
    rig.itemMap = syncSceneToPaper(rig.scope, rig.sceneLayer, effectiveScene, {
      editingTextLayerId: curEdit?.layerId ?? null,
      editingTextDraft: curEdit
        ? { layerId: curEdit.layerId, content: curEdit.draft }
        : null,
      outlineMode,
      editingGroupId,
      croppingImageId,
      effectMaxDim: perfConfig.effectMaxDim,
    });
    overlayExtrasRef.current.draftOverrides = undefined;
    overlayExtrasRef.current.dragLodActive = false;
    redrawOverlayFromRefs(rig);
    rig.scope.view.update();
  }, [
    croppingImageId,
    drawArtboard,
    drawTrimMask,
    editingGroupId,
    editingText?.layerId,
    editingTextRef,
    livePreview,
    outlineMode,
    perfConfig.effectMaxDim,
    redrawOverlayFromRefs,
    scene,
  ]);

  useEffect(() => {
    const rig = rigRef.current;
    if (!rig) return;
    applyPaperPixelRatio(rig.scope, getEffectiveCanvasDpr({ maxDpr: perfConfig.maxDpr }));
  }, [perfConfig.maxDpr]);

  useEffect(() => {
    const rig = rigRef.current;
    if (!rig || !editingText) return;
    overlayExtrasRef.current.editingTextCaret = {
      layerId: editingText.layerId,
      content: editingText.draft,
      caretIndex: editingText.caretIndex,
    };
    const editedLayer = findLayerById(sceneRef.current.layers, editingText.layerId);
    if (editedLayer?.type === 'text' && editedLayer.pathId && rig.itemMap.get(editedLayer.id)) {
      // Для текста по кривой перерисовываем всю сцену только при наличии такого слоя (обычный текст рисуется DOM-полем)
      rig.itemMap = syncSceneToPaper(rig.scope, rig.sceneLayer, sceneRef.current, {
        editingTextLayerId: editingText.layerId,
        editingTextDraft: { layerId: editingText.layerId, content: editingText.draft },
        outlineMode: outlineModeRef.current,
        editingGroupId: editingGroupIdRef.current,
        croppingImageId: croppingImageIdRef.current,
        effectMaxDim: perfConfigRef.current.effectMaxDim,
      });
    }
    redrawOverlayFromRefs(rig);
    rig.scope.view.update();
  }, [editingText?.caretIndex, editingText?.draft, editingText?.layerId, redrawOverlayFromRefs]);

  useEffect(() => {
    const rig = rigRef.current;
    if (!rig) return;
    drawArtboard(rig, sceneRef.current, activeArtboardId);
    drawTrimMask(rig, sceneRef.current, trimView);
    redrawOverlayFromRefs(rig);
    rig.scope.view.update();
  }, [themeId, trimView, activeArtboardId, drawArtboard, drawTrimMask, redrawOverlayFromRefs]);

  const activeAb = getActiveArtboard(scene, activeArtboardId);
  useEffect(() => {
    const rig = rigRef.current;
    if (!rig) return;
    drawReferenceLayer(rig, sceneRef.current, activeArtboardId, tracingReference);
  }, [
    tracingReference,
    activeArtboardId,
    activeAb.x,
    activeAb.y,
    activeAb.width,
    activeAb.height,
    drawReferenceLayer,
  ]);

  useEffect(() => {
    const rig = rigRef.current;
    if (!rig) return;
    redrawOverlayFromRefs(rig);
    rig.scope.view.update();
  }, [
    themeId,
    activeGradientTarget,
    gridOpacity,
    gridSize,
    redrawOverlayFromRefs,
    showGrid,
    showGuides,
    showPrintMarks,
    showHoverPreview,
    reviewXrayPrintZones,
    reviewXrayDpiBadges,
    reviewNotes,
    activeReviewPinId,
    editorActivePinId,
    showResolvedPins,
  ]);

  const handlePreviewGuide = useCallback(
    (preview: { orientation: 'horizontal' | 'vertical'; position: number } | null) => {
      const rig = rigRef.current;
      if (!rig) return;
      redrawOverlayFromRefs(rig, { draggingGuide: preview });
      rig.scope.view.update();
    },
    [redrawOverlayFromRefs]
  );

  return {
    containerRef,
    canvasRef,
    rigRef,
    overlayExtrasRef,
    sceneRef,
    selectedIdsRef,
    selectedNodeRef,
    activeToolRef,
    editingGroupIdRef,
    activeArtboardIdRef,
    outlineModeRef,
    isSpacePanningRef,
    onZoomChangeRef,
    onColorSampledRef,
    onOpenContextMenuRef,
    redrawOverlayFromRefs,
    updateArtboardBorderWidth,
    handlePreviewGuide,
  };
}
