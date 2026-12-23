import { layoutTextLayer } from '../engine/textLayout';
import { getActiveArtboard, getSceneArtboards } from './artboards';
import { getAsset, getAssetImageElement } from './assets';
import {
  contrastRatio,
  formatCmyk,
  hexToCmyk,
  isExcessiveInk,
  isRichBlack,
  normalizeHexColor,
  totalInkCoverage,
} from './colorCmyk';
import { getLayerWorldMatrix, getParentWorldMatrix, isContainerLayer } from './layerTree';
import {
  IDENTITY_MATRIX,
  applyMatrixToPoint,
  clamp,
  computeLayerBBoxWithMatrix,
  computeLayerLocalBBox,
  computeSubPathsBBox,
  decomposeMatrix,
  getImageLocalCropRect,
  getLayerMatrix,
  invertMatrix,
  multiplyMatrices,
  type Matrix2D,
} from './math';
import {
  isGradientPaint,
  normalizeGradientStops,
  resolveGradientEndpoints,
  resolveLayerFills,
  resolveLayerStrokes,
} from './paint';
import type {
  Artboard,
  BBox,
  BlendMode,
  GradientPaint,
  ImageLayer,
  Layer,
  Paint,
  Point2D,
  Scene,
  SubPath,
} from './types';
import { mmToPx } from './units';

function collectVisibleLayers(layers: Layer[], out: Layer[] = []): Layer[] {
  for (const layer of layers) {
    if (!layer.visible) continue;
    out.push(layer);
    if (isContainerLayer(layer)) {
      collectVisibleLayers(layer.children, out);
    }
  }
  return out;
}

export type PreflightSeverity = 'error' | 'warning';
export type PreflightCategory =
  | 'contrast'
  | 'typography'
  | 'bounds'
  | 'dpi'
  | 'bleed'
  | 'safe_margin'
  | 'color';

export type PreflightFixAction = 'pure_black' | 'outline_text';

export type DpiBadgeStatus = 'good' | 'warn' | 'low';

export interface ImageDpiBadgeInfo {
  layerId: string;
  layerName: string;
  x: number;
  y: number;
  width: number;
  height: number;
  effectiveDpi: number;
  status: DpiBadgeStatus;
}

export function classifyEffectiveDpi(dpi: number): DpiBadgeStatus {
  if (dpi >= 250) return 'good';
  if (dpi >= 150) return 'warn';
  return 'low';
}

export type AssetDimensionsMap = ReadonlyMap<
  string,
  { width: number; height: number }
>;

export function computeImageEffectiveDpi(
  layer: ImageLayer,
  scene: Scene,
  assetDims?: AssetDimensionsMap
): number | null {
  const dim = assetDims?.get(layer.assetId);
  const asset = dim
    ? { naturalWidth: dim.width, naturalHeight: dim.height }
    : getAsset(layer.assetId);
  if (!asset || asset.naturalWidth <= 0 || asset.naturalHeight <= 0) {
    return null;
  }
  const worldDecomp = decomposeMatrix(getLayerWorldMatrix(scene.layers, layer.id));
  const renderedW = Math.max(1, layer.width * Math.abs(worldDecomp.scaleX));
  const renderedH = Math.max(1, layer.height * Math.abs(worldDecomp.scaleY));
  return Math.min(
    (asset.naturalWidth / renderedW) * scene.dpi,
    (asset.naturalHeight / renderedH) * scene.dpi
  );
}

export function collectImageDpiBadges(scene: Scene): ImageDpiBadgeInfo[] {
  const out: ImageDpiBadgeInfo[] = [];
  for (const layer of collectVisibleLayers(scene.layers)) {
    if (layer.type !== 'image') continue;
    const effDpi = computeImageEffectiveDpi(layer, scene);
    if (effDpi === null) continue;
    const box = computeLayerBBoxWithMatrix(
      layer,
      getParentWorldMatrix(scene.layers, layer.id),
      scene.layers
    );
    out.push({
      layerId: layer.id,
      layerName: layer.name,
      x: box.x,
      y: box.y,
      width: box.width,
      height: box.height,
      effectiveDpi: Math.round(effDpi),
      status: classifyEffectiveDpi(effDpi),
    });
  }
  return out;
}

export interface PreflightIssue {
  id: string;
  severity: PreflightSeverity;
  category: PreflightCategory;
  layerId?: string;
  layerName?: string;
  message: string;
  suggestion: string;
  fixAction?: PreflightFixAction;
}

export interface PreflightReport {
  checkedAt: number;
  dpi: number;
  issues: PreflightIssue[];
  summary: string;
}

interface RgbColor {
  r: number;
  g: number;
  b: number;
}

interface RgbaColor extends RgbColor {
  a: number;
}

