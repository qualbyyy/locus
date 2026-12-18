import { getAssetImageElement } from '../../core/assets';
import { buildCanvasFontString } from '../../core/fonts';
import {
  clamp,
  computeLayerLocalBBox,
  computeSubPathsBBox,
  degToRad,
  getImageLocalCropRect,
  getLayerMatrix,
  isFullImageCrop,
  normalizeImageCrop,
} from '../../core/math';
import {
  normalizeGradientStops,
  resolveGradientEndpoints,
  resolveLayerFills,
  resolveLayerStrokes,
  sanitizeDashArray,
} from '../../core/paint';
import { sliceTextIntoStyledRuns } from '../../core/textSpans';
import type {
  BBox,
  BlendMode,
  FrameLayer,
  GroupLayer,
  InstanceLayer,
  Layer,
  Paint,
  PathLayer,
  SubPath,
  TextLayer,
} from '../../core/types';
import { buildRoundedRectSubPath } from '../../engine/geometry';
import {
  colorWithOpacity,
  resolveEffectivePathGeometry,
} from '../../engine/effects';
import {
  computeTextOnPathLocalBBox,
  computeTextOnPathPlacements,
  resolveHostPathLayer,
} from '../../engine/textOnPath';
import { applyTextTransform, layoutTextLayer } from '../../engine/textLayout';
import { subPathToCubicSegments } from '../pathData';
import { applyMatrix } from './canvasPool';
import {
  applyEffectsToContext,
  createLayerEffectSurface,
  finishLayerEffectSurface,
  needsOffscreenEffectSurface,
} from './effectsPipeline';

/** Строит текущий path (без fill/stroke) по всем subpath в локальных координатах. */
function buildPath(ctx: CanvasRenderingContext2D, subpaths: SubPath[]): void {
  ctx.beginPath();
  for (const sub of subpaths) {
    const segs = subPathToCubicSegments(sub, (p) => ({ x: p.x, y: p.y, lx: p.x, ly: p.y }));
    if (segs.length === 0) continue;
    ctx.moveTo(segs[0].start.x, segs[0].start.y);
    for (const s of segs) {
      ctx.bezierCurveTo(s.cp1.x, s.cp1.y, s.cp2.x, s.cp2.y, s.end.x, s.end.y);
    }
    if (sub.closed) ctx.closePath();
  }
}

function toCanvasCompositeOp(mode?: BlendMode): GlobalCompositeOperation {
  if (!mode || mode === 'normal') return 'source-over';
  return mode as GlobalCompositeOperation;
}

function toCanvasPaint(
  ctx: CanvasRenderingContext2D,
  paint: Paint,
  box: BBox
): string | CanvasGradient {
  if (typeof paint === 'string') return paint;
  const { origin, destination, radius } = resolveGradientEndpoints(paint, box);
  const grad =
    paint.kind === 'radial'
      ? ctx.createRadialGradient(origin.x, origin.y, 0, origin.x, origin.y, radius)
      : ctx.createLinearGradient(origin.x, origin.y, destination.x, destination.y);
  for (const stop of normalizeGradientStops(paint.stops)) {
    grad.addColorStop(stop.offset, colorWithOpacity(stop.color, stop.opacity ?? 1));
  }
  return grad;
}

