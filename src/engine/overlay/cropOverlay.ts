import {
  MIN_IMAGE_CROP_SIZE,
  applyMatrixToPoint,
  clamp,
  getImageLocalCropRect,
  invertMatrix,
  normalizeImageCrop,
  type Matrix2D,
} from '../../core/math';
import type { ImageCrop, ImageLayer, Layer, Point2D, Scene } from '../../core/types';
import {
  WHITE_HEX,
  applyDraftLayer,
  getDraftMatrices,
} from './shared';

export type CropHandleId = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';

export const FULL_IMAGE_CROP: ImageCrop = { x: 0, y: 0, width: 1, height: 1 };

/** Вычисляет центрированную обрезку с заданным соотношением сторон (width / height). */
export function computeCenteredCropForAspect(
  layerWidth: number,
  layerHeight: number,
  aspectRatio: number
): ImageCrop {
  const safeW = Math.max(1, layerWidth);
  const safeH = Math.max(1, layerHeight);
  const currentRatio = safeW / safeH;
  if (!Number.isFinite(aspectRatio) || aspectRatio <= 0) {
    return { ...FULL_IMAGE_CROP };
  }

  let cropW = 1;
  let cropH = 1;
  if (currentRatio > aspectRatio) {
    cropW = (safeH * aspectRatio) / safeW;
    cropH = 1;
  } else {
    cropW = 1;
    cropH = safeW / (aspectRatio * safeH);
  }

  return normalizeImageCrop({
    x: (1 - cropW) / 2,
    y: (1 - cropH) / 2,
    width: cropW,
    height: cropH,
  });
}

/**
 * Вычисляет новый нормализованный ImageCrop при перетаскивании ручки или внутренней области рамки.
 * `deltaLocal` — смещение в локальных координатах слоя (px относительно исходного размера layer.width × layer.height).
 */
export function computeCropDragUpdate(
  startCrop: ImageCrop,
  handle: CropHandleId | 'inside',
  deltaLocal: Point2D,
  layerWidth: number,
  layerHeight: number,
  aspectRatio: number | null
): ImageCrop {
  const base = normalizeImageCrop(startCrop);
  const safeW = Math.max(1, layerWidth);
  const safeH = Math.max(1, layerHeight);
  const dx = deltaLocal.x / safeW;
  const dy = deltaLocal.y / safeH;

  if (handle === 'inside') {
    return normalizeImageCrop({
      x: clamp(base.x + dx, 0, 1 - base.width),
      y: clamp(base.y + dy, 0, 1 - base.height),
      width: base.width,
      height: base.height,
    });
  }

  let left = base.x;
  let top = base.y;
  let right = base.x + base.width;
  let bottom = base.y + base.height;

  const movesLeft = handle === 'nw' || handle === 'w' || handle === 'sw';
  const movesRight = handle === 'ne' || handle === 'e' || handle === 'se';
  const movesTop = handle === 'nw' || handle === 'n' || handle === 'ne';
  const movesBottom = handle === 'sw' || handle === 's' || handle === 'se';

  if (movesLeft) {
    left = clamp(base.x + dx, 0, right - MIN_IMAGE_CROP_SIZE);
  }
  if (movesRight) {
    right = clamp(base.x + base.width + dx, left + MIN_IMAGE_CROP_SIZE, 1);
  }
  if (movesTop) {
    top = clamp(base.y + dy, 0, bottom - MIN_IMAGE_CROP_SIZE);
  }
  if (movesBottom) {
    bottom = clamp(base.y + base.height + dy, top + MIN_IMAGE_CROP_SIZE, 1);
  }

  if (aspectRatio && Number.isFinite(aspectRatio) && aspectRatio > 0) {
    // Желаемое отношение в нормализованных координатах: (w * safeW) / (h * safeH) = aspectRatio
    // => w / h = aspectRatio * (safeH / safeW)
    const normRatio = aspectRatio * (safeH / safeW);
    const isCorner = (movesLeft || movesRight) && (movesTop || movesBottom);

    let w = right - left;
    let h = bottom - top;

    if (isCorner) {
      const targetHFromW = w / normRatio;
      const targetWFromH = h * normRatio;
      if (Math.abs(dx) >= Math.abs(dy)) {
        h = targetHFromW;
      } else {
        w = targetWFromH;
      }

      const maxW = movesLeft ? right : 1 - left;
      const maxH = movesTop ? bottom : 1 - top;
      if (w > maxW) {
        w = maxW;
        h = w / normRatio;
      }
      if (h > maxH) {
        h = maxH;
        w = h * normRatio;
      }
      const minW = Math.max(MIN_IMAGE_CROP_SIZE, MIN_IMAGE_CROP_SIZE * normRatio);
      const minH = Math.max(MIN_IMAGE_CROP_SIZE, MIN_IMAGE_CROP_SIZE / normRatio);
      if (w < minW) {
        w = minW;
        h = w / normRatio;
      }
      if (h < minH) {
        h = minH;
        w = h * normRatio;
      }

      if (movesLeft) left = right - w;
      else right = left + w;
      if (movesTop) top = bottom - h;
      else bottom = top + h;
    } else if (movesLeft || movesRight) {
      h = w / normRatio;
      const cy = (base.y + base.y + base.height) / 2;
      const maxHalfH = Math.min(cy, 1 - cy);
      if (h > maxHalfH * 2) {
        h = Math.max(MIN_IMAGE_CROP_SIZE, maxHalfH * 2);
        w = h * normRatio;
        if (movesLeft) left = right - w;
        else right = left + w;
      }
      top = clamp(cy - h / 2, 0, 1 - h);
      bottom = top + h;
    } else if (movesTop || movesBottom) {
      w = h * normRatio;
      const cx = (base.x + base.x + base.width) / 2;
      const maxHalfW = Math.min(cx, 1 - cx);
      if (w > maxHalfW * 2) {
        w = Math.max(MIN_IMAGE_CROP_SIZE, maxHalfW * 2);
        h = w / normRatio;
        if (movesTop) top = bottom - h;
        else bottom = top + h;
      }
      left = clamp(cx - w / 2, 0, 1 - w);
      right = left + w;
    }
  }

  return normalizeImageCrop({
    x: left,
    y: top,
    width: right - left,
    height: bottom - top,
  });
}

