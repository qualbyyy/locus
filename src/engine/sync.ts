import { getAsset, getAssetImageElement } from '../core/assets';
import { resolveEffectiveFontStyle } from '../core/fonts';
import {
  findLayerById,
  findLayerPath,
  getParentWorldMatrix,
} from '../core/layerTree';
import {
  IDENTITY_MATRIX,
  applyMatrixToPoint,
  clamp,
  computeLayerLocalBBox,
  computeSubPathsBBox,
  getImageLocalCropRect,
  getLayerMatrix,
  isFullImageCrop,
  type LayerTransform,
  type Matrix2D,
} from '../core/math';
import {
  hasCustomStrokeGeometry,
  normalizeGradientStops,
  resolveGradientEndpoints,
  resolveLayerFills,
  resolveLayerStrokes,
  sanitizeDashArray,
} from '../core/paint';
import type {
  BBox,
  FrameLayer,
  GroupLayer,
  ImageLayer,
  InstanceLayer,
  Layer,
  Paint,
  PathLayer,
  Scene,
  StrokeEntry,
  SubPath,
  TextLayer,
} from '../core/types';
import { buildRoundedRectSubPath } from './geometry';
import { computeLocalStrokeGeometry } from './strokeGeometry';
import {
  commitActiveEffectCacheKeys,
  getOrRenderEffectRaster,
} from './effects/rasterEffectCache';
import {
  colorWithOpacity,
  hasActiveColorAdjust,
  hasRasterEffects,
  resolveEffectivePathGeometry,
} from './effects';
import {
  computeTextOnPathLocalBBox,
  computeTextOnPathPlacements,
  resolveHostPathLayer,
} from './textOnPath';
import { applyTextTransform, layoutTextLayer, underlineRect } from './textLayout';

export function applyLayerMatrixToItem(
  scope: paper.PaperScope,
  item: paper.Item,
  transform: LayerTransform
): void {
  item.applyMatrix = false;
  item.pivot = new scope.Point(0, 0);
  const m = getLayerMatrix(transform);
  item.matrix = new scope.Matrix(m.a, m.b, m.c, m.d, m.tx, m.ty);
}

export function buildPaperPathFromSubPaths(
  scope: paper.PaperScope,
  subpaths: SubPath[],
  fillRule: 'nonzero' | 'evenodd',
  layerId?: string
): paper.PathItem {
  if (subpaths.length === 0) {
    const empty = new scope.Path({ applyMatrix: false });
    empty.fillRule = fillRule;
    if (layerId) {
      empty.data = { layerId, subpathIndex: 0 };
    }
    return empty;
  }

  const paths = subpaths.map((sp, subpathIndex) => {
    const segments = sp.anchors.map(
      (anchor) =>
        new scope.Segment(
          new scope.Point(anchor.x, anchor.y),
          new scope.Point(anchor.handleIn.x, anchor.handleIn.y),
          new scope.Point(anchor.handleOut.x, anchor.handleOut.y)
        )
    );
    const path = new scope.Path({
      segments,
      closed: sp.closed,
      applyMatrix: false,
    });
    if (layerId) {
      path.data = { layerId, subpathIndex };
    }
    return path;
  });

  if (paths.length === 1) {
    const single = paths[0];
    single.fillRule = fillRule;
    return single;
  }

  const compound = new scope.CompoundPath({
    children: paths,
    fillRule,
    applyMatrix: false,
  });
  if (layerId) {
    compound.data = { layerId };
  }
  return compound;
}

export function toPaperColor(
  scope: paper.PaperScope,
  paint: Paint | null | undefined,
  box: BBox,
  matrix: Matrix2D = IDENTITY_MATRIX
): paper.Color | null {
  if (!paint) return null;
  if (typeof paint === 'string') {
    return new scope.Color(paint);
  }
  const stops = normalizeGradientStops(paint.stops).map((s) => {
    const c = new scope.Color(s.color);
    if (s.opacity !== undefined) {
      c.alpha = clamp(s.opacity, 0, 1);
    }
    return new scope.GradientStop(c, s.offset);
  });
  const { origin, destination } = resolveGradientEndpoints(paint, box);
  const worldOrigin = applyMatrixToPoint(matrix, origin);
  const worldDestination = applyMatrixToPoint(matrix, destination);
  const gradient = new scope.Gradient();
  gradient.stops = stops;
  gradient.radial = paint.kind === 'radial';
  return new scope.Color(
    gradient,
    new scope.Point(worldOrigin.x, worldOrigin.y),
    new scope.Point(worldDestination.x, worldDestination.y)
  );
}

function buildStrokePaperItems(
  scope: paper.PaperScope,
  subpaths: SubPath[],
  fillRule: 'nonzero' | 'evenodd',
  layerId: string,
  entry: StrokeEntry,
  localBox: BBox,
  paintMatrix: Matrix2D,
  strokeIndex: number
): paper.Item[] {
  const stroke = entry.stroke;
  const opacity = clamp(entry.opacity, 0, 1);
  if (!hasCustomStrokeGeometry(stroke)) {
    const sItem = buildPaperPathFromSubPaths(scope, subpaths, fillRule, layerId);
    sItem.fillColor = null;
    sItem.strokeColor = toPaperColor(scope, stroke.color, localBox, paintMatrix);
    sItem.strokeWidth = stroke.width;
    sItem.strokeCap = stroke.lineCap ?? 'round';
    sItem.strokeJoin = stroke.lineJoin ?? 'round';
    sItem.dashArray = sanitizeDashArray(stroke.dashArray) ?? [];
    sItem.dashOffset = stroke.dashOffset ?? 0;
    sItem.opacity = opacity;
    sItem.data = {
      layerId,
      strokeIndex,
      strokePaintKind: 'stroke',
    };
    return [sItem];
  }

  const geom = computeLocalStrokeGeometry(subpaths, fillRule, stroke);
  const items: paper.Item[] = [];

  if (geom.filledStrokeSubPaths.length > 0) {
    const bandItem = buildPaperPathFromSubPaths(
      scope,
      geom.filledStrokeSubPaths,
      'evenodd',
      layerId
    );
    bandItem.fillColor = toPaperColor(scope, stroke.color, localBox, paintMatrix);
    bandItem.strokeColor = null;
    bandItem.opacity = opacity;
    bandItem.data = {
      layerId,
      strokeIndex,
      strokePaintKind: 'fill',
    };
    items.push(bandItem);
  }

  if (geom.centerStrokeSubPaths.length > 0) {
    const lineItem = buildPaperPathFromSubPaths(
      scope,
      geom.centerStrokeSubPaths,
      fillRule,
      layerId
    );
    lineItem.fillColor = null;
    lineItem.strokeColor = toPaperColor(scope, stroke.color, localBox, paintMatrix);
    lineItem.strokeWidth = stroke.width;
    lineItem.strokeCap = stroke.lineCap ?? 'round';
    lineItem.strokeJoin = stroke.lineJoin ?? 'round';
    lineItem.dashArray = sanitizeDashArray(stroke.dashArray) ?? [];
    lineItem.dashOffset = stroke.dashOffset ?? 0;
    lineItem.opacity = opacity;
    lineItem.data = {
      layerId,
      strokeIndex,
      strokePaintKind: 'stroke',
    };
    items.push(lineItem);
  }

  if (geom.markerFillSubPaths.length > 0) {
    const markerItem = buildPaperPathFromSubPaths(
      scope,
      geom.markerFillSubPaths,
      'nonzero',
      layerId
    );
    markerItem.fillColor = toPaperColor(scope, stroke.color, localBox, paintMatrix);
    markerItem.strokeColor = null;
    markerItem.opacity = opacity;
    markerItem.data = {
      layerId,
      strokeIndex,
      strokePaintKind: 'fill',
    };
    items.push(markerItem);
  }

  return items;
}

