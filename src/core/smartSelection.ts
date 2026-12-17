import { commitScene } from './commands/helpers';
import { findLayerById, mapLayerTree } from './layerTree';
import { computeLayerBBoxWithMatrix, IDENTITY_MATRIX } from './math';
import type { BBox, Layer } from './types';
import { useEditorStore } from './store';

export interface SmartSelectionInfo {
  axis: 'horizontal' | 'vertical';
  gap: number;
  orderedIds: string[];
  handles: Array<{ x: number; y: number }>;
}

export interface TidyUpOptions {
  gap?: number;
  gapX?: number;
  gapY?: number;
  columns?: number;
}

export function detectSmartSelection(
  selectedLayers: Layer[],
  sceneLayers: Layer[]
): SmartSelectionInfo | null {
  if (selectedLayers.length < 3) return null;

  const items = selectedLayers.map((layer) => ({
    layer,
    box: computeLayerBBoxWithMatrix(layer, IDENTITY_MATRIX, sceneLayers),
  }));

  const xs = items.map((i) => i.box.x + i.box.width / 2);
  const ys = items.map((i) => i.box.y + i.box.height / 2);
  const spanX = Math.max(...xs) - Math.min(...xs);
  const spanY = Math.max(...ys) - Math.min(...ys);
  const axis: 'horizontal' | 'vertical' = spanX >= spanY ? 'horizontal' : 'vertical';

  const sorted = [...items].sort((a, b) =>
    axis === 'horizontal' ? a.box.x - b.box.x : a.box.y - b.box.y
  );

  const gaps: number[] = [];
  const handles: Array<{ x: number; y: number }> = [];
  for (let i = 0; i < sorted.length - 1; i += 1) {
    const cur = sorted[i].box;
    const nxt = sorted[i + 1].box;
    if (axis === 'horizontal') {
      const g = nxt.x - (cur.x + cur.width);
      gaps.push(g);
      handles.push({
        x: cur.x + cur.width + g / 2,
        y: (cur.y + cur.height / 2 + nxt.y + nxt.height / 2) / 2,
      });
    } else {
      const g = nxt.y - (cur.y + cur.height);
      gaps.push(g);
      handles.push({
        x: (cur.x + cur.width / 2 + nxt.x + nxt.width / 2) / 2,
        y: cur.y + cur.height + g / 2,
      });
    }
  }

  const avgGap = gaps.reduce((a, b) => a + b, 0) / gaps.length;
  const maxDiff = Math.max(...gaps.map((g) => Math.abs(g - avgGap)));
  if (maxDiff > 12) return null;

  return {
    axis,
    gap: Math.round(avgGap),
    orderedIds: sorted.map((s) => s.layer.id),
    handles,
  };
}

export function setSmartSelectionGap(
  layerIds: string[],
  axis: 'horizontal' | 'vertical',
  gap: number
): void {
  const safeGap = Math.max(0, gap);
  commitScene((scene) => {
    const idSet = new Set(layerIds);
    const items: Array<{ id: string; box: BBox }> = [];
    for (const id of layerIds) {
      const found = findLayerById(scene.layers, id);
      if (found && !found.locked) {
        items.push({
          id,
          box: computeLayerBBoxWithMatrix(found, IDENTITY_MATRIX, scene.layers),
        });
      }
    }
    if (items.length < 2) return scene;

    items.sort((a, b) =>
      axis === 'horizontal' ? a.box.x - b.box.x : a.box.y - b.box.y
    );

    const deltas = new Map<string, { dx: number; dy: number }>();
    let cursor =
      axis === 'horizontal'
        ? items[0].box.x + items[0].box.width + safeGap
        : items[0].box.y + items[0].box.height + safeGap;

    for (let i = 1; i < items.length; i += 1) {
      const cur = items[i];
      if (axis === 'horizontal') {
        deltas.set(cur.id, { dx: cursor - cur.box.x, dy: 0 });
        cursor += cur.box.width + safeGap;
      } else {
        deltas.set(cur.id, { dx: 0, dy: cursor - cur.box.y });
        cursor += cur.box.height + safeGap;
      }
    }

    const nextLayers = mapLayerTree(scene.layers, (layer) => {
      if (!idSet.has(layer.id)) return layer;
      const d = deltas.get(layer.id);
      if (!d || (Math.abs(d.dx) < 1e-4 && Math.abs(d.dy) < 1e-4)) return layer;
      return { ...layer, x: layer.x + d.dx, y: layer.y + d.dy };
    });

    return nextLayers === scene.layers ? scene : { ...scene, layers: nextLayers };
  });
}

