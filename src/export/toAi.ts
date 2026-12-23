import { prepareExportText } from '../engine/textFaces';
import fontkit from '@pdf-lib/fontkit';
import {
  extractArtboardScene,
  getActiveArtboard,
  getSceneArtboards,
} from '../core/artboards';
import { getAsset } from '../core/assets';
import { hexToCmyk, normalizeHexColor, type CmykColor } from '../core/colorCmyk';
import { loadFontBytes, resolveEffectiveFontStyle } from '../core/fonts';
import {
  IDENTITY_MATRIX,
  applyMatrixToPoint,
  clamp,
  computeLayerLocalBBox,
  computeSubPathsBBox,
  degToRad,
  getLayerMatrix,
  isFullImageCrop,
  multiplyMatrices,
  normalizeImageCrop,
  type Matrix2D,
} from '../core/math';
import { getPrimaryColor, hasCustomStrokeGeometry, isGradientPaint, normalizeGradientStops, resolveGradientEndpoints, resolveLayerFills, resolveLayerStrokes, sanitizeDashArray } from '../core/paint';
import { mmToPt } from '../core/units';
import {
  computeTextOnPathLocalBBox,
  computeTextOnPathPlacements,
  resolveHostPathLayer,
} from '../engine/textOnPath';
import { applyTextTransform, layoutTextLayer } from '../engine/textLayout';
import { outlineLayerTree } from './outlineText';
import type {
  BBox,
  BlendMode,
  GradientPaint,
  Layer,
  Paint,
  PathLayer,
  Scene,
  TextLayer,
} from '../core/types';
import {
  hasRasterEffects,
  resolveEffectivePathGeometry,
} from '../engine/effects';
import { computeLocalStrokeGeometry } from '../engine/strokeGeometry';
import {
  createPrintMemoryBudget,
  rasterizeLayerForPrintPdf,
  type PrintMemoryBudget,
} from './printRaster';
import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFFont,
  PDFImage,
  PDFName,
  PDFNumber,
  PDFOperator,
  PDFOperatorNames,
  PDFPage,
  PDFRef,
  PDFString,
  cmyk,
  rgb,
  appendBezierCurve,
  clip,
  clipEvenOdd,
  closePath,
  endPath,
  fill,
  fillAndStroke,
  LineCapStyle,
  LineJoinStyle,
  lineTo,
  moveTo,
  popGraphicsState,
  pushGraphicsState,
  rectangle,
  setDashPattern,
  setFillingCmykColor,
  setFillingRgbColor,
  setGraphicsState,
  setLineCap,
  setLineJoin,
  setLineWidth,
  setStrokingCmykColor,
  setStrokingRgbColor,
  stroke,
} from 'pdf-lib';
import {
  isLinearCubic,
  parseColorToRgba,
  subPathToCubicSegments,
  type MappedPoint,
} from './pathData';
import {
  LOCUS_ROUNDTRIP_FILENAME,
  serializeRoundTripBytes,
} from './roundTrip';
import { buildRoundedRectSubPath } from '../engine/geometry';

import {
  inspectSceneForPrintExport,
  type PdfColorSpace,
  type PrintExportInspection,
} from './printInspect';
export {
  inspectSceneForPrintExport,
  type PdfColorSpace,
  type PrintExportInspection,
};

export interface AiExportOptions {
  /** Вписать фон артборда первым прямоугольником (по умолчанию `true`). */
  includeBackground?: boolean;
  /** ID артборда или `'all'` для многостраничного `.ai`. */
  artboardId?: string | 'all';
  colorSpace?: PdfColorSpace;
  includeBleed?: boolean;
  cropMarks?: boolean;
  outlineText?: boolean;
  includeLayers?: boolean;
  embedLocusProject?: boolean;
}



function fmtNum(v: number): number {
  return Number.isFinite(v) ? v : 0;
}

function ptPerPx(scene: Scene): number {
  const dpi = Number.isFinite(scene.dpi) && scene.dpi > 0 ? scene.dpi : 72;
  return 72 / Math.max(1, dpi);
}

/** Локальная точка слоя → PDF-точки (Y снизу вверх) с учётом матрицы и ptPerPx. */
function toPdf(worldMatrix: Matrix2D, sceneHeight: number, scale: number) {
  return (pt: { x: number; y: number }): MappedPoint => {
    const w = applyMatrixToPoint(worldMatrix, pt);
    return {
      x: fmtNum(w.x * scale),
      y: fmtNum((sceneHeight - w.y) * scale),
      lx: pt.x,
      ly: pt.y,
    };
  };
}

function toRgb(color: string) {
  const rgba = parseColorToRgba(color);
  if (!rgba) return rgb(0, 0, 0);
  return rgb(rgba[0] / 255, rgba[1] / 255, rgba[2] / 255);
}

function isInvisibleColor(color: Paint | null | undefined): boolean {
  if (!color) return true;
  if (isGradientPaint(color)) return false;
  const trimmed = color.trim().toLowerCase();
  if (!trimmed || trimmed === 'none' || trimmed === 'transparent') return true;
  const rgba = parseColorToRgba(trimmed);
  return rgba !== null && rgba[3] <= 0;
}

function toCmykChannels(
  color: string,
  swatchCmykByHex?: Map<string, CmykColor>
): [number, number, number, number] {
  const rgba = parseColorToRgba(color);
  const hex = rgba
    ? `#${Math.round(rgba[0]).toString(16).padStart(2, '0')}${Math.round(rgba[1]).toString(16).padStart(2, '0')}${Math.round(rgba[2]).toString(16).padStart(2, '0')}`
    : color;
  const norm = normalizeHexColor(hex);
  const swatchCmyk = norm ? swatchCmykByHex?.get(norm) : undefined;
  const c = swatchCmyk ?? hexToCmyk(hex);
  return [c.c / 100, c.m / 100, c.y / 100, c.k / 100];
}

function toPdfRectColor(
  color: string,
  colorSpace: PdfColorSpace,
  swatchCmykByHex?: Map<string, CmykColor>
) {
  if (colorSpace === 'cmyk') {
    const [c, m, y, k] = toCmykChannels(color, swatchCmykByHex);
    return cmyk(c, m, y, k);
  }
  return toRgb(color);
}

function toFillColorOp(
  color: string,
  colorSpace: PdfColorSpace,
  swatchCmykByHex?: Map<string, CmykColor>
): PDFOperator {
  if (colorSpace === 'cmyk') {
    const [c, m, y, k] = toCmykChannels(color, swatchCmykByHex);
    return setFillingCmykColor(c, m, y, k);
  }
  const c = toRgb(color);
  return setFillingRgbColor(c.red, c.green, c.blue);
}

