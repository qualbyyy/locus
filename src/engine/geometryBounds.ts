import { getParentWorldMatrix } from '../core/layerTree';
import {
  applyMatrixToPoint,
  computeLayerBBoxWithMatrix,
  computeLayerLocalBBox,
  computeSubPathsBBox,
  getLayerMatrix,
  multiplyMatrices,
  type Matrix2D,
} from '../core/math';
import { resolveLayerStrokes } from '../core/paint';
import type { BBox, Layer } from '../core/types';
import { resolveEffectivePathGeometry } from './effects';
import { buildRoundedRectSubPath } from './geometry';
import { computeLocalStrokeGeometry } from './strokeGeometry';
import { computeTextOnPathLocalBBox, resolveHostPathLayer } from './textOnPath';

export function resolveLayerLocalBBox(
  layer: Layer,
  sceneLayers: Layer[],
  opts?: { effectivePath?: boolean }
): BBox {
  if (opts?.effectivePath && layer.type === 'path') {
    const eff = resolveEffectivePathGeometry(layer);
    if (eff.extrudeFaces.length > 0) {
      return computeSubPathsBBox([
        ...eff.subpaths,
        ...eff.extrudeFaces.flatMap((f) => f.subpaths),
      ]);
    }
    return computeSubPathsBBox(eff.subpaths);
  }
  if (layer.type === 'text' && layer.pathId) {
    const hostPath = resolveHostPathLayer(sceneLayers, layer.pathId);
    if (hostPath) {
      return computeTextOnPathLocalBBox(layer, hostPath, sceneLayers);
    }
  }
  return computeLayerLocalBBox(layer);
}

export function resolveLayerWorldBBox(
  layer: Layer,
  parentM: Matrix2D,
  sceneLayers: Layer[]
): BBox {
  if (layer.type === 'path') {
    const eff = resolveEffectivePathGeometry(layer);
    const hasCustomGeom =
      eff.subpaths !== layer.subpaths || eff.extrudeFaces.length > 0;
    if (hasCustomGeom) {
      const allSubpaths = [
        ...eff.subpaths,
        ...eff.extrudeFaces.flatMap((f) => f.subpaths),
      ];
      const localBox = computeSubPathsBBox(allSubpaths);
      const worldM = multiplyMatrices(parentM, getLayerMatrix(layer));
      const corners = [
        applyMatrixToPoint(worldM, { x: localBox.x, y: localBox.y }),
        applyMatrixToPoint(worldM, { x: localBox.x + localBox.width, y: localBox.y }),
        applyMatrixToPoint(worldM, {
          x: localBox.x + localBox.width,
          y: localBox.y + localBox.height,
        }),
        applyMatrixToPoint(worldM, { x: localBox.x, y: localBox.y + localBox.height }),
      ];
      const xs = corners.map((c) => c.x);
      const ys = corners.map((c) => c.y);
      const minX = Math.min(...xs);
      const minY = Math.min(...ys);
      return {
        x: minX,
        y: minY,
        width: Math.max(...xs) - minX,
        height: Math.max(...ys) - minY,
      };
    }
  }
  if (layer.type === 'text' && layer.pathId) {
    const hostPath = resolveHostPathLayer(sceneLayers, layer.pathId);
    if (hostPath) {
      const localBox = computeTextOnPathLocalBBox(layer, hostPath, sceneLayers);
      const worldM = multiplyMatrices(parentM, getLayerMatrix(layer));
      const corners = [
        applyMatrixToPoint(worldM, { x: localBox.x, y: localBox.y }),
        applyMatrixToPoint(worldM, { x: localBox.x + localBox.width, y: localBox.y }),
        applyMatrixToPoint(worldM, {
          x: localBox.x + localBox.width,
          y: localBox.y + localBox.height,
        }),
        applyMatrixToPoint(worldM, { x: localBox.x, y: localBox.y + localBox.height }),
      ];
      const xs = corners.map((c) => c.x);
      const ys = corners.map((c) => c.y);
      const minX = Math.min(...xs);
      const minY = Math.min(...ys);
      return {
        x: minX,
        y: minY,
        width: Math.max(...xs) - minX,
        height: Math.max(...ys) - minY,
      };
    }
  }
  return computeLayerBBoxWithMatrix(layer, parentM, sceneLayers);
}