function parseColorRgba(raw: string | null | undefined): RgbaColor | null {
  if (!raw || typeof raw !== 'string') return null;
  const s = raw.trim().toLowerCase();
  if (!s || s === 'none' || s === 'transparent') {
    return { r: 0, g: 0, b: 0, a: 0 };
  }
  if (/^#[0-9a-f]{6}$/.test(s)) {
    return {
      r: Number.parseInt(s.slice(1, 3), 16),
      g: Number.parseInt(s.slice(3, 5), 16),
      b: Number.parseInt(s.slice(5, 7), 16),
      a: 1,
    };
  }
  if (/^#[0-9a-f]{8}$/.test(s)) {
    return {
      r: Number.parseInt(s.slice(1, 3), 16),
      g: Number.parseInt(s.slice(3, 5), 16),
      b: Number.parseInt(s.slice(5, 7), 16),
      a: Number.parseInt(s.slice(7, 9), 16) / 255,
    };
  }
  if (/^#[0-9a-f]{3}$/.test(s)) {
    return {
      r: Number.parseInt(s[1] + s[1], 16),
      g: Number.parseInt(s[2] + s[2], 16),
      b: Number.parseInt(s[3] + s[3], 16),
      a: 1,
    };
  }
  if (/^#[0-9a-f]{4}$/.test(s)) {
    return {
      r: Number.parseInt(s[1] + s[1], 16),
      g: Number.parseInt(s[2] + s[2], 16),
      b: Number.parseInt(s[3] + s[3], 16),
      a: Number.parseInt(s[4] + s[4], 16) / 255,
    };
  }
  const rgbaMatch = s.match(
    /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+%?))?\s*\)$/
  );
  if (rgbaMatch) {
    const r = clamp(Number(rgbaMatch[1]), 0, 255);
    const g = clamp(Number(rgbaMatch[2]), 0, 255);
    const b = clamp(Number(rgbaMatch[3]), 0, 255);
    let a = 1;
    if (rgbaMatch[4] !== undefined) {
      const rawA = rgbaMatch[4];
      a = rawA.endsWith('%')
        ? clamp(Number.parseFloat(rawA) / 100, 0, 1)
        : clamp(Number.parseFloat(rawA), 0, 1);
    }
    return { r, g, b, a };
  }
  return null;
}

function rgbToHex(rgb: RgbColor): string {
  const r = Math.round(clamp(rgb.r, 0, 255)).toString(16).padStart(2, '0');
  const g = Math.round(clamp(rgb.g, 0, 255)).toString(16).padStart(2, '0');
  const b = Math.round(clamp(rgb.b, 0, 255)).toString(16).padStart(2, '0');
  return `#${r}${g}${b}`;
}

function blendChannel(bgNorm: number, fgNorm: number, blendMode?: BlendMode): number {
  switch (blendMode) {
    case 'multiply':
      return bgNorm * fgNorm;
    case 'screen':
      return 1 - (1 - bgNorm) * (1 - fgNorm);
    case 'darken':
      return Math.min(bgNorm, fgNorm);
    case 'lighten':
      return Math.max(bgNorm, fgNorm);
    case 'overlay':
      return bgNorm < 0.5
        ? 2 * bgNorm * fgNorm
        : 1 - 2 * (1 - bgNorm) * (1 - fgNorm);
    default:
      return fgNorm;
  }
}

function compositeOver(bg: RgbColor, fg: RgbaColor, blendMode?: BlendMode): RgbColor {
  const a = clamp(fg.a, 0, 1);
  if (a <= 0.001) return bg;
  const br = bg.r / 255;
  const bgc = bg.g / 255;
  const bb = bg.b / 255;
  const fr = fg.r / 255;
  const fgc = fg.g / 255;
  const fb = fg.b / 255;
  const r = br * (1 - a) + blendChannel(br, fr, blendMode) * a;
  const g = bgc * (1 - a) + blendChannel(bgc, fgc, blendMode) * a;
  const b = bb * (1 - a) + blendChannel(bb, fb, blendMode) * a;
  return { r: r * 255, g: g * 255, b: b * 255 };
}

function evaluateGradientAtLocalPoint(
  grad: GradientPaint,
  localPt: Point2D,
  localBox: BBox
): RgbaColor | null {
  const stops = normalizeGradientStops(grad.stops);
  if (stops.length === 0) return null;

  const { origin, destination, radius } = resolveGradientEndpoints(grad, localBox);
  let t = 0.5;
  if (grad.kind === 'radial') {
    const dist = Math.hypot(localPt.x - origin.x, localPt.y - origin.y);
    t = clamp(dist / Math.max(0.001, radius), 0, 1);
  } else {
    const dx = destination.x - origin.x;
    const dy = destination.y - origin.y;
    const lenSq = dx * dx + dy * dy;
    if (lenSq > 1e-6) {
      t = clamp(((localPt.x - origin.x) * dx + (localPt.y - origin.y) * dy) / lenSq, 0, 1);
    }
  }

  let left = stops[0];
  let right = stops[stops.length - 1];
  for (let i = 0; i < stops.length - 1; i += 1) {
    if (t >= stops[i].offset && t <= stops[i + 1].offset) {
      left = stops[i];
      right = stops[i + 1];
      break;
    }
  }
  if (t <= stops[0].offset) {
    left = stops[0];
    right = stops[0];
  } else if (t >= stops[stops.length - 1].offset) {
    left = stops[stops.length - 1];
    right = stops[stops.length - 1];
  }

  const c0 = parseColorRgba(left.color);
  const c1 = parseColorRgba(right.color);
  if (!c0 || !c1) return c0 ?? c1;

  const a0 = c0.a * clamp(left.opacity ?? 1, 0, 1);
  const a1 = c1.a * clamp(right.opacity ?? 1, 0, 1);
  const span = right.offset - left.offset;
  const f = span > 1e-6 ? clamp((t - left.offset) / span, 0, 1) : 0;

  return {
    r: c0.r + (c1.r - c0.r) * f,
    g: c0.g + (c1.g - c0.g) * f,
    b: c0.b + (c1.b - c0.b) * f,
    a: a0 + (a1 - a0) * f,
  };
}