export function tidyUpLayers(layerIds: string[], options?: TidyUpOptions): void {
  if (layerIds.length < 3) return;
  const st = useEditorStore.getState();
  const targets = layerIds
    .map((id) => findLayerById(st.scene.layers, id))
    .filter((l): l is Layer => l !== null && !l.locked);
  if (targets.length < 3) return;

  const boxes = targets.map((l) => ({
    layer: l,
    box: computeLayerBBoxWithMatrix(l, IDENTITY_MATRIX, st.scene.layers),
  }));
  const xs = boxes.map((b) => b.box.x + b.box.width / 2);
  const ys = boxes.map((b) => b.box.y + b.box.height / 2);
  const spanX = Math.max(...xs) - Math.min(...xs);
  const spanY = Math.max(...ys) - Math.min(...ys);
  const avgW = boxes.reduce((a, b) => a + b.box.width, 0) / boxes.length;
  const avgH = boxes.reduce((a, b) => a + b.box.height, 0) / boxes.length;

  const is2DGrid =
    targets.length >= 4 &&
    (Boolean(options?.columns && options.columns >= 2) ||
      (spanX > avgW * 0.65 && spanY > avgH * 0.65));

  if (is2DGrid) {
    const gapX = Math.max(0, options?.gapX ?? options?.gap ?? 16);
    const gapY = Math.max(0, options?.gapY ?? options?.gap ?? 16);
    const cols =
      options?.columns && options.columns >= 2
        ? Math.min(targets.length, Math.round(options.columns))
        : Math.max(2, Math.ceil(Math.sqrt(targets.length)));
    const sortedGrid = [...boxes].sort((a, b) => {
      const rowDiff = a.box.y - b.box.y;
      if (Math.abs(rowDiff) > avgH * 0.45) return rowDiff;
      return a.box.x - b.box.x;
    });
    const startX = Math.min(...boxes.map((b) => b.box.x));
    const startY = Math.min(...boxes.map((b) => b.box.y));
    const colWidths: number[] = [];
    const rowHeights: number[] = [];
    for (let idx = 0; idx < sortedGrid.length; idx += 1) {
      const col = idx % cols;
      const row = Math.floor(idx / cols);
      const b = sortedGrid[idx].box;
      colWidths[col] = Math.max(colWidths[col] ?? 0, b.width);
      rowHeights[row] = Math.max(rowHeights[row] ?? 0, b.height);
    }

    commitScene((scene) => {
      const deltas = new Map<string, { dx: number; dy: number }>();
      for (let idx = 0; idx < sortedGrid.length; idx += 1) {
        const col = idx % cols;
        const row = Math.floor(idx / cols);
        let cellX = startX;
        for (let c = 0; c < col; c += 1) cellX += colWidths[c] + gapX;
        let cellY = startY;
        for (let r = 0; r < row; r += 1) cellY += rowHeights[r] + gapY;
        const item = sortedGrid[idx];
        const targetX = cellX + (colWidths[col] - item.box.width) / 2;
        const targetY = cellY + (rowHeights[row] - item.box.height) / 2;
        deltas.set(item.layer.id, {
          dx: targetX - item.box.x,
          dy: targetY - item.box.y,
        });
      }
      const nextLayers = mapLayerTree(scene.layers, (layer) => {
        const d = deltas.get(layer.id);
        if (!d) return layer;
        return { ...layer, x: layer.x + d.dx, y: layer.y + d.dy };
      });
      return { ...scene, layers: nextLayers };
    });
    return;
  }

  const axis: 'horizontal' | 'vertical' = spanX >= spanY ? 'horizontal' : 'vertical';

  const sorted = [...boxes].sort((a, b) =>
    axis === 'horizontal' ? a.box.x - b.box.x : a.box.y - b.box.y
  );
  const gaps: number[] = [];
  for (let i = 0; i < sorted.length - 1; i += 1) {
    const cur = sorted[i].box;
    const nxt = sorted[i + 1].box;
    gaps.push(
      axis === 'horizontal'
        ? nxt.x - (cur.x + cur.width)
        : nxt.y - (cur.y + cur.height)
    );
  }
  const avgGap =
    options?.gap !== undefined
      ? Math.max(0, options.gap)
      : Math.max(
          8,
          Math.round(gaps.reduce((a, b) => a + b, 0) / Math.max(1, gaps.length))
        );
  const crossCenter =
    axis === 'horizontal'
      ? sorted.reduce((acc, b) => acc + b.box.y + b.box.height / 2, 0) / sorted.length
      : sorted.reduce((acc, b) => acc + b.box.x + b.box.width / 2, 0) / sorted.length;

  commitScene((scene) => {
    const deltas = new Map<string, { dx: number; dy: number }>();
    let cursor =
      axis === 'horizontal' ? sorted[0].box.x : sorted[0].box.y;

    for (const item of sorted) {
      if (axis === 'horizontal') {
        const curCy = item.box.y + item.box.height / 2;
        deltas.set(item.layer.id, {
          dx: cursor - item.box.x,
          dy: crossCenter - curCy,
        });
        cursor += item.box.width + avgGap;
      } else {
        const curCx = item.box.x + item.box.width / 2;
        deltas.set(item.layer.id, {
          dx: crossCenter - curCx,
          dy: cursor - item.box.y,
        });
        cursor += item.box.height + avgGap;
      }
    }

    const nextLayers = mapLayerTree(scene.layers, (layer) => {
      const d = deltas.get(layer.id);
      if (!d) return layer;
      return { ...layer, x: layer.x + d.dx, y: layer.y + d.dy };
    });
    return { ...scene, layers: nextLayers };
  });
}