export function paintPathLayer(ctx: CanvasRenderingContext2D, layer: PathLayer): void {
  const { subpaths, extrudeFaces } = resolveEffectivePathGeometry(layer);
  const fills = resolveLayerFills(layer).filter((f) => f.visible);
  const strokes = resolveLayerStrokes(layer).filter(
    (s) => s.visible && s.stroke.width > 0
  );
  const hasFill = fills.length > 0;
  const hasStroke = strokes.length > 0;
  if (!hasFill && !hasStroke && extrudeFaces.length === 0) return;

  const localBox = computeSubPathsBBox(subpaths);
  const drawGeometry = (targetCtx: CanvasRenderingContext2D) => {
    for (const face of extrudeFaces) {
      buildPath(targetCtx, face.subpaths);
      targetCtx.fillStyle = face.fill;
      targetCtx.fill('nonzero');
    }

    buildPath(targetCtx, subpaths);
    const drawFills = () => {
      for (const entry of fills) {
        targetCtx.save();
        targetCtx.globalAlpha *= clamp(entry.opacity, 0, 1);
        targetCtx.fillStyle = toCanvasPaint(targetCtx, entry.paint, localBox);
        targetCtx.fill(layer.fillRule === 'evenodd' ? 'evenodd' : 'nonzero');
        targetCtx.restore();
      }
    };
    const drawStrokes = () => {
      for (const entry of strokes) {
        targetCtx.save();
        targetCtx.globalAlpha *= clamp(entry.opacity, 0, 1);
        targetCtx.strokeStyle = toCanvasPaint(targetCtx, entry.stroke.color, localBox);
        targetCtx.lineWidth = entry.stroke.width;
        targetCtx.lineCap = entry.stroke.lineCap ?? 'round';
        targetCtx.lineJoin = entry.stroke.lineJoin ?? 'round';
        const dash = sanitizeDashArray(entry.stroke.dashArray);
        targetCtx.setLineDash(dash ?? []);
        targetCtx.lineDashOffset = entry.stroke.dashOffset ?? 0;
        targetCtx.stroke();
        targetCtx.restore();
      }
    };
    if (layer.paintOrder === 'stroke') {
      drawStrokes();
      drawFills();
    } else {
      drawFills();
      drawStrokes();
    }
  };

  ctx.save();
  applyMatrix(ctx, getLayerMatrix(layer));
  ctx.globalAlpha = ctx.globalAlpha * layer.opacity;
  if (layer.blendMode && layer.blendMode !== 'normal') {
    ctx.globalCompositeOperation = toCanvasCompositeOp(layer.blendMode);
  }

  if (needsOffscreenEffectSurface(layer.effects)) {
    const strokePad = strokes.reduce((m, s) => Math.max(m, s.stroke.width), 0);
    const paddedBox: BBox =
      strokePad > 0
        ? {
            x: localBox.x - strokePad,
            y: localBox.y - strokePad,
            width: localBox.width + strokePad * 2,
            height: localBox.height + strokePad * 2,
          }
        : localBox;
    const surface = createLayerEffectSurface(paddedBox, layer.effects);
    if (surface) {
      drawGeometry(surface.ctx);
      finishLayerEffectSurface(ctx, surface, layer.effects);
      ctx.restore();
      return;
    }
  }

  applyEffectsToContext(ctx, layer.effects);
  drawGeometry(ctx);
  ctx.restore();
}

