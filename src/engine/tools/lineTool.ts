import { addLayer, createLayerId } from '../../core/commands';
import { getScopeWorldMatrix } from '../../core/layerTree';
import {
  applyMatrixToPoint,
  clamp,
  invertMatrix,
} from '../../core/math';
import { cloneStroke } from '../../core/paint';
import { useEditorStore } from '../../core/store';
import type { PathLayer, Point2D, StrokeStyle, SubPath } from '../../core/types';
import type { CanvasToolController, ToolContext, ToolPointerEvent } from './types';

function snapLineEnd(start: Point2D, end: Point2D, shiftKey: boolean): Point2D {
  if (!shiftKey) return end;
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const len = Math.hypot(dx, dy);
  if (len < 1e-4) return end;
  const angle = Math.atan2(dy, dx);
  const snappedAngle = Math.round(angle / (Math.PI / 4)) * (Math.PI / 4);
  return {
    x: start.x + Math.cos(snappedAngle) * len,
    y: start.y + Math.sin(snappedAngle) * len,
  };
}

function buildLineSubPath(p1Local: Point2D, p2Local: Point2D): SubPath[] {
  return [
    {
      closed: false,
      anchors: [
        {
          x: p1Local.x,
          y: p1Local.y,
          handleIn: { x: 0, y: 0 },
          handleOut: { x: 0, y: 0 },
          smooth: false,
        },
        {
          x: p2Local.x,
          y: p2Local.y,
          handleIn: { x: 0, y: 0 },
          handleOut: { x: 0, y: 0 },
          smooth: false,
        },
      ],
    },
  ];
}

function resolveLineStroke(defaultStroke: StrokeStyle | null): StrokeStyle {
  if (defaultStroke && defaultStroke.width > 0) {
    return cloneStroke(defaultStroke)!;
  }
  return {
    color: '#1c1917',
    width: 2,
    lineCap: 'round',
    lineJoin: 'round',
  };
}

export function createLineTool(): CanvasToolController {
  let isDragging = false;
  let startWorld: Point2D = { x: 0, y: 0 };
  let endWorld: Point2D = { x: 0, y: 0 };

  const reset = (ctx?: ToolContext) => {
    isDragging = false;
    if (ctx) {
      ctx.redrawOverlay({ shapeDraft: null });
      ctx.scope.view.update();
    }
  };

  return {
    onMouseDown(event: ToolPointerEvent) {
      isDragging = true;
      startWorld = event.point;
      endWorld = event.point;
    },

    onMouseDrag(event: ToolPointerEvent, ctx: ToolContext) {
      if (!isDragging) return;
      endWorld = snapLineEnd(startWorld, event.point, event.shiftKey);
      const dist = Math.hypot(endWorld.x - startWorld.x, endWorld.y - startWorld.y);
      if (dist < 2) {
        ctx.redrawOverlay({ shapeDraft: null });
        ctx.scope.view.update();
        return;
      }

      const cx = (startWorld.x + endWorld.x) / 2;
      const cy = (startWorld.y + endWorld.y) / 2;
      const stroke = resolveLineStroke(useEditorStore.getState().defaultStroke);
      ctx.redrawOverlay({
        shapeDraft: {
          x: cx,
          y: cy,
          subpaths: buildLineSubPath(
            { x: startWorld.x - cx, y: startWorld.y - cy },
            { x: endWorld.x - cx, y: endWorld.y - cy }
          ),
          fill: null,
          stroke,
        },
      });
      ctx.scope.view.update();
    },

    onMouseMove() {},

    onMouseUp(event: ToolPointerEvent, ctx: ToolContext) {
      if (!isDragging) return;
      const finalEnd = snapLineEnd(startWorld, event.point, event.shiftKey);
      const dist = Math.hypot(finalEnd.x - startWorld.x, finalEnd.y - startWorld.y);
      const p1 = startWorld;
      const p2 =
        dist >= 2
          ? finalEnd
          : { x: startWorld.x + 120, y: startWorld.y };
      reset(ctx);

      const state = useEditorStore.getState();
      const invScope = invertMatrix(
        getScopeWorldMatrix(state.scene.layers, state.editingGroupId)
      );
      const s1 = applyMatrixToPoint(invScope, p1);
      const s2 = applyMatrixToPoint(invScope, p2);
      const cx = (s1.x + s2.x) / 2;
      const cy = (s1.y + s2.y) / 2;
      const stroke = resolveLineStroke(state.defaultStroke);
      const layerCount = state.scene.layers.length + 1;

      const layer: PathLayer = {
        id: createLayerId('path'),
        name: `Линия ${clamp(layerCount, 1, 9999)}`,
        type: 'path',
        visible: true,
        locked: false,
        x: cx,
        y: cy,
        rotation: 0,
        scaleX: 1,
        scaleY: 1,
        opacity: 1,
        blendMode: 'normal',
        subpaths: buildLineSubPath(
          { x: s1.x - cx, y: s1.y - cy },
          { x: s2.x - cx, y: s2.y - cy }
        ),
        fillRule: 'nonzero',
        fill: null,
        stroke,
      };

      addLayer(layer, {
        select: true,
        parentGroupId: state.editingGroupId,
      });
    },

    cancel(ctx: ToolContext) {
      reset(ctx);
    },
  };
}
