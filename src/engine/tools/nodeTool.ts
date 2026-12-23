import {
  insertAnchorOnSegment,
  toggleAnchorSmooth,
  updatePathSubpaths,
} from '../../core/commands';
import {
  findLayerById,
  flattenLayers,
  getLayerWorldMatrix,
  mapLayerTree,
} from '../../core/layerTree';
import {
  applyMatrixToPoint,
  applyMatrixToVector,
  cloneSubPaths,
  invertMatrix,
  snapVector45,
  type Matrix2D,
} from '../../core/math';
import { isGradientPaint } from '../../core/paint';
import { pauseHistory, resumeHistory, useEditorStore } from '../../core/store';
import type { PathLayer, Point2D, Scene, SubPath, TextLayer } from '../../core/types';
import {
  applyLayerMatrixToItem,
  applyPathStyleToPaperItem,
  buildPaperPathFromSubPaths,
  buildTextLayerItem,
} from '../sync';
import { findTopLayerAtPoint } from './selectTool';
import type { CanvasToolController, ToolContext, ToolPointerEvent } from './types';

type NodeHitKind = 'anchor' | 'handleIn' | 'handleOut';

interface NodeHitTarget {
  kind: NodeHitKind;
  layerId: string;
  subpathIndex: number;
  anchorIndex: number;
}

type NodeDragState =
  | {
      kind: 'anchor';
      layer: PathLayer;
      invWorldM: Matrix2D;
      subpathIndex: number;
      anchorIndex: number;
      initialAnchorWorld: Point2D;
      movingNodes: Array<{
        subpathIndex: number;
        anchorIndex: number;
        initialWorld: Point2D;
      }>;
      draftSubpaths: SubPath[];
      hasMoved: boolean;
      insertedFromScene?: Scene;
    }
  | {
      kind: 'handleIn' | 'handleOut';
      layer: PathLayer;
      invWorldM: Matrix2D;
      subpathIndex: number;
      anchorIndex: number;
      anchorWorld: Point2D;
      initialOppositeLength: number;
      draftSubpaths: SubPath[];
      hasMoved: boolean;
      insertedFromScene?: Scene;
    };

function findNodeHitInOverlay(
  ctx: ToolContext,
  point: Point2D
): NodeHitTarget | null {
  const tolerance = 8 / Math.max(0.05, ctx.scope.view.zoom);
  const children = ctx.overlayLayer.children;
  for (let i = children.length - 1; i >= 0; i--) {
    const child = children[i];
    const kind = child.data?.nodeHit as NodeHitKind | undefined;
    if (!kind) continue;
    const dist = Math.hypot(point.x - child.position.x, point.y - child.position.y);
    if (dist <= tolerance) {
      return {
        kind,
        layerId: String(child.data.layerId),
        subpathIndex: Number(child.data.subpathIndex),
        anchorIndex: Number(child.data.anchorIndex),
      };
    }
  }
  return null;
}

function getActiveEditablePathLayer(): PathLayer | null {
  const state = useEditorStore.getState();
  const candidates = state.selectedIds
    .map((id) => findLayerById(state.scene.layers, id))
    .filter(
      (l): l is PathLayer =>
        l !== null && l.type === 'path' && l.visible && !l.locked
    );
  if (candidates.length === 0) return null;
  if (state.selectedNode) {
    const preferred = candidates.find(
      (l) => l.id === state.selectedNode?.layerId
    );
    if (preferred) return preferred;
  }
  return candidates[0];
}