export function paintTextLayer(
  ctx: CanvasRenderingContext2D,
  layer: TextLayer,
  sceneLayers?: Layer[]
): void {
  const hostPath = sceneLayers ? resolveHostPathLayer(sceneLayers, layer.pathId) : null;
  const localBox = hostPath
    ? computeTextOnPathLocalBBox(layer, hostPath, sceneLayers)
    : computeLayerLocalBBox(layer);
  const hasStroke = Boolean(layer.stroke && layer.stroke.width > 0);
  const drawText = (targetCtx: CanvasRenderingContext2D) => {
    targetCtx.fillStyle = toCanvasPaint(targetCtx, layer.fill, localBox);
    targetCtx.textBaseline = 'alphabetic';
    targetCtx.font = buildCanvasFontString(layer);

    if (hasStroke && layer.stroke) {
      targetCtx.strokeStyle = toCanvasPaint(targetCtx, layer.stroke.color, localBox);
      targetCtx.lineWidth = layer.stroke.width;
      targetCtx.lineCap = layer.stroke.lineCap ?? 'round';
      targetCtx.lineJoin = layer.stroke.lineJoin ?? 'round';
      targetCtx.miterLimit = 2;
      targetCtx.setLineDash(sanitizeDashArray(layer.stroke.dashArray) ?? []);
      targetCtx.lineDashOffset = layer.stroke.dashOffset ?? 0;
    }

    if (hostPath) {
      const transformedTextLayer =
        layer.textTransform && layer.textTransform !== 'none'
          ? { ...layer, content: applyTextTransform(layer.content, layer.textTransform) }
          : layer;
      const placements = computeTextOnPathPlacements(
        transformedTextLayer,
        hostPath,
        (ch) => Math.max(layer.fontSize * 0.25, targetCtx.measureText(ch).width),
        sceneLayers
      );
      targetCtx.textAlign = 'center';
      const renderPass = (mode: 'stroke' | 'fill') => {
        for (const p of placements) {
          targetCtx.save();
          targetCtx.translate(p.x, p.y);
          targetCtx.rotate(degToRad(p.angleDeg));
          if (mode === 'stroke') {
            targetCtx.strokeText(p.char, 0, 0);
          } else {
            targetCtx.fillText(p.char, 0, 0);
          }
          targetCtx.restore();
        }
      };
      if (hasStroke) renderPass('stroke');
      renderPass('fill');
      return;
    }

    const tracking = layer.letterSpacing ?? 0;
    const ctxMeasure = (txt: string): number =>
      txt
        ? targetCtx.measureText(txt).width + Math.max(0, txt.length - 1) * tracking
        : 0;
    const layout = layoutTextLayer(layer, ctxMeasure);
    const hasBox = Boolean(layer.boxWidth && layer.boxWidth > 0);
    const hasTextSpans = Boolean(layer.spans && layer.spans.length > 0);

    const renderStyledRunLine = (
      text: string,
      startOffset: number,
      startX: number,
      baselineY: number,
      mode: 'stroke' | 'fill'
    ) => {
      const runs = sliceTextIntoStyledRuns(layer, text, startOffset);
      let curX = startX;
      targetCtx.textAlign = 'left';
      for (let i = 0; i < runs.length; i += 1) {
        const run = runs[i];
        targetCtx.font = buildCanvasFontString(run);
        targetCtx.fillStyle = toCanvasPaint(targetCtx, run.fill, localBox);
        if (Math.abs(run.letterSpacing) > 1e-4) {
          drawTrackedText(
            targetCtx,
            run.text,
            curX,
            baselineY,
            run.letterSpacing,
            'left',
            mode
          );
        } else if (mode === 'stroke') {
          targetCtx.strokeText(run.text, curX, baselineY);
        } else {
          targetCtx.fillText(run.text, curX, baselineY);
        }
        curX +=
          targetCtx.measureText(run.text).width +
          Math.max(0, run.text.length - 1) * run.letterSpacing +
          (i < runs.length - 1 ? run.letterSpacing : 0);
      }
    };

    const renderFreePass = (mode: 'stroke' | 'fill') => {
      for (const line of layout.lines) {
        if (line.justified) {
          targetCtx.textAlign = 'left';
          for (const word of line.words) {
            if (hasTextSpans) {
              renderStyledRunLine(
                word.text,
                word.startOffset,
                word.x,
                line.baselineY,
                mode
              );
            } else if (tracking && Math.abs(tracking) > 1e-4) {
              drawTrackedText(targetCtx, word.text, word.x, line.baselineY, tracking, 'left', mode);
            } else if (mode === 'stroke') {
              targetCtx.strokeText(word.text, word.x, line.baselineY);
            } else {
              targetCtx.fillText(word.text, word.x, line.baselineY);
            }
          }
        } else if (hasTextSpans) {
          renderStyledRunLine(
            line.text,
            line.startOffset,
            line.x,
            line.baselineY,
            mode
          );
        } else {
          const alignMode: 'left' | 'center' | 'right' =
            hasBox || layer.align === 'justify' ? 'left' : layer.align;
          const xPos = hasBox || layer.align === 'justify' ? line.x : 0;
          targetCtx.textAlign = alignMode;
          if (tracking && Math.abs(tracking) > 1e-4) {
            drawTrackedText(targetCtx, line.text, xPos, line.baselineY, tracking, alignMode, mode);
          } else if (mode === 'stroke') {
            targetCtx.strokeText(line.text, xPos, line.baselineY);
          } else {
            targetCtx.fillText(line.text, xPos, line.baselineY);
          }
        }
      }
    };
    if (hasStroke) renderFreePass('stroke');
    renderFreePass('fill');
  };

  ctx.save();
  applyMatrix(ctx, getLayerMatrix(layer));
  ctx.globalAlpha = ctx.globalAlpha * layer.opacity;
  if (layer.blendMode && layer.blendMode !== 'normal') {
    ctx.globalCompositeOperation = toCanvasCompositeOp(layer.blendMode);
  }

  if (needsOffscreenEffectSurface(layer.effects)) {
    const surface = createLayerEffectSurface(localBox, layer.effects);
    if (surface) {
      drawText(surface.ctx);
      finishLayerEffectSurface(ctx, surface, layer.effects);
      ctx.restore();
      return;
    }
  }

  applyEffectsToContext(ctx, layer.effects);
  drawText(ctx);
  ctx.restore();
}

