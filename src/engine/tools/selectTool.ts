import { getActiveArtboard } from '../../core/artboards';
import { findArtboardAtPoint } from '../../core/artboards';
import { updateLayers } from '../../core/commands';
import {
  applyPathCornerRadius,
  canShowPathCornerHandles,
  getPathCornerRadius,
} from '../../core/cornerRadius';
import {
  findLayerById,
  getParentGroupId,
  getParentWorldMatrix,
  getScopeLayers,
} from '../../core/layerTree';
import {
  applyMatrixToPoint,
  clamp,
  computeLayerBBoxWithMatrix,
  IDENTITY_MATRIX,
  invertMatrix,
} from '../../core/math';
import { setSmartSelectionGap } from '../../core/smartSelection';
import { pauseHistory, resumeHistory, useEditorStore } from '../../core/store';
import type { BBox, CornerRadius, Layer, Scene } from '../../core/types';
import { normalizeCornerRadii } from '../geometry';
import { resolveLayerLocalBBox } from '../geometryBounds';
import {
  findTopLayerAtPoint,
  getSelectHandleHit,
  getTextPathHandleHit,
} from '../hitTest';
import {
  applyDraftToPaper,
  endDragLod,
  rebuildTextLayerItemInPlace,
  restoreDraftToPaper,
} from '../liveDraftSync';
import {
  type GradientHandleDragMode,
  normalizeCommittedGradientStops,
  tryStartGradientHandleDrag,
  updateGradientHandleDrag,
} from './select/gradientDrag';
import {
  type MarqueeDragMode,
  type MoveGuideDragMode,
  finishGuideDrag,
  finishMarqueeDrag,
  startMarqueeDrag,
  tryStartGuideDrag,
  updateGuideDrag,
  updateMarqueeDrag,
} from './select/guideAndMarqueeDrag';
import {
  type MoveDragMode,
  cancelAltDuplicateMove,
  commitAltDuplicateMove,
  startMoveDrag,
  updateMoveDrag,
} from './select/moveDrag';
import {
  type TextPathDragMode,
  type TextPathHandleDragState,
  beginTextPathHandleDrag,
  computeTextPathHandlePatch,
  tryStartCurvedTextBodyDrag,
  tryStartTextPathHandleDrag,
  updateTextPathHandleDrag,
} from './select/textPathDrag';
import {
  type TransformDragMode,
  startTransformDrag,
  updateResizeMultiDrag,
  updateResizeSingleDrag,
  updateRotateDrag,
} from './select/transformDrag';
import type { CanvasToolController, ToolContext, ToolPointerEvent } from './types';

export {
  getTextPathHandleHit,
  findTopLayerAtPoint,
  rebuildTextLayerItemInPlace,
  beginTextPathHandleDrag,
  computeTextPathHandlePatch,
};
export type { TextPathHandleDragState };

type CornerRadiusDragMode = {
  kind: 'corner-radius';
  targetKind: 'frame' | 'path';
  layerId: string;
  cornerIdx: 0 | 1 | 2 | 3;
  startPoint: { x: number; y: number };
  startRadii: [number, number, number, number];
  maxRadius: number;
  scaleFactor: number;
  lastValue: CornerRadius;
  baseScene: Scene;
  hasMoved: boolean;
};

type SmartGapDragMode = {
  kind: 'smart-gap';
  axis: 'horizontal' | 'vertical';
  orderedIds: string[];
  startGap: number;
  lastGap: number;
  baseScene: Scene;
  startPoint: { x: number; y: number };
  hasMoved: boolean;
};

type DragMode =
  | MoveDragMode
  | TransformDragMode
  | GradientHandleDragMode
  | TextPathDragMode
  | MarqueeDragMode
  | MoveGuideDragMode
  | CornerRadiusDragMode
  | SmartGapDragMode;

