import { findArtboardAtPoint, getActiveArtboard, getSceneArtboards } from '../../core/artboards';
import {
  commitImageCrop,
  startImageCrop,
  updateImageCropLive,
  updateLayers,
} from '../../core/commands';
import {
  applyPathCornerRadius,
  canShowPathCornerHandles,
  getPathCornerRadius,
} from '../../core/cornerRadius';
import {
  findLayerById,
  getLayerWorldMatrix,
  getParentGroupId,
  getParentWorldMatrix,
  getScopeLayers,
} from '../../core/layerTree';
import {
  applyMatrixToPoint,
  applyMatrixToVector,
  clamp,
  computeLayerBBoxWithMatrix,
  getLayerMatrix,
  IDENTITY_MATRIX,
  invertMatrix,
  multiplyMatrices,
  type Matrix2D,
} from '../../core/math';
import { setSmartSelectionGap } from '../../core/smartSelection';
import { pauseHistory, resumeHistory, useEditorStore } from '../../core/store';
import type { BBox, CornerRadius, ImageCrop, Layer, Scene, SubPath } from '../../core/types';
import { normalizeCornerRadii } from '../geometry';
import { resolveLayerLocalBBox, resolveLayerWorldBBox } from '../geometryBounds';
import {
  findTopLayerAtPoint,
  getLineEndpointHit,
  getSelectHandleHit,
  getTextPathHandleHit,
} from '../hitTest';
import {
  FULL_IMAGE_CROP,
  computeCropDragUpdate,
  hitTestCropOverlay,
  type CropHandleId,
} from '../overlay/cropOverlay';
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
  invWorldM: Matrix2D;
  lastValue: CornerRadius;
  baseScene: Scene;
  hasMoved: boolean;
};

type SmartGapDragMode = {
  kind: 'smart-gap';
  axis: 'horizontal' | 'vertical';
  orderedIds: string[];
  invScopeM: Matrix2D;
  startGap: number;
  lastGap: number;
  baseScene: Scene;
  startPoint: { x: number; y: number };
  hasMoved: boolean;
};

type CropDragMode = {
  kind: 'crop';
  layerId: string;
  handle: CropHandleId | 'inside';
  startPointLocal: { x: number; y: number };
  startCrop: ImageCrop;
  invWorldM: Matrix2D;
  layerWidth: number;
  layerHeight: number;
  hasMoved: boolean;
};

