import type { Layer, PathLayer } from '../core/types';
import { clonePaint, cloneStroke } from '../core/paint';
import { convertTextLayerToOutlines, groupOutlinePaints } from '../engine/textOutlines';
import { resolveHostPathLayer } from '../engine/textOnPath';

export async function outlineLayerTree(
  layers: Layer[],
  rootLayers: Layer[],
  mode: 'svg' | 'pdf' | 'all'
): Promise<Layer[]> {
  const result: Layer[] = [];
  for (const layer of layers) {
    if (layer.type === 'group' || layer.type === 'frame' || layer.type === 'instance') {
      result.push({
        ...layer,
        children: await outlineLayerTree(layer.children, rootLayers, mode),
      });
    } else if (layer.type === 'text') {
      if (!layer.visible) {
        result.push(layer);
        continue;
      }
      const hostPath = resolveHostPathLayer(rootLayers, layer.pathId);
      const rich = layer.spans?.length || layer.underline;
      const needsPaths = mode === 'all' || (!hostPath && (
        layer.fontAxes || layer.spans?.some(span => typeof span.fill === 'object' && span.fill !== null) ||
        (mode === 'pdf' && rich)
      ));
      if (!needsPaths) {
        result.push(layer);
        continue;
      }
      const outline = await convertTextLayerToOutlines(layer, hostPath, rootLayers);
      const outlinedLayer: PathLayer = {
        id: layer.id,
        name: layer.name,
        type: 'path',
        visible: layer.visible,
        locked: layer.locked,
        x: outline ? outline.x : 0,
        y: outline ? outline.y : 0,
        rotation: 0,
        scaleX: 1,
        scaleY: 1,
        opacity: layer.opacity,
        ...(layer.blendMode ? { blendMode: layer.blendMode } : {}),
        subpaths: outline ? outline.subpaths : [],
        fillRule: outline ? outline.fillRule : 'evenodd',
        fill: outline ? clonePaint(layer.fill) : null,
        stroke: outline ? cloneStroke(layer.stroke ?? null) : null,
        ...(layer.clipMaskId ? { clipMaskId: layer.clipMaskId } : {}),
        ...(layer.effects ? { effects: layer.effects } : {}),
      };
      result.push(outline
        ? groupOutlinePaints(outlinedLayer, outline, i => `${layer.id}-run-${i}`)
        : outlinedLayer);
    } else {
      result.push(layer);
    }
  }
  return result;
}

