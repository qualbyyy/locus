import { mapLayerTree } from '../layerTree';
import { clonePaint, cloneStroke, resolveLayerFills, resolveLayerStrokes } from '../paint';
import { useEditorStore } from '../store';
import type { ColorStyle, Layer, Paint } from '../types';
import { commitScene, createLayerId } from './helpers';

export function createColorStyle(name: string, paint: Paint): ColorStyle {
  const cleanName = name.trim() || 'Стиль цвета';
  const style: ColorStyle = {
    id: createLayerId('cstyle'),
    name: cleanName,
    paint: clonePaint(paint),
  };

  commitScene((scene) => ({
    ...scene,
    colorStyles: [...(scene.colorStyles ?? []), style],
  }));

  return style;
}

function updateLayerBoundColorStyle(
  layer: Layer,
  styleId: string,
  nextPaint: Paint
): Layer {
  if (layer.type !== 'path' && layer.type !== 'frame' && layer.type !== 'text') {
    return layer;
  }

  let changed = false;
  let nextFills = layer.fills;
  let nextFill = layer.fill;

  if (layer.fills && layer.fills.some((f) => f.colorStyleId === styleId)) {
    changed = true;
    nextFills = layer.fills.map((f) =>
      f.colorStyleId === styleId ? { ...f, paint: clonePaint(nextPaint) } : f
    );
    const firstVisible = nextFills.find((f) => f.visible);
    if (firstVisible) {
      nextFill = clonePaint(firstVisible.paint);
    }
  }

  let nextStrokes = layer.strokes;
  let nextStroke = layer.stroke;
  if (layer.strokes && layer.strokes.some((s) => s.colorStyleId === styleId)) {
    changed = true;
    nextStrokes = layer.strokes.map((s) =>
      s.colorStyleId === styleId
        ? { ...s, stroke: { ...cloneStroke(s.stroke)!, color: clonePaint(nextPaint) } }
        : s
    );
    const firstVisible = nextStrokes.find((s) => s.visible);
    if (firstVisible) {
      nextStroke = cloneStroke(firstVisible.stroke);
    }
  }

  if (!changed) return layer;
  if (layer.type === 'text') {
    return {
      ...layer,
      fill: nextFill ?? layer.fill,
      fills: nextFills,
      stroke: nextStroke,
      strokes: nextStrokes,
    };
  }
  return {
    ...layer,
    fill: nextFill,
    fills: nextFills,
    stroke: nextStroke ?? null,
    strokes: nextStrokes,
  };
}

export function updateColorStyle(
  styleId: string,
  patch: { name?: string; paint?: Paint }
): boolean {
  const existing = useEditorStore
    .getState()
    .scene.colorStyles?.find((s) => s.id === styleId);
  if (!existing) return false;

  const nextName =
    patch.name !== undefined ? patch.name.trim() || existing.name : existing.name;
  const nextPaint = patch.paint !== undefined ? clonePaint(patch.paint) : existing.paint;

  commitScene((scene) => {
    const styles = scene.colorStyles ?? [];
    const nextStyles = styles.map((s) =>
      s.id === styleId ? { ...s, name: nextName, paint: nextPaint } : s
    );
    const nextLayers =
      patch.paint !== undefined
        ? mapLayerTree(scene.layers, (layer) =>
            updateLayerBoundColorStyle(layer, styleId, nextPaint)
          )
        : scene.layers;
    return {
      ...scene,
      colorStyles: nextStyles,
      layers: nextLayers,
    };
  });

  return true;
}

