import { findLayerById, getParentWorldMatrix } from '../layerTree';
import { getLayerMatrix, multiplyMatrices } from '../math';
import { getPrimaryColor } from '../paint';
import { hexToRgb } from '../themes';
import type { AnchorPoint, GroupLayer, PathLayer, Scene, SubPath } from '../types';
import { useEditorStore } from '../store';
import { commitScene, createLayerId } from './helpers';

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function lerpHex(hexA: string, hexB: string, t: number): string {
  const a = hexToRgb(hexA);
  const b = hexToRgb(hexB);
  if (!a || !b) return t < 0.5 ? hexA : hexB;
  const r = Math.round(lerp(a.r, b.r, t))
    .toString(16)
    .padStart(2, '0');
  const g = Math.round(lerp(a.g, b.g, t))
    .toString(16)
    .padStart(2, '0');
  const bl = Math.round(lerp(a.b, b.b, t))
    .toString(16)
    .padStart(2, '0');
  return `#${r}${g}${bl}`;
}

function normalizeAnchors(subpath: SubPath, targetCount: number): AnchorPoint[] {
  const src = subpath.anchors;
  if (src.length === targetCount) {
    return src.map((a) => ({
      x: a.x,
      y: a.y,
      handleIn: { ...a.handleIn },
      handleOut: { ...a.handleOut },
      smooth: Boolean(a.smooth),
    }));
  }
  if (src.length === 0 || targetCount <= 0) return [];
  const out: AnchorPoint[] = [];
  for (let i = 0; i < targetCount; i += 1) {
    const raw = (i / Math.max(1, targetCount - 1)) * (src.length - 1);
    const lo = Math.floor(raw);
    const hi = Math.min(src.length - 1, Math.ceil(raw));
    const f = raw - lo;
    const a = src[lo];
    const b = src[hi];
    out.push({
      x: lerp(a.x, b.x, f),
      y: lerp(a.y, b.y, f),
      handleIn: {
        x: lerp(a.handleIn.x, b.handleIn.x, f),
        y: lerp(a.handleIn.y, b.handleIn.y, f),
      },
      handleOut: {
        x: lerp(a.handleOut.x, b.handleOut.x, f),
        y: lerp(a.handleOut.y, b.handleOut.y, f),
      },
      smooth: f < 0.5 ? Boolean(a.smooth) : Boolean(b.smooth),
    });
  }
  return out;
}

function interpolateAnchor(a: AnchorPoint, b: AnchorPoint, t: number): AnchorPoint {
  return {
    x: lerp(a.x, b.x, t),
    y: lerp(a.y, b.y, t),
    handleIn: {
      x: lerp(a.handleIn.x, b.handleIn.x, t),
      y: lerp(a.handleIn.y, b.handleIn.y, t),
    },
    handleOut: {
      x: lerp(a.handleOut.x, b.handleOut.x, t),
      y: lerp(a.handleOut.y, b.handleOut.y, t),
    },
    smooth: t < 0.5 ? Boolean(a.smooth) : Boolean(b.smooth),
  };
}

function toWorldSubpaths(layer: PathLayer, allLayers: Scene['layers']): SubPath[] {
  const m = multiplyMatrices(
    getParentWorldMatrix(allLayers, layer.id),
    getLayerMatrix(layer)
  );
  const tx = (x: number, y: number) => ({
    x: m.a * x + m.c * y + m.tx,
    y: m.b * x + m.d * y + m.ty,
  });
  const tv = (x: number, y: number) => ({
    x: m.a * x + m.c * y,
    y: m.b * x + m.d * y,
  });
  return layer.subpaths.map((sp) => ({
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
 * interpolating geometry, fill/stroke colors, stroke width, and opacity.
 * Wrapped in a single Undo step inside a named group.
 */
export function blendPathLayers(layerIds: string[], steps: number): BlendResult {
  if (layerIds.length < 2) return { groupId: null, stepCount: 0 };
  const safeSteps = Math.max(1, Math.min(64, Math.round(steps)));
  let createdGroupId: string | null = null;

  commitScene((scene) => {
    const a = findLayerById(scene.layers, layerIds[0]);
    const b = findLayerById(scene.layers, layerIds[1]);
    if (!a || !b || a.type !== 'path' || b.type !== 'path') return scene;
    if (a.subpaths.length === 0 || b.subpaths.length === 0) return scene;

    const worldA = toWorldSubpaths(a, scene.layers);
    const worldB = toWorldSubpaths(b, scene.layers);
    const spCount = Math.min(worldA.length, worldB.length);
    const fillA = a.fill ? getPrimaryColor(a.fill) : null;
    const fillB = b.fill ? getPrimaryColor(b.fill) : null;
    const strokeA = a.stroke?.color ? getPrimaryColor(a.stroke.color) : null;
    const strokeB = b.stroke?.color ? getPrimaryColor(b.stroke.color) : null;
    const swA = a.stroke?.width ?? 0;
    const swB = b.stroke?.width ?? 0;

    const children: PathLayer[] = [];
    for (let i = 1; i <= safeSteps; i += 1) {
      const t = i / (safeSteps + 1);
      const subpaths: SubPath[] = [];
      for (let s = 0; s < spCount; s += 1) {
        const spA = worldA[s];
        const spB = worldB[s];
        const targetCount = Math.max(spA.anchors.length, spB.anchors.length);
        const normA = normalizeAnchors(spA, targetCount);
        const normB = normalizeAnchors(spB, targetCount);
        subpaths.push({
          closed: spA.closed && spB.closed,
          anchors: normA.map((anc, idx) => interpolateAnchor(anc, normB[idx], t)),
        });
      }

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
                lineCap: a.stroke?.lineCap ?? 'round',
                lineJoin: a.stroke?.lineJoin ?? 'round',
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

    // Insert the blend group right after the first source layer at top level
    // (keeping both original shapes intact and untouched).
    const idxB = scene.layers.findIndex((l) => l.id === b.id);
    const nextLayers = [...scene.layers];
    const insertAt = idxB >= 0 ? idxB : nextLayers.length;
    nextLayers.splice(insertAt, 0, group);
    return { ...scene, layers: nextLayers };
  });

  if (createdGroupId) {
    useEditorStore.setState({
      selectedIds: [createdGroupId],
      selectedNode: null,
    });
  }
  return { groupId: createdGroupId, stepCount: createdGroupId ? safeSteps : 0 };
}