export function applyPathStyleToPaperItem(
  scope: paper.PaperScope,
  item: paper.Item,
  layer: PathLayer,
  box?: BBox,
  itemMatrix?: Matrix2D
): void {
  const isExtrudeGroup =
    item instanceof scope.Group &&
    !item.data?.isMultiPaintStack &&
    item.children.length > 0;
  const target = isExtrudeGroup ? item.children[item.children.length - 1] : item;
  const resolvedBox =
    box ?? computeSubPathsBBox(resolveEffectivePathGeometry(layer).subpaths);
  const effectiveMatrix =
    itemMatrix ?? (isExtrudeGroup ? IDENTITY_MATRIX : getLayerMatrix(layer));

  const visibleFills = resolveLayerFills(layer).filter((f) => f.visible);
  const visibleStrokes = resolveLayerStrokes(layer).filter(
    (s) => s.visible && s.stroke.width > 0
  );

  if (target instanceof scope.Group && target.data?.isMultiPaintStack) {
    for (const child of target.children) {
      const fillIdx = child.data?.fillIndex;
      if (typeof fillIdx === 'number') {
        const f = visibleFills[fillIdx];
        if (!f) continue;
        child.fillColor = toPaperColor(scope, f.paint, resolvedBox, effectiveMatrix);
        child.strokeColor = null;
        child.opacity = clamp(f.opacity, 0, 1);
        continue;
      }
      const strokeIdx = child.data?.strokeIndex;
      if (typeof strokeIdx === 'number') {
        const s = visibleStrokes[strokeIdx];
        if (!s) continue;
        if (child.data?.strokePaintKind === 'fill') {
          child.fillColor = toPaperColor(
            scope,
            s.stroke.color,
            resolvedBox,
            effectiveMatrix
          );
          child.strokeColor = null;
        } else {
          child.fillColor = null;
          child.strokeColor = toPaperColor(
            scope,
            s.stroke.color,
            resolvedBox,
            effectiveMatrix
          );
          child.strokeWidth = s.stroke.width;
          child.strokeCap = s.stroke.lineCap ?? 'round';
          child.strokeJoin = s.stroke.lineJoin ?? 'round';
          child.dashArray = sanitizeDashArray(s.stroke.dashArray) ?? [];
          child.dashOffset = s.stroke.dashOffset ?? 0;
        }
        child.opacity = clamp(s.opacity, 0, 1);
      }
    }
    return;
  }

  const primaryFill = visibleFills[0];
  const primaryStroke = visibleStrokes[0];

  target.fillColor = toPaperColor(
    scope,
    primaryFill ? primaryFill.paint : null,
    resolvedBox,
    effectiveMatrix
  );
  if (primaryStroke) {
    target.strokeColor = toPaperColor(
      scope,
      primaryStroke.stroke.color,
      resolvedBox,
      effectiveMatrix
    );
    target.strokeWidth = primaryStroke.stroke.width;
    target.strokeCap = primaryStroke.stroke.lineCap ?? 'round';
    target.strokeJoin = primaryStroke.stroke.lineJoin ?? 'round';
    target.dashArray = sanitizeDashArray(primaryStroke.stroke.dashArray) ?? [];
    target.dashOffset = primaryStroke.stroke.dashOffset ?? 0;
    (target as unknown as { paintOrder?: string }).paintOrder =
      layer.paintOrder === 'stroke' ? 'stroke' : 'fill';
  } else {
    target.strokeColor = null;
    target.dashArray = [];
    target.dashOffset = 0;
    (target as unknown as { paintOrder?: string }).paintOrder = 'fill';
  }
}

function buildPathLayerItem(
  scope: paper.PaperScope,
  layer: PathLayer,
  isActiveMask: boolean,
  outlineMode: boolean
): paper.Item {
  const { subpaths, extrudeFaces } = resolveEffectivePathGeometry(layer);
  const frontItem = buildPaperPathFromSubPaths(
    scope,
    subpaths,
    layer.fillRule,
    layer.id
  );

  if (isActiveMask) {
    frontItem.fillColor = null;
    frontItem.strokeColor = null;
    frontItem.opacity = clamp(layer.opacity, 0, 1);
    frontItem.visible = layer.visible;
    frontItem.data = { ...frontItem.data, layerId: layer.id };
    applyLayerMatrixToItem(scope, frontItem, layer);
    return frontItem;
  }

  if (outlineMode) {
    frontItem.fillColor = null;
    frontItem.strokeColor = new scope.Color('#2563eb');
    frontItem.strokeWidth = 1;
    frontItem.opacity = clamp(layer.opacity, 0, 1);
    frontItem.visible = layer.visible;
    frontItem.data = { ...frontItem.data, layerId: layer.id };
    applyLayerMatrixToItem(scope, frontItem, layer);
    return frontItem;
  }

  const localBox = computeSubPathsBBox(subpaths);
  const visibleFills = resolveLayerFills(layer).filter((f) => f.visible);
  const visibleStrokes = resolveLayerStrokes(layer).filter(
    (s) => s.visible && s.stroke.width > 0
  );
  const hasCustomStroke = visibleStrokes.some((s) =>
    hasCustomStrokeGeometry(s.stroke)
  );
  const useMultiPaintStack =
    visibleFills.length > 1 || visibleStrokes.length > 1 || hasCustomStroke;
  const paintMatrix =
    extrudeFaces.length > 0 || useMultiPaintStack
      ? IDENTITY_MATRIX
      : getLayerMatrix(layer);

  let frontStyled: paper.Item = frontItem;
  if (useMultiPaintStack) {
    const stackChildren: paper.Item[] = [];
    const appendFills = () => {
      visibleFills.forEach((f, fillIndex) => {
        const fItem = buildPaperPathFromSubPaths(
          scope,
          subpaths,
          layer.fillRule,
          layer.id
        );
        fItem.fillColor = toPaperColor(scope, f.paint, localBox, paintMatrix);
        fItem.strokeColor = null;
        fItem.opacity = clamp(f.opacity, 0, 1);
        fItem.data = { layerId: layer.id, fillIndex };
        stackChildren.push(fItem);
      });
    };
    const appendStrokes = () => {
      visibleStrokes.forEach((s, strokeIndex) => {
        const strokeItems = buildStrokePaperItems(
          scope,
          subpaths,
          layer.fillRule,
          layer.id,
          s,
          localBox,
          paintMatrix,
          strokeIndex
        );
        stackChildren.push(...strokeItems);
      });
    };
    if (layer.paintOrder === 'stroke') {
      appendStrokes();
      appendFills();
    } else {
      appendFills();
      appendStrokes();
    }
    frontItem.remove();
    frontStyled = new scope.Group({
      children: stackChildren,
      applyMatrix: false,
      data: { layerId: layer.id, isMultiPaintStack: true },
    });
  } else {
    applyPathStyleToPaperItem(scope, frontItem, layer, localBox, paintMatrix);
  }

  let item: paper.Item = frontStyled;
  if (extrudeFaces.length > 0) {
    const faceItems = extrudeFaces.map((face) => {
      const fItem = buildPaperPathFromSubPaths(
        scope,
        face.subpaths,
        face.subpaths.length > 1 ? 'evenodd' : 'nonzero'
      );
      fItem.fillColor = new scope.Color(face.fill);
      fItem.strokeColor = null;
      return fItem;
    });
    item = new scope.Group({
      children: [...faceItems, frontStyled],
      applyMatrix: false,
    });
  }

  item.opacity = clamp(layer.opacity, 0, 1);
  item.blendMode = layer.blendMode ?? 'normal';
  item.visible = layer.visible;
  item.data = { ...item.data, layerId: layer.id };
  applyLayerMatrixToItem(scope, item, layer);
  return item;
}

