import {
  canShowPathCornerHandles,
  getPathCornerRadius,
} from '../../core/cornerRadius';
import { getParentWorldMatrix } from '../../core/layerTree';
import { applyMatrixToPoint, decomposeMatrix } from '../../core/math';
import { detectSmartSelection } from '../../core/smartSelection';
import { hexToRgb } from '../../core/themes';
import type { Layer, PathLayer, Point2D, Scene } from '../../core/types';
import { normalizeCornerRadii } from '../geometry';
import { resolveLayerLocalBBox, resolveLayerWorldBBox } from '../geometryBounds';
import { buildPaperPathFromSubPaths } from '../sync';
import { renderGradientOverlay, resolveEditableGradient } from './gradientOverlay';
import {
  type MarqueeOverlay,
  type SelectHandleId,
  WHITE_HEX,
  applyDraftLayer,
  applyPaperMatrix,
  drawHandleSquare,
  getDraftMatrices,
} from './shared';
import { layoutTextLayer } from '../textLayout';
import { renderTextPathAnchors } from './textPathOverlay';

export function renderClipMaskOutlines(
  scope: paper.PaperScope,
  overlayLayer: paper.Layer,
  scene: Scene,
  allLayers: Layer[],
  layersById: Map<string, Layer>,
  selectedSet: Set<string>,
  hoveredMaskId: string | null | undefined,
  draftOverrides: Map<string, Partial<Layer>> | undefined,
  zoom: number,
  accentHex: string
): void {
  const activeMaskIds = new Set<string>();
  for (const layer of allLayers) {
    if (layer.type === 'path' && layer.isClipMask) {
      activeMaskIds.add(layer.id);
    }
    if (layer.clipMaskId && layersById.get(layer.clipMaskId)?.type === 'path') {
      activeMaskIds.add(layer.clipMaskId);
    }
  }

  for (const maskId of activeMaskIds) {
    if (!selectedSet.has(maskId) && hoveredMaskId !== maskId) {
      continue;
    }
    const rawMask = layersById.get(maskId);
    if (!rawMask || rawMask.type !== 'path') continue;
    const mask = applyDraftLayer(rawMask, draftOverrides) as PathLayer;
    const { worldM } = getDraftMatrices(scene, mask.id, draftOverrides);
    const outline = buildPaperPathFromSubPaths(scope, mask.subpaths, mask.fillRule);
    applyPaperMatrix(scope, outline, worldM);
    outline.fillColor = null;
    outline.strokeColor = new scope.Color(accentHex);
    outline.strokeWidth = 1 / zoom;
    if (!selectedSet.has(maskId)) {
      outline.dashArray = [4 / zoom, 3 / zoom];
    }
    overlayLayer.addChild(outline);
  }
}

export function isStraightOpenPath(layer: Layer): boolean {
  if (layer.type !== 'path' || layer.fill !== null || layer.subpaths.length !== 1) {
    return false;
  }
  const sp = layer.subpaths[0];
  if (sp.closed || sp.anchors.length < 2) return false;
  return sp.anchors.every(
    (a) =>
      Math.abs(a.handleIn.x) < 1e-3 &&
      Math.abs(a.handleIn.y) < 1e-3 &&
      Math.abs(a.handleOut.x) < 1e-3 &&
      Math.abs(a.handleOut.y) < 1e-3
  );
}

