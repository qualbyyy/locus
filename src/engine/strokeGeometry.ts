import { clamp, computeSubPathsBBox } from '../core/math';
import { sanitizeDashArray, sanitizeStrokeMarker } from '../core/paint';
import type {
  AnchorPoint,
  BBox,
  Point2D,
  StrokeAlign,
  StrokeMarker,
  StrokeMarkerType,
  StrokeStyle,
  SubPath,
} from '../core/types';
import {
  extractSubPathsFromItem,
  pruneRedundantSubPathAnchors,
  withHeadlessProject,
} from './booleans';

export interface StrokeGeometryResult {
  /** Заполненные контуры полос обводки (inside / outside для закрытых контуров). */
  filledStrokeSubPaths: SubPath[];
  /** Контуры, рисуемые обычной центральной обводкой (возможно укороченные под маркеры). */
  centerStrokeSubPaths: SubPath[];
  /** Заполненные контуры маркеров на концах открытых подконтуров. */
  markerFillSubPaths: SubPath[];
  /** Реальный локальный bbox окрашенной обводки (полосы + маркеры + центральные линии). */
  paintedBBox: BBox | null;
}

const EMPTY_RESULT: StrokeGeometryResult = {
  filledStrokeSubPaths: [],
  centerStrokeSubPaths: [],
  markerFillSubPaths: [],
  paintedBBox: null,
};

const resultCache = new WeakMap<
  SubPath[],
  WeakMap<StrokeStyle, Map<string, StrokeGeometryResult>>
>();

