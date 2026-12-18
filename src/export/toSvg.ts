import JSZip from 'jszip';
import {
  extractArtboardScene,
  getActiveArtboard,
  getSceneArtboards,
} from '../core/artboards';
import { assetToDataUrl, bytesToDataUrl } from '../core/assets';
import { extractSelectionScene } from './selectionScene';
import { getProjectFontBytes, resolveEffectiveFontStyle } from '../core/fonts';
import { flattenLayers, isContainerLayer } from '../core/layerTree';
import {
  clamp,
  computeLayerLocalBBox,
  computeSubPathsBBox,
  getImageLocalCropRect,
  isFullImageCrop,
} from '../core/math';
import {
  clonePaint,
  cloneStroke,
  getPrimaryColor,
  isGradientPaint,
  normalizeGradientStops,
  resolveGradientEndpoints,
  resolveLayerFills,
  resolveLayerStrokes,
  sanitizeDashArray,
} from '../core/paint';
import { sliceTextIntoStyledRuns } from '../core/textSpans';
import type {
  FrameLayer,
  GradientPaint,
  GroupLayer,
  InstanceLayer,
  Layer,
  Paint,
  PathLayer,
  Scene,
  TextLayer,
} from '../core/types';
import { buildRoundedRectSubPath } from '../engine/geometry';
import {
  colorWithOpacity,
  hasActiveColorAdjust,
  hasRasterEffects,
  resolveEffectivePathGeometry,
} from '../engine/effects';
import { applyTextTransform, layoutTextLayer } from '../engine/textLayout';
import { convertTextLayerToOutlines } from '../engine/textOutlines';
import {
  buildOffsetPathSubPath,
  computeTextOnPathLocalBBox,
  createTextCharMeasurer,
  pickPrimaryHostSubPath,
  resolveHostPathLayer,
  resolvePathMatrixRelativeToText,
  resolveTextPathTracking,
} from '../engine/textOnPath';
import {
  buildSvgPathData,
  colorToCssRgb,
  escapeXml,
  formatNumber,
  layerMatrixAttr,
  parseColorToRgba,
  type MappedPoint,
} from './pathData';
import { buildSvgRoundTripMetadata } from './roundTrip';
import { applyMatrixToPoint, type Matrix2D } from '../core/math';

export interface SvgExportOptions {
  /** Включать фон артборда (по умолчанию `true`). */
  includeBackground?: boolean;
  /** ID конкретного артборда для экспорта (по умолчанию текущий документ целиком). */
  artboardId?: string;
  /** Экспортировать только указанные слои с пересчитанным viewBox. */
  layerIds?: string[];
  /** Отступ вокруг границ выделения в px. */
  padding?: number;
  /** Точность дробной части чисел (0..4, по умолчанию `3`). */
  precision?: number;
  /** Минифицировать итоговый XML (без переносов строк). */
  minify?: boolean;
  /** Адаптивный viewBox (без фиксированных `width`/`height`). */
  responsive?: boolean;
  /** Перевести видимый текст в векторные кривые. */
  outlineText?: boolean;
  /** Встроить данные проекта Locus в `<metadata>` для 100% round-trip. */
  embedLocusProject?: boolean;
}

const toLocal = (pt: { x: number; y: number }): MappedPoint => ({
  x: pt.x,
  y: pt.y,
  lx: pt.x,
  ly: pt.y,
});

/** Идентификатор слоя, безопасный для `id`/`url(#...)` в SVG. */
export function safeSvgId(id: string): string {
  const cleaned = id.replace(/[^A-Za-z0-9_-]/g, '_');
  return /^[A-Za-z_]/.test(cleaned) ? cleaned : `x${cleaned}`;
}

function textAnchor(align: TextLayer['align']): string {
  if (align === 'center') return 'middle';
  if (align === 'right') return 'end';
  return 'start';
}

/** Единая метрика строк: baselineY(i) = fontSize * 0.85 + i * fontSize * lineHeight. */
export function textBaselineY(layer: TextLayer, lineIndex: number): number {
  return layer.fontSize * 0.85 + lineIndex * layer.fontSize * layer.lineHeight;
}

function toMatrixMapper(matrix: Matrix2D) {
  return (pt: { x: number; y: number }): MappedPoint => {
    const w = applyMatrixToPoint(matrix, pt);
    return { x: w.x, y: w.y, lx: pt.x, ly: pt.y };
  };
}

function buildTextPathDefs(
  visibleLayers: Layer[],
  allSceneLayers: Layer[]
): string {
  const defs: string[] = [];
  for (const layer of visibleLayers) {
    if (layer.type !== 'text' || !layer.pathId) continue;
    const hostPath = resolveHostPathLayer(allSceneLayers, layer.pathId);
    if (!hostPath) continue;

    const geom = resolveEffectivePathGeometry(hostPath).subpaths.filter(
      (sp) => sp.anchors.length >= 2
    );
    const sp = pickPrimaryHostSubPath(geom);
    if (!sp) continue;
    const isClosedCentered = Boolean(sp.closed && layer.align === 'center');

    if (Math.abs(layer.pathBaselineOffset ?? 0) > 0.1 || isClosedCentered) {
      const offsetSubpath = buildOffsetPathSubPath(
        layer,
        hostPath,
        allSceneLayers,
        isClosedCentered
      );
      if (offsetSubpath) {
        const d = buildSvgPathData([offsetSubpath], (pt) => ({
          x: pt.x,
          y: pt.y,
          lx: pt.x,
          ly: pt.y,
        }));
        if (d) {
          defs.push(`<path id="textpath-${safeSvgId(layer.id)}" d="${d}"/>`);
        }
      }
      continue;
    }

    const targetSubpath = layer.pathFlip
      ? {
          closed: sp.closed,
          anchors: [...sp.anchors].reverse().map((a) => ({
            ...a,
            handleIn: { ...a.handleOut },
            handleOut: { ...a.handleIn },
          })),
        }
      : sp;
    const relMatrix = resolvePathMatrixRelativeToText(
      hostPath,
      layer,
      allSceneLayers
    );
    const d = buildSvgPathData([targetSubpath], toMatrixMapper(relMatrix));
    if (d) {
      defs.push(`<path id="textpath-${safeSvgId(layer.id)}" d="${d}"/>`);
    }
  }
  return defs.join('');
}

