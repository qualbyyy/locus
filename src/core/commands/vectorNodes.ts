import { randomizeAnchors, roundPathCorners, smoothSubPaths } from '../../engine/geometry';
import { findLayerById, mapLayerTree } from '../layerTree';
import { clamp, cloneSubPaths, normalizePathLayer, splitCubicBezier } from '../math';
import { useEditorStore } from '../store';
import type { AnchorPoint, PathLayer, Point2D, Scene, SelectedNodeRef, SubPath } from '../types';
import { commitScene } from './helpers';
import { updateLayers } from './layerCrud';

function evalCubicPt(
  p0: Point2D,
  p1: Point2D,
  p2: Point2D,
  p3: Point2D,
  t: number
): Point2D {
  const mt = 1 - t;
  const mt2 = mt * mt;
  const t2 = t * t;
  return {
    x: mt2 * mt * p0.x + 3 * mt2 * t * p1.x + 3 * mt * t2 * p2.x + t2 * t * p3.x,
    y: mt2 * mt * p0.y + 3 * mt2 * t * p1.y + 3 * mt * t2 * p2.y + t2 * t * p3.y,
  };
}

function fitBridgeCubicHandles(
  prev: AnchorPoint,
  mid: AnchorPoint,
  next: AnchorPoint
): { handleOut: Point2D; handleIn: Point2D } | null {
  const p0 = { x: prev.x, y: prev.y };
  const p3 = { x: mid.x, y: mid.y };
  const q3 = { x: next.x, y: next.y };

  const prevOutLen = Math.hypot(prev.handleOut.x, prev.handleOut.y);
  const midInLen = Math.hypot(mid.handleIn.x, mid.handleIn.y);
  const midOutLen = Math.hypot(mid.handleOut.x, mid.handleOut.y);
  const nextInLen = Math.hypot(next.handleIn.x, next.handleIn.y);

  // Only bridge when at least one side of the deleted anchor was curved
  if (prevOutLen <= 1e-3 && midInLen <= 1e-3 && midOutLen <= 1e-3 && nextInLen <= 1e-3) {
    return null;
  }

  const p1 = { x: p0.x + prev.handleOut.x, y: p0.y + prev.handleOut.y };
  const p2 = { x: p3.x + mid.handleIn.x, y: p3.y + mid.handleIn.y };
  const q1 = { x: p3.x + mid.handleOut.x, y: p3.y + mid.handleOut.y };
  const q2 = { x: q3.x + next.handleIn.x, y: q3.y + next.handleIn.y };

  const t0Raw =
    prevOutLen > 1e-4 ? prev.handleOut : { x: p2.x - p0.x, y: p2.y - p0.y };
  const t1Raw =
    nextInLen > 1e-4 ? next.handleIn : { x: q1.x - q3.x, y: q1.y - q3.y };
  const t0Len = Math.hypot(t0Raw.x, t0Raw.y);
  const t1Len = Math.hypot(t1Raw.x, t1Raw.y);
  if (t0Len <= 1e-5 || t1Len <= 1e-5) return null;

  const t0 = { x: t0Raw.x / t0Len, y: t0Raw.y / t0Len };
  const t1 = { x: t1Raw.x / t1Len, y: t1Raw.y / t1Len };

  const samples: Point2D[] = [];
  const halfSteps = 6;
  for (let i = 1; i <= halfSteps; i += 1) {
    samples.push(evalCubicPt(p0, p1, p2, p3, i / halfSteps));
  }
  for (let i = 1; i < halfSteps; i += 1) {
    samples.push(evalCubicPt(p3, q1, q2, q3, i / halfSteps));
  }

  const cumLen: number[] = [];
  let totalLen = 0;
  let lastPt = p0;
  for (const s of samples) {
    totalLen += Math.hypot(s.x - lastPt.x, s.y - lastPt.y);
    cumLen.push(totalLen);
    lastPt = s;
  }
  totalLen += Math.hypot(q3.x - lastPt.x, q3.y - lastPt.y);
  if (totalLen <= 1e-5) return null;

  const us = cumLen.map((l) => l / totalLen);
  let m00 = 0;
  let m01 = 0;
  let m11 = 0;
  let b0 = 0;
  let b1 = 0;

  for (let i = 0; i < samples.length; i += 1) {
    const u = us[i];
    const mu = 1 - u;
    const cA = 3 * mu * mu * u;
    const cB = 3 * mu * u * u;
    const w0 = mu * mu * mu + cA;
    const w3 = cB + u * u * u;

    const ax = cA * t0.x;
    const ay = cA * t0.y;
    const bx = cB * t1.x;
    const by = cB * t1.y;
    const rx = samples[i].x - (w0 * p0.x + w3 * q3.x);
    const ry = samples[i].y - (w0 * p0.y + w3 * q3.y);

    m00 += ax * ax + ay * ay;
    m01 += ax * bx + ay * by;
    m11 += bx * bx + by * by;
    b0 += ax * rx + ay * ry;
    b1 += bx * rx + by * ry;
  }

  const det = m00 * m11 - m01 * m01;
  if (Math.abs(det) <= 1e-8) return null;

  const maxH = totalLen * 0.85;
  const alpha = clamp((b0 * m11 - b1 * m01) / det, 0, maxH);
  const beta = clamp((m00 * b1 - m01 * b0) / det, 0, maxH);
  if (alpha <= 1e-4 && beta <= 1e-4) return null;

  return {
    handleOut: { x: t0.x * alpha, y: t0.y * alpha },
    handleIn: { x: t1.x * beta, y: t1.y * beta },
  };
}

