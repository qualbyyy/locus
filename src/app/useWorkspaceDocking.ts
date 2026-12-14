import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import type { AppSettings, ToolbarOrientation, ToolbarPosition } from '../core/settings';

export interface ToolbarDragState {
  dx: number;
  dy: number;
  snapTarget: ToolbarPosition;
}

export interface PanelDragState {
  panel: 'layers' | 'inspector';
  dx: number;
  dy: number;
  targetArrangement: 'standard' | 'swapped';
}

export interface PanelResizePreviewState {
  panel: 'layers' | 'inspector';
  width: number;
}

export interface UseWorkspaceDockingOptions {
  settings: AppSettings;
  updateSettings: (patch: Partial<AppSettings>) => void;
  toolbarVisible: boolean;
  showLeftCard: boolean;
  showRightCard: boolean;
}

export const TOOLBAR_W = 48;
export const PANEL_GAP = 6;
export const EDGE_PAD = 6;
export const TOP_PAD = 6;
export const BOTTOM_PAD = 6;

export function useWorkspaceDocking({
  settings,
  updateSettings,
  toolbarVisible,
  showLeftCard,
  showRightCard,
}: UseWorkspaceDockingOptions) {
  const [toolbarDrag, setToolbarDrag] = useState<ToolbarDragState | null>(null);
  const [toolbarSkipMotion, setToolbarSkipMotion] = useState(false);
  const [viewportSize, setViewportSize] = useState(() => ({
    w: typeof window !== 'undefined' ? window.innerWidth : 1280,
    h: typeof window !== 'undefined' ? window.innerHeight : 800,
  }));
  const [panelDrag, setPanelDrag] = useState<PanelDragState | null>(null);
  const [panelResizePreview, setPanelResizePreview] =
    useState<PanelResizePreviewState | null>(null);

  const toolbarWrapRef = useRef<HTMLDivElement | null>(null);
  const toolbarMotionRafRef = useRef<number | null>(null);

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

  const arrangement = settings.panelArrangement;
  const layersSlotSide: 'left' | 'right' = arrangement === 'swapped' ? 'right' : 'left';
  const inspectorSlotSide: 'left' | 'right' = arrangement === 'swapped' ? 'left' : 'right';

  const uiScaleRatio = settings.uiScale / 100;
  const baseLayersW = Math.round(264 * uiScaleRatio);
  const baseInspectorW = Math.round(264 * uiScaleRatio);

  const layersWidth =
    panelResizePreview?.panel === 'layers'
      ? panelResizePreview.width
      : (settings.layersWidth ?? baseLayersW);
  const inspectorWidth =
    panelResizePreview?.panel === 'inspector'
      ? panelResizePreview.width
      : (settings.inspectorWidth ?? baseInspectorW);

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
    if (layersSlotSide === 'left') dockLeftInset += layersWidth + PANEL_GAP;
    else dockRightInset += layersWidth + PANEL_GAP;
  }
  if (showRightCard) {
    if (inspectorSlotSide === 'left') dockLeftInset += inspectorWidth + PANEL_GAP;
    else dockRightInset += inspectorWidth + PANEL_GAP;
  }

  return {
    toolbarWrapRef,
    toolbarDrag,
    toolbarSkipMotion,
    panelDrag,
    isFloatingToolbar,
    toolbarOrientation,
    floatingToolbarX,
    floatingToolbarY,
    toolbarPopoverSide,
    layersSlotSide,
    inspectorSlotSide,
    layersWidth,
    inspectorWidth,
    layersLeftPx,
    layersRightPx,
    inspectorLeftPx,
    inspectorRightPx,
    dockLeftInset,
    dockRightInset,
    dockBottomInset,
    handleToolbarGripPointerDown,
    handleToolbarGripDoubleClick,
    handlePanelGripPointerDown,
    handlePanelResizePointerDown,
  };
}
