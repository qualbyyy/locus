import { DEFAULT_AUTO_LAYOUT } from '../autoLayout';
import { applyConstraintsOnFrameResize } from '../constraints';
import {
  applyGroupTransformToChild,
  findLayerById,
  findLayerPath,
  flattenLayers,
  getLayerWorldMatrix,
  getParentGroupId,
  getParentWorldMatrix,
  getScopeLayers,
  isContainerLayer,
  mapLayerTree,
  reconcileLayerRefs,
  updateGroupChildren,
} from '../layerTree';
import {
  IDENTITY_MATRIX,
  clamp,
  computeLayerBBoxWithMatrix,
  decomposeMatrix,
  getLayerMatrix,
  invertMatrix,
  multiplyMatrices,
} from '../math';
import { useEditorStore } from '../store';
import type { CornerRadius, FrameLayer, GroupLayer, Layer, Paint, PathLayer, Scene, StrokeStyle } from '../types';
import {
  DEFAULT_RESTORE_STROKE,
  commitScene,
  createLayerId,
  findSharedClipMaskId,
  runCommandBatch,
} from './helpers';
import { splitCompoundPathLayers } from './vectorBoolean';

export function groupLayers(layerIds: string[]): GroupLayer | null {
  if (layerIds.length === 0) return null;
  let createdGroup: GroupLayer | null = null;

  commitScene((scene) => {
    const idSet = new Set(layerIds);
    const all = flattenLayers(scene.layers);
    const firstUnlocked = all.find((l) => idSet.has(l.id) && !l.locked);
    if (!firstUnlocked) return scene;

    const parentId = getParentGroupId(scene.layers, firstUnlocked.id);
    const siblings = getScopeLayers(scene.layers, parentId);
    const targets = siblings.filter((l) => idSet.has(l.id) && !l.locked);
    if (targets.length === 0) return scene;

    const targetIds = new Set(targets.map((l) => l.id));
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const target of targets) {
      const b = computeLayerBBoxWithMatrix(target, IDENTITY_MATRIX, scene.layers);
      minX = Math.min(minX, b.x);
      minY = Math.min(minY, b.y);
      maxX = Math.max(maxX, b.x + b.width);
      maxY = Math.max(maxY, b.y + b.height);
    }
    const bbox = Number.isFinite(minX)
      ? { x: minX, y: minY, width: maxX - minX, height: maxY - minY }
      : { x: 0, y: 0, width: 0, height: 0 };
    const cx = bbox.x + bbox.width / 2;
    const cy = bbox.y + bbox.height / 2;
    const sharedMask = findSharedClipMaskId(targets, targetIds);
    const groupCount = all.filter((l) => l.type === 'group').length + 1;

    const children: Layer[] = targets.map((child) => {
      const shifted: Layer = {
        ...child,
        x: child.x - cx,
        y: child.y - cy,
      };
      if (sharedMask && shifted.clipMaskId === sharedMask) {
        delete shifted.clipMaskId;
      }
      return shifted;
    });

    const group: GroupLayer = {
      id: createLayerId('grp'),
      name: `Группа ${groupCount}`,
      type: 'group',
      visible: true,
      locked: false,
      x: cx,
      y: cy,
      rotation: 0,
      scaleX: 1,
      scaleY: 1,
      opacity: 1,
      ...(sharedMask ? { clipMaskId: sharedMask } : {}),
      children,
    };
    createdGroup = group;

    const nextLayers = updateGroupChildren(scene.layers, parentId, (list) => {
      let highestIdx = -1;
      list.forEach((l, idx) => {
        if (targetIds.has(l.id)) highestIdx = idx;
      });
      const rebuilt: Layer[] = [];
      list.forEach((l, idx) => {
        if (idx === highestIdx) {
          rebuilt.push(group);
        }
        if (!targetIds.has(l.id)) {
          rebuilt.push(l);
        }
      });
      return rebuilt;
    });

    return { ...scene, layers: reconcileLayerRefs(nextLayers, true) };
  });

  if (createdGroup) {
    useEditorStore.setState({
      selectedIds: [(createdGroup as GroupLayer).id],
      selectedNode: null,
    });
  }
  return createdGroup;
}