function getHandleLocalPositions(rect: {
  x: number;
  y: number;
  width: number;
  height: number;
}): Array<{ id: CropHandleId; pt: Point2D }> {
  const x0 = rect.x;
  const x1 = rect.x + rect.width / 2;
  const x2 = rect.x + rect.width;
  const y0 = rect.y;
  const y1 = rect.y + rect.height / 2;
  const y2 = rect.y + rect.height;
  return [
    { id: 'nw', pt: { x: x0, y: y0 } },
    { id: 'n', pt: { x: x1, y: y0 } },
    { id: 'ne', pt: { x: x2, y: y0 } },
    { id: 'e', pt: { x: x2, y: y1 } },
    { id: 'se', pt: { x: x2, y: y2 } },
    { id: 's', pt: { x: x1, y: y2 } },
    { id: 'sw', pt: { x: x0, y: y2 } },
    { id: 'w', pt: { x: x0, y: y1 } },
  ];
}

export function hitTestCropOverlay(
  worldPt: Point2D,
  layer: ImageLayer,
  worldM: Matrix2D,
  zoom: number
): CropHandleId | 'inside' | null {
  const rect = getImageLocalCropRect(layer);
  const toleranceWorld = 10 / Math.max(0.05, zoom);
  const handles = getHandleLocalPositions(rect);

  for (const h of handles) {
    const wp = applyMatrixToPoint(worldM, h.pt);
    if (Math.hypot(worldPt.x - wp.x, worldPt.y - wp.y) <= toleranceWorld) {
      return h.id;
    }
  }

  const inv = invertMatrix(worldM);
  const localPt = applyMatrixToPoint(inv, worldPt);
  if (
    localPt.x >= rect.x &&
    localPt.x <= rect.x + rect.width &&
    localPt.y >= rect.y &&
    localPt.y <= rect.y + rect.height
  ) {
    return 'inside';
  }
  return null;
}

