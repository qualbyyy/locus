import { commitScene, createLayerId, runCommandBatch } from './commands/helpers';
import { wrapSelectionInFrame } from './commands/layerHierarchy';
import {
  findLayerById,
  flattenLayers,
  isContainerLayer,
  mapLayerTree,
  updateGroupChildren,
} from './layerTree';
import { useEditorStore } from './store';
import type {
  FrameLayer,
  InstanceLayer,
  InstanceOverride,
  Layer,
} from './types';

function rawClone<T>(val: T): T {
  return typeof globalThis.structuredClone === 'function'
    ? globalThis.structuredClone(val)
    : (JSON.parse(JSON.stringify(val)) as T);
}

function applyOverrideToNode(
  node: Layer,
  override: InstanceOverride | undefined
): Layer {
  if (!override) return node;
  let next: Layer = { ...node };
  if (override.visible !== undefined) next.visible = override.visible;
  if (override.opacity !== undefined) next.opacity = override.opacity;
  if (override.text !== undefined && next.type === 'text') {
    next = { ...next, content: override.text };
  }
  if (
    override.fill !== undefined &&
    (next.type === 'path' || next.type === 'frame' || (next.type === 'text' && override.fill !== null))
  ) {
    if (next.type === 'text' && override.fill) {
      next = { ...next, fill: override.fill };
    } else if (next.type === 'path' || next.type === 'frame') {
      next = { ...next, fill: override.fill };
    }
  }
  if (
    override.stroke !== undefined &&
    (next.type === 'path' || next.type === 'frame' || next.type === 'text')
  ) {
    next = { ...next, stroke: override.stroke };
  }
  if (next.type === 'image') {
    if (override.assetId !== undefined) {
      next = { ...next, assetId: override.assetId };
    }
    if (override.crop !== undefined) {
      next = { ...next, crop: { ...override.crop } };
    }
  }
  return next;
}

function syncChildrenFromMaster(
  masterChildren: Layer[],
  existingChildren: Layer[],
  overrides: Record<string, InstanceOverride> | undefined
): Layer[] {
  const existingBySourceId = new Map<string, Layer>();
  for (const ch of existingChildren) {
    if (ch.sourceId) existingBySourceId.set(ch.sourceId, ch);
  }

  return masterChildren.map((masterNode) => {
    const cloned = rawClone(masterNode);
    const prev = existingBySourceId.get(masterNode.id);
    cloned.sourceId = masterNode.id;
    cloned.id = prev?.id ?? createLayerId(masterNode.type);

    if (isContainerLayer(cloned) && isContainerLayer(masterNode)) {
      const prevChildren =
        prev && isContainerLayer(prev) ? prev.children : [];
      cloned.children = syncChildrenFromMaster(
        masterNode.children,
        prevChildren,
        overrides
      );
    }

    return applyOverrideToNode(cloned, overrides?.[masterNode.id]);
  });
}

export function syncAllInstances(layers: Layer[]): Layer[] {
  const masters = new Map<string, FrameLayer>();
  for (const layer of flattenLayers(layers)) {
    if (layer.type === 'frame' && layer.isComponent) {
      masters.set(layer.id, layer);
    }
  }
  if (masters.size === 0) return layers;

  return mapLayerTree(layers, (layer) => {
    if (layer.type !== 'instance') return layer;
    const master = masters.get(layer.masterId);
    if (!master) return layer;

    const nextChildren = syncChildrenFromMaster(
      master.children,
      layer.children,
      layer.overrides
    );
    return {
      ...layer,
      width: layer.sizingX === 'fill' ? layer.width : master.width,
      height: layer.sizingY === 'fill' ? layer.height : master.height,
      fill: master.fill,
      stroke: master.stroke,
      fills: master.fills,
      strokes: master.strokes,
      effects: master.effects,
      cornerRadius: master.cornerRadius,
      clipContent: master.clipContent,
      children: nextChildren,
    };
  });
}

export function createComponentFromSelection(
  layerIds: string[]
): FrameLayer | null {
  if (layerIds.length === 0) return null;
  let result: FrameLayer | null = null;
  runCommandBatch(() => {
    const st = useEditorStore.getState();

    if (layerIds.length === 1) {
      const existing = findLayerById(st.scene.layers, layerIds[0]);
      if (existing?.type === 'frame') {
        commitScene((scene) => ({
          ...scene,
          layers: mapLayerTree(scene.layers, (layer) =>
            layer.id === existing.id && layer.type === 'frame'
              ? { ...layer, isComponent: true }
              : layer
          ),
        }));
        result = findLayerById(
          useEditorStore.getState().scene.layers,
          existing.id
        ) as FrameLayer | null;
        return;
      }
    }

    const wrapped = wrapSelectionInFrame(layerIds);
    if (!wrapped) return;

    commitScene((scene) => ({
      ...scene,
      layers: mapLayerTree(scene.layers, (layer) =>
        layer.id === wrapped.id && layer.type === 'frame'
          ? { ...layer, isComponent: true, name: `Компонент ${wrapped.name}` }
          : layer
      ),
    }));

    result = findLayerById(
      useEditorStore.getState().scene.layers,
      wrapped.id
    ) as FrameLayer | null;
  });
  return result;
}

