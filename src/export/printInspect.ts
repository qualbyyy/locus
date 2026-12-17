import { flattenLayers } from '../core/layerTree';
import { isGradientPaint, resolveLayerFills, resolveLayerStrokes } from '../core/paint';
import type { Scene } from '../core/types';

export type PdfColorSpace = 'rgb' | 'cmyk';

export interface PrintExportInspection {
  hasRasterImages: boolean;
  hasGradients: boolean;
  textLayerCount: number;
  bleedMm: number;
  colorMode: PdfColorSpace;
}

export function inspectSceneForPrintExport(scene: Scene): PrintExportInspection {
  let hasRasterImages = false;
  let hasGradients = false;
  let textLayerCount = 0;

  for (const layer of flattenLayers(scene.layers)) {
    if (!layer.visible) continue;
    if (layer.type === 'image') {
      hasRasterImages = true;
    } else if (layer.type === 'text' || layer.type === 'path' || layer.type === 'frame' || layer.type === 'instance') {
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

  return {
    hasRasterImages,
    hasGradients,
    textLayerCount,
    bleedMm: Math.max(0, scene.print?.bleedMm ?? 0),
    colorMode: scene.print?.colorMode ?? 'rgb',
  };
}
