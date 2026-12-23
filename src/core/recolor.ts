import { getActiveArtboard, getSceneArtboards } from './artboards';
import { normalizeHexColor } from './colorCmyk';
import { addLayer, createLayerId } from './commands';
import { commitScene } from './commands/helpers';
import { isContainerLayer, mapLayerTree } from './layerTree';
import { clamp, computeLayerWorldBBox } from './math';
import { isGradientPaint } from './paint';
import { useEditorStore } from './store';
import type {
  GroupLayer,
  Layer,
  LayerEffects,
  Paint,
  PathLayer,
  Scene,
  TextLayer,
} from './types';
import { buildRoundedRectSubPath } from '../engine/geometry';

export type RecolorScope = 'selection' | 'artboard';

export interface CollectedColor {
  hex: string;
  count: number;
}

function collectSelectedSubtreeIds(layers: Layer[], selectedSet: Set<string>, out: Set<string>): void {
  const visit = (list: Layer[], ancestorSelected: boolean) => {
    for (const layer of list) {
      const isSelected = ancestorSelected || selectedSet.has(layer.id);
      if (isSelected) {
        out.add(layer.id);
      }
      if (isContainerLayer(layer)) {
        visit(layer.children, isSelected);
      }
    }
  };
  visit(layers, false);
}

function collectArtboardTargetIds(
  scene: Scene,
  activeArtboardId: string | undefined,
  out: Set<string>
): void {
  const artboards = getSceneArtboards(scene);
  const addSubtree = (layer: Layer) => {
    out.add(layer.id);
    if (isContainerLayer(layer)) {
      for (const child of layer.children) {
        addSubtree(child);
      }
    }
  };

  if (artboards.length <= 1) {
    for (const layer of scene.layers) {
      addSubtree(layer);
    }
    return;
  }

  const ab = getActiveArtboard(scene, activeArtboardId);
  for (const layer of scene.layers) {
    const b = computeLayerWorldBBox(layer, scene.layers);
    const cx = b.x + b.width / 2;
    const cy = b.y + b.height / 2;
    if (
      cx >= ab.x &&
      cx <= ab.x + ab.width &&
      cy >= ab.y &&
      cy <= ab.y + ab.height
    ) {
      addSubtree(layer);
    }
  }
}

function addColorCount(counts: Map<string, number>, raw: string | null | undefined): void {
  if (!raw) return;
  const hex = normalizeHexColor(raw);
  if (!hex) return;
  counts.set(hex, (counts.get(hex) ?? 0) + 1);
}

function collectPaintColors(counts: Map<string, number>, paint: Paint | null | undefined): void {
  if (!paint) return;
  if (typeof paint === 'string') {
    addColorCount(counts, paint);
    return;
  }
  if (isGradientPaint(paint)) {
    for (const stop of paint.stops) {
      addColorCount(counts, stop.color);
    }
  }
}

function collectEffectColors(counts: Map<string, number>, effects: LayerEffects | undefined): void {
  if (!effects) return;
  if (effects.dropShadow) addColorCount(counts, effects.dropShadow.color);
  if (effects.innerShadow) addColorCount(counts, effects.innerShadow.color);
  if (effects.outerGlow) addColorCount(counts, effects.outerGlow.color);
  if (effects.innerGlow) addColorCount(counts, effects.innerGlow.color);
  if (effects.duotone) {
    addColorCount(counts, effects.duotone.shadowColor);
    addColorCount(counts, effects.duotone.highlightColor);
  }
}

function collectLayerOwnColors(counts: Map<string, number>, layer: Layer): void {
  if (layer.type === 'path' || layer.type === 'frame' || layer.type === 'instance') {
    if (layer.fills && layer.fills.length > 0) {
      for (const entry of layer.fills) {
        collectPaintColors(counts, entry.paint);
      }
    } else {
      collectPaintColors(counts, layer.fill);
    }
    if (layer.strokes && layer.strokes.length > 0) {
      for (const entry of layer.strokes) {
        collectPaintColors(counts, entry.stroke.color);
      }
    } else if (layer.stroke) {
      collectPaintColors(counts, layer.stroke.color);
    }
  } else if (layer.type === 'text') {
    if (layer.fills && layer.fills.length > 0) {
      for (const entry of layer.fills) {
        collectPaintColors(counts, entry.paint);
      }
    } else {
      collectPaintColors(counts, layer.fill);
    }
    if (layer.strokes && layer.strokes.length > 0) {
      for (const entry of layer.strokes) {
        collectPaintColors(counts, entry.stroke.color);
      }
    } else if (layer.stroke) {
      collectPaintColors(counts, layer.stroke.color);
    }
  }
  collectEffectColors(counts, layer.effects);
}