function evaluatePaintAtLocalPoint(
  paint: Paint | null | undefined,
  localPt: Point2D,
  localBox: BBox
): RgbaColor | null {
  if (!paint) return null;
  if (typeof paint === 'string') return parseColorRgba(paint);
  if (isGradientPaint(paint)) {
    return evaluateGradientAtLocalPoint(paint, localPt, localBox);
  }
  return null;
}

function flattenSubPathToPolygon(sp: SubPath): Point2D[] {
  const anchors = sp.anchors;
  const n = anchors.length;
  if (n < 2) return [];
  const hasCurves = anchors.some(
    (a) =>
      Math.hypot(a.handleIn.x, a.handleIn.y) > 1e-4 ||
      Math.hypot(a.handleOut.x, a.handleOut.y) > 1e-4
  );
  // Прямой отрезок из 2 точек не образует замкнутую площадь для заливки
  if (n === 2 && !hasCurves) return [];

  const pts: Point2D[] = [];
  const segCount = sp.closed ? n : n - 1;
  for (let i = 0; i < segCount; i += 1) {
    const a0 = anchors[i];
    const a1 = anchors[(i + 1) % n];
    const straight =
      Math.hypot(a0.handleOut.x, a0.handleOut.y) <= 1e-4 &&
      Math.hypot(a1.handleIn.x, a1.handleIn.y) <= 1e-4;
    if (straight) {
      pts.push({ x: a0.x, y: a0.y });
    } else {
      const p0x = a0.x;
      const p0y = a0.y;
      const p1x = a0.x + a0.handleOut.x;
      const p1y = a0.y + a0.handleOut.y;
      const p2x = a1.x + a1.handleIn.x;
      const p2y = a1.y + a1.handleIn.y;
      const p3x = a1.x;
      const p3y = a1.y;
      const steps = 10;
      for (let s = 0; s < steps; s += 1) {
        const t = s / steps;
        const mt = 1 - t;
        const mt2 = mt * mt;
        const t2 = t * t;
        pts.push({
          x: mt2 * mt * p0x + 3 * mt2 * t * p1x + 3 * mt * t2 * p2x + t2 * t * p3x,
          y: mt2 * mt * p0y + 3 * mt2 * t * p1y + 3 * mt * t2 * p2y + t2 * t * p3y,
        });
      }
    }
  }
  if (!sp.closed) {
    const last = anchors[n - 1];
    pts.push({ x: last.x, y: last.y });
  }
  return pts;
}

function pointInSubPaths(
  subpaths: SubPath[],
  pt: Point2D,
  fillRule: 'nonzero' | 'evenodd'
): boolean {
  if (subpaths.length === 0) return false;
  const px = pt.x;
  const py = pt.y;

  if (fillRule === 'evenodd') {
    let inside = false;
    for (const sp of subpaths) {
      const poly = flattenSubPathToPolygon(sp);
      const len = poly.length;
      if (len < 3) continue;
      for (let i = 0, j = len - 1; i < len; j = i, i += 1) {
        const xi = poly[i].x;
        const yi = poly[i].y;
        const xj = poly[j].x;
        const yj = poly[j].y;
        if (yi > py !== yj > py) {
          const xIntersect = xi + ((py - yi) * (xj - xi)) / (yj - yi);
          if (px < xIntersect) inside = !inside;
        }
      }
    }
    return inside;
  }

  let winding = 0;
  for (const sp of subpaths) {
    const poly = flattenSubPathToPolygon(sp);
    const len = poly.length;
    if (len < 3) continue;
    for (let i = 0; i < len; i += 1) {
      const p0 = poly[i];
      const p1 = poly[(i + 1) % len];
      if (p0.y <= py) {
        if (p1.y > py) {
          const cross = (p1.x - p0.x) * (py - p0.y) - (px - p0.x) * (p1.y - p0.y);
          if (cross > 0) winding += 1;
        }
      } else if (p1.y <= py) {
        const cross = (p1.x - p0.x) * (py - p0.y) - (px - p0.x) * (p1.y - p0.y);
        if (cross < 0) winding -= 1;
      }
    }
  }
  return winding !== 0;
}

function boxesOverlap(a: BBox, b: BBox): boolean {
  return (
    a.x < b.x + b.width &&
    a.x + a.width > b.x &&
    a.y < b.y + b.height &&
    a.y + a.height > b.y
  );
}

function findArtboardForBox(
  box: BBox,
  artboards: Artboard[],
  fallback: Artboard
): Artboard {
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  const containing = artboards.find(
    (ab) => cx >= ab.x && cx <= ab.x + ab.width && cy >= ab.y && cy <= ab.y + ab.height
  );
  if (containing) return containing;
  const overlapping = artboards.find((ab) => boxesOverlap(box, ab));
  return overlapping ?? fallback;
}

interface ClipRectInfo {
  invMatrix: Matrix2D;
  halfW: number;
  halfH: number;
}

interface FlatLayerInfo {
  layer: Layer;
  parentMatrix: Matrix2D;
  worldMatrix: Matrix2D;
  invWorldMatrix: Matrix2D;
  effectiveOpacity: number;
  clipAncestors: ClipRectInfo[];
  worldBox: BBox;
  localBox?: BBox;
}