export function renderCropOverlay(
  scope: paper.PaperScope,
  overlayLayer: paper.Layer,
  scene: Scene,
  layer: ImageLayer,
  draftOverrides: Map<string, Partial<Layer>> | undefined,
  zoom: number,
  accentHex: string
): void {
  const effective = applyDraftLayer(layer, draftOverrides);
  if (effective.type !== 'image') return;
  const { worldM } = getDraftMatrices(scene, effective.id, draftOverrides);

  const toWorld = (x: number, y: number) => {
    const pt = applyMatrixToPoint(worldM, { x, y });
    return new scope.Point(pt.x, pt.y);
  };

  // Контур исходного (необрезанного) изображения
  const fw = effective.width / 2;
  const fh = effective.height / 2;
  const fullOutline = new scope.Path({
    segments: [
      toWorld(-fw, -fh),
      toWorld(fw, -fh),
      toWorld(fw, fh),
      toWorld(-fw, fh),
    ],
    closed: true,
    applyMatrix: false,
  });
  fullOutline.strokeColor = new scope.Color(1, 1, 1, 0.45);
  fullOutline.strokeWidth = 1 / zoom;
  fullOutline.dashArray = [4 / zoom, 4 / zoom];
  overlayLayer.addChild(fullOutline);

  const rect = getImageLocalCropRect(effective);
  const x0 = rect.x;
  const y0 = rect.y;
  const x1 = rect.x + rect.width;
  const y1 = rect.y + rect.height;

  // Сетка третей внутри рамки обрезки
  for (let i = 1; i <= 2; i += 1) {
    const t = i / 3;
    const vx = x0 + rect.width * t;
    const vLine = new scope.Path.Line(toWorld(vx, y0), toWorld(vx, y1));
    vLine.strokeColor = new scope.Color(1, 1, 1, 0.55);
    vLine.strokeWidth = 0.85 / zoom;
    overlayLayer.addChild(vLine);

    const hy = y0 + rect.height * t;
    const hLine = new scope.Path.Line(toWorld(x0, hy), toWorld(x1, hy));
    hLine.strokeColor = new scope.Color(1, 1, 1, 0.55);
    hLine.strokeWidth = 0.85 / zoom;
    overlayLayer.addChild(hLine);
  }

  // Контрастная рамка обрезки (тёмная подложка + белая/акцентная линия)
  const cropShadowBorder = new scope.Path({
    segments: [toWorld(x0, y0), toWorld(x1, y0), toWorld(x1, y1), toWorld(x0, y1)],
    closed: true,
    applyMatrix: false,
  });
  cropShadowBorder.strokeColor = new scope.Color(0, 0, 0, 0.65);
  cropShadowBorder.strokeWidth = 3 / zoom;
  overlayLayer.addChild(cropShadowBorder);

  const cropBorder = new scope.Path({
    segments: [toWorld(x0, y0), toWorld(x1, y0), toWorld(x1, y1), toWorld(x0, y1)],
    closed: true,
    applyMatrix: false,
  });
  cropBorder.strokeColor = new scope.Color(WHITE_HEX);
  cropBorder.strokeWidth = 1.5 / zoom;
  overlayLayer.addChild(cropBorder);

  // 8 ручек обрезки (углы — квадраты, стороны — компактные плашки)
  const rotDeg = Math.atan2(worldM.b, worldM.a) * (180 / Math.PI);
  const cornerSize = 9 / zoom;
  const edgeLong = 14 / zoom;
  const edgeShort = 5 / zoom;

  for (const h of getHandleLocalPositions(rect)) {
    const wp = applyMatrixToPoint(worldM, h.pt);
    const isCorner = h.id.length === 2;
    const isHorizEdge = h.id === 'n' || h.id === 's';
    const w = isCorner ? cornerSize : isHorizEdge ? edgeLong : edgeShort;
    const ht = isCorner ? cornerSize : isHorizEdge ? edgeShort : edgeLong;

    const handle = new scope.Path.Rectangle(
      new scope.Rectangle(-w / 2, -ht / 2, w, ht),
      new scope.Size(1.5 / zoom, 1.5 / zoom)
    );
    handle.applyMatrix = false;
    handle.position = new scope.Point(wp.x, wp.y);
    handle.rotation = rotDeg;
    handle.fillColor = new scope.Color(WHITE_HEX);
    handle.strokeColor = new scope.Color(accentHex);
    handle.strokeWidth = 1.5 / zoom;
    handle.data = { cropHandle: h.id, layerId: effective.id };
    overlayLayer.addChild(handle);
  }
}
