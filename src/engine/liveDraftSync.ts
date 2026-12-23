import {
  findLayerById,
  findLayerPath,
  flattenLayers,
  mapLayerTree,
} from '../core/layerTree';
import { IDENTITY_MATRIX } from '../core/math';
import { isGradientPaint } from '../core/paint';
import { resolvePerformanceConfig } from '../core/performance';
import { useSettingsStore } from '../core/settings';
import { useEditorStore } from '../core/store';
import type { Layer, PathLayer, TextLayer } from '../core/types';
import { resolveLayerLocalBBox } from './geometryBounds';
import type { SmartGuideLine } from './snapping';
import {
  applyLayerMatrixToItem,
  applyPathStyleToPaperItem,
  buildTextLayerItem,
  toPaperColor,
} from './sync';
import type { ToolContext } from './tools/types';

export function rebuildTextLayerItemInPlace(
  ctx: ToolContext,
  textLayer: TextLayer,
  effectiveLayers: Layer[]
): void {
  const item = ctx.getItemMap().get(textLayer.id);
  if (!item || item.children.some((c) => c instanceof ctx.scope.Raster)) {
    return;
  }
  const rebuilt = buildTextLayerItem(ctx.scope, textLayer, false, effectiveLayers);
  ctx.scope.activate();
  item.removeChildren();
  item.addChildren(rebuilt.removeChildren());
  rebuilt.remove();
}

interface StashedShadow {
  shadowBlur: number;
  shadowColor: paper.Color | null;
}

interface DragLodSession {
  hiddenItems: Map<paper.Item, boolean>;
  stashedShadows: Map<paper.Item, StashedShadow>;
}

const dragLodSessions = new WeakMap<paper.PaperScope, DragLodSession>();

function getOrCreateDragLodSession(scope: paper.PaperScope): DragLodSession {
  let session = dragLodSessions.get(scope);
  if (!session) {
    session = {
      hiddenItems: new Map(),
      stashedShadows: new Map(),
    };
    dragLodSessions.set(scope, session);
  }
  return session;
}

function stashItemShadows(item: paper.Item, session: DragLodSession): void {
  if (!session.stashedShadows.has(item) && (item.shadowBlur > 0 || item.shadowColor)) {
    session.stashedShadows.set(item, {
      shadowBlur: item.shadowBlur,
      shadowColor: item.shadowColor,
    });
    item.shadowBlur = 0;
    item.shadowColor = null;
  }
  if (item.children) {
    for (const child of item.children) {
      stashItemShadows(child, session);
    }
  }
}

function countLayerAnchors(layer: Layer): number {
  if (layer.type === 'path') {
    let total = 0;
    for (const sp of layer.subpaths) {
      total += sp.anchors.length;
    }
    return total;
  }
  if (layer.type === 'group' || layer.type === 'frame' || layer.type === 'instance') {
    let total = 0;
    for (const child of layer.children) {
      total += countLayerAnchors(child);
    }
    return total;
  }
  return 1;
}

export function endDragLod(ctx: ToolContext): void {
  const session = dragLodSessions.get(ctx.scope);
  if (!session) return;
  for (const [item, wasVisible] of session.hiddenItems.entries()) {
    if (item.project) {
      item.visible = wasVisible;
    }
  }
  for (const [item, shadow] of session.stashedShadows.entries()) {
    if (item.project) {
      item.shadowBlur = shadow.shadowBlur;
      item.shadowColor = shadow.shadowColor;
    }
  }
  session.hiddenItems.clear();
  session.stashedShadows.clear();
  dragLodSessions.delete(ctx.scope);
}

