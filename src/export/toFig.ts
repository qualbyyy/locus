import { prepareExportText } from '../engine/textFaces';
import { layoutTextLayer, needsFlattenedText } from '../engine/textLayout';
import JSZip from 'jszip';
import { getActiveArtboard, getSceneArtboards } from '../core/artboards';
import { getAsset } from '../core/assets';
import {
  IDENTITY_MATRIX,
  clamp,
  computeLayerBBoxWithMatrix,
  computeLayerLocalBBox,
  degToRad,
} from '../core/math';
import {
  isGradientPaint,
  normalizeGradientStops,
  resolveLayerFills,
  resolveLayerStrokes,
} from '../core/paint';
import { collectUsedAssetIds } from './projectFile';
import {
  canvasToBytes,
  isCanvas2dSupported,
  zeroCanvas,
} from './raster/canvasPool';
import { rasterizeComposite, rasterizeLayerLocalWithEffects } from './rasterize';
import { parseColorToRgba } from './pathData';
import {
  ByteWriter,
  FIG_KIWI_SCHEMA,
  deflateRawChunk,
  encodeKiwiMessage,
  encodeKiwiSchema,
} from './figKiwi';
import {
  LOCUS_ROUNDTRIP_FILENAME,
  serializeRoundTripBytes,
} from './roundTrip';
import type {
  BlendMode,
  Layer,
  LayerEffects,
  Paint,
  Scene,
} from '../core/types';

export interface FigExportOptions {
  artboardId?: string | 'all';
  includeThumbnail?: boolean;
  embedLocusProject?: boolean;
}

const BLEND_MODE_TO_FIG: Partial<Record<BlendMode, string>> = {
  normal: 'NORMAL',
  darken: 'DARKEN',
  multiply: 'MULTIPLY',
  'color-burn': 'COLOR_BURN',
  lighten: 'LIGHTEN',
  screen: 'SCREEN',
  'color-dodge': 'COLOR_DODGE',
  overlay: 'OVERLAY',
  'soft-light': 'SOFT_LIGHT',
  'hard-light': 'HARD_LIGHT',
  difference: 'DIFFERENCE',
  exclusion: 'EXCLUSION',
  hue: 'HUE',
  saturation: 'SATURATION',
  color: 'COLOR',
  luminosity: 'LUMINOSITY',
};

function colorToFigRgba(color: string, opacityOverride?: number): {
  r: number;
  g: number;
  b: number;
  a: number;
} {
  const rgba = parseColorToRgba(color);
  if (!rgba) {
    return { r: 0, g: 0, b: 0, a: opacityOverride ?? 1 };
  }
  return {
    r: clamp(rgba[0] / 255, 0, 1),
    g: clamp(rgba[1] / 255, 0, 1),
    b: clamp(rgba[2] / 255, 0, 1),
    a: clamp(opacityOverride ?? rgba[3], 0, 1),
  };
}

function paintToFigPaints(paint: Paint | null | undefined): Record<string, unknown>[] {
  if (!paint) return [];
  if (typeof paint === 'string') {
    const trimmed = paint.trim().toLowerCase();
    if (!trimmed || trimmed === 'none' || trimmed === 'transparent') return [];
    const c = colorToFigRgba(paint);
    return [
      {
        type: 'SOLID',
        color: c,
        opacity: c.a,
        visible: true,
        blendMode: 'NORMAL',
      },
    ];
  }

  if (isGradientPaint(paint)) {
    const stops = normalizeGradientStops(paint.stops).map((s) => ({
      color: colorToFigRgba(s.color, s.opacity),
      position: clamp(s.offset, 0, 1),
    }));
    const rad = Math.atan2(
      paint.end.y - paint.start.y,
      paint.end.x - paint.start.x
    );
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    return [
      {
        type: paint.kind === 'radial' ? 'GRADIENT_RADIAL' : 'GRADIENT_LINEAR',
        opacity: 1,
        visible: true,
        blendMode: 'NORMAL',
        stops,
        transform: {
          m00: cos,
          m01: -sin,
          m02: 0.5 - 0.5 * cos + 0.5 * sin,
          m10: sin,
          m11: cos,
          m12: 0.5 - 0.5 * sin - 0.5 * cos,
        },
      },
    ];
  }

  return [];
}

