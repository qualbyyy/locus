import { getSceneArtboards } from '../core/artboards';
import { flattenLayers } from '../core/layerTree';
import {
  IDENTITY_MATRIX,
  computeLayerBBoxWithMatrix,
  getLayerMatrix,
  multiplyMatrices,
  type Matrix2D,
} from '../core/math';
import type {
  Artboard,
  AutoLayoutConfig,
  BlendMode,
  CornerRadius,
  Layer,
  LayerEffects,
  Paint,
  Scene,
  StrokeStyle,
} from '../core/types';

export interface SceneContextLayer {
  id: string;
  name: string;
  type: Layer['type'];
  visible: boolean;
  locked: boolean;
  opacity: number;
  blendMode?: BlendMode;
  x: number;
  y: number;
  rotation: number;
  scaleX: number;
  scaleY: number;
  clipMaskId?: string;
  isClipMask?: boolean;
  bbox: { x: number; y: number; width: number; height: number };
  fill?: Paint | null;
  stroke?: {
    color: Paint;
    width: number;
    dashArray?: number[];
    dashOffset?: number;
  } | null;
  fillRule?: 'nonzero' | 'evenodd';
  subpaths?: number;
  anchors?: number;
  content?: string;
  fontFamily?: string;
  fontSize?: number;
  fontWeight?: number;
  fontStyle?: string;
  lineHeight?: number;
  letterSpacing?: number;
  textTransform?: string;
  align?: string;
  pathId?: string;
  frameWidth?: number;
  frameHeight?: number;
  cornerRadius?: CornerRadius;
  clipContent?: boolean;
  autoLayout?: AutoLayoutConfig;
  masterId?: string;
  effects?: LayerEffects;
  imageWidth?: number;
  imageHeight?: number;
  children?: SceneContextLayer[];
}

export interface SceneContext {
  artboard: {
    name: string;
    width: number;
    height: number;
    dpi: number;
    background: string;
  };
  artboards?: Artboard[];
  swatches?: Array<{
    id: string;
    name: string;
    color: string;
    global: boolean;
  }>;
  guides?: Array<{
    id: string;
    orientation: 'horizontal' | 'vertical';
    position: number;
  }>;
  snapshots?: Array<{
    id: string;
    name: string;
    createdAt: number;
  }>;
  selectedIds: string[];
  layers: SceneContextLayer[];
}

function round(value: number): number {
  return Math.round(value * 100) / 100;
}

function roundBBox(box: { x: number; y: number; width: number; height: number }) {
  return {
    x: round(box.x),
    y: round(box.y),
    width: round(box.width),
    height: round(box.height),
  };
}

function serializeStroke(stroke: StrokeStyle | null | undefined) {
  if (!stroke) return null;
  return {
    color: stroke.color,
    width: stroke.width,
    ...(stroke.dashArray?.length ? { dashArray: stroke.dashArray } : {}),
    ...(stroke.dashOffset !== undefined ? { dashOffset: stroke.dashOffset } : {}),
  };
}