function collectVisibleFlatInfos(
  layers: Layer[],
  sceneLayers: Layer[],
  parentMatrix: Matrix2D,
  parentOpacity: number,
  clipAncestors: ClipRectInfo[],
  out: FlatLayerInfo[],
  byId: Map<string, FlatLayerInfo>
): void {
  for (const layer of layers) {
    if (!layer.visible) continue;
    const worldMatrix = multiplyMatrices(parentMatrix, getLayerMatrix(layer));
    const invWorldMatrix = invertMatrix(worldMatrix);
    const effectiveOpacity = parentOpacity * clamp(layer.opacity, 0, 1);
    const worldBox =
      layer.type === 'group'
        ? { x: worldMatrix.tx, y: worldMatrix.ty, width: 0, height: 0 }
        : computeLayerBBoxWithMatrix(layer, parentMatrix, sceneLayers);

    const info: FlatLayerInfo = {
      layer,
      parentMatrix,
      worldMatrix,
      invWorldMatrix,
      effectiveOpacity,
      clipAncestors,
      worldBox,
    };
    out.push(info);
    byId.set(layer.id, info);

    if (isContainerLayer(layer)) {
      const nextClips =
        (layer.type === 'frame' || layer.type === 'instance') && layer.clipContent
          ? [
              ...clipAncestors,
              {
                invMatrix: invWorldMatrix,
                halfW: layer.width / 2,
                halfH: layer.height / 2,
              },
            ]
          : clipAncestors;
      collectVisibleFlatInfos(
        layer.children,
        sceneLayers,
        worldMatrix,
        effectiveOpacity,
        nextClips,
        out,
        byId
      );
    }
  }
}

interface ImageSampler {
  ctx: CanvasRenderingContext2D | null;
  initialized: boolean;
}

function sampleImageColorAtLocalPoint(
  layer: ImageLayer,
  localPt: Point2D,
  sampler: ImageSampler
): RgbaColor | null {
  if (typeof document === 'undefined') return null;
  const img = getAssetImageElement(layer.assetId);
  if (!img || !img.complete || img.naturalWidth <= 0 || img.naturalHeight <= 0) {
    return null;
  }
  if (!sampler.initialized) {
    sampler.initialized = true;
    try {
      const canvas = document.createElement('canvas');
      canvas.width = 5;
      canvas.height = 5;
      sampler.ctx = canvas.getContext('2d', { willReadFrequently: true });
    } catch {
      sampler.ctx = null;
    }
  }
  const ctx = sampler.ctx;
  if (!ctx) return null;

  const u = clamp((localPt.x + layer.width / 2) / Math.max(1, layer.width), 0, 1);
  const v = clamp((localPt.y + layer.height / 2) / Math.max(1, layer.height), 0, 1);
  const sx = clamp(Math.floor(u * img.naturalWidth) - 2, 0, Math.max(0, img.naturalWidth - 1));
  const sy = clamp(Math.floor(v * img.naturalHeight) - 2, 0, Math.max(0, img.naturalHeight - 1));
  const sw = Math.min(5, img.naturalWidth - sx);
  const sh = Math.min(5, img.naturalHeight - sy);
  if (sw <= 0 || sh <= 0) return null;

  try {
    ctx.clearRect(0, 0, 5, 5);
    ctx.drawImage(img, sx, sy, sw, sh, 0, 0, 5, 5);
    const data = ctx.getImageData(0, 0, 5, 5).data;
    let rSum = 0;
    let gSum = 0;
    let bSum = 0;
    let aSum = 0;
    const pixels = 25;
    for (let i = 0; i < data.length; i += 4) {
      const alpha = data[i + 3] / 255;
      rSum += data[i] * alpha;
      gSum += data[i + 1] * alpha;
      bSum += data[i + 2] * alpha;
      aSum += alpha;
    }
    const avgAlpha = aSum / pixels;
    if (avgAlpha <= 0.005) {
      return { r: 0, g: 0, b: 0, a: 0 };
    }
    return {
      r: rSum / aSum,
      g: gSum / aSum,
      b: bSum / aSum,
      a: avgAlpha,
    };
  } catch {
    return null;
  }
}

function isInsideClipRegion(
  pt: Point2D,
  info: FlatLayerInfo,
  infoById: Map<string, FlatLayerInfo>
): boolean {
  for (const clip of info.clipAncestors) {
    const lp = applyMatrixToPoint(clip.invMatrix, pt);
    if (Math.abs(lp.x) > clip.halfW || Math.abs(lp.y) > clip.halfH) {
      return false;
    }
  }
  if (info.layer.clipMaskId) {
    const maskInfo = infoById.get(info.layer.clipMaskId);
    if (maskInfo && maskInfo.layer.type === 'path') {
      const maskLocalPt = applyMatrixToPoint(maskInfo.invWorldMatrix, pt);
      if (
        !pointInSubPaths(
          maskInfo.layer.subpaths,
          maskLocalPt,
          maskInfo.layer.fillRule
        )
      ) {
        return false;
      }
    }
  }
  return true;
}

