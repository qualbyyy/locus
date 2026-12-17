import {
  IDENTITY_MATRIX,
  applyMatrixToPoint,
  applyMatrixToVector,
  clamp,
  decomposeMatrix,
  getLayerMatrix,
  multiplyMatrices,
  normalizePathLayer,
  type Matrix2D,
} from './math';
import type {
  FrameLayer,
  GroupLayer,
  InstanceLayer,
  Layer,
  SubPath,
  TextLayer,
} from './types';

export type ContainerLayer = GroupLayer | FrameLayer | InstanceLayer;

export function isGroupLayer(layer: Layer): layer is GroupLayer {
  return layer.type === 'group';
}

export function isContainerLayer(layer: Layer): layer is ContainerLayer {
  return (
    layer.type === 'group' ||
    layer.type === 'frame' ||
    layer.type === 'instance'
  );
}

export function flattenLayers(layers: Layer[]): Layer[] {
  const result: Layer[] = [];
  const visit = (items: Layer[]) => {
    for (const layer of items) {
      result.push(layer);
      if (isContainerLayer(layer)) {
        visit(layer.children);
      }
    }
  };
  visit(layers);
  return result;
}

export function findLayerById(layers: Layer[], id: string): Layer | null {
  for (const layer of layers) {
    if (layer.id === id) return layer;
    if (isContainerLayer(layer)) {
      const found = findLayerById(layer.children, id);
      if (found) return found;
    }
  }
  return null;
}

export function findLayerPath(layers: Layer[], id: string): Layer[] | null {
  for (const layer of layers) {
    if (layer.id === id) return [layer];
    if (isContainerLayer(layer)) {
      const childPath = findLayerPath(layer.children, id);
      if (childPath) return [layer, ...childPath];
    }
  }
  return null;
}

export function getParentGroupId(layers: Layer[], id: string): string | null {
  const path = findLayerPath(layers, id);
  if (!path || path.length < 2) return null;
  return path[path.length - 2].id;
}

export function getParentWorldMatrix(layers: Layer[], id: string): Matrix2D {
  const path = findLayerPath(layers, id);
  if (!path || path.length < 2) return IDENTITY_MATRIX;
  let acc = IDENTITY_MATRIX;
  for (let i = 0; i < path.length - 1; i += 1) {
    acc = multiplyMatrices(acc, getLayerMatrix(path[i]));
  }
  return acc;
}

export function getLayerWorldMatrix(layers: Layer[], id: string): Matrix2D {
  const path = findLayerPath(layers, id);
  if (!path || path.length === 0) return IDENTITY_MATRIX;
  let acc = IDENTITY_MATRIX;
  for (const item of path) {
    acc = multiplyMatrices(acc, getLayerMatrix(item));
  }
  return acc;
}

export function getScopeLayers(
  layers: Layer[],
  editingGroupId: string | null
): Layer[] {
  if (!editingGroupId) return layers;
  const target = findLayerById(layers, editingGroupId);
  return target && isContainerLayer(target) ? target.children : layers;
}

export function getScopeWorldMatrix(
  layers: Layer[],
  editingGroupId: string | null
): Matrix2D {
  if (!editingGroupId) return IDENTITY_MATRIX;
  const path = findLayerPath(layers, editingGroupId);
  if (!path || path.length === 0) return IDENTITY_MATRIX;
  let acc = IDENTITY_MATRIX;
  for (const item of path) {
    acc = multiplyMatrices(acc, getLayerMatrix(item));
  }
  return acc;
}

export function mapLayerTree(
  layers: Layer[],
  fn: (layer: Layer) => Layer
): Layer[] {
  let changed = false;
  const mapped = layers.map((layer) => {
    let cur = layer;
    if (isContainerLayer(cur)) {
      const nextChildren = mapLayerTree(cur.children, fn);
      if (nextChildren !== cur.children) {
        cur = { ...cur, children: nextChildren };
      }
    }
    const next = fn(cur);
    if (next !== layer) changed = true;
    return next;
  });
  return changed ? mapped : layers;
}