export function ungroupLayers(layerIds: string[]): Layer[] {
  if (layerIds.length === 0) return [];
  const idSet = new Set(layerIds);
  let released: Layer[] = [];
  const prevState = useEditorStore.getState();
  const prevEditingId = prevState.editingGroupId;
  let nextEditingId = prevEditingId;

  commitScene((scene) => {
    const candidateReleasedIds: string[] = [];
    const ungroupInList = (layers: Layer[]): Layer[] => {
      let changed = false;
      const next: Layer[] = [];
      for (const layer of layers) {
        if (!isContainerLayer(layer)) {
          next.push(layer);
          continue;
        }
        const nextChildren = ungroupInList(layer.children);
        const workingGroup =
          nextChildren !== layer.children
            ? { ...layer, children: nextChildren }
            : layer;
        if (nextChildren !== layer.children) {
          changed = true;
        }

        if (workingGroup.type === 'group' && idSet.has(workingGroup.id) && !workingGroup.locked) {
          changed = true;
          if (workingGroup.id === prevEditingId) {
            nextEditingId = getParentGroupId(scene.layers, workingGroup.id);
          }
          for (const child of workingGroup.children) {
            const expanded = applyGroupTransformToChild(workingGroup, child);
            candidateReleasedIds.push(expanded.id);
            next.push(expanded);
          }
        } else {
          next.push(workingGroup);
        }
      }
      return changed ? next : layers;
    };

    const nextLayers = ungroupInList(scene.layers);
    if (nextLayers === scene.layers) return scene;
    const reconciled = reconcileLayerRefs(nextLayers, true);
    const aliveIds = new Set(flattenLayers(reconciled).map((l) => l.id));
    const uniqueIds = Array.from(new Set(candidateReleasedIds)).filter((id) =>
      aliveIds.has(id)
    );
    const byId = new Map(flattenLayers(reconciled).map((l) => [l.id, l]));
    released = uniqueIds.map((id) => byId.get(id)!).filter(Boolean);
    return { ...scene, layers: reconciled };
  });

  if (released.length > 0) {
    useEditorStore.setState({
      selectedIds: released.map((l) => l.id),
      selectedNode: null,
      editingGroupId: nextEditingId,
    });
  } else {
    if (nextEditingId !== prevEditingId) {
      useEditorStore.setState({ editingGroupId: nextEditingId });
    }
    // Если среди выделенных нет GroupLayer, но есть составной контур (например, текст в кривых) —
    // Ctrl+Shift+G / «Разгруппировать» разбивает его на отдельные буквы / фигуры.
    const compoundPathIds = flattenLayers(useEditorStore.getState().scene.layers)
      .filter(
        (l): l is PathLayer =>
          idSet.has(l.id) &&
          l.type === 'path' &&
          !l.locked &&
          l.subpaths.length > 1
      )
      .map((l) => l.id);
    if (compoundPathIds.length > 0) {
      return splitCompoundPathLayers(compoundPathIds);
    }
  }
  return released;
}

function createsMaskCycle(
  layersById: Map<string, Layer>,
  maskLayerId: string,
  targetLayerId: string
): boolean {
  if (maskLayerId === targetLayerId) return true;
  const visited = new Set<string>([targetLayerId]);
  let cursor = layersById.get(maskLayerId)?.clipMaskId;
  while (cursor) {
    if (visited.has(cursor)) return true;
    visited.add(cursor);
    cursor = layersById.get(cursor)?.clipMaskId;
  }
  return false;
}

export function setClipMask(
  maskLayerId: string | null,
  targetLayerIds: string[]
): Scene {
  if (targetLayerIds.length === 0) {
    return useEditorStore.getState().scene;
  }

  return commitScene((scene) => {
    const layersById = new Map(flattenLayers(scene.layers).map((l) => [l.id, l]));
    let maskParentId: string | null = null;
    if (maskLayerId !== null) {
      const maskLayer = layersById.get(maskLayerId);
      if (!maskLayer || maskLayer.type !== 'path') {
        return scene;
      }
      maskParentId = getParentGroupId(scene.layers, maskLayerId);
    }

    const targetSet = new Set(targetLayerIds);
    let changed = false;

    const updated = mapLayerTree(scene.layers, (layer) => {
      if (targetSet.has(layer.id)) {
        if (maskLayerId === null) {
          if (layer.clipMaskId !== undefined) {
            changed = true;
            const next = { ...layer };
            delete next.clipMaskId;
            return next;
          }
          return layer;
        }

        const layerParentId = getParentGroupId(scene.layers, layer.id);
        if (
          layerParentId === maskParentId &&
          layer.id !== maskLayerId &&
          !createsMaskCycle(layersById, maskLayerId, layer.id) &&
          layer.clipMaskId !== maskLayerId
        ) {
          changed = true;
          return { ...layer, clipMaskId: maskLayerId };
        }
      }
      return layer;
    });

    if (!changed) return scene;
    return { ...scene, layers: reconcileLayerRefs(updated, true) };
  });
}