/** Посимвольный вывод с трекингом (`letterSpacing` в px). */
function drawTrackedText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  tracking: number,
  align: 'left' | 'center' | 'right',
  mode: 'fill' | 'stroke' = 'fill'
): void {
  const chars = Array.from(text);
  const widths = chars.map((ch) => ctx.measureText(ch).width);
  const total = widths.reduce((a, b) => a + b, 0) + Math.max(0, chars.length - 1) * tracking;
  let cursor = align === 'center' ? x - total / 2 : align === 'right' ? x - total : x;
  ctx.textAlign = 'left';
  chars.forEach((ch, i) => {
    if (mode === 'stroke') {
      ctx.strokeText(ch, cursor, y);
    } else {
      ctx.fillText(ch, cursor, y);
    }
    cursor += widths[i] + tracking;
  });
}

export function drawCroppedImage(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  layer: Layer & { type: 'image' }
): void {
  if (layer.crop && !isFullImageCrop(layer.crop)) {
    const crop = normalizeImageCrop(layer.crop);
    const natW = img.naturalWidth || img.width || layer.width;
    const natH = img.naturalHeight || img.height || layer.height;
    const sx = crop.x * natW;
    const sy = crop.y * natH;
    const sw = crop.width * natW;
    const sh = crop.height * natH;
    const rect = getImageLocalCropRect(layer);
    ctx.drawImage(img, sx, sy, sw, sh, rect.x, rect.y, rect.width, rect.height);
  } else {
    ctx.drawImage(img, -layer.width / 2, -layer.height / 2, layer.width, layer.height);
  }
}

export async function paintImageLayer(
  ctx: CanvasRenderingContext2D,
  layer: Layer & { type: 'image' }
): Promise<void> {
  const img = await resolveImageElement(layer.assetId);
  if (!img) return;
  ctx.save();
  applyMatrix(ctx, getLayerMatrix(layer));
  ctx.globalAlpha = ctx.globalAlpha * layer.opacity;
  if (layer.blendMode && layer.blendMode !== 'normal') {
    ctx.globalCompositeOperation = toCanvasCompositeOp(layer.blendMode);
  }
  if (needsOffscreenEffectSurface(layer.effects)) {
    const surface = createLayerEffectSurface(computeLayerLocalBBox(layer), layer.effects);
    if (surface) {
      drawCroppedImage(surface.ctx, img, layer);
      finishLayerEffectSurface(ctx, surface, layer.effects);
      ctx.restore();
      return;
    }
  }
  applyEffectsToContext(ctx, layer.effects);
  drawCroppedImage(ctx, img, layer);
  ctx.restore();
}

async function resolveImageElement(assetId: string): Promise<HTMLImageElement | null> {
  return getAssetImageElement(assetId) ?? null;
}