function toStrokeColorOp(
  color: string,
  colorSpace: PdfColorSpace,
  swatchCmykByHex?: Map<string, CmykColor>
): PDFOperator {
  if (colorSpace === 'cmyk') {
    const [c, m, y, k] = toCmykChannels(color, swatchCmykByHex);
    return setStrokingCmykColor(c, m, y, k);
  }
  const c = toRgb(color);
  return setStrokingRgbColor(c.red, c.green, c.blue);
}

function lineCapStyle(cap: 'butt' | 'round' | 'square' | undefined): LineCapStyle {
  if (cap === 'butt') return LineCapStyle.Butt;
  if (cap === 'square') return LineCapStyle.Projecting;
  return LineCapStyle.Round;
}

function lineJoinStyle(join: 'miter' | 'round' | 'bevel' | undefined): LineJoinStyle {
  if (join === 'miter') return LineJoinStyle.Miter;
  if (join === 'bevel') return LineJoinStyle.Bevel;
  return LineJoinStyle.Round;
}

const PDF_BLEND_MODES: Partial<Record<BlendMode, string>> = {
  normal: 'Normal',
  multiply: 'Multiply',
  screen: 'Screen',
  overlay: 'Overlay',
  darken: 'Darken',
  lighten: 'Lighten',
  'color-dodge': 'ColorDodge',
  'color-burn': 'ColorBurn',
  'hard-light': 'HardLight',
  'soft-light': 'SoftLight',
  difference: 'Difference',
  exclusion: 'Exclusion',
  hue: 'Hue',
  saturation: 'Saturation',
  color: 'Color',
  luminosity: 'Luminosity',
};

/** Регистрирует ExtGState с прозрачностью и/или blendMode и возвращает его имя (для `gs`). */
function layerGraphicsState(
  page: PDFPage,
  layer: Layer,
  effectiveOpacity = layer.opacity
): string | null {
  const clampedOpacity = clamp(effectiveOpacity, 0, 1);
  const hasOpacity = clampedOpacity < 1;
  const pdfBm =
    layer.blendMode &&
    layer.blendMode !== 'normal' &&
    Object.prototype.hasOwnProperty.call(PDF_BLEND_MODES, layer.blendMode)
      ? PDF_BLEND_MODES[layer.blendMode]
      : undefined;
  if (!hasOpacity && !pdfBm) return null;

  const entries: Record<string, PDFName | number> = {
    Type: PDFName.of('ExtGState'),
  };
  if (hasOpacity) {
    entries.ca = clampedOpacity;
    entries.CA = clampedOpacity;
  }
  if (pdfBm) {
    entries.BM = PDFName.of(pdfBm);
  }
  const dict = page.doc.context.obj(entries);
  return page.node.newExtGState('GS', dict).toString();
}

function buildGradientFunction(
  doc: PDFDocument,
  grad: GradientPaint,
  colorSpace: PdfColorSpace = 'rgb',
  swatchCmykByHex?: Map<string, CmykColor>
): PDFRef {
  let stops = normalizeGradientStops(grad.stops);
  if (stops[0].offset > 1e-6) {
    stops = [{ ...stops[0], offset: 0 }, ...stops];
  }
  if (stops[stops.length - 1].offset < 1 - 1e-6) {
    stops = [...stops, { ...stops[stops.length - 1], offset: 1 }];
  }

  const segments: Array<{
    from: number[];
    to: number[];
    endOffset: number;
  }> = [];

  for (let i = 0; i < stops.length - 1; i += 1) {
    const a = stops[i];
    const b = stops[i + 1];
    if (b.offset - a.offset <= 1e-6) continue;
    if (colorSpace === 'cmyk') {
      const ca = toCmykChannels(a.color, swatchCmykByHex);
      const cb = toCmykChannels(b.color, swatchCmykByHex);
      segments.push({
        from: [ca[0], ca[1], ca[2], ca[3]],
        to: [cb[0], cb[1], cb[2], cb[3]],
        endOffset: b.offset,
      });
    } else {
      const ca = parseColorToRgba(a.color) ?? [0, 0, 0, 1];
      const cb = parseColorToRgba(b.color) ?? [0, 0, 0, 1];
      segments.push({
        from: [ca[0] / 255, ca[1] / 255, ca[2] / 255],
        to: [cb[0] / 255, cb[1] / 255, cb[2] / 255],
        endOffset: b.offset,
      });
    }
  }

  if (segments.length <= 1) {
    const seg = segments[0] ?? {
      from: colorSpace === 'cmyk' ? [0, 0, 0, 1] : [0, 0, 0],
      to: colorSpace === 'cmyk' ? [0, 0, 0, 0] : [1, 1, 1],
    };
    return doc.context.register(
      doc.context.obj({
        FunctionType: 2,
        Domain: [0, 1],
        C0: seg.from,
        C1: seg.to,
        N: 1,
      })
    );
  }

  const fnRefs = segments.map((seg) =>
    doc.context.register(
      doc.context.obj({
        FunctionType: 2,
        Domain: [0, 1],
        C0: seg.from,
        C1: seg.to,
        N: 1,
      })
    )
  );
  const bounds = segments.slice(0, -1).map((seg) => seg.endOffset);
  const encode: number[] = [];
  for (let i = 0; i < segments.length; i += 1) {
    encode.push(0, 1);
  }

  return doc.context.register(
    doc.context.obj({
      FunctionType: 3,
      Domain: [0, 1],
      Functions: fnRefs,
      Bounds: bounds,
      Encode: encode,
    })
  );
}