function appendTextPointPair(
  scope: paper.PaperScope,
  group: paper.Group,
  layer: TextLayer,
  content: string,
  opts: {
    point: paper.Point;
    justification: TextLayer['align'];
    localBox: BBox;
    matrix?: paper.Matrix;
    tracking?: number;
  }
): void {
  const createItem = (): paper.PointText => {
    const item = new scope.PointText({
      content,
      point: opts.point,
      fontFamily: layer.fontFamily,
      fontWeight: String(layer.fontWeight),
      fontSize: layer.fontSize,
      justification: opts.justification === 'justify' ? 'left' : opts.justification,
      applyMatrix: false,
    });
    item.fontStyle = resolveEffectiveFontStyle(layer.fontFamily, layer.fontStyle);
    if (opts.tracking && Math.abs(opts.tracking) > 1e-4) {
      item.tracking = opts.tracking;
    }
    if (opts.matrix) {
      item.pivot = new scope.Point(0, 0);
      item.matrix = opts.matrix;
    }
    return item;
  };

  const toItemMatrix = (item: paper.PointText): Matrix2D => {
    const m = item.matrix;
    return { a: m.a, b: m.b, c: m.c, d: m.d, tx: m.tx, ty: m.ty };
  };

  if (layer.stroke && layer.stroke.width > 0) {
    const strokeItem = createItem();
    strokeItem.fillColor = null;
    strokeItem.strokeColor = toPaperColor(
      scope,
      layer.stroke.color,
      opts.localBox,
      toItemMatrix(strokeItem)
    );
    strokeItem.strokeWidth = layer.stroke.width;
    strokeItem.strokeCap = layer.stroke.lineCap ?? 'round';
    strokeItem.strokeJoin = layer.stroke.lineJoin ?? 'round';
    strokeItem.dashArray = sanitizeDashArray(layer.stroke.dashArray) ?? [];
    strokeItem.dashOffset = layer.stroke.dashOffset ?? 0;
    strokeItem.data = { textPass: 'stroke' };
    group.addChild(strokeItem);
  }

  const fillItem = createItem();
  fillItem.fillColor = toPaperColor(
    scope,
    layer.fill,
    opts.localBox,
    toItemMatrix(fillItem)
  );
  fillItem.strokeColor = null;
  fillItem.data = { textPass: 'fill' };
  group.addChild(fillItem);
}

export function buildTextLayerItem(
  scope: paper.PaperScope,
  layer: TextLayer,
  isEditing: boolean,
  sceneLayers: Layer[]
): paper.Group {
  const group = new scope.Group({ applyMatrix: false });
  const hostPath = resolveHostPathLayer(sceneLayers, layer.pathId);

  if (hostPath) {
    const transformedLayer =
      layer.textTransform && layer.textTransform !== 'none'
        ? { ...layer, content: applyTextTransform(layer.content, layer.textTransform) }
        : layer;
    const localBox = computeTextOnPathLocalBBox(transformedLayer, hostPath, sceneLayers);
    const placements = computeTextOnPathPlacements(
      transformedLayer,
      hostPath,
      undefined,
      sceneLayers
    );
    scope.activate();

    const hasStroke = Boolean(layer.stroke && layer.stroke.width > 0);
    const strokePass: paper.PointText[] = [];
    const fillPass: paper.PointText[] = [];

    for (const p of placements) {
      const m = new scope.Matrix().translate(p.x, p.y).rotate(p.angleDeg, new scope.Point(0, 0));
      const tempGroup = new scope.Group({ applyMatrix: false });
      appendTextPointPair(scope, tempGroup, layer, p.char, {
        point: new scope.Point(0, 0),
        justification: 'center',
        localBox,
        matrix: m,
      });
      for (const child of tempGroup.removeChildren()) {
        if (child instanceof scope.PointText) {
          if (hasStroke && child.data?.textPass === 'stroke') {
            strokePass.push(child);
          } else {
            fillPass.push(child);
          }
        }
      }
      tempGroup.remove();
    }

    // Отрисовываем все обводки до заливок (paint-order: stroke fill), чтобы буквы не перекрывались соседней обводкой.
    for (const item of strokePass) group.addChild(item);
    for (const item of fillPass) group.addChild(item);

    group.opacity = clamp(layer.opacity, 0, 1);
    group.blendMode = layer.blendMode ?? 'normal';
    group.visible = isEditing ? false : layer.visible;
    group.data = { layerId: layer.id };
    applyLayerMatrixToItem(scope, group, layer);
    return group;
  }

  const layout = layoutTextLayer(layer);
  const localBox = computeLayerLocalBBox(layer);
  if (layer.boxWidth) {
    const clip = new scope.Path.Rectangle(new scope.Rectangle(layout.boxX, 0, layout.width, layout.height));
    clip.clipMask = true;
    group.addChild(clip);
  }
  const fillPass: paper.Item[] = [];
  for (const line of layout.lines) {
    for (const run of line.runs) {
      const style = { ...layer, ...run };
      const parts = run.letterSpacing ? run.clusters : [run];
      for (const part of parts) {
        appendTextPointPair(scope, group, style, part.text, {
          point: new scope.Point(part.x, run.baselineY), justification: 'left', localBox,
        });
        const fill = group.lastChild;
        fill.remove();
        fillPass.push(fill);
      }
      if (run.underline) {
        const rect = underlineRect(run);
        const bar = new scope.Path.Rectangle(new scope.Rectangle(rect.x, rect.y, rect.width, rect.height));
        bar.fillColor = toPaperColor(scope, run.fill, localBox);
        fillPass.push(bar);
      }
    }
  }
  group.addChildren(fillPass);

  group.opacity = clamp(layer.opacity, 0, 1);
  group.blendMode = layer.blendMode ?? 'normal';
  group.visible = isEditing ? false : layer.visible;
  group.data = { layerId: layer.id };
  applyLayerMatrixToItem(scope, group, layer);
  return group;
}