export async function paintLayerList(
  ctx: CanvasRenderingContext2D,
  layers: Layer[],
  paintLayer?: (ctx: CanvasRenderingContext2D, layer: Layer, sceneLayers?: Layer[]) => Promise<void> | void,
  sceneLayers: Layer[] = layers
): Promise<void> {
  const renderFn = paintLayer ?? defaultPaintLayer;
  const byId = new Map(layers.map((l) => [l.id, l] as const));
  const maskIds = new Set<string>();
  for (const l of layers) {
    if (l.type === 'path' && l.isClipMask) maskIds.add(l.id);
    if (l.clipMaskId && byId.get(l.clipMaskId)?.type === 'path') maskIds.add(l.clipMaskId);
  }

  let activeMask: PathLayer | null = null;
  const closeClip = () => {
    if (activeMask) ctx.restore();
    activeMask = null;
  };

  for (const layer of layers) {
    if (maskIds.has(layer.id) || !layer.visible) continue;

    const mask = layer.clipMaskId ? byId.get(layer.clipMaskId) : undefined;
    if (mask && mask.type === 'path' && mask !== activeMask) {
      closeClip();
      ctx.save();
      ctx.save();
      applyMatrix(ctx, getLayerMatrix(mask));
      buildPath(ctx, mask.subpaths);
      ctx.restore();
      ctx.clip(mask.fillRule === 'evenodd' ? 'evenodd' : 'nonzero');
      activeMask = mask;
    } else if (!mask || mask.type !== 'path') {
      closeClip();
    }
    await renderFn(ctx, layer, sceneLayers);
  }
  closeClip();
}

export async function paintGroupLayer(
  ctx: CanvasRenderingContext2D,
  group: GroupLayer,
  paintLayer?: (ctx: CanvasRenderingContext2D, layer: Layer, sceneLayers?: Layer[]) => Promise<void> | void,
  sceneLayers?: Layer[]
): Promise<void> {
  if (!group.visible || group.children.length === 0) return;
  ctx.save();
  applyMatrix(ctx, getLayerMatrix(group));
  ctx.globalAlpha = ctx.globalAlpha * group.opacity;
  if (group.blendMode && group.blendMode !== 'normal') {
    ctx.globalCompositeOperation = toCanvasCompositeOp(group.blendMode);
  }
  if (needsOffscreenEffectSurface(group.effects)) {
    const surface = createLayerEffectSurface(computeLayerLocalBBox(group), group.effects);
    if (surface) {
      await paintLayerList(surface.ctx, group.children, paintLayer, sceneLayers ?? group.children);
      finishLayerEffectSurface(ctx, surface, group.effects);
      ctx.restore();
      return;
    }
  }
  applyEffectsToContext(ctx, group.effects);
  await paintLayerList(ctx, group.children, paintLayer, sceneLayers ?? group.children);
  ctx.restore();
}

async function paintFrameLayer(
  ctx: CanvasRenderingContext2D,
  frame: FrameLayer | InstanceLayer,
  paintLayer: (
    ctx: CanvasRenderingContext2D,
    layer: Layer,
    sceneLayers?: Layer[]
  ) => Promise<void>,
  sceneLayers?: Layer[]
): Promise<void> {
  ctx.save();
  ctx.globalAlpha *= clamp(frame.opacity, 0, 1);
  if (frame.blendMode && frame.blendMode !== 'normal') {
    ctx.globalCompositeOperation = toCanvasCompositeOp(frame.blendMode);
  }
  applyMatrix(ctx, getLayerMatrix(frame));

  const subpaths = [
    buildRoundedRectSubPath(frame.width, frame.height, frame.cornerRadius ?? 0),
  ];
  const localBox = computeLayerLocalBBox(frame);

  const drawContent = async (targetCtx: CanvasRenderingContext2D) => {
    if (frame.fill) {
      buildPath(targetCtx, subpaths);
      const style = toCanvasPaint(targetCtx, frame.fill, localBox);
      if (style) {
        targetCtx.fillStyle = style;
        targetCtx.fill('nonzero');
      }
    }

    targetCtx.save();
    if (frame.clipContent ?? true) {
      buildPath(targetCtx, subpaths);
      targetCtx.clip('nonzero');
    }
    await paintLayerList(targetCtx, frame.children, paintLayer, sceneLayers ?? frame.children);
    targetCtx.restore();

    if (frame.stroke && frame.stroke.width > 0) {
      buildPath(targetCtx, subpaths);
      const strokeStyle = toCanvasPaint(targetCtx, frame.stroke.color, localBox);
      if (strokeStyle) {
        targetCtx.strokeStyle = strokeStyle;
        targetCtx.lineWidth = frame.stroke.width;
        targetCtx.lineCap = frame.stroke.lineCap ?? 'round';
        targetCtx.lineJoin = frame.stroke.lineJoin ?? 'round';
        const dash = sanitizeDashArray(frame.stroke.dashArray);
        targetCtx.setLineDash(dash ?? []);
        targetCtx.lineDashOffset = frame.stroke.dashOffset ?? 0;
        targetCtx.stroke();
      }
    }
  };

  if (needsOffscreenEffectSurface(frame.effects)) {
    const surface = createLayerEffectSurface(localBox, frame.effects);
    if (surface) {
      await drawContent(surface.ctx);
      finishLayerEffectSurface(ctx, surface, frame.effects);
      ctx.restore();
      return;
    }
  }

  applyEffectsToContext(ctx, frame.effects);
  await drawContent(ctx);
  ctx.restore();
}