export function updatePathSubpaths(
  layerId: string,
  subpaths: SubPath[]
): PathLayer | null {
  let result: PathLayer | null = null;
  commitScene((scene) => {
    let changed = false;
    const nextLayers = mapLayerTree(scene.layers, (layer) => {
      if (layer.id !== layerId || layer.type !== 'path' || layer.locked) return layer;
      changed = true;
      const normalized = normalizePathLayer({
        ...layer,
        subpaths: cloneSubPaths(subpaths),
      });
      result = normalized;
      return normalized;
    });
    return changed ? { ...scene, layers: nextLayers } : scene;
  });
  return result;
}

export function insertAnchorOnSegment(
  layerId: string,
  subpathIndex: number,
  segmentIndex: number,
  t: number
): SelectedNodeRef | null {
  const layer = findLayerById(useEditorStore.getState().scene.layers, layerId);
  if (!layer || layer.type !== 'path' || layer.locked) return null;

  const sp = layer.subpaths[subpathIndex];
  if (!sp || sp.anchors.length < 2) return null;

  const maxSeg = sp.closed ? sp.anchors.length - 1 : sp.anchors.length - 2;
  if (segmentIndex < 0 || segmentIndex > maxSeg) return null;

  const nextIndex = (segmentIndex + 1) % sp.anchors.length;
  const split = splitCubicBezier(
    sp.anchors[segmentIndex],
    sp.anchors[nextIndex],
    t
  );

  const nextSubpaths = cloneSubPaths(layer.subpaths);
  const targetSp = nextSubpaths[subpathIndex];
  targetSp.anchors[segmentIndex] = {
    ...targetSp.anchors[segmentIndex],
    handleOut: split.a0HandleOut,
  };
  targetSp.anchors[nextIndex] = {
    ...targetSp.anchors[nextIndex],
    handleIn: split.a1HandleIn,
  };

  const insertAt = segmentIndex + 1;
  targetSp.anchors.splice(insertAt, 0, split.midAnchor);

  updatePathSubpaths(layerId, nextSubpaths);
  const ref: SelectedNodeRef = {
    layerId,
    subpathIndex,
    anchorIndex: insertAt,
  };
  useEditorStore.setState({ selectedNode: ref });
  return ref;
}