function buildScaledImageRaster(
  scope: paper.PaperScope,
  entry: { objectUrl: string; naturalWidth: number; naturalHeight: number },
  decodedEl: HTMLImageElement | null | undefined,
  layer: ImageLayer
): paper.Raster {
  const raster = decodedEl
    ? new scope.Raster(decodedEl)
    : new scope.Raster(entry.objectUrl);
  raster.applyMatrix = false;
  raster.position = new scope.Point(0, 0);

  const applyRasterScale = (w: number, h: number) => {
    raster.scaling = new scope.Point(
      layer.width / Math.max(1, w),
      layer.height / Math.max(1, h)
    );
  };

  const initialW = decodedEl
    ? decodedEl.naturalWidth || entry.naturalWidth
    : raster.width || entry.naturalWidth;
  const initialH = decodedEl
    ? decodedEl.naturalHeight || entry.naturalHeight
    : raster.height || entry.naturalHeight;
  applyRasterScale(initialW, initialH);

  if (!raster.loaded) {
    raster.onLoad = () => {
      if (!raster.project) return;
      applyRasterScale(
        raster.width || entry.naturalWidth,
        raster.height || entry.naturalHeight
      );
      scope.view?.update();
    };
  }
  return raster;
}

function buildImageLayerItem(
  scope: paper.PaperScope,
  layer: ImageLayer,
  isCropping = false
): paper.Item {
  const cropRect = getImageLocalCropRect(layer);
  const hasCrop = Boolean(layer.crop && !isFullImageCrop(layer.crop));
  const entry = getAsset(layer.assetId);
  if (!entry) {
    const rect = new scope.Path.Rectangle(
      new scope.Rectangle(cropRect.x, cropRect.y, cropRect.width, cropRect.height)
    );
    rect.applyMatrix = false;
    rect.fillColor = new scope.Color('#f0ece3');
    rect.strokeColor = new scope.Color('#dfd9ce');
    rect.strokeWidth = 1;
    rect.opacity = clamp(layer.opacity, 0, 1);
    rect.visible = layer.visible;
    rect.data = { layerId: layer.id };
    applyLayerMatrixToItem(scope, rect, layer);
    return rect;
  }

  const group = new scope.Group({ applyMatrix: false });
  const hitBox = isCropping
    ? { x: -layer.width / 2, y: -layer.height / 2, width: layer.width, height: layer.height }
    : cropRect;
  const hitRect = new scope.Path.Rectangle(
    new scope.Rectangle(hitBox.x, hitBox.y, hitBox.width, hitBox.height)
  );
  hitRect.applyMatrix = false;
  hitRect.fillColor = new scope.Color(0, 0, 0, 0.0001);
  group.addChild(hitRect);

  const decodedEl = getAssetImageElement(layer.assetId);
  if (isCropping) {
    const underlay = buildScaledImageRaster(scope, entry, decodedEl, layer);
    underlay.opacity = 0.35;
    group.addChild(underlay);

    const clipPath = new scope.Path.Rectangle(
      new scope.Rectangle(cropRect.x, cropRect.y, cropRect.width, cropRect.height)
    );
    clipPath.applyMatrix = false;
    clipPath.clipMask = true;
    const brightRaster = buildScaledImageRaster(scope, entry, decodedEl, layer);
    const clipGroup = new scope.Group({
      children: [clipPath, brightRaster],
      clipped: true,
      applyMatrix: false,
    });
    group.addChild(clipGroup);
  } else if (hasCrop) {
    const clipPath = new scope.Path.Rectangle(
      new scope.Rectangle(cropRect.x, cropRect.y, cropRect.width, cropRect.height)
    );
    clipPath.applyMatrix = false;
    clipPath.clipMask = true;
    const raster = buildScaledImageRaster(scope, entry, decodedEl, layer);
    const clipGroup = new scope.Group({
      children: [clipPath, raster],
      clipped: true,
      applyMatrix: false,
    });
    group.addChild(clipGroup);
  } else {
    const raster = buildScaledImageRaster(scope, entry, decodedEl, layer);
    group.addChild(raster);
  }

  group.opacity = clamp(layer.opacity, 0, 1);
  group.blendMode = layer.blendMode ?? 'normal';
  group.visible = layer.visible;
  group.data = { layerId: layer.id };
  applyLayerMatrixToItem(scope, group, layer);
  return group;
}

function wrapWithRasterEffects(
  scope: paper.PaperScope,
  layer: Layer,
  item: paper.Item,
  isEditingText: boolean,
  sceneLayers?: Layer[],
  skipRasterize = false,
  effectMaxDim = 2048,
  activeEffectKeys?: Set<string>
): { item: paper.Item; effectCacheKey: string | null } {
  const eff = layer.effects;
  if (!eff || !hasRasterEffects(eff)) {
    return { item, effectCacheKey: null };
  }

  const needsRasterize =
    !skipRasterize &&
    ((eff.blur !== undefined && eff.blur > 0.1) ||
      Boolean(eff.motionBlur && eff.motionBlur.amount > 0.1) ||
      Boolean(eff.innerShadow) ||
      Boolean(eff.innerGlow) ||
      Boolean(eff.feather && eff.feather.radius > 0.1) ||
      Boolean(eff.grain && eff.grain.intensity > 0.5) ||
      Boolean(
        eff.posterize &&
          eff.posterize.levels >= 2 &&
          eff.posterize.levels < 16
      ) ||
      Boolean(eff.duotone && eff.duotone.intensity > 0.01) ||
      hasActiveColorAdjust(eff.colorAdjust) ||
      Boolean(eff.dropShadow && eff.outerGlow));

  if (needsRasterize) {
    const rendered = getOrRenderEffectRaster(
      layer,
      effectMaxDim,
      sceneLayers,
      activeEffectKeys
    );
    if (rendered) {
      activeEffectKeys?.add(rendered.key);
      const box =
        layer.type === 'text' && layer.pathId && sceneLayers
          ? (() => {
              const host = resolveHostPathLayer(sceneLayers, layer.pathId);
              return host
                ? computeTextOnPathLocalBBox(layer, host, sceneLayers)
                : computeLayerLocalBBox(layer);
            })()
          : computeLayerLocalBBox(layer);
      const hitRect = new scope.Path.Rectangle(
        new scope.Rectangle(box.x, box.y, Math.max(1, box.width), Math.max(1, box.height))
      );
      hitRect.applyMatrix = false;
      hitRect.fillColor = new scope.Color(0, 0, 0, 0.0001);

      const raster = new scope.Raster(rendered.canvas);
      raster.applyMatrix = false;
      raster.position = new scope.Point(rendered.centerX, rendered.centerY);
      if (rendered.scale !== 1) {
        raster.scaling = new scope.Point(1 / rendered.scale, 1 / rendered.scale);
      }

      let children: paper.Item[];
      if (
        layer.type === 'group' ||
        layer.type === 'frame' ||
        layer.type === 'instance'
      ) {
        item.opacity = 0.0001;
        item.matrix = new scope.Matrix();
        children = [item, hitRect, raster];
      } else {
        item.remove();
        children = [hitRect, raster];
      }

      const group = new scope.Group({
        children,
        applyMatrix: false,
      });
      group.opacity = clamp(layer.opacity, 0, 1);
      group.blendMode = layer.blendMode ?? 'normal';
      group.visible = isEditingText ? false : layer.visible;
      group.data = { layerId: layer.id };
      applyLayerMatrixToItem(scope, group, layer);
      return { item: group, effectCacheKey: rendered.key };
    }
  }

  if (eff.dropShadow) {
    item.shadowColor = new scope.Color(
      colorWithOpacity(eff.dropShadow.color, eff.dropShadow.opacity)
    );
    item.shadowBlur = eff.dropShadow.blur * 1.8;
    item.shadowOffset = new scope.Point(
      eff.dropShadow.offsetX,
      eff.dropShadow.offsetY
    );
  } else if (eff.outerGlow) {
    item.shadowColor = new scope.Color(
      colorWithOpacity(eff.outerGlow.color, eff.outerGlow.opacity)
    );
    item.shadowBlur = eff.outerGlow.blur * 1.8;
    item.shadowOffset = new scope.Point(0, 0);
  }

  return { item, effectCacheKey: null };
}

