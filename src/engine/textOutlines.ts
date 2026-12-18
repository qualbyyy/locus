import type { Font } from '@pdf-lib/fontkit';
import paper from 'paper/dist/paper-core';
import {
  createFontkitFont,
  loadFontBytes,
  resolveEffectiveFontStyle,
  subscribeFonts,
} from '../core/fonts';
import {
  centerSubPathsAtOrigin,
  clamp,
  localToWorld,
} from '../core/math';
import type { FontStyle, Layer, PathLayer, Point2D, SubPath, TextLayer } from '../core/types';
import {
  buildTransformedPaperPath,
  resolvePathMatrixRelativeToText,
  resolveTextPathTracking,
} from './textOnPath';
import { sliceTextIntoStyledRuns } from '../core/textSpans';
import { applyTextTransform, layoutTextLayer } from './textLayout';

export { createFontkitFont };

interface FontkitPathCommand {
  command:
    | 'moveTo'
    | 'lineTo'
    | 'quadraticCurveTo'
    | 'bezierCurveTo'
    | 'closePath';
  args: number[];
}

export interface TextOutlinesResult {
  x: number;
  y: number;
  subpaths: SubPath[];
  fillRule: 'evenodd';
  glyphGroups: Array<{ char: string; count: number }>;
}

const fontObjectCache = new Map<string, Font>();
subscribeFonts(() => {
  fontObjectCache.clear();
});

function instantiateFontVariation(
  baseFont: Font,
  weight: TextLayer['fontWeight'],
  style: FontStyle
): Font {
  const vf = baseFont as unknown as {
    variationAxes?: Record<string, { min: number; default: number; max: number }>;
    getVariation?: (coords: Record<string, number>) => Font;
  };
  if (!vf.variationAxes || typeof vf.getVariation !== 'function') {
    return baseFont;
  }
  const coords: Record<string, number> = {};
  const wghtAxis = vf.variationAxes.wght;
  if (wghtAxis && Number.isFinite(wghtAxis.min) && Number.isFinite(wghtAxis.max)) {
    coords.wght = clamp(weight, wghtAxis.min, wghtAxis.max);
  }
  if (style === 'italic') {
    if (vf.variationAxes.ital) {
      coords.ital = vf.variationAxes.ital.max;
    } else if (vf.variationAxes.slnt) {
      coords.slnt = vf.variationAxes.slnt.min;
    }
  }
  if (Object.keys(coords).length === 0) {
    return baseFont;
  }
  try {
    return vf.getVariation(coords);
  } catch {
    return baseFont;
  }
}

async function getLoadedFont(
  family: TextLayer['fontFamily'],
  weight: TextLayer['fontWeight'],
  style: FontStyle = 'normal'
): Promise<Font> {
  const effectiveStyle = resolveEffectiveFontStyle(family, style);
  const key = `${family}:${weight}:${effectiveStyle}`;
  const cached = fontObjectCache.get(key);
  if (cached) {
    return cached;
  }
  const bytes = await loadFontBytes(family, weight, effectiveStyle);
  const baseFont = await createFontkitFont(bytes);
  const font = instantiateFontVariation(baseFont, weight, effectiveStyle);
  fontObjectCache.set(key, font);
  return font;
}

function isCollinearOpposite(hIn: Point2D, hOut: Point2D): boolean {
  const lenIn = Math.hypot(hIn.x, hIn.y);
  const lenOut = Math.hypot(hOut.x, hOut.y);
  if (lenIn <= 1e-3 || lenOut <= 1e-3) {
    return false;
  }
  const dot = (hIn.x * hOut.x + hIn.y * hOut.y) / (lenIn * lenOut);
  return dot < -0.995;
}

function extractPathSubPath(path: paper.Path): SubPath | null {
  if (path.segments.length < 2) {
    return null;
  }
  return {
    closed: path.closed,
    anchors: path.segments.map((seg) => {
      const hIn = { x: seg.handleIn.x, y: seg.handleIn.y };
      const hOut = { x: seg.handleOut.x, y: seg.handleOut.y };
      return {
        x: seg.point.x,
        y: seg.point.y,
        handleIn: hIn,
        handleOut: hOut,
        smooth: isCollinearOpposite(hIn, hOut),
      };
    }),
  };
}