function unionBBox(a: BBox | null, b: BBox | null): BBox | null {
  if (!a) return b;
  if (!b) return a;
  const minX = Math.min(a.x, b.x);
  const minY = Math.min(a.y, b.y);
  const maxX = Math.max(a.x + a.width, b.x + b.width);
  const maxY = Math.max(a.y + a.height, b.y + b.height);
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

function expandBBox(box: BBox, pad: number): BBox {
  if (pad <= 0) return box;
  return {
    x: box.x - pad,
    y: box.y - pad,
    width: box.width + pad * 2,
    height: box.height + pad * 2,
  };
}

function buildLocalPaperPath(scope: paper.PaperScope, sp: SubPath): paper.Path {
  const path = new scope.Path({ insert: false });
  for (const a of sp.anchors) {
    path.add(
      new scope.Segment(
        new scope.Point(a.x, a.y),
        new scope.Point(a.handleIn.x, a.handleIn.y),
        new scope.Point(a.handleOut.x, a.handleOut.y)
      )
    );
  }
  path.closed = sp.closed;
  return path;
}

function buildLocalPaperItem(
  scope: paper.PaperScope,
  subpaths: SubPath[],
  fillRule: 'nonzero' | 'evenodd'
): paper.PathItem | null {
  const paths = subpaths
    .filter((sp) => sp.anchors.length >= 2)
    .map((sp) => buildLocalPaperPath(scope, sp));
  if (paths.length === 0) return null;
  if (paths.length === 1) {
    paths[0].fillRule = fillRule;
    return paths[0];
  }
  const cp = new scope.CompoundPath({ children: paths, insert: false });
  cp.fillRule = fillRule;
  return cp;
}

interface MarkerMetrics {
  length: number;
  width: number;
  trim: number;
}

function getMarkerMetrics(strokeWidth: number, marker: StrokeMarker): MarkerMetrics {
  const scale = clamp(marker.scale ?? 1, 0.25, 10);
  const w = Math.max(0.5, strokeWidth);
  switch (marker.type) {
    case 'arrow': {
      const length = w * 3.4 * scale;
      const width = w * 2.6 * scale;
      return { length, width, trim: length * 0.62 };
    }
    case 'triangle': {
      const length = w * 3.0 * scale;
      const width = w * 2.4 * scale;
      return { length, width, trim: length * 0.92 };
    }
    case 'circle': {
      const diameter = w * 2.4 * scale;
      return { length: diameter, width: diameter, trim: diameter * 0.45 };
    }
    case 'square': {
      const side = w * 2.2 * scale;
      return { length: side, width: side, trim: side * 0.45 };
    }
  }
}

function makeCornerAnchor(x: number, y: number): AnchorPoint {
  return {
    x,
    y,
    handleIn: { x: 0, y: 0 },
    handleOut: { x: 0, y: 0 },
    smooth: false,
  };
}

function buildMarkerSubPath(
  tip: Point2D,
  dir: Point2D,
  type: StrokeMarkerType,
  length: number,
  width: number
): SubPath {
  const dx = dir.x;
  const dy = dir.y;
  const nx = -dy;
  const ny = dx;

  // Перевод локальных координат маркера:
  // u — вдоль направления маркера (0 = вершина на конце кривой, -length = основание)
  // v — поперёк (перпендикулярно)
  const pt = (u: number, v: number): Point2D => ({
    x: tip.x + dx * u + nx * v,
    y: tip.y + dy * u + ny * v,
  });

  if (type === 'triangle') {
    const p0 = pt(0, 0);
    const p1 = pt(-length, width / 2);
    const p2 = pt(-length, -width / 2);
    return {
      closed: true,
      anchors: [
        makeCornerAnchor(p0.x, p0.y),
        makeCornerAnchor(p1.x, p1.y),
        makeCornerAnchor(p2.x, p2.y),
      ],
    };
  }

  if (type === 'arrow') {
    const p0 = pt(0, 0);
    const p1 = pt(-length, width / 2);
    const p2 = pt(-length * 0.68, 0);
    const p3 = pt(-length, -width / 2);
    return {
      closed: true,
      anchors: [
        makeCornerAnchor(p0.x, p0.y),
        makeCornerAnchor(p1.x, p1.y),
        makeCornerAnchor(p2.x, p2.y),
        makeCornerAnchor(p3.x, p3.y),
      ],
    };
  }

  if (type === 'square') {
    const halfL = length / 2;
    const halfW = width / 2;
    const p0 = pt(halfL * 0.2, -halfW);
    const p1 = pt(halfL * 0.2, halfW);
    const p2 = pt(-length + halfL * 0.2, halfW);
    const p3 = pt(-length + halfL * 0.2, -halfW);
    return {
      closed: true,
      anchors: [
        makeCornerAnchor(p0.x, p0.y),
        makeCornerAnchor(p1.x, p1.y),
        makeCornerAnchor(p2.x, p2.y),
        makeCornerAnchor(p3.x, p3.y),
      ],
    };
  }

  // circle: центр смещён чуть назад от вершины, 4 кубических сегмента
  const r = Math.max(0.25, width / 2);
  const c = pt(-r * 0.8, 0);
  const k = r * 0.5522847498;
  const pts: AnchorPoint[] = [
    {
      x: c.x + dx * r,
      y: c.y + dy * r,
      handleIn: { x: -nx * k, y: -ny * k },
      handleOut: { x: nx * k, y: ny * k },
      smooth: true,
    },
    {
      x: c.x + nx * r,
      y: c.y + ny * r,
      handleIn: { x: dx * k, y: dy * k },
      handleOut: { x: -dx * k, y: -dy * k },
      smooth: true,
    },
    {
      x: c.x - dx * r,
      y: c.y - dy * r,
      handleIn: { x: nx * k, y: ny * k },
      handleOut: { x: -nx * k, y: -ny * k },
      smooth: true,
    },
    {
      x: c.x - nx * r,
      y: c.y - ny * r,
      handleIn: { x: -dx * k, y: -dy * k },
      handleOut: { x: dx * k, y: dy * k },
      smooth: true,
    },
  ];
  return { closed: true, anchors: pts };
}

function getEndpointOutwardDir(path: paper.Path, atStart: boolean): Point2D | null {
  const len = path.length;
  if (!Number.isFinite(len) || len <= 1e-4) return null;
  const eps = Math.min(len * 0.01, 0.5);
  let tangent = atStart ? path.getTangentAt(0) : path.getTangentAt(len);
  if (!tangent || tangent.length <= 1e-6) {
    tangent = atStart ? path.getTangentAt(eps) : path.getTangentAt(Math.max(0, len - eps));
  }
  if (!tangent || tangent.length <= 1e-6) {
    const pA = atStart ? path.getPointAt(0) : path.getPointAt(Math.max(0, len - eps));
    const pB = atStart ? path.getPointAt(eps) : path.getPointAt(len);
    if (!pA || !pB) return null;
    const vx = pB.x - pA.x;
    const vy = pB.y - pA.y;
    const norm = Math.hypot(vx, vy);
    if (norm <= 1e-6) return null;
    return atStart ? { x: -vx / norm, y: -vy / norm } : { x: vx / norm, y: vy / norm };
  }
  const norm = Math.hypot(tangent.x, tangent.y);
  if (norm <= 1e-6) return null;
  return atStart
    ? { x: -tangent.x / norm, y: -tangent.y / norm }
    : { x: tangent.x / norm, y: tangent.y / norm };
}

function sliceOpenPaperPath(
  path: paper.Path,
  trimStart: number,
  trimEnd: number
): paper.Path | null {
  const len = path.length;
  if (!Number.isFinite(len) || len <= trimStart + trimEnd + 1e-3) {
    return null;
  }
  let working = path.clone({ insert: false }) as paper.Path;
  if (trimStart > 1e-4) {
    const loc = working.getLocationAt(trimStart);
    if (loc) {
      const rest = working.splitAt(loc);
      working.remove();
      if (!rest) return null;
      working = rest;
    }
  }
  if (trimEnd > 1e-4) {
    const curLen = working.length;
    const cutAt = curLen - trimEnd;
    if (cutAt <= 1e-3) {
      working.remove();
      return null;
    }
    const loc = working.getLocationAt(cutAt);
    if (loc) {
      const tail = working.splitAt(loc);
      if (tail) tail.remove();
    }
  }
  if (working.segments.length < 2 || working.length <= 1e-4) {
    working.remove();
    return null;
  }
  return working;
}

function toOpenLoopPath(scope: paper.PaperScope, sourcePath: paper.Path): paper.Path {
  if (!sourcePath.closed || sourcePath.segments.length < 2) {
    return sourcePath.clone({ insert: false }) as paper.Path;
  }
  const open = new scope.Path({ insert: false });
  for (const seg of sourcePath.segments) {
    open.add(
      new scope.Segment(
        seg.point.clone(),
        seg.handleIn.clone(),
        seg.handleOut.clone()
      )
    );
  }
  const first = sourcePath.segments[0];
  open.add(
    new scope.Segment(
      first.point.clone(),
      first.handleIn.clone(),
      new scope.Point(0, 0)
    )
  );
  open.segments[0].handleIn = new scope.Point(0, 0);
  open.closed = false;
  return open;
}

function splitPathByDashArray(
  scope: paper.PaperScope,
  sourcePath: paper.Path,
  dashArray: number[],
  dashOffset: number
): paper.Path[] {
  const openSource = toOpenLoopPath(scope, sourcePath);
  const len = openSource.length;
  if (!Number.isFinite(len) || len <= 1e-4) {
    openSource.remove();
    return [];
  }
  const pattern = dashArray.length % 2 === 1 ? [...dashArray, ...dashArray] : dashArray;
  const cycle = pattern.reduce((a, b) => a + b, 0);
  if (cycle <= 1e-4) return [openSource];

  let offset = ((dashOffset % cycle) + cycle) % cycle;
  let patIdx = 0;
  let draw = true;
  while (offset >= pattern[patIdx] - 1e-6) {
    offset -= pattern[patIdx];
    patIdx = (patIdx + 1) % pattern.length;
    draw = !draw;
  }

  const pieces: paper.Path[] = [];
  let pos = 0;
  let remaining = pattern[patIdx] - offset;
  let guard = 0;
  const maxDashes = 600;

  while (pos < len - 1e-4 && guard++ < maxDashes) {
    const segEnd = Math.min(len, pos + remaining);
    if (draw && segEnd - pos > 1e-3) {
      const piece = sliceOpenPaperPath(openSource, pos, Math.max(0, len - segEnd));
      if (piece) {
        piece.closed = false;
        pieces.push(piece);
      }
    }
    pos = segEnd;
    patIdx = (patIdx + 1) % pattern.length;
    draw = !draw;
    remaining = pattern[patIdx];
  }

  openSource.remove();
  return pieces;
}

function buildAlignedClosedStrokeSubPaths(
  scope: paper.PaperScope,
  closedSubPaths: SubPath[],
  fillRule: 'nonzero' | 'evenodd',
  stroke: StrokeStyle,
  align: Exclude<StrokeAlign, 'center'>
): SubPath[] {
  const fillRegion = buildLocalPaperItem(scope, closedSubPaths, fillRule);
  if (!fillRegion) return [];

  const doubleWidth = stroke.width * 2;
  const join = stroke.lineJoin ?? 'round';
  const cap = stroke.lineCap ?? 'round';
  const dash = sanitizeDashArray(stroke.dashArray);

  let band: paper.PathItem | null = null;

  if (dash && dash.length > 0) {
    const dashOffset = stroke.dashOffset ?? 0;
    for (const sp of closedSubPaths) {
      if (sp.anchors.length < 2) continue;
      const p = buildLocalPaperPath(scope, sp);
      // Разрезаем замкнутый путь в стартовой точке, чтобы sliceOpenPaperPath работал по всей длине
      const pieces = splitPathByDashArray(scope, p, dash, dashOffset);
      p.remove();
      for (const piece of pieces) {
        const pieceOutline = piece.outline({
          width: doubleWidth,
          join,
          cap,
          miterLimit: 10,
          insert: false,
        });
        piece.remove();
        if (!band) {
          band = pieceOutline;
        } else {
          const united: paper.PathItem = band.unite(pieceOutline, { insert: false });
          band.remove();
          pieceOutline.remove();
          band = united;
        }
      }
    }
  } else {
    const strokeSource = buildLocalPaperItem(scope, closedSubPaths, fillRule);
    if (strokeSource) {
      band = strokeSource.outline({
        width: doubleWidth,
        join,
        cap,
        miterLimit: 10,
        insert: false,
      });
      strokeSource.remove();
    }
  }

  if (!band) {
    fillRegion.remove();
    return [];
  }

  const clipped =
    align === 'inside'
      ? band.intersect(fillRegion, { insert: false })
      : band.subtract(fillRegion, { insert: false });

  band.remove();
  fillRegion.remove();

  const rawSubpaths = extractSubPathsFromItem(scope, clipped);
  clipped.remove();
  return pruneRedundantSubPathAnchors(rawSubpaths);
}

export function computeLocalStrokeGeometry(
  subpaths: SubPath[],
  fillRule: 'nonzero' | 'evenodd',
  stroke: StrokeStyle
): StrokeGeometryResult {
  if (!stroke || stroke.width <= 0 || subpaths.length === 0) {
    return EMPTY_RESULT;
  }

  let byStroke = resultCache.get(subpaths);
  if (byStroke) {
    const byRule = byStroke.get(stroke);
    const cached = byRule?.get(fillRule);
    if (cached) return cached;
  }

  const align: StrokeAlign = stroke.strokeAlign ?? 'center';
  const startMarker = sanitizeStrokeMarker(stroke.startMarker);
  const endMarker = sanitizeStrokeMarker(stroke.endMarker);

  const closedSubPaths: SubPath[] = [];
  const openSubPaths: SubPath[] = [];
  for (const sp of subpaths) {
    if (sp.anchors.length < 2) continue;
    if (sp.closed) {
      closedSubPaths.push(sp);
    } else {
      openSubPaths.push(sp);
    }
  }

  // Быстрый путь: стандартная центральная обводка без маркеров
  if (align === 'center' && !startMarker && !endMarker) {
    const baseBox = computeSubPathsBBox(subpaths);
    const paintedBBox =
      baseBox.width > 0 || baseBox.height > 0 || subpaths.some((s) => s.anchors.length > 0)
        ? expandBBox(baseBox, stroke.width / 2)
        : null;
    const res: StrokeGeometryResult = {
      filledStrokeSubPaths: [],
      centerStrokeSubPaths: subpaths,
      markerFillSubPaths: [],
      paintedBBox,
    };
    cacheResult(subpaths, stroke, fillRule, res);
    return res;
  }

  const filledStrokeSubPaths: SubPath[] = [];
  const centerStrokeSubPaths: SubPath[] = [];
  const markerFillSubPaths: SubPath[] = [];

  if (align === 'center') {
    centerStrokeSubPaths.push(...closedSubPaths);
  }

  const needsHeadless =
    (align !== 'center' && closedSubPaths.length > 0) ||
    ((Boolean(startMarker) || Boolean(endMarker)) && openSubPaths.length > 0);

  if (needsHeadless) {
    withHeadlessProject((scope) => {
      if (align !== 'center' && closedSubPaths.length > 0) {
        const aligned = buildAlignedClosedStrokeSubPaths(
          scope,
          closedSubPaths,
          fillRule,
          stroke,
          align
        );
        filledStrokeSubPaths.push(...aligned);
      }

      if (openSubPaths.length > 0) {
        if (!startMarker && !endMarker) {
          centerStrokeSubPaths.push(...openSubPaths);
        } else {
          for (const sp of openSubPaths) {
            const path = buildLocalPaperPath(scope, sp);
            const len = path.length;
            if (!Number.isFinite(len) || len <= 1e-4) {
              path.remove();
              centerStrokeSubPaths.push(sp);
              continue;
            }

            let startM = startMarker ? getMarkerMetrics(stroke.width, startMarker) : null;
            let endM = endMarker ? getMarkerMetrics(stroke.width, endMarker) : null;
            const totalTrim = (startM?.trim ?? 0) + (endM?.trim ?? 0);
            if (totalTrim > len * 0.85 && totalTrim > 1e-6) {
              const factor = (len * 0.85) / totalTrim;
              if (startM) {
                startM = {
                  length: startM.length * factor,
                  width: startM.width * factor,
                  trim: startM.trim * factor,
                };
              }
              if (endM) {
                endM = {
                  length: endM.length * factor,
                  width: endM.width * factor,
                  trim: endM.trim * factor,
                };
              }
            }

            let appliedStartTrim = 0;
            let appliedEndTrim = 0;

            if (startMarker && startM) {
              const dir = getEndpointOutwardDir(path, true);
              const tip = path.getPointAt(0);
              if (dir && tip) {
                markerFillSubPaths.push(
                  buildMarkerSubPath(
                    { x: tip.x, y: tip.y },
                    dir,
                    startMarker.type,
                    startM.length,
                    startM.width
                  )
                );
                appliedStartTrim = startM.trim;
              }
            }

            if (endMarker && endM) {
              const dir = getEndpointOutwardDir(path, false);
              const tip = path.getPointAt(len);
              if (dir && tip) {
                markerFillSubPaths.push(
                  buildMarkerSubPath(
                    { x: tip.x, y: tip.y },
                    dir,
                    endMarker.type,
                    endM.length,
                    endM.width
                  )
                );
                appliedEndTrim = endM.trim;
              }
            }

            const trimmed = sliceOpenPaperPath(
              path,
              appliedStartTrim,
              appliedEndTrim
            );
            path.remove();
            if (trimmed) {
              const extracted = extractSubPathsFromItem(scope, trimmed);
              trimmed.remove();
              centerStrokeSubPaths.push(...extracted);
            }
          }
        }
      }
    });
  } else {
    centerStrokeSubPaths.push(...openSubPaths);
  }

  let paintedBBox: BBox | null = null;
  if (filledStrokeSubPaths.length > 0) {
    paintedBBox = unionBBox(paintedBBox, computeSubPathsBBox(filledStrokeSubPaths));
  }
  if (markerFillSubPaths.length > 0) {
    paintedBBox = unionBBox(paintedBBox, computeSubPathsBBox(markerFillSubPaths));
  }
  if (centerStrokeSubPaths.length > 0) {
    const centerBox = computeSubPathsBBox(centerStrokeSubPaths);
    paintedBBox = unionBBox(paintedBBox, expandBBox(centerBox, stroke.width / 2));
  }

  const result: StrokeGeometryResult = {
    filledStrokeSubPaths,
    centerStrokeSubPaths,
    markerFillSubPaths,
    paintedBBox,
  };
  cacheResult(subpaths, stroke, fillRule, result);
  return result;
}

function cacheResult(
  subpaths: SubPath[],
  stroke: StrokeStyle,
  fillRule: 'nonzero' | 'evenodd',
  result: StrokeGeometryResult
): void {
  let byStroke = resultCache.get(subpaths);
  if (!byStroke) {
    byStroke = new WeakMap();
    resultCache.set(subpaths, byStroke);
  }
  let byRule = byStroke.get(stroke);
  if (!byRule) {
    byRule = new Map();
    byStroke.set(stroke, byRule);
  }
  byRule.set(fillRule, result);
}