export function collectUniqueColors(
  scene: Scene,
  scope: RecolorScope,
  selectedIds: string[],
  activeArtboardId?: string
): CollectedColor[] {
  const counts = new Map<string, number>();
  const targetIds = new Set<string>();

  if (scope === 'selection') {
    collectSelectedSubtreeIds(scene.layers, new Set(selectedIds), targetIds);
  } else {
    const ab = getActiveArtboard(scene, activeArtboardId);
    addColorCount(counts, ab.background);
    collectArtboardTargetIds(scene, activeArtboardId, targetIds);
  }

  const walk = (layers: Layer[]) => {
    for (const layer of layers) {
      if (targetIds.has(layer.id)) {
        collectLayerOwnColors(counts, layer);
      }
      if (isContainerLayer(layer)) {
        walk(layer.children);
      }
    }
  };
  walk(scene.layers);

  return Array.from(counts.entries())
    .map(([hex, count]) => ({ hex, count }))
    .sort((a, b) => b.count - a.count || a.hex.localeCompare(b.hex));
}

function replacePaintWithMap(
  paint: Paint | null | undefined,
  map: Map<string, string>
): { paint: Paint | null | undefined; changes: number } {
  if (!paint) return { paint, changes: 0 };
  if (typeof paint === 'string') {
    const norm = normalizeHexColor(paint);
    if (norm) {
      const replacement = map.get(norm);
      if (replacement && replacement !== norm) {
        return { paint: replacement, changes: 1 };
      }
    }
    return { paint, changes: 0 };
  }
  if (isGradientPaint(paint)) {
    let changes = 0;
    const nextStops = paint.stops.map((stop) => {
      const norm = normalizeHexColor(stop.color);
      const replacement = norm ? map.get(norm) : undefined;
      if (replacement && replacement !== norm) {
        changes += 1;
        return { ...stop, color: replacement };
      }
      return stop;
    });
    if (changes === 0) return { paint, changes: 0 };
    return { paint: { ...paint, stops: nextStops }, changes };
  }
  return { paint, changes: 0 };
}

function replaceEffectsWithMap(
  effects: LayerEffects | undefined,
  map: Map<string, string>
): { effects: LayerEffects | undefined; changes: number } {
  if (!effects) return { effects, changes: 0 };
  let changes = 0;
  let next: LayerEffects = effects;

  const swapColor = (raw: string): string => {
    const norm = normalizeHexColor(raw);
    const repl = norm ? map.get(norm) : undefined;
    if (repl && repl !== norm) {
      changes += 1;
      return repl;
    }
    return raw;
  };

  if (effects.dropShadow) {
    const c = swapColor(effects.dropShadow.color);
    if (c !== effects.dropShadow.color) {
      next = { ...next, dropShadow: { ...effects.dropShadow, color: c } };
    }
  }
  if (effects.innerShadow) {
    const c = swapColor(effects.innerShadow.color);
    if (c !== effects.innerShadow.color) {
      next = { ...next, innerShadow: { ...effects.innerShadow, color: c } };
    }
  }
  if (effects.outerGlow) {
    const c = swapColor(effects.outerGlow.color);
    if (c !== effects.outerGlow.color) {
      next = { ...next, outerGlow: { ...effects.outerGlow, color: c } };
    }
  }
  if (effects.innerGlow) {
    const c = swapColor(effects.innerGlow.color);
    if (c !== effects.innerGlow.color) {
      next = { ...next, innerGlow: { ...effects.innerGlow, color: c } };
    }
  }
  if (effects.duotone) {
    const sc = swapColor(effects.duotone.shadowColor);
    const hc = swapColor(effects.duotone.highlightColor);
    if (sc !== effects.duotone.shadowColor || hc !== effects.duotone.highlightColor) {
      next = {
        ...next,
        duotone: { ...effects.duotone, shadowColor: sc, highlightColor: hc },
      };
    }
  }

  return { effects: changes > 0 ? next : effects, changes };
}