function sampleBackgroundAtPoint(
  textIdx: number,
  pt: Point2D,
  infos: FlatLayerInfo[],
  infoById: Map<string, FlatLayerInfo>,
  artboard: Artboard,
  imageSampler: ImageSampler
): { bg: RgbColor; obscuredByUnsampledImage: boolean } {
  const abColor = parseColorRgba(artboard.background);
  let bg: RgbColor =
    abColor && abColor.a > 0.01
      ? compositeOver({ r: 255, g: 255, b: 255 }, abColor)
      : { r: 255, g: 255, b: 255 };
  let obscuredByUnsampledImage = false;

  for (let i = 0; i < textIdx; i += 1) {
    const cand = infos[i];
    const layer = cand.layer;
    if (layer.type === 'group' || layer.type === 'text') continue;
    if (cand.effectiveOpacity <= 0.005) continue;
    if (layer.type === 'path' && layer.isClipMask) continue;

    const cBox = cand.worldBox;
    if (
      pt.x < cBox.x ||
      pt.x > cBox.x + cBox.width ||
      pt.y < cBox.y ||
      pt.y > cBox.y + cBox.height
    ) {
      continue;
    }

    if (!isInsideClipRegion(pt, cand, infoById)) continue;

    if (layer.type === 'frame' || layer.type === 'instance') {
      const localPt = applyMatrixToPoint(cand.invWorldMatrix, pt);
      if (
        Math.abs(localPt.x) > layer.width / 2 ||
        Math.abs(localPt.y) > layer.height / 2
      ) {
        continue;
      }
      const visibleFills = resolveLayerFills(layer).filter((f) => f.visible);
      if (visibleFills.length === 0) continue;
      const localBox: BBox = {
        x: -layer.width / 2,
        y: -layer.height / 2,
        width: layer.width,
        height: layer.height,
      };
      for (const entry of visibleFills) {
        const evaluated = evaluatePaintAtLocalPoint(entry.paint, localPt, localBox);
        if (!evaluated) continue;
        const effAlpha = evaluated.a * clamp(entry.opacity, 0, 1) * cand.effectiveOpacity;
        if (effAlpha <= 0.005) continue;
        bg = compositeOver(bg, { ...evaluated, a: effAlpha }, layer.blendMode);
        if (effAlpha >= 0.9) obscuredByUnsampledImage = false;
      }
      continue;
    }

    if (layer.type === 'path') {
      const visibleFills = resolveLayerFills(layer).filter((f) => f.visible);
      if (visibleFills.length === 0) continue;
      const localPt = applyMatrixToPoint(cand.invWorldMatrix, pt);
      if (!pointInSubPaths(layer.subpaths, localPt, layer.fillRule)) {
        continue;
      }
      if (!cand.localBox) {
        cand.localBox = computeSubPathsBBox(layer.subpaths);
      }
      for (const entry of visibleFills) {
        const evaluated = evaluatePaintAtLocalPoint(entry.paint, localPt, cand.localBox);
        if (!evaluated) continue;
        const effAlpha = evaluated.a * clamp(entry.opacity, 0, 1) * cand.effectiveOpacity;
        if (effAlpha <= 0.005) continue;
        bg = compositeOver(bg, { ...evaluated, a: effAlpha }, layer.blendMode);
        if (effAlpha >= 0.9) obscuredByUnsampledImage = false;
      }
      continue;
    }

    if (layer.type === 'image') {
      const localPt = applyMatrixToPoint(cand.invWorldMatrix, pt);
      const cropRect = getImageLocalCropRect(layer);
      if (
        localPt.x < cropRect.x ||
        localPt.x > cropRect.x + cropRect.width ||
        localPt.y < cropRect.y ||
        localPt.y > cropRect.y + cropRect.height
      ) {
        continue;
      }
      const sampled = sampleImageColorAtLocalPoint(layer, localPt, imageSampler);
      if (sampled) {
        const effAlpha = sampled.a * cand.effectiveOpacity;
        if (effAlpha > 0.005) {
          bg = compositeOver(bg, { ...sampled, a: effAlpha }, layer.blendMode);
          if (effAlpha >= 0.9) obscuredByUnsampledImage = false;
        }
      } else if (cand.effectiveOpacity >= 0.45) {
        obscuredByUnsampledImage = true;
      }
    }
  }

  return { bg, obscuredByUnsampledImage };
}

function checkPaintCmykInk(
  paint: Paint | null | undefined,
  layer: Layer,
  kind: 'fill' | 'stroke',
  issues: PreflightIssue[]
): void {
  if (typeof paint !== 'string') return;
  const rgba = parseColorRgba(paint);
  if (!rgba || rgba.a <= 0.01) return;
  const norm = normalizeHexColor(paint);
  if (!norm) return;
  const cmyk = hexToCmyk(norm);
  if (!isExcessiveInk(cmyk)) return;
  const id = `ink_${kind}_${layer.id}`;
  if (issues.some((i) => i.id === id)) return;
  issues.push({
    id,
    severity: 'warning',
    category: 'color',
    layerId: layer.id,
    layerName: layer.name,
    message:
      kind === 'fill'
        ? `Слишком плотная сумма красок у заливки «${layer.name}»: ${totalInkCoverage(cmyk)}% (${formatCmyk(cmyk)}).`
        : `Слишком плотная сумма красок у обводки «${layer.name}»: ${totalInkCoverage(cmyk)}% (${formatCmyk(cmyk)}).`,
    suggestion:
      kind === 'fill'
        ? 'Для офсетной печати желательно держать сумму C+M+Y+K не выше 280%, чтобы краска не смазывалась.'
        : 'Ослабьте насыщенность обводки, чтобы сумма красок не превышала 280%.',
  });
}