function buildTextSvg(layer: TextLayer, allSceneLayers: Layer[]): string {
  const hostPath = resolveHostPathLayer(allSceneLayers, layer.pathId);
  const sid = safeSvgId(layer.id);
  const hasBox = Boolean(layer.boxWidth && layer.boxWidth > 0);
  const effectiveAnchor =
    hasBox || layer.align === 'justify' ? 'start' : textAnchor(layer.align);
  const fontStyle = resolveEffectiveFontStyle(layer.fontFamily, layer.fontStyle);
  const attrs: string[] = [
    `font-family="${escapeXml(layer.fontFamily)}"`,
    `font-weight="${layer.fontWeight}"`,
    ...(fontStyle === 'italic' ? [`font-style="italic"`] : []),
    `font-size="${formatNumber(layer.fontSize)}"`,
    `text-anchor="${effectiveAnchor}"`,
    `fill="${
      isGradientPaint(layer.fill)
        ? `url(#grad-fill-${sid})`
        : colorToCssRgb(layer.fill)
    }"`,
  ];

  let effectiveTracking = layer.letterSpacing ?? 0;
  if (hostPath && layer.pathStretch) {
    const singleLine = (layer.content || '').replace(/\r?\n/g, ' ');
    const chars = Array.from(singleLine);
    const measure = createTextCharMeasurer(layer);
    const widths = chars.map(measure);
    const offsetSubpath = buildOffsetPathSubPath(layer, hostPath, allSceneLayers);
    const approxLen = offsetSubpath
      ? offsetSubpath.anchors.reduce((sum, a, idx, arr) => {
          const next = arr[(idx + 1) % arr.length];
          if (!offsetSubpath.closed && idx === arr.length - 1) return sum;
          return sum + Math.hypot(next.x - a.x, next.y - a.y);
        }, 0)
      : 0;
    if (approxLen > 1e-4) {
      effectiveTracking = resolveTextPathTracking(
        approxLen,
        widths,
        effectiveTracking,
        Boolean(offsetSubpath?.closed),
        true
      );
    }
  }
  if (Math.abs(effectiveTracking) > 1e-4) {
    attrs.push(`letter-spacing="${formatNumber(effectiveTracking)}"`);
  }

  if (layer.stroke && layer.stroke.width > 0) {
    const strokeVal = isGradientPaint(layer.stroke.color)
      ? `url(#grad-stroke-${sid})`
      : colorToCssRgb(layer.stroke.color);
    attrs.push(`stroke="${strokeVal}"`);
    attrs.push(`stroke-width="${formatNumber(layer.stroke.width)}"`);
    attrs.push(`stroke-linecap="${layer.stroke.lineCap ?? 'round'}"`);
    attrs.push(`stroke-linejoin="${layer.stroke.lineJoin ?? 'round'}"`);
    const dash = sanitizeDashArray(layer.stroke.dashArray);
    if (dash) {
      attrs.push(`stroke-dasharray="${dash.map(formatNumber).join(' ')}"`);
      if (layer.stroke.dashOffset) {
        attrs.push(`stroke-dashoffset="${formatNumber(layer.stroke.dashOffset)}"`);
      }
    }
    attrs.push(`paint-order="stroke fill"`);
  }

  if (hostPath) {
    const singleLine = applyTextTransform(layer.content || '', layer.textTransform).replace(/\r?\n/g, ' ');
    const basePct = clamp(layer.pathOffset ?? 0, 0, 100);
    const isClosed = Boolean(pickPrimaryHostSubPath(hostPath.subpaths)?.closed);
    const startOffset =
      layer.align === 'center'
        ? isClosed
          ? 50
          : clamp(50 + basePct, 0, 100)
        : layer.align === 'right'
          ? clamp(100 - basePct, 0, 100)
          : basePct;
    return `<text ${attrs.join(' ')}><textPath href="#textpath-${sid}" xlink:href="#textpath-${sid}" startOffset="${formatNumber(startOffset)}%">${escapeXml(singleLine)}</textPath></text>`;
  }

  const layout = layoutTextLayer(layer);
  const hasTextSpans = Boolean(layer.spans && layer.spans.length > 0);
  if (!hasBox && layout.lines.length === 1 && !layout.lines[0].justified && !hasTextSpans) {
    return `<text ${attrs.join(' ')} x="0" y="${formatNumber(layout.lines[0].baselineY)}">${escapeXml(layout.lines[0].text)}</text>`;
  }

  const samePaint = (a: Paint, b: Paint): boolean => {
    if (a === b) return true;
    if (typeof a === 'string' && typeof b === 'string') {
      return a.toLowerCase() === b.toLowerCase();
    }
    return JSON.stringify(a) === JSON.stringify(b);
  };
  const renderStyledRuns = (text: string, startOffset: number): string =>
    sliceTextIntoStyledRuns(layer, text, startOffset)
      .map((run) => {
        const runAttrs: string[] = [];
        if (!samePaint(run.fill, layer.fill)) {
          const fillVal = isGradientPaint(run.fill)
            ? colorToCssRgb(getPrimaryColor(run.fill))
            : colorToCssRgb(run.fill);
          runAttrs.push(`fill="${fillVal}"`);
        }
        if (run.fontFamily !== layer.fontFamily) {
          runAttrs.push(`font-family="${escapeXml(run.fontFamily)}"`);
        }
        if (run.fontWeight !== layer.fontWeight) {
          runAttrs.push(`font-weight="${run.fontWeight}"`);
        }
        if (run.fontStyle !== fontStyle) {
          runAttrs.push(`font-style="${run.fontStyle}"`);
        }
        if (Math.abs(run.fontSize - layer.fontSize) > 1e-4) {
          runAttrs.push(`font-size="${formatNumber(run.fontSize)}"`);
        }
        if (Math.abs(run.letterSpacing - effectiveTracking) > 1e-4) {
          runAttrs.push(`letter-spacing="${formatNumber(run.letterSpacing)}"`);
        }
        const attrStr = runAttrs.length > 0 ? ` ${runAttrs.join(' ')}` : '';
        return `<tspan${attrStr}>${escapeXml(run.text)}</tspan>`;
      })
      .join('');

  const spans = layout.lines
    .map((line) => {
      if (line.justified) {
        return line.words
          .map((w) => {
            const inner = hasTextSpans
              ? renderStyledRuns(w.text, w.startOffset)
              : escapeXml(w.text);
            return `<tspan x="${formatNumber(w.x)}" y="${formatNumber(line.baselineY)}">${inner}</tspan>`;
          })
          .join('');
      }
      const xPos = hasBox || layer.align === 'justify' ? line.x : 0;
      const inner = hasTextSpans
        ? renderStyledRuns(line.text, line.startOffset)
        : escapeXml(line.text);
      return `<tspan x="${formatNumber(xPos)}" y="${formatNumber(line.baselineY)}">${inner}</tspan>`;
    })
    .join('');
  return `<text ${attrs.join(' ')}>${spans}</text>`;
}