export function applyRecolorMap(
  colorMap: Record<string, string>,
  scope: RecolorScope,
  options?: { selectedIds?: string[]; activeArtboardId?: string }
): number {
  const normalizedMap = new Map<string, string>();
  for (const [fromRaw, toRaw] of Object.entries(colorMap)) {
    const from = normalizeHexColor(fromRaw);
    const to = normalizeHexColor(toRaw);
    if (from && to && from !== to) {
      normalizedMap.set(from, to);
    }
  }
  if (normalizedMap.size === 0) return 0;

  const storeState = useEditorStore.getState();
  const selectedIds = options?.selectedIds ?? storeState.selectedIds;
  const activeArtboardId = options?.activeArtboardId ?? storeState.activeArtboardId;
  let totalChanges = 0;

  commitScene((scene) => {
    const targetIds = new Set<string>();
    if (scope === 'selection') {
      collectSelectedSubtreeIds(scene.layers, new Set(selectedIds), targetIds);
    } else {
      collectArtboardTargetIds(scene, activeArtboardId, targetIds);
    }

    let sceneChanges = 0;

    const nextLayers = mapLayerTree(scene.layers, (layer) => {
      if (!targetIds.has(layer.id)) return layer;

      let layerChanges = 0;
      const fx = replaceEffectsWithMap(layer.effects, normalizedMap);
      layerChanges += fx.changes;

      if (layer.type === 'path' || layer.type === 'frame' || layer.type === 'instance') {
        const fillRes = replacePaintWithMap(layer.fill, normalizedMap);
        layerChanges += fillRes.changes;

        const strokeRes = layer.stroke
          ? replacePaintWithMap(layer.stroke.color, normalizedMap)
          : { paint: undefined, changes: 0 };
        layerChanges += strokeRes.changes;

        let fillsChanged = false;
        const nextFills = layer.fills?.map((entry) => {
          const res = replacePaintWithMap(entry.paint, normalizedMap);
          if (res.changes > 0 && res.paint) {
            fillsChanged = true;
            layerChanges += res.changes;
            return { ...entry, paint: res.paint };
          }
          return entry;
        });

        let strokesChanged = false;
        const nextStrokes = layer.strokes?.map((entry) => {
          const res = replacePaintWithMap(entry.stroke.color, normalizedMap);
          if (res.changes > 0 && res.paint) {
            strokesChanged = true;
            layerChanges += res.changes;
            return { ...entry, stroke: { ...entry.stroke, color: res.paint } };
          }
          return entry;
        });

        if (layerChanges === 0) return layer;
        sceneChanges += layerChanges;
        return {
          ...layer,
          ...(fillRes.changes > 0 ? { fill: fillRes.paint ?? null } : {}),
          ...(strokeRes.changes > 0 && layer.stroke && strokeRes.paint
            ? { stroke: { ...layer.stroke, color: strokeRes.paint } }
            : {}),
          ...(fillsChanged ? { fills: nextFills } : {}),
          ...(strokesChanged ? { strokes: nextStrokes } : {}),
          ...(fx.changes > 0 ? { effects: fx.effects } : {}),
        };
      }

      if (layer.type === 'text') {
        const fillRes = replacePaintWithMap(layer.fill, normalizedMap);
        layerChanges += fillRes.changes;

        const strokeRes = layer.stroke
          ? replacePaintWithMap(layer.stroke.color, normalizedMap)
          : { paint: undefined, changes: 0 };
        layerChanges += strokeRes.changes;

        let fillsChanged = false;
        const nextFills = layer.fills?.map((entry) => {
          const res = replacePaintWithMap(entry.paint, normalizedMap);
          if (res.changes > 0 && res.paint) {
            fillsChanged = true;
            layerChanges += res.changes;
            return { ...entry, paint: res.paint };
          }
          return entry;
        });

        let strokesChanged = false;
        const nextStrokes = layer.strokes?.map((entry) => {
          const res = replacePaintWithMap(entry.stroke.color, normalizedMap);
          if (res.changes > 0 && res.paint) {
            strokesChanged = true;
            layerChanges += res.changes;
            return { ...entry, stroke: { ...entry.stroke, color: res.paint } };
          }
          return entry;
        });

        if (layerChanges === 0) return layer;
        sceneChanges += layerChanges;
        return {
          ...layer,
          ...(fillRes.changes > 0 && fillRes.paint ? { fill: fillRes.paint } : {}),
          ...(strokeRes.changes > 0 && layer.stroke && strokeRes.paint
            ? { stroke: { ...layer.stroke, color: strokeRes.paint } }
            : {}),
          ...(fillsChanged ? { fills: nextFills } : {}),
          ...(strokesChanged ? { strokes: nextStrokes } : {}),
          ...(fx.changes > 0 ? { effects: fx.effects } : {}),
        };
      }

      if (layerChanges === 0) return layer;
      sceneChanges += layerChanges;
      return {
        ...layer,
        ...(fx.changes > 0 ? { effects: fx.effects } : {}),
      };
    });

    let nextBackground = scene.background;
    let nextArtboards = scene.artboards;
    if (scope === 'artboard') {
      const ab = getActiveArtboard(scene, activeArtboardId);
      const abBgNorm = normalizeHexColor(ab.background);
      const abReplacement = abBgNorm ? normalizedMap.get(abBgNorm) : undefined;
      if (abReplacement && abReplacement !== abBgNorm) {
        sceneChanges += 1;
        if (scene.artboards && scene.artboards.length > 0) {
          nextArtboards = scene.artboards.map((item) =>
            item.id === ab.id ? { ...item, background: abReplacement } : item
          );
          if (nextArtboards[0].id === ab.id) {
            nextBackground = abReplacement;
          }
        } else {
          nextBackground = abReplacement;
        }
      }
    }

    if (sceneChanges === 0) return scene;
    totalChanges = sceneChanges;
    return {
      ...scene,
      background: nextBackground,
      ...(nextArtboards ? { artboards: nextArtboards } : {}),
      layers: nextLayers,
    };
  });

  return totalChanges;
}