export interface SyncSceneOptions {
  editingTextLayerId?: string | null;
  editingTextDraft?: { layerId: string; content: string } | null;
  outlineMode?: boolean;
  editingGroupId?: string | null;
  croppingImageId?: string | null;
  effectMaxDim?: number;
  forceRebuild?: boolean;
}

interface CachedLayerRecord {
  layer: Layer;
  item: paper.Item;
  contextSig: string;
  hostPathRef: Layer | null;
  hostMatrixSig: string;
  effectCacheKey: string | null;
  descendantIds: string[];
}

interface SceneSyncCache {
  records: Map<string, CachedLayerRecord>;
}

interface SyncPassContext {
  prevRecords: Map<string, CachedLayerRecord>;
  nextRecords: Map<string, CachedLayerRecord>;
  claimedIds: Set<string>;
  activeEffectKeys: Set<string>;
  effectMaxDim: number;
  forceRebuild: boolean;
}

const sceneSyncCacheMap = new WeakMap<paper.Layer, SceneSyncCache>();

export function clearSyncSceneCache(sceneLayer: paper.Layer): void {
  sceneSyncCacheMap.delete(sceneLayer);
}

function getHostPathInfo(
  layer: Layer,
  sceneLayers: Layer[]
): { hostPathRef: Layer | null; hostMatrixSig: string } {
  if (layer.type !== 'text' || !layer.pathId) {
    return { hostPathRef: null, hostMatrixSig: '' };
  }
  const host = resolveHostPathLayer(sceneLayers, layer.pathId);
  if (!host) return { hostPathRef: null, hostMatrixSig: 'missing' };
  const parent = getParentWorldMatrix(sceneLayers, host.id);
  return {
    hostPathRef: host,
    hostMatrixSig: `${host.x},${host.y},${host.rotation},${host.scaleX},${host.scaleY}|pm${parent.a},${parent.b},${parent.c},${parent.d},${parent.tx},${parent.ty}`,
  };
}

function collectDescendantIds(layer: Layer): string[] {
  const ids: string[] = [];
  const visit = (children: Layer[]) => {
    for (const child of children) {
      ids.push(child.id);
      if (child.type === 'group' || child.type === 'frame' || child.type === 'instance') {
        visit(child.children);
      }
    }
  };
  if (layer.type === 'group' || layer.type === 'frame' || layer.type === 'instance') {
    visit(layer.children);
  }
  return ids;
}

function canPatchLeafInPlace(prev: Layer, next: Layer): boolean {
  if (prev.type !== next.type) return false;
  if (prev.effects !== next.effects || prev.clipMaskId !== next.clipMaskId) {
    return false;
  }
  if (prev.type === 'path' && next.type === 'path') {
    return (
      prev.subpaths === next.subpaths &&
      prev.fill === next.fill &&
      prev.stroke === next.stroke &&
      prev.fills === next.fills &&
      prev.strokes === next.strokes &&
      prev.fillRule === next.fillRule &&
      (prev.paintOrder ?? 'fill') === (next.paintOrder ?? 'fill') &&
      Boolean(prev.isClipMask) === Boolean(next.isClipMask)
    );
  }
  if (prev.type === 'text' && next.type === 'text') {
    if (prev.pathId || next.pathId) return false;
    return (
      prev.content === next.content &&
      prev.fontFamily === next.fontFamily &&
      prev.fontSize === next.fontSize &&
      prev.fontWeight === next.fontWeight &&
      prev.fontFaceId === next.fontFaceId &&
      prev.fontAxes === next.fontAxes &&
      prev.fontStyle === next.fontStyle &&
      prev.textTransform === next.textTransform &&
      prev.align === next.align &&
      prev.lineHeight === next.lineHeight &&
      prev.letterSpacing === next.letterSpacing &&
      prev.boxWidth === next.boxWidth &&
      prev.boxHeight === next.boxHeight &&
      prev.underline === next.underline &&
      prev.spans === next.spans &&
      prev.fill === next.fill &&
      prev.stroke === next.stroke &&
      prev.fills === next.fills &&
      prev.strokes === next.strokes
    );
  }
  if (prev.type === 'image' && next.type === 'image') {
    const sameCrop =
      prev.crop === next.crop ||
      (Boolean(prev.crop) &&
        Boolean(next.crop) &&
        prev.crop!.x === next.crop!.x &&
        prev.crop!.y === next.crop!.y &&
        prev.crop!.width === next.crop!.width &&
        prev.crop!.height === next.crop!.height);
    return (
      prev.assetId === next.assetId &&
      prev.width === next.width &&
      prev.height === next.height &&
      sameCrop
    );
  }
  return false;
}

function canReuseContainerShell(prev: Layer, next: Layer): boolean {
  if (prev.type !== next.type) return false;
  if (prev.effects !== next.effects || prev.clipMaskId !== next.clipMaskId) {
    return false;
  }
  // Reconcile changed children individually. A clipped shell also owns its mask.
  if ('children' in prev && 'children' in next && prev.children !== next.children &&
      next.clipMaskId) return false;
  if (prev.type === 'group' && next.type === 'group') {
    return !hasRasterEffects(next.effects);
  }
  if (
    (prev.type === 'frame' && next.type === 'frame') ||
    (prev.type === 'instance' && next.type === 'instance')
  ) {
    return (
      !hasRasterEffects(next.effects) &&
      prev.width === next.width &&
      prev.height === next.height &&
      prev.fill === next.fill &&
      prev.stroke === next.stroke &&
      prev.fills === next.fills &&
      prev.strokes === next.strokes &&
      prev.cornerRadius === next.cornerRadius &&
      (prev.clipContent ?? true) === (next.clipContent ?? true) &&
      (prev.type === 'frame' && next.type === 'frame'
        ? Boolean(prev.isComponent) === Boolean(next.isComponent)
        : true)
    );
  }
  return false;
}