function serializeContextLayer(
  layer: Layer,
  parentMatrix: Matrix2D
): SceneContextLayer {
  const base: SceneContextLayer = {
    id: layer.id,
    name: layer.name,
    type: layer.type,
    visible: layer.visible,
    locked: layer.locked,
    opacity: round(layer.opacity),
    x: round(layer.x),
    y: round(layer.y),
    rotation: round(layer.rotation),
    scaleX: round(layer.scaleX),
    scaleY: round(layer.scaleY),
    bbox: roundBBox(computeLayerBBoxWithMatrix(layer, parentMatrix)),
  };

  if (layer.clipMaskId) base.clipMaskId = layer.clipMaskId;
  if (layer.blendMode && layer.blendMode !== 'normal') base.blendMode = layer.blendMode;
  if (layer.effects && Object.keys(layer.effects).length > 0) {
    base.effects = layer.effects;
  }

  if (layer.type === 'path') {
    base.isClipMask = layer.isClipMask === true;
    base.fill = layer.fill;
    base.stroke = serializeStroke(layer.stroke);
    base.fillRule = layer.fillRule;
    base.subpaths = layer.subpaths.length;
    base.anchors = layer.subpaths.reduce(
      (total, subpath) => total + subpath.anchors.length,
      0
    );
  } else if (layer.type === 'text') {
    base.content = layer.content;
    base.fontFamily = layer.fontFamily;
    base.fontSize = layer.fontSize;
    base.fontWeight = layer.fontWeight;
    if (layer.fontStyle && layer.fontStyle !== 'normal') base.fontStyle = layer.fontStyle;
    base.lineHeight = round(layer.lineHeight);
    if (layer.letterSpacing) base.letterSpacing = round(layer.letterSpacing);
    if (layer.textTransform && layer.textTransform !== 'none') {
      base.textTransform = layer.textTransform;
    }
    base.align = layer.align;
    base.fill = layer.fill;
    if (layer.pathId) base.pathId = layer.pathId;
  } else if (layer.type === 'group') {
    const childParentM = multiplyMatrices(parentMatrix, getLayerMatrix(layer));
    base.children = layer.children.map((child) =>
      serializeContextLayer(child, childParentM)
    );
  } else if (layer.type === 'frame') {
    base.frameWidth = round(layer.width);
    base.frameHeight = round(layer.height);
    if (layer.cornerRadius !== undefined && layer.cornerRadius !== 0) {
      base.cornerRadius = layer.cornerRadius;
    }
    base.clipContent = layer.clipContent;
    base.fill = layer.fill;
    base.stroke = serializeStroke(layer.stroke);
    if (layer.autoLayout) base.autoLayout = layer.autoLayout;
    const childParentM = multiplyMatrices(parentMatrix, getLayerMatrix(layer));
    base.children = layer.children.map((child) =>
      serializeContextLayer(child, childParentM)
    );
  } else if (layer.type === 'instance') {
    base.masterId = layer.masterId;
    base.frameWidth = round(layer.width);
    base.frameHeight = round(layer.height);
  } else {
    base.imageWidth = layer.width;
    base.imageHeight = layer.height;
  }

  return base;
}

export function buildSceneContext(
  scene: Scene,
  selectedIds: string[]
): SceneContext {
  const ids = new Set(flattenLayers(scene.layers).map((layer) => layer.id));
  const artboards = getSceneArtboards(scene);
  return {
    artboard: {
      name: scene.name,
      width: scene.width,
      height: scene.height,
      dpi: scene.dpi,
      background: scene.background,
    },
    ...(artboards.length > 1 ? { artboards } : {}),
    ...(scene.swatches && scene.swatches.length > 0
      ? {
          swatches: scene.swatches.map((sw) => ({
            id: sw.id,
            name: sw.name,
            color: sw.color,
            global: sw.global,
          })),
        }
      : {}),
    ...(scene.guides && scene.guides.length > 0
      ? {
          guides: scene.guides.map((g) => ({
            id: g.id,
            orientation: g.orientation,
            position: round(g.position),
          })),
        }
      : {}),
    ...(scene.snapshots && scene.snapshots.length > 0
      ? {
          snapshots: scene.snapshots.map((s) => ({
            id: s.id,
            name: s.name,
            createdAt: s.createdAt,
          })),
        }
      : {}),
    selectedIds: selectedIds.filter((id) => ids.has(id)),
    layers: scene.layers.map((layer) =>
      serializeContextLayer(layer, IDENTITY_MATRIX)
    ),
  };
}

export function sceneContextToText(context: SceneContext): string {
  return [
    'Контекст сцены Locus (JSON):',
    JSON.stringify(context),
    '',
    'Слои перечислены в порядке отрисовки: первый элемент — самый нижний слой.',
  ].join('\n');
}