export async function defaultPaintLayer(
  ctx: CanvasRenderingContext2D,
  layer: Layer,
  sceneLayers?: Layer[]
): Promise<void> {
  if (layer.type === 'path') paintPathLayer(ctx, layer);
  else if (layer.type === 'text') paintTextLayer(ctx, layer, sceneLayers);
  else if (layer.type === 'group') {
    await paintGroupLayer(ctx, layer, defaultPaintLayer, sceneLayers);
  } else if (layer.type === 'frame' || layer.type === 'instance') {
    await paintFrameLayer(ctx, layer, defaultPaintLayer, sceneLayers);
  } else {
    await paintImageLayer(ctx, layer);
  }
}

function paintLayerListSync(
  ctx: CanvasRenderingContext2D,
  layers: Layer[],
  sceneLayers: Layer[] = layers
): void {
  const byId = new Map(layers.map((l) => [l.id, l] as const));
  const maskIds = new Set<string>();
  for (const l of layers) {
    if (l.type === 'path' && l.isClipMask) maskIds.add(l.id);
    if (l.clipMaskId && byId.get(l.clipMaskId)?.type === 'path') maskIds.add(l.clipMaskId);
  }
  let activeMask: PathLayer | null = null;
  const closeClip = () => {
    if (activeMask) ctx.restore();
    activeMask = null;
  };
  for (const child of layers) {
    if (maskIds.has(child.id) || !child.visible) continue;
    const mask = child.clipMaskId ? byId.get(child.clipMaskId) : undefined;
    if (mask && mask.type === 'path' && mask !== activeMask) {
      closeClip();
      ctx.save();
      ctx.save();
      applyMatrix(ctx, getLayerMatrix(mask));
      buildPath(ctx, mask.subpaths);
      ctx.restore();
      ctx.clip(mask.fillRule === 'evenodd' ? 'evenodd' : 'nonzero');
      activeMask = mask;
    } else if (!mask || mask.type !== 'path') {
      closeClip();
    }
    if (child.type === 'path') paintPathLayer(ctx, child);
    else if (child.type === 'text') paintTextLayer(ctx, child, sceneLayers);
    else if (child.type === 'group') paintGroupSync(ctx, child, sceneLayers);
    else if (child.type === 'frame' || child.type === 'instance') {
      paintFrameSync(ctx, child, sceneLayers);
    } else if (child.type === 'image') {
      const img = getAssetImageElement(child.assetId);
      if (img) {
        ctx.save();
        applyMatrix(ctx, getLayerMatrix(child));
        ctx.globalAlpha = ctx.globalAlpha * child.opacity;
        if (child.blendMode && child.blendMode !== 'normal') {
          ctx.globalCompositeOperation = toCanvasCompositeOp(child.blendMode);
        }
        if (needsOffscreenEffectSurface(child.effects)) {
          const surface = createLayerEffectSurface(computeLayerLocalBBox(child), child.effects);
          if (surface) {
            drawCroppedImage(surface.ctx, img, child);
            finishLayerEffectSurface(ctx, surface, child.effects);
            ctx.restore();
            continue;
          }
        }
        applyEffectsToContext(ctx, child.effects);
        drawCroppedImage(ctx, img, child);
        ctx.restore();
      }
    }
  }
  closeClip();
}