export function releaseClipMask(maskLayerId: string): Scene {
  return commitScene((scene) => {
    let changed = false;
    const nextLayers = mapLayerTree(scene.layers, (layer) => {
      if (layer.clipMaskId === maskLayerId) {
        changed = true;
        const next = { ...layer };
        delete next.clipMaskId;
        return next;
      }
      if (layer.id === maskLayerId && layer.type === 'path' && layer.isClipMask) {
        changed = true;
        return {
          ...layer,
          isClipMask: false,
          stroke:
            layer.fill === null && layer.stroke === null
              ? { ...DEFAULT_RESTORE_STROKE }
              : layer.stroke,
        };
      }
      return layer;
    });
    return changed ? { ...scene, layers: nextLayers } : scene;
  });
}

export function createClipMaskFromSelection(layerIds: string[]): PathLayer | null {
  const scene = useEditorStore.getState().scene;
  const selectedSet = new Set(layerIds);
  const firstMatch = flattenLayers(scene.layers).find((l) => selectedSet.has(l.id));
  if (!firstMatch) return null;

  const parentId = getParentGroupId(scene.layers, firstMatch.id);
  const siblings = getScopeLayers(scene.layers, parentId);
  const selectedInOrder = siblings.filter((l) => selectedSet.has(l.id));
  if (selectedInOrder.length === 0) {
    return null;
  }

  if (selectedInOrder.length === 1) {
    const candidate = selectedInOrder[0];
    if (candidate.type !== 'path') {
      return null;
    }
    const idx = siblings.findIndex((l) => l.id === candidate.id);
    if (idx <= 0) {
      return null;
    }
    const below = siblings[idx - 1];
    if (below.id === candidate.id) {
      return null;
    }
    setClipMask(candidate.id, [below.id]);
    const updated = findLayerById(useEditorStore.getState().scene.layers, candidate.id);
    return updated?.type === 'path' && updated.isClipMask ? updated : null;
  }

  let maskCandidate: PathLayer | null = null;
  for (let i = selectedInOrder.length - 1; i >= 0; i--) {
    const candidate = selectedInOrder[i];
    if (candidate.type === 'path') {
      maskCandidate = candidate;
      break;
    }
  }
  if (!maskCandidate) {
    return null;
  }

  const targetIds = selectedInOrder
    .filter((l) => l.id !== maskCandidate.id)
    .map((l) => l.id);
  if (targetIds.length === 0) {
    return null;
  }

  setClipMask(maskCandidate.id, targetIds);
  const updated = findLayerById(useEditorStore.getState().scene.layers, maskCandidate.id);
  return updated?.type === 'path' && updated.isClipMask ? updated : null;
}

export function createFrameLayer(opts: {
  x: number;
  y: number;
  width: number;
  height: number;
  name?: string;
  fill?: Paint | null;
  stroke?: StrokeStyle | null;
  cornerRadius?: CornerRadius;
  clipContent?: boolean;
}): FrameLayer {
  const st = useEditorStore.getState();
  const count = flattenLayers(st.scene.layers).filter((l) => l.type === 'frame').length + 1;
  const frame: FrameLayer = {
    id: createLayerId('frame'),
    name: opts.name ?? `Фрейм ${count}`,
    type: 'frame',
    visible: true,
    locked: false,
    x: opts.x,
    y: opts.y,
    rotation: 0,
    scaleX: 1,
    scaleY: 1,
    opacity: 1,
    width: Math.max(1, opts.width),
    height: Math.max(1, opts.height),
    fill: opts.fill !== undefined ? opts.fill : '#ffffff',
    stroke: opts.stroke !== undefined ? opts.stroke : null,
    cornerRadius: opts.cornerRadius ?? 0,
    clipContent: opts.clipContent ?? true,
    children: [],
  };

  commitScene((scene) => ({
    ...scene,
    layers: updateGroupChildren(scene.layers, st.editingGroupId, (list) => [...list, frame]),
  }));

  useEditorStore.setState({ selectedIds: [frame.id], selectedNode: null });
  return frame;
}

