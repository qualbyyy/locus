import { useCallback, useEffect, useRef, useState } from 'react';
import {
  getActiveArtboard,
  getArtboardsCombinedBBox,
  getSceneArtboards,
  setLastViewportCenter,
} from '../../core/artboards';
import { findLayerById, getParentWorldMatrix } from '../../core/layerTree';
import { resolvePerformanceConfig } from '../../core/performance';
import { useSettingsStore } from '../../core/settings';
import { useEditorStore } from '../../core/store';
import type { Point2D, Scene } from '../../core/types';
import { resolveLayerWorldBBox } from '../geometryBounds';
import { getWheelZoomFactor, stepSmoothZoom } from '../zoom';
import type { PaperRig } from './usePaperRig';

export const MIN_ZOOM = 0.05;
export const MAX_ZOOM = 16;

export interface ViewportScrollMetrics {
  centerX: number;
  centerY: number;
  viewW: number;
  viewH: number;
  worldMinX: number;
  worldMaxX: number;
  worldMinY: number;
  worldMaxY: number;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

interface UseCanvasViewportParams {
  containerRef: React.RefObject<HTMLDivElement | null>;
  canvasRef: React.RefObject<HTMLCanvasElement | null>;
  rigRef: React.MutableRefObject<PaperRig | null>;
  sceneRef: React.MutableRefObject<Scene>;
  selectedIdsRef: React.MutableRefObject<string[]>;
  activeArtboardIdRef: React.MutableRefObject<string>;
  onZoomChangeRef: React.MutableRefObject<(zoomPercent: number) => void>;
  redrawOverlayFromRefs: (rig: PaperRig) => void;
  updateArtboardBorderWidth: (rig: PaperRig) => void;
}

export function useCanvasViewport({
  containerRef,
  canvasRef,
  rigRef,
  sceneRef,
  selectedIdsRef,
  activeArtboardIdRef,
  onZoomChangeRef,
  redrawOverlayFromRefs,
  updateArtboardBorderWidth,
}: UseCanvasViewportParams) {
  const [viewTick, setViewTick] = useState(0);
  const pendingWheelRef = useRef<{
    clientX: number;
    clientY: number;
    deltaY: number;
    factor: number;
  } | null>(null);
  const pendingPanRef = useRef<{ dx: number; dy: number } | null>(null);
  const viewportRafRef = useRef<number | null>(null);
  const smoothZoomRef = useRef<{
    targetZoom: number;
    clientX: number;
    clientY: number;
    lastTs: number;
  } | null>(null);
  const smoothZoomRafRef = useRef<number | null>(null);

  const cancelSmoothZoom = useCallback(() => {
    if (smoothZoomRafRef.current !== null) {
      cancelAnimationFrame(smoothZoomRafRef.current);
      smoothZoomRafRef.current = null;
    }
    smoothZoomRef.current = null;
  }, []);

  const runSmoothZoomTick = useCallback(
    (now: number) => {
      smoothZoomRafRef.current = null;
      const anim = smoothZoomRef.current;
      const rig = rigRef.current;
      const canvas = canvasRef.current;
      if (!anim || !rig || !canvas) {
        smoothZoomRef.current = null;
        return;
      }

      const { scope } = rig;
      const dt = now - anim.lastTs;
      anim.lastTs = now;
      const { zoom: nextZoomRaw, done } = stepSmoothZoom(
        scope.view.zoom,
        anim.targetZoom,
        dt
      );
      const nextZoom = clamp(nextZoomRaw, MIN_ZOOM, MAX_ZOOM);

      const rect = canvas.getBoundingClientRect();
      const viewPoint = new scope.Point(
        anim.clientX - rect.left,
        anim.clientY - rect.top
      );
      const before = scope.view.viewToProject(viewPoint);
      scope.view.zoom = nextZoom;
      const after = scope.view.viewToProject(viewPoint);
      scope.view.center = scope.view.center.add(before.subtract(after));
      setLastViewportCenter({ x: scope.view.center.x, y: scope.view.center.y });

      updateArtboardBorderWidth(rig);
      redrawOverlayFromRefs(rig);
      scope.view.update();
      onZoomChangeRef.current(Math.round(scope.view.zoom * 100));
      setViewTick((t) => t + 1);

      if (done) {
        smoothZoomRef.current = null;
      } else {
        smoothZoomRafRef.current = requestAnimationFrame(runSmoothZoomTick);
      }
    },
    [
      canvasRef,
      onZoomChangeRef,
      redrawOverlayFromRefs,
      rigRef,
      updateArtboardBorderWidth,
    ]
  );

  const flushPendingViewport = useCallback(() => {
    cancelSmoothZoom();
    if (viewportRafRef.current !== null) {
      cancelAnimationFrame(viewportRafRef.current);
      viewportRafRef.current = null;
    }
    const pendingWheel = pendingWheelRef.current;
    const pendingPan = pendingPanRef.current;
    pendingWheelRef.current = null;
    pendingPanRef.current = null;
    if (!pendingWheel && !pendingPan) return;

    const rig = rigRef.current;
    const canvas = canvasRef.current;
    if (!rig) return;
    const { scope } = rig;
    let changed = false;
    let zoomChanged = false;

    if (pendingPan && (pendingPan.dx !== 0 || pendingPan.dy !== 0)) {
      scope.view.center = scope.view.center.subtract(
        new scope.Point(
          pendingPan.dx / scope.view.zoom,
          pendingPan.dy / scope.view.zoom
        )
      );
      changed = true;
    }

    if (pendingWheel && canvas && (pendingWheel.deltaY !== 0 || pendingWheel.factor !== 1)) {
      const rect = canvas.getBoundingClientRect();
      const viewPoint = new scope.Point(
        pendingWheel.clientX - rect.left,
        pendingWheel.clientY - rect.top
      );
      const before = scope.view.viewToProject(viewPoint);
      const wheelSpeed = useSettingsStore.getState().settings.wheelZoomSpeed;
      const wheelFactor =
        pendingWheel.deltaY !== 0
          ? getWheelZoomFactor(pendingWheel.deltaY, wheelSpeed)
          : 1;
      const nextZoom = clamp(
        scope.view.zoom * wheelFactor * pendingWheel.factor,
        MIN_ZOOM,
        MAX_ZOOM
      );
      scope.view.zoom = nextZoom;
      const after = scope.view.viewToProject(viewPoint);
      scope.view.center = scope.view.center.add(before.subtract(after));
      updateArtboardBorderWidth(rig);
      changed = true;
      zoomChanged = true;
    }

    if (changed) {
      setLastViewportCenter({ x: scope.view.center.x, y: scope.view.center.y });
      redrawOverlayFromRefs(rig);
      scope.view.update();
      if (zoomChanged) {
        onZoomChangeRef.current(Math.round(scope.view.zoom * 100));
      }
      setViewTick((t) => t + 1);
    }
  }, [
    cancelSmoothZoom,
    canvasRef,
    onZoomChangeRef,
    redrawOverlayFromRefs,
    rigRef,
    updateArtboardBorderWidth,
  ]);

  const scheduleViewportFlush = useCallback(() => {
    if (viewportRafRef.current !== null) return;
    viewportRafRef.current = requestAnimationFrame(() => {
      viewportRafRef.current = null;
      flushPendingViewport();
    });
  }, [flushPendingViewport]);

  useEffect(() => {
    return () => {
      cancelSmoothZoom();
      if (viewportRafRef.current !== null) {
        cancelAnimationFrame(viewportRafRef.current);
        viewportRafRef.current = null;
      }
      pendingWheelRef.current = null;
      pendingPanRef.current = null;
    };
  }, [cancelSmoothZoom]);

  const fitBoxInView = useCallback(
    (
      rig: PaperRig,
      box: { x: number; y: number; width: number; height: number }
    ) => {
      flushPendingViewport();
      const { scope } = rig;
      const vw = scope.view.viewSize.width;
      const vh = scope.view.viewSize.height;
      if (vw <= 0 || vh <= 0) return;

      const padding = 48;
      const availW = Math.max(40, vw - padding * 2);
      const availH = Math.max(40, vh - padding * 2);
      const zoom = clamp(
        Math.min(
          availW / Math.max(1, box.width),
          availH / Math.max(1, box.height)
        ),
        MIN_ZOOM,
        4
      );

      scope.view.zoom = zoom;
      scope.view.center = new scope.Point(
        box.x + box.width / 2,
        box.y + box.height / 2
      );
      setLastViewportCenter({ x: scope.view.center.x, y: scope.view.center.y });
      updateArtboardBorderWidth(rig);
      redrawOverlayFromRefs(rig);
      scope.view.update();
      onZoomChangeRef.current(Math.round(zoom * 100));
      setViewTick((t) => t + 1);
    },
    [flushPendingViewport, onZoomChangeRef, redrawOverlayFromRefs, updateArtboardBorderWidth]
  );

  const focusArtboard = useCallback(
    (artboardId: string) => {
      const rig = rigRef.current;
      if (!rig) return;
      const ab = getActiveArtboard(sceneRef.current, artboardId);
      fitBoxInView(rig, ab);
    },
    [fitBoxInView, rigRef, sceneRef]
  );

  const focusPoint = useCallback(
    (x: number, y: number) => {
      cancelSmoothZoom();
      const rig = rigRef.current;
      if (!rig) return;
      rig.scope.view.center = new rig.scope.Point(x, y);
      setLastViewportCenter({ x, y });
      rig.scope.view.update();
      setViewTick((t) => t + 1);
    },
    [cancelSmoothZoom, rigRef]
  );

  const fitArtboard = useCallback(() => {
    focusArtboard(activeArtboardIdRef.current);
  }, [activeArtboardIdRef, focusArtboard]);

  const fitAllArtboards = useCallback(() => {
    const rig = rigRef.current;
    if (!rig) return;
    const artboards = getSceneArtboards(sceneRef.current);
    if (artboards.length === 0) return;
    const box = getArtboardsCombinedBBox(artboards);
    if (box.width <= 0 || box.height <= 0) return;
    fitBoxInView(rig, box);
  }, [fitBoxInView, rigRef, sceneRef]);

  const cameraFocusRequest = useEditorStore((s) => s.cameraFocusRequest);
  const lastFocusSeqRef = useRef(0);

  useEffect(() => {
    if (!cameraFocusRequest || cameraFocusRequest.seq === lastFocusSeqRef.current) {
      return;
    }
    lastFocusSeqRef.current = cameraFocusRequest.seq;
    const rafId = requestAnimationFrame(() => {
      if (cameraFocusRequest.kind === 'fit-all') {
        fitAllArtboards();
      } else {
        focusArtboard(cameraFocusRequest.artboardId ?? activeArtboardIdRef.current);
      }
    });
    return () => cancelAnimationFrame(rafId);
  }, [activeArtboardIdRef, cameraFocusRequest, fitAllArtboards, focusArtboard]);

  const zoomToSelection = useCallback(() => {
    const rig = rigRef.current;
    if (!rig) return;
    const ids = selectedIdsRef.current;
    if (ids.length === 0) return;
    const layers = sceneRef.current.layers;

    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;

    for (const id of ids) {
      const layer = findLayerById(layers, id);
      if (!layer) continue;
      const parentM = getParentWorldMatrix(layers, layer.id);
      const box = resolveLayerWorldBBox(layer, parentM, layers);
      if (box.x < minX) minX = box.x;
      if (box.y < minY) minY = box.y;
      if (box.x + box.width > maxX) maxX = box.x + box.width;
      if (box.y + box.height > maxY) maxY = box.y + box.height;
    }

    if (minX === Infinity) return;
    fitBoxInView(rig, {
      x: minX,
      y: minY,
      width: Math.max(1, maxX - minX),
      height: Math.max(1, maxY - minY),
    });
  }, [fitBoxInView, rigRef, sceneRef, selectedIdsRef]);

  const resetZoom100 = useCallback(() => {
    flushPendingViewport();
    const rig = rigRef.current;
    if (!rig) return;

    const { scope } = rig;
    const ab = getActiveArtboard(sceneRef.current, activeArtboardIdRef.current);
    scope.view.zoom = 1;
    scope.view.center = new scope.Point(
      ab.x + ab.width / 2,
      ab.y + ab.height / 2
    );
    setLastViewportCenter({ x: scope.view.center.x, y: scope.view.center.y });
    updateArtboardBorderWidth(rig);
    redrawOverlayFromRefs(rig);
    scope.view.update();
    onZoomChangeRef.current(100);
    setViewTick((t) => t + 1);
  }, [
    activeArtboardIdRef,
    flushPendingViewport,
    onZoomChangeRef,
    redrawOverlayFromRefs,
    rigRef,
    sceneRef,
    updateArtboardBorderWidth,
  ]);

  const stepZoom = useCallback(
    (factor: number) => {
      flushPendingViewport();
      const rig = rigRef.current;
      if (!rig) return;
      const { scope } = rig;
      const nextZoom = clamp(scope.view.zoom * factor, MIN_ZOOM, MAX_ZOOM);
      scope.view.zoom = nextZoom;
      updateArtboardBorderWidth(rig);
      redrawOverlayFromRefs(rig);
      scope.view.update();
      onZoomChangeRef.current(Math.round(nextZoom * 100));
      setViewTick((t) => t + 1);
    },
    [flushPendingViewport, onZoomChangeRef, redrawOverlayFromRefs, rigRef, updateArtboardBorderWidth]
  );

  const zoomToWorldBox = useCallback(
    (box: { x: number; y: number; width: number; height: number }) => {
      const rig = rigRef.current;
      if (!rig) return;
      fitBoxInView(rig, box);
    },
    [fitBoxInView, rigRef]
  );

  const zoomIn = useCallback(() => stepZoom(1.25), [stepZoom]);
  const zoomOut = useCallback(() => stepZoom(1 / 1.25), [stepZoom]);

  const zoomAtViewPoint = useCallback(
    (
      clientX: number,
      clientY: number,
      deltaY: number,
      source: 'pinch' | 'mouse-wheel' = 'mouse-wheel'
    ) => {
      const settings = useSettingsStore.getState().settings;
      const perf = resolvePerformanceConfig(settings.performanceMode);
      const rig = rigRef.current;
      const canvas = canvasRef.current;
      const shouldSmooth =
        source === 'mouse-wheel' &&
        settings.animationsEnabled &&
        !perf.disableBackdropAndMotion &&
        rig !== null &&
        canvas !== null;

      if (shouldSmooth) {
        const wheelFactor = getWheelZoomFactor(deltaY, settings.wheelZoomSpeed);
        const baseZoom = smoothZoomRef.current
          ? smoothZoomRef.current.targetZoom
          : rig.scope.view.zoom;
        const targetZoom = clamp(baseZoom * wheelFactor, MIN_ZOOM, MAX_ZOOM);
        smoothZoomRef.current = {
          targetZoom,
          clientX,
          clientY,
          lastTs: smoothZoomRef.current?.lastTs ?? performance.now(),
        };
        if (smoothZoomRafRef.current === null) {
          smoothZoomRef.current.lastTs = performance.now();
          smoothZoomRafRef.current = requestAnimationFrame(runSmoothZoomTick);
        }
        return;
      }

      cancelSmoothZoom();
      const prev = pendingWheelRef.current;
      pendingWheelRef.current = {
        clientX,
        clientY,
        deltaY: (prev?.deltaY ?? 0) + deltaY,
        factor: prev?.factor ?? 1,
      };
      scheduleViewportFlush();
    },
    [cancelSmoothZoom, canvasRef, rigRef, runSmoothZoomTick, scheduleViewportFlush]
  );

  const zoomByFactorAtViewPoint = useCallback(
    (clientX: number, clientY: number, factor: number) => {
      if (!Number.isFinite(factor) || factor <= 0 || Math.abs(factor - 1) < 1e-4) return;
      cancelSmoothZoom();
      const prev = pendingWheelRef.current;
      pendingWheelRef.current = {
        clientX,
        clientY,
        deltaY: prev?.deltaY ?? 0,
        factor: (prev?.factor ?? 1) * factor,
      };
      scheduleViewportFlush();
    },
    [cancelSmoothZoom, scheduleViewportFlush]
  );

  const panByViewDelta = useCallback(
    (dx: number, dy: number) => {
      cancelSmoothZoom();
      const prev = pendingPanRef.current;
      pendingPanRef.current = {
        dx: (prev?.dx ?? 0) + dx,
        dy: (prev?.dy ?? 0) + dy,
      };
      scheduleViewportFlush();
    },
    [cancelSmoothZoom, scheduleViewportFlush]
  );

  useEffect(() => {
    const container = containerRef.current;
    const rig = rigRef.current;
    if (!container || !rig) return;

    let hasFitted = false;
    let rafId: number | null = null;
    let lastW = -1;
    let lastH = -1;

    const applyResize = (width: number, height: number) => {
      const w = Math.round(width);
      const h = Math.round(height);
      if (w <= 0 || h <= 0) return;
      if (w === lastW && h === lastH) return;
      lastW = w;
      lastH = h;

      const prevCenter = rig.scope.view.center.clone();
      rig.scope.view.viewSize = new rig.scope.Size(w, h);
      if (!hasFitted) {
        hasFitted = true;
        fitArtboard();
      } else {
        rig.scope.view.center = prevCenter;
        setLastViewportCenter({ x: prevCenter.x, y: prevCenter.y });
        redrawOverlayFromRefs(rig);
        rig.scope.view.update();
        setViewTick((t) => t + 1);
      }
    };

    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      const { width, height } = entry.contentRect;
      if (width <= 0 || height <= 0) return;
      if (!hasFitted) {
        applyResize(width, height);
        return;
      }
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
      }
      rafId = requestAnimationFrame(() => {
        rafId = null;
        applyResize(width, height);
      });
    });
    observer.observe(container);