function applyDraftSubpathsToPaperItem(
  ctx: ToolContext,
  layer: PathLayer,
  subpaths: SubPath[]
): void {
  const item = ctx.getItemMap().get(layer.id);
  if (!item) return;

  const updateSinglePath = (path: paper.Path, sp: SubPath | undefined) => {
    if (!sp) return;
    sp.anchors.forEach((anchor, idx) => {
      const seg = path.segments[idx];
      if (!seg) return;
      seg.point = new ctx.scope.Point(anchor.x, anchor.y);
      seg.handleIn = new ctx.scope.Point(anchor.handleIn.x, anchor.handleIn.y);
      seg.handleOut = new ctx.scope.Point(anchor.handleOut.x, anchor.handleOut.y);
    });
  };

  if (item.className === 'CompoundPath') {
    const compound = item as paper.CompoundPath;
    subpaths.forEach((sp, spIdx) => {
      const child = compound.children[spIdx];
      if (child && child.className === 'Path') {
        updateSinglePath(child as paper.Path, sp);
      }
    });
  } else if (item.className === 'Path') {
    updateSinglePath(item as paper.Path, subpaths[0]);
  }

  if (isGradientPaint(layer.fill) || isGradientPaint(layer.stroke?.color)) {
    applyPathStyleToPaperItem(ctx.scope, item, { ...layer, subpaths });
  }

  const parentItem = item.parent;
  if (parentItem) {
    for (const sibling of parentItem.children) {
      if (sibling.data?.isClipGroup && sibling.data?.maskId === layer.id) {
        const clipMaskItem = sibling.children[0];
        if (clipMaskItem) {
          const rebuiltMask = buildPaperPathFromSubPaths(
            ctx.scope,
            subpaths,
            layer.fillRule
          );
          rebuiltMask.data = { isInternalClipMask: true, maskLayerId: layer.id };
          applyLayerMatrixToItem(ctx.scope, rebuiltMask, layer);
          clipMaskItem.replaceWith(rebuiltMask);
        }
      }
    }
  }

  const sceneLayers = useEditorStore.getState().scene.layers;
  const attachedTexts = flattenLayers(sceneLayers).filter(
    (l): l is TextLayer => l.type === 'text' && l.pathId === layer.id && l.visible
  );
  if (attachedTexts.length > 0) {
    const effectiveLayers = mapLayerTree(sceneLayers, (n) =>
      n.id === layer.id && n.type === 'path' ? { ...n, subpaths } : n
    );
    const itemMap = ctx.getItemMap();
    for (const txt of attachedTexts) {
      const txtItem = itemMap.get(txt.id);
      if (!txtItem || txtItem.children.some((c) => c instanceof ctx.scope.Raster)) {
        continue;
      }
      const rebuilt = buildTextLayerItem(ctx.scope, txt, false, effectiveLayers);
      ctx.scope.activate();
      txtItem.removeChildren();
      txtItem.addChildren(rebuilt.removeChildren());
      rebuilt.remove();
    }
  }
}