function registerGradientPattern(
  page: PDFPage,
  grad: GradientPaint,
  worldMatrix: Matrix2D,
  localBox: BBox,
  sceneHeight: number,
  scale: number,
  counterRef: { value: number },
  colorSpace: PdfColorSpace = 'rgb',
  swatchCmykByHex?: Map<string, CmykColor>,
  originOffset = 0
): string {
  const map = toPdf(worldMatrix, sceneHeight, scale);
  const endpoints = resolveGradientEndpoints(grad, localBox);
  const p0 = map(endpoints.origin);
  const p1 = map(endpoints.destination);
  const fnRef = buildGradientFunction(page.doc, grad, colorSpace, swatchCmykByHex);
  const pdfColorSpace = PDFName.of(colorSpace === 'cmyk' ? 'DeviceCMYK' : 'DeviceRGB');

  const shading =
    grad.kind === 'radial'
      ? page.doc.context.obj({
          ShadingType: 3,
          ColorSpace: pdfColorSpace,
          Coords: [
            p0.x,
            p0.y,
            0,
            p0.x,
            p0.y,
            Math.max(0.001, Math.hypot(p1.x - p0.x, p1.y - p0.y)),
          ],
          Function: fnRef,
          Extend: [true, true],
        })
      : page.doc.context.obj({
          ShadingType: 2,
          ColorSpace: pdfColorSpace,
          Coords: [p0.x, p0.y, p1.x, p1.y],
          Function: fnRef,
          Extend: [true, true],
        });

  const shadingRef = page.doc.context.register(shading);
  const pattern = page.doc.context.obj({
    Type: PDFName.of('Pattern'),
    PatternType: 2,
    Shading: shadingRef,
    ...(originOffset > 0
      ? { Matrix: [1, 0, 0, 1, originOffset, originOffset] }
      : {}),
  });
  const patternRef = page.doc.context.register(pattern);

  counterRef.value += 1;
  const keyName = `P${counterRef.value}`;
  const resources = page.node.normalizedEntries().Resources;
  let patternDict = resources.lookupMaybe(PDFName.of('Pattern'), PDFDict);
  if (!patternDict) {
    patternDict = page.doc.context.obj({});
    resources.set(PDFName.of('Pattern'), patternDict);
  }
  patternDict.set(PDFName.of(keyName), patternRef);
  return keyName;
}

/** Имя шрифта в ресурсах страницы (регистрирует словарь при первом использовании). */
function fontResourceName(page: PDFPage, font: PDFFont): string {
  const key = page.node.newFontDictionary('F', font.ref);
  return key.toString();
}

/** Числовой аргумент low-level оператора. */
function num(value: number): PDFNumber {
  return PDFNumber.of(fmtNum(value));
}

function traceSubPaths(
  page: PDFPage,
  subpaths: PathLayer['subpaths'],
  worldMatrix: Matrix2D,
  sceneHeight: number,
  scale: number
): void {
  const map = toPdf(worldMatrix, sceneHeight, scale);
  for (const subpath of subpaths) {
    const segments = subPathToCubicSegments(subpath, map);
    if (segments.length === 0) continue;
    page.pushOperators(moveTo(fmtNum(segments[0].start.x), fmtNum(segments[0].start.y)));
    for (const seg of segments) {
      if (isLinearCubic(seg)) {
        page.pushOperators(PDFOperator.of(PDFOperatorNames.LineTo, [num(seg.end.x), num(seg.end.y)]));
      } else {
        page.pushOperators(
          appendBezierCurve(
            fmtNum(seg.cp1.x),
            fmtNum(seg.cp1.y),
            fmtNum(seg.cp2.x),
            fmtNum(seg.cp2.y),
            fmtNum(seg.end.x),
            fmtNum(seg.end.y)
          )
        );
      }
    }
    if (subpath.closed) {
      page.pushOperators(closePath());
    }
  }
}

/** Обводит все subpath слоя операторами `m` / `l` / `c` (+ `h` для замкнутых). */
function tracePath(
  page: PDFPage,
  layer: PathLayer,
  worldMatrix: Matrix2D,
  sceneHeight: number,
  scale: number
): void {
  traceSubPaths(page, layer.subpaths, worldMatrix, sceneHeight, scale);
}

