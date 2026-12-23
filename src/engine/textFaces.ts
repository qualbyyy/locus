import type { Font } from '@pdf-lib/fontkit';
import {
  createFontkitFont,
  loadFontBytes,
  resolveEffectiveFontStyle,
  subscribeFonts,
} from '../core/fonts';
import { clamp } from '../core/math';
import { sliceTextIntoStyledRuns } from '../core/textSpans';
import type { FontStyle, Layer, TextLayer } from '../core/types';

const fontObjectCache = new Map<string, Font>();
function instantiateFontVariation(
  baseFont: Font,
  weight: TextLayer['fontWeight'],
  style: FontStyle,
  axes?: Record<string, number>
): Font {
  const vf = baseFont as unknown as {
    variationAxes?: Record<string, { min: number; default: number; max: number }>;
    getVariation?: (coords: Record<string, number>) => Font;
  };
  if (!vf.variationAxes || typeof vf.getVariation !== 'function') {
    return baseFont;
  }
  const coords: Record<string, number> = {};
  const wghtAxis = vf.variationAxes.wght;
  if (wghtAxis && Number.isFinite(wghtAxis.min) && Number.isFinite(wghtAxis.max)) {
    coords.wght = clamp(weight, wghtAxis.min, wghtAxis.max);
  }
  if (style === 'italic') {
    if (vf.variationAxes.ital) {
      coords.ital = vf.variationAxes.ital.max;
    } else if (vf.variationAxes.slnt) {
      coords.slnt = vf.variationAxes.slnt.min;
    }
  }
  for (const [axis, value] of Object.entries(axes ?? {})) {
    const bounds = vf.variationAxes[axis];
    if (bounds && Number.isFinite(value)) coords[axis] = clamp(value, bounds.min, bounds.max);
  }
  if (Object.keys(coords).length === 0) {
    return baseFont;
  }
  try {
    return vf.getVariation(coords);
  } catch {
    return baseFont;
  }
}

type Face = Pick<TextLayer, 'fontFamily' | 'fontWeight' | 'fontStyle' | 'fontAxes'>;
const pending = new Map<string, Promise<Font>>();
const unavailable = new Set<string>();
const listeners = new Set<() => void>();
let observingFonts = false;

function observeFontChanges() {
  if (observingFonts) return;
  observingFonts = true;
  subscribeFonts(() => {
    fontObjectCache.clear();
    pending.clear();
    unavailable.clear();
    for (const listener of listeners) listener();
  });
}

export function subscribeTextFaces(callback: () => void) {
  observeFontChanges();
  listeners.add(callback);
  return () => listeners.delete(callback);
}

function faceKey(face: Face) {
  observeFontChanges();
  return [face.fontFamily, face.fontWeight, resolveEffectiveFontStyle(face.fontFamily, face.fontStyle),
    JSON.stringify(face.fontAxes)].join(':');
}

export async function prepareTextFace(face: Face): Promise<Font> {
  const key = faceKey(face);
  const cached = fontObjectCache.get(key);
  if (cached) return cached;
  const loading = pending.get(key);
  if (loading) return loading;
  const style = resolveEffectiveFontStyle(face.fontFamily, face.fontStyle);
  const task = loadFontBytes(face.fontFamily, face.fontWeight, style, { strict: true })
    .then(createFontkitFont)
    .then(base => instantiateFontVariation(base, face.fontWeight, style, face.fontAxes));
  pending.set(key, task);
  try {
    const font = await task;
    if (pending.get(key) === task) {
      fontObjectCache.set(key, font);
      for (const listener of listeners) listener();
    }
    return font;
  } finally {
    if (pending.get(key) === task) pending.delete(key);
  }
}

export function preparedTextFace(face: Face): Font | undefined {
  const key = faceKey(face);
  const font = fontObjectCache.get(key);
  if (!font && !pending.has(key) && !unavailable.has(key) &&
      typeof document !== 'undefined' && document.fonts) {
    void prepareTextFace(face).catch(() => unavailable.add(key));
  }
  return font;
}

/** Wait for browser previews that are still loading before serializing geometry. */
export async function prepareExportText(layers: Layer[]): Promise<void> {
  const faces = new Map<string, Face>();
  function collect(items: Layer[]) {
    for (const layer of items) {
      if (!layer.visible) continue;
      if ('children' in layer) collect(layer.children);
      if (layer.type !== 'text' || layer.pathId) continue;
      for (const run of sliceTextIntoStyledRuns(layer, layer.content, 0)) {
        const face = { ...run, fontAxes: layer.fontAxes };
        faces.set(faceKey(face), face);
      }
    }
  }
  collect(layers);
  // Missing fonts still use the same fallback as the canvas. Outlining requires a real face.
  await Promise.allSettled(Array.from(faces.values(), prepareTextFace));
}