type LineEndpointDragMode = {
  kind: 'line-endpoint';
  layerId: string;
  anchorIndex: number;
  invWorldM: Matrix2D;
  baseX: number;
  baseY: number;
  baseSubpaths: SubPath[];
  lastSubpaths: SubPath[];
  baseScene: Scene;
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
  | SmartGapDragMode
  | CropDragMode
  | LineEndpointDragMode;

export function createSelectTool(): CanvasToolController {
  let drag: DragMode | null = null;
  let draftOverrides = new Map<string, Partial<Layer>>();
  let lastHoveredLayerId: string | null = null;
  let lastHoveredMaskId: string | null = null;
  let lastRedlineTarget: BBox | null = null;
  let suppressCropEnterUntil = 0;
  let pendingNarrowSelectId: string | null = null;
  let pendingDeepSelect: { id: string; parentGroupId: string | null } | null = null;

  const reset = (ctx?: ToolContext) => {
    drag = null;
    draftOverrides = new Map();
    lastHoveredLayerId = null;
    lastHoveredMaskId = null;
    lastRedlineTarget = null;
    pendingNarrowSelectId = null;
    pendingDeepSelect = null;
    if (ctx) {
      endDragLod(ctx);
      ctx.redrawOverlay({
        draftOverrides: undefined,
        dragLodActive: false,
        marquee: null,
        hoveredLayerId: null,
        hoveredMaskId: null,
        redlineTarget: null,
        guides: null,
        draggingGuide: null,
      });
      ctx.scope.view.update();
    }
  };

  const cancelActiveDrag = (ctx: ToolContext) => {
    const activeDrag = drag;
    if (!activeDrag) return;
    if (activeDrag.kind === 'move' && cancelAltDuplicateMove(activeDrag)) {
      // state restored inside cancelAltDuplicateMove
    } else if (
      activeDrag.kind === 'corner-radius' ||
      activeDrag.kind === 'smart-gap' ||
      activeDrag.kind === 'line-endpoint'
    ) {
      useEditorStore.setState({ scene: activeDrag.baseScene, livePreview: null });
      resumeHistory();
    } else if (activeDrag.kind === 'crop') {
      if (useEditorStore.getState().croppingImageId === activeDrag.layerId) {
        updateImageCropLive(activeDrag.layerId, activeDrag.startCrop);
      }
    } else {
      restoreDraftToPaper(ctx, draftOverrides);
    }
    reset(ctx);
  };

  return {
    onMouseDown(event: ToolPointerEvent, ctx: ToolContext) {
      const state = useEditorStore.getState();

      if (state.croppingImageId) {
        const cropLayer = findLayerById(state.scene.layers, state.croppingImageId);
        if (cropLayer && cropLayer.type === 'image' && !cropLayer.locked && cropLayer.visible) {
          const parentM = getParentWorldMatrix(state.scene.layers, cropLayer.id);
          const worldM = multiplyMatrices(parentM, getLayerMatrix(cropLayer));
          const hit = hitTestCropOverlay(event.point, cropLayer, worldM, ctx.scope.view.zoom);
          if (hit) {
            const invWorldM = invertMatrix(worldM);
            drag = {
              kind: 'crop',
              layerId: cropLayer.id,
              handle: hit,
              startPointLocal: applyMatrixToPoint(invWorldM, event.point),
              startCrop: cropLayer.crop ? { ...cropLayer.crop } : { ...FULL_IMAGE_CROP },
              invWorldM,
              layerWidth: cropLayer.width,
              layerHeight: cropLayer.height,
              hasMoved: false,
            };
            return;
          }
        }
        // Do not accidentally commit crop on clicking outside; use Enter, double-click inside, or «Готово».
        return;
      }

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
            invWorldM: invertMatrix(getLayerWorldMatrix(state.scene.layers, targetLayer.id)),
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
          pauseHistory();
          drag = {
            kind: 'corner-radius',
            targetKind: 'path',
            layerId: targetLayer.id,
            cornerIdx: hitData.cornerRadiusHandle,
            startPoint: { ...event.point },
            startRadii: [currentR, currentR, currentR, currentR],
            maxRadius,
            invWorldM: invertMatrix(getLayerWorldMatrix(state.scene.layers, targetLayer.id)),
            lastValue: currentR,
            baseScene: state.scene,
            hasMoved: false,
          };
          return;
        }
      }

      if (hitData?.smartGapHandle) {
        const firstId = hitData.smartGapHandle.orderedIds[0];
        const scopeM = firstId
          ? getParentWorldMatrix(state.scene.layers, firstId)
          : IDENTITY_MATRIX;
        pauseHistory();
        drag = {
          kind: 'smart-gap',
          axis: hitData.smartGapHandle.axis,
          orderedIds: hitData.smartGapHandle.orderedIds,
          invScopeM: invertMatrix(scopeM),
          startGap: hitData.smartGapHandle.gap,
          lastGap: hitData.smartGapHandle.gap,
          baseScene: state.scene,
          startPoint: { ...event.point },
          hasMoved: false,
        };
        return;
      }

      const linePtHit =
        unlockedSelected.length === 1 ? getLineEndpointHit(ctx, event.point) : null;
      if (linePtHit) {
        const target = unlockedSelected.find((l) => l.id === linePtHit.layerId);
        if (target && target.type === 'path' && target.subpaths[0]) {
          const worldM = getLayerWorldMatrix(state.scene.layers, target.id);
          const cloned = target.subpaths.map((sp) => ({
            ...sp,
            anchors: sp.anchors.map((a) => ({
              ...a,
              handleIn: { ...a.handleIn },
              handleOut: { ...a.handleOut },
            })),
          }));
          pauseHistory();
          drag = {
            kind: 'line-endpoint',
            layerId: target.id,
            anchorIndex: linePtHit.anchorIndex,
            invWorldM: invertMatrix(worldM),
            baseX: target.x,
            baseY: target.y,
            baseSubpaths: cloned,
            lastSubpaths: cloned,
            baseScene: state.scene,
            hasMoved: false,
          };
          return;
        }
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

      const deepSelect = event.metaKey || event.ctrlKey;
      let hitLayer = findTopLayerAtPoint(
        ctx,
        event.point,
        undefined,
        deepSelect ? { deep: true } : undefined
      );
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
        let nextEditingGroupId = state.editingGroupId;
        if (deepSelect && !event.shiftKey && !selectedSet.has(hitLayer.id)) {
          // Ctrl/Cmd + click deep-selects on mouseup; Ctrl/Cmd + drag over an
          // unselected background starts a marquee box instead of moving it.
          pendingDeepSelect = {
            id: hitLayer.id,
            parentGroupId: getParentGroupId(state.scene.layers, hitLayer.id),
          };
          pendingNarrowSelectId = null;
          drag = startMarqueeDrag(event);
          return;
        } else if (deepSelect && !event.shiftKey) {
          nextEditingGroupId = getParentGroupId(state.scene.layers, hitLayer.id);
          if (nextEditingGroupId !== state.editingGroupId) {
            state.setEditingGroupId(nextEditingGroupId);
          }
          nextIds = [hitLayer.id];
          state.setSelectedIds(nextIds);
          pendingNarrowSelectId = null;
        } else if (event.shiftKey) {
          if (selectedSet.has(hitLayer.id)) {
            nextIds = state.selectedIds.filter((id) => id !== hitLayer.id);
          } else {
            nextIds = [...state.selectedIds, hitLayer.id];
          }
          state.setSelectedIds(nextIds);
          pendingNarrowSelectId = null;
        } else if (!selectedSet.has(hitLayer.id)) {
          nextIds = [hitLayer.id];
          state.setSelectedIds(nextIds);
          pendingNarrowSelectId = null;
        } else if (state.selectedIds.length > 1) {
          // Clicking an already-selected member of a multi-selection narrows
          // on mouseup if the user does not drag.
          pendingNarrowSelectId = hitLayer.id;
        } else {
          pendingNarrowSelectId = null;
        }

        const activeSet = new Set(nextIds);
        const scopeLayers = getScopeLayers(state.scene.layers, nextEditingGroupId);
        let moveTargets = scopeLayers.filter(
          (l) => activeSet.has(l.id) && !l.locked
        );
        if (moveTargets.length === 0 && activeSet.has(hitLayer.id) && !hitLayer.locked) {
          moveTargets = [hitLayer];
        }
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

          drag = startMoveDrag(state.scene, nextEditingGroupId, moveTargets);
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

      if (drag.kind === 'crop') {
        const st = useEditorStore.getState();
        if (st.croppingImageId !== drag.layerId) {
          reset(ctx);
          return;
        }
        const curLocal = applyMatrixToPoint(drag.invWorldM, event.point);
        const deltaLocal = {
          x: curLocal.x - drag.startPointLocal.x,
          y: curLocal.y - drag.startPointLocal.y,
        };
        const lockedRatio =
          st.cropAspectRatio ??
          (event.shiftKey
            ? (drag.startCrop.width * drag.layerWidth) /
              Math.max(1e-4, drag.startCrop.height * drag.layerHeight)
            : null);
        const nextCrop = computeCropDragUpdate(
          drag.startCrop,
          drag.handle,
          deltaLocal,
          drag.layerWidth,
          drag.layerHeight,
          lockedRatio
        );
        drag.hasMoved = true;
        updateImageCropLive(drag.layerId, nextCrop);
        return;
      }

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
        const localDelta = applyMatrixToVector(drag.invWorldM, {
          x: event.point.x - drag.startPoint.x,
          y: event.point.y - drag.startPoint.y,
        });
        const inwardSignX = drag.cornerIdx === 0 || drag.cornerIdx === 3 ? 1 : -1;
        const inwardSignY = drag.cornerIdx === 0 || drag.cornerIdx === 1 ? 1 : -1;
        const delta = (localDelta.x * inwardSignX + localDelta.y * inwardSignY) * 0.5;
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
        const localDelta = applyMatrixToVector(drag.invScopeM, {
          x: event.point.x - drag.startPoint.x,
          y: event.point.y - drag.startPoint.y,
        });
        const delta = drag.axis === 'horizontal' ? localDelta.x : localDelta.y;
        drag.hasMoved = true;
        drag.lastGap = Math.max(0, Math.round(drag.startGap + delta));
        setSmartSelectionGap(drag.orderedIds, drag.axis, drag.lastGap);
        return;
      }

      if (drag.kind === 'line-endpoint') {
        let localPt = applyMatrixToPoint(drag.invWorldM, event.point);
        const anchors = drag.baseSubpaths[0]?.anchors ?? [];
        if (event.shiftKey && anchors.length >= 2) {
          const refIdx = drag.anchorIndex > 0 ? drag.anchorIndex - 1 : 1;
          const refPt = anchors[refIdx];
          if (refPt) {
            const dx = localPt.x - refPt.x;
            const dy = localPt.y - refPt.y;
            const len = Math.hypot(dx, dy);
            if (len > 1e-4) {
              const angle = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4);
              localPt = {
                x: refPt.x + Math.cos(angle) * len,
                y: refPt.y + Math.sin(angle) * len,
              };
            }
          }
        }
        const activeAnchorIndex = drag.anchorIndex;
        const nextSubpaths = drag.baseSubpaths.map((sp, spIdx) =>
          spIdx === 0
            ? {
                ...sp,
                anchors: sp.anchors.map((a, aIdx) =>
                  aIdx === activeAnchorIndex ? { ...a, x: localPt.x, y: localPt.y } : a
                ),
              }
            : sp
        );
        drag.lastSubpaths = nextSubpaths;
        drag.hasMoved = true;
        const baseX = drag.baseX;
        const baseY = drag.baseY;
        updateLayers([drag.layerId], (current) =>
          current.type === 'path'
            ? { ...current, x: baseX, y: baseY, subpaths: nextSubpaths }
            : current
        );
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
      const deepHover = event.metaKey || event.ctrlKey;
      const hitLayer = findTopLayerAtPoint(
        ctx,
        event.point,
        undefined,
        deepHover ? { deep: true } : undefined
      );
      const nextHoveredLayerId =
        hitLayer && !state.selectedIds.includes(hitLayer.id) ? hitLayer.id : null;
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
          nextRedlineTarget = resolveLayerWorldBBox(
            hitLayer,
            getParentWorldMatrix(state.scene.layers, hitLayer.id),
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

      const redlineChanged =
        (nextRedlineTarget === null) !== (lastRedlineTarget === null) ||
        (nextRedlineTarget !== null &&
          lastRedlineTarget !== null &&
          (nextRedlineTarget.x !== lastRedlineTarget.x ||
            nextRedlineTarget.y !== lastRedlineTarget.y ||
            nextRedlineTarget.width !== lastRedlineTarget.width ||
            nextRedlineTarget.height !== lastRedlineTarget.height));

      if (
        nextHoveredLayerId !== lastHoveredLayerId ||
        nextHoveredMaskId !== lastHoveredMaskId ||
        redlineChanged
      ) {
        lastHoveredLayerId = nextHoveredLayerId;
        lastHoveredMaskId = nextHoveredMaskId;
        lastRedlineTarget = nextRedlineTarget;
        ctx.redrawOverlay({
          hoveredLayerId: nextHoveredLayerId,
          hoveredMaskId: nextHoveredMaskId,
          redlineTarget: nextRedlineTarget,
        });
        ctx.scope.view.update();
      }
    },

    onMouseUp(event: ToolPointerEvent, ctx: ToolContext) {
      if (!drag) return;

      if (drag.kind === 'crop') {
        reset(ctx);
        return;
      }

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

      if (drag.kind === 'line-endpoint') {
        const activeDrag = drag;
        resumeHistory();
        reset(ctx);
        if (activeDrag.hasMoved) {
          pauseHistory();
          useEditorStore.setState({ scene: activeDrag.baseScene, livePreview: null });
          resumeHistory();
          updateLayers([activeDrag.layerId], { subpaths: activeDrag.lastSubpaths });
        }
        return;
      }

      if (drag.kind === 'move-guide') {
        finishGuideDrag(drag, event.point, reset, ctx);
        return;
      }

      if (drag.kind === 'marquee') {
        const deep = pendingDeepSelect;
        const rect = drag.rect;
        const clickTolWorld = 3 / Math.max(0.05, ctx.scope.view.zoom);
        if (deep && rect.width <= clickTolWorld && rect.height <= clickTolWorld) {
          reset(ctx);
          const st = useEditorStore.getState();
          if (deep.parentGroupId !== st.editingGroupId) {
            st.setEditingGroupId(deep.parentGroupId);
          }
          st.setSelectedIds([deep.id]);
          return;
        }
        finishMarqueeDrag(drag, reset, ctx);
        return;
      }

      if (drag.kind === 'move' && commitAltDuplicateMove(drag, reset, ctx)) {
        return;
      }

      const narrowId = !drag.hasMoved ? pendingNarrowSelectId : null;
      const shouldCommit = drag.hasMoved && draftOverrides.size > 0;
      const committedOverrides = new Map(draftOverrides);
      const sortStopsTarget =
        drag.kind === 'gradient-handle' && drag.handleKind === 'stop'
          ? drag.target
          : null;
      reset(ctx);

      if (narrowId) {
        useEditorStore.getState().setSelectedIds([narrowId]);
      } else if (shouldCommit) {
        updateLayers(Array.from(committedOverrides.keys()), (layer) => {
          const patch = committedOverrides.get(layer.id);
          if (!patch) return layer;
          const next = { ...layer, ...patch } as Layer;
          return normalizeCommittedGradientStops(next, sortStopsTarget);
        });
      }
    },

    onDoubleClick(event: ToolPointerEvent, ctx: ToolContext) {
      if (event.metaKey || event.ctrlKey) return;
      const state = useEditorStore.getState();
      if (state.croppingImageId) {
        commitImageCrop();
        return;
      }
      const selected = state.selectedIds.length === 1
        ? findLayerById(state.scene.layers, state.selectedIds[0]) : null;
      if (selected?.type === 'text' && !selected.locked && !selected.pathId && selected.boxWidth &&
          getSelectHandleHit(ctx, event.point) === 's') {
        if (selected.boxHeight) updateLayers([selected.id], { boxHeight: undefined });
        return;
      }
      const hitLayer = findTopLayerAtPoint(ctx, event.point);

      if (!hitLayer) {
        if (state.editingGroupId !== null) {
          const parentGroupId = getParentGroupId(
            state.scene.layers,
            state.editingGroupId
          );
          state.setEditingGroupId(parentGroupId);
          state.setSelectedIds([]);
          return;
        }
        const zoom = Math.max(0.05, ctx.scope.view.zoom);
        const labelStripH = 28 / zoom;
        const hitAb =
          findArtboardAtPoint(state.scene, event.point) ??
          getSceneArtboards(state.scene).find(
            (ab) =>
              event.point.x >= ab.x &&
              event.point.x <= ab.x + ab.width &&
              event.point.y >= ab.y - labelStripH &&
              event.point.y <= ab.y
          );
        if (hitAb) {
          state.setActiveArtboardId(hitAb.id);
          state.requestCameraFocus('focus-artboard', hitAb.id);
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

      if (hitLayer.type === 'image' && !hitLayer.locked) {
        if (Date.now() < suppressCropEnterUntil) {
          return;
        }
        startImageCrop(hitLayer.id);
        return;
      }

      if (hitLayer.type === 'path') {
        state.setSelectedIds([hitLayer.id]);
        state.setActiveTool('node');
      }
    },

    finish(ctx: ToolContext) {
      if (drag) {
        cancelActiveDrag(ctx);
        return true;
      }
      if (useEditorStore.getState().croppingImageId) {
        return commitImageCrop();
      }
      return false;
    },

    cancel(ctx: ToolContext) {
      if (drag) {
        cancelActiveDrag(ctx);
        return;
      }
      restoreDraftToPaper(ctx, draftOverrides);
      reset(ctx);
    },
  };
}