/** Заливка/обводка: `f` / `f*` / `S` / `B` / `B*` / `n`. */
function paintPath(
  page: PDFPage,
  layer: PathLayer,
  worldMatrix: Matrix2D,
  sceneHeight: number,
  scale: number,
  graphicsState: string | null,
  patternCounter: { value: number },
  colorSpace: PdfColorSpace,
  swatchCmykByHex?: Map<string, CmykColor>,
  originOffset = 0
): void {
  const { subpaths, extrudeFaces } = resolveEffectivePathGeometry(layer);
  const fills = resolveLayerFills(layer).filter(
    (f) => f.visible && !isInvisibleColor(f.paint)
  );
  const strokes = resolveLayerStrokes(layer).filter(
    (s) => s.visible && s.stroke.width > 0 && !isInvisibleColor(s.stroke.color)
  );
  const hasFill = fills.length > 0;
  const hasStroke = strokes.length > 0;
  const localBox = computeSubPathsBBox(subpaths);

  page.pushOperators(pushGraphicsState());
  if (graphicsState) {
    page.pushOperators(setGraphicsState(graphicsState));
  }

  for (const face of extrudeFaces) {
    page.pushOperators(toFillColorOp(face.fill, colorSpace, swatchCmykByHex));
    traceSubPaths(page, face.subpaths, worldMatrix, sceneHeight, scale);
    page.pushOperators(fill());
  }

  const applyFillOp = (paint: Paint) => {
    if (isGradientPaint(paint)) {
      const patternName = registerGradientPattern(
        page,
        paint,
        worldMatrix,
        localBox,
        sceneHeight,
        scale,
        patternCounter,
        colorSpace,
        swatchCmykByHex,
        originOffset
      );
      page.pushOperators(
        PDFOperator.of(PDFOperatorNames.NonStrokingColorspace, [
          PDFName.of('Pattern'),
        ]),
        PDFOperator.of(PDFOperatorNames.NonStrokingColorN, [
          PDFName.of(patternName),
        ])
      );
    } else {
      page.pushOperators(toFillColorOp(paint as string, colorSpace, swatchCmykByHex));
    }
  };

  const applyStrokeOp = (s: NonNullable<PathLayer['stroke']>) => {
    if (isGradientPaint(s.color)) {
      const patternName = registerGradientPattern(
        page,
        s.color,
        worldMatrix,
        localBox,
        sceneHeight,
        scale,
        patternCounter,
        colorSpace,
        swatchCmykByHex,
        originOffset
      );
      page.pushOperators(
        PDFOperator.of(PDFOperatorNames.StrokingColorspace, [
          PDFName.of('Pattern'),
        ]),
        PDFOperator.of(PDFOperatorNames.StrokingColorN, [
          PDFName.of(patternName),
        ])
      );
    } else {
      page.pushOperators(toStrokeColorOp(s.color, colorSpace, swatchCmykByHex));
    }
    const matrixScale = Math.sqrt(
      Math.max(1e-6, Math.abs(worldMatrix.a * worldMatrix.d - worldMatrix.b * worldMatrix.c))
    );
    const strokeScale = scale * matrixScale;
    page.pushOperators(
      setLineWidth(fmtNum(s.width * strokeScale)),
      setLineCap(lineCapStyle(s.lineCap)),
      setLineJoin(lineJoinStyle(s.lineJoin))
    );
    const dash = sanitizeDashArray(s.dashArray);
    if (dash) {
      page.pushOperators(
        setDashPattern(
          dash.map((v) => fmtNum(v * strokeScale)),
          fmtNum((s.dashOffset ?? 0) * strokeScale)
        )
      );
    }
  };

  const evenOdd = layer.fillRule === 'evenodd';
  const hasCustomStroke = strokes.some((s) => hasCustomStrokeGeometry(s.stroke));

  const emitSingleStroke = (s: NonNullable<PathLayer['stroke']>) => {
    if (!hasCustomStrokeGeometry(s)) {
      page.pushOperators(pushGraphicsState());
      applyStrokeOp(s);
      traceSubPaths(page, subpaths, worldMatrix, sceneHeight, scale);
      page.pushOperators(stroke());
      page.pushOperators(popGraphicsState());
      return;
    }
    const geom = computeLocalStrokeGeometry(subpaths, layer.fillRule, s);
    if (geom.filledStrokeSubPaths.length > 0) {
      page.pushOperators(pushGraphicsState());
      applyFillOp(s.color);
      traceSubPaths(page, geom.filledStrokeSubPaths, worldMatrix, sceneHeight, scale);
      page.pushOperators(PDFOperator.of(PDFOperatorNames.FillEvenOdd));
      page.pushOperators(popGraphicsState());
    }
    if (geom.centerStrokeSubPaths.length > 0) {
      page.pushOperators(pushGraphicsState());
      applyStrokeOp(s);
      traceSubPaths(page, geom.centerStrokeSubPaths, worldMatrix, sceneHeight, scale);
      page.pushOperators(stroke());
      page.pushOperators(popGraphicsState());
    }
    if (geom.markerFillSubPaths.length > 0) {
      page.pushOperators(pushGraphicsState());
      applyFillOp(s.color);
      traceSubPaths(page, geom.markerFillSubPaths, worldMatrix, sceneHeight, scale);
      page.pushOperators(fill());
      page.pushOperators(popGraphicsState());
    }
  };

  if (!hasCustomStroke && fills.length <= 1 && strokes.length <= 1 && layer.paintOrder !== 'stroke') {
    if (hasFill) applyFillOp(fills[0].paint);
    if (hasStroke) applyStrokeOp(strokes[0].stroke);
    traceSubPaths(page, subpaths, worldMatrix, sceneHeight, scale);
    if (hasFill && hasStroke) {
      page.pushOperators(
        evenOdd ? PDFOperator.of(PDFOperatorNames.FillEvenOddAndStroke) : fillAndStroke()
      );
    } else if (hasFill) {
      page.pushOperators(evenOdd ? PDFOperator.of(PDFOperatorNames.FillEvenOdd) : fill());
    } else if (hasStroke) {
      page.pushOperators(stroke());
    } else {
      page.pushOperators(endPath());
    }
  } else {
    const emitFills = () => {
      for (const f of fills) {
        page.pushOperators(pushGraphicsState());
        applyFillOp(f.paint);
        traceSubPaths(page, subpaths, worldMatrix, sceneHeight, scale);
        page.pushOperators(evenOdd ? PDFOperator.of(PDFOperatorNames.FillEvenOdd) : fill());
        page.pushOperators(popGraphicsState());
      }
    };
    const emitStrokes = () => {
      for (const s of strokes) {
        emitSingleStroke(s.stroke);
      }
    };
    if (layer.paintOrder === 'stroke') {
      emitStrokes();
      emitFills();
    } else {
      emitFills();
      emitStrokes();
    }
  }

  page.pushOperators(popGraphicsState());
}

/** Контур маски как clipping path (`W n` / `W* n`). */
function traceClipMask(
  page: PDFPage,
  mask: PathLayer,
  worldMatrix: Matrix2D,
  sceneHeight: number,
  scale: number
): void {
  tracePath(page, mask, worldMatrix, sceneHeight, scale);
  page.pushOperators(mask.fillRule === 'evenodd' ? clipEvenOdd() : clip(), endPath());
}

interface FontCache {
  doc: PDFDocument;
  fonts: Map<string, PDFFont>;
  pageNames: WeakMap<PDFPage, Map<PDFFont, string>>;
}

async function resolveFont(
  page: PDFPage,
  layer: TextLayer,
  cache: FontCache
): Promise<{ font: PDFFont; resourceName: string }> {
  const fontStyle = resolveEffectiveFontStyle(layer.fontFamily, layer.fontStyle);
  const key = `${layer.fontFamily}:${layer.fontWeight}:${fontStyle}`;
  let font = cache.fonts.get(key);
  if (!font) {
    const bytes = await loadFontBytes(layer.fontFamily, layer.fontWeight, fontStyle);
    font = await cache.doc.embedFont(bytes, { subset: true });
    cache.fonts.set(key, font);
  }
  let pageMap = cache.pageNames.get(page);
  if (!pageMap) {
    pageMap = new Map();
    cache.pageNames.set(page, pageMap);
  }
  let resourceName = pageMap.get(font);
  if (!resourceName) {
    resourceName = fontResourceName(page, font);
    pageMap.set(font, resourceName);
  }
  return { font, resourceName };
}

/**
 * Текст: матрица `T·R·S` в PDF-координатах, построчный вывод через единый `baselineY`.
 */
