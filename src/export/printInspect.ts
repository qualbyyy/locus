import { flattenLayers } from '../core/layerTree';
import { isGradientPaint } from '../core/paint';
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
    } else if (layer.type === 'text') {
      textLayerCount += 1;
      if (isGradientPaint(layer.fill) || (layer.stroke && isGradientPaint(layer.stroke.color))) {
        hasGradients = true;
      }
    } else if (layer.type === 'path') {
      if (isGradientPaint(layer.fill) || (layer.stroke && isGradientPaint(layer.stroke.color))) {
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
