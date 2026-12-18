import { getEffectsPadding } from '../engine/effects';
import { findLayerById, flattenLayers } from './layerTree';
import { computeCombinedWorldBBox, computeLayerWorldBBox } from './math';
import type { Artboard, BBox, Layer, Point2D, Scene } from './types';
import { mmToPx } from './units';

export const PRIMARY_ARTBOARD_ID = 'artboard_1';
export const ARTBOARD_DEFAULT_GAP = 80;

let lastViewportCenter: Point2D | null = null;

export function setLastViewportCenter(pt: Point2D | null): void {
  if (!pt || !Number.isFinite(pt.x) || !Number.isFinite(pt.y)) {
    lastViewportCenter = null;
    return;
  }
  lastViewportCenter = { x: pt.x, y: pt.y };
}

export function getLastViewportCenter(): Point2D | null {
  return lastViewportCenter ? { ...lastViewportCenter } : null;
}

export function computeArtboardFoldLinesPx(
  ab: Artboard,
  dpi: number
): {
  vertical: Array<{ pos: number; offsetMm: number }>;
  horizontal: Array<{ pos: number; offsetMm: number }>;
} {
  const vertical: Array<{ pos: number; offsetMm: number }> = [];
  const horizontal: Array<{ pos: number; offsetMm: number }> = [];
  if (!ab.foldLines || ab.foldLines.length === 0) {
    return { vertical, horizontal };
  }
  for (const fold of ab.foldLines) {
    if (!Number.isFinite(fold.offsetMm) || fold.offsetMm <= 0) continue;
    const offsetPx = mmToPx(fold.offsetMm, dpi);
    if (fold.axis === 'x') {
      if (offsetPx > 0.5 && offsetPx < ab.width - 0.5) {
        vertical.push({ pos: ab.x + offsetPx, offsetMm: fold.offsetMm });
      }
    } else if (fold.axis === 'y') {
      if (offsetPx > 0.5 && offsetPx < ab.height - 0.5) {
        horizontal.push({ pos: ab.y + offsetPx, offsetMm: fold.offsetMm });
      }
    }
  }
  return { vertical, horizontal };
}

export function computeArtboardLayoutGrid(ab: Artboard): {
  columns: BBox[];
  verticalSnapLines: number[];
  horizontalSnapLines: number[];
} | null {
  const grid = ab.layoutGrid;
  if (!grid || !grid.enabled) return null;
  const colsCount = Math.min(24, Math.max(1, Math.round(grid.columns)));
  const marginX = Math.max(0, Number.isFinite(grid.marginX) ? grid.marginX : 0);
  const marginY = Math.max(0, Number.isFinite(grid.marginY) ? grid.marginY : 0);
  const gutter = Math.max(0, Number.isFinite(grid.gutter) ? grid.gutter : 0);
  const usableW = ab.width - marginX * 2;
  const usableH = ab.height - marginY * 2;
  const colW = (usableW - gutter * (colsCount - 1)) / colsCount;
  if (colW <= 1 || usableH <= 1) return null;

  const columns: BBox[] = [];
  const verticalSnapLines: number[] = [];
  for (let i = 0; i < colsCount; i += 1) {
    const colX = ab.x + marginX + i * (colW + gutter);
    columns.push({
      x: colX,
      y: ab.y + marginY,
      width: colW,
      height: usableH,
    });
    verticalSnapLines.push(colX, colX + colW);
  }
  const horizontalSnapLines = [ab.y + marginY, ab.y + ab.height - marginY];
  return { columns, verticalSnapLines, horizontalSnapLines };
}

export function getSceneArtboards(scene: Scene): Artboard[] {
  if (scene.artboards && scene.artboards.length > 0) {
    return scene.artboards;
  }
  return [
    {
      id: PRIMARY_ARTBOARD_ID,
      name: 'Артборд 1',
      x: 0,
      y: 0,
      width: scene.width,
      height: scene.height,
      background: scene.background,
    },
  ];
}

export function getActiveArtboard(
  scene: Scene,
  activeArtboardId?: string | null
): Artboard {
  const artboards = getSceneArtboards(scene);
  if (activeArtboardId) {
    const found = artboards.find((ab) => ab.id === activeArtboardId);
    if (found) return found;
  }
  return artboards[0];
}

export function findArtboardAtPoint(
  scene: Scene,
  pt: Point2D
): Artboard | null {
  const artboards = getSceneArtboards(scene);
  for (let i = artboards.length - 1; i >= 0; i -= 1) {
    const ab = artboards[i];
    if (
      pt.x >= ab.x &&
      pt.x <= ab.x + ab.width &&
      pt.y >= ab.y &&
      pt.y <= ab.y + ab.height
    ) {
      return ab;
    }
  }
  return null;
}