function unionBBoxes(a: BBox, b: BBox | null): BBox {
  if (!b) return a;
  const minX = Math.min(a.x, b.x);
  const minY = Math.min(a.y, b.y);
  const maxX = Math.max(a.x + a.width, b.x + b.width);
  const maxY = Math.max(a.y + a.height, b.y + b.height);
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

function transformBBox(box: BBox, matrix: Matrix2D): BBox {
  const corners = [
    applyMatrixToPoint(matrix, { x: box.x, y: box.y }),
    applyMatrixToPoint(matrix, { x: box.x + box.width, y: box.y }),
    applyMatrixToPoint(matrix, { x: box.x + box.width, y: box.y + box.height }),
    applyMatrixToPoint(matrix, { x: box.x, y: box.y + box.height }),
  ];
  const xs = corners.map((c) => c.x);
  const ys = corners.map((c) => c.y);
  const minX = Math.min(...xs);
  const minY = Math.min(...ys);
  return {
    x: minX,
    y: minY,
    width: Math.max(...xs) - minX,
    height: Math.max(...ys) - minY,
  };
}

/**
 * Окрашенные локальные границы слоя: геометрия (после векторных эффектов) +
 * реальные обводки (center/inside/outside) и маркеры на концах кривых.
 */
export function resolveLayerPaintedLocalBBox(
  layer: Layer,
  sceneLayers: Layer[]
): BBox {
  let box = resolveLayerLocalBBox(layer, sceneLayers, { effectivePath: true });

  if (layer.type === 'path') {
    const eff = resolveEffectivePathGeometry(layer);
    const strokes = resolveLayerStrokes(layer).filter(
      (s) => s.visible && s.stroke.width > 0
    );
    for (const s of strokes) {
      const geom = computeLocalStrokeGeometry(eff.subpaths, layer.fillRule, s.stroke);
      box = unionBBoxes(box, geom.paintedBBox);
    }
    return box;
  }

  if (layer.type === 'frame' || layer.type === 'instance') {
    const strokes = resolveLayerStrokes(layer).filter(
      (s) => s.visible && s.stroke.width > 0
    );
    if (strokes.length > 0) {
      const rectSubPath = buildRoundedRectSubPath(
        layer.width,
        layer.height,
        layer.cornerRadius ?? 0
      );
      for (const s of strokes) {
        const geom = computeLocalStrokeGeometry([rectSubPath], 'nonzero', s.stroke);
        box = unionBBoxes(box, geom.paintedBBox);
      }
    }
    return box;
  }

  if (layer.type === 'text') {
    const strokes = resolveLayerStrokes(layer).filter(
      (s) => s.visible && s.stroke.width > 0
    );
    let pad = 0;
    for (const s of strokes) {
      const align = s.stroke.strokeAlign ?? 'center';
      if (align === 'outside') pad = Math.max(pad, s.stroke.width);
      else if (align === 'center') pad = Math.max(pad, s.stroke.width / 2);
    }
    if (pad > 0) {
      return {
        x: box.x - pad,
        y: box.y - pad,
        width: box.width + pad * 2,
        height: box.height + pad * 2,
      };
    }
  }

  return box;
}

/**
 * Окрашенные мировые границы слоя без повторного масштабирования при неравномерной матрице.
 */
export function resolveLayerPaintedWorldBBox(
  layer: Layer,
  parentM: Matrix2D,
  sceneLayers: Layer[]
): BBox {
  const worldM = multiplyMatrices(parentM, getLayerMatrix(layer));
  if (layer.type === 'group') {
    let acc: BBox | null = null;
    for (const ch of layer.children) {
      if (!ch.visible) continue;
      const cb = resolveLayerPaintedWorldBBox(ch, worldM, sceneLayers);
      acc = acc ? unionBBoxes(acc, cb) : cb;
    }
    return acc ?? resolveLayerWorldBBox(layer, parentM, sceneLayers);
  }
  const localPainted = resolveLayerPaintedLocalBBox(layer, sceneLayers);
  let worldBox = transformBBox(localPainted, worldM);
  if ((layer.type === 'frame' || layer.type === 'instance') && layer.clipContent === false) {
    for (const ch of layer.children) {
      if (!ch.visible) continue;
      worldBox = unionBBoxes(
        worldBox,
        resolveLayerPaintedWorldBBox(ch, worldM, sceneLayers)
      );
    }
  }
  return worldBox;
}

export function bboxIntersects(a: BBox, b: BBox): boolean {
  return (
    a.x <= b.x + b.width &&
    a.x + a.width >= b.x &&
    a.y <= b.y + b.height &&
    a.y + a.height >= b.y
  );
}

export function bboxContains(outer: BBox, inner: BBox): boolean {
  return (
    inner.x >= outer.x &&
    inner.y >= outer.y &&
    inner.x + inner.width <= outer.x + outer.width &&
    inner.y + inner.height <= outer.y + outer.height
  );
}

export function combineLayerWorldBBoxes(sceneLayers: Layer[], layers: Layer[]): BBox {
  if (layers.length === 0) return { x: 0, y: 0, width: 0, height: 0 };
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const layer of layers) {
    const parentM = getParentWorldMatrix(sceneLayers, layer.id);
    const b = resolveLayerWorldBBox(layer, parentM, sceneLayers);
    if (b.x < minX) minX = b.x;
    if (b.y < minY) minY = b.y;
    if (b.x + b.width > maxX) maxX = b.x + b.width;
    if (b.y + b.height > maxY) maxY = b.y + b.height;
  }
  return minX === Infinity
    ? { x: 0, y: 0, width: 0, height: 0 }
    : { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}