function drawTextLayer(
  page: PDFPage,
  layer: TextLayer,
  worldMatrix: Matrix2D,
  font: PDFFont,
  resourceName: string,
  sceneHeight: number,
  scale: number,
  graphicsState: string | null,
  patternCounter: { value: number },
  sceneLayers: Layer[],
  colorSpace: PdfColorSpace,
  swatchCmykByHex?: Map<string, CmykColor>,
  originOffset = 0
): void {
  const hostPath = resolveHostPathLayer(sceneLayers, layer.pathId);
  const localBox = hostPath
    ? computeTextOnPathLocalBBox(layer, hostPath, sceneLayers)
    : computeLayerLocalBBox(layer);
  const size = layer.fontSize * scale;
  const tracking = (layer.letterSpacing ?? 0) * scale;
  const a = worldMatrix.a;
  const b = -worldMatrix.b;
  const c = -worldMatrix.c;
  const d = worldMatrix.d;

  const textLayout = hostPath ? null : layoutTextLayer(layer);

  const fillPatternName = isGradientPaint(layer.fill)
    ? registerGradientPattern(
        page,
        layer.fill,
        worldMatrix,
        localBox,
        sceneHeight,
        scale,
        patternCounter,
        colorSpace,
        swatchCmykByHex,
        originOffset
      )
    : null;

  const hasFill = !isInvisibleColor(layer.fill);
  const hasStroke = Boolean(
    layer.stroke &&
      layer.stroke.width > 0 &&
      !isInvisibleColor(layer.stroke.color)
  );
  const strokeColorStr =
    hasStroke && layer.stroke
      ? getPrimaryColor(layer.stroke.color, '#1c1b1a')
      : null;

  const emitTextPass = (isStrokePass: boolean) => {
    page.pushOperators(PDFOperator.of(PDFOperatorNames.BeginText));
    if (isStrokePass && layer.stroke && strokeColorStr) {
      page.pushOperators(
        PDFOperator.of(PDFOperatorNames.SetTextRenderingMode, [num(1)]),
        toStrokeColorOp(strokeColorStr, colorSpace, swatchCmykByHex),
        setLineWidth(layer.stroke.width * scale),
        setLineCap(lineCapStyle(layer.stroke.lineCap)),
        setLineJoin(lineJoinStyle(layer.stroke.lineJoin))
      );
    } else {
      page.pushOperators(
        PDFOperator.of(PDFOperatorNames.SetTextRenderingMode, [num(0)])
      );
      if (fillPatternName) {
        page.pushOperators(
          PDFOperator.of(PDFOperatorNames.NonStrokingColorspace, [
            PDFName.of('Pattern'),
          ]),
          PDFOperator.of(PDFOperatorNames.NonStrokingColorN, [
            PDFName.of(fillPatternName),
          ])
        );
      } else {
        page.pushOperators(toFillColorOp(layer.fill as string, colorSpace, swatchCmykByHex));
      }
    }
    page.pushOperators(
      setFontAndSizeOp(resourceName, size),
      PDFOperator.of(PDFOperatorNames.SetCharacterSpacing, [num(hostPath ? 0 : tracking)])
    );

    if (hostPath) {
      const transformedTextLayer =
        layer.textTransform && layer.textTransform !== 'none'
          ? { ...layer, content: applyTextTransform(layer.content, layer.textTransform) }
          : layer;
      const placements = computeTextOnPathPlacements(
        transformedTextLayer,
        hostPath,
        (ch) => Math.max(0.5, font.widthOfTextAtSize(ch, size) / scale),
        sceneLayers
      );
      for (const p of placements) {
        const rad = degToRad(p.angleDeg);
        const cos = Math.cos(rad);
        const sin = Math.sin(rad);
        const startX = p.x - cos * (p.advance / 2);
        const startY = p.y - sin * (p.advance / 2);
        const gm = multiplyMatrices(worldMatrix, {
          a: cos,
          b: sin,
          c: -sin,
          d: cos,
          tx: startX,
          ty: startY,
        });
        const px = gm.tx * scale;
        const py = (sceneHeight - gm.ty) * scale;
        page.pushOperators(
          PDFOperator.of(PDFOperatorNames.SetTextMatrix, [
            num(gm.a),
            num(-gm.b),
            num(-gm.c),
            num(gm.d),
            num(px),
            num(py),
          ]),
          PDFOperator.of(PDFOperatorNames.ShowText, [font.encodeText(p.char)])
        );
      }
    } else if (textLayout) {
      for (const line of textLayout.lines) {
        for (const part of line.runs) {
          const anchor = applyMatrixToPoint(worldMatrix, { x: part.x, y: line.baselineY });
          const px = anchor.x * scale;
          const py = (sceneHeight - anchor.y) * scale;
          page.pushOperators(
            PDFOperator.of(PDFOperatorNames.SetTextMatrix, [num(a), num(b), num(c), num(d), num(px), num(py)]),
            PDFOperator.of(PDFOperatorNames.ShowText, [font.encodeText(part.text)])
          );
        }
      }
    }
    page.pushOperators(PDFOperator.of(PDFOperatorNames.EndText));
  };

  page.pushOperators(pushGraphicsState());
  if (graphicsState) {
    page.pushOperators(setGraphicsState(graphicsState));
  }
  if (textLayout && layer.boxWidth) {
    const { boxX, width, height } = textLayout;
    for (const [i, [x, y]] of [[boxX, 0], [boxX + width, 0], [boxX + width, height], [boxX, height]].entries()) {
      const pt = applyMatrixToPoint(worldMatrix, { x, y });
      page.pushOperators((i === 0 ? moveTo : lineTo)(fmtNum(pt.x * scale), fmtNum((sceneHeight - pt.y) * scale)));
    }
    page.pushOperators(closePath(), clip(), endPath());
  }
  if (hasStroke) {
    emitTextPass(true);
  }
  if (hasFill) {
    emitTextPass(false);
  }
  page.pushOperators(popGraphicsState());
}

function setFontAndSizeOp(resourceName: string, size: number) {
  return PDFOperator.of(PDFOperatorNames.SetFontAndSize, [resourceName, num(size)]);
}

/** Картинка: PNG/JPEG напрямую, остальное перекодируется в PNG через offscreen canvas. */
async function embedImage(
  doc: PDFDocument,
  bytes: Uint8Array,
  mimeType: string
): Promise<PDFImage> {
  if (mimeType === 'image/png' || isPngSignature(bytes)) {
    return doc.embedPng(bytes);
  }
  if (mimeType === 'image/jpeg' || isJpegSignature(bytes)) {
    return doc.embedJpg(bytes);
  }
  const pngBytes = await transcodeToPng(bytes, mimeType);
  return doc.embedPng(pngBytes);
}

function isPngSignature(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  );
}

function isJpegSignature(bytes: Uint8Array): boolean {
  return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
}

function transcodeToPng(bytes: Uint8Array, mimeType: string): Promise<Uint8Array> {
  if (typeof document === 'undefined') {
    return Promise.reject(new Error(`Формат ${mimeType} требует перекодирования в PNG (недоступно без canvas)`));
  }
  return new Promise<Uint8Array>((resolve, reject) => {
    const blob = new Blob([bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer], {
      type: mimeType,
    });
    const url = URL.createObjectURL(blob);
    const img = new Image();
    let settled = false;
    const cleanup = (canvas?: HTMLCanvasElement) => {
      clearTimeout(timer);
      URL.revokeObjectURL(url);
      if (canvas) {
        canvas.width = 0;
        canvas.height = 0;
      }
    };
    const timer = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error(`Таймаут декодирования изображения (${mimeType})`));
    }, 10000);
    img.onload = () => {
      if (settled) return;
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, img.naturalWidth);
      canvas.height = Math.max(1, img.naturalHeight);
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        settled = true;
        cleanup(canvas);
        reject(new Error('Не удалось создать canvas для перекодирования изображения'));
        return;
      }
      ctx.drawImage(img, 0, 0);
      canvas.toBlob(
        (pngBlob) => {
          if (settled) {
            cleanup(canvas);
            return;
          }
          if (!pngBlob) {
            settled = true;
            cleanup(canvas);
            reject(new Error('Не удалось перекодировать изображение в PNG'));
            return;
          }
          pngBlob.arrayBuffer().then(
            (buf) => {
              settled = true;
              cleanup(canvas);
              resolve(new Uint8Array(buf));
            },
            (err) => {
              settled = true;
              cleanup(canvas);
              reject(err);
            }
          );
        },
        'image/png'
      );
    };
    img.onerror = () => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error(`Не удалось декодировать изображение (${mimeType})`));
    };
    img.src = url;
  });
}

