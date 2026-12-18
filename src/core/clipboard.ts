import {
  findArtboardAtPoint,
  findArtboardForLayer,
  findArtboardForSelection,
  getActiveArtboard,
  getLastViewportCenter,
  getSceneArtboards,
} from './artboards';
import { addLayer, createLayerId, runCommandBatch, updateLayers } from './commands';
import {
  cloneLayersWithRemappedRefs,
  findLayerById,
  flattenLayers,
  getLayerWorldMatrix,
  getParentGroupId,
  getParentWorldMatrix,
  getScopeLayers,
  isContainerLayer,
} from './layerTree';
import {
  IDENTITY_MATRIX,
  applyMatrixToPoint,
  decomposeMatrix,
  getLayerMatrix,
  invertMatrix,
  multiplyMatrices,
  type Matrix2D,
} from './math';
import { clonePaint, cloneStroke } from './paint';
import { useEditorStore } from './store';
import { sceneToSvg } from '../export/toSvg';
import { writeSystemClipboardText } from '../platform/io';
import type {
  BaseLayer,
  BlendMode,
  Layer,
  LayerEffects,
  Paint,
  PathLayer,
  StrokeStyle,
} from './types';

export interface CopiedLayerStyle {
  fill: Paint | null;
  stroke: StrokeStyle | null;
  opacity: number;
  fillRule?: 'nonzero' | 'evenodd';
  blendMode?: BlendMode;
  effects?: LayerEffects;
}

