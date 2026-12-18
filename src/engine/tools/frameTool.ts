import { createFrameLayer, updateLayers } from '../../core/commands';
import { getScopeWorldMatrix } from '../../core/layerTree';
import {
  applyMatrixToPoint,
  applyMatrixToVector,
  decomposeMatrix,
  invertMatrix,
} from '../../core/math';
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
      const localRotation = decomposeMatrix(scopeInv).rotation;
      const localSize = (worldWidth: number, worldHeight: number) => {
        const vx = applyMatrixToVector(scopeInv, { x: worldWidth, y: 0 });
        const vy = applyMatrixToVector(scopeInv, { x: 0, y: worldHeight });
        return {
          width: Math.max(8, Math.round(Math.hypot(vx.x, vx.y))),
          height: Math.max(8, Math.round(Math.hypot(vy.x, vy.y))),
        };
      };

      let created;
      if (box.width < 6 && box.height < 6) {
        const local = applyMatrixToPoint(scopeInv, event.point);
        const size = localSize(320, 240);
        created = createFrameLayer({
          x: local.x,
          y: local.y,
          width: size.width,
          height: size.height,
        });
      } else {
        const local = applyMatrixToPoint(scopeInv, { x: box.cx, y: box.cy });
        const size = localSize(box.width, box.height);
        created = createFrameLayer({
          x: local.x,
          y: local.y,
          width: size.width,
          height: size.height,
        });
      }
      if (Math.abs(localRotation) > 1e-4) {
        updateLayers([created.id], { rotation: localRotation });
      }

      state.setActiveTool('select');
      reset(ctx);
    },

    cancel(ctx: ToolContext) {
      reset(ctx);
    },
  };
}