function buildGroupLayerItem(
  scope: paper.PaperScope,
  layer: GroupLayer,
  itemMap: Map<string, paper.Item>,
  options: SyncSceneOptions,
  insideActiveGroup: boolean,
  editingAncestorIds: Set<string>,
  dimmed: boolean,
  sceneLayers: Layer[],
  pass: SyncPassContext,
  contextSig: string
): paper.Item {
  const prev = pass.prevRecords.get(layer.id);
  const isAlive = Boolean(
    !pass.forceRebuild &&
      prev &&
      prev.item.project === scope.project &&
      prev.item.parent &&
      !prev.item.data?.draftDirty &&
      prev.contextSig === contextSig &&
      canReuseContainerShell(prev.layer, layer)
  );

  const group = isAlive && prev && prev.item instanceof scope.Group
    ? prev.item
    : new scope.Group({ applyMatrix: false });

  if (isAlive && prev) {
    pass.claimedIds.add(layer.id);
  }

  syncLayerListToContainer(
    scope,
    group,
    layer.children,
    itemMap,
    options,
    insideActiveGroup || layer.id === options.editingGroupId,
    editingAncestorIds,
    sceneLayers,
    pass,
    0
  );
  group.opacity = clamp(layer.opacity, 0, 1) * (dimmed ? 0.35 : 1);
  group.blendMode = layer.blendMode ?? 'normal';
  group.visible = layer.visible;
  group.data = { layerId: layer.id };
  applyLayerMatrixToItem(scope, group, layer);
  if (options.outlineMode) {
    pass.nextRecords.set(layer.id, {
      layer,
      item: group,
      contextSig,
      hostPathRef: null,
      hostMatrixSig: '',
      effectCacheKey: null,
      descendantIds: collectDescendantIds(layer),
    });
    return group;
  }
  const isEditingBranch =
    layer.id === options.editingGroupId || editingAncestorIds.has(layer.id);
  const wrappedRes = wrapWithRasterEffects(
    scope,
    layer,
    group,
    false,
    sceneLayers,
    isEditingBranch,
    pass.effectMaxDim,
    pass.activeEffectKeys
  );
  if (wrappedRes.item !== group && dimmed) {
    wrappedRes.item.opacity = clamp(layer.opacity, 0, 1) * 0.35;
  }
  pass.nextRecords.set(layer.id, {
    layer,
    item: wrappedRes.item,
    contextSig,
    hostPathRef: null,
    hostMatrixSig: '',
    effectCacheKey: wrappedRes.effectCacheKey,
    descendantIds: collectDescendantIds(layer),
  });
  return wrappedRes.item;
}

function buildFrameLayerItem(
  scope: paper.PaperScope,
  layer: FrameLayer | InstanceLayer,
  itemMap: Map<string, paper.Item>,
  options: SyncSceneOptions,
  insideActiveGroup: boolean,
  editingAncestorIds: Set<string>,
  dimmed: boolean,
  sceneLayers: Layer[],
  pass: SyncPassContext,
  contextSig: string
): paper.Item {
  const shouldClip = layer.clipContent ?? true;
  const prev = pass.prevRecords.get(layer.id);
  const isAlive = Boolean(
    !pass.forceRebuild &&
      prev &&
      prev.item.project === scope.project &&
      prev.item.parent &&
      !prev.item.data?.draftDirty &&
      prev.contextSig === contextSig &&
      canReuseContainerShell(prev.layer, layer)
  );

  let group: paper.Group;
  let childrenTarget: paper.Group;
  let prefixCount = 1;

  if (isAlive && prev && prev.item instanceof scope.Group) {
    group = prev.item;
    pass.claimedIds.add(layer.id);
    if (shouldClip) {
      const clippedChild = group.children.find(
        (c) => c instanceof scope.Group && c.data?.isFrameChildrenTarget
      ) as paper.Group | undefined;
      if (clippedChild) {
        childrenTarget = clippedChild;
        prefixCount = 1;
      } else {
        group.removeChildren();
        childrenTarget = setupFreshFrameShell(scope, group, layer, options);
        prefixCount = shouldClip ? 1 : 1;
      }
    } else {
      childrenTarget = group;
      prefixCount = 1;
    }
  } else {
    group = new scope.Group({ applyMatrix: false });
    childrenTarget = setupFreshFrameShell(scope, group, layer, options);
    prefixCount = 1;
  }

  syncLayerListToContainer(
    scope,
    childrenTarget,
    layer.children,
    itemMap,
    options,
    insideActiveGroup || layer.id === options.editingGroupId,
    editingAncestorIds,
    sceneLayers,
    pass,
    prefixCount
  );

  group.opacity = clamp(layer.opacity, 0, 1) * (dimmed ? 0.35 : 1);
  group.blendMode = layer.blendMode ?? 'normal';
  group.visible = layer.visible;
  group.data = { layerId: layer.id };
  applyLayerMatrixToItem(scope, group, layer);
  const isEditingBranch =
    layer.id === options.editingGroupId || editingAncestorIds.has(layer.id);
  const wrappedRes = options.outlineMode
    ? { item: group, effectCacheKey: null }
    : wrapWithRasterEffects(
        scope,
        layer,
        group,
        false,
        sceneLayers,
        isEditingBranch,
        pass.effectMaxDim,
        pass.activeEffectKeys
      );
  if (wrappedRes.item !== group && dimmed) {
    wrappedRes.item.opacity = clamp(layer.opacity, 0, 1) * 0.35;
  }
  pass.nextRecords.set(layer.id, {
    layer,
    item: wrappedRes.item,
    contextSig,
    hostPathRef: null,
    hostMatrixSig: '',
    effectCacheKey: wrappedRes.effectCacheKey,
    descendantIds: collectDescendantIds(layer),
  });
  return wrappedRes.item;
}

function setupFreshFrameShell(
  scope: paper.PaperScope,
  group: paper.Group,
  layer: FrameLayer | InstanceLayer,
  options: SyncSceneOptions
): paper.Group {
  const localBox: BBox = {
    x: -layer.width / 2,
    y: -layer.height / 2,
    width: layer.width,
    height: layer.height,
  };
  const rectSubPath = buildRoundedRectSubPath(
    layer.width,
    layer.height,
    layer.cornerRadius ?? 0
  );

  const bgPath = buildPaperPathFromSubPaths(scope, [rectSubPath], 'nonzero');
  bgPath.data = { isFrameBg: true };
  const frameStrokeItems: paper.Item[] = [];
  if (options.outlineMode) {
    bgPath.fillColor = null;
    bgPath.strokeColor = new scope.Color(
      layer.type === 'instance' || (layer.type === 'frame' && layer.isComponent)
        ? '#a855f7'
        : '#2563eb'
    );
    bgPath.strokeWidth = 0.75;
  } else {
    bgPath.fillColor = layer.fill
      ? toPaperColor(scope, layer.fill, localBox)
      : new scope.Color(0, 0, 0, 0);
    const frameStrokes = resolveLayerStrokes(layer).filter(
      (s) => s.visible && s.stroke.width > 0
    );
    const hasCustomFrameStroke =
      frameStrokes.length > 1 ||
      frameStrokes.some((s) => hasCustomStrokeGeometry(s.stroke));
    if (!hasCustomFrameStroke && frameStrokes.length === 1) {
      const s = frameStrokes[0].stroke;
      bgPath.strokeColor = toPaperColor(scope, s.color, localBox);
      bgPath.strokeWidth = s.width;
      bgPath.strokeCap = s.lineCap ?? 'round';
      bgPath.strokeJoin = s.lineJoin ?? 'round';
      bgPath.dashArray = sanitizeDashArray(s.dashArray) ?? [];
      bgPath.dashOffset = s.dashOffset ?? 0;
    } else if (hasCustomFrameStroke) {
      frameStrokes.forEach((entry, idx) => {
        const items = buildStrokePaperItems(
          scope,
          [rectSubPath],
          'nonzero',
          layer.id,
          entry,
          localBox,
          IDENTITY_MATRIX,
          idx
        );
        frameStrokeItems.push(...items);
      });
    }
  }
  group.addChild(bgPath);
  for (const sItem of frameStrokeItems) {
    group.addChild(sItem);
  }

  const shouldClip = layer.clipContent ?? true;
  if (shouldClip) {
    const childrenTarget = new scope.Group({ applyMatrix: false, clipped: true });
    childrenTarget.data = { isFrameChildrenTarget: true };
    const clipPath = buildPaperPathFromSubPaths(scope, [rectSubPath], 'nonzero');
    clipPath.clipMask = true;
    clipPath.data = { isFrameClipMask: true };
    childrenTarget.addChild(clipPath);
    group.addChild(childrenTarget);
    return childrenTarget;
  }
  return group;
}