export function filterLayerTree(
  layers: Layer[],
  keep: (layer: Layer) => boolean
): Layer[] {
  let changed = false;
  const next: Layer[] = [];
  for (const layer of layers) {
    if (!keep(layer)) {
      changed = true;
      continue;
    }
    if (isContainerLayer(layer)) {
      const nextChildren = filterLayerTree(layer.children, keep);
      if (nextChildren !== layer.children) {
        changed = true;
        next.push({ ...layer, children: nextChildren });
        continue;
      }
    }
    next.push(layer);
  }
  return changed ? next : layers;
}

export function updateGroupChildren(
  layers: Layer[],
  groupId: string | null,
  fn: (children: Layer[]) => Layer[]
): Layer[] {
  if (groupId === null) {
    return fn(layers);
  }
  let changed = false;
  const next = layers.map((layer) => {
    if (!isContainerLayer(layer)) return layer;
    if (layer.id === groupId) {
      const nextChildren = fn(layer.children);
      if (nextChildren !== layer.children) {
        changed = true;
        return { ...layer, children: nextChildren };
      }
      return layer;
    }
    const nested = updateGroupChildren(layer.children, groupId, fn);
    if (nested !== layer.children) {
      changed = true;
      return { ...layer, children: nested };
    }
    return layer;
  });
  return changed ? next : layers;
}

function rawCloneLayer(layer: Layer): Layer {
  return typeof globalThis.structuredClone === 'function'
    ? globalThis.structuredClone(layer)
    : (JSON.parse(JSON.stringify(layer)) as Layer);
}

export function cloneLayerSubtreeWithNewIds(
  layer: Layer,
  createId: (prefix: string) => string,
  nameSuffix = ''
): Layer {
  const copy = rawCloneLayer(layer);
  const idMap = new Map<string, string>();

  const collectIds = (node: Layer) => {
    idMap.set(node.id, createId(node.type));
    if (isContainerLayer(node)) {
      node.children.forEach(collectIds);
    }
  };
  collectIds(copy);

  const referencedNewMasks = new Set<string>();
  const applyIds = (node: Layer, isRoot: boolean) => {
    node.id = idMap.get(node.id)!;
    if (isRoot && nameSuffix) {
      node.name = `${node.name}${nameSuffix}`;
    }
    if (node.clipMaskId) {
      const remapped = idMap.get(node.clipMaskId);
      if (remapped) {
        node.clipMaskId = remapped;
        referencedNewMasks.add(remapped);
      } else {
        delete node.clipMaskId;
      }
    }
    if (isContainerLayer(node)) {
      node.children.forEach((c) => applyIds(c, false));
    }
  };
  applyIds(copy, true);

  const clearOrphanMasks = (node: Layer) => {
    if (node.type === 'path' && node.isClipMask && !referencedNewMasks.has(node.id)) {
      node.isClipMask = false;
    }
    if (isContainerLayer(node)) {
      node.children.forEach(clearOrphanMasks);
    }
  };
  clearOrphanMasks(copy);

  return copy;
}

function clearTextPathFields(layer: TextLayer): TextLayer {
  if (
    layer.pathId === undefined &&
    layer.pathOffset === undefined &&
    layer.pathFlip === undefined &&
    layer.pathBaselineOffset === undefined &&
    layer.pathStretch === undefined
  ) {
    return layer;
  }
  const copy = { ...layer };
  delete copy.pathId;
  delete copy.pathOffset;
  delete copy.pathFlip;
  delete copy.pathBaselineOffset;
  delete copy.pathStretch;
  return copy;
}

/**
 * Приводит ссылки `clipMaskId`, `isClipMask` и `TextLayer.pathId` к целостному состоянию:
 * - `clipMaskId` должен указывать на `path`-слой в том же списке сиблингов (без циклов);
 * - `isClipMask` остаётся только у тех `path`, на которые реально ссылается хотя бы один сиблинг;
 * - `TextLayer.pathId` должен указывать на существующий `path` в дереве.
 */