function buildPathSvg(layer: PathLayer, precision = 3): string {
  const { subpaths, extrudeFaces } = resolveEffectivePathGeometry(layer);
  const facePaths = extrudeFaces
    .map((face) => {
      const fd = buildSvgPathData(face.subpaths, toLocal, precision);
      return `<path d="${fd}" fill-rule="nonzero" fill="${colorToCssRgb(face.fill)}" stroke="none"/>`;
    })
    .join('');

  const d = buildSvgPathData(subpaths, toLocal, precision);
  const sid = safeSvgId(layer.id);
  const fills = resolveLayerFills(layer).filter((f) => f.visible);
  const strokes = resolveLayerStrokes(layer).filter(
    (s) => s.visible && s.stroke.width > 0
  );

  // Fast single-path output when at most 1 fill and 1 stroke at full opacity
  if (
    fills.length <= 1 &&
    strokes.length <= 1 &&
    (fills[0]?.opacity ?? 1) >= 0.999 &&
    (strokes[0]?.opacity ?? 1) >= 0.999
  ) {
    const attrs: string[] = [`d="${d}"`, `fill-rule="${layer.fillRule}"`];
    const fillPaint = fills[0]?.paint ?? null;
    if (!fillPaint) {
      attrs.push(`fill="none"`);
    } else if (isGradientPaint(fillPaint)) {
      attrs.push(`fill="url(#grad-fill-${sid})"`);
    } else {
      attrs.push(`fill="${colorToCssRgb(fillPaint)}"`);
    }

    const st = strokes[0]?.stroke ?? null;
    if (st && st.width > 0) {
      const strokeVal = isGradientPaint(st.color)
        ? `url(#grad-stroke-${sid})`
        : colorToCssRgb(st.color);
      attrs.push(`stroke="${strokeVal}"`);
      attrs.push(`stroke-width="${formatNumber(st.width)}"`);
      attrs.push(`stroke-linecap="${st.lineCap ?? 'round'}"`);
      attrs.push(`stroke-linejoin="${st.lineJoin ?? 'round'}"`);
      const dash = sanitizeDashArray(st.dashArray);
      if (dash) {
        attrs.push(`stroke-dasharray="${dash.map(formatNumber).join(' ')}"`);
        if (st.dashOffset) {
          attrs.push(`stroke-dashoffset="${formatNumber(st.dashOffset)}"`);
        }
      }
      if (layer.paintOrder === 'stroke') {
        attrs.push(`paint-order="stroke fill"`);
      }
    } else {
      attrs.push(`stroke="none"`);
    }
    return `${facePaths}<path ${attrs.join(' ')}/>`;
  }

  // Stacked fills & strokes
  const fillPaths = fills
    .map((entry, idx) => {
      const gradId = idx === 0 ? `grad-fill-${sid}` : `grad-fill-${sid}-${idx}`;
      const fillVal = isGradientPaint(entry.paint)
        ? `url(#${gradId})`
        : colorToCssRgb(entry.paint);
      const op =
        entry.opacity < 0.999 ? ` fill-opacity="${formatNumber(clamp(entry.opacity, 0, 1))}"` : '';
      return `<path d="${d}" fill-rule="${layer.fillRule}" fill="${fillVal}"${op} stroke="none"/>`;
    })
    .join('');

  const strokePaths = strokes
    .map((entry, idx) => {
      const st = entry.stroke;
      const gradId = idx === 0 ? `grad-stroke-${sid}` : `grad-stroke-${sid}-${idx}`;
      const strokeVal = isGradientPaint(st.color)
        ? `url(#${gradId})`
        : colorToCssRgb(st.color);
      const op =
        entry.opacity < 0.999 ? ` stroke-opacity="${formatNumber(clamp(entry.opacity, 0, 1))}"` : '';
      const dash = sanitizeDashArray(st.dashArray);
      const dashAttr = dash ? ` stroke-dasharray="${dash.map(formatNumber).join(' ')}"` : '';
      const dashOffsetAttr =
        dash && typeof st.dashOffset === 'number' && st.dashOffset !== 0
          ? ` stroke-dashoffset="${formatNumber(st.dashOffset)}"`
          : '';
      return `<path d="${d}" fill="none" stroke="${strokeVal}" stroke-width="${formatNumber(st.width)}" stroke-linecap="${st.lineCap ?? 'round'}" stroke-linejoin="${st.lineJoin ?? 'round'}"${dashAttr}${dashOffsetAttr}${op}/>`;
    })
    .join('');

  return `${facePaths}${fillPaths}${strokePaths}`;
}

async function buildImageSvg(layer: Layer & { type: 'image' }): Promise<string> {
  const dataUrl = await assetToDataUrl(layer.assetId);
  if (!dataUrl || !dataUrl.startsWith('data:image/')) return '';
  const escapedUrl = escapeXml(dataUrl);
  const imgTag =
    `<image href="${escapedUrl}" xlink:href="${escapedUrl}" x="${formatNumber(-layer.width / 2)}" ` +
    `y="${formatNumber(-layer.height / 2)}" width="${formatNumber(layer.width)}" ` +
    `height="${formatNumber(layer.height)}" preserveAspectRatio="none"/>`;
  if (layer.crop && !isFullImageCrop(layer.crop)) {
    return `<g clip-path="url(#crop-${safeSvgId(layer.id)})">${imgTag}</g>`;
  }
  return imgTag;
}

function buildImageCropDefs(visibleLayers: Layer[]): string {
  const defs: string[] = [];
  for (const layer of visibleLayers) {
    if (layer.type !== 'image' || !layer.crop || isFullImageCrop(layer.crop)) continue;
    const rect = getImageLocalCropRect(layer);
    defs.push(
      `<clipPath id="crop-${safeSvgId(layer.id)}"><rect x="${formatNumber(rect.x)}" y="${formatNumber(rect.y)}" width="${formatNumber(rect.width)}" height="${formatNumber(rect.height)}"/></clipPath>`
    );
  }
  return defs.join('');
}

function buildFrameClipDefs(visibleLayers: Layer[], precision = 3): string {
  const defs: string[] = [];
  for (const layer of visibleLayers) {
    if (layer.type !== 'frame' && layer.type !== 'instance') continue;
    if ((layer.clipContent ?? true) === false) continue;
    const sid = safeSvgId(layer.id);
    const rectPathD = buildSvgPathData(
      [buildRoundedRectSubPath(layer.width, layer.height, layer.cornerRadius ?? 0)],
      toLocal,
      precision
    );
    defs.push(
      `<clipPath id="frame-clip-${sid}"><path d="${rectPathD}"/></clipPath>`
    );
  }
  return defs.join('');
}

