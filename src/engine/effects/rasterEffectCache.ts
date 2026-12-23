import { getParentWorldMatrix } from '../../core/layerTree';
import type { Layer } from '../../core/types';
import { zeroCanvas } from '../../export/raster/canvasPool';
import { rasterizeLayerLocalWithEffects } from '../../export/rasterize';
import { resolveHostPathLayer } from '../textOnPath';

interface CachedEffectRaster {
  key: string;
  canvas: HTMLCanvasElement;
  centerX: number;
  centerY: number;
  scale: number;
  bytes: number;
}

const DEFAULT_MAX_BYTES = 64 * 1024 * 1024;
const DEFAULT_MAX_ENTRIES = 64;

const cache = new Map<string, CachedEffectRaster>();
const activeKeysByScope = new Map<object, Set<string>>();
const objectIds = new WeakMap<object, number>();

let nextObjectId = 1;
let totalBytes = 0;
let maxBytes = DEFAULT_MAX_BYTES;
let maxEntries = DEFAULT_MAX_ENTRIES;
let hits = 0;
let misses = 0;
let assetEpoch = 0;
let fontEpoch = 0;

function getObjectId(value: unknown): string {
  if (value === null) return 'null';
  if (value === undefined) return 'undef';
  if (typeof value !== 'object') return String(value);
  let id = objectIds.get(value);
  if (id === undefined) {
    id = nextObjectId++;
    objectIds.set(value, id);
  }
  return `#${id}`;
}

export function bumpEffectCacheAssetEpoch(): void {
  assetEpoch += 1;
}

export function bumpEffectCacheFontEpoch(): void {
  fontEpoch += 1;
}

export function buildEffectCacheKey(
  layer: Layer,
  maxDim: number,
  sceneLayers?: Layer[]
): string {
  const effId = getObjectId(layer.effects);
  const base = `${layer.type}|d${maxDim}|e${effId}`;

  if (layer.type === 'path') {
    return `${base}|sp${getObjectId(layer.subpaths)}|f${getObjectId(layer.fill)}|s${getObjectId(layer.stroke)}|fs${getObjectId(layer.fills)}|ss${getObjectId(layer.strokes)}|r${layer.fillRule}|po${layer.paintOrder ?? 'fill'}`;
  }

  if (layer.type === 'text') {
    const host = layer.pathId && sceneLayers
      ? resolveHostPathLayer(sceneLayers, layer.pathId)
      : null;
    const hostParent = host && sceneLayers
      ? getParentWorldMatrix(sceneLayers, host.id)
      : null;
    const hostSig = host
      ? `${getObjectId(host.subpaths)}|he${getObjectId(host.effects)}@${host.x},${host.y},${host.rotation},${host.scaleX},${host.scaleY}|pm${hostParent?.a},${hostParent?.b},${hostParent?.c},${hostParent?.d},${hostParent?.tx},${hostParent?.ty}`
      : 'none';
    return [
      base,
      `fe${fontEpoch}`,
      `c${layer.content}`,
      `ff${layer.fontFamily}`,
      `fs${layer.fontSize}`,
      `fw${layer.fontWeight}`,
      `ffi${layer.fontFaceId ?? ''}`,
      `fax${getObjectId(layer.fontAxes)}`,
      `fst${layer.fontStyle ?? 'normal'}`,
      `tt${layer.textTransform ?? 'none'}`,
      `al${layer.align}`,
      `lh${layer.lineHeight ?? 1.2}`,
      `ls${layer.letterSpacing ?? 0}`,
      `bw${layer.boxWidth ?? 0}`,
      `bh${layer.boxHeight ?? 0}`,
      `ul${layer.underline ? 1 : 0}`,
      `spn${getObjectId(layer.spans)}`,
      `f${getObjectId(layer.fill)}`,
      `s${getObjectId(layer.stroke)}`,
      `fs${getObjectId(layer.fills)}`,
      `ss${getObjectId(layer.strokes)}`,
      `pid${layer.pathId ?? ''}`,
      `po${layer.pathOffset ?? 0}`,
      `pbo${layer.pathBaselineOffset ?? 0}`,
      `pts${layer.pathStretch ? 1 : 0}`,
      `pf${layer.pathFlip ? 1 : 0}`,
      `h${hostSig}`,
    ].join('|');
  }

  if (layer.type === 'image') {
    const cropSig = layer.crop
      ? `${layer.crop.x},${layer.crop.y},${layer.crop.width},${layer.crop.height}`
      : 'full';
    return `${base}|ae${assetEpoch}|aid${layer.assetId}|w${layer.width}|h${layer.height}|cr${cropSig}`;
  }

  if (layer.type === 'group') {
    return `${base}|vis${layer.visible ? 1 : 0}|ae${assetEpoch}|fe${fontEpoch}|ch${getObjectId(layer.children)}`;
  }

  return `${base}|vis${layer.visible ? 1 : 0}|ae${assetEpoch}|fe${fontEpoch}|ch${getObjectId(layer.children)}|w${layer.width}|h${layer.height}|f${getObjectId(layer.fill)}|s${getObjectId(layer.stroke)}|fs${getObjectId(layer.fills)}|ss${getObjectId(layer.strokes)}|cr${getObjectId(layer.cornerRadius)}|cc${layer.clipContent === false ? 0 : 1}`;
}