function reuseContainerSubtreeCache(
  record: CachedLayerRecord,
  itemMap: Map<string, paper.Item>,
  pass: SyncPassContext
): void {
  pass.claimedIds.add(record.layer.id);
  pass.nextRecords.set(record.layer.id, record);
  if (record.effectCacheKey) {
    pass.activeEffectKeys.add(record.effectCacheKey);
  }
  for (const descId of record.descendantIds) {
    const descRec = pass.prevRecords.get(descId);
    if (descRec) {
      pass.claimedIds.add(descId);
      pass.nextRecords.set(descId, descRec);
      itemMap.set(descId, descRec.item);
      if (descRec.effectCacheKey) {
        pass.activeEffectKeys.add(descRec.effectCacheKey);
      }
    }
  }
}

function buildPaperItemForLayer(
  scope: paper.PaperScope,
  layer: Layer,
  maskIds: Set<string>,
  itemMap: Map<string, paper.Item>,
  options: SyncSceneOptions,
  insideActiveGroup: boolean,
  editingAncestorIds: Set<string>,
  sceneLayers: Layer[],
  pass: SyncPassContext
): paper.Item {
  const dimmed =
    editingAncestorIds.size > 0 &&
    !insideActiveGroup &&
    !editingAncestorIds.has(layer.id);

  const outlineMode = Boolean(options.outlineMode);
  const editingTextLayerId = options.editingTextLayerId;
  const isActiveMask = maskIds.has(layer.id);
  const isLivePathEditing =
    layer.type === 'text' &&
    Boolean(layer.pathId) &&
    options.editingTextDraft?.layerId === layer.id;
  const isEditing =
    layer.type === 'text' && !isLivePathEditing && editingTextLayerId === layer.id;
  const isEditingBranch =
    layer.id === options.editingGroupId || editingAncestorIds.has(layer.id);
  const isContainer =
    layer.type === 'group' || layer.type === 'frame' || layer.type === 'instance';

  const isCroppingImage =
    layer.type === 'image' && options.croppingImageId === layer.id;

  // Для контейнеров включаем флаги активного редактирования внутри сцены, чтобы при входе/выходе из группы, текста или кропа не брать кэш целиком.
  const editingDraft = options.editingTextDraft;
  const editingDraftLayer = editingDraft
    ? findLayerById(sceneLayers, editingDraft.layerId)
    : null;
  const editingDraftIsPathText = Boolean(
    editingDraftLayer && editingDraftLayer.type === 'text' && editingDraftLayer.pathId
  );
  const containerEditSig = isContainer
    ? `|eg${options.editingGroupId ?? ''}|ci${options.croppingImageId ?? ''}|et${editingTextLayerId ?? ''}|ed${editingDraft?.layerId ?? ''}:${editingDraftIsPathText ? (editingDraft?.content ?? '') : ''}`
    : '';

  const contextSig = [
    `o${outlineMode ? 1 : 0}`,
    `d${dimmed ? 1 : 0}`,
    `m${isActiveMask ? 1 : 0}`,
    `eb${isEditingBranch ? 1 : 0}`,
    `ie${isEditing ? 1 : 0}`,
    `ci${isCroppingImage ? 1 : 0}`,
    `ld${isLivePathEditing ? options.editingTextDraft?.content ?? '' : ''}`,
    `md${pass.effectMaxDim}`,
    containerEditSig,
  ].join('|');

  const { hostPathRef, hostMatrixSig } = getHostPathInfo(layer, sceneLayers);
  const prev = pass.prevRecords.get(layer.id);
  const isPrevAlive = Boolean(
    !pass.forceRebuild &&
      prev &&
      prev.item.project === scope.project &&
      prev.item.parent &&
      !prev.item.data?.draftDirty
  );

  // Быстрый путь O(1): ссылка на Layer и контекст полностью совпадают.
  if (
    isPrevAlive &&
    prev &&
    prev.layer === layer &&
    prev.contextSig === contextSig &&
    prev.hostPathRef === hostPathRef &&
    prev.hostMatrixSig === hostMatrixSig
  ) {
    reuseContainerSubtreeCache(prev, itemMap, pass);
    return prev.item;
  }

  // Быстрый путь патча листа: изменились только трансформация/прозрачность/видимость/blendMode.
  if (
    isPrevAlive &&
    prev &&
    prev.contextSig === contextSig &&
    prev.hostPathRef === hostPathRef &&
    prev.hostMatrixSig === hostMatrixSig &&
    canPatchLeafInPlace(prev.layer, layer)
  ) {
    const item = prev.item;
    applyLayerMatrixToItem(scope, item, layer);
    item.opacity = clamp(layer.opacity, 0, 1) * (dimmed ? 0.35 : 1);
    item.visible = isEditing ? false : layer.visible;
    if (!outlineMode && !isActiveMask) {
      item.blendMode = layer.blendMode ?? 'normal';
    }
    if (
      layer.type === 'path' &&
      !prev.effectCacheKey &&
      !outlineMode &&
      !isActiveMask &&
      ((layer.fill && typeof layer.fill !== 'string') ||
        (layer.stroke?.color && typeof layer.stroke.color !== 'string'))
    ) {
      applyPathStyleToPaperItem(
        scope,
        item,
        layer,
        undefined,
        item instanceof scope.Group ? IDENTITY_MATRIX : undefined
      );
    }
    pass.claimedIds.add(layer.id);
    if (prev.effectCacheKey) {
      pass.activeEffectKeys.add(prev.effectCacheKey);
    }
    pass.nextRecords.set(layer.id, {
      ...prev,
      layer,
    });
    return item;
  }

  if (layer.type === 'group') {
    return buildGroupLayerItem(
      scope,
      layer,
      itemMap,
      options,
      insideActiveGroup,
      editingAncestorIds,
      dimmed,
      sceneLayers,
      pass,
      contextSig
    );
  }

  if (layer.type === 'frame' || layer.type === 'instance') {
    return buildFrameLayerItem(
      scope,
      layer,
      itemMap,
      options,
      insideActiveGroup,
      editingAncestorIds,
      dimmed,
      sceneLayers,
      pass,
      contextSig
    );
  }

  let item: paper.Item;
  let effectCacheKey: string | null = null;

  if (layer.type === 'path') {
    const built = buildPathLayerItem(scope, layer, isActiveMask, outlineMode);
    if (isActiveMask || outlineMode) {
      item = built;
    } else {
      const wrapped = wrapWithRasterEffects(
        scope,
        layer,
        built,
        false,
        sceneLayers,
        false,
        pass.effectMaxDim,
        pass.activeEffectKeys
      );
      item = wrapped.item;
      effectCacheKey = wrapped.effectCacheKey;
    }
  } else if (layer.type === 'text') {
    const renderLayer = isLivePathEditing
      ? { ...layer, content: options.editingTextDraft!.content }
      : layer;
    const built = buildTextLayerItem(scope, renderLayer, isEditing, sceneLayers);
    if (outlineMode) {
      for (const child of built.children) {
        if (child instanceof scope.PointText) {
          child.fillColor = null;
          child.strokeColor = new scope.Color('#2563eb');
          child.strokeWidth = 0.75;
        }
      }
      item = built;
    } else {
      const wrapped = wrapWithRasterEffects(
        scope,
        renderLayer,
        built,
        isEditing,
        sceneLayers,
        false,
        pass.effectMaxDim,
        pass.activeEffectKeys
      );
      item = wrapped.item;
      effectCacheKey = wrapped.effectCacheKey;
    }
  } else {
    const built = buildImageLayerItem(scope, layer, isCroppingImage);
    if (outlineMode) {
      const cropRect = getImageLocalCropRect(layer);
      const box = new scope.Path.Rectangle(
        new scope.Rectangle(
          cropRect.x,
          cropRect.y,
          cropRect.width,
          cropRect.height
        )
      );
      box.applyMatrix = false;
      box.fillColor = null;
      box.strokeColor = new scope.Color('#2563eb');
      box.strokeWidth = 1;
      box.visible = layer.visible;
      box.data = { layerId: layer.id };
      applyLayerMatrixToItem(scope, box, layer);
      built.remove();
      item = box;
    } else {
      const wrapped = wrapWithRasterEffects(
        scope,
        layer,
        built,
        false,
        sceneLayers,
        isCroppingImage,
        pass.effectMaxDim,
        pass.activeEffectKeys
      );
      item = wrapped.item;
      effectCacheKey = wrapped.effectCacheKey;
    }
  }

  if (dimmed) {
    item.opacity *= 0.35;
  }

  pass.nextRecords.set(layer.id, {
    layer,
    item,
    contextSig,
    hostPathRef,
    hostMatrixSig,
    effectCacheKey,
    descendantIds: [],
  });
  return item;
}

