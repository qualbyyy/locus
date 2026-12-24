import {
  findLayerById,
  getParentGroupId,
  getParentWorldMatrix,
  updateGroupChildren,
} from '../layerTree';
import {
  getLayerMatrix,
  IDENTITY_MATRIX,
  invertMatrix,
  multiplyMatrices,
} from '../math';
import { getPrimaryColor } from '../paint';
import { hexToRgb } from '../themes';
import type { AnchorPoint, GroupLayer, PathLayer, Point2D, SubPath } from '../types';
import { useEditorStore } from '../store';
import { commitScene, createLayerId } from './helpers';

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function lerpPt(a: Point2D, b: Point2D, t: number): Point2D {
  return { x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t) };
}

function lerpHex(hexA: string, hexB: string, t: number): string {
  const a = hexToRgb(hexA);
  const b = hexToRgb(hexB);
  if (!a || !b) return t < 0.5 ? hexA : hexB;
  const r = Math.round(lerp(a.r, b.r, t)).toString(16).padStart(2, '0');
  const g = Math.round(lerp(a.g, b.g, t)).toString(16).padStart(2, '0');
  const bl = Math.round(lerp(a.b, b.b, t)).toString(16).padStart(2, '0');
  return `#${r}${g}${bl}`;
}

/** Subdivides a cubic segment (a -> b) at parameter t = 0.5 via exact de Casteljau. */
function splitSegmentInHalf(a: AnchorPoint, b: AnchorPoint): [AnchorPoint, AnchorPoint, AnchorPoint] {
  const p0: Point2D = { x: a.x, y: a.y };
  const p1: Point2D = { x: a.x + a.handleOut.x, y: a.y + a.handleOut.y };
  const p2: Point2D = { x: b.x + b.handleIn.x, y: b.y + b.handleIn.y };
  const p3: Point2D = { x: b.x, y: b.y };

  const p01 = lerpPt(p0, p1, 0.5);
  const p12 = lerpPt(p1, p2, 0.5);
  const p23 = lerpPt(p2, p3, 0.5);
  const p012 = lerpPt(p01, p12, 0.5);
  const p123 = lerpPt(p12, p23, 0.5);
  const mid = lerpPt(p012, p123, 0.5);

  const nextA: AnchorPoint = {
    ...a,
    handleOut: { x: p01.x - p0.x, y: p01.y - p0.y },
  };
  const midAnchor: AnchorPoint = {
    x: mid.x,
    y: mid.y,
    handleIn: { x: p012.x - mid.x, y: p012.y - mid.y },
    handleOut: { x: p123.x - mid.x, y: p123.y - mid.y },
    smooth: true,
  };
  const nextB: AnchorPoint = {
    ...b,
    handleIn: { x: p23.x - p3.x, y: p23.y - p3.y },
  };
  return [nextA, midAnchor, nextB];
}

function segmentApproxLength(a: AnchorPoint, b: AnchorPoint): number {
  return Math.hypot(b.x - a.x, b.y - a.y) + Math.hypot(a.handleOut.x, a.handleOut.y) + Math.hypot(b.handleIn.x, b.handleIn.y);
}

/** Inserts vertices by splitting the longest segments using de Casteljau (preserving exact curve shape). */
function subdivideSubpathToCount(subpath: SubPath, targetCount: number): AnchorPoint[] {
  const anchors: AnchorPoint[] = subpath.anchors.map((a) => ({
    x: a.x,
    y: a.y,
    handleIn: { ...a.handleIn },
    handleOut: { ...a.handleOut },
    smooth: Boolean(a.smooth),
  }));
  while (anchors.length < targetCount && anchors.length >= (subpath.closed ? 2 : 2)) {
    const segCount = subpath.closed ? anchors.length : anchors.length - 1;
    let bestIdx = 0;
    let bestLen = -1;
    for (let i = 0; i < segCount; i += 1) {
      const nextIdx = (i + 1) % anchors.length;
      const len = segmentApproxLength(anchors[i], anchors[nextIdx]);
      if (len > bestLen) {
        bestLen = len;
        bestIdx = i;
      }
    }
    const nextIdx = (bestIdx + 1) % anchors.length;
    const [newA, mid, newB] = splitSegmentInHalf(anchors[bestIdx], anchors[nextIdx]);
    anchors[bestIdx] = newA;
    anchors[nextIdx] = newB;
    anchors.splice(bestIdx + 1, 0, mid);
  }
  return anchors;
}