/** Инвертирует светлоту HEX-цвета в HSL (сохраняет оттенок и насыщенность). */
export function invertHexLightness(rawHex: string): string {
  const hex = normalizeHexColor(rawHex);
  if (!hex) return rawHex;
  const r = parseInt(hex.slice(1, 3), 16) / 255;
  const g = parseInt(hex.slice(3, 5), 16) / 255;
  const b = parseInt(hex.slice(5, 7), 16) / 255;

  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  const l = (max + min) / 2;
  let h = 0;
  let s = 0;
  if (d > 1e-6) {
    s = d / (1 - Math.abs(2 * l - 1));
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h /= 6;
    if (h < 0) h += 1;
  }

  const invL = clamp(1 - l, 0.06, 0.96);
  const c = (1 - Math.abs(2 * invL - 1)) * s;
  const x = c * (1 - Math.abs(((h * 6) % 2) - 1));
  const m = invL - c / 2;
  let rr = 0;
  let gg = 0;
  let bb = 0;
  const sector = h * 6;
  if (sector < 1) [rr, gg, bb] = [c, x, 0];
  else if (sector < 2) [rr, gg, bb] = [x, c, 0];
  else if (sector < 3) [rr, gg, bb] = [0, c, x];
  else if (sector < 4) [rr, gg, bb] = [0, x, c];
  else if (sector < 5) [rr, gg, bb] = [x, 0, c];
  else [rr, gg, bb] = [c, 0, x];

  const toHex = (v: number) =>
    Math.round(clamp((v + m) * 255, 0, 255))
      .toString(16)
      .padStart(2, '0');
  return `#${toHex(rr)}${toHex(gg)}${toHex(bb)}`;
}

/** Создаёт на активном артборде карточку палитры (GroupLayer из цветных плашек и HEX-подписей). */
export function shiftHexHsl(
  hex: string,
  deltaH: number,
  deltaS: number,
  deltaL: number
): string {
  const norm = normalizeHexColor(hex);
  if (!norm) return hex;
  if (
    Math.abs(deltaH) < 1e-6 &&
    Math.abs(deltaS) < 1e-6 &&
    Math.abs(deltaL) < 1e-6
  ) {
    return norm;
  }

  const r = parseInt(norm.slice(1, 3), 16) / 255;
  const g = parseInt(norm.slice(3, 5), 16) / 255;
  const b = parseInt(norm.slice(5, 7), 16) / 255;

  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  let h = 0;
  let s = 0;
  const l = (max + min) / 2;

  if (d > 1e-6) {
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case r:
        h = ((g - b) / d + (g < b ? 6 : 0)) * 60;
        break;
      case g:
        h = ((b - r) / d + 2) * 60;
        break;
      case b:
        h = ((r - g) / d + 4) * 60;
        break;
    }
  }

  const nextH = (((h + deltaH) % 360) + 360) % 360;
  const nextS = clamp(s * 100 + deltaS, 0, 100) / 100;
  const nextL = clamp(l * 100 + deltaL, 0, 100) / 100;

  const hue2rgb = (p: number, q: number, tRaw: number): number => {
    let t = tRaw;
    if (t < 0) t += 1;
    if (t > 1) t -= 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  };

  let outR = nextL;
  let outG = nextL;
  let outB = nextL;
  if (nextS > 1e-6) {
    const q = nextL < 0.5 ? nextL * (1 + nextS) : nextL + nextS - nextL * nextS;
    const p = 2 * nextL - q;
    const hNorm = nextH / 360;
    outR = hue2rgb(p, q, hNorm + 1 / 3);
    outG = hue2rgb(p, q, hNorm);
    outB = hue2rgb(p, q, hNorm - 1 / 3);
  }

  const toHex = (v: number) =>
    Math.round(clamp(v, 0, 1) * 255)
      .toString(16)
      .padStart(2, '0');
  return `#${toHex(outR)}${toHex(outG)}${toHex(outB)}`;
}