function collectMaskLayers(scene: Scene): PathLayer[] {
  const all = flattenLayers(scene.layers);
  const byId = new Map(all.map((l) => [l.id, l] as const));
  const result: PathLayer[] = [];
  const seen = new Set<string>();
  for (const layer of all) {
    if (!layer.clipMaskId || seen.has(layer.clipMaskId)) continue;
    const mask = byId.get(layer.clipMaskId);
    if (mask?.type === 'path') {
      result.push(mask);
      seen.add(mask.id);
    }
  }
  return result;
}

function buildMaskDefs(maskLayers: PathLayer[], precision = 3): string {
  return maskLayers
    .map((mask) => {
      const effectiveSubpaths = resolveEffectivePathGeometry(mask).subpaths;
      const d = buildSvgPathData(effectiveSubpaths, toLocal, precision);
      const transform = layerMatrixAttr(mask);
      const tAttr = transform ? ` transform="${transform}"` : '';
      return `<clipPath id="clip-${safeSvgId(mask.id)}"><path d="${d}" clip-rule="${mask.fillRule}"${tAttr}/></clipPath>`;
    })
    .join('');
}

function formatSvgGradientDef(
  id: string,
  grad: GradientPaint,
  origin: { x: number; y: number },
  destination: { x: number; y: number }
): string {
  const stopsXml = normalizeGradientStops(grad.stops)
    .map((s) => {
      const opAttr =
        s.opacity !== undefined && s.opacity < 0.999
          ? ` stop-opacity="${formatNumber(clamp(s.opacity, 0, 1))}"`
          : '';
      return `<stop offset="${formatNumber(s.offset * 100)}%" stop-color="${colorToCssRgb(s.color)}"${opAttr}/>`;
    })
    .join('');

  if (grad.kind === 'radial') {
    const r = Math.max(
      0.001,
      Math.hypot(destination.x - origin.x, destination.y - origin.y)
    );
    return `<radialGradient id="${id}" gradientUnits="userSpaceOnUse" cx="${formatNumber(origin.x)}" cy="${formatNumber(origin.y)}" r="${formatNumber(r)}">${stopsXml}</radialGradient>`;
  }

  return `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${formatNumber(origin.x)}" y1="${formatNumber(origin.y)}" x2="${formatNumber(destination.x)}" y2="${formatNumber(destination.y)}">${stopsXml}</linearGradient>`;
}

function collectVisibleRenderLayers(
  layers: Layer[],
  maskLayerIds: Set<string>,
  out: Layer[] = []
): Layer[] {
  for (const layer of layers) {
    if (!layer.visible || maskLayerIds.has(layer.id)) continue;
    out.push(layer);
    if (isContainerLayer(layer)) {
      collectVisibleRenderLayers(layer.children, maskLayerIds, out);
    }
  }
  return out;
}

function buildGradientDefs(visibleLayers: Layer[], allSceneLayers: Layer[]): string {
  const defs: string[] = [];
  for (const layer of visibleLayers) {
    const sid = safeSvgId(layer.id);
    if (layer.type === 'path') {
      const localBox = computeSubPathsBBox(
        resolveEffectivePathGeometry(layer).subpaths
      );
      const fills = resolveLayerFills(layer).filter((f) => f.visible);
      fills.forEach((entry, idx) => {
        if (!isGradientPaint(entry.paint)) return;
        const ep = resolveGradientEndpoints(entry.paint, localBox);
        const gradId = idx === 0 ? `grad-fill-${sid}` : `grad-fill-${sid}-${idx}`;
        defs.push(formatSvgGradientDef(gradId, entry.paint, ep.origin, ep.destination));
      });
      const strokes = resolveLayerStrokes(layer).filter(
        (s) => s.visible && s.stroke.width > 0
      );
      strokes.forEach((entry, idx) => {
        if (!isGradientPaint(entry.stroke.color)) return;
        const ep = resolveGradientEndpoints(entry.stroke.color, localBox);
        const gradId = idx === 0 ? `grad-stroke-${sid}` : `grad-stroke-${sid}-${idx}`;
        defs.push(
          formatSvgGradientDef(gradId, entry.stroke.color, ep.origin, ep.destination)
        );
      });
    } else if (layer.type === 'frame' || layer.type === 'instance') {
      const localBox = {
        x: -layer.width / 2,
        y: -layer.height / 2,
        width: layer.width,
        height: layer.height,
      };
      if (isGradientPaint(layer.fill)) {
        const ep = resolveGradientEndpoints(layer.fill, localBox);
        defs.push(
          formatSvgGradientDef(`grad-fill-${sid}`, layer.fill, ep.origin, ep.destination)
        );
      }
      if (layer.stroke && layer.stroke.width > 0 && isGradientPaint(layer.stroke.color)) {
        const ep = resolveGradientEndpoints(layer.stroke.color, localBox);
        defs.push(
          formatSvgGradientDef(
            `grad-stroke-${sid}`,
            layer.stroke.color,
            ep.origin,
            ep.destination
          )
        );
      }
    } else if (layer.type === 'text') {
      const hostPath = resolveHostPathLayer(allSceneLayers, layer.pathId);
      const localBox = hostPath
        ? computeTextOnPathLocalBBox(layer, hostPath, allSceneLayers)
        : computeLayerLocalBBox(layer);
      if (isGradientPaint(layer.fill)) {
        const ep = resolveGradientEndpoints(layer.fill, localBox);
        defs.push(
          formatSvgGradientDef(
            `grad-fill-${sid}`,
            layer.fill,
            ep.origin,
            ep.destination
          )
        );
      }
      if (layer.stroke && layer.stroke.width > 0 && isGradientPaint(layer.stroke.color)) {
        const ep = resolveGradientEndpoints(layer.stroke.color, localBox);
        defs.push(
          formatSvgGradientDef(
            `grad-stroke-${sid}`,
            layer.stroke.color,
            ep.origin,
            ep.destination
          )
        );
      }
    }
  }
  return defs.join('');
}