export function createSelectTool(): CanvasToolController {
  let drag: DragMode | null = null;
  let draftOverrides = new Map<string, Partial<Layer>>();
  let lastHoveredMaskId: string | null = null;

  const reset = (ctx?: ToolContext) => {
    drag = null;
    draftOverrides = new Map();
    lastHoveredMaskId = null;
    if (ctx) {
      endDragLod(ctx);
      ctx.redrawOverlay({
        draftOverrides: undefined,
        dragLodActive: false,
        marquee: null,
        hoveredMaskId: null,
        guides: null,
        draggingGuide: null,
      });
      ctx.scope.view.update();
    }
  };

  return {
    onMouseDown(event: ToolPointerEvent, ctx: ToolContext) {
      const state = useEditorStore.getState();
      const selectedLayers = state.selectedIds
        .map((id) => findLayerById(state.scene.layers, id))
        .filter((l): l is Layer => l !== null);
      const selectedSet = new Set(selectedLayers.map((l) => l.id));
      const unlockedSelected = selectedLayers.filter((l) => !l.locked);

      if (unlockedSelected.length === 1 && selectedLayers.length === 1) {
        const textPathDrag = tryStartTextPathHandleDrag(
          ctx,
          state.scene.layers,
          unlockedSelected[0],
          event.point
        );
        if (textPathDrag) {
          drag = textPathDrag;
          return;
        }

        const gradDrag = tryStartGradientHandleDrag(
          ctx,
          state.scene.layers,
          unlockedSelected[0],
          event.point
        );
        if (gradDrag) {
          drag = gradDrag;
          return;
        }
      }

      const hitOverlay = ctx.overlayLayer.hitTest(
        new ctx.scope.Point(event.point.x, event.point.y),
        { fill: true, stroke: true, tolerance: 5 / Math.max(0.1, ctx.scope.view.zoom) }
      );
      const hitData = hitOverlay?.item?.data as
        | {
            cornerRadiusHandle?: 0 | 1 | 2 | 3;
            layerId?: string;
            smartGapHandle?: { axis: 'horizontal' | 'vertical'; gap: number; orderedIds: string[] };
          }
        | undefined;

      if (hitData?.cornerRadiusHandle !== undefined && hitData.layerId) {
        const targetLayer = findLayerById(state.scene.layers, hitData.layerId);
        if (targetLayer && targetLayer.type === 'frame' && !targetLayer.locked) {
          const radii = normalizeCornerRadii(
            targetLayer.cornerRadius,
            targetLayer.width,
            targetLayer.height
          );
          pauseHistory();
          drag = {
            kind: 'corner-radius',
            targetKind: 'frame',
            layerId: targetLayer.id,
            cornerIdx: hitData.cornerRadiusHandle,
            startPoint: { ...event.point },
            startRadii: radii,
            maxRadius: Math.min(targetLayer.width, targetLayer.height) / 2,
            scaleFactor: 1,
            lastValue: targetLayer.cornerRadius ?? 0,
            baseScene: state.scene,
            hasMoved: false,
          };
          return;
        }
        if (
          targetLayer &&
          targetLayer.type === 'path' &&
          !targetLayer.locked &&
          canShowPathCornerHandles(targetLayer)
        ) {
          const localBox = resolveLayerLocalBBox(targetLayer, state.scene.layers, {
            effectivePath: false,
          });
          const currentR = getPathCornerRadius(targetLayer).radius;
          const maxRadius = Math.max(0, Math.min(localBox.width, localBox.height) / 2);
          const scaleFactor = Math.max(
            0.05,
            (Math.abs(targetLayer.scaleX) + Math.abs(targetLayer.scaleY)) / 2
          );
          pauseHistory();
          drag = {
            kind: 'corner-radius',
            targetKind: 'path',
            layerId: targetLayer.id,
            cornerIdx: hitData.cornerRadiusHandle,
            startPoint: { ...event.point },
            startRadii: [currentR, currentR, currentR, currentR],
            maxRadius,
            scaleFactor,
            lastValue: currentR,
            baseScene: state.scene,
            hasMoved: false,
          };
          return;
        }
      }

      if (hitData?.smartGapHandle) {
        pauseHistory();
        drag = {
          kind: 'smart-gap',
          axis: hitData.smartGapHandle.axis,
          orderedIds: hitData.smartGapHandle.orderedIds,
          startGap: hitData.smartGapHandle.gap,
          lastGap: hitData.smartGapHandle.gap,
          baseScene: state.scene,
          startPoint: { ...event.point },
          hasMoved: false,
        };
        return;
      }

      const hitHandle =
        unlockedSelected.length > 0 ? getSelectHandleHit(ctx, event.point) : null;
      if (hitHandle) {
        drag = startTransformDrag(
          hitHandle,
          event.point,
          state.scene,
          state.editingGroupId,
          selectedLayers,
          unlockedSelected
        );
        return;
      }

      let hitLayer = findTopLayerAtPoint(ctx, event.point);
      if (!hitLayer && !event.shiftKey && selectedLayers.length > 0) {
        const scopeLayers = getScopeLayers(state.scene.layers, state.editingGroupId);
        for (let i = scopeLayers.length - 1; i >= 0; i--) {
          const cand = scopeLayers[i];
          if (
            !selectedSet.has(cand.id) ||
            !cand.visible ||
            cand.locked ||
            cand.type !== 'path' ||
            cand.fill !== null
          ) {
            continue;
          }
          const parentM = getParentWorldMatrix(state.scene.layers, cand.id);
          const localPt = applyMatrixToPoint(invertMatrix(parentM), event.point);
          const box = computeLayerBBoxWithMatrix(cand, IDENTITY_MATRIX, state.scene.layers);
          if (
            localPt.x >= box.x &&
            localPt.x <= box.x + box.width &&
            localPt.y >= box.y &&
            localPt.y <= box.y + box.height
          ) {
            hitLayer = cand;
            break;
          }
        }
      }
      if (hitLayer) {
        const hitAb = findArtboardAtPoint(state.scene, event.point);
        if (hitAb && hitAb.id !== state.activeArtboardId) {
          state.setActiveArtboardId(hitAb.id);
        }

        let nextIds = state.selectedIds;
        if (event.shiftKey) {
          if (selectedSet.has(hitLayer.id)) {
            nextIds = state.selectedIds.filter((id) => id !== hitLayer.id);
          } else {
            nextIds = [...state.selectedIds, hitLayer.id];
          }
          state.setSelectedIds(nextIds);
        } else if (!selectedSet.has(hitLayer.id)) {
          nextIds = [hitLayer.id];
          state.setSelectedIds(nextIds);
        }

        const activeSet = new Set(nextIds);
        const scopeLayers = getScopeLayers(state.scene.layers, state.editingGroupId);
        const moveTargets = scopeLayers.filter(
          (l) => activeSet.has(l.id) && !l.locked
        );
        if (moveTargets.length > 0 && activeSet.has(hitLayer.id)) {
          if (
            moveTargets.length === 1 &&
            moveTargets[0].type === 'text' &&
            moveTargets[0].pathId &&
            !event.altKey
          ) {
            const curvedTextDrag = tryStartCurvedTextBodyDrag(
              state.scene.layers,
              moveTargets[0],
              event.point
            );
            if (curvedTextDrag) {
              drag = curvedTextDrag;
              return;
            }
          }

          drag = startMoveDrag(state.scene, state.editingGroupId, moveTargets);
        }
        return;
      }

      const guideDrag = tryStartGuideDrag(ctx, state.scene, event);
      if (guideDrag) {
        drag = guideDrag;
        return;
      }

      const clickedAb = findArtboardAtPoint(state.scene, event.point);
      if (clickedAb && clickedAb.id !== state.activeArtboardId) {
        state.setActiveArtboardId(clickedAb.id);
      }

      if (!event.shiftKey && state.selectedIds.length > 0) {
        state.setSelectedIds([]);
      }

      drag = startMarqueeDrag(event);
    },

    onMouseDrag(event: ToolPointerEvent, ctx: ToolContext) {
      if (!drag) return;

      if (drag.kind === 'text-path-handle') {
        const nextOverrides = updateTextPathHandleDrag(drag, event.point);
        if (!nextOverrides) return;
        draftOverrides = nextOverrides;
        applyDraftToPaper(ctx, nextOverrides);
        return;
      }

      if (drag.kind === 'gradient-handle') {
        const nextOverrides = updateGradientHandleDrag(drag, event);
        draftOverrides = nextOverrides;
        applyDraftToPaper(ctx, nextOverrides);
        return;
      }

      if (drag.kind === 'corner-radius') {
        const dx = event.point.x - drag.startPoint.x;
        const dy = event.point.y - drag.startPoint.y;
        const inwardSignX = drag.cornerIdx === 0 || drag.cornerIdx === 3 ? 1 : -1;
        const inwardSignY = drag.cornerIdx === 0 || drag.cornerIdx === 1 ? 1 : -1;
        const delta = ((dx * inwardSignX + dy * inwardSignY) * 0.5) / drag.scaleFactor;
        const nextR = Math.round(
          clamp(drag.startRadii[drag.cornerIdx] + delta, 0, drag.maxRadius)
        );
        drag.hasMoved = true;
        if (drag.targetKind === 'path') {
          drag.lastValue = nextR;
          updateLayers([drag.layerId], (current) =>
            current.type === 'path'
              ? { ...current, ...applyPathCornerRadius(current, nextR) }
              : current
          );
        } else if (event.altKey) {
          const nextTuple: [number, number, number, number] = [...drag.startRadii];
          nextTuple[drag.cornerIdx] = nextR;
          drag.lastValue = nextTuple;
          updateLayers([drag.layerId], { cornerRadius: nextTuple });
        } else {
          drag.lastValue = nextR;
          updateLayers([drag.layerId], { cornerRadius: nextR });
        }
        return;
      }

      if (drag.kind === 'smart-gap') {
        const delta =
          drag.axis === 'horizontal'
            ? event.point.x - drag.startPoint.x
            : event.point.y - drag.startPoint.y;
        drag.hasMoved = true;
        drag.lastGap = Math.max(0, Math.round(drag.startGap + delta));
        setSmartSelectionGap(drag.orderedIds, drag.axis, drag.lastGap);
        return;
      }

      if (drag.kind === 'move-guide') {
        updateGuideDrag(drag, event.point, ctx);
        return;
      }

      if (drag.kind === 'marquee') {
        updateMarqueeDrag(drag, event, ctx);
        return;
      }

      if (drag.kind === 'move') {
        const res = updateMoveDrag(drag, event, ctx);
        draftOverrides = res.nextOverrides;
        if (!res.skipApplyDraft) {
          applyDraftToPaper(ctx, res.nextOverrides, res.guides);
        }
        return;
      }

      if (drag.kind === 'rotate') {
        const nextOverrides = updateRotateDrag(drag, event);
        draftOverrides = nextOverrides;
        applyDraftToPaper(ctx, nextOverrides);
        return;
      }

      if (drag.kind === 'resize-single') {
        const nextOverrides = updateResizeSingleDrag(drag, event);
        draftOverrides = nextOverrides;
        applyDraftToPaper(ctx, nextOverrides);
        return;
      }

      if (drag.kind === 'resize-multi') {
        const nextOverrides = updateResizeMultiDrag(drag, event);
        draftOverrides = nextOverrides;
        applyDraftToPaper(ctx, nextOverrides);
      }
    },

    onMouseMove(event: ToolPointerEvent, ctx: ToolContext) {
      if (drag) return;
      const state = useEditorStore.getState();
      const hitLayer = findTopLayerAtPoint(ctx, event.point);
      let nextHoveredMaskId: string | null = null;
      if (hitLayer) {
        if (hitLayer.type === 'path' && hitLayer.isClipMask) {
          nextHoveredMaskId = hitLayer.id;
        } else if (hitLayer.clipMaskId) {
          nextHoveredMaskId = hitLayer.clipMaskId;
        }
      }

      let nextRedlineTarget: BBox | null = null;
      if (event.altKey && state.selectedIds.length > 0) {
        if (hitLayer && !state.selectedIds.includes(hitLayer.id)) {
          nextRedlineTarget = computeLayerBBoxWithMatrix(
            hitLayer,
            IDENTITY_MATRIX,
            state.scene.layers
          );
        } else {
          const ab = getActiveArtboard(state.scene, state.activeArtboardId);
          nextRedlineTarget = {
            x: ab.x,
            y: ab.y,
            width: ab.width,
            height: ab.height,
          };
        }
      }

      if (nextHoveredMaskId !== lastHoveredMaskId || event.altKey || nextRedlineTarget !== null) {
        lastHoveredMaskId = nextHoveredMaskId;
        ctx.redrawOverlay({
          hoveredMaskId: nextHoveredMaskId,
          redlineTarget: nextRedlineTarget,
        });
        ctx.scope.view.update();
      }
    },

    onMouseUp(event: ToolPointerEvent, ctx: ToolContext) {
      if (!drag) return;

      if (drag.kind === 'corner-radius') {
        const activeDrag = drag;
        resumeHistory();
        reset(ctx);
        if (activeDrag.hasMoved) {
          pauseHistory();
          useEditorStore.setState({ scene: activeDrag.baseScene, livePreview: null });
          resumeHistory();
          if (activeDrag.targetKind === 'path') {
            const radiusVal = typeof activeDrag.lastValue === 'number' ? activeDrag.lastValue : 0;
            updateLayers([activeDrag.layerId], (current) =>
              current.type === 'path'
                ? { ...current, ...applyPathCornerRadius(current, radiusVal) }
                : current
            );
          } else {
            updateLayers([activeDrag.layerId], { cornerRadius: activeDrag.lastValue });
          }
        }
        return;
      }

      if (drag.kind === 'smart-gap') {
        const activeDrag = drag;
        resumeHistory();
        reset(ctx);
        if (activeDrag.hasMoved) {
          pauseHistory();
          useEditorStore.setState({ scene: activeDrag.baseScene, livePreview: null });
          resumeHistory();
          setSmartSelectionGap(activeDrag.orderedIds, activeDrag.axis, activeDrag.lastGap);
        }
        return;
      }

      if (drag.kind === 'move-guide') {
        finishGuideDrag(drag, event.point, reset, ctx);
        return;
      }

      if (drag.kind === 'marquee') {
        finishMarqueeDrag(drag, reset, ctx);
        return;
      }

      if (drag.kind === 'move' && commitAltDuplicateMove(drag, reset, ctx)) {
        return;
      }

      const shouldCommit = drag.hasMoved && draftOverrides.size > 0;
      const committedOverrides = new Map(draftOverrides);
      const sortStopsTarget =
        drag.kind === 'gradient-handle' && drag.handleKind === 'stop'
          ? drag.target
          : null;
      reset(ctx);

      if (shouldCommit) {
        updateLayers(Array.from(committedOverrides.keys()), (layer) => {
          const patch = committedOverrides.get(layer.id);
          if (!patch) return layer;
          const next = { ...layer, ...patch } as Layer;
          return normalizeCommittedGradientStops(next, sortStopsTarget);
        });
      }
    },

    onDoubleClick(event: ToolPointerEvent, ctx: ToolContext) {
      const state = useEditorStore.getState();
      const hitLayer = findTopLayerAtPoint(ctx, event.point);

      if (!hitLayer) {
        if (state.editingGroupId !== null) {
          const parentGroupId = getParentGroupId(
            state.scene.layers,
            state.editingGroupId
          );
          state.setEditingGroupId(parentGroupId);
          state.setSelectedIds([]);
        }
        return;
      }

      if (hitLayer.type === 'group') {
        state.setEditingGroupId(hitLayer.id);
        const childHit = findTopLayerAtPoint(ctx, event.point);
        state.setSelectedIds(childHit ? [childHit.id] : []);
        return;
      }

      if (hitLayer.type === 'text') {
        state.setSelectedIds([hitLayer.id]);
        ctx.startTextEditing(hitLayer.id, true);
        return;
      }

      if (hitLayer.type === 'path') {
        state.setSelectedIds([hitLayer.id]);
        state.setActiveTool('node');
      }
    },

    cancel(ctx: ToolContext) {
      if (drag?.kind === 'corner-radius' || drag?.kind === 'smart-gap') {
        const baseScene = drag.baseScene;
        useEditorStore.setState({ scene: baseScene, livePreview: null });
        resumeHistory();
        reset(ctx);
        return;
      }
      if (drag?.kind === 'move' && cancelAltDuplicateMove(drag)) {
        reset(ctx);
        return;
      }
      restoreDraftToPaper(ctx, draftOverrides);
      reset(ctx);
    },
  };
}
