import { findArtboardAtPoint } from '../../core/artboards';
import { updateLayers } from '../../core/commands';
import { findLayerById } from '../../core/layerTree';
import { getPrimaryColor } from '../../core/paint';
import { useEditorStore } from '../../core/store';
import type { Layer, PathLayer, Point2D, StrokeStyle, TextLayer } from '../../core/types';
import { findTopLayerAtPoint } from './selectTool';
import type { CanvasToolController, ToolContext, ToolPointerEvent } from './types';

function toHexByte(channel: number): string {
  return Math.max(0, Math.min(255, Math.round(channel)))
    .toString(16)
    .padStart(2, '0');
}

export function rgbToHex(r: number, g: number, b: number): string {
  return `#${toHexByte(r)}${toHexByte(g)}${toHexByte(b)}`;
}

export function sampleCanvasPixelHex(
  scope: paper.PaperScope,
  overlayLayer: paper.Layer | null | undefined,
  point: Point2D
): string | null {
  const canvas = scope.view.element as HTMLCanvasElement | null | undefined;
  if (!canvas) return null;

  const prevOverlayVisible = overlayLayer ? overlayLayer.visible : false;
  try {
    if (overlayLayer && prevOverlayVisible) {
      overlayLayer.visible = false;
      scope.view.update();
    }
    const viewPt = scope.view.projectToView(new scope.Point(point.x, point.y));
    const rect = canvas.getBoundingClientRect();
    const scaleX = rect.width > 0 ? canvas.width / rect.width : 1;
    const scaleY = rect.height > 0 ? canvas.height / rect.height : 1;
    const px = Math.round(viewPt.x * scaleX);
    const py = Math.round(viewPt.y * scaleY);
    if (px < 0 || py < 0 || px >= canvas.width || py >= canvas.height) {
      return null;
    }
    const ctx2d = canvas.getContext('2d');
    if (!ctx2d) return null;
    const data = ctx2d.getImageData(px, py, 1, 1).data;
    if (data[3] === 0) return null;
    return rgbToHex(data[0], data[1], data[2]);
  } catch {
    return null;
  } finally {
    if (overlayLayer && prevOverlayVisible) {
      overlayLayer.visible = true;
      scope.view.update();
    }
  }
}

export function sampleColorAtWorldPoint(
  ctx: Pick<ToolContext, 'scope' | 'sceneLayer'> & {
    overlayLayer?: paper.Layer | null;
  },
  point: Point2D,
  opts?: { preferStroke?: boolean }
): string | null {
  const state = useEditorStore.getState();
  const hitLayer = findTopLayerAtPoint(ctx as ToolContext, point, undefined, {
    includeLocked: true,
    deep: true,
  });

  let sampled: string | null = null;
  if (hitLayer && (hitLayer.type === 'path' || hitLayer.type === 'text')) {
    const preferredPaint = opts?.preferStroke
      ? hitLayer.stroke?.color ?? hitLayer.fill
      : hitLayer.fill ?? hitLayer.stroke?.color ?? null;
    if (typeof preferredPaint === 'string') {
      sampled = preferredPaint;
    } else if (preferredPaint) {
      sampled =
        sampleCanvasPixelHex(ctx.scope, ctx.overlayLayer, point) ??
        getPrimaryColor(preferredPaint);
    }
  }

  if (!sampled) {
    sampled = sampleCanvasPixelHex(ctx.scope, ctx.overlayLayer, point);
  }

  if (!sampled) {
    const ab = findArtboardAtPoint(state.scene, point);
    if (ab) {
      sampled = ab.background || '#ffffff';
    }
  }

  return sampled;
}

export function createEyedropperTool(opts?: {
  onSampled?: (hex: string, target: 'fill' | 'stroke') => void;
}): CanvasToolController {
  return {
    onMouseDown(event: ToolPointerEvent, ctx: ToolContext) {
      const state = useEditorStore.getState();
      const sampled = sampleColorAtWorldPoint(ctx, event.point, {
        preferStroke: event.altKey || event.shiftKey,
      });
      if (!sampled) return;

      const unlockedSelected = state.selectedIds
        .map((id) => findLayerById(state.scene.layers, id))
        .filter((l): l is Layer => l !== null && !l.locked);
      const targetMode: 'fill' | 'stroke' =
        event.altKey || event.shiftKey ? 'stroke' : 'fill';

      if (targetMode === 'stroke') {
        const strokeTargets = unlockedSelected.filter(
          (l): l is PathLayer | TextLayer => l.type === 'path' || l.type === 'text'
        );
        if (strokeTargets.length > 0) {
          const ids = strokeTargets.map((l) => l.id);
          updateLayers(ids, (layer) => {
            if (layer.type !== 'path' && layer.type !== 'text') return layer;
            const nextStroke: StrokeStyle = layer.stroke
              ? { ...layer.stroke, color: sampled! }
              : {
                  color: sampled!,
                  width: 2,
                  lineCap: 'round',
                  lineJoin: 'round',
                };
            return { ...layer, stroke: nextStroke };
          });
        }
        const prevStroke = state.defaultStroke;
        state.setDefaultStroke(
          prevStroke
            ? { ...prevStroke, color: sampled }
            : { color: sampled, width: 2, lineCap: 'round', lineJoin: 'round' }
        );
      } else {
        const colorableIds = unlockedSelected
          .filter((l) => l.type === 'path' || l.type === 'text')
          .map((l) => l.id);
        if (colorableIds.length > 0) {
          updateLayers(colorableIds, { fill: sampled });
        } else {
          state.setDefaultFill(sampled);
        }
      }

      opts?.onSampled?.(sampled, targetMode);
    },

    onMouseDrag() {},
    onMouseMove() {},
    onMouseUp() {},
  };
}
