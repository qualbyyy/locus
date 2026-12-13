import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import type { ViewportScrollMetrics } from '../engine/canvas/useCanvasViewport';
import { RULER_SIZE } from './CanvasRulers';

interface CanvasScrollbarsProps {
  showRulers: boolean;
  viewTick: number;
  getScrollMetrics: () => ViewportScrollMetrics | null;
  onScrollToCenter: (x: number, y: number) => void;
}

interface AxisLayout {
  thumbSize: number;
  thumbOffset: number;
  trackSize: number;
  scrollableWorld: number;
  worldMin: number;
  viewSpan: number;
}

const MIN_THUMB_PX = 28;

function clamp(val: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, val));
}

function computeAxisLayout(
  trackSize: number,
  worldMin: number,
  worldMax: number,
  viewSpan: number,
  center: number
): AxisLayout | null {
  if (trackSize <= 0 || viewSpan <= 0) return null;
  const totalWorld = Math.max(viewSpan + 1, worldMax - worldMin);
  const ratio = clamp(viewSpan / totalWorld, 0.08, 0.9);
  const thumbSize = Math.min(trackSize - 8, Math.max(MIN_THUMB_PX, trackSize * ratio));
  const maxOffset = Math.max(1, trackSize - thumbSize);
  const scrollableWorld = Math.max(1, totalWorld - viewSpan);
  const viewStart = center - viewSpan / 2;
  const posRatio = clamp((viewStart - worldMin) / scrollableWorld, 0, 1);
  return {
    thumbSize,
    thumbOffset: posRatio * maxOffset,
    trackSize,
    scrollableWorld,
    worldMin,
    viewSpan,
  };
}

