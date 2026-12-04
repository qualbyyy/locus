import { createFrameLayer } from '../../core/commands';
import { getScopeWorldMatrix } from '../../core/layerTree';
import { applyMatrixToPoint, invertMatrix } from '../../core/math';
import { useEditorStore } from '../../core/store';
import { buildRoundedRectSubPath } from '../geometry';
import type { CanvasToolController, ToolContext, ToolPointerEvent } from './types';

interface FrameBox {
  cx: number;
  cy: number;
  width: number;
  height: number;
}

function computeFrameDragBox(event: ToolPointerEvent): FrameBox {
  let dx = event.point.x - event.startPoint.x;
  let dy = event.point.y - event.startPoint.y;

  if (event.shiftKey) {
    const size = Math.max(Math.abs(dx), Math.abs(dy));
    dx = (dx >= 0 ? 1 : -1) * size;
    dy = (dy >= 0 ? 1 : -1) * size;
  }

  return {
    cx: event.startPoint.x + dx / 2,
    cy: event.startPoint.y + dy / 2,
    width: Math.abs(dx),
    height: Math.abs(dy),
  };
}

export function createFrameTool(): CanvasToolController {
  let isDragging = false;
  let lastBox: FrameBox | null = null;

  const reset = (ctx?: ToolContext) => {
    isDragging = false;
    lastBox = null;
    if (ctx) {
      ctx.redrawOverlay({ shapeDraft: null });
      ctx.scope.view.update();
    }
  };

  return {
    onMouseDown() {
      isDragging = true;
      lastBox = null;
    },

    onMouseDrag(event: ToolPointerEvent, ctx: ToolContext) {
      if (!isDragging) return;
      const box = computeFrameDragBox(event);
      lastBox = box;
      if (box.width < 2 || box.height < 2) {
        ctx.redrawOverlay({ shapeDraft: null });
        ctx.scope.view.update();
        return;
      }
      ctx.redrawOverlay({
        shapeDraft: {
          x: box.cx,
          y: box.cy,
          subpaths: [buildRoundedRectSubPath(box.width, box.height, 0)],
          fill: 'rgba(0, 112, 231, 0.08)',
          stroke: { color: '#0070e7', width: 1.5, lineCap: 'round', lineJoin: 'round' },
        },
      });
      ctx.scope.view.update();
    },

    onMouseMove() {},

    onMouseUp(event: ToolPointerEvent, ctx: ToolContext) {
      if (!isDragging) return;
      const box = lastBox ?? computeFrameDragBox(event);
      const state = useEditorStore.getState();
      const scopeInv = invertMatrix(
        getScopeWorldMatrix(state.scene.layers, state.editingGroupId)
      );

      if (box.width < 6 && box.height < 6) {
        const local = applyMatrixToPoint(scopeInv, event.point);
        createFrameLayer({
          x: local.x,
          y: local.y,
          width: 320,
          height: 240,
        });
      } else {
        const local = applyMatrixToPoint(scopeInv, { x: box.cx, y: box.cy });
        createFrameLayer({
          x: local.x,
          y: local.y,
          width: Math.max(8, Math.round(box.width)),
          height: Math.max(8, Math.round(box.height)),
        });
      }

      state.setActiveTool('select');
      reset(ctx);
    },

    cancel(ctx: ToolContext) {
      reset(ctx);
    },
  };
}