function collectMaskLayersInList(layers: Layer[]): PathLayer[] {
  const byId = new Map(layers.map((l) => [l.id, l] as const));
  const result: PathLayer[] = [];
  const seen = new Set<string>();
  for (const layer of layers) {
    if (!layer.clipMaskId || seen.has(layer.clipMaskId)) continue;
    const mask = byId.get(layer.clipMaskId);
    if (mask?.type === 'path') {
      result.push(mask);
      seen.add(mask.id);
    }
  }
  return result;
}

async function drawImageLayer(
  page: PDFPage,
  layer: Layer & { type: 'image' },
  worldMatrix: Matrix2D,
  doc: PDFDocument,
  sceneHeight: number,
  scale: number,
  opacity: string | null
): Promise<void> {
  const entry = getAsset(layer.assetId);
  if (!entry) return;
  const bytes = new Uint8Array(await entry.blob.arrayBuffer());
  const image = await embedImage(doc, bytes, entry.mimeType);

  const a = worldMatrix.a;
  const b = -worldMatrix.b;
  const c = -worldMatrix.c;
  const d = worldMatrix.d;
  const center = applyMatrixToPoint(worldMatrix, { x: 0, y: 0 });
  const cx = center.x * scale;
  const cy = (sceneHeight - center.y) * scale;

  const drawW = layer.width * scale;
  const drawH = layer.height * scale;
  page.pushOperators(pushGraphicsState());
  if (opacity) {
    page.pushOperators(setGraphicsState(opacity));
  }
  page.pushOperators(
    PDFOperator.of(PDFOperatorNames.ConcatTransformationMatrix, [
      num(a),
      num(b),
      num(c),
      num(d),
      num(cx - (a * drawW) / 2 - (c * drawH) / 2),
      num(cy - (b * drawW) / 2 - (d * drawH) / 2),
    ])
  );
  if (layer.crop && !isFullImageCrop(layer.crop)) {
    const crop = normalizeImageCrop(layer.crop);
    const cropX = crop.x * drawW;
    const cropY = (1 - crop.y - crop.height) * drawH;
    const cropW = crop.width * drawW;
    const cropH = crop.height * drawH;
    page.pushOperators(
      rectangle(fmtNum(cropX), fmtNum(cropY), fmtNum(cropW), fmtNum(cropH)),
      clip(),
      endPath()
    );
  }
  page.drawImage(image, { x: 0, y: 0, width: drawW, height: drawH });
  page.pushOperators(popGraphicsState());
}

interface PdfOcgRegistry {
  ocgs: PDFRef[];
  counter: number;
}

function registerPageLayerOcg(
  doc: PDFDocument,
  page: PDFPage,
  registry: PdfOcgRegistry,
  layerName: string
): PDFName {
  const ctx = doc.context;
  const ocgDict = ctx.obj({
    Type: 'OCG',
    Name: PDFString.of(layerName || 'Layer'),
  });
  const ocgRef = ctx.register(ocgDict);
  registry.ocgs.push(ocgRef);

  const propName = PDFName.of(`OC${registry.counter++}`);
  let resources = page.node.get(PDFName.of('Resources'));
  if (resources instanceof PDFRef) resources = ctx.lookup(resources);
  if (!(resources instanceof PDFDict)) {
    resources = ctx.obj({});
    page.node.set(PDFName.of('Resources'), resources);
  }
  let props = (resources as PDFDict).get(PDFName.of('Properties'));
  if (props instanceof PDFRef) props = ctx.lookup(props);
  if (!(props instanceof PDFDict)) {
    props = ctx.obj({});
    (resources as PDFDict).set(PDFName.of('Properties'), props);
  }
  (props as PDFDict).set(propName, ocgRef);
  return propName;
}

function finalizeDocumentOcProperties(
  doc: PDFDocument,
  registry: PdfOcgRegistry
): void {
  if (registry.ocgs.length === 0) return;
  const ctx = doc.context;
  const ocgsArray = PDFArray.withContext(ctx);
  const orderArray = PDFArray.withContext(ctx);
  const onArray = PDFArray.withContext(ctx);
  for (const ref of registry.ocgs) {
    ocgsArray.push(ref);
    orderArray.push(ref);
    onArray.push(ref);
  }
  const defaultDict = ctx.obj({
    Name: PDFString.of('Default'),
    Order: orderArray,
    ON: onArray,
  });
  const ocProperties = ctx.obj({
    OCGs: ocgsArray,
    D: defaultDict,
  });
  doc.catalog.set(PDFName.of('OCProperties'), ocProperties);
}