function evalCubic(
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

function pointToSegmentDist(p: Point2D, a: Point2D, b: Point2D): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq <= 1e-10) return Math.hypot(p.x - a.x, p.y - a.y);
  const t = clamp(((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq, 0, 1);
  return Math.hypot(p.x - (a.x + dx * t), p.y - (a.y + dy * t));
}

function tryMergeSmoothCubicPair(
  prev: SubPath['anchors'][number],
  mid: SubPath['anchors'][number],
  next: SubPath['anchors'][number],
  tolerance: number
): { handleOut: Point2D; handleIn: Point2D; error: number } | null {
  const p0 = { x: prev.x, y: prev.y };
  const p3 = { x: mid.x, y: mid.y };
  const q3 = { x: next.x, y: next.y };

  const prevOutLen = Math.hypot(prev.handleOut.x, prev.handleOut.y);
  const midInLen = Math.hypot(mid.handleIn.x, mid.handleIn.y);
  const midOutLen = Math.hypot(mid.handleOut.x, mid.handleOut.y);
  const nextInLen = Math.hypot(next.handleIn.x, next.handleIn.y);

  const seg1Straight = prevOutLen <= 1e-3 && midInLen <= 1e-3;
  const seg2Straight = midOutLen <= 1e-3 && nextInLen <= 1e-3;

  // Merge redundant collinear straight segments
  if (seg1Straight && seg2Straight) {
    const d1x = p3.x - p0.x;
    const d1y = p3.y - p0.y;
    const d2x = q3.x - p3.x;
    const d2y = q3.y - p3.y;
    const l1 = Math.hypot(d1x, d1y);
    const l2 = Math.hypot(d2x, d2y);
    if (l1 > 1e-5 && l2 > 1e-5) {
      const dot = (d1x * d2x + d1y * d2y) / (l1 * l2);
      if (dot > 0.999) {
        const err = pointToSegmentDist(p3, p0, q3);
        if (err <= tolerance * 0.5) {
          return {
            handleOut: { x: 0, y: 0 },
            handleIn: { x: 0, y: 0 },
            error: err,
          };
        }
      }
    }
    return null;
  }

  // Strictly preserve sharp corners (only merge across C1 smooth junctions)
  if (!isCollinearOpposite(mid.handleIn, mid.handleOut)) {
    return null;
  }

  const p1 = { x: p0.x + prev.handleOut.x, y: p0.y + prev.handleOut.y };
  const p2 = { x: p3.x + mid.handleIn.x, y: p3.y + mid.handleIn.y };
  const q1 = { x: p3.x + mid.handleOut.x, y: p3.y + mid.handleOut.y };
  const q2 = { x: q3.x + next.handleIn.x, y: q3.y + next.handleIn.y };

  // Start tangent (pointing from p0 forward) & end tangent (pointing from q3 backward toward q2)
  const t0Raw =
    prevOutLen > 1e-4
      ? prev.handleOut
      : { x: p2.x - p0.x, y: p2.y - p0.y };
  const t1Raw =
    nextInLen > 1e-4
      ? next.handleIn
      : { x: q1.x - q3.x, y: q1.y - q3.y };
  const t0Len = Math.hypot(t0Raw.x, t0Raw.y);
  const t1Len = Math.hypot(t1Raw.x, t1Raw.y);
  if (t0Len <= 1e-5 || t1Len <= 1e-5) return null;

  const t0 = { x: t0Raw.x / t0Len, y: t0Raw.y / t0Len };
  const t1 = { x: t1Raw.x / t1Len, y: t1Raw.y / t1Len };

  // Limit total turning angle across merged arc (~115°) so ovals/C/O keep clean cardinal anchors
  const forwardEnd = { x: -t1.x, y: -t1.y };
  const turnCos = clamp(t0.x * forwardEnd.x + t0.y * forwardEnd.y, -1, 1);
  if (Math.acos(turnCos) > (115 * Math.PI) / 180) {
    return null;
  }

  // Sample 15 interior points across the two original cubic segments
  const samples: Point2D[] = [];
  const halfSteps = 8;
  for (let i = 1; i <= halfSteps; i += 1) {
    samples.push(evalCubic(p0, p1, p2, p3, i / halfSteps));
  }
  for (let i = 1; i < halfSteps; i += 1) {
    samples.push(evalCubic(p3, q1, q2, q3, i / halfSteps));
  }

  // Chord-length parameterization from p0 -> samples -> q3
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

  // Solve 2x2 linear least squares for positive handle lengths (alpha, beta)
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

  const alpha = (b0 * m11 - b1 * m01) / det;
  const beta = (m00 * b1 - m01 * b0) / det;

  const maxHandle = totalLen * 0.9;
  if (
    !Number.isFinite(alpha) ||
    !Number.isFinite(beta) ||
    alpha <= 0 ||
    beta <= 0 ||
    alpha > maxHandle ||
    beta > maxHandle
  ) {
    return null;
  }

  const fit1 = { x: p0.x + t0.x * alpha, y: p0.y + t0.y * alpha };
  const fit2 = { x: q3.x + t1.x * beta, y: q3.y + t1.y * beta };

  let maxErr = 0;
  for (let i = 0; i < samples.length; i += 1) {
    const pt = evalCubic(p0, fit1, fit2, q3, us[i]);
    const err = Math.hypot(pt.x - samples[i].x, pt.y - samples[i].y);
    if (err > maxErr) maxErr = err;
    if (maxErr > tolerance) return null;
  }

  return {
    handleOut: { x: t0.x * alpha, y: t0.y * alpha },
    handleIn: { x: t1.x * beta, y: t1.y * beta },
    error: maxErr,
  };
}

function optimizeGlyphSubpath(sp: SubPath, tolerance: number): SubPath {
  if (sp.anchors.length <= 4) return sp;

  const anchors = sp.anchors.map((a) => ({
    x: a.x,
    y: a.y,
    handleIn: { x: a.handleIn.x, y: a.handleIn.y },
    handleOut: { x: a.handleOut.x, y: a.handleOut.y },
    smooth: a.smooth,
  }));

  const minAnchors = sp.closed ? 4 : 2;
  let guard = anchors.length * 2;

  while (anchors.length > minAnchors && guard-- > 0) {
    let bestIdx = -1;
    let bestMerge: { handleOut: Point2D; handleIn: Point2D; error: number } | null = null;
    const n = anchors.length;

    const start = sp.closed ? 0 : 1;
    const end = sp.closed ? n : n - 1;
    for (let i = start; i < end; i += 1) {
      const prevIdx = (i - 1 + n) % n;
      const nextIdx = (i + 1) % n;
      const merged = tryMergeSmoothCubicPair(
        anchors[prevIdx],
        anchors[i],
        anchors[nextIdx],
        tolerance
      );
      if (merged && (!bestMerge || merged.error < bestMerge.error)) {
        bestMerge = merged;
        bestIdx = i;
      }
    }

    if (bestIdx === -1 || !bestMerge) break;

    const nNow = anchors.length;
    const prevIdx = (bestIdx - 1 + nNow) % nNow;
    const nextIdx = (bestIdx + 1) % nNow;
    anchors[prevIdx].handleOut = bestMerge.handleOut;
    anchors[prevIdx].smooth = isCollinearOpposite(
      anchors[prevIdx].handleIn,
      anchors[prevIdx].handleOut
    );
    anchors[nextIdx].handleIn = bestMerge.handleIn;
    anchors[nextIdx].smooth = isCollinearOpposite(
      anchors[nextIdx].handleIn,
      anchors[nextIdx].handleOut
    );
    anchors.splice(bestIdx, 1);
  }

  return { closed: sp.closed, anchors };
}

function glyphHasOverlaps(paths: paper.Path[]): boolean {
  for (let i = 0; i < paths.length; i += 1) {
    if (paths[i].getIntersections(paths[i]).length > 0) {
      return true;
    }
    for (let j = i + 1; j < paths.length; j += 1) {
      if (
        paths[i].bounds.intersects(paths[j].bounds) &&
        paths[i].getIntersections(paths[j]).length > 0
      ) {
        return true;
      }
    }
  }
  return false;
}

function resolveGlyphOverlaps(
  scope: paper.PaperScope,
  glyphSubpaths: SubPath[],
  simplifyTolerance: number
): SubPath[] {
  if (glyphSubpaths.length === 0) return [];

  const paths = glyphSubpaths
    .filter((sp) => sp.anchors.length >= 2)
    .map(
      (sp) =>
        new scope.Path({
          segments: sp.anchors.map(
            (a) =>
              new scope.Segment(
                new scope.Point(a.x, a.y),
                new scope.Point(a.handleIn.x, a.handleIn.y),
                new scope.Point(a.handleOut.x, a.handleOut.y)
              )
          ),
          closed: sp.closed,
          applyMatrix: false,
          insert: false,
        })
    );

  if (paths.length === 0) return [];

  let baseSubpaths = glyphSubpaths;
  if (glyphHasOverlaps(paths)) {
    const item: paper.PathItem =
      paths.length === 1
        ? paths[0]
        : new scope.CompoundPath({
            children: paths,
            fillRule: 'nonzero',
            applyMatrix: false,
            insert: false,
          });
    item.fillRule = 'nonzero';

    const resolved = item.unite(item, { insert: false });
    const extracted: SubPath[] = [];

    if (resolved instanceof scope.Path) {
      const sp = extractPathSubPath(resolved);
      if (sp) extracted.push(sp);
    } else if (resolved instanceof scope.CompoundPath) {
      for (const child of resolved.children) {
        if (child instanceof scope.Path) {
          const sp = extractPathSubPath(child);
          if (sp) extracted.push(sp);
        }
      }
    }

    if (extracted.length > 0) {
      baseSubpaths = extracted;
    }
  }

  return baseSubpaths.map((sp) => optimizeGlyphSubpath(sp, simplifyTolerance));
}

export async function convertTextLayerToOutlines(
  layer: TextLayer,
  pathLayer?: PathLayer | null,
  sceneLayers?: Layer[]
): Promise<TextOutlinesResult | null> {
  const font = await getLoadedFont(
    layer.fontFamily,
    layer.fontWeight,
    layer.fontStyle ?? 'normal'
  );
  const k = layer.fontSize / Math.max(1, font.unitsPerEm);
  const tracking = layer.letterSpacing ?? 0;
  const worldScale = (Math.abs(layer.scaleX) + Math.abs(layer.scaleY)) / 2 || 1;
  const simplifyTolerance = Math.max(0.08, layer.fontSize * worldScale * 0.0018);
  const worldSubpaths: SubPath[] = [];
  const glyphGroups: Array<{ char: string; count: number }> = [];

  const scopes = (
    paper.PaperScope as unknown as {
      _scopes?: Record<string, paper.PaperScope>;
    }
  )?._scopes;
  const fallbackScope = scopes
    ? Object.values(scopes).find((s) => Boolean(s.project))
    : undefined;
  const scope = new paper.PaperScope();
  scope.settings.applyMatrix = false;
  scope.settings.insertItems = false;
  new scope.Project(undefined as unknown as HTMLCanvasElement);

  try {
    const extractGlyphSubpaths = (
      glyphPath: unknown,
      toWorld: (gx: number, gy: number) => Point2D
    ): SubPath[] => {
      const rawCommands =
        (glyphPath as { commands?: FontkitPathCommand[] } | null)?.commands ?? [];
      const glyphSubpaths: SubPath[] = [];
      let curSubpath: SubPath | null = null;

      const finalizeSubpath = () => {
        if (!curSubpath) return;
        const anchors = curSubpath.anchors;
        if (anchors.length >= 2) {
          if (curSubpath.closed) {
            const first = anchors[0];
            const last = anchors[anchors.length - 1];
            if (Math.hypot(last.x - first.x, last.y - first.y) <= 1e-4) {
              first.handleIn = { x: last.handleIn.x, y: last.handleIn.y };
              anchors.pop();
            }
          }
          if (anchors.length >= 2) {
            for (const anchor of anchors) {
              anchor.smooth = isCollinearOpposite(
                anchor.handleIn,
                anchor.handleOut
              );
            }
            glyphSubpaths.push(curSubpath);
          }
        }
        curSubpath = null;
      };

      for (const cmd of rawCommands) {
        const { command, args } = cmd;
        if (command === 'moveTo') {
          finalizeSubpath();
          const pt = toWorld(args[0], args[1]);
          curSubpath = {
            closed: false,
            anchors: [
              {
                x: pt.x,
                y: pt.y,
                handleIn: { x: 0, y: 0 },
                handleOut: { x: 0, y: 0 },
                smooth: false,
              },
            ],
          };
        } else if (command === 'lineTo' && curSubpath) {
          const pt = toWorld(args[0], args[1]);
          curSubpath.anchors.push({
            x: pt.x,
            y: pt.y,
            handleIn: { x: 0, y: 0 },
            handleOut: { x: 0, y: 0 },
            smooth: false,
          });
        } else if (command === 'quadraticCurveTo' && curSubpath) {
          const anchors = curSubpath.anchors;
          const prev = anchors[anchors.length - 1];
          const qWorld = toWorld(args[0], args[1]);
          const p2World = toWorld(args[2], args[3]);
          prev.handleOut = {
            x: (2 / 3) * (qWorld.x - prev.x),
            y: (2 / 3) * (qWorld.y - prev.y),
          };
          anchors.push({
            x: p2World.x,
            y: p2World.y,
            handleIn: {
              x: (2 / 3) * (qWorld.x - p2World.x),
              y: (2 / 3) * (qWorld.y - p2World.y),
            },
            handleOut: { x: 0, y: 0 },
            smooth: false,
          });
        } else if (command === 'bezierCurveTo' && curSubpath) {
          const anchors = curSubpath.anchors;
          const prev = anchors[anchors.length - 1];
          const c1World = toWorld(args[0], args[1]);
          const c2World = toWorld(args[2], args[3]);
          const p3World = toWorld(args[4], args[5]);
          prev.handleOut = {
            x: c1World.x - prev.x,
            y: c1World.y - prev.y,
          };
          anchors.push({
            x: p3World.x,
            y: p3World.y,
            handleIn: {
              x: c2World.x - p3World.x,
              y: c2World.y - p3World.y,
            },
            handleOut: { x: 0, y: 0 },
            smooth: false,
          });
        } else if (command === 'closePath' && curSubpath) {
          curSubpath.closed = true;
          finalizeSubpath();
        }
      }

      finalizeSubpath();
      return glyphSubpaths;
    };

    if (pathLayer) {
      const relMatrix = resolvePathMatrixRelativeToText(
        pathLayer,
        layer,
        sceneLayers
      );
      const curve = buildTransformedPaperPath(
        scope,
        pathLayer,
        relMatrix,
        Boolean(layer.pathFlip)
      );
      if (curve) {

        const curveLen = curve.length;
        const singleLine = applyTextTransform(layer.content || '', layer.textTransform).replace(/\r?\n/g, ' ');
        if (singleLine.length > 0 && curveLen > 1e-4) {
          const run = font.layout(singleLine);
          const count = run.glyphs.length;
          const widths = run.positions.map((pos) => pos.xAdvance * k);
          const effectiveTracking = resolveTextPathTracking(
            curveLen,
            widths,
            tracking,
            curve.closed,
            layer.pathStretch
          );
          const totalW =
            widths.reduce((sum, w) => sum + w, 0) +
            Math.max(0, count - 1) * effectiveTracking;
          const baselineOffset = clamp(layer.pathBaselineOffset ?? 0, -200, 200);
          const baseOffset = (clamp(layer.pathOffset ?? 0, 0, 100) / 100) * curveLen;
          const alignShift =
            layer.align === 'center'
              ? (curveLen - totalW) / 2
              : layer.align === 'right'
                ? curveLen - totalW
                : 0;
          let cursor = baseOffset + alignShift;

          for (let j = 0; j < count; j += 1) {
            const glyph = run.glyphs[j];
            const pos = run.positions[j];
            const adv = widths[j];
            const mid = cursor + adv / 2;

            let sampledAt = mid;
            if (curve.closed) {
              sampledAt = ((mid % curveLen) + curveLen) % curveLen;
            } else if (mid < 0 || mid > curveLen) {
              cursor += adv + effectiveTracking;
              continue;
            }

            const anchorPt = curve.getPointAt(clamp(sampledAt, 0, curveLen));
            const tangent = curve.getTangentAt(clamp(sampledAt, 0, curveLen));
            if (anchorPt && tangent) {
              const bx = anchorPt.x + tangent.y * baselineOffset;
              const by = anchorPt.y - tangent.x * baselineOffset;
              const rad = Math.atan2(tangent.y, tangent.x);
              const cos = Math.cos(rad);
              const sin = Math.sin(rad);
              const glyphSubpaths = extractGlyphSubpaths(glyph.path, (gx, gy) => {
                const rx = pos.xOffset * k + gx * k - adv / 2;
                const ry = -(pos.yOffset * k + gy * k);
                return localToWorld(layer, {
                  x: bx + rx * cos - ry * sin,
                  y: by + rx * sin + ry * cos,
                });
              });
              if (glyphSubpaths.length > 0) {
                const resolved = resolveGlyphOverlaps(scope, glyphSubpaths, simplifyTolerance);
                if (resolved.length > 0) {
                  worldSubpaths.push(...resolved);
                  const cp = (glyph as unknown as { codePoints?: number[] }).codePoints;
                  const ch =
                    cp && cp.length > 0
                      ? String.fromCodePoint(...cp)
                      : singleLine[j] ?? '';
                  glyphGroups.push({ char: ch || 'Буква', count: resolved.length });
                }
              }
            }
            cursor += adv + effectiveTracking;
          }
        }
      }
    } else {
      const hasSpans = Boolean(layer.spans && layer.spans.length > 0);
      const loadedSpanFonts = new Map<string, Font>();
      if (hasSpans && layer.spans) {
        const uniqueKeys = new Map<
          string,
          { family: TextLayer['fontFamily']; weight: TextLayer['fontWeight']; style: FontStyle }
        >();
        for (const sp of layer.spans) {
          const fam = sp.fontFamily ?? layer.fontFamily;
          const wt = sp.fontWeight ?? layer.fontWeight;
          const st = resolveEffectiveFontStyle(fam, sp.fontStyle ?? layer.fontStyle ?? 'normal');
          uniqueKeys.set(`${fam}:${wt}:${st}`, { family: fam, weight: wt, style: st });
        }
        await Promise.all(
          Array.from(uniqueKeys.entries()).map(async ([kKey, spec]) => {
            loadedSpanFonts.set(kKey, await getLoadedFont(spec.family, spec.weight, spec.style));
          })
        );
      }

      const fontMeasure = (txt: string): number => {
        if (!txt) return 0;
        const run = font.layout(txt);
        return (
          run.positions.reduce((sum, pos) => sum + pos.xAdvance * k, 0) +
          Math.max(0, run.glyphs.length - 1) * tracking
        );
      };
      const layout = layoutTextLayer(layer, hasSpans ? undefined : fontMeasure);

      const layoutRunAt = (
        txt: string,
        startX: number,
        baselineY: number,
        startOffset: number
      ) => {
        if (!txt.length) return;
        const styledRuns = hasSpans
          ? sliceTextIntoStyledRuns(layer, txt, startOffset)
          : [
              {
                text: txt,
                start: startOffset,
                end: startOffset + txt.length,
                fill: layer.fill,
                fontSize: layer.fontSize,
                fontWeight: layer.fontWeight,
                fontStyle: resolveEffectiveFontStyle(layer.fontFamily, layer.fontStyle),
                fontFamily: layer.fontFamily,
                letterSpacing: tracking,
                hasSpanOverride: false,
              },
            ];

        let penX = startX;
        for (const styled of styledRuns) {
          const runFontKey = `${styled.fontFamily}:${styled.fontWeight}:${styled.fontStyle}`;
          const runFont = loadedSpanFonts.get(runFontKey) ?? font;
          const runK = styled.fontSize / Math.max(1, runFont.unitsPerEm);
          const runTrack = styled.letterSpacing;
          const runTol = Math.max(0.08, styled.fontSize * worldScale * 0.0018);

          const run = runFont.layout(styled.text);
          const count = run.glyphs.length;
          for (let j = 0; j < count; j += 1) {
            const glyph = run.glyphs[j];
            const pos = run.positions[j];
            const originX = penX + pos.xOffset * runK;
            const originY = baselineY - pos.yOffset * runK;
            const glyphSubpaths = extractGlyphSubpaths(glyph.path, (gx, gy) =>
              localToWorld(layer, {
                x: originX + gx * runK,
                y: originY - gy * runK,
              })
            );
            if (glyphSubpaths.length > 0) {
              const resolved = resolveGlyphOverlaps(scope, glyphSubpaths, runTol);
              if (resolved.length > 0) {
                worldSubpaths.push(...resolved);
                const cp = (glyph as unknown as { codePoints?: number[] }).codePoints;
                const ch =
                  cp && cp.length > 0
                    ? String.fromCodePoint(...cp)
                    : Array.from(styled.text)[j] ?? '';
                glyphGroups.push({ char: ch || 'Буква', count: resolved.length });
              }
            }
            penX += pos.xAdvance * runK + runTrack;
          }
        }
      };

      for (const line of layout.lines) {
        if (line.justified) {
          for (const word of line.words) {
            layoutRunAt(word.text, word.x, line.baselineY, word.startOffset);
          }
        } else {
          layoutRunAt(line.text, line.x, line.baselineY, line.startOffset);
        }
      }
    }
  } finally {
    scope.remove();
    if (fallbackScope && fallbackScope.project) {
      fallbackScope.activate();
    } else {
      paper.activate();
    }
  }

  if (worldSubpaths.length === 0) {
    return null;
  }

  const { subpaths, offset } = centerSubPathsAtOrigin(worldSubpaths);
  return {
    x: offset.x,
    y: offset.y,
    subpaths,
    fillRule: 'evenodd',
    glyphGroups,
  };
}