function effectsToFigEffects(effects?: LayerEffects): Record<string, unknown>[] {
  if (!effects) return [];
  const out: Record<string, unknown>[] = [];
  if (effects.dropShadow) {
    out.push({
      type: 'DROP_SHADOW',
      color: colorToFigRgba(effects.dropShadow.color, effects.dropShadow.opacity),
      offset: { x: effects.dropShadow.offsetX, y: effects.dropShadow.offsetY },
      radius: Math.max(0, effects.dropShadow.blur),
      visible: true,
      spread: 0,
    });
  }
  if (effects.innerShadow) {
    out.push({
      type: 'INNER_SHADOW',
      color: colorToFigRgba(effects.innerShadow.color, effects.innerShadow.opacity),
      offset: { x: effects.innerShadow.offsetX, y: effects.innerShadow.offsetY },
      radius: Math.max(0, effects.innerShadow.blur),
      visible: true,
      spread: 0,
    });
  }
  if (effects.blur !== undefined && effects.blur > 0.1) {
    out.push({
      type: 'FOREGROUND_BLUR',
      radius: effects.blur,
      visible: true,
    });
  }
  return out;
}

function computeAssetHashBytes(assetId: string): {
  bytes: Uint8Array;
  hex: string;
} {
  // Детерминированный 20-байтный ключ (формат SHA-1 в Figma)
  const out = new Uint8Array(20);
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < assetId.length; i += 1) {
    const c = assetId.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ (c + i), 0x85ebca6b) >>> 0;
  }
  for (let i = 0; i < 20; i += 1) {
    h1 = Math.imul(h1 ^ (i + 1), 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ (h1 >>> 8), 0x27d4eb2d) >>> 0;
    out[i] = ((h1 ^ h2) >>> (i % 24)) & 0xff;
  }
  const hex = Array.from(out)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  return { bytes: out, hex };
}

function makePositionKey(index: number): string {
  return `!${index.toString(36).padStart(4, '0')}`;
}