export function resizeFrameLayer(
  frameId: string,
  nextWidth: number,
  nextHeight: number
): void {
  if (!Number.isFinite(nextWidth) || !Number.isFinite(nextHeight)) return;
  const w = Math.max(1, nextWidth);
  const h = Math.max(1, nextHeight);
  commitScene((scene) => {
    const nextLayers = mapLayerTree(scene.layers, (layer) => {
      if (layer.id !== frameId || layer.type !== 'frame') return layer;
      const children =
        layer.autoLayout?.enabled
          ? layer.children
          : applyConstraintsOnFrameResize(layer.children, layer.width, layer.height, w, h);
      return {
        ...layer,
        width: w,
        height: h,
        children,
      };
    });
    return nextLayers === scene.layers ? scene : { ...scene, layers: nextLayers };
  });
}

export function wrapSelectionInFrame(layerIds: string[]): FrameLayer | null {
  if (layerIds.length === 0) return null;
  let created: FrameLayer | null = null;

  commitScene((scene) => {
    const idSet = new Set(layerIds);
    const all = flattenLayers(scene.layers);
    const firstUnlocked = all.find((l) => idSet.has(l.id) && !l.locked);
    if (!firstUnlocked) return scene;

    const parentId = getParentGroupId(scene.layers, firstUnlocked.id);
    const siblings = getScopeLayers(scene.layers, parentId);
    const targets = siblings.filter((l) => idSet.has(l.id) && !l.locked);
    if (targets.length === 0) return scene;

    const targetIds = new Set(targets.map((l) => l.id));
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const target of targets) {
      const b = computeLayerBBoxWithMatrix(target, IDENTITY_MATRIX, scene.layers);
      minX = Math.min(minX, b.x);
      minY = Math.min(minY, b.y);
      maxX = Math.max(maxX, b.x + b.width);
      maxY = Math.max(maxY, b.y + b.height);
    }
    const bbox = Number.isFinite(minX)
      ? { x: minX, y: minY, width: maxX - minX, height: maxY - minY }
      : { x: 0, y: 0, width: 0, height: 0 };
    const cx = bbox.x + bbox.width / 2;
    const cy = bbox.y + bbox.height / 2;
    const sharedMask = findSharedClipMaskId(targets, targetIds);
    const count = all.filter((l) => l.type === 'frame').length + 1;

    const children: Layer[] = targets.map((child) => {
      const shifted: Layer = {
        ...child,
        x: child.x - cx,
        y: child.y - cy,
      };
      if (sharedMask && shifted.clipMaskId === sharedMask) {
        delete shifted.clipMaskId;
      }
      return shifted;
    });

    const frame: FrameLayer = {
      id: createLayerId('frame'),
      name: `Фрейм ${count}`,
      type: 'frame',
      visible: true,
      locked: false,
      x: cx,
      y: cy,
      rotation: 0,
      scaleX: 1,
      scaleY: 1,
      opacity: 1,
      width: Math.max(1, bbox.width),
      height: Math.max(1, bbox.height),
      fill: null,
      stroke: null,
      cornerRadius: 0,
      clipContent: true,
      ...(sharedMask ? { clipMaskId: sharedMask } : {}),
      children,
    };

    created = frame;
    const insertIdx = siblings.findIndex((l) => targetIds.has(l.id));
    const remaining = siblings.filter((l) => !targetIds.has(l.id));
    const nextSiblings = [
      ...remaining.slice(0, insertIdx),
      frame,
      ...remaining.slice(insertIdx),
    ];

    const nextLayers = updateGroupChildren(scene.layers, parentId, () => nextSiblings);
    return {
      ...scene,
      layers: reconcileLayerRefs(nextLayers),
    };
  });

  if (created) {
    useEditorStore.setState({ selectedIds: [(created as FrameLayer).id], selectedNode: null });
  }
  return created;
}

export function toggleAutoLayout(layerIds: string[]): FrameLayer | null {
  if (layerIds.length === 0) return null;
  let result: FrameLayer | null = null;
  runCommandBatch(() => {
    const st = useEditorStore.getState();
    if (layerIds.length === 1) {
      const target = findLayerById(st.scene.layers, layerIds[0]);
      if (target?.type === 'frame') {
        const enabled = !(target.autoLayout?.enabled ?? false);
        commitScene((scene) => ({
          ...scene,
          layers: mapLayerTree(scene.layers, (layer) => {
            if (layer.id !== target.id || layer.type !== 'frame') return layer;
            return {
              ...layer,
              autoLayout: {
                ...(layer.autoLayout ?? DEFAULT_AUTO_LAYOUT),
                enabled,
              },
            };
          }),
        }));
        result = findLayerById(useEditorStore.getState().scene.layers, target.id) as FrameLayer | null;
        return;
      }
    }

    const wrapped = wrapSelectionInFrame(layerIds);
    if (!wrapped) return;

    // Detect dominant direction from children layout
    let direction: 'horizontal' | 'vertical' = 'horizontal';
    if (wrapped.children.length >= 2) {
      const xs = wrapped.children.map((c) => c.x);
      const ys = wrapped.children.map((c) => c.y);
      const spanX = Math.max(...xs) - Math.min(...xs);
      const spanY = Math.max(...ys) - Math.min(...ys);
      if (spanY > spanX) direction = 'vertical';
    }

    commitScene((scene) => ({
      ...scene,
      layers: mapLayerTree(scene.layers, (layer) => {
        if (layer.id !== wrapped.id || layer.type !== 'frame') return layer;
        return {
          ...layer,
          sizingX: 'hug',
          sizingY: 'hug',
          autoLayout: { ...DEFAULT_AUTO_LAYOUT, direction },
        };
      }),
    }));

    result = findLayerById(useEditorStore.getState().scene.layers, wrapped.id) as FrameLayer | null;
  });
  return result;
}