function signedArea(anchors: AnchorPoint[]): number {
  let area = 0;
  for (let i = 0; i < anchors.length; i += 1) {
    const a = anchors[i];
    const b = anchors[(i + 1) % anchors.length];
    area += a.x * b.y - b.x * a.y;
  }
  return area * 0.5;
}

function reverseClosedAnchors(anchors: AnchorPoint[]): AnchorPoint[] {
  return [...anchors].reverse().map((a) => ({
    ...a,
    handleIn: { ...a.handleOut },
    handleOut: { ...a.handleIn },
  }));
}

/** Aligns winding direction and starting vertex of closed loop B to minimize twist against A. */
function alignClosedAnchors(ref: AnchorPoint[], cand: AnchorPoint[]): AnchorPoint[] {
  const sameWinding =
    signedArea(ref) * signedArea(cand) >= 0 ? cand : reverseClosedAnchors(cand);
  const n = sameWinding.length;
  if (n === 0 || ref.length !== n) return sameWinding;
  let bestShift = 0;
  let bestScore = Infinity;
  for (let shift = 0; shift < n; shift += 1) {
    let score = 0;
    for (let i = 0; i < n; i += 1) {
      const a = ref[i];
      const b = sameWinding[(i + shift) % n];
      const dx = a.x - b.x;
      const dy = a.y - b.y;
      score += dx * dx + dy * dy;
    }
    if (score < bestScore) {
      bestScore = score;
      bestShift = shift;
    }
  }
  if (bestShift === 0) return sameWinding;
  return [...sameWinding.slice(bestShift), ...sameWinding.slice(0, bestShift)];
}

function interpolateAnchor(a: AnchorPoint, b: AnchorPoint, t: number): AnchorPoint {
  return {
    x: lerp(a.x, b.x, t),
    y: lerp(a.y, b.y, t),
    handleIn: lerpPt(a.handleIn, b.handleIn, t),
    handleOut: lerpPt(a.handleOut, b.handleOut, t),
    smooth: t < 0.5 ? Boolean(a.smooth) : Boolean(b.smooth),
  };
}

function transformSubpaths(
  subpaths: SubPath[],
  matrix: ReturnType<typeof getLayerMatrix>
): SubPath[] {
  const tx = (x: number, y: number) => ({
    x: matrix.a * x + matrix.c * y + matrix.tx,
    y: matrix.b * x + matrix.d * y + matrix.ty,
  });
  const tv = (x: number, y: number) => ({
    x: matrix.a * x + matrix.c * y,
    y: matrix.b * x + matrix.d * y,
  });
  return subpaths.map((sp) => ({
    closed: sp.closed,
    anchors: sp.anchors.map((a) => {
      const p = tx(a.x, a.y);
      return {
        x: p.x,
        y: p.y,
        handleIn: tv(a.handleIn.x, a.handleIn.y),
        handleOut: tv(a.handleOut.x, a.handleOut.y),
        smooth: Boolean(a.smooth),
      };
    }),
  }));
}

export interface BlendResult {
  groupId: string | null;
  stepCount: number;
}

/**
 * Creates smooth intermediate vector shapes between two selected PathLayers,
 * using de Casteljau subdivision, closed-loop winding/start alignment, and
 * common-parent insertion. Wrapped in a single Undo step inside a named group.
 */