async function drawLayerList(
  page: PDFPage,
  doc: PDFDocument,
  layers: Layer[],
  sceneHeight: number,
  scale: number,
  parentMatrix: Matrix2D,
  fontCache: FontCache,
  patternCounter: { value: number },
  colorSpace: PdfColorSpace,
  swatchCmykByHex?: Map<string, CmykColor>,
  sceneLayers: Layer[] = layers,
  parentOpacity = 1,
  ocgRegistry?: PdfOcgRegistry | null,
  originOffset = 0,
  printContext?: {
    scene: Scene;
    bleedPx: number;
    budget: PrintMemoryBudget;
    rasterCounter: { value: number };
  }
): Promise<void> {
  const maskLayers = collectMaskLayersInList(layers);
  const maskLayerIds = new Set(maskLayers.map((m) => m.id));

  let activeClip: PathLayer | null = null;
  let clipOpen = false;
  const closeClip = () => {
    if (clipOpen) {
      page.pushOperators(popGraphicsState());
      clipOpen = false;
    }
    activeClip = null;
  };

  for (const layer of layers) {
    if (maskLayerIds.has(layer.id) || !layer.visible) continue;

    const mask = layer.clipMaskId
      ? maskLayers.find((m) => m.id === layer.clipMaskId)
      : undefined;
    if (mask && mask !== activeClip) {
      closeClip();
      page.pushOperators(pushGraphicsState());
      traceClipMask(
        page,
        mask,
        multiplyMatrices(parentMatrix, getLayerMatrix(mask)),
        sceneHeight,
        scale
      );
      clipOpen = true;
      activeClip = mask;
    } else if ((!mask || mask.type !== 'path') && clipOpen) {
      closeClip();
    }

    const worldMatrix = multiplyMatrices(parentMatrix, getLayerMatrix(layer));
    const effectiveOpacity = clamp(parentOpacity * layer.opacity, 0, 1);

    const ocgName = ocgRegistry
      ? registerPageLayerOcg(doc, page, ocgRegistry, layer.name)
      : null;
    if (ocgName) {
      page.pushOperators(
        PDFOperator.of(PDFOperatorNames.BeginMarkedContentSequence, [
          PDFName.of('OC'),
          ocgName,
        ])
      );
    }

    if (printContext && hasRasterEffects(layer.effects)) {
      const rasterized = await rasterizeLayerForPrintPdf(
        doc,
        layer,
        parentMatrix,
        printContext.scene,
        scale,
        printContext.bleedPx,
        colorSpace,
        printContext.budget
      );
      if (rasterized) {
        const xObjName = `LocusPrintImg${++printContext.rasterCounter.value}`;
        page.node.setXObject(PDFName.of(xObjName), rasterized.ref);
        page.pushOperators(
          pushGraphicsState(),
          PDFOperator.of(PDFOperatorNames.ConcatTransformationMatrix, [
            num(fmtNum(rasterized.widthPt)),
            num(0),
            num(0),
            num(fmtNum(rasterized.heightPt)),
            num(fmtNum(rasterized.xPt)),
            num(fmtNum(rasterized.yPt)),
          ]),
          PDFOperator.of(PDFOperatorNames.DrawObject, [PDFName.of(xObjName)]),
          popGraphicsState()
        );
        if (ocgName) {
          page.pushOperators(PDFOperator.of(PDFOperatorNames.EndMarkedContent));
        }
        continue;
      }
    }

    if (layer.type === 'group') {
      const groupBm =
        layer.blendMode &&
        layer.blendMode !== 'normal' &&
        Object.prototype.hasOwnProperty.call(PDF_BLEND_MODES, layer.blendMode)
          ? layerGraphicsState(page, layer, 1)
          : null;
      page.pushOperators(pushGraphicsState());
      if (groupBm) {
        page.pushOperators(setGraphicsState(groupBm));
      }
      await drawLayerList(
        page,
        doc,
        layer.children,
        sceneHeight,
        scale,
        worldMatrix,
        fontCache,
        patternCounter,
        colorSpace,
        swatchCmykByHex,
        sceneLayers,
        effectiveOpacity,
        null,
        originOffset
      );
      page.pushOperators(popGraphicsState());
    } else if (layer.type === 'frame' || layer.type === 'instance') {
      const rectSp = buildRoundedRectSubPath(
        layer.width,
        layer.height,
        layer.cornerRadius ?? 0
      );
      const frameAsPath: PathLayer = {
        id: layer.id,
        name: layer.name,
        type: 'path',
        visible: layer.visible,
        locked: layer.locked,
        x: layer.x,
        y: layer.y,
        rotation: layer.rotation,
        scaleX: layer.scaleX,
        scaleY: layer.scaleY,
        opacity: layer.opacity,
        subpaths: [rectSp],
        fill: layer.fill ?? null,
        stroke: layer.stroke ?? null,
        fillRule: 'nonzero',
      };
      const gs = layerGraphicsState(page, layer, effectiveOpacity);
      if (layer.fill || (layer.stroke && layer.stroke.width > 0)) {
        paintPath(
          page,
          frameAsPath,
          worldMatrix,
          sceneHeight,
          scale,
          gs,
          patternCounter,
          colorSpace,
          swatchCmykByHex,
          originOffset
        );
      }
      page.pushOperators(pushGraphicsState());
      if (layer.clipContent !== false) {
        traceClipMask(page, frameAsPath, worldMatrix, sceneHeight, scale);
      }
      await drawLayerList(
        page,
        doc,
        layer.children,
        sceneHeight,
        scale,
        worldMatrix,
        fontCache,
        patternCounter,
        colorSpace,
        swatchCmykByHex,
        sceneLayers,
        effectiveOpacity,
        null,
        originOffset
      );
      page.pushOperators(popGraphicsState());
    } else if (layer.type === 'path') {
      const graphicsState = layerGraphicsState(page, layer, effectiveOpacity);
      paintPath(page, layer, worldMatrix, sceneHeight, scale, graphicsState, patternCounter, colorSpace, swatchCmykByHex, originOffset);
    } else if (layer.type === 'text') {
      const graphicsState = layerGraphicsState(page, layer, effectiveOpacity);
      const { font, resourceName } = await resolveFont(page, layer, fontCache);
      drawTextLayer(
        page,
        layer,
        worldMatrix,
        font,
        resourceName,
        sceneHeight,
        scale,
        graphicsState,
        patternCounter,
        sceneLayers,
        colorSpace,
        swatchCmykByHex,
        originOffset
      );
    } else if (layer.type === 'image') {
      const graphicsState = layerGraphicsState(page, layer, effectiveOpacity);
      await drawImageLayer(
        page,
        layer,
        worldMatrix,
        doc,
        sceneHeight,
        scale,
        graphicsState
      );
    }

    if (ocgName) {
      page.pushOperators(PDFOperator.of(PDFOperatorNames.EndMarkedContent, []));
    }
  }
  closeClip();
}

function drawCropMarks(
  page: PDFPage,
  trimX: number,
  trimY: number,
  trimW: number,
  trimH: number,
  gapPt: number,
  lenPt: number,
  colorSpace: PdfColorSpace
): void {
  const x0 = trimX;
  const y0 = trimY;
  const x1 = trimX + trimW;
  const y1 = trimY + trimH;

  const segments: Array<[number, number, number, number]> = [
    [x0 - gapPt - lenPt, y0, x0 - gapPt, y0],
    [x0, y0 - gapPt - lenPt, x0, y0 - gapPt],
    [x1 + gapPt, y0, x1 + gapPt + lenPt, y0],
    [x1, y0 - gapPt - lenPt, x1, y0 - gapPt],
    [x0 - gapPt - lenPt, y1, x0 - gapPt, y1],
    [x0, y1 + gapPt, x0, y1 + gapPt + lenPt],
    [x1 + gapPt, y1, x1 + gapPt + lenPt, y1],
    [x1, y1 + gapPt, x1, y1 + gapPt + lenPt],
  ];

  page.pushOperators(
    pushGraphicsState(),
    colorSpace === 'cmyk' ? setStrokingCmykColor(1, 1, 1, 1) : setStrokingRgbColor(0, 0, 0),
    setLineWidth(0.25),
    setLineCap(LineCapStyle.Butt)
  );
  for (const [sx, sy, ex, ey] of segments) {
    page.pushOperators(
      moveTo(fmtNum(sx), fmtNum(sy)),
      lineTo(fmtNum(ex), fmtNum(ey))
    );
  }
  page.pushOperators(stroke(), popGraphicsState());
}