export function findArtboardForBBox(scene: Scene, bbox: BBox): Artboard | null {
  const cx = bbox.x + bbox.width / 2;
  const cy = bbox.y + bbox.height / 2;
  const byCenter = findArtboardAtPoint(scene, { x: cx, y: cy });
  if (byCenter) return byCenter;

  const artboards = getSceneArtboards(scene);
  let best: Artboard | null = null;
  let bestArea = 0;
  for (const ab of artboards) {
    const ix1 = Math.max(bbox.x, ab.x);
    const iy1 = Math.max(bbox.y, ab.y);
    const ix2 = Math.min(bbox.x + bbox.width, ab.x + ab.width);
    const iy2 = Math.min(bbox.y + bbox.height, ab.y + ab.height);
    if (ix2 > ix1 && iy2 > iy1) {
      const area = (ix2 - ix1) * (iy2 - iy1);
      if (area > bestArea) {
        bestArea = area;
        best = ab;
      }
    }
  }
  return best;
}

export function findArtboardForLayer(
  scene: Scene,
  layerId: string
): Artboard | null {
  const layer = findLayerById(scene.layers, layerId);
  if (!layer) return null;
  const box = computeLayerWorldBBox(layer, scene.layers);
  return findArtboardForBBox(scene, box);
}

export function findArtboardForSelection(
  scene: Scene,
  layerIds: string[]
): Artboard | null {
  if (layerIds.length === 0) return null;
  const layers = layerIds
    .map((id) => findLayerById(scene.layers, id))
    .filter((l): l is Layer => l !== null);
  if (layers.length === 0) return null;
  if (layers.length === 1) {
    return findArtboardForBBox(scene, computeLayerWorldBBox(layers[0], scene.layers));
  }
  // Prefer the most recently selected layer's artboard if it belongs cleanly to one,
  // otherwise fall back to the combined selection bounding box.
  const latest = layers[layers.length - 1];
  const latestAb = findArtboardForBBox(scene, computeLayerWorldBBox(latest, scene.layers));
  if (latestAb) return latestAb;
  return findArtboardForBBox(scene, computeCombinedWorldBBox(layers, scene.layers));
}

export function getArtboardsCombinedBBox(artboards: Artboard[]): BBox {
  if (artboards.length === 0) {
    return { x: 0, y: 0, width: 0, height: 0 };
  }
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const ab of artboards) {
    if (ab.x < minX) minX = ab.x;
    if (ab.y < minY) minY = ab.y;
    if (ab.x + ab.width > maxX) maxX = ab.x + ab.width;
    if (ab.y + ab.height > maxY) maxY = ab.y + ab.height;
  }
  return {
    x: minX,
    y: minY,
    width: maxX - minX,
    height: maxY - minY,
  };
}

function getSubtreePadding(layer: Layer): number {
  let maxPad = 0;
  for (const node of flattenLayers([layer])) {
    const fxPad = getEffectsPadding(node.effects);
    const strokePad = node.type === 'path' && node.stroke ? node.stroke.width : 0;
    const total = fxPad + strokePad;
    if (total > maxPad) maxPad = total;
  }
  return maxPad;
}

function boxesIntersect(a: BBox, b: BBox): boolean {
  return (
    a.x <= b.x + b.width &&
    a.x + a.width >= b.x &&
    a.y <= b.y + b.height &&
    a.y + a.height >= b.y
  );
}

export function extractArtboardScene(scene: Scene, artboard: Artboard): Scene {
  const artboards = getSceneArtboards(scene);
  if (
    artboards.length === 1 &&
    artboard.x === 0 &&
    artboard.y === 0 &&
    artboard.width === scene.width &&
    artboard.height === scene.height &&
    artboard.background === scene.background
  ) {
    return scene;
  }

  const abBox: BBox = {
    x: artboard.x,
    y: artboard.y,
    width: artboard.width,
    height: artboard.height,
  };
  const byId = new Map(scene.layers.map((l) => [l.id, l] as const));
  const includedIds = new Set<string>();

  for (const layer of scene.layers) {
    const box = computeLayerWorldBBox(layer, scene.layers);
    const pad = getSubtreePadding(layer);
    const paddedBox: BBox = {
      x: box.x - pad,
      y: box.y - pad,
      width: box.width + pad * 2,
      height: box.height + pad * 2,
    };
    if (boxesIntersect(paddedBox, abBox)) {
      includedIds.add(layer.id);
      let cursor = layer.clipMaskId;
      while (cursor && !includedIds.has(cursor)) {
        const mask = byId.get(cursor);
        if (!mask) break;
        includedIds.add(mask.id);
        cursor = mask.clipMaskId;
      }
      if (layer.type === 'text' && layer.pathId && !includedIds.has(layer.pathId)) {
        const host = byId.get(layer.pathId);
        if (host) includedIds.add(host.id);
      }
    }
  }

  const shiftedLayers = scene.layers
    .filter((l) => includedIds.has(l.id))
    .map((l) => ({
      ...l,
      x: l.x - artboard.x,
      y: l.y - artboard.y,
    }));

  return {
    version: 1,
    name: scene.name,
    width: artboard.width,
    height: artboard.height,
    dpi: scene.dpi,
    background: artboard.background,
    ...(scene.unit !== undefined ? { unit: scene.unit } : {}),
    ...(scene.print !== undefined ? { print: scene.print } : {}),
    ...(scene.swatches && scene.swatches.length > 0 ? { swatches: scene.swatches } : {}),
    layers: shiftedLayers,
  };
}