function mapLayerToFigNodes(
  layer: Layer,
  parentGuid: { sessionID: number; localID: number },
  orderIndex: number,
  offsetX: number,
  offsetY: number,
  nextLocalId: () => number,
  nodeChanges: Record<string, unknown>[],
  assetHashMap: Map<string, { bytes: Uint8Array; hex: string }>,
  sceneLayers: Layer[]
): void {
  const guid = { sessionID: 1, localID: nextLocalId() };
  const parentIndex = { guid: parentGuid, position: makePositionKey(orderIndex) };
  const rad = degToRad(layer.rotation);
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);

  const localBox = computeLayerLocalBBox(layer, sceneLayers);
  const w = Math.max(1, localBox.width);
  const h = Math.max(1, localBox.height);

  // В Locus layer.x/y — центр объекта, в Figma transform.m02/m12 — левый верхний угол (относительно родителя)
  const tx = offsetX + layer.x + localBox.x;
  const ty = offsetY + layer.y + localBox.y;

  const base: Record<string, unknown> = {
    guid,
    parentIndex,
    name: layer.name,
    visible: layer.visible,
    locked: layer.locked,
    opacity: clamp(layer.opacity, 0, 1),
    blendMode: BLEND_MODE_TO_FIG[layer.blendMode ?? 'normal'] ?? 'NORMAL',
    size: { x: w, y: h },
    transform: {
      m00: cos * layer.scaleX,
      m01: -sin * layer.scaleY,
      m02: tx,
      m10: sin * layer.scaleX,
      m11: cos * layer.scaleY,
      m12: ty,
    },
  };

  const fx = effectsToFigEffects(layer.effects);
  if (fx.length > 0) base.effects = fx;

  if (layer.type === 'text') {
    const isBold = layer.fontWeight >= 600;
    const isItalic = layer.fontStyle === 'italic';
    const style = isBold && isItalic
      ? 'Bold Italic'
      : isBold
        ? 'Bold'
        : isItalic
          ? 'Italic'
          : 'Regular';
    const alignMap = {
      left: 'LEFT',
      center: 'CENTER',
      right: 'RIGHT',
      justify: 'JUSTIFIED',
    } as const;

    nodeChanges.push({
      ...base,
      type: 'TEXT',
      transform: {
        m00: cos * layer.scaleX,
        m01: -sin * layer.scaleY,
        m02: offsetX + layer.x,
        m10: sin * layer.scaleX,
        m11: cos * layer.scaleY,
        m12: offsetY + layer.y,
      },
      fillPaints: paintToFigPaints(layer.fill),
      ...(layer.stroke
        ? {
            strokePaints: paintToFigPaints(layer.stroke.color),
            strokeWeight: layer.stroke.width,
          }
        : {}),
      textData: { characters: layer.pathId ? layer.content :
        layoutTextLayer(layer).lines.map(line => line.text).join('\n') },
      fontSize: layer.fontSize,
      fontName: { family: layer.fontFamily, style, postscript: '' },
      textAlignHorizontal: alignMap[layer.align] ?? 'LEFT',
    });
    return;
  }

  if (layer.type === 'image') {
    let hashInfo = assetHashMap.get(layer.assetId);
    if (!hashInfo) {
      hashInfo = computeAssetHashBytes(layer.assetId);
      assetHashMap.set(layer.assetId, hashInfo);
    }
    nodeChanges.push({
      ...base,
      type: 'RECTANGLE',
      fillPaints: [
        {
          type: 'IMAGE',
          opacity: 1,
          visible: true,
          blendMode: 'NORMAL',
          image: { hash: hashInfo.bytes, name: layer.name },
        },
      ],
    });
    return;
  }

  if (layer.type === 'frame' || layer.type === 'instance') {
    const cr = layer.cornerRadius;
    const radiusFields =
      typeof cr === 'number'
        ? cr > 0
          ? { cornerRadius: cr }
          : {}
        : Array.isArray(cr)
          ? {
              rectangleTopLeftCornerRadius: cr[0],
              rectangleTopRightCornerRadius: cr[1],
              rectangleBottomRightCornerRadius: cr[2],
              rectangleBottomLeftCornerRadius: cr[3],
            }
          : {};
    const stackFields =
      layer.type === 'frame' && layer.autoLayout?.enabled
        ? {
            stackMode:
              layer.autoLayout.direction === 'horizontal' ? 'HORIZONTAL' : 'VERTICAL',
            stackSpacing: layer.autoLayout.gap,
            stackHorizontalPadding: layer.autoLayout.paddingLeft,
            stackVerticalPadding: layer.autoLayout.paddingTop,
            stackPaddingRight: layer.autoLayout.paddingRight,
            stackPaddingBottom: layer.autoLayout.paddingBottom,
          }
        : {};

    nodeChanges.push({
      ...base,
      type:
        layer.type === 'instance'
          ? 'INSTANCE'
          : layer.isComponent
            ? 'COMPONENT'
            : 'FRAME',
      fillPaints: paintToFigPaints(layer.fill),
      ...(layer.stroke
        ? {
            strokePaints: paintToFigPaints(layer.stroke.color),
            strokeWeight: layer.stroke.width,
          }
        : {}),
      frameMaskDisabled: layer.clipContent === false,
      ...radiusFields,
      ...stackFields,
    });

    layer.children.forEach((child, idx) => {
      mapLayerToFigNodes(
        child,
        guid,
        idx,
        w / 2,
        h / 2,
        nextLocalId,
        nodeChanges,
        assetHashMap,
        sceneLayers
      );
    });
    return;
  }

  if (layer.type === 'group') {
    nodeChanges.push({
      ...base,
      type: 'GROUP',
      transform: {
        m00: cos * layer.scaleX,
        m01: -sin * layer.scaleY,
        m02: offsetX + layer.x,
        m10: sin * layer.scaleX,
        m11: cos * layer.scaleY,
        m12: offsetY + layer.y,
      },
    });
    layer.children.forEach((child, idx) => {
      mapLayerToFigNodes(
        child,
        guid,
        idx,
        0,
        0,
        nextLocalId,
        nodeChanges,
        assetHashMap,
        sceneLayers
      );
    });
    return;
  }

  // PathLayer -> RECTANGLE / VECTOR
  const resolvedFills = resolveLayerFills(layer).filter((f) => f.visible);
  const resolvedStrokes = resolveLayerStrokes(layer).filter((s) => s.visible && s.stroke.width > 0);
  const fillPaints = resolvedFills.flatMap((entry) =>
    paintToFigPaints(entry.paint).map((p) => ({
      ...p,
      opacity: clamp((typeof p.opacity === 'number' ? p.opacity : 1) * entry.opacity, 0, 1),
    }))
  );
  const strokePaints = resolvedStrokes.flatMap((entry) =>
    paintToFigPaints(entry.stroke.color).map((p) => ({
      ...p,
      opacity: clamp((typeof p.opacity === 'number' ? p.opacity : 1) * entry.opacity, 0, 1),
    }))
  );
  const primaryStroke = resolvedStrokes[0]?.stroke;
  nodeChanges.push({
    ...base,
    type: 'RECTANGLE',
    fillPaints,
    ...(primaryStroke
      ? {
          strokePaints,
          strokeWeight: primaryStroke.width,
        }
      : {}),
  });
}