export function blendPathLayers(layerIds: string[], steps: number): BlendResult {
  if (layerIds.length < 2) return { groupId: null, stepCount: 0 };
  const safeSteps = Math.max(1, Math.min(64, Math.round(steps)));
  let createdGroupId: string | null = null;
  let targetParentId: string | null = null;

  commitScene((scene) => {
    const a = findLayerById(scene.layers, layerIds[0]);
    const b = findLayerById(scene.layers, layerIds[1]);
    if (!a || !b || a.type !== 'path' || b.type !== 'path') return scene;
    if (a.subpaths.length === 0 || b.subpaths.length === 0) return scene;
    if (a.subpaths.length !== b.subpaths.length) return scene;

    // Validate topology compatibility before mutating scene.
    for (let s = 0; s < a.subpaths.length; s += 1) {
      const spA = a.subpaths[s];
      const spB = b.subpaths[s];
      if (spA.closed !== spB.closed) return scene;
      if (spA.anchors.length < 2 || spB.anchors.length < 2) return scene;
    }

    const parentA = getParentGroupId(scene.layers, a.id);
    const parentB = getParentGroupId(scene.layers, b.id);
    targetParentId = parentA === parentB ? parentA : null;
    const targetParentWorld = targetParentId
      ? multiplyMatrices(
          getParentWorldMatrix(scene.layers, targetParentId),
          getLayerMatrix(findLayerById(scene.layers, targetParentId)!)
        )
      : IDENTITY_MATRIX;
    const invTargetParent = invertMatrix(targetParentWorld);

    const worldA = multiplyMatrices(getParentWorldMatrix(scene.layers, a.id), getLayerMatrix(a));
    const worldB = multiplyMatrices(getParentWorldMatrix(scene.layers, b.id), getLayerMatrix(b));
    const localSubpathsA = transformSubpaths(a.subpaths, multiplyMatrices(invTargetParent, worldA));
    const localSubpathsB = transformSubpaths(b.subpaths, multiplyMatrices(invTargetParent, worldB));

    const preparedPairs = localSubpathsA.map((spA, s) => {
      const spB = localSubpathsB[s];
      const targetCount = Math.max(spA.anchors.length, spB.anchors.length);
      const normA = subdivideSubpathToCount(spA, targetCount);
      const rawNormB = subdivideSubpathToCount(spB, targetCount);
      const normB = spA.closed ? alignClosedAnchors(normA, rawNormB) : rawNormB;
      return { closed: spA.closed, normA, normB };
    });

    const fillA = a.fill ? getPrimaryColor(a.fill) : null;
    const fillB = b.fill ? getPrimaryColor(b.fill) : null;
    const strokeRef = a.stroke ?? b.stroke;
    const strokeA = a.stroke?.color ? getPrimaryColor(a.stroke.color) : null;
    const strokeB = b.stroke?.color ? getPrimaryColor(b.stroke.color) : null;
    const swA = a.stroke?.width ?? 0;
    const swB = b.stroke?.width ?? 0;

    const children: PathLayer[] = [];
    for (let i = 1; i <= safeSteps; i += 1) {
      const t = i / (safeSteps + 1);
      const subpaths: SubPath[] = preparedPairs.map(({ closed, normA, normB }) => ({
        closed,
        anchors: normA.map((anc, idx) => interpolateAnchor(anc, normB[idx], t)),
      }));

      const nextFill =
        fillA && fillB ? lerpHex(fillA, fillB, t) : fillA ?? fillB ?? null;
      const nextStrokeColor =
        strokeA && strokeB ? lerpHex(strokeA, strokeB, t) : strokeA ?? strokeB ?? null;
      const nextStrokeWidth = Number(lerp(swA, swB, t).toFixed(2));

      children.push({
        id: createLayerId('path'),
        name: `Шаг ${i}`,
        type: 'path',
        visible: true,
        locked: false,
        x: 0,
        y: 0,
        rotation: 0,
        scaleX: 1,
        scaleY: 1,
        opacity: Number(lerp(a.opacity, b.opacity, t).toFixed(3)),
        subpaths,
        fill: nextFill,
        fillRule: a.fillRule,
        stroke:
          nextStrokeColor && nextStrokeWidth > 0
            ? {
                color: nextStrokeColor,
                width: nextStrokeWidth,
                lineCap: strokeRef?.lineCap ?? 'round',
                lineJoin: strokeRef?.lineJoin ?? 'round',
              }
            : null,
      });
    }

    const group: GroupLayer = {
      id: createLayerId('group'),
      name: `Переход (${safeSteps} шаг.)`,
      type: 'group',
      visible: true,
      locked: false,
      x: 0,
      y: 0,
      rotation: 0,
      scaleX: 1,
      scaleY: 1,
      opacity: 1,
      children,
    };
    createdGroupId = group.id;

    const nextLayers = updateGroupChildren(scene.layers, targetParentId, (siblings) => {
      const idxB = siblings.findIndex((l) => l.id === b.id);
      const copy = [...siblings];
      copy.splice(idxB >= 0 ? idxB : copy.length, 0, group);
      return copy;
    });
    return { ...scene, layers: nextLayers };
  });

  if (createdGroupId) {
    useEditorStore.setState({
      selectedIds: [createdGroupId],
      editingGroupId: targetParentId,
      selectedNode: null,
    });
  }
  return { groupId: createdGroupId, stepCount: createdGroupId ? safeSteps : 0 };
}