export function reconcileLayerRefs(
  layers: Layer[],
  restoreEmptyMaskStroke = true
): Layer[] {
  const allPathIds = new Set(
    flattenLayers(layers)
      .filter((l) => l.type === 'path')
      .map((l) => l.id)
  );

  const reconcileList = (list: Layer[]): Layer[] => {
    const siblingPathIds = new Set(
      list.filter((l) => l.type === 'path').map((l) => l.id)
    );
    let changed = false;

    const pass1 = list.map((raw) => {
      let cur = raw;
      if (isContainerLayer(cur)) {
        const nextChildren = reconcileList(cur.children);
        if (nextChildren !== cur.children) {
          cur = { ...cur, children: nextChildren };
          changed = true;
        }
      }
      if (cur.clipMaskId && (!siblingPathIds.has(cur.clipMaskId) || cur.clipMaskId === cur.id)) {
        const copy = { ...cur };
        delete copy.clipMaskId;
        cur = copy;
        changed = true;
      }
      if (cur.type === 'text' && cur.pathId && !allPathIds.has(cur.pathId)) {
        cur = clearTextPathFields(cur);
        changed = true;
      }
      return cur;
    });

    const layersById = new Map(pass1.map((layer) => [layer.id, layer]));
    const cycleBrokenIds = new Set<string>();
    for (const item of pass1) {
      if (!item.clipMaskId) continue;
      const visited = new Set<string>();
      let cursor: string | undefined = item.id;
      while (cursor) {
        if (visited.has(cursor)) {
          cycleBrokenIds.add(cursor);
          break;
        }
        visited.add(cursor);
        cursor = layersById.get(cursor)?.clipMaskId;
      }
    }
    const dedupedPass1 =
      cycleBrokenIds.size > 0
        ? pass1.map((item) => {
            if (!cycleBrokenIds.has(item.id) || !item.clipMaskId) return item;
            changed = true;
            const copy = { ...item };
            delete copy.clipMaskId;
            return copy;
          })
        : pass1;

    const referencedMasks = new Set<string>();
    for (const item of dedupedPass1) {
      if (item.clipMaskId) referencedMasks.add(item.clipMaskId);
    }

    const pass2 = dedupedPass1.map((cur) => {
      if (cur.type === 'path' && !cur.isClipMask && referencedMasks.has(cur.id)) {
        changed = true;
        return { ...cur, isClipMask: true };
      }
      if (cur.type === 'path' && cur.isClipMask && !referencedMasks.has(cur.id)) {
        changed = true;
        return {
          ...cur,
          isClipMask: false,
          ...(restoreEmptyMaskStroke && cur.fill === null && cur.stroke === null
            ? {
                stroke: {
                  color: '#1c1b1a',
                  width: 1.5,
                  lineCap: 'round' as const,
                  lineJoin: 'round' as const,
                },
              }
            : {}),
        };
      }
      return cur;
    });

    return changed ? pass2 : list;
  };

  return reconcileList(layers);
}

/**
 * Дедуплицирует выбранные узлы (убирает потомков уже выбранных групп) и клонирует их
 * с согласованным ремапингом `id`, `clipMaskId`, `isClipMask` и `TextLayer.pathId`.
 */