export function CanvasScrollbars({
  showRulers,
  viewTick,
  getScrollMetrics,
  onScrollToCenter,
}: CanvasScrollbarsProps) {
  const hTrackRef = useRef<HTMLDivElement | null>(null);
  const vTrackRef = useRef<HTMLDivElement | null>(null);

  const [trackSizes, setTrackSizes] = useState({ h: 0, v: 0 });
  const [draggingAxis, setDraggingAxis] = useState<'x' | 'y' | null>(null);
  const [hoveredAxis, setHoveredAxis] = useState<'x' | 'y' | null>(null);

  const dragStateRef = useRef<{
    axis: 'x' | 'y';
    startClientPos: number;
    startCenterX: number;
    startCenterY: number;
    scrollableWorld: number;
    maxOffset: number;
  } | null>(null);

  useEffect(() => {
    const hEl = hTrackRef.current;
    const vEl = vTrackRef.current;
    if (!hEl && !vEl) return;

    const updateSizes = () => {
      setTrackSizes({
        h: hEl ? hEl.clientWidth : 0,
        v: vEl ? vEl.clientHeight : 0,
      });
    };
    updateSizes();

    const observer = new ResizeObserver(updateSizes);
    if (hEl) observer.observe(hEl);
    if (vEl) observer.observe(vEl);
    return () => observer.disconnect();
  }, [showRulers]);

  const [layouts, setLayouts] = useState<{
    x: AxisLayout | null;
    y: AxisLayout | null;
  }>({ x: null, y: null });

  useLayoutEffect(() => {
    const metrics = getScrollMetrics();
    if (!metrics) {
      setLayouts({ x: null, y: null });
      return;
    }
    setLayouts({
      x: computeAxisLayout(
        trackSizes.h,
        metrics.worldMinX,
        metrics.worldMaxX,
        metrics.viewW,
        metrics.centerX
      ),
      y: computeAxisLayout(
        trackSizes.v,
        metrics.worldMinY,
        metrics.worldMaxY,
        metrics.viewH,
        metrics.centerY
      ),
    });
  }, [getScrollMetrics, trackSizes.h, trackSizes.v, viewTick]);

  const startDrag = useCallback(
    (axis: 'x' | 'y', e: ReactPointerEvent<HTMLDivElement>) => {
      e.preventDefault();
      e.stopPropagation();

      const metrics = getScrollMetrics();
      const trackEl = axis === 'x' ? hTrackRef.current : vTrackRef.current;
      const layout = axis === 'x' ? layouts.x : layouts.y;
      if (!metrics || !trackEl || !layout) return;

      const rect = trackEl.getBoundingClientRect();
      const localPos = axis === 'x' ? e.clientX - rect.left : e.clientY - rect.top;
      const maxOffset = Math.max(1, layout.trackSize - layout.thumbSize);

      let nextCenterX = metrics.centerX;
      let nextCenterY = metrics.centerY;

      // Clicking on track outside thumb jumps viewport to that position before dragging
      const inThumb =
        localPos >= layout.thumbOffset &&
        localPos <= layout.thumbOffset + layout.thumbSize;
      if (!inThumb) {
        const targetOffset = clamp(localPos - layout.thumbSize / 2, 0, maxOffset);
        const ratio = targetOffset / maxOffset;
        const targetStart = layout.worldMin + ratio * layout.scrollableWorld;
        const targetCenter = targetStart + layout.viewSpan / 2;
        if (axis === 'x') {
          nextCenterX = targetCenter;
        } else {
          nextCenterY = targetCenter;
        }
        onScrollToCenter(nextCenterX, nextCenterY);
      }

      dragStateRef.current = {
        axis,
        startClientPos: axis === 'x' ? e.clientX : e.clientY,
        startCenterX: nextCenterX,
        startCenterY: nextCenterY,
        scrollableWorld: layout.scrollableWorld,
        maxOffset,
      };
      setDraggingAxis(axis);
      e.currentTarget.setPointerCapture(e.pointerId);
    },
    [getScrollMetrics, layouts.x, layouts.y, onScrollToCenter]
  );

  const handlePointerMove = useCallback(
    (e: ReactPointerEvent<HTMLDivElement>) => {
      const drag = dragStateRef.current;
      if (!drag) return;
      e.stopPropagation();
      const clientPos = drag.axis === 'x' ? e.clientX : e.clientY;
      const deltaPx = clientPos - drag.startClientPos;
      const deltaWorld = (deltaPx / drag.maxOffset) * drag.scrollableWorld;

      if (drag.axis === 'x') {
        onScrollToCenter(drag.startCenterX + deltaWorld, drag.startCenterY);
      } else {
        onScrollToCenter(drag.startCenterX, drag.startCenterY + deltaWorld);
      }
    },
    [onScrollToCenter]
  );

  const endDrag = useCallback((e: ReactPointerEvent<HTMLDivElement>) => {
    if (!dragStateRef.current) return;
    e.stopPropagation();
    dragStateRef.current = null;
    setDraggingAxis(null);
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  }, []);

  const edgeStart = showRulers ? RULER_SIZE + 6 : 8;
  const hActive = draggingAxis === 'x' || hoveredAxis === 'x';
  const vActive = draggingAxis === 'y' || hoveredAxis === 'y';

  return (
    <>
      {/* Horizontal scrollbar */}
      <div
        ref={hTrackRef}
        role="scrollbar"
        aria-orientation="horizontal"
        aria-label="Горизонтальная прокрутка холста"
        onPointerDown={(e) => startDrag('x', e)}
        onPointerMove={handlePointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onPointerEnter={() => setHoveredAxis('x')}
        onPointerLeave={() => setHoveredAxis((prev) => (prev === 'x' ? null : prev))}
        style={{ left: edgeStart, right: 16 }}
        className="absolute bottom-1 z-10 flex h-2.5 cursor-pointer items-center select-none touch-none"
      >
        <div
          className={`relative w-full rounded-full transition-all duration-150 ${
            hActive ? 'h-1.5 bg-paper-ink/[0.06]' : 'h-1 bg-transparent'
          }`}
        >
          {layouts.x && (
            <div
              style={{
                width: layouts.x.thumbSize,
                transform: `translate3d(${layouts.x.thumbOffset}px, 0, 0)`,
              }}
              className={`h-full rounded-full transition-colors duration-150 ${
                draggingAxis === 'x'
                  ? 'bg-paper-ink/50'
                  : hActive
                    ? 'bg-paper-ink/35'
                    : 'bg-paper-ink/20'
              }`}
            />
          )}
        </div>
      </div>

      {/* Vertical scrollbar */}
      <div
        ref={vTrackRef}
        role="scrollbar"
        aria-orientation="vertical"
        aria-label="Вертикальная прокрутка холста"
        onPointerDown={(e) => startDrag('y', e)}
        onPointerMove={handlePointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onPointerEnter={() => setHoveredAxis('y')}
        onPointerLeave={() => setHoveredAxis((prev) => (prev === 'y' ? null : prev))}
        style={{ top: edgeStart, bottom: 16 }}
        className="absolute right-1 z-10 flex w-2.5 cursor-pointer justify-center select-none touch-none"
      >
        <div
          className={`relative h-full rounded-full transition-all duration-150 ${
            vActive ? 'w-1.5 bg-paper-ink/[0.06]' : 'w-1 bg-transparent'
          }`}
        >
          {layouts.y && (
            <div
              style={{
                height: layouts.y.thumbSize,
                transform: `translate3d(0, ${layouts.y.thumbOffset}px, 0)`,
              }}
              className={`w-full rounded-full transition-colors duration-150 ${
                draggingAxis === 'y'
                  ? 'bg-paper-ink/50'
                  : vActive
                    ? 'bg-paper-ink/35'
                    : 'bg-paper-ink/20'
              }`}
            />
          )}
        </div>
      </div>
    </>
  );
}