export function createInstance(
  masterId: string,
  x?: number,
  y?: number
): InstanceLayer | null {
  const st = useEditorStore.getState();
  const master = findLayerById(st.scene.layers, masterId);
  if (!master || master.type !== 'frame' || !master.isComponent) return null;

  const instance: InstanceLayer = {
    id: createLayerId('inst'),
    name: `${master.name} (Экземпляр)`,
    type: 'instance',
    masterId: master.id,
    visible: true,
    locked: false,
    x: x ?? master.x + 32,
    y: y ?? master.y + 32,
    rotation: 0,
    scaleX: 1,
    scaleY: 1,
    opacity: 1,
    width: master.width,
    height: master.height,
    fill: master.fill,
    stroke: master.stroke,
    cornerRadius: master.cornerRadius,
    clipContent: master.clipContent,
    overrides: {},
    children: syncChildrenFromMaster(master.children, [], undefined),
  };

  commitScene((scene) => ({
    ...scene,
    layers: updateGroupChildren(scene.layers, st.editingGroupId, (list) => [
      ...list,
      instance,
    ]),
  }));

  useEditorStore.setState({ selectedIds: [instance.id], selectedNode: null });
  return findLayerById(
    useEditorStore.getState().scene.layers,
    instance.id
  ) as InstanceLayer | null;
}

export function setInstanceOverride(
  instanceId: string,
  sourceNodeId: string,
  patch: InstanceOverride
): void {
  commitScene((scene) => ({
    ...scene,
    layers: mapLayerTree(scene.layers, (layer) => {
      if (layer.id !== instanceId || layer.type !== 'instance') return layer;
      const prev = layer.overrides ?? {};
      return {
        ...layer,
        overrides: {
          ...prev,
          [sourceNodeId]: { ...prev[sourceNodeId], ...patch },
        },
      };
    }),
  }));
}

export function resetInstanceOverrides(instanceId: string): void {
  commitScene((scene) => ({
    ...scene,
    layers: mapLayerTree(scene.layers, (layer) =>
      layer.id === instanceId && layer.type === 'instance'
        ? { ...layer, overrides: {} }
        : layer
    ),
  }));
}

function stripSourceIds(nodes: Layer[]): Layer[] {
  return nodes.map((node) => {
    const { sourceId: _s, ...rest } = node;
    const cleaned = rest as Layer;
    if (isContainerLayer(cleaned)) {
      return { ...cleaned, children: stripSourceIds(cleaned.children) } as Layer;
    }
    return cleaned;
  });
}

export function detachInstance(instanceId: string): FrameLayer | null {
  let detachedId: string | null = null;
  commitScene((scene) => ({
    ...scene,
    layers: mapLayerTree(scene.layers, (layer) => {
      if (layer.id !== instanceId || layer.type !== 'instance') return layer;
      detachedId = layer.id;
      const frame: FrameLayer = {
        id: layer.id,
        name: layer.name.replace(/\s*\(Экземпляр\)$/, ''),
        type: 'frame',
        visible: layer.visible,
        locked: layer.locked,
        x: layer.x,
        y: layer.y,
        rotation: layer.rotation,
        scaleX: layer.scaleX,
        scaleY: layer.scaleY,
        opacity: layer.opacity,
        blendMode: layer.blendMode,
        clipMaskId: layer.clipMaskId,
        effects: layer.effects,
        constraints: layer.constraints,
        sizingX: layer.sizingX,
        sizingY: layer.sizingY,
        width: layer.width,
        height: layer.height,
        fill: layer.fill ?? null,
        stroke: layer.stroke ?? null,
        ...(layer.fills ? { fills: layer.fills } : {}),
        ...(layer.strokes ? { strokes: layer.strokes } : {}),
        cornerRadius: layer.cornerRadius,
        clipContent: layer.clipContent ?? true,
        children: stripSourceIds(layer.children),
      };
      return frame;
    }),
  }));
  return detachedId
    ? (findLayerById(useEditorStore.getState().scene.layers, detachedId) as FrameLayer | null)
    : null;
}