export function cloneLayersWithRemappedRefs(
  layersToClone: Layer[],
  createId: (prefix: string) => string,
  opts?: {
    nameSuffix?: string;
    offsetX?: number;
    offsetY?: number;
    existingLayerIds?: Set<string>;
  }
): { clones: Layer[]; rootIdMap: Map<string, string> } {
  const requestedIds = new Set(layersToClone.map((l) => l.id));
  const filteredRoots: Layer[] = [];
  const rootIdMap = new Map<string, string>();
  const fullIdMap = new Map<string, string>();

  // Дедупликация: если выбрана и группа, и её потомок, берём только группу.
  const collectFiltered = (srcs: Layer[]) => {
    const idToDescendants = new Set<string>();
    const markDesc = (node: Layer) => {
      if (isContainerLayer(node)) {
        for (const c of node.children) {
          idToDescendants.add(c.id);
          markDesc(c);
        }
      }
    };
    for (const s of srcs) {
      if (isContainerLayer(s)) markDesc(s);
    }
    for (const s of srcs) {
      if (!idToDescendants.has(s.id)) {
        filteredRoots.push(s);
      }
    }
  };
  collectFiltered(layersToClone);

  const clones = filteredRoots.map((src) => rawCloneLayer(src));
  const collectIds = (node: Layer, isRoot: boolean) => {
    const newId = createId(node.type);
    fullIdMap.set(node.id, newId);
    if (isRoot) rootIdMap.set(node.id, newId);
    if (isContainerLayer(node)) {
      node.children.forEach((c) => collectIds(c, false));
    }
  };
  clones.forEach((c) => collectIds(c, true));

  const offsetX = opts?.offsetX ?? 0;
  const offsetY = opts?.offsetY ?? 0;
  const suffix = opts?.nameSuffix ?? '';
  const referencedNewMasks = new Set<string>();

  const applyRemap = (node: Layer, isRoot: boolean): Layer => {
    node.id = fullIdMap.get(node.id)!;
    if (isRoot) {
      if (suffix) node.name = `${node.name}${suffix}`;
      node.x += offsetX;
      node.y += offsetY;
    }
    if (node.clipMaskId) {
      const remappedMask = fullIdMap.get(node.clipMaskId);
      if (remappedMask) {
        node.clipMaskId = remappedMask;
        referencedNewMasks.add(remappedMask);
      } else if (!opts?.existingLayerIds?.has(node.clipMaskId)) {
        delete node.clipMaskId;
      }
    }
    if (node.type === 'text' && node.pathId) {
      const remappedHost = fullIdMap.get(node.pathId);
      if (remappedHost) {
        node.pathId = remappedHost;
      } else if (
        opts?.existingLayerIds &&
        !opts.existingLayerIds.has(node.pathId) &&
        !requestedIds.has(node.pathId)
      ) {
        node = clearTextPathFields(node);
      }
    }
    if (node.type === 'instance') {
      const remappedMaster = fullIdMap.get(node.masterId);
      if (remappedMaster) {
        node.masterId = remappedMaster;
      }
    }
    if (isContainerLayer(node)) {
      node.children = node.children.map((c) => applyRemap(c, false));
    }
    return node;
  };

  const remapped = clones.map((c) => applyRemap(c, true));

  const clearOrphanMasks = (node: Layer) => {
    if (node.type === 'path' && node.isClipMask && !referencedNewMasks.has(node.id)) {
      node.isClipMask = false;
    }
    if (isContainerLayer(node)) {
      node.children.forEach(clearOrphanMasks);
    }
  };
  remapped.forEach(clearOrphanMasks);

  return { clones: remapped, rootIdMap };
}

export function applyGroupTransformToChild(
  group: ContainerLayer,
  child: Layer
): Layer {
  const m = multiplyMatrices(getLayerMatrix(group), getLayerMatrix(child));
  const combinedOpacity = clamp(child.opacity * group.opacity, 0, 1);
  const resolvedVisible = group.visible && child.visible;
  const resolvedBlendMode =
    child.blendMode && child.blendMode !== 'normal'
      ? child.blendMode
      : group.blendMode;
  const resolvedClipMaskId = child.clipMaskId ?? group.clipMaskId;

  const basePatch = {
    visible: resolvedVisible,
    opacity: combinedOpacity,
    ...(resolvedBlendMode ? { blendMode: resolvedBlendMode } : {}),
    ...(resolvedClipMaskId ? { clipMaskId: resolvedClipMaskId } : {}),
  };

  const shear = Math.abs(m.a * m.c + m.b * m.d);
  if (child.type === 'path' && shear > 1e-4) {
    const transformedSubpaths: SubPath[] = child.subpaths.map((sp) => ({
      closed: sp.closed,
      anchors: sp.anchors.map((a) => {
        const pt = applyMatrixToPoint(m, { x: a.x, y: a.y });
        return {
          x: pt.x,
          y: pt.y,
          handleIn: applyMatrixToVector(m, a.handleIn),
          handleOut: applyMatrixToVector(m, a.handleOut),
          smooth: a.smooth,
        };
      }),
    }));
    return normalizePathLayer({
      ...child,
      ...basePatch,
      x: 0,
      y: 0,
      rotation: 0,
      scaleX: 1,
      scaleY: 1,
      subpaths: transformedSubpaths,
    });
  }

  const tr = decomposeMatrix(m);
  return {
    ...child,
    ...basePatch,
    x: tr.x,
    y: tr.y,
    rotation: tr.rotation,
    scaleX: tr.scaleX,
    scaleY: tr.scaleY,
  };
}

export function formatLayerCount(count: number): string {
  const abs = Math.abs(Math.trunc(count));
  const mod100 = abs % 100;
  const mod10 = abs % 10;
  if (mod100 >= 11 && mod100 <= 14) {
    return `${count} слоёв`;
  }
  if (mod10 === 1) {
    return `${count} слой`;
  }
  if (mod10 >= 2 && mod10 <= 4) {
    return `${count} слоя`;
  }
  return `${count} слоёв`;
}