async function renderScenePage(
  doc: PDFDocument,
  pageScene: Scene,
  options: AiExportOptions,
  fontCache: FontCache,
  ocgRegistry?: PdfOcgRegistry | null
): Promise<void> {
  const scale = ptPerPx(pageScene);
  const colorSpace: PdfColorSpace = options.colorSpace === 'cmyk' ? 'cmyk' : 'rgb';
  const swatchCmykByHex = new Map<string, CmykColor>();
  if (colorSpace === 'cmyk' && pageScene.swatches) {
    for (const sw of pageScene.swatches) {
      if (!sw.cmyk) continue;
      const norm = normalizeHexColor(sw.color);
      if (norm) swatchCmykByHex.set(norm, sw.cmyk);
    }
  }
  const trimW = Math.max(1, fmtNum(pageScene.width * scale));
  const trimH = Math.max(1, fmtNum(pageScene.height * scale));
  const bleedMm = options.includeBleed ? Math.max(0, pageScene.print?.bleedMm ?? 0) : 0;
  const bleedPt = mmToPt(bleedMm);
  const hasCropMarks = Boolean(options.cropMarks);
  const markGapPt = hasCropMarks ? Math.max(mmToPt(2), bleedPt) : 0;
  const markLenPt = hasCropMarks ? mmToPt(5) : 0;
  const originOffset = hasCropMarks ? markGapPt + markLenPt + mmToPt(2) : bleedPt;

  const mediaW = trimW + originOffset * 2;
  const mediaH = trimH + originOffset * 2;
  const page = doc.addPage([mediaW, mediaH]);

  if (options.includeBleed || hasCropMarks) {
    page.setMediaBox(0, 0, mediaW, mediaH);
    page.setBleedBox(
      originOffset - bleedPt,
      originOffset - bleedPt,
      trimW + bleedPt * 2,
      trimH + bleedPt * 2
    );
    page.setTrimBox(originOffset, originOffset, trimW, trimH);
  }

  await prepareExportText(pageScene.layers);
  const renderLayers = await outlineLayerTree(pageScene.layers, pageScene.layers,
    options.outlineText ? 'all' : 'pdf');

  const hasBoxWrapper = originOffset > 0;
  if (hasBoxWrapper) {
    page.pushOperators(
      pushGraphicsState(),
      rectangle(
        fmtNum(originOffset - bleedPt),
        fmtNum(originOffset - bleedPt),
        fmtNum(trimW + bleedPt * 2),
        fmtNum(trimH + bleedPt * 2)
      ),
      clip(),
      endPath(),
      PDFOperator.of(PDFOperatorNames.ConcatTransformationMatrix, [
        num(1),
        num(0),
        num(0),
        num(1),
        num(originOffset),
        num(originOffset),
      ])
    );
  }

  if (
    options.includeBackground !== false &&
    !isInvisibleColor(pageScene.background)
  ) {
    const bg = toPdfRectColor(pageScene.background, colorSpace, swatchCmykByHex);
    page.drawRectangle({
      x: -bleedPt,
      y: -bleedPt,
      width: fmtNum(trimW + bleedPt * 2),
      height: fmtNum(trimH + bleedPt * 2),
      color: bg,
    });
  }

  const patternCounter = { value: 0 };
  const printContext = {
    scene: pageScene,
    bleedPx: scale > 0 ? bleedPt / scale : 0,
    budget: createPrintMemoryBudget(),
    rasterCounter: { value: 0 },
  };
  await drawLayerList(
    page,
    doc,
    renderLayers,
    pageScene.height,
    scale,
    IDENTITY_MATRIX,
    fontCache,
    patternCounter,
    colorSpace,
    swatchCmykByHex,
    renderLayers,
    1,
    ocgRegistry,
    originOffset,
    printContext
  );

  if (hasBoxWrapper) {
    page.pushOperators(popGraphicsState());
  }

  if (hasCropMarks) {
    drawCropMarks(
      page,
      originOffset,
      originOffset,
      trimW,
      trimH,
      markGapPt,
      markLenPt,
      colorSpace
    );
  }
}

/**
 * Собирает PDF-документ (поток, совместимый с Adobe Illustrator) из `Scene`.
 */
export async function sceneToAiPdf(
  scene: Scene,
  options: AiExportOptions = {}
): Promise<PDFDocument> {
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  doc.setTitle(scene.name);
  const fontCache: FontCache = {
    doc,
    fonts: new Map(),
    pageNames: new WeakMap(),
  };
  const ocgRegistry: PdfOcgRegistry | null =
    options.includeLayers !== false ? { ocgs: [], counter: 0 } : null;

  if (options.artboardId === 'all') {
    for (const ab of getSceneArtboards(scene)) {
      await renderScenePage(
        doc,
        extractArtboardScene(scene, ab),
        options,
        fontCache,
        ocgRegistry
      );
    }
  } else if (options.artboardId) {
    const ab = getActiveArtboard(scene, options.artboardId);
    await renderScenePage(
      doc,
      extractArtboardScene(scene, ab),
      options,
      fontCache,
      ocgRegistry
    );
  } else {
    await renderScenePage(doc, scene, options, fontCache, ocgRegistry);
  }

  if (ocgRegistry) {
    finalizeDocumentOcProperties(doc, ocgRegistry);
  }

  if (options.embedLocusProject !== false) {
    const rtBytes = await serializeRoundTripBytes(scene);
    await doc.attach(rtBytes, LOCUS_ROUNDTRIP_FILENAME, {
      mimeType: 'application/json',
      description: 'Locus editable project data',
    });
  }

  return doc;
}

export async function sceneToAiBytes(scene: Scene, options: AiExportOptions = {}): Promise<Uint8Array> {
  const doc = await sceneToAiPdf(scene, options);
  return doc.save();
}