function paintGroupChildrenSync(
  ctx: CanvasRenderingContext2D,
  group: GroupLayer,
  sceneLayers?: Layer[]
): void {
  paintLayerListSync(ctx, group.children, sceneLayers ?? group.children);
}

export function paintFrameSync(
  ctx: CanvasRenderingContext2D,
  frame: FrameLayer | InstanceLayer,
  sceneLayers?: Layer[]
): void {
  ctx.save();
  ctx.globalAlpha *= clamp(frame.opacity, 0, 1);
  if (frame.blendMode && frame.blendMode !== 'normal') {
    ctx.globalCompositeOperation = toCanvasCompositeOp(frame.blendMode);
  }
  applyMatrix(ctx, getLayerMatrix(frame));

  const subpaths = [
    buildRoundedRectSubPath(frame.width, frame.height, frame.cornerRadius ?? 0),
  ];
  const localBox = computeLayerLocalBBox(frame);

  const drawContent = (targetCtx: CanvasRenderingContext2D) => {
    if (frame.fill) {
      buildPath(targetCtx, subpaths);
      const style = toCanvasPaint(targetCtx, frame.fill, localBox);
      if (style) {
        targetCtx.fillStyle = style;
        targetCtx.fill('nonzero');
      }
    }

    targetCtx.save();
    if (frame.clipContent ?? true) {
      buildPath(targetCtx, subpaths);
      targetCtx.clip('nonzero');
    }
    paintLayerListSync(targetCtx, frame.children, sceneLayers ?? frame.children);
    targetCtx.restore();

    if (frame.stroke && frame.stroke.width > 0) {
      buildPath(targetCtx, subpaths);
      const strokeStyle = toCanvasPaint(targetCtx, frame.stroke.color, localBox);
      if (strokeStyle) {
        targetCtx.strokeStyle = strokeStyle;
        targetCtx.lineWidth = frame.stroke.width;
        targetCtx.lineCap = frame.stroke.lineCap ?? 'round';
        targetCtx.lineJoin = frame.stroke.lineJoin ?? 'round';
        const dash = sanitizeDashArray(frame.stroke.dashArray);
        targetCtx.setLineDash(dash ?? []);
        targetCtx.lineDashOffset = frame.stroke.dashOffset ?? 0;
        targetCtx.stroke();
      }
    }
  };

  if (needsOffscreenEffectSurface(frame.effects)) {
    const surface = createLayerEffectSurface(localBox, frame.effects);
    if (surface) {
      drawContent(surface.ctx);
      finishLayerEffectSurface(ctx, surface, frame.effects);
      ctx.restore();
      return;
    }
  }

  applyEffectsToContext(ctx, frame.effects);
  drawContent(ctx);
  ctx.restore();
}

export function paintGroupSync(
  ctx: CanvasRenderingContext2D,
  group: GroupLayer,
  sceneLayers?: Layer[]
): void {
  if (!group.visible || group.children.length === 0) return;
  ctx.save();
  applyMatrix(ctx, getLayerMatrix(group));
  ctx.globalAlpha = ctx.globalAlpha * group.opacity;
  if (group.blendMode && group.blendMode !== 'normal') {
    ctx.globalCompositeOperation = toCanvasCompositeOp(group.blendMode);
  }
  if (needsOffscreenEffectSurface(group.effects)) {
    const surface = createLayerEffectSurface(computeLayerLocalBBox(group), group.effects);
    if (surface) {
      paintGroupChildrenSync(surface.ctx, group, sceneLayers ?? group.children);
      finishLayerEffectSurface(ctx, surface, group.effects);
      ctx.restore();
      return;
    }
  }
  applyEffectsToContext(ctx, group.effects);
  paintGroupChildrenSync(ctx, group, sceneLayers ?? group.children);
  ctx.restore();
}