export function applyDraftToPaper(
  ctx: ToolContext,
  overrides: Map<string, Partial<Layer>>,
  guides: SmartGuideLine[] | null = null
): void {
  const itemMap = ctx.getItemMap();
  const layers = useEditorStore.getState().scene.layers;
  const perf = resolvePerformanceConfig(
    useSettingsStore.getState().settings.performanceMode
  );

  let isTransformDrag = false;
  let totalAnchors = 0;
  for (const [layerId, patch] of overrides.entries()) {
    if (
      'x' in patch ||
      'y' in patch ||
      'rotation' in patch ||
      'scaleX' in patch ||
      'scaleY' in patch ||
      'width' in patch ||
      'height' in patch
    ) {
      isTransformDrag = true;
    }
    const base = findLayerById(layers, layerId);
    if (base) {
      totalAnchors += countLayerAnchors(base);
    }
  }

  const useWireframeLod =
    isTransformDrag &&
    (overrides.size >= perf.dragLodLayerThreshold ||
      totalAnchors > perf.dragLodAnchorThreshold);
  const suppressShadows = isTransformDrag && perf.suppressDragShadows;
  const session =
    useWireframeLod || suppressShadows
      ? getOrCreateDragLodSession(ctx.scope)
      : null;

  for (const [layerId, patch] of overrides.entries()) {
    const base = findLayerById(layers, layerId);
    const item = itemMap.get(layerId);
    if (!base || !item) continue;
    item.data = { ...item.data, draftDirty: true };

    if (session && useWireframeLod) {
      if (!session.hiddenItems.has(item)) {
        session.hiddenItems.set(item, item.visible);
      }
      item.visible = false;
      continue;
    }

    if (session && suppressShadows) {
      stashItemShadows(item, session);
    }

    const merged = { ...base, ...patch } as Layer;
    applyLayerMatrixToItem(ctx.scope, item, merged);

    if (
      merged.type === 'path' &&
      ('fill' in patch ||
        'stroke' in patch ||
        isGradientPaint(merged.fill) ||
        isGradientPaint(merged.stroke?.color))
    ) {
      const isRasterWrapper =
        item instanceof ctx.scope.Group &&
        item.children.some((c) => c instanceof ctx.scope.Raster);
      if (!isRasterWrapper) {
        applyPathStyleToPaperItem(
          ctx.scope,
          item,
          merged as PathLayer,
          undefined,
          item instanceof ctx.scope.Group ? IDENTITY_MATRIX : undefined
        );
      }
    } else if (
      merged.type === 'text' &&
      ('boxWidth' in patch || 'boxHeight' in patch || 'underline' in patch ||
        'fontSize' in patch ||
        'spans' in patch ||
        (merged.pathId &&
          ('pathOffset' in patch ||
            'pathBaselineOffset' in patch ||
            'align' in patch ||
            'pathFlip' in patch)))
    ) {
      rebuildTextLayerItemInPlace(ctx, merged as TextLayer, layers);
    } else if (
      merged.type === 'text' &&
      ('fill' in patch ||
        'stroke' in patch ||
        isGradientPaint(merged.fill) ||
        isGradientPaint(merged.stroke?.color))
    ) {
      const localBox = resolveLayerLocalBBox(merged, layers);
      for (const child of item.children) {
        if (child instanceof ctx.scope.PointText) {
          const m = child.matrix;
          const childM = { a: m.a, b: m.b, c: m.c, d: m.d, tx: m.tx, ty: m.ty };
          if (child.data?.textPass === 'stroke') {
            if (merged.stroke) {
              child.strokeColor = toPaperColor(ctx.scope, merged.stroke.color, localBox, childM);
            }
          } else {
            child.fillColor = toPaperColor(ctx.scope, merged.fill, localBox, childM);
          }
        }
      }
    }

    const parentItem = item.parent;
    if (parentItem) {
      for (const sibling of parentItem.children) {
        if (sibling.data?.isClipGroup && sibling.data?.maskId === layerId) {
          const clipMaskItem = sibling.children[0];
          if (clipMaskItem) {
            applyLayerMatrixToItem(ctx.scope, clipMaskItem, merged);
          }
        }
      }
    }
  }

  // Синхронизируем текст на кривой при перетаскивании опорного контура или его группы
  const attachedTexts = flattenLayers(layers).filter(
    (l): l is TextLayer =>
      l.type === 'text' &&
      Boolean(l.pathId) &&
      l.visible &&
      !overrides.has(l.id) &&
      (overrides.has(l.pathId!) ||
        findLayerPath(layers, l.pathId!)?.some((p) => overrides.has(p.id)) === true)
  );
  if (attachedTexts.length > 0) {
    const effectiveLayers = mapLayerTree(layers, (n) => {
      const p = overrides.get(n.id);
      return p ? ({ ...n, ...p } as Layer) : n;
    });
    for (const txt of attachedTexts) {
      rebuildTextLayerItemInPlace(ctx, txt, effectiveLayers);
    }
  }

  ctx.redrawOverlay({
    draftOverrides: overrides,
    dragLodActive: useWireframeLod,
    marquee: null,
    guides,
  });
  ctx.scope.view.update();
}

export function restoreDraftToPaper(
  ctx: ToolContext,
  draftOverrides: Map<string, Partial<Layer>>
): void {
  if (draftOverrides.size === 0) return;
  const restore = new Map<string, Partial<Layer>>();
  const layers = useEditorStore.getState().scene.layers;
  for (const id of draftOverrides.keys()) {
    const orig = findLayerById(layers, id);
    if (orig) restore.set(id, orig);
  }
  if (restore.size > 0) {
    applyDraftToPaper(ctx, restore);
  }
}