export function runPreflightCheck(
  scene: Scene,
  artboardId?: string,
  assetDims?: AssetDimensionsMap
): PreflightReport {
  const issues: PreflightIssue[] = [];
  const artboards = getSceneArtboards(scene);
  const fallbackAb = getActiveArtboard(scene, artboardId);

  const infos: FlatLayerInfo[] = [];
  const infoById = new Map<string, FlatLayerInfo>();
  collectVisibleFlatInfos(
    scene.layers,
    scene.layers,
    IDENTITY_MATRIX,
    1,
    [],
    infos,
    infoById
  );

  const bleedMm = Math.max(0, scene.print?.bleedMm ?? 0);
  const safeMarginMm = Math.max(0, scene.print?.safeMarginMm ?? 0);
  const bleedPx = bleedMm > 0 ? mmToPx(bleedMm, scene.dpi) : 0;
  const safePx = safeMarginMm > 0 ? mmToPx(safeMarginMm, scene.dpi) : 0;
  const isCmykMode = scene.print?.colorMode === 'cmyk';

  const imageSampler: ImageSampler = { ctx: null, initialized: false };
  let hasRgbRaster = false;
  let hasRgbGradient = false;

  for (let idx = 0; idx < infos.length; idx += 1) {
    const info = infos[idx];
    const layer = info.layer;
    if (!layer.visible || layer.type === 'group') continue;
    if (layer.type === 'path' && layer.isClipMask) continue;
    const box = info.worldBox;
    const ab = findArtboardForBox(box, artboards, fallbackAb);

    // 1. Bounds check (out of artboard + bleed allowance)
    const outside =
      box.x + box.width < ab.x - bleedPx ||
      box.x > ab.x + ab.width + bleedPx ||
      box.y + box.height < ab.y - bleedPx ||
      box.y > ab.y + ab.height + bleedPx;
    if (outside) {
      issues.push({
        id: `bounds_${layer.id}`,
        severity: 'error',
        category: 'bounds',
        layerId: layer.id,
        layerName: layer.name,
        message: `Слой «${layer.name}» полностью находится за пределами артборда «${ab.name}».`,
        suggestion: `Переместите или впишите слой в область артборда (${ab.width}×${ab.height} px).`,
      });
    } else {
      const overhang = Math.max(
        ab.x - box.x,
        ab.y - box.y,
        box.x + box.width - (ab.x + ab.width),
        box.y + box.height - (ab.y + ab.height)
      );
      if (overhang > bleedPx + 2) {
        issues.push({
          id: `bounds_${layer.id}`,
          severity: 'warning',
          category: 'bounds',
          layerId: layer.id,
          layerName: layer.name,
          message: `Слой «${layer.name}» выступает за края артборда на ${Math.round(overhang)} px.`,
          suggestion: 'Скорректируйте положение или размер слоя, чтобы не обрезать края при экспорте.',
        });
      }
    }

    // 2. Bleed coverage check for edge-touching shapes, images, and filled frames
    const isFilledFrame =
      (layer.type === 'frame' || layer.type === 'instance') &&
      resolveLayerFills(layer).some((f) => f.visible);
    if (
      !outside &&
      bleedPx > 0.5 &&
      (layer.type === 'path' || layer.type === 'image' || isFilledFrame)
    ) {
      const touchesLeftShort = box.x <= ab.x + 2 && box.x > ab.x - bleedPx + 1;
      const touchesRightShort =
        box.x + box.width >= ab.x + ab.width - 2 &&
        box.x + box.width < ab.x + ab.width + bleedPx - 1;
      const touchesTopShort = box.y <= ab.y + 2 && box.y > ab.y - bleedPx + 1;
      const touchesBottomShort =
        box.y + box.height >= ab.y + ab.height - 2 &&
        box.y + box.height < ab.y + ab.height + bleedPx - 1;

      if (touchesLeftShort || touchesRightShort || touchesTopShort || touchesBottomShort) {
        issues.push({
          id: `bleed_${layer.id}`,
          severity: 'warning',
          category: 'bleed',
          layerId: layer.id,
          layerName: layer.name,
          message: `Слой «${layer.name}» доходит до края листа, но не заходит в вылеты (${bleedMm} мм) — возможна белая полоса после обрезки.`,
          suggestion: `Продлите фон или иллюстрацию до красной пунктирной рамки вылетов (+${bleedMm} мм за край).`,
        });
      }
    }

    // 3. Image effective DPI check
    if (layer.type === 'image') {
      hasRgbRaster = true;
      const effDpi = computeImageEffectiveDpi(layer, scene, assetDims);
      if (effDpi !== null && scene.dpi >= 250) {
        if (effDpi < 150) {
          issues.push({
            id: `dpi_${layer.id}`,
            severity: 'error',
            category: 'dpi',
            layerId: layer.id,
            layerName: layer.name,
            message: `Низкое качество изображения «${layer.name}» для печати: ~${Math.round(effDpi)} DPI (нужно 250–300 DPI).`,
            suggestion: 'Уменьшите размер картинки на макете или замените её на файл более высокого разрешения.',
          });
        } else if (effDpi < 250) {
          issues.push({
            id: `dpi_${layer.id}`,
            severity: 'warning',
            category: 'dpi',
            layerId: layer.id,
            layerName: layer.name,
            message: `Пониженное разрешение изображения «${layer.name}»: ~${Math.round(effDpi)} DPI (рекомендуется 300 DPI).`,
            suggestion: 'При печати может быть заметна небольшая зернистость — по возможности используйте исходник покрупнее.',
          });
        }
      }
    }

    // 4. Gradient / CMYK color checks on PathLayer, FrameLayer & InstanceLayer
    if (layer.type === 'path' || layer.type === 'frame' || layer.type === 'instance') {
      const visibleFills = resolveLayerFills(layer).filter((f) => f.visible);
      const visibleStrokes = resolveLayerStrokes(layer).filter(
        (s) => s.visible && s.stroke.width > 0
      );
      if (
        visibleFills.some((f) => isGradientPaint(f.paint)) ||
        visibleStrokes.some((s) => isGradientPaint(s.stroke.color))
      ) {
        hasRgbGradient = true;
      }
      if (isCmykMode) {
        for (const f of visibleFills) {
          checkPaintCmykInk(f.paint, layer, 'fill', issues);
        }
        for (const s of visibleStrokes) {
          checkPaintCmykInk(s.stroke.color, layer, 'stroke', issues);
        }
      }
    }

    // 5. Typography, safe margin, contrast & CMYK rich black on TextLayer
    if (layer.type === 'text') {
      const visibleFills = resolveLayerFills(layer).filter((f) => f.visible);
      const visibleStrokes = resolveLayerStrokes(layer).filter(
        (s) => s.visible && s.stroke.width > 0
      );
      if (
        visibleFills.some((f) => isGradientPaint(f.paint)) ||
        visibleStrokes.some((s) => isGradientPaint(s.stroke.color))
      ) {
        hasRgbGradient = true;
      }

      if (layer.content.trim().length === 0) continue;
      if (layer.boxWidth && !layer.pathId && layoutTextLayer(layer).overflow) {
        issues.push({
          id: `overflow_${layer.id}`, severity: 'warning', category: 'typography',
          layerId: layer.id, layerName: layer.name,
          message: `Текст не помещается в рамку «${layer.name}». Скрытая часть не попадёт в экспорт.`,
          suggestion: 'Увеличьте рамку или дважды нажмите на нижнюю ручку.',
        });
      }

      const worldDecomp = decomposeMatrix(info.worldMatrix);
      const effectivePx = layer.fontSize * Math.max(0.05, Math.abs(worldDecomp.scaleY));

      if (scene.dpi >= 250) {
        const pt = (effectivePx * 72) / scene.dpi;
        if (pt < 6) {
          issues.push({
            id: `type_${layer.id}`,
            severity: 'error',
            category: 'typography',
            layerId: layer.id,
            layerName: layer.name,
            message: `Слишком мелкий кегль для печати (${scene.dpi} dpi): «${layer.name}» ~${pt.toFixed(1)} pt.`,
            suggestion: `Увеличьте размер шрифта хотя бы до 8 pt (~${Math.ceil((8 * scene.dpi) / 72)} px при ${scene.dpi} dpi).`,
          });
        } else if (pt < 8) {
          issues.push({
            id: `type_${layer.id}`,
            severity: 'warning',
            category: 'typography',
            layerId: layer.id,
            layerName: layer.name,
            message: `Мелкий кегль для печати (${scene.dpi} dpi): «${layer.name}» ~${pt.toFixed(1)} pt (< 8 pt).`,
            suggestion: `Рекомендуемый минимальный кегль для ${scene.dpi} dpi — 8 pt.`,
          });
        }
      } else if (effectivePx < 10) {
        issues.push({
          id: `type_${layer.id}`,
          severity: 'warning',
          category: 'typography',
          layerId: layer.id,
          layerName: layer.name,
          message: `Мелкий шрифт у слоя «${layer.name}»: ${effectivePx.toFixed(1)} px (< 10 px).`,
          suggestion: 'Увеличьте размер шрифта для комфортной читаемости на экране.',
        });
      }

      if (!outside && safePx > 0.5) {
        const minMargin = Math.min(
          box.x - ab.x,
          box.y - ab.y,
          ab.x + ab.width - (box.x + box.width),
          ab.y + ab.height - (box.y + box.height)
        );
        if (minMargin < safePx - 0.5) {
          issues.push({
            id: `safe_${layer.id}`,
            severity: 'warning',
            category: 'safe_margin',
            layerId: layer.id,
            layerName: layer.name,
            message: `Текст «${layer.name}» ближе ${safeMarginMm} мм к краю обрезки — текст может попасть под нож.`,
            suggestion: `Сдвиньте текст внутрь за голубую пунктирную линию охранной зоны (${safeMarginMm} мм).`,
          });
        }
      }

      if (isCmykMode) {
        for (const f of visibleFills) {
          if (typeof f.paint !== 'string') continue;
          const norm = normalizeHexColor(f.paint);
          if (!norm) continue;
          const cmyk = hexToCmyk(norm);
          if (isRichBlack(cmyk)) {
            if (!issues.some((i) => i.id === `rich_black_${layer.id}`)) {
              issues.push({
                id: `rich_black_${layer.id}`,
                severity: 'warning',
                category: 'color',
                layerId: layer.id,
                layerName: layer.name,
                message: `Текст «${layer.name}» задан составным чёрным (${formatCmyk(cmyk)}) вместо чистого 0/0/0/100.`,
                suggestion: 'При смещении печатных форм у букв может появиться цветная окантовка — замените цвет на 100% Black.',
                fixAction: 'pure_black',
              });
            }
          } else if (isExcessiveInk(cmyk)) {
            if (!issues.some((i) => i.id === `ink_text_${layer.id}`)) {
              issues.push({
                id: `ink_text_${layer.id}`,
                severity: 'warning',
                category: 'color',
                layerId: layer.id,
                layerName: layer.name,
                message: `Сумма красок у текста «${layer.name}» превышает 280% (${totalInkCoverage(cmyk)}%).`,
                suggestion: 'Снизьте плотность цвета или используйте чистый чёрный 0/0/0/100.',
              });
            }
          }
        }
      }

      if (visibleFills.length > 0 && info.effectiveOpacity > 0.01) {
        const cy = box.y + box.height / 2;
        const samplePoints: Point2D[] =
          box.width >= 24
            ? [
                { x: box.x + box.width * 0.25, y: cy },
                { x: box.x + box.width * 0.5, y: cy },
                { x: box.x + box.width * 0.75, y: cy },
              ]
            : [{ x: box.x + box.width * 0.5, y: cy }];

        const textLocalBox = computeLayerLocalBBox(layer, scene.layers);
        const samples: Array<{ ratio: number; textHex: string; bgHex: string }> = [];

        for (const pt of samplePoints) {
          const { bg, obscuredByUnsampledImage } = sampleBackgroundAtPoint(
            idx,
            pt,
            infos,
            infoById,
            ab,
            imageSampler
          );
          if (obscuredByUnsampledImage) continue;

          const textLocalPt = applyMatrixToPoint(info.invWorldMatrix, pt);
          let fgRgb = bg;
          let hasOpaqueSolidSingle = false;
          let exactSolidHex: string | null = null;

          if (
            visibleFills.length === 1 &&
            typeof visibleFills[0].paint === 'string' &&
            info.effectiveOpacity >= 0.995 &&
            visibleFills[0].opacity >= 0.995 &&
            (!layer.blendMode || layer.blendMode === 'normal')
          ) {
            const parsed = parseColorRgba(visibleFills[0].paint);
            if (parsed && parsed.a >= 0.995) {
              hasOpaqueSolidSingle = true;
              exactSolidHex = normalizeHexColor(visibleFills[0].paint) ?? rgbToHex(parsed);
            }
          }

          let anyTextPaint = false;
          if (!hasOpaqueSolidSingle) {
            for (const entry of visibleFills) {
              const evaluated = evaluatePaintAtLocalPoint(
                entry.paint,
                textLocalPt,
                textLocalBox
              );
              if (!evaluated) continue;
              const effAlpha =
                evaluated.a * clamp(entry.opacity, 0, 1) * info.effectiveOpacity;
              if (effAlpha <= 0.005) continue;
              fgRgb = compositeOver(fgRgb, { ...evaluated, a: effAlpha }, layer.blendMode);
              anyTextPaint = true;
            }
          }

          const textHex = hasOpaqueSolidSingle
            ? exactSolidHex!
            : anyTextPaint
              ? rgbToHex(fgRgb)
              : null;
          if (!textHex) continue;

          const bgHex = rgbToHex(bg);
          samples.push({
            ratio: contrastRatio(textHex, bgHex),
            textHex,
            bgHex,
          });
        }

        if (samples.length > 0) {
          samples.sort((a, b) => a.ratio - b.ratio);
          const median = samples[Math.floor(samples.length / 2)];
          const isLarge =
            scene.dpi >= 250
              ? (effectivePx * 72) / scene.dpi >= 18 ||
                ((effectivePx * 72) / scene.dpi >= 14 && layer.fontWeight >= 700)
              : effectivePx >= 24 ||
                (effectivePx >= 18.66 && layer.fontWeight >= 700);
          const minRequired = isLarge ? 3.0 : 4.5;
          if (median.ratio < minRequired) {
            issues.push({
              id: `contrast_${layer.id}`,
              severity: median.ratio < 3.0 ? 'error' : 'warning',
              category: 'contrast',
              layerId: layer.id,
              layerName: layer.name,
              message: `Низкий контраст текста «${layer.name}» (${median.ratio.toFixed(2)}:1, нужно ${minRequired}:1; текст ${median.textHex} на ${median.bgHex}).`,
              suggestion: 'Сделайте цвет текста темнее или светлее относительно подложки.',
            });
          }
        }
      }
    }
  }

  if (isCmykMode && (hasRgbRaster || hasRgbGradient)) {
    issues.push({
      id: 'color_rgb_elements',
      severity: 'warning',
      category: 'color',
      message: `В CMYK-макете есть ${hasRgbRaster ? 'растровые фото' : ''}${hasRgbRaster && hasRgbGradient ? ' и ' : ''}${hasRgbGradient ? 'градиенты' : ''} — в PDF они сохраняются в DeviceRGB.`,
      suggestion: 'Сплошные векторные заливки, обводки и текст экспортируются в нативном DeviceCMYK.',
    });
  }

  const errCount = issues.filter((i) => i.severity === 'error').length;
  const warnCount = issues.filter((i) => i.severity === 'warning').length;
  const summary =
    issues.length === 0
      ? `Проверка макета (${scene.dpi} dpi): проблем не обнаружено.`
      : `Проверка макета (${scene.dpi} dpi): ошибок — ${errCount}, предупреждений — ${warnCount}.`;

  return {
    checkedAt: Date.now(),
    dpi: scene.dpi,
    issues,
    summary,
  };
}