export function deleteColorStyle(styleId: string): boolean {
  const existing = useEditorStore
    .getState()
    .scene.colorStyles?.find((s) => s.id === styleId);
  if (!existing) return false;

  commitScene((scene) => {
    const nextStyles = (scene.colorStyles ?? []).filter((s) => s.id !== styleId);
    const nextLayers = mapLayerTree(scene.layers, (layer) => {
      if (layer.type !== 'path' && layer.type !== 'frame' && layer.type !== 'text') {
        return layer;
      }
      const hasFillRef = layer.fills?.some((f) => f.colorStyleId === styleId);
      const hasStrokeRef = layer.strokes?.some((s) => s.colorStyleId === styleId);
      if (!hasFillRef && !hasStrokeRef) return layer;
      return {
        ...layer,
        ...(hasFillRef
          ? {
              fills: layer.fills!.map((f) =>
                f.colorStyleId === styleId ? { ...f, colorStyleId: undefined } : f
              ),
            }
          : {}),
        ...(hasStrokeRef
          ? {
              strokes: layer.strokes!.map((s) =>
                s.colorStyleId === styleId ? { ...s, colorStyleId: undefined } : s
              ),
            }
          : {}),
      };
    });
    return {
      ...scene,
      colorStyles: nextStyles.length > 0 ? nextStyles : undefined,
      layers: nextLayers,
    };
  });

  return true;
}

export function applyColorStyleToLayers(
  layerIds: string[],
  styleId: string,
  target: 'fill' | 'stroke' = 'fill'
): number {
  const state = useEditorStore.getState();
  const style = state.scene.colorStyles?.find((s) => s.id === styleId);
  if (!style || layerIds.length === 0) return 0;

  const idSet = new Set(layerIds);
  let applied = 0;

  commitScene((scene) => ({
    ...scene,
    layers: mapLayerTree(scene.layers, (layer) => {
      if (!idSet.has(layer.id)) return layer;
      if (layer.type !== 'path' && layer.type !== 'frame' && layer.type !== 'text') {
        return layer;
      }
      applied += 1;

      if (target === 'fill') {
        const fills = resolveLayerFills(layer);
        const nextFills =
          fills.length > 0
            ? fills.map((f, idx) =>
                idx === 0
                  ? { ...f, paint: clonePaint(style.paint), visible: true, colorStyleId: style.id }
                  : f
              )
            : [
                {
                  id: createLayerId('fill'),
                  paint: clonePaint(style.paint),
                  visible: true,
                  opacity: 1,
                  colorStyleId: style.id,
                },
              ];
        return {
          ...layer,
          fill: clonePaint(style.paint),
          fills: nextFills,
        };
      }

      const strokes = resolveLayerStrokes(layer);
      const nextStrokes =
        strokes.length > 0
          ? strokes.map((s, idx) =>
              idx === 0
                ? {
                    ...s,
                    visible: true,
                    colorStyleId: style.id,
                    stroke: {
                      ...cloneStroke(s.stroke)!,
                      color: clonePaint(style.paint),
                    },
                  }
                : s
            )
          : [
              {
                id: createLayerId('stroke'),
                visible: true,
                opacity: 1,
                colorStyleId: style.id,
                stroke: {
                  color: clonePaint(style.paint),
                  width: 2,
                  lineCap: 'round' as const,
                  lineJoin: 'round' as const,
                },
              },
            ];
      return {
        ...layer,
        stroke: cloneStroke(nextStrokes[0].stroke),
        strokes: nextStrokes,
      };
    }),
  }));

  return applied;
}

export function detachColorStyleFromLayers(
  layerIds: string[],
  target: 'fill' | 'stroke' = 'fill'
): void {
  if (layerIds.length === 0) return;
  const idSet = new Set(layerIds);
  commitScene((scene) => ({
    ...scene,
    layers: mapLayerTree(scene.layers, (layer) => {
      if (!idSet.has(layer.id)) return layer;
      if (layer.type !== 'path' && layer.type !== 'frame' && layer.type !== 'text') {
        return layer;
      }
      if (target === 'fill' && layer.fills) {
        return {
          ...layer,
          fills: layer.fills.map((f) =>
            f.colorStyleId ? { ...f, colorStyleId: undefined } : f
          ),
        };
      }
      if (target === 'stroke' && layer.strokes) {
        return {
          ...layer,
          strokes: layer.strokes.map((s) =>
            s.colorStyleId ? { ...s, colorStyleId: undefined } : s
          ),
        };
      }
      return layer;
    }),
  }));
}