export function deleteAnchor(
  layerId: string,
  subpathIndex: number,
  anchorIndex: number,
  options?: { preserveCurve?: boolean }
): boolean {
  const layer = findLayerById(useEditorStore.getState().scene.layers, layerId);
  if (!layer || layer.type !== 'path' || layer.locked) return false;

  const sp = layer.subpaths[subpathIndex];
  if (!sp || sp.anchors.length <= 2) return false;
  if (anchorIndex < 0 || anchorIndex >= sp.anchors.length) return false;

  const nextSubpaths = cloneSubPaths(layer.subpaths);
  const targetSp = nextSubpaths[subpathIndex];

  if (options?.preserveCurve) {
    const n = targetSp.anchors.length;
    const hasPrev = targetSp.closed || anchorIndex > 0;
    const hasNext = targetSp.closed || anchorIndex < n - 1;
    if (hasPrev && hasNext) {
      const prevIdx = (anchorIndex - 1 + n) % n;
      const nextIdx = (anchorIndex + 1) % n;
      if (prevIdx !== nextIdx) {
        const fitted = fitBridgeCubicHandles(
          targetSp.anchors[prevIdx],
          targetSp.anchors[anchorIndex],
          targetSp.anchors[nextIdx]
        );
        if (fitted) {
          targetSp.anchors[prevIdx].handleOut = fitted.handleOut;
          targetSp.anchors[nextIdx].handleIn = fitted.handleIn;
        }
      }
    }
  }

  targetSp.anchors.splice(anchorIndex, 1);

  updatePathSubpaths(layerId, nextSubpaths);

  const remaining = nextSubpaths[subpathIndex].anchors.length;
  const nextAnchorIndex = Math.min(anchorIndex, remaining - 1);
  useEditorStore.setState({
    selectedNode:
      remaining > 0
        ? { layerId, subpathIndex, anchorIndex: nextAnchorIndex }
        : null,
  });
  return true;
}

export function toggleAnchorSmooth(
  layerId: string,
  subpathIndex: number,
  anchorIndex: number
): boolean {
  const layer = findLayerById(useEditorStore.getState().scene.layers, layerId);
  if (!layer || layer.type !== 'path' || layer.locked) return false;

  const sp = layer.subpaths[subpathIndex];
  if (!sp || anchorIndex < 0 || anchorIndex >= sp.anchors.length) return false;

  const anchor = sp.anchors[anchorIndex];
  const hasHandles =
    Math.hypot(anchor.handleIn.x, anchor.handleIn.y) > 1e-3 ||
    Math.hypot(anchor.handleOut.x, anchor.handleOut.y) > 1e-3;

  const nextSubpaths = cloneSubPaths(layer.subpaths);
  const targetSp = nextSubpaths[subpathIndex];
  const target = targetSp.anchors[anchorIndex];

  if (target.smooth || hasHandles) {
    target.handleIn = { x: 0, y: 0 };
    target.handleOut = { x: 0, y: 0 };
    target.smooth = false;
  } else {
    const smoothedSp = smoothSubPaths([targetSp], 1)[0];
    targetSp.anchors[anchorIndex] = smoothedSp.anchors[anchorIndex];
  }

  updatePathSubpaths(layerId, nextSubpaths);
  useEditorStore.setState({
    selectedNode: { layerId, subpathIndex, anchorIndex },
  });
  return true;
}

export function smoothLayers(layerIds: string[], factor = 1): Scene {
  return updateLayers(layerIds, (layer) => {
    if (layer.type !== 'path' || layer.locked) return layer;
    return {
      ...layer,
      subpaths: smoothSubPaths(layer.subpaths, factor),
    };
  });
}

export function roundCornersLayers(layerIds: string[], radius: number): Scene {
  if (layerIds.length === 0 || !Number.isFinite(radius) || radius <= 0) {
    return useEditorStore.getState().scene;
  }
  return updateLayers(layerIds, (layer) => {
    if (layer.type !== 'path' || layer.locked) return layer;
    return {
      ...layer,
      subpaths: roundPathCorners(layer.subpaths, radius),
    };
  });
}

export function wobbleLayers(
  layerIds: string[],
  intensity: number,
  seed?: number
): Scene {
  if (layerIds.length === 0 || !Number.isFinite(intensity) || intensity < 0) {
    return useEditorStore.getState().scene;
  }
  let offsetSeed = seed;
  return updateLayers(layerIds, (layer) => {
    if (layer.type !== 'path' || layer.locked) return layer;
    const nextSeed = offsetSeed !== undefined ? offsetSeed++ : undefined;
    return {
      ...layer,
      subpaths: randomizeAnchors(layer.subpaths, intensity, nextSeed),
    };
  });
}