function isKeyPinned(key: string): boolean {
  for (const keys of activeKeysByScope.values()) {
    if (keys.has(key)) return true;
  }
  return false;
}

function evictIfNeeded(
  protectedKey?: string,
  protectedKeys?: ReadonlySet<string>
): void {
  if (totalBytes <= maxBytes && cache.size <= maxEntries) return;
  for (const [key, entry] of cache.entries()) {
    if (totalBytes <= maxBytes && cache.size <= maxEntries) break;
    if (key === protectedKey || protectedKeys?.has(key) || isKeyPinned(key)) continue;
    cache.delete(key);
    totalBytes = Math.max(0, totalBytes - entry.bytes);
    zeroCanvas(entry.canvas);
  }
}

export function setRasterEffectCacheLimits(
  nextMaxBytes: number,
  nextMaxEntries: number
): void {
  maxBytes = Math.max(64 * 1024, Math.round(nextMaxBytes));
  maxEntries = Math.max(1, Math.round(nextMaxEntries));
  evictIfNeeded();
}

export function commitActiveEffectCacheKeys(
  scopeToken: object,
  keys: Set<string>
): void {
  activeKeysByScope.set(scopeToken, new Set(keys));
  evictIfNeeded();
}

export function releaseEffectCacheScope(scopeToken: object): void {
  activeKeysByScope.delete(scopeToken);
  evictIfNeeded();
}

export function getOrRenderEffectRaster(
  layer: Layer,
  maxDim: number,
  sceneLayers?: Layer[],
  protectedKeys?: ReadonlySet<string>
): {
  key: string;
  canvas: HTMLCanvasElement;
  centerX: number;
  centerY: number;
  scale: number;
} | null {
  const key = buildEffectCacheKey(layer, maxDim, sceneLayers);
  const existing = cache.get(key);
  if (existing && existing.canvas.width > 0 && existing.canvas.height > 0) {
    // Обновляем LRU-порядок: переносим запись в конец Map.
    cache.delete(key);
    cache.set(key, existing);
    hits += 1;
    return existing;
  }

  if (existing) {
    cache.delete(key);
    totalBytes = Math.max(0, totalBytes - existing.bytes);
  }

  const rendered = rasterizeLayerLocalWithEffects(layer, maxDim, sceneLayers);
  if (!rendered) return null;

  const bytes = Math.max(
    0,
    rendered.canvas.width * rendered.canvas.height * 4
  );
  const entry: CachedEffectRaster = {
    key,
    canvas: rendered.canvas,
    centerX: rendered.centerX,
    centerY: rendered.centerY,
    scale: rendered.scale,
    bytes,
  };
  cache.set(key, entry);
  totalBytes += bytes;
  misses += 1;
  evictIfNeeded(key, protectedKeys);
  return entry;
}

export function clearRasterEffectCache(): void {
  activeKeysByScope.clear();
  for (const entry of cache.values()) {
    zeroCanvas(entry.canvas);
  }
  cache.clear();
  totalBytes = 0;
  hits = 0;
  misses = 0;
}

export function getRasterEffectCacheStats(): {
  entries: number;
  bytes: number;
  maxBytes: number;
  hits: number;
  misses: number;
} {
  return {
    entries: cache.size,
    bytes: totalBytes,
    maxBytes,
    hits,
    misses,
  };
}
