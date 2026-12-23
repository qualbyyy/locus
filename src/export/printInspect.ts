import { flattenLayers } from '../core/layerTree';
import { isGradientPaint, resolveLayerFills, resolveLayerStrokes } from '../core/paint';
import type { Scene } from '../core/types';
import { hasRasterEffects } from '../engine/effects';

export type PdfColorSpace = 'rgb' | 'cmyk';

export interface PrintExportInspection {
  hasRasterImages: boolean;
  hasGradients: boolean;
  textLayerCount: number;
  bleedMm: number;
  colorMode: PdfColorSpace;
  rasterEffectLayers: string[];
  blendFlattenedLayers: string[];
  targetDpi: number;
  estimatedMemoryMb: number;
  colorProfileLabel: string;
  warnings: string[];
  blockingErrors: string[];
}

export function inspectSceneForPrintExport(
  scene: Scene,
  overrideColorSpace?: PdfColorSpace
): PrintExportInspection {
  let hasRasterImages = false;
  let hasGradients = false;
  let textLayerCount = 0;
  const rasterEffectLayers: string[] = [];
  const blendFlattenedLayers: string[] = [];

  for (const layer of flattenLayers(scene.layers)) {
    if (!layer.visible) continue;
    if (hasRasterEffects(layer.effects)) {
      rasterEffectLayers.push(layer.name);
    }
    if (layer.blendMode && layer.blendMode !== 'normal') {
      blendFlattenedLayers.push(layer.name);
    }
    if (layer.type === 'image') {
      hasRasterImages = true;
    } else if (
      layer.type === 'text' ||
      layer.type === 'path' ||
      layer.type === 'frame' ||
      layer.type === 'instance'
    ) {
      if (layer.type === 'text') {
        textLayerCount += 1;
      }
      const fills = resolveLayerFills(layer);
      const strokes = resolveLayerStrokes(layer);
      if (
        fills.some((f) => f.visible && isGradientPaint(f.paint)) ||
        strokes.some((s) => s.visible && isGradientPaint(s.stroke.color))
      ) {
        hasGradients = true;
      }
    }
  }

  const colorMode: PdfColorSpace = overrideColorSpace ?? scene.print?.colorMode ?? 'rgb';
  const targetDpi = 300;
  const ptPerPx = scene.dpi > 0 ? 72 / scene.dpi : 1;
  const printPxW = Math.ceil((scene.width * ptPerPx * targetDpi) / 72);
  const printPxH = Math.ceil((scene.height * ptPerPx * targetDpi) / 72);
  const perEffectBytes =
    printPxW * printPxH * (colorMode === 'cmyk' ? 5 : 4) * 0.25;
  const estimatedMemoryMb = Math.max(
    1,
    Math.ceil((rasterEffectLayers.length * perEffectBytes + 4 * 1024 * 1024) / (1024 * 1024))
  );

  const warnings: string[] = [];
  const blockingErrors: string[] = [];

  if (rasterEffectLayers.length > 0) {
    warnings.push(
      `Растровые эффекты (${rasterEffectLayers.length}) будут растеризованы в ${targetDpi} DPI (${
        colorMode === 'cmyk' ? 'DeviceCMYK без ICC' : 'DeviceRGB'
      }).`
    );
  }
  if (colorMode === 'cmyk' && hasRasterImages) {
    warnings.push(
      'Растровые изображения при экспорте в DeviceCMYK без ICC сохраняют исходное разрешение.'
    );
  }

  return {
    hasRasterImages,
    hasGradients,
    textLayerCount,
    bleedMm: Math.max(0, scene.print?.bleedMm ?? 0),
    colorMode,
    rasterEffectLayers,
    blendFlattenedLayers,
    targetDpi,
    estimatedMemoryMb,
    colorProfileLabel: colorMode === 'cmyk' ? 'DeviceCMYK без ICC' : 'DeviceRGB',
    warnings,
    blockingErrors,
  };
}