/**
 * Перемещает слой в указанный контейнер (`targetParentId` или `null` для корня) на позицию `targetIndex`
 * (0 = нижний слой в контейнере, `children.length` = верхний слой).
 * Защищает от циклов и компенсирует локальную матрицу родителя, чтобы слой остался на прежнем месте на холсте.
 */
export function moveLayerTo(
  layerId: string,
  targetParentId: string | null,
  targetIndex: number
): boolean {
  let moved = false;

  commitScene((scene) => {
    const sourceLayer = findLayerById(scene.layers, layerId);
    if (!sourceLayer || sourceLayer.locked) return scene;

    if (targetParentId !== null) {
      if (targetParentId === layerId) return scene;
      const targetParent = findLayerById(scene.layers, targetParentId);
      if (
        !targetParent ||
        targetParent.locked ||
        (targetParent.type !== 'group' && targetParent.type !== 'frame')
      ) {
        return scene;
      }
      // Защита от циклов: нельзя вложить контейнер внутрь своего потомка
      const targetPath = findLayerPath(scene.layers, targetParentId);
      if (targetPath?.some((node) => node.id === layerId)) {
        return scene;
      }
    }

    const sourceParentId = getParentGroupId(scene.layers, layerId);
    const sourceSiblings = getScopeLayers(scene.layers, sourceParentId);
    const sourceIndex = sourceSiblings.findIndex((l) => l.id === layerId);
    if (sourceIndex === -1) return scene;

    const targetSiblings = getScopeLayers(scene.layers, targetParentId);
    const maxFinalIndex =
      sourceParentId === targetParentId
        ? Math.max(0, targetSiblings.length - 1)
        : targetSiblings.length;
    const clampedIndex = clamp(
      Math.round(Number.isFinite(targetIndex) ? targetIndex : maxFinalIndex),
      0,
      maxFinalIndex
    );

    if (sourceParentId === targetParentId && clampedIndex === sourceIndex) {
      return scene;
    }

    let preparedLayer: Layer = sourceLayer;
    if (sourceParentId !== targetParentId) {
      const sourceParentWorldM = getParentWorldMatrix(scene.layers, layerId);
      const sourceWorldM = multiplyMatrices(
        sourceParentWorldM,
        getLayerMatrix(sourceLayer)
      );
      const targetParentWorldM =
        targetParentId !== null
          ? getLayerWorldMatrix(scene.layers, targetParentId)
          : IDENTITY_MATRIX;
      const nextLocalM = multiplyMatrices(
        invertMatrix(targetParentWorldM),
        sourceWorldM
      );
      const nextTransform = decomposeMatrix(nextLocalM);
      preparedLayer = {
        ...sourceLayer,
        x: nextTransform.x,
        y: nextTransform.y,
        rotation: nextTransform.rotation,
        scaleX: nextTransform.scaleX,
        scaleY: nextTransform.scaleY,
      };
      if (preparedLayer.clipMaskId) {
        const copy = { ...preparedLayer };
        delete copy.clipMaskId;
        preparedLayer = copy;
      }
    }

    const withoutSource = updateGroupChildren(
      scene.layers,
      sourceParentId,
      (list) => list.filter((l) => l.id !== layerId)
    );
    const inserted = updateGroupChildren(
      withoutSource,
      targetParentId,
      (list) => {
        const idx = clamp(clampedIndex, 0, list.length);
        return [...list.slice(0, idx), preparedLayer, ...list.slice(idx)];
      }
    );

    moved = true;
    return {
      ...scene,
      layers: reconcileLayerRefs(inserted, true),
    };
  });

  return moved;
}