    return () => {
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
      }
      observer.disconnect();
    };
  }, [containerRef, fitArtboard, redrawOverlayFromRefs, rigRef]);

  const rulerViewToProject = useCallback(
    (vx: number, vy: number): Point2D | null => {
      const rig = rigRef.current;
      if (!rig) return null;
      const pt = rig.scope.view.viewToProject(new rig.scope.Point(vx, vy));
      return { x: pt.x, y: pt.y };
    },
    [rigRef]
  );

  const rulerProjectToView = useCallback(
    (px: number, py: number): Point2D | null => {
      const rig = rigRef.current;
      if (!rig) return null;
      const pt = rig.scope.view.projectToView(new rig.scope.Point(px, py));
      return { x: pt.x, y: pt.y };
    },
    [rigRef]
  );

  const getScrollMetrics = useCallback((): ViewportScrollMetrics | null => {
    const rig = rigRef.current;
    if (!rig) return null;
    const { scope } = rig;
    const zoom = scope.view.zoom || 1;
    const viewW = scope.view.viewSize.width / zoom;
    const viewH = scope.view.viewSize.height / zoom;
    if (viewW <= 0 || viewH <= 0) return null;

    const centerX = scope.view.center.x;
    const centerY = scope.view.center.y;
    const viewLeft = centerX - viewW / 2;
    const viewRight = centerX + viewW / 2;
    const viewTop = centerY - viewH / 2;
    const viewBottom = centerY + viewH / 2;

    const artboards = getSceneArtboards(sceneRef.current);
    const contentBox =
      artboards.length > 0
        ? getArtboardsCombinedBBox(artboards)
        : { x: 0, y: 0, width: 1200, height: 800 };

    const padX = Math.max(contentBox.width * 1.5, viewW * 1.0, 800);
    const padY = Math.max(contentBox.height * 1.5, viewH * 1.0, 800);

    return {
      centerX,
      centerY,
      viewW,
      viewH,
      worldMinX: Math.min(contentBox.x - padX, viewLeft),
      worldMaxX: Math.max(contentBox.x + contentBox.width + padX, viewRight),
      worldMinY: Math.min(contentBox.y - padY, viewTop),
      worldMaxY: Math.max(contentBox.y + contentBox.height + padY, viewBottom),
    };
  }, [rigRef, sceneRef]);

  const setViewCenter = useCallback(
    (x: number, y: number) => {
      flushPendingViewport();
      const rig = rigRef.current;
      if (!rig) return;
      rig.scope.view.center = new rig.scope.Point(x, y);
      setLastViewportCenter({ x, y });
      redrawOverlayFromRefs(rig);
      rig.scope.view.update();
      setViewTick((t) => t + 1);
    },
    [flushPendingViewport, redrawOverlayFromRefs, rigRef]
  );

  const getViewportCamera = useCallback(() => {
    flushPendingViewport();
    const rig = rigRef.current;
    if (!rig) return null;
    return {
      zoom: rig.scope.view.zoom,
      centerX: rig.scope.view.center.x,
      centerY: rig.scope.view.center.y,
    };
  }, [flushPendingViewport, rigRef]);

  const setViewportCamera = useCallback(
    (camera: { zoom: number; centerX: number; centerY: number }) => {
      cancelSmoothZoom();
      flushPendingViewport();
      const rig = rigRef.current;
      if (!rig) return;
      const clampedZoom = clamp(camera.zoom, MIN_ZOOM, MAX_ZOOM);
      rig.scope.view.zoom = clampedZoom;
      rig.scope.view.center = new rig.scope.Point(camera.centerX, camera.centerY);
      setLastViewportCenter({ x: camera.centerX, y: camera.centerY });
      updateArtboardBorderWidth(rig);
      redrawOverlayFromRefs(rig);
      rig.scope.view.update();
      onZoomChangeRef.current(Math.round(clampedZoom * 100));
      setViewTick((t) => t + 1);
    },
    [cancelSmoothZoom, flushPendingViewport, onZoomChangeRef, redrawOverlayFromRefs, rigRef, updateArtboardBorderWidth]
  );

  return {
    viewTick,
    fitArtboard,
    fitAllArtboards,
    focusArtboard,
    focusPoint,
    zoomToSelection,
    resetZoom100,
    zoomIn,
    zoomOut,
    zoomToWorldBox,
    zoomAtViewPoint,
    zoomByFactorAtViewPoint,
    panByViewDelta,
    flushPendingViewport,
    rulerViewToProject,
    rulerProjectToView,
    getViewportCamera,
    setViewportCamera,
    getScrollMetrics,
    setViewCenter,
  };
}