function syncLayerListToContainer(
  scope: paper.PaperScope,
  container: paper.Layer | paper.Group,
  layers: Layer[],
  itemMap: Map<string, paper.Item>,
  options: SyncSceneOptions,
  insideActiveGroup: boolean,
  editingAncestorIds: Set<string>,
  sceneLayers: Layer[],
  pass: SyncPassContext,
  prefixCount: number
): void {
  const layersById = new Map(layers.map((layer) => [layer.id, layer]));
  const maskIds = new Set<string>();

  for (const layer of layers) {
    if (layer.type === 'path' && layer.isClipMask) {
      maskIds.add(layer.id);
    }
    if (layer.clipMaskId && layersById.get(layer.clipMaskId)?.type === 'path') {
      maskIds.add(layer.clipMaskId);
    }
  }

  const desiredChildren: paper.Item[] = [];
  let activeClipGroup: paper.Group | null = null;
  let activeClipMaskId: string | null = null;

  for (const layer of layers) {
    const item = buildPaperItemForLayer(
      scope,
      layer,
      maskIds,
      itemMap,
      options,
      insideActiveGroup,
      editingAncestorIds,
      sceneLayers,
      pass
    );
    itemMap.set(layer.id, item);

    const maskLayer = layer.clipMaskId ? layersById.get(layer.clipMaskId) : undefined;
    if (maskLayer && maskLayer.type === 'path') {
      if (!activeClipGroup || activeClipMaskId !== maskLayer.id) {
        const clipMaskItem = buildPaperPathFromSubPaths(
          scope,
          maskLayer.subpaths,
          maskLayer.fillRule
        );
        clipMaskItem.data = { isInternalClipMask: true, maskLayerId: maskLayer.id };
        applyLayerMatrixToItem(scope, clipMaskItem, maskLayer);

        activeClipGroup = new scope.Group({
          children: [clipMaskItem],
          clipped: true,
          applyMatrix: false,
        });
        activeClipGroup.data = { isClipGroup: true, maskId: maskLayer.id };
        desiredChildren.push(activeClipGroup);
        activeClipMaskId = maskLayer.id;
      }
      if (item.parent !== activeClipGroup) {
        activeClipGroup.addChild(item);
      }
    } else {
      activeClipGroup = null;
      activeClipMaskId = null;
      desiredChildren.push(item);
    }
  }

  for (let i = 0; i < desiredChildren.length; i += 1) {
    const targetIdx = prefixCount + i;
    const child = desiredChildren[i];
    if (container.children[targetIdx] !== child) {
      container.insertChild(targetIdx, child);
    }
  }

  while (container.children.length > prefixCount + desiredChildren.length) {
    const last = container.lastChild;
    if (!last) break;
    last.remove();
  }
}

export function syncSceneToPaper(
  scope: paper.PaperScope,
  sceneLayer: paper.Layer,
  scene: Scene,
  options?: SyncSceneOptions
): Map<string, paper.Item> {
  scope.activate();
  sceneLayer.activate();

  const forceRebuild = Boolean(options?.forceRebuild);
  const existingCache = sceneSyncCacheMap.get(sceneLayer);
  const prevRecords =
    !forceRebuild && existingCache ? existingCache.records : new Map<string, CachedLayerRecord>();

  if (forceRebuild || !existingCache) {
    sceneLayer.removeChildren();
  }

  const pass: SyncPassContext = {
    prevRecords,
    nextRecords: new Map<string, CachedLayerRecord>(),
    claimedIds: new Set<string>(),
    activeEffectKeys: new Set<string>(),
    effectMaxDim: options?.effectMaxDim ?? 2048,
    forceRebuild,
  };

  const itemMap = new Map<string, paper.Item>();
  const editingPath = options?.editingGroupId
    ? findLayerPath(scene.layers, options.editingGroupId)
    : null;
  const editingAncestorIds = new Set(
    editingPath ? editingPath.map((l) => l.id) : []
  );

  syncLayerListToContainer(
    scope,
    sceneLayer,
    scene.layers,
    itemMap,
    options ?? {},
    false,
    editingAncestorIds,
    scene.layers,
    pass,
    0
  );

  for (const [id, rec] of prevRecords.entries()) {
    if (!pass.claimedIds.has(id) && rec.item.parent) {
      rec.item.remove();
    }
  }

  sceneSyncCacheMap.set(sceneLayer, { records: pass.nextRecords });
  commitActiveEffectCacheKeys(sceneLayer, pass.activeEffectKeys);

  return itemMap;
}