export function createNodeTool(): CanvasToolController {
  let drag: NodeDragState | null = null;

  const reset = (ctx?: ToolContext) => {
    drag = null;
    if (ctx) {
      ctx.redrawOverlay({ draftOverrides: undefined });
      ctx.scope.view.update();
    }
  };

  return {
    onMouseDown(event: ToolPointerEvent, ctx: ToolContext) {
      const state = useEditorStore.getState();
      const targetLayer = getActiveEditablePathLayer();

      if (targetLayer) {
        const hitNode = findNodeHitInOverlay(ctx, event.point);
        if (hitNode && hitNode.layerId === targetLayer.id) {
          const sp = targetLayer.subpaths[hitNode.subpathIndex];
          const anchor = sp?.anchors[hitNode.anchorIndex];
          if (sp && anchor) {
            if (hitNode.kind === 'anchor' && event.detail >= 2) {
              toggleAnchorSmooth(
                targetLayer.id,
                hitNode.subpathIndex,
                hitNode.anchorIndex
              );
              drag = null;
              return;
            }

            const clickedRef = {
              layerId: targetLayer.id,
              subpathIndex: hitNode.subpathIndex,
              anchorIndex: hitNode.anchorIndex,
            };
            let nextSelectedNodes = state.selectedNodes.filter(
              (n) => n.layerId === targetLayer.id
            );
            const alreadySelected = nextSelectedNodes.some(
              (n) =>
                n.subpathIndex === clickedRef.subpathIndex &&
                n.anchorIndex === clickedRef.anchorIndex
            );
            if (event.shiftKey && hitNode.kind === 'anchor') {
              if (alreadySelected && nextSelectedNodes.length > 1) {
                nextSelectedNodes = nextSelectedNodes.filter(
                  (n) =>
                    !(
                      n.subpathIndex === clickedRef.subpathIndex &&
                      n.anchorIndex === clickedRef.anchorIndex
                    )
                );
              } else if (!alreadySelected) {
                nextSelectedNodes = [...nextSelectedNodes, clickedRef];
              }
              state.setSelectedNodes(nextSelectedNodes);
            } else if (!alreadySelected || hitNode.kind !== 'anchor') {
              nextSelectedNodes = [clickedRef];
              state.setSelectedNodes(nextSelectedNodes);
            }

            const worldM = getLayerWorldMatrix(state.scene.layers, targetLayer.id);
            const invWorldM = invertMatrix(worldM);
            const anchorWorld = applyMatrixToPoint(worldM, {
              x: anchor.x,
              y: anchor.y,
            });

            if (hitNode.kind === 'anchor') {
              const movingNodes = nextSelectedNodes
                .map((ref) => {
                  const a = targetLayer.subpaths[ref.subpathIndex]?.anchors[ref.anchorIndex];
                  if (!a) return null;
                  return {
                    subpathIndex: ref.subpathIndex,
                    anchorIndex: ref.anchorIndex,
                    initialWorld: applyMatrixToPoint(worldM, { x: a.x, y: a.y }),
                  };
                })
                .filter((x): x is NonNullable<typeof x> => x !== null);
              drag = {
                kind: 'anchor',
                layer: targetLayer,
                invWorldM,
                subpathIndex: hitNode.subpathIndex,
                anchorIndex: hitNode.anchorIndex,
                initialAnchorWorld: anchorWorld,
                movingNodes:
                  movingNodes.length > 0
                    ? movingNodes
                    : [
                        {
                          subpathIndex: hitNode.subpathIndex,
                          anchorIndex: hitNode.anchorIndex,
                          initialWorld: anchorWorld,
                        },
                      ],
                draftSubpaths: cloneSubPaths(targetLayer.subpaths),
                hasMoved: false,
              };
              return;
            }

            const opposite =
              hitNode.kind === 'handleIn' ? anchor.handleOut : anchor.handleIn;
            drag = {
              kind: hitNode.kind,
              layer: targetLayer,
              invWorldM,
              subpathIndex: hitNode.subpathIndex,
              anchorIndex: hitNode.anchorIndex,
              anchorWorld,
              initialOppositeLength: Math.hypot(opposite.x, opposite.y),
              draftSubpaths: cloneSubPaths(targetLayer.subpaths),
              hasMoved: false,
            };
            return;
          }
        }

        const worldM = getLayerWorldMatrix(state.scene.layers, targetLayer.id);
        const tolerance = 6 / Math.max(0.05, ctx.scope.view.zoom);
        const rawProbe = buildPaperPathFromSubPaths(
          ctx.scope,
          targetLayer.subpaths,
          targetLayer.fillRule,
          targetLayer.id
        );
        rawProbe.applyMatrix = false;
        rawProbe.matrix = new ctx.scope.Matrix(
          worldM.a,
          worldM.b,
          worldM.c,
          worldM.d,
          worldM.tx,
          worldM.ty
        );
        rawProbe.strokeColor = new ctx.scope.Color('#000000');
        rawProbe.strokeWidth = 1;
        const curveHit = rawProbe.hitTest(
          new ctx.scope.Point(event.point.x, event.point.y),
          { curves: true, tolerance }
        );
        const curveMeta =
          curveHit?.type === 'curve' && curveHit.location
            ? {
                subpathIndex: Number(curveHit.item.data?.subpathIndex ?? 0),
                segmentIndex: curveHit.location.index,
                t: curveHit.location.time,
              }
            : null;
        rawProbe.remove();

        if (curveMeta) {
          const baseSceneBeforeInsert = state.scene;
          pauseHistory();
          const inserted = insertAnchorOnSegment(
            targetLayer.id,
            curveMeta.subpathIndex,
            curveMeta.segmentIndex,
            curveMeta.t
          );

          if (inserted) {
            const nextLayers = useEditorStore.getState().scene.layers;
            const rawUpdated = findLayerById(nextLayers, targetLayer.id);
            const updatedLayer =
              rawUpdated?.type === 'path' ? rawUpdated : undefined;
            const insertedAnchor =
              updatedLayer?.subpaths[inserted.subpathIndex]?.anchors[
                inserted.anchorIndex
              ];
            if (updatedLayer && insertedAnchor) {
              const nextWorldM = getLayerWorldMatrix(nextLayers, updatedLayer.id);
              drag = {
                kind: 'anchor',
                layer: updatedLayer,
                invWorldM: invertMatrix(nextWorldM),
                subpathIndex: inserted.subpathIndex,
                anchorIndex: inserted.anchorIndex,
                initialAnchorWorld: applyMatrixToPoint(nextWorldM, {
                  x: insertedAnchor.x,
                  y: insertedAnchor.y,
                }),
                movingNodes: [
                  {
                    subpathIndex: inserted.subpathIndex,
                    anchorIndex: inserted.anchorIndex,
                    initialWorld: applyMatrixToPoint(nextWorldM, {
                      x: insertedAnchor.x,
                      y: insertedAnchor.y,
                    }),
                  },
                ],
                draftSubpaths: cloneSubPaths(updatedLayer.subpaths),
                hasMoved: false,
                insertedFromScene: baseSceneBeforeInsert,
              };
              return;
            }
          }
          useEditorStore.setState({ scene: baseSceneBeforeInsert });
          resumeHistory();
        }
      }

      const otherPath = findTopLayerAtPoint(
        ctx,
        event.point,
        (l) => l.type === 'path'
      );
      if (otherPath) {
        state.setSelectedIds([otherPath.id]);
        state.setSelectedNode(null);
        return;
      }

      state.setSelectedNode(null);
      if (!event.shiftKey && state.selectedIds.length > 0) {
        state.setSelectedIds([]);
      }
    },

    onMouseDrag(event: ToolPointerEvent, ctx: ToolContext) {
      if (!drag) return;

      const sp = drag.draftSubpaths[drag.subpathIndex];
      const anchor = sp?.anchors[drag.anchorIndex];
      if (!sp || !anchor) return;

      if (drag.kind === 'anchor') {
        let delta: Point2D = {
          x: event.point.x - event.startPoint.x,
          y: event.point.y - event.startPoint.y,
        };
        if (event.shiftKey) {
          delta = snapVector45(delta);
        }
        if (Math.hypot(delta.x, delta.y) > 0.1) {
          drag.hasMoved = true;
        }

        for (const mn of drag.movingNodes) {
          const targetAnchor =
            drag.draftSubpaths[mn.subpathIndex]?.anchors[mn.anchorIndex];
          if (!targetAnchor) continue;
          const targetWorld: Point2D = {
            x: mn.initialWorld.x + delta.x,
            y: mn.initialWorld.y + delta.y,
          };
          const localPt = applyMatrixToPoint(drag.invWorldM, targetWorld);
          targetAnchor.x = localPt.x;
          targetAnchor.y = localPt.y;
        }
      } else {
        let vecWorld: Point2D = {
          x: event.point.x - drag.anchorWorld.x,
          y: event.point.y - drag.anchorWorld.y,
        };
        if (event.shiftKey) {
          vecWorld = snapVector45(vecWorld);
        }
        drag.hasMoved = true;

        const localVec = applyMatrixToVector(drag.invWorldM, vecWorld);
        if (drag.kind === 'handleIn') {
          anchor.handleIn = { x: localVec.x, y: localVec.y };
        } else {
          anchor.handleOut = { x: localVec.x, y: localVec.y };
        }

        if (event.altKey) {
          anchor.smooth = false;
        } else if (anchor.smooth) {
          const len = Math.hypot(localVec.x, localVec.y);
          if (len > 1e-6) {
            const oppLen =
              drag.initialOppositeLength > 1e-4 ? drag.initialOppositeLength : len;
            const oppVec = {
              x: -(localVec.x / len) * oppLen,
              y: -(localVec.y / len) * oppLen,
            };
            if (drag.kind === 'handleIn') {
              anchor.handleOut = oppVec;
            } else {
              anchor.handleIn = oppVec;
            }
          }
        }
      }

      applyDraftSubpathsToPaperItem(ctx, drag.layer, drag.draftSubpaths);
      const draftOverrides = new Map([[drag.layer.id, { subpaths: drag.draftSubpaths }]]);
      ctx.redrawOverlay({ draftOverrides });
      ctx.scope.view.update();
    },

    onMouseMove() {},

    onMouseUp(_event: ToolPointerEvent, ctx: ToolContext) {
      if (!drag) return;
      const shouldCommit = drag.hasMoved;
      const layerId = drag.layer.id;
      const committedSubpaths = drag.draftSubpaths;
      const insertedFromScene = drag.insertedFromScene;
      reset(ctx);

      if (insertedFromScene) {
        useEditorStore.setState({ scene: insertedFromScene });
        resumeHistory();
        updatePathSubpaths(layerId, committedSubpaths);
      } else if (shouldCommit) {
        updatePathSubpaths(layerId, committedSubpaths);
      }
    },

    cancel(ctx: ToolContext) {
      if (drag?.insertedFromScene) {
        useEditorStore.setState({ scene: drag.insertedFromScene, selectedNode: null });
        resumeHistory();
      } else if (drag) {
        const orig = findLayerById(useEditorStore.getState().scene.layers, drag.layer.id);
        if (orig?.type === 'path') {
          applyDraftSubpathsToPaperItem(ctx, orig, orig.subpaths);
        }
      }
      reset(ctx);
    },
  };
}