interface CopiedArtboardMeta {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

function cloneEffects(effects: LayerEffects): LayerEffects {
  return typeof globalThis.structuredClone === 'function'
    ? globalThis.structuredClone(effects)
    : (JSON.parse(JSON.stringify(effects)) as LayerEffects);
}

let copiedLayers: Layer[] = [];
let copiedSourceArtboard: CopiedArtboardMeta | null = null;
let copiedSourceParentId: string | null = null;
let copiedSourceParentWorldM: Matrix2D = IDENTITY_MATRIX;
let pasteStreak = 0;
let lastPasteArtboardId: string | null = null;
let copiedStyle: CopiedLayerStyle | null = null;

function cloneLayer(layer: Layer): Layer {
  return typeof globalThis.structuredClone === 'function'
    ? globalThis.structuredClone(layer)
    : (JSON.parse(JSON.stringify(layer)) as Layer);
}

function isIdentityMatrix(m: Matrix2D): boolean {
  return (
    Math.abs(m.a - 1) < 1e-6 &&
    Math.abs(m.b) < 1e-6 &&
    Math.abs(m.c) < 1e-6 &&
    Math.abs(m.d - 1) < 1e-6 &&
    Math.abs(m.tx) < 1e-6 &&
    Math.abs(m.ty) < 1e-6
  );
}

function transformLayerBetweenSpaces(
  layer: Layer,
  fromParentWorldM: Matrix2D,
  worldDeltaX: number,
  worldDeltaY: number,
  toParentWorldM: Matrix2D
): Layer {
  if (isIdentityMatrix(fromParentWorldM) && isIdentityMatrix(toParentWorldM)) {
    return {
      ...layer,
      x: layer.x + worldDeltaX,
      y: layer.y + worldDeltaY,
    };
  }
  const worldM = multiplyMatrices(fromParentWorldM, getLayerMatrix(layer));
  const shiftedWorldM: Matrix2D = {
    ...worldM,
    tx: worldM.tx + worldDeltaX,
    ty: worldM.ty + worldDeltaY,
  };
  const nextLocalM = isIdentityMatrix(toParentWorldM)
    ? shiftedWorldM
    : multiplyMatrices(invertMatrix(toParentWorldM), shiftedWorldM);
  const dec = decomposeMatrix(nextLocalM);
  return {
    ...layer,
    x: dec.x,
    y: dec.y,
    rotation: dec.rotation,
    scaleX: dec.scaleX,
    scaleY: dec.scaleY,
  };
}

export function clearClipboard(): void {
  copiedLayers = [];
  copiedSourceArtboard = null;
  copiedSourceParentId = null;
  copiedSourceParentWorldM = IDENTITY_MATRIX;
  pasteStreak = 0;
  lastPasteArtboardId = null;
  copiedStyle = null;
}

export function hasCopiedLayers(): boolean {
  return copiedLayers.length > 0;
}

export function hasCopiedStyle(): boolean {
  return copiedStyle !== null;
}

export function copySelectedLayers(layerIds?: string[]): number {
  const state = useEditorStore.getState();
  const ids = layerIds ?? state.selectedIds;
  if (ids.length === 0) return 0;

  const idSet = new Set(ids);
  const rawTargets = flattenLayers(state.scene.layers).filter((layer) =>
    idSet.has(layer.id)
  );
  if (rawTargets.length === 0) return 0;

  const descendantIds = new Set<string>();
  for (const t of rawTargets) {
    if (isContainerLayer(t)) {
      for (const sub of flattenLayers(t.children)) {
        descendantIds.add(sub.id);
      }
    }
  }
  const targets = rawTargets.filter((t) => !descendantIds.has(t.id));

  const firstParentId = getParentGroupId(state.scene.layers, targets[0].id);
  const allSameParent = targets.every(
    (t) => getParentGroupId(state.scene.layers, t.id) === firstParentId
  );

  if (allSameParent) {
    copiedSourceParentId = firstParentId;
    copiedSourceParentWorldM = firstParentId
      ? getLayerWorldMatrix(state.scene.layers, firstParentId)
      : IDENTITY_MATRIX;
    copiedLayers = targets.map(cloneLayer);
  } else {
    // Mixed parent scopes: normalize all copied roots to world space
    copiedSourceParentId = null;
    copiedSourceParentWorldM = IDENTITY_MATRIX;
    copiedLayers = targets.map((t) => {
      const parentM = getParentWorldMatrix(state.scene.layers, t.id);
      return transformLayerBetweenSpaces(cloneLayer(t), parentM, 0, 0, IDENTITY_MATRIX);
    });
  }

  const detectedAb =
    findArtboardForSelection(
      state.scene,
      targets.map((t) => t.id)
    ) ?? getActiveArtboard(state.scene, state.activeArtboardId);
  copiedSourceArtboard = {
    id: detectedAb.id,
    x: detectedAb.x,
    y: detectedAb.y,
    width: detectedAb.width,
    height: detectedAb.height,
  };
  pasteStreak = 0;
  lastPasteArtboardId = null;

  // Serialize world-space copies so pasting across documents/sessions keeps accurate placement
  const worldLayersForSystem = isIdentityMatrix(copiedSourceParentWorldM)
    ? copiedLayers
    : copiedLayers.map((l) =>
        transformLayerBetweenSpaces(l, copiedSourceParentWorldM, 0, 0, IDENTITY_MATRIX)
      );

  const serialized = JSON.stringify({
    kind: 'locus/layers',
    version: 1,
    layers: worldLayersForSystem,
    sourceArtboard: copiedSourceArtboard,
  });
  void writeSystemClipboardText(serialized)
    .then((wroteNative) => {
      if (wroteNative) return;
      const clipboard = globalThis.navigator?.clipboard;
      if (clipboard && typeof clipboard.writeText === 'function') {
        return clipboard.writeText(serialized).catch(() => {});
      }
    })
    .catch(() => {});

  return copiedLayers.length;
}

function pasteLayerBuffer(
  sourceLayers: Layer[],
  sourceArtboard: CopiedArtboardMeta | null,
  sourceParentId: string | null,
  sourceParentWorldM: Matrix2D,
  opts?: {
    inPlace?: boolean;
    offsetStep?: number;
    updateStreak?: boolean;
  }
): Layer[] {
  if (sourceLayers.length === 0) return [];

  const inPlace = Boolean(opts?.inPlace);
  const offsetStep = opts?.offsetStep ?? 16;
  const state = useEditorStore.getState();
  const artboards = getSceneArtboards(state.scene);
  const activeAb = getActiveArtboard(state.scene, state.activeArtboardId);

  // Determine destination artboard:
  // 1. If the user switched/selected a different artboard than source, paste there.
  // 2. If activeArtboard is still the source artboard, check whether the user panned
  //    the camera over to another artboard (viewport center inside another artboard).
  let destAb = activeAb;
  let switchedByViewport = false;
  if (artboards.length > 1 && sourceArtboard && activeAb.id === sourceArtboard.id) {
    const viewCenter = getLastViewportCenter();
    if (viewCenter) {
      const viewAb = findArtboardAtPoint(state.scene, viewCenter);
      if (viewAb && viewAb.id !== sourceArtboard.id) {
        destAb = viewAb;
        switchedByViewport = true;
      }
    }
  }

  const isCrossArtboard = Boolean(
    sourceArtboard && destAb.id !== sourceArtboard.id
  );

  // If editing a group that sits on a different artboard than destAb, paste at root on destAb.
  let targetParentId = state.editingGroupId;
  if (targetParentId && isCrossArtboard) {
    const groupAb = findArtboardForLayer(state.scene, targetParentId);
    if (groupAb && groupAb.id !== destAb.id) {
      targetParentId = null;
    }
  }

  const artboardDx = isCrossArtboard && sourceArtboard ? destAb.x - sourceArtboard.x : 0;
  const artboardDy = isCrossArtboard && sourceArtboard ? destAb.y - sourceArtboard.y : 0;

  let streakOffset = 0;
  if (!inPlace) {
    if (isCrossArtboard) {
      // First paste onto a new destination artboard lands in the exact corresponding spot (0 shift);
      // repeated pastes onto the same destination artboard cascade by offsetStep.
      const destStreak = lastPasteArtboardId === destAb.id ? pasteStreak : 0;
      streakOffset = destStreak * offsetStep;
    } else {
      streakOffset = (pasteStreak + 1) * offsetStep;
    }
  }

  const worldDx = artboardDx + streakOffset;
  const worldDy = artboardDy + streakOffset;

  const scopePathIds = new Set(
    flattenLayers(state.scene.layers).map((l) => l.id)
  );
  const scopeSiblingIds = new Set(
    getScopeLayers(state.scene.layers, targetParentId).map((l) => l.id)
  );
  const targetParentWorldM = targetParentId
    ? getLayerWorldMatrix(state.scene.layers, targetParentId)
    : IDENTITY_MATRIX;
  const sameParentSpace =
    targetParentId === sourceParentId &&
    !isCrossArtboard &&
    isIdentityMatrix(sourceParentWorldM) === isIdentityMatrix(targetParentWorldM);

  const { clones: remapped } = cloneLayersWithRemappedRefs(
    sourceLayers,
    createLayerId,
    {
      nameSuffix: ' копия',
      offsetX: sameParentSpace && isIdentityMatrix(targetParentWorldM) ? worldDx : 0,
      offsetY: sameParentSpace && isIdentityMatrix(targetParentWorldM) ? worldDy : 0,
      existingLayerIds: scopePathIds,
    }
  );

  const prepared =
    sameParentSpace && isIdentityMatrix(targetParentWorldM)
      ? remapped
      : remapped.map((item) => {
          if (sameParentSpace) {
            const invTarget = invertMatrix(targetParentWorldM);
            const p0 = applyMatrixToPoint(invTarget, { x: 0, y: 0 });
            const p1 = applyMatrixToPoint(invTarget, { x: worldDx, y: worldDy });
            return {
              ...item,
              x: item.x + (p1.x - p0.x),
              y: item.y + (p1.y - p0.y),
            };
          }
          return transformLayerBetweenSpaces(
            item,
            sourceParentWorldM,
            worldDx,
            worldDy,
            targetParentWorldM
          );
        });

  // Для clipMaskId разрешаем ссылку только на маску в том же целевом скоупе
  for (const item of prepared) {
    if (
      item.clipMaskId &&
      !scopeSiblingIds.has(item.clipMaskId) &&
      !prepared.some((p) => p.id === item.clipMaskId)
    ) {
      delete item.clipMaskId;
    }
  }

  const created: Layer[] = [];
  runCommandBatch(() => {
    for (const copy of prepared) {
      created.push(addLayer(copy, { select: false, parentGroupId: targetParentId }));
    }
  });

  if (created.length > 0) {
    useEditorStore.setState({
      selectedIds: created.map((l) => l.id),
      selectedNode: null,
      ...(targetParentId !== state.editingGroupId
        ? { editingGroupId: targetParentId }
        : {}),
      ...(switchedByViewport || destAb.id !== state.activeArtboardId
        ? { activeArtboardId: destAb.id }
        : {}),
    });
    if (opts?.updateStreak !== false && !inPlace) {
      if (isCrossArtboard) {
        pasteStreak = lastPasteArtboardId === destAb.id ? pasteStreak + 1 : 1;
        lastPasteArtboardId = destAb.id;
      } else {
        pasteStreak += 1;
        lastPasteArtboardId = destAb.id;
      }
    }
  }

  return created;
}

export function pasteLayers(opts?: {
  inPlace?: boolean;
  offsetStep?: number;
}): Layer[] {
  return pasteLayerBuffer(
    copiedLayers,
    copiedSourceArtboard,
    copiedSourceParentId,
    copiedSourceParentWorldM,
    { ...opts, updateStreak: true }
  );
}

export function pasteLayersFromJson(
  rawText: string,
  opts?: { inPlace?: boolean; offsetStep?: number }
): Layer[] {
  if (copiedLayers.length > 0) {
    return pasteLayers(opts);
  }
  const trimmed = rawText.trim();
  if (!trimmed.startsWith('{')) return [];
  try {
    const parsed = JSON.parse(trimmed) as {
      kind?: unknown;
      layers?: unknown;
      sourceArtboard?: unknown;
    };
    if (parsed?.kind !== 'locus/layers' || !Array.isArray(parsed.layers) || parsed.layers.length === 0) {
      return [];
    }
    const validLayers = parsed.layers.filter(
      (l): l is Layer =>
        Boolean(l) &&
        typeof l === 'object' &&
        typeof (l as Layer).id === 'string' &&
        typeof (l as Layer).type === 'string'
    );
    if (validLayers.length === 0) return [];
    const rawAb = parsed.sourceArtboard as Partial<CopiedArtboardMeta> | undefined;
    const sourceAb: CopiedArtboardMeta | null =
      rawAb &&
      typeof rawAb.id === 'string' &&
      typeof rawAb.x === 'number' &&
      typeof rawAb.y === 'number' &&
      typeof rawAb.width === 'number' &&
      typeof rawAb.height === 'number'
        ? {
            id: rawAb.id,
            x: rawAb.x,
            y: rawAb.y,
            width: rawAb.width,
            height: rawAb.height,
          }
        : null;
    copiedLayers = validLayers.map(cloneLayer);
    copiedSourceArtboard = sourceAb;
    copiedSourceParentId = null;
    copiedSourceParentWorldM = IDENTITY_MATRIX;
    pasteStreak = 0;
    lastPasteArtboardId = null;
    return pasteLayers(opts);
  } catch {
    return [];
  }
}

export function copyLayerStyle(layerId?: string): CopiedLayerStyle | null {
  const state = useEditorStore.getState();
  const targetId = layerId ?? state.selectedIds[0];
  if (!targetId) return null;

  const layer = findLayerById(state.scene.layers, targetId);
  if (!layer) return null;

  if (layer.type === 'path') {
    copiedStyle = {
      fill: clonePaint(layer.fill),
      stroke: cloneStroke(layer.stroke),
      opacity: layer.opacity,
      fillRule: layer.fillRule,
      blendMode: layer.blendMode,
      effects: layer.effects ? cloneEffects(layer.effects) : undefined,
    };
  } else if (layer.type === 'text') {
    copiedStyle = {
      fill: clonePaint(layer.fill),
      stroke: cloneStroke(layer.stroke ?? null),
      opacity: layer.opacity,
      blendMode: layer.blendMode,
      effects: layer.effects ? cloneEffects(layer.effects) : undefined,
    };
  } else {
    copiedStyle = {
      fill: null,
      stroke: null,
      opacity: layer.opacity,
      blendMode: layer.blendMode,
      effects: layer.effects ? cloneEffects(layer.effects) : undefined,
    };
  }

  return {
    ...copiedStyle,
    fill: clonePaint(copiedStyle.fill),
    stroke: cloneStroke(copiedStyle.stroke),
    ...(copiedStyle.effects ? { effects: cloneEffects(copiedStyle.effects) } : {}),
  };
}

export function pasteLayerStyle(layerIds?: string[]): number {
  if (!copiedStyle) return 0;

  const state = useEditorStore.getState();
  const ids = layerIds ?? state.selectedIds;
  if (ids.length === 0) return 0;

  const idSet = new Set(ids);
  const targets = flattenLayers(state.scene.layers).filter(
    (l) => idSet.has(l.id) && !l.locked
  );
  if (targets.length === 0) return 0;

  const style = copiedStyle;
  updateLayers(
    targets.map((t) => t.id),
    (layer) => {
      const common: Pick<BaseLayer, 'opacity' | 'blendMode' | 'effects'> = {
        opacity: style.opacity,
        blendMode: style.blendMode ?? 'normal',
      };
      if (style.effects) {
        common.effects = cloneEffects(style.effects);
      } else {
        common.effects = undefined;
      }

      if (layer.type === 'path') {
        const nextPath: PathLayer = {
          ...layer,
          ...common,
          fill: clonePaint(style.fill),
          stroke: cloneStroke(style.stroke),
          ...(style.fillRule ? { fillRule: style.fillRule } : {}),
        };
        return nextPath;
      }
      if (layer.type === 'text') {
        return {
          ...layer,
          ...common,
          ...(style.fill !== null ? { fill: clonePaint(style.fill) } : {}),
          stroke: cloneStroke(style.stroke),
        };
      }
      return {
        ...layer,
        ...common,
      };
    }
  );

  if (targets.some((t) => t.type === 'path')) {
    useEditorStore.setState({
      defaultFill: clonePaint(style.fill),
      defaultStroke: cloneStroke(style.stroke),
    });
  }

  return targets.length;
}

export async function copySelectionAsSvg(
  layerIds?: string[]
): Promise<string | null> {
  const state = useEditorStore.getState();
  const ids = layerIds ?? state.selectedIds;
  if (ids.length === 0) return null;

  const svg = await sceneToSvg(state.scene, {
    layerIds: ids,
    includeBackground: false,
  });

  let copied = await writeSystemClipboardText(svg);
  if (!copied && typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(svg);
      copied = true;
    } catch {
      copied = false;
    }
  }