function buildFilterDefs(visibleLayers: Layer[]): string {
  return visibleLayers
    .filter((l) => hasRasterEffects(l.effects))
    .map((layer) => {
      const eff = layer.effects!;
      const primitives: string[] = [];
      let cur = 'SourceGraphic';
      let step = 0;
      const nextId = () => `fx${(step += 1)}`;
      const needsExplicitChain = Boolean(
        hasActiveColorAdjust(eff.colorAdjust) ||
          eff.innerShadow ||
          eff.innerGlow ||
          (eff.feather && eff.feather.radius > 0.1) ||
          (eff.grain && eff.grain.intensity > 0.5) ||
          (eff.posterize && eff.posterize.levels >= 2 && eff.posterize.levels < 16) ||
          (eff.duotone && eff.duotone.intensity > 0.01) ||
          eff.motionBlur
      );

      if (hasActiveColorAdjust(eff.colorAdjust) && eff.colorAdjust) {
        const ca = eff.colorAdjust;
        if (Math.abs(ca.brightness) > 0.5 || Math.abs(ca.contrast) > 0.5) {
          const b = Math.max(0, 1 + ca.brightness / 100);
          const c = Math.max(0, 1 + ca.contrast / 100);
          const slope = formatNumber(c * b);
          const intercept = formatNumber(0.5 * (1 - c));
          const res = nextId();
          primitives.push(
            `<feComponentTransfer in="${cur}" result="${res}"><feFuncR type="linear" slope="${slope}" intercept="${intercept}"/><feFuncG type="linear" slope="${slope}" intercept="${intercept}"/><feFuncB type="linear" slope="${slope}" intercept="${intercept}"/></feComponentTransfer>`
          );
          cur = res;
        }
        if (Math.abs(ca.saturate) > 0.5) {
          const res = nextId();
          primitives.push(
            `<feColorMatrix type="saturate" values="${formatNumber(Math.max(0, 1 + ca.saturate / 100))}" in="${cur}" result="${res}"/>`
          );
          cur = res;
        }
        if (Math.abs(ca.hue) > 0.5) {
          const res = nextId();
          primitives.push(
            `<feColorMatrix type="hueRotate" values="${formatNumber(ca.hue)}" in="${cur}" result="${res}"/>`
          );
          cur = res;
        }
      }

      if (eff.innerShadow) {
        const is = eff.innerShadow;
        const offId = nextId();
        const blurId = nextId();
        const maskId = nextId();
        const floodId = nextId();
        const shadowId = nextId();
        const doneId = nextId();
        primitives.push(
          `<feOffset dx="${formatNumber(is.offsetX)}" dy="${formatNumber(is.offsetY)}" in="${cur}" result="${offId}"/>`
        );
        primitives.push(
          `<feGaussianBlur stdDeviation="${formatNumber(is.blur / 2)}" in="${offId}" result="${blurId}"/>`
        );
        primitives.push(
          `<feComposite operator="out" in="SourceAlpha" in2="${blurId}" result="${maskId}"/>`
        );
        primitives.push(
          `<feFlood flood-color="${colorWithOpacity(is.color, is.opacity)}" result="${floodId}"/>`
        );
        primitives.push(
          `<feComposite operator="in" in="${floodId}" in2="${maskId}" result="${shadowId}"/>`
        );
        primitives.push(
          `<feComposite operator="over" in="${shadowId}" in2="${cur}" result="${doneId}"/>`
        );
        cur = doneId;
      }

      if (eff.innerGlow && eff.innerGlow.opacity > 0.005) {
        const ig = eff.innerGlow;
        const blurId = nextId();
        const maskId = nextId();
        const floodId = nextId();
        const glowId = nextId();
        const doneId = nextId();
        primitives.push(
          `<feGaussianBlur stdDeviation="${formatNumber(ig.blur / 2)}" in="SourceAlpha" result="${blurId}"/>`
        );
        primitives.push(
          `<feComposite operator="${ig.source === 'center' ? 'in' : 'out'}" in="SourceAlpha" in2="${blurId}" result="${maskId}"/>`
        );
        primitives.push(
          `<feFlood flood-color="${colorWithOpacity(ig.color, ig.opacity)}" result="${floodId}"/>`
        );
        primitives.push(
          `<feComposite operator="in" in="${floodId}" in2="${maskId}" result="${glowId}"/>`
        );
        primitives.push(
          `<feComposite operator="over" in="${glowId}" in2="${cur}" result="${doneId}"/>`
        );
        cur = doneId;
      }

      if (eff.duotone && eff.duotone.intensity > 0.01) {
        const sRgba = parseColorToRgba(eff.duotone.shadowColor) ?? [20, 20, 40, 1];
        const hRgba = parseColorToRgba(eff.duotone.highlightColor) ?? [245, 220, 170, 1];
        const grayId = nextId();
        const mapId = nextId();
        primitives.push(
          `<feColorMatrix type="saturate" values="0" in="${cur}" result="${grayId}"/>`
        );
        primitives.push(
          `<feComponentTransfer in="${grayId}" result="${mapId}"><feFuncR type="table" tableValues="${formatNumber(sRgba[0] / 255)} ${formatNumber(hRgba[0] / 255)}"/><feFuncG type="table" tableValues="${formatNumber(sRgba[1] / 255)} ${formatNumber(hRgba[1] / 255)}"/><feFuncB type="table" tableValues="${formatNumber(sRgba[2] / 255)} ${formatNumber(hRgba[2] / 255)}"/></feComponentTransfer>`
        );
        if (eff.duotone.intensity < 0.999) {
          const blendId = nextId();
          const k2 = formatNumber(eff.duotone.intensity);
          const k3 = formatNumber(1 - eff.duotone.intensity);
          primitives.push(
            `<feComposite operator="arithmetic" k1="0" k2="${k2}" k3="${k3}" k4="0" in="${mapId}" in2="${cur}" result="${blendId}"/>`
          );
          cur = blendId;
        } else {
          cur = mapId;
        }
      }

      if (eff.posterize && eff.posterize.levels >= 2 && eff.posterize.levels < 16) {
        const levels = Math.round(eff.posterize.levels);
        const vals = Array.from({ length: levels }, (_, idx) =>
          formatNumber(idx / (levels - 1))
        ).join(' ');
        const res = nextId();
        primitives.push(
          `<feComponentTransfer in="${cur}" result="${res}"><feFuncR type="discrete" tableValues="${vals}"/><feFuncG type="discrete" tableValues="${vals}"/><feFuncB type="discrete" tableValues="${vals}"/></feComponentTransfer>`
        );
        cur = res;
      }

      if (eff.grain && eff.grain.intensity > 0.5) {
        const freq = formatNumber(0.85 / Math.max(1, eff.grain.size));
        const alpha = formatNumber((eff.grain.intensity / 100) * 0.35);
        const noiseId = nextId();
        const clippedId = nextId();
        const doneId = nextId();
        primitives.push(
          `<feTurbulence type="fractalNoise" baseFrequency="${freq}" numOctaves="2" seed="${Math.round(eff.grain.seed)}" result="${noiseId}"/>`
        );
        primitives.push(
          `<feColorMatrix type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0.3 0.59 0.11 0 0" in="${noiseId}" result="${noiseId}_alpha"/>`
        );
        primitives.push(
          `<feComponentTransfer in="${noiseId}_alpha" result="${noiseId}_fade"><feFuncA type="linear" slope="${alpha}"/></feComponentTransfer>`
        );
        primitives.push(
          `<feComposite operator="in" in="${noiseId}_fade" in2="SourceAlpha" result="${clippedId}"/>`
        );
        primitives.push(
          `<feComposite operator="over" in="${clippedId}" in2="${cur}" result="${doneId}"/>`
        );
        cur = doneId;
      }

      if (eff.feather && eff.feather.radius > 0.1) {
        const blurId = nextId();
        const doneId = nextId();
        primitives.push(
          `<feGaussianBlur stdDeviation="${formatNumber(eff.feather.radius / 2)}" in="SourceAlpha" result="${blurId}"/>`
        );
        primitives.push(
          `<feComposite operator="in" in="${cur}" in2="${blurId}" result="${doneId}"/>`
        );
        cur = doneId;
      }

      if (eff.motionBlur && eff.motionBlur.amount > 0.1) {
        const rad = (eff.motionBlur.angle * Math.PI) / 180;
        const rawSx = Math.abs(Math.cos(rad)) * (eff.motionBlur.amount / 2.5);
        const rawSy = Math.abs(Math.sin(rad)) * (eff.motionBlur.amount / 2.5);
        const sx = rawSx < 0.01 ? 0 : rawSx;
        const sy = rawSy < 0.01 ? 0 : rawSy;
        const res = nextId();
        primitives.push(
          `<feGaussianBlur stdDeviation="${formatNumber(sx)} ${formatNumber(sy)}" in="${cur}" result="${res}"/>`
        );
        cur = res;
      }

      if (eff.blur && eff.blur > 0.1) {
        if (needsExplicitChain) {
          const res = nextId();
          primitives.push(
            `<feGaussianBlur stdDeviation="${formatNumber(eff.blur)}" in="${cur}" result="${res}"/>`
          );
          cur = res;
        } else {
          primitives.push(`<feGaussianBlur stdDeviation="${formatNumber(eff.blur)}"/>`);
        }
      }

      if (eff.outerGlow && eff.outerGlow.blur > 0) {
        const inAttr = needsExplicitChain ? ` in="${cur}"` : '';
        const res = needsExplicitChain ? nextId() : '';
        const resAttr = res ? ` result="${res}"` : '';
        primitives.push(
          `<feDropShadow dx="0" dy="0" stdDeviation="${formatNumber(eff.outerGlow.blur / 2)}" flood-color="${colorWithOpacity(eff.outerGlow.color, eff.outerGlow.opacity)}"${inAttr}${resAttr}/>`
        );
        if (res) cur = res;
      }

      if (eff.dropShadow) {
        const inAttr = needsExplicitChain ? ` in="${cur}"` : '';
        primitives.push(
          `<feDropShadow dx="${formatNumber(eff.dropShadow.offsetX)}" dy="${formatNumber(eff.dropShadow.offsetY)}" stdDeviation="${formatNumber(eff.dropShadow.blur / 2)}" flood-color="${colorWithOpacity(eff.dropShadow.color, eff.dropShadow.opacity)}"${inAttr}/>`
        );
      }

      const largeBlur =
        (eff.blur ?? 0) > 30 ||
        (eff.motionBlur?.amount ?? 0) > 30 ||
        (eff.dropShadow?.blur ?? 0) > 30;
      const boundsAttrs = largeBlur
        ? 'x="-200%" y="-200%" width="500%" height="500%"'
        : 'x="-60%" y="-60%" width="220%" height="220%"';
      return `<filter id="fx-${safeSvgId(layer.id)}" ${boundsAttrs}>${primitives.join('')}</filter>`;
    })
    .join('');
}