export function renderSelectOverlay(
  scope: paper.PaperScope,
  overlayLayer: paper.Layer,
  scene: Scene,
  selectedLayers: Layer[],
  draftOverrides: Map<string, Partial<Layer>> | undefined,
  zoom: number,
  accentHex: string,
  activeGradientTarget: 'fill' | 'stroke' = 'fill',
  dragLodActive = false
): void {
  if (selectedLayers.length === 0) return;

  if (dragLodActive && draftOverrides && draftOverrides.size > 0) {
    const rgb = hexToRgb(accentHex) ?? { r: 56, g: 189, b: 248 };
    const fill = new scope.Color(rgb.r / 255, rgb.g / 255, rgb.b / 255, 0.08);
    const stroke = new scope.Color(accentHex);
    for (const layer of selectedLayers) {
      if (!draftOverrides.has(layer.id)) continue;
      const { worldM } = getDraftMatrices(scene, layer.id, draftOverrides);
      const box = resolveLayerLocalBBox(layer, scene.layers, { effectivePath: true });
      const pts = [
        applyMatrixToPoint(worldM, { x: box.x, y: box.y }),
        applyMatrixToPoint(worldM, { x: box.x + box.width, y: box.y }),
        applyMatrixToPoint(worldM, { x: box.x + box.width, y: box.y + box.height }),
        applyMatrixToPoint(worldM, { x: box.x, y: box.y + box.height }),
      ];
      const proxy = new scope.Path({
        segments: pts.map((p) => new scope.Point(p.x, p.y)),
        closed: true,
        applyMatrix: false,
      });
      proxy.fillColor = fill;
      proxy.strokeColor = stroke;
      proxy.strokeWidth = 1 / zoom;
      proxy.dashArray = [4 / zoom, 3 / zoom];
      overlayLayer.addChild(proxy);
    }
  }

  const strokeW = 1 / zoom;
  const handleSize = 6.5 / zoom;
  const rotateOffset = 22 / zoom;
  const hasUnlocked = selectedLayers.some((l) => !l.locked);

  if (selectedLayers.length === 1) {
    const layer = selectedLayers[0];
    const { worldM } = getDraftMatrices(scene, layer.id, draftOverrides);

    if (layer.type === 'path' && isStraightOpenPath(layer)) {
      const anchors = layer.subpaths[0].anchors;
      const pts = anchors.map((a) => applyMatrixToPoint(worldM, { x: a.x, y: a.y }));
      const line = new scope.Path({
        segments: pts.map((p) => new scope.Point(p.x, p.y)),
        closed: false,
        applyMatrix: false,
      });
      line.strokeColor = new scope.Color(accentHex);
      line.strokeWidth = strokeW;
      overlayLayer.addChild(line);

      if (layer.locked) return;

      const ptRadius = 4.5 / zoom;
      for (let idx = 0; idx < pts.length; idx++) {
        const pt = pts[idx];
        const dot = new scope.Path.Circle(
          new scope.Point(pt.x, pt.y),
          ptRadius
        );
        dot.fillColor = new scope.Color('#ffffff');
        dot.strokeColor = new scope.Color(accentHex);
        dot.strokeWidth = 1.5 / zoom;
        dot.data = { lineEndpointIndex: idx, layerId: layer.id };
        overlayLayer.addChild(dot);
      }
      return;
    }

    const box = resolveLayerLocalBBox(layer, scene.layers, { effectivePath: true });
    const tl = applyMatrixToPoint(worldM, { x: box.x, y: box.y });
    const tr = applyMatrixToPoint(worldM, { x: box.x + box.width, y: box.y });
    const br = applyMatrixToPoint(worldM, {
      x: box.x + box.width,
      y: box.y + box.height,
    });
    const bl = applyMatrixToPoint(worldM, { x: box.x, y: box.y + box.height });
    const rotDeg = decomposeMatrix(worldM).rotation;

    const outline = new scope.Path({
      segments: [tl, tr, br, bl].map((p) => new scope.Point(p.x, p.y)),
      closed: true,
      applyMatrix: false,
    });
    outline.strokeColor = new scope.Color(accentHex);
    outline.strokeWidth = strokeW;
    overlayLayer.addChild(outline);

    if (layer.type === 'text' && layer.boxWidth && !layer.pathId && layoutTextLayer(layer).overflow) {
      const label = new scope.PointText({
        point: new scope.Point(br.x + 7 / zoom, br.y + 4 / zoom),
        content: '+  Текст не помещается', fontSize: 12 / zoom, fontWeight: '600',
        fontFamily: 'Inter', fillColor: '#be123c',
      });
      overlayLayer.addChild(label);
    }
    if (layer.locked) return;

    const isPathText = layer.type === 'text' && Boolean(layer.pathId);
    if (!isPathText) {
      const tm = { x: (tl.x + tr.x) / 2, y: (tl.y + tr.y) / 2 };
      const rm = { x: (tr.x + br.x) / 2, y: (tr.y + br.y) / 2 };
      const bm = { x: (br.x + bl.x) / 2, y: (br.y + bl.y) / 2 };
      const lm = { x: (bl.x + tl.x) / 2, y: (bl.y + tl.y) / 2 };
      const center = { x: (tl.x + br.x) / 2, y: (tl.y + br.y) / 2 };

      let upX = tm.x - center.x;
      let upY = tm.y - center.y;
      const upLen = Math.hypot(upX, upY);
      if (upLen > 1e-6) {
        upX /= upLen;
        upY /= upLen;
      } else {
        const rad = (rotDeg * Math.PI) / 180;
        upX = Math.sin(rad);
        upY = -Math.cos(rad);
      }

      const rotPt = {
        x: tm.x + upX * rotateOffset,
        y: tm.y + upY * rotateOffset,
      };

      const stem = new scope.Path.Line(
        new scope.Point(tm.x, tm.y),
        new scope.Point(rotPt.x, rotPt.y)
      );
      stem.strokeColor = new scope.Color(accentHex);
      stem.strokeWidth = strokeW;
      overlayLayer.addChild(stem);

      const rotHandle = new scope.Path.Circle(
        new scope.Point(rotPt.x, rotPt.y),
        4 / zoom
      );
      rotHandle.fillColor = new scope.Color(WHITE_HEX);
      rotHandle.strokeColor = new scope.Color(accentHex);
      rotHandle.strokeWidth = strokeW;
      rotHandle.data = { selectHandle: 'rotate' satisfies SelectHandleId };
      overlayLayer.addChild(rotHandle);

      const handles: Array<{ id: SelectHandleId; pt: Point2D }> = [
        { id: 'nw', pt: tl },
        { id: 'n', pt: tm },
        { id: 'ne', pt: tr },
        { id: 'e', pt: rm },
        { id: 'se', pt: br },
        { id: 's', pt: bm },
        { id: 'sw', pt: bl },
        { id: 'w', pt: lm },
      ];

      for (const h of handles) {
        drawHandleSquare(
          scope,
          overlayLayer,
          h.pt,
          handleSize,
          rotDeg,
          strokeW,
          WHITE_HEX,
          accentHex,
          { selectHandle: h.id }
        );
      }
    }

    const activeGrad = resolveEditableGradient(layer, activeGradientTarget);
    if (activeGrad) {
      renderGradientOverlay(
        scope,
        overlayLayer,
        layer,
        scene.layers,
        worldM,
        activeGrad.target,
        activeGrad.gradient,
        zoom,
        accentHex
      );
    }

    if (layer.type === 'text' && layer.pathId) {
      renderTextPathAnchors(
        scope,
        overlayLayer,
        scene,
        layer,
        worldM,
        draftOverrides,
        zoom,
        accentHex
      );
    }

    if (layer.type === 'frame' && !layer.locked) {
      const [tl, tr, br, bl] = normalizeCornerRadii(
        layer.cornerRadius,
        layer.width,
        layer.height
      );
      const inset = 10 / zoom;
      const hw = layer.width / 2;
      const hh = layer.height / 2;
      const cornerPts: Array<{ idx: 0 | 1 | 2 | 3; pt: Point2D }> = [
        { idx: 0, pt: applyMatrixToPoint(worldM, { x: -hw + Math.max(inset, tl), y: -hh + Math.max(inset, tl) }) },
        { idx: 1, pt: applyMatrixToPoint(worldM, { x: hw - Math.max(inset, tr), y: -hh + Math.max(inset, tr) }) },
        { idx: 2, pt: applyMatrixToPoint(worldM, { x: hw - Math.max(inset, br), y: hh - Math.max(inset, br) }) },
        { idx: 3, pt: applyMatrixToPoint(worldM, { x: -hw + Math.max(inset, bl), y: hh - Math.max(inset, bl) }) },
      ];
      for (const c of cornerPts) {
        const ch = new scope.Path.Circle(new scope.Point(c.pt.x, c.pt.y), 3.5 / zoom);
        ch.fillColor = new scope.Color(WHITE_HEX);
        ch.strokeColor = new scope.Color(accentHex);
        ch.strokeWidth = strokeW;
        ch.data = { cornerRadiusHandle: c.idx, layerId: layer.id };
        overlayLayer.addChild(ch);
      }
    } else if (layer.type === 'path' && canShowPathCornerHandles(layer)) {
      const baseBox = resolveLayerLocalBBox(layer, scene.layers, { effectivePath: false });
      const screenW = Math.abs(baseBox.width * layer.scaleX) * zoom;
      const screenH = Math.abs(baseBox.height * layer.scaleY) * zoom;
      if (screenW >= 28 && screenH >= 28) {
        const currentR = getPathCornerRadius(layer).radius;
        const maxR = Math.min(baseBox.width, baseBox.height) / 2;
        const off = Math.min(Math.max(10 / zoom, currentR), maxR);
        const cornerPts: Array<{ idx: 0 | 1 | 2 | 3; pt: Point2D }> = [
          { idx: 0, pt: applyMatrixToPoint(worldM, { x: baseBox.x + off, y: baseBox.y + off }) },
          { idx: 1, pt: applyMatrixToPoint(worldM, { x: baseBox.x + baseBox.width - off, y: baseBox.y + off }) },
          { idx: 2, pt: applyMatrixToPoint(worldM, { x: baseBox.x + baseBox.width - off, y: baseBox.y + baseBox.height - off }) },
          { idx: 3, pt: applyMatrixToPoint(worldM, { x: baseBox.x + off, y: baseBox.y + baseBox.height - off }) },
        ];
        for (const c of cornerPts) {
          const ch = new scope.Path.Circle(new scope.Point(c.pt.x, c.pt.y), 3.5 / zoom);
          ch.fillColor = new scope.Color(WHITE_HEX);
          ch.strokeColor = new scope.Color(accentHex);
          ch.strokeWidth = strokeW;
          ch.data = { cornerRadiusHandle: c.idx, layerId: layer.id };
          overlayLayer.addChild(ch);
        }
      }
    }
    return;
  }

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const layer of selectedLayers) {
    const { parentM } = getDraftMatrices(scene, layer.id, draftOverrides);
    const b = resolveLayerWorldBBox(layer, parentM, scene.layers);
    if (b.x < minX) minX = b.x;
    if (b.y < minY) minY = b.y;
    if (b.x + b.width > maxX) maxX = b.x + b.width;
    if (b.y + b.height > maxY) maxY = b.y + b.height;
  }
  const bbox =
    minX === Infinity
      ? { x: 0, y: 0, width: 0, height: 0 }
      : { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
  const tl = { x: bbox.x, y: bbox.y };
  const tr = { x: bbox.x + bbox.width, y: bbox.y };
  const br = { x: bbox.x + bbox.width, y: bbox.y + bbox.height };
  const bl = { x: bbox.x, y: bbox.y + bbox.height };
  const tm = { x: bbox.x + bbox.width / 2, y: bbox.y };
  const rm = { x: bbox.x + bbox.width, y: bbox.y + bbox.height / 2 };
  const bm = { x: bbox.x + bbox.width / 2, y: bbox.y + bbox.height };
  const lm = { x: bbox.x, y: bbox.y + bbox.height / 2 };

  const rect = new scope.Path.Rectangle(
    new scope.Rectangle(bbox.x, bbox.y, bbox.width, bbox.height)
  );
  rect.strokeColor = new scope.Color(accentHex);
  rect.strokeWidth = strokeW;
  overlayLayer.addChild(rect);

  if (!hasUnlocked) return;

  const rotPt = { x: tm.x, y: tm.y - rotateOffset };
  const stem = new scope.Path.Line(
    new scope.Point(tm.x, tm.y),
    new scope.Point(rotPt.x, rotPt.y)
  );
  stem.strokeColor = new scope.Color(accentHex);
  stem.strokeWidth = strokeW;
  overlayLayer.addChild(stem);

  const rotHandle = new scope.Path.Circle(
    new scope.Point(rotPt.x, rotPt.y),
    4 / zoom
  );
  rotHandle.fillColor = new scope.Color(WHITE_HEX);
  rotHandle.strokeColor = new scope.Color(accentHex);
  rotHandle.strokeWidth = strokeW;
  rotHandle.data = { selectHandle: 'rotate' satisfies SelectHandleId };
  overlayLayer.addChild(rotHandle);

  const handles: Array<{ id: SelectHandleId; pt: Point2D }> = [
    { id: 'nw', pt: tl },
    { id: 'n', pt: tm },
    { id: 'ne', pt: tr },
    { id: 'e', pt: rm },
    { id: 'se', pt: br },
    { id: 's', pt: bm },
    { id: 'sw', pt: bl },
    { id: 'w', pt: lm },
  ];

  for (const h of handles) {
    drawHandleSquare(
      scope,
      overlayLayer,
      h.pt,
      handleSize,
      0,
      strokeW,
      WHITE_HEX,
      accentHex,
      { selectHandle: h.id }
    );
  }

  const unlockedSmartLayers = selectedLayers.filter((l) => !l.locked);
  const smartInfo = detectSmartSelection(unlockedSmartLayers, scene.layers);
  if (smartInfo && unlockedSmartLayers.length >= 2) {
    const scopeM = getParentWorldMatrix(scene.layers, unlockedSmartLayers[0].id);
    const worldHandles = smartInfo.handles.map((pt) => applyMatrixToPoint(scopeM, pt));
    const pink = new scope.Color('#ff4d9d');
    for (const pt of worldHandles) {
      const gh = new scope.Path.Circle(new scope.Point(pt.x, pt.y), 4.5 / zoom);
      gh.fillColor = pink;
      gh.strokeColor = new scope.Color(WHITE_HEX);
      gh.strokeWidth = strokeW;
      gh.data = {
        smartGapHandle: {
          axis: smartInfo.axis,
          gap: smartInfo.gap,
          orderedIds: smartInfo.orderedIds,
        },
      };
      overlayLayer.addChild(gh);
    }
    if (worldHandles.length > 0) {
      const anchor = worldHandles[0];
      const padX = 5 / zoom;
      const pillW = 36 / zoom;
      const pillH = 15 / zoom;
      const pillX = anchor.x - pillW / 2;
      const pillY = anchor.y - 14 / zoom - pillH;
      const badgeBg = new scope.Path.Rectangle(
        new scope.Rectangle(pillX, pillY, pillW, pillH),
        new scope.Size(4 / zoom, 4 / zoom)
      );
      badgeBg.fillColor = pink;
      badgeBg.locked = true;
      overlayLayer.addChild(badgeBg);

      const label = new scope.PointText({
        point: new scope.Point(pillX + padX + (pillW - padX * 2) / 2, pillY + pillH * 0.72),
        content: `${smartInfo.gap} px`,
        justification: 'center',
        fontFamily: 'Inter',
        fontSize: 9.5 / zoom,
        fillColor: new scope.Color(WHITE_HEX),
      });
      label.locked = true;
      overlayLayer.addChild(label);
    }
  }
}

export function renderMarqueeOverlay(
  scope: paper.PaperScope,
  overlayLayer: paper.Layer,
  marquee: MarqueeOverlay,
  zoom: number,
  accentHex: string
): void {
  const { x, y, width, height } = marquee;
  const marqueeRect = new scope.Path.Rectangle(
    new scope.Rectangle(x, y, width, height)
  );
  marqueeRect.strokeColor = new scope.Color(accentHex);
  marqueeRect.strokeWidth = 1 / zoom;
  const rgb = hexToRgb(accentHex) ?? { r: 218, g: 119, b: 86 };
  marqueeRect.fillColor = new scope.Color(
    rgb.r / 255,
    rgb.g / 255,
    rgb.b / 255,
    0.08
  );
  overlayLayer.addChild(marqueeRect);
}