export async function sceneToFigBytes(
  scene: Scene,
  options: FigExportOptions = {}
): Promise<Uint8Array> {
  await prepareExportText(scene.layers);
  const flattened = new Map<string, Uint8Array>();
  async function flattenText(layers: Layer[]): Promise<Layer[]> {
    const result: Layer[] = [];
    for (const layer of layers) {
      if ('children' in layer) {
        result.push({ ...layer, children: await flattenText(layer.children) });
        continue;
      }
      if (layer.type !== 'text' || !needsFlattenedText(layer) || !isCanvas2dSupported()) {
        result.push(layer);
        continue;
      }
      const raster = rasterizeLayerLocalWithEffects(layer, 8192, scene.layers);
      if (!raster) {
        result.push(layer);
        continue;
      }
      try {
        const assetId = `text-${layer.id}`;
        flattened.set(assetId, await canvasToBytes(raster.canvas, 'png'));
        const rad = degToRad(layer.rotation);
        const left = raster.centerX - raster.canvas.width / (2 * raster.scale);
        const top = raster.centerY - raster.canvas.height / (2 * raster.scale);
        const width = raster.canvas.width / raster.scale;
        const height = raster.canvas.height / raster.scale;
        result.push({ ...layer, type: 'image', assetId, effects: undefined, width, height,
          x: layer.x + left * layer.scaleX * Math.cos(rad) - top * layer.scaleY * Math.sin(rad) + width / 2,
          y: layer.y + left * layer.scaleX * Math.sin(rad) + top * layer.scaleY * Math.cos(rad) + height / 2 });
      } finally {
        zeroCanvas(raster.canvas);
      }
    }
    return result;
  }
  const renderLayers = await flattenText(scene.layers);
  const allArtboards = getSceneArtboards(scene);
  const artboards =
    options.artboardId && options.artboardId !== 'all'
      ? [getActiveArtboard(scene, options.artboardId)]
      : allArtboards;

  let localIdSeq = 1;
  const nextLocalId = () => {
    localIdSeq += 1;
    return localIdSeq;
  };

  const docGuid = { sessionID: 0, localID: 0 };
  const canvasGuid = { sessionID: 0, localID: 1 };
  const nodeChanges: Record<string, unknown>[] = [
    {
      guid: docGuid,
      type: 'DOCUMENT',
      name: scene.name,
      visible: true,
    },
    {
      guid: canvasGuid,
      parentIndex: { guid: docGuid, position: makePositionKey(0) },
      type: 'CANVAS',
      name: 'Страница 1',
      visible: true,
    },
  ];

  const assetHashMap = new Map<string, { bytes: Uint8Array; hex: string }>();

  artboards.forEach((ab, abIdx) => {
    const abGuid = { sessionID: 1, localID: nextLocalId() };
    nodeChanges.push({
      guid: abGuid,
      parentIndex: { guid: canvasGuid, position: makePositionKey(abIdx) },
      type: 'FRAME',
      name: ab.name,
      visible: true,
      opacity: 1,
      size: { x: ab.width, y: ab.height },
      transform: { m00: 1, m01: 0, m02: ab.x, m10: 0, m11: 1, m12: ab.y },
      fillPaints: paintToFigPaints(ab.background || '#ffffff'),
      frameMaskDisabled: false,
    });

    // Распределяем слои сцены, пересекающие этот артборд (или все, если артборд 1)
    const abLayers =
      artboards.length === 1
        ? renderLayers
        : renderLayers.filter((layer) => {
            const box = computeLayerBBoxWithMatrix(layer, IDENTITY_MATRIX, scene.layers);
            const pad = 10;
            return (
              box.x + box.width >= ab.x - pad &&
              box.x <= ab.x + ab.width + pad &&
              box.y + box.height >= ab.y - pad &&
              box.y <= ab.y + ab.height + pad
            );
          });

    abLayers.forEach((layer, idx) => {
      mapLayerToFigNodes(
        layer,
        abGuid,
        idx,
        -ab.x,
        -ab.y,
        nextLocalId,
        nodeChanges,
        assetHashMap,
        scene.layers
      );
    });
  });

  const schemaRaw = encodeKiwiSchema(FIG_KIWI_SCHEMA);
  const dataRaw = encodeKiwiMessage(FIG_KIWI_SCHEMA, 'Message', { nodeChanges });
  const schemaChunk = await deflateRawChunk(schemaRaw);
  const dataChunk = await deflateRawChunk(dataRaw);

  const writer = new ByteWriter();
  writer.writeBytes(new TextEncoder().encode('fig-kiwi'));
  writer.writeUint32LE(15);
  writer.writeUint32LE(schemaChunk.byteLength);
  writer.writeBytes(schemaChunk);
  writer.writeUint32LE(dataChunk.byteLength);
  writer.writeBytes(dataChunk);
  const canvasFigBytes = writer.toUint8Array();

  const zip = new JSZip();
  zip.file('canvas.fig', canvasFigBytes);

  let thumbWidth = 400;
  let thumbHeight = Math.max(
    1,
    Math.round((400 * artboards[0].height) / Math.max(1, artboards[0].width))
  );
  if (options.includeThumbnail !== false && isCanvas2dSupported()) {
    try {
      const targetScale = Math.min(1, 400 / Math.max(artboards[0].width, artboards[0].height));
      const fullCanvas = await rasterizeComposite(scene, {
        scale: targetScale,
        artboardId: artboards[0].id,
      });
      thumbWidth = fullCanvas.width;
      thumbHeight = fullCanvas.height;
      const thumbBytes = await canvasToBytes(fullCanvas, 'png');
      zip.file('thumbnail.png', thumbBytes);
      zeroCanvas(fullCanvas);
    } catch {
      // ignore thumbnail failure
    }
  }

  zip.file(
    'meta.json',
    JSON.stringify({
      file_name: scene.name,
      exporter: 'Locus',
      exported_at: new Date().toISOString(),
      client_meta: {
        background_color: colorToFigRgba(artboards[0].background || '#ffffff'),
        thumbnail_size: { width: thumbWidth, height: thumbHeight },
      },
    })
  );

  for (const [assetId, bytes] of flattened) {
    const hash = assetHashMap.get(assetId);
    if (hash) zip.file(`images/${hash.hex}`, bytes);
  }
  const usedAssetIds = collectUsedAssetIds(scene);
  for (const assetId of usedAssetIds) {
    const entry = getAsset(assetId);
    if (!entry) continue;
    let hashInfo = assetHashMap.get(assetId);
    if (!hashInfo) {
      hashInfo = computeAssetHashBytes(assetId);
    }
    const buf = await entry.blob.arrayBuffer();
    zip.file(`images/${hashInfo.hex}`, new Uint8Array(buf));
  }

  if (options.embedLocusProject !== false) {
    zip.file(LOCUS_ROUNDTRIP_FILENAME, await serializeRoundTripBytes(scene));
  }

  return zip.generateAsync({
    type: 'uint8array',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });
}