function escapeCssString(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/'/g, "\\'")
    .replace(/[\r\n\0]/g, '')
    .replace(/<\//g, '<\\/');
}

function buildCustomFontStyleDefs(visibleLayers: Layer[]): string {
  const rules: string[] = [];
  const seen = new Set<string>();
  for (const layer of visibleLayers) {
    if (layer.type !== 'text') continue;
    const fontStyle = resolveEffectiveFontStyle(layer.fontFamily, layer.fontStyle);
    const entry = getProjectFontBytes(layer.fontFamily, layer.fontWeight, fontStyle);
    if (!entry) continue;
    const entryStyle = entry.style ?? 'normal';
    const key = `${entry.family.toLowerCase()}:${entry.weight}:${entryStyle}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const safeMime = /^font\/(woff2|woff|ttf|otf)$/i.test(entry.mimeType)
      ? entry.mimeType.toLowerCase()
      : 'font/ttf';
    const dataUrl = bytesToDataUrl(entry.bytes, safeMime);
    if (!/^data:font\/(?:woff2|woff|ttf|otf);base64,[A-Za-z0-9+/=]+$/i.test(dataUrl)) {
      continue;
    }
    const escapedFamily = escapeCssString(entry.family);
    rules.push(
      `@font-face{font-family:'${escapedFamily}';font-weight:${entry.weight};font-style:${entryStyle};src:url('${dataUrl}');}`
    );
  }
  return rules.length > 0 ? `<style>${rules.join('')}</style>` : '';
}

async function buildGroupNodeSvg(
  group: GroupLayer,
  maskLayerIds: Set<string>,
  allSceneLayers: Layer[],
  clipId?: string | null,
  precision = 3
): Promise<string> {
  const attrs: string[] = [
    `id="${safeSvgId(group.id)}"`,
    `data-name="${escapeXml(group.name)}"`,
  ];
  const transform = layerMatrixAttr(group);
  if (clipId && !transform) {
    attrs.push(`clip-path="url(#clip-${safeSvgId(clipId)})"`);
  }
  if (group.opacity < 1) {
    attrs.push(`opacity="${formatNumber(clamp(group.opacity, 0, 1))}"`);
  }
  if (transform) {
    attrs.push(`transform="${transform}"`);
  }
  if (hasRasterEffects(group.effects)) {
    attrs.push(`filter="url(#fx-${safeSvgId(group.id)})"`);
  }
  if (group.blendMode && group.blendMode !== 'normal') {
    attrs.push(`style="mix-blend-mode:${escapeXml(group.blendMode)}"`);
  }
  const body = await buildSvgBodyForList(group.children, maskLayerIds, allSceneLayers, precision);
  const inner = `<g ${attrs.join(' ')}>${body}</g>`;
  // Важно: в SVG clip-path на том же <g>, что и transform, применяется в локальных координатах
  // (двойное преобразование маски). При наличии transform выносим clip-path на внешний <g>.
  if (clipId && transform) {
    return `<g clip-path="url(#clip-${safeSvgId(clipId)})">${inner}</g>`;
  }
  return inner;
}

async function buildFrameNodeSvg(
  frame: FrameLayer | InstanceLayer,
  maskLayerIds: Set<string>,
  allSceneLayers: Layer[],
  extraClipId?: string | null,
  precision = 3
): Promise<string> {
  const sid = safeSvgId(frame.id);
  const rectPathD = buildSvgPathData(
    [buildRoundedRectSubPath(frame.width, frame.height, frame.cornerRadius ?? 0)],
    toLocal,
    precision
  );
  const shouldClip = frame.clipContent ?? true;
  const bgFill = !frame.fill
    ? 'none'
    : isGradientPaint(frame.fill)
      ? `url(#grad-fill-${sid})`
      : colorToCssRgb(frame.fill);
  let bgStroke = 'stroke="none"';
  if (frame.stroke && frame.stroke.width > 0) {
    const strokeAttrs = [
      `stroke="${isGradientPaint(frame.stroke.color) ? `url(#grad-stroke-${sid})` : colorToCssRgb(frame.stroke.color)}"`,
      `stroke-width="${formatNumber(frame.stroke.width)}"`,
      `stroke-linecap="${frame.stroke.lineCap ?? 'round'}"`,
      `stroke-linejoin="${frame.stroke.lineJoin ?? 'round'}"`,
    ];
    const dash = sanitizeDashArray(frame.stroke.dashArray);
    if (dash) {
      strokeAttrs.push(`stroke-dasharray="${dash.map(formatNumber).join(' ')}"`);
      if (frame.stroke.dashOffset) {
        strokeAttrs.push(`stroke-dashoffset="${formatNumber(frame.stroke.dashOffset)}"`);
      }
    }
    bgStroke = strokeAttrs.join(' ');
  }
  const bgEl =
    bgFill !== 'none' || (frame.stroke && frame.stroke.width > 0)
      ? `<path d="${rectPathD}" fill="${bgFill}" ${bgStroke}/>`
      : '';
  const childrenBody = await buildSvgBodyForList(
    frame.children,
    maskLayerIds,
    allSceneLayers,
    precision
  );
  const wrappedChildren = shouldClip
    ? `<g clip-path="url(#frame-clip-${sid})">${childrenBody}</g>`
    : childrenBody;

  const attrs: string[] = [];
  const transform = layerMatrixAttr(frame);
  if (transform) attrs.push(`transform="${transform}"`);
  if (frame.opacity < 1) attrs.push(`opacity="${formatNumber(clamp(frame.opacity, 0, 1))}"`);
  if (hasRasterEffects(frame.effects)) attrs.push(`filter="url(#fx-${sid})"`);
  if (frame.blendMode && frame.blendMode !== 'normal') {
    attrs.push(`style="mix-blend-mode:${frame.blendMode}"`);
  }
  if (extraClipId && !transform) attrs.push(`clip-path="url(#clip-${safeSvgId(extraClipId)})"`);
  const inner = `<g ${attrs.join(' ')}>${bgEl}${wrappedChildren}</g>`;
  if (extraClipId && transform) {
    return `<g clip-path="url(#clip-${safeSvgId(extraClipId)})">${inner}</g>`;
  }
  return inner;
}

async function buildLayerContent(
  layer: Layer,
  maskLayerIds: Set<string>,
  allSceneLayers: Layer[],
  includeOpacity = false,
  precision = 3
): Promise<string> {
  if (layer.type === 'group') {
    return buildGroupNodeSvg(layer, maskLayerIds, allSceneLayers, undefined, precision);
  }
  if (layer.type === 'frame' || layer.type === 'instance') {
    return buildFrameNodeSvg(layer, maskLayerIds, allSceneLayers, undefined, precision);
  }
  const transform = layerMatrixAttr(layer);
  const hasFx = hasRasterEffects(layer.effects);
  const wrap = (content: string) => {
    let out = transform ? `<g transform="${transform}">${content}</g>` : content;
    if (includeOpacity && layer.opacity < 1) {
      out = `<g opacity="${formatNumber(clamp(layer.opacity, 0, 1))}">${out}</g>`;
    }
    if (hasFx) {
      out = `<g filter="url(#fx-${safeSvgId(layer.id)})">${out}</g>`;
    }
    if (layer.blendMode && layer.blendMode !== 'normal') {
      out = `<g style="mix-blend-mode:${escapeXml(layer.blendMode)}">${out}</g>`;
    }
    return out;
  };
  if (layer.type === 'path') return wrap(buildPathSvg(layer, precision));
  if (layer.type === 'text') return wrap(buildTextSvg(layer, allSceneLayers));
  return wrap(await buildImageSvg(layer));
}

/** Последовательные видимые слои с одинаковым `clipMaskId` → один `<g>`. */
async function buildLayerGroup(
  group: Layer[],
  clipId: string | null,
  maskLayerIds: Set<string>,
  allSceneLayers: Layer[],
  precision = 3
): Promise<string> {
  if (group.length === 1 && group[0].type === 'group') {
    return buildGroupNodeSvg(group[0], maskLayerIds, allSceneLayers, clipId, precision);
  }
  const attrs: string[] = [];
  if (clipId) {
    attrs.push(`clip-path="url(#clip-${safeSvgId(clipId)})"`);
  }
  const first = group[0];
  const groupId = group.length === 1 ? safeSvgId(first.id) : `clipwrap-${safeSvgId(first.id)}`;
  attrs.push(`id="${groupId}"`);
  attrs.push(`data-name="${escapeXml(group.length === 1 ? first.name : `Группа (${group.length})`)}"`);
  if (group.length === 1 && first.type !== 'group' && first.opacity < 1) {
    attrs.push(`opacity="${formatNumber(clamp(first.opacity, 0, 1))}"`);
  }
  const includeChildOpacity = group.length > 1;
  const inner = await Promise.all(
    group.map((layer) =>
      buildLayerContent(layer, maskLayerIds, allSceneLayers, includeChildOpacity, precision)
    )
  );
  return `<g ${attrs.join(' ')}>${inner.join('')}</g>`;
}

function isMaskOrHidden(layer: Layer, maskLayerIds: Set<string>): boolean {
  return maskLayerIds.has(layer.id) || !layer.visible;
}

async function buildSvgBodyForList(
  layers: Layer[],
  maskLayerIds: Set<string>,
  allSceneLayers: Layer[],
  precision = 3
): Promise<string> {
  const body: string[] = [];
  let i = 0;
  while (i < layers.length) {
    const layer = layers[i];
    if (isMaskOrHidden(layer, maskLayerIds)) {
      i += 1;
      continue;
    }
    const clipId = layer.clipMaskId ?? null;
    let j = i;
    while (
      j + 1 < layers.length &&
      layers[j + 1].clipMaskId === clipId &&
      !isMaskOrHidden(layers[j + 1], maskLayerIds)
    ) {
      j += 1;
    }
    body.push(
      await buildLayerGroup(
        layers.slice(i, j + 1),
        clipId,
        maskLayerIds,
        allSceneLayers,
        precision
      )
    );
    i = j + 1;
  }
  return body.join('');
}

async function outlineSvgLayerTree(
  layers: Layer[],
  rootLayers: Layer[]
): Promise<Layer[]> {
  const out: Layer[] = [];
  for (const layer of layers) {
    if (layer.type === 'group' || layer.type === 'frame' || layer.type === 'instance') {
      out.push({
        ...layer,
        children: await outlineSvgLayerTree(layer.children, rootLayers),
      });
    } else if (layer.type === 'text' && layer.visible) {
      const hostPath = resolveHostPathLayer(rootLayers, layer.pathId);
      const outlined = await convertTextLayerToOutlines(layer, hostPath, rootLayers);
      out.push({
        id: layer.id,
        name: layer.name,
        type: 'path',
        visible: layer.visible,
        locked: layer.locked,
        x: outlined ? outlined.x : 0,
        y: outlined ? outlined.y : 0,
        rotation: 0,
        scaleX: 1,
        scaleY: 1,
        opacity: layer.opacity,
        ...(layer.blendMode ? { blendMode: layer.blendMode } : {}),
        subpaths: outlined ? outlined.subpaths : [],
        fillRule: outlined ? outlined.fillRule : 'evenodd',
        fill: outlined ? clonePaint(layer.fill) : null,
        stroke: outlined ? cloneStroke(layer.stroke ?? null) : null,
        ...(layer.clipMaskId ? { clipMaskId: layer.clipMaskId } : {}),
        ...(layer.effects ? { effects: layer.effects } : {}),
      });
    } else {
      out.push(layer);
    }
  }
  return out;
}

export async function sceneToSvg(
  scene: Scene,
  options: SvgExportOptions = {}
): Promise<string> {
  const precision =
    typeof options.precision === 'number' && Number.isFinite(options.precision)
      ? clamp(Math.round(options.precision), 0, 4)
      : 3;
  const fmt = (n: number) => formatNumber(n, precision);

  let targetScene: Scene = scene;
  if (options.layerIds && options.layerIds.length > 0) {
    targetScene = extractSelectionScene(scene, options.layerIds, options.padding ?? 0) ?? scene;
  } else if (options.artboardId) {
    targetScene = extractArtboardScene(scene, getActiveArtboard(scene, options.artboardId));
  } else {
    const primaryAb = getSceneArtboards(scene)[0];
    if (
      primaryAb &&
      (primaryAb.x !== 0 ||
        primaryAb.y !== 0 ||
        primaryAb.width !== scene.width ||
        primaryAb.height !== scene.height)
    ) {
      targetScene = extractArtboardScene(scene, primaryAb);
    }
  }
  if (options.outlineText) {
    targetScene = {
      ...targetScene,
      layers: await outlineSvgLayerTree(targetScene.layers, targetScene.layers),
    };
  }

  const maskLayers = collectMaskLayers(targetScene);
  const maskLayerIds = new Set(maskLayers.map((m) => m.id));
  const visibleLayers = collectVisibleRenderLayers(targetScene.layers, maskLayerIds);
  const needsXlink = visibleLayers.some(
    (l) => l.type === 'image' || (l.type === 'text' && Boolean(l.pathId))
  );
  const xlinkNs = needsXlink ? ' xmlns:xlink="http://www.w3.org/1999/xlink"' : '';

  const safeW = Math.max(1, targetScene.width);
  const safeH = Math.max(1, targetScene.height);
  const svgOpenAttrs = options.responsive
    ? `xmlns="http://www.w3.org/2000/svg"${xlinkNs} viewBox="0 0 ${fmt(safeW)} ${fmt(safeH)}"`
    : `xmlns="http://www.w3.org/2000/svg"${xlinkNs} width="${fmt(safeW)}" height="${fmt(safeH)}" viewBox="0 0 ${fmt(safeW)} ${fmt(safeH)}"`;

  const parts: string[] = [`<svg ${svgOpenAttrs}>`];

  const shouldEmbedRoundTrip =
    options.embedLocusProject !== undefined
      ? options.embedLocusProject
      : !(options.layerIds && options.layerIds.length > 0);
  if (shouldEmbedRoundTrip) {
    parts.push(await buildSvgRoundTripMetadata(scene));
  }

  if (
    options.includeBackground !== false &&
    targetScene.background &&
    targetScene.background !== 'transparent'
  ) {
    parts.push(
      `<rect x="0" y="0" width="${fmt(safeW)}" height="${fmt(safeH)}" fill="${colorToCssRgb(targetScene.background)}"/>`
    );
  }
  const fontStyleDefs = buildCustomFontStyleDefs(visibleLayers);
  const textPathDefs = buildTextPathDefs(visibleLayers, targetScene.layers);
  const maskDefs = buildMaskDefs(maskLayers, precision);
  const imageCropDefs = buildImageCropDefs(visibleLayers);
  const frameClipDefs = buildFrameClipDefs(visibleLayers, precision);
  const gradientDefs = buildGradientDefs(visibleLayers, targetScene.layers);
  const filterDefs = buildFilterDefs(visibleLayers);
  if (
    fontStyleDefs ||
    textPathDefs ||
    maskDefs ||
    imageCropDefs ||
    frameClipDefs ||
    gradientDefs ||
    filterDefs
  ) {
    parts.push(
      `<defs>${fontStyleDefs}${textPathDefs}${maskDefs}${imageCropDefs}${frameClipDefs}${gradientDefs}${filterDefs}</defs>`
    );
  }
  parts.push(
    await buildSvgBodyForList(targetScene.layers, maskLayerIds, targetScene.layers, precision)
  );
  parts.push('</svg>');

  return parts.join(options.minify ? '' : '\n');
}

export async function sceneToSvgZip(
  scene: Scene,
  options: Omit<SvgExportOptions, 'artboardId'> = {}
): Promise<Uint8Array> {
  const zip = new JSZip();
  const artboards = getSceneArtboards(scene);
  for (let i = 0; i < artboards.length; i += 1) {
    const ab = artboards[i];
    const safeName =
      ab.name
        .trim()
        .replace(/[\\/:*?"<>|]+/g, '')
        .replace(/\s+/g, '_') || `artboard_${i + 1}`;
    const prefix = String(i + 1).padStart(2, '0');
    const svg = await sceneToSvg(scene, {
      ...options,
      artboardId: ab.id,
      embedLocusProject: options.embedLocusProject ?? i === 0,
    });
    zip.file(`${prefix}_${safeName}.svg`, svg);
  }
  return zip.generateAsync({
    type: 'uint8array',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });
}