export function createPaletteCardOnArtboard(
  colors: string[],
  activeArtboardId?: string
): GroupLayer | null {
  const unique: string[] = [];
  const seen = new Set<string>();
  for (const raw of colors) {
    const hex = normalizeHexColor(raw);
    if (hex && !seen.has(hex)) {
      seen.add(hex);
      unique.push(hex);
      if (unique.length >= 8) break;
    }
  }
  if (unique.length === 0) return null;

  const state = useEditorStore.getState();
  const ab = getActiveArtboard(state.scene, activeArtboardId ?? state.activeArtboardId);
  const n = unique.length;

  const pad = Math.round(clamp(ab.width * 0.02, 12, 20));
  const gap = Math.round(clamp(ab.width * 0.012, 8, 14));
  const maxCardW = Math.max(180, ab.width - Math.min(96, ab.width * 0.12));
  const idealCardW = n * 108 + pad * 2 + gap * (n - 1);
  const cardW = Math.round(Math.min(maxCardW, Math.max(220, idealCardW)));
  const swatchW = Math.max(28, (cardW - pad * 2 - gap * (n - 1)) / n);
  const swatchH = Math.round(clamp(swatchW * 0.68, 36, 72));
  const fontSize = Math.round(clamp(swatchW * 0.15, 9, 13));
  const labelGap = 8;
  const labelH = Math.round(fontSize * 1.4);
  const cardH = Math.round(pad * 2 + swatchH + labelGap + labelH);

  const children: Layer[] = [];

  // Подложка карточки
  const cardBg: PathLayer = {
    id: createLayerId('path'),
    name: 'Подложка палитры',
    type: 'path',
    visible: true,
    locked: false,
    x: 0,
    y: 0,
    rotation: 0,
    scaleX: 1,
    scaleY: 1,
    opacity: 1,
    fillRule: 'nonzero',
    fill: '#ffffff',
    stroke: {
      color: '#e5e1d8',
      width: 1,
      lineCap: 'round',
      lineJoin: 'round',
    },
    cornerRadius: 12,
    subpaths: [buildRoundedRectSubPath(cardW, cardH, 12)],
  };
  children.push(cardBg);

  const swatchTopY = -cardH / 2 + pad;
  const swatchCenterY = swatchTopY + swatchH / 2;
  const labelTopY = swatchTopY + swatchH + labelGap;

  unique.forEach((hex, idx) => {
    const cx = -cardW / 2 + pad + idx * (swatchW + gap) + swatchW / 2;
    const chip: PathLayer = {
      id: createLayerId('path'),
      name: hex.toUpperCase(),
      type: 'path',
      visible: true,
      locked: false,
      x: Number(cx.toFixed(2)),
      y: Number(swatchCenterY.toFixed(2)),
      rotation: 0,
      scaleX: 1,
      scaleY: 1,
      opacity: 1,
      fillRule: 'nonzero',
      fill: hex,
      stroke: {
        color: '#d4d0c8',
        width: 0.75,
        lineCap: 'round',
        lineJoin: 'round',
      },
      cornerRadius: 6,
      subpaths: [buildRoundedRectSubPath(swatchW, swatchH, 6)],
    };
    const label: TextLayer = {
      id: createLayerId('text'),
      name: `HEX ${hex.toUpperCase()}`,
      type: 'text',
      visible: true,
      locked: false,
      x: Number(cx.toFixed(2)),
      y: Number(labelTopY.toFixed(2)),
      rotation: 0,
      scaleX: 1,
      scaleY: 1,
      opacity: 1,
      content: hex.toUpperCase(),
      fontSize,
      fontFamily: 'JetBrains Mono',
      fontWeight: 400,
      lineHeight: 1.2,
      fill: '#1c1b1a',
      align: 'center',
    };
    children.push(chip, label);
  });

  const bottomMargin = Math.round(clamp(ab.height * 0.04, 16, 40));
  const group: GroupLayer = {
    id: createLayerId('group'),
    name: 'Палитра',
    type: 'group',
    visible: true,
    locked: false,
    x: Math.round(ab.x + ab.width / 2),
    y: Math.round(ab.y + ab.height - cardH / 2 - bottomMargin),
    rotation: 0,
    scaleX: 1,
    scaleY: 1,
    opacity: 1,
    children,
  };

  return addLayer(group, { select: true }) as GroupLayer;
}