  if (!copied && typeof document !== 'undefined') {
    const ta = document.createElement('textarea');
    ta.value = svg;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    ta.style.pointerEvents = 'none';
    document.body.appendChild(ta);
    ta.select();
    try {
      document.execCommand('copy');
    } finally {
      document.body.removeChild(ta);
    }
  }

  return svg;
}

export function isLocusClipboardText(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed.startsWith('{')) return false;
  try {
    const parsed = JSON.parse(trimmed) as { kind?: unknown; layers?: unknown };
    return parsed?.kind === 'locus/layers' && Array.isArray(parsed.layers);
  } catch {
    return false;
  }
}

export function extractSvgMarkupFromClipboard(text: string): string | null {
  if (!text) return null;
  let cleaned = text.replace(/^\uFEFF/, '').trim();
  if (!cleaned || isLocusClipboardText(cleaned)) return null;

  // Снимаем обёртку markdown code fence (например ```svg ... ``` или хвостовой ```)
  cleaned = cleaned
    .replace(/^```(?:svg|xml|html)?[ \t]*\r?\n/i, '')
    .replace(/(?:\r?\n)?```[ \t]*$/, '')
    .trim();

  while (cleaned.length > 0) {
    const prev = cleaned;
    cleaned = cleaned
      .replace(/^\s+/, '')
      .replace(/^<\?xml[\s\S]*?\?>/i, '')
      .replace(/^<!DOCTYPE(?:\s+[^[>]*(?:\[[\s\S]*?\])?)?\s*>/i, '')
      .replace(/^<!--[\s\S]*?-->/, '');
    if (cleaned === prev) break;
  }

  while (cleaned.length > 0) {
    const prev = cleaned;
    cleaned = cleaned.replace(/\s+$/, '').replace(/<!--[\s\S]*?-->$/, '');
    if (cleaned === prev) break;
  }

  if (!/^<svg(?:\s|>)/i.test(cleaned) || !/<\/svg>$/i.test(cleaned)) {
    return null;
  }
  return cleaned;
}
