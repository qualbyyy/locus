import { getActiveArtboard, getSceneArtboards } from './artboards';
import { getAsset } from './assets';
import {
  contrastRatio,
  formatCmyk,
  hexToCmyk,
  isExcessiveInk,
  isRichBlack,
  normalizeHexColor,
  totalInkCoverage,
} from './colorCmyk';
import { getLayerWorldMatrix, getParentWorldMatrix, isContainerLayer } from './layerTree';
import {
  computeLayerBBoxWithMatrix,
  computeLayerWorldBBox,
  decomposeMatrix,
} from './math';
import { isGradientPaint } from './paint';
import type { Artboard, BBox, ImageLayer, Layer, Paint, Scene } from './types';
import { mmToPx } from './units';

function collectVisibleLayers(layers: Layer[], out: Layer[] = []): Layer[] {
  for (const layer of layers) {
    if (!layer.visible) continue;
    out.push(layer);
    if (isContainerLayer(layer)) {
      collectVisibleLayers(layer.children, out);
    }
  }
  return out;
}

export type PreflightSeverity = 'error' | 'warning';
export type PreflightCategory =
  | 'contrast'
  | 'typography'
  | 'bounds'
  | 'dpi'
  | 'bleed'
  | 'safe_margin'
  | 'color';

export type PreflightFixAction = 'pure_black' | 'outline_text';

export type DpiBadgeStatus = 'good' | 'warn' | 'low';

export interface ImageDpiBadgeInfo {
  layerId: string;
  layerName: string;
  x: number;
  y: number;
  width: number;
  height: number;
  effectiveDpi: number;
  status: DpiBadgeStatus;
}

export function classifyEffectiveDpi(dpi: number): DpiBadgeStatus {
  if (dpi >= 250) return 'good';
  if (dpi >= 150) return 'warn';
  return 'low';
}

export type AssetDimensionsMap = ReadonlyMap<
  string,
  { width: number; height: number }
>;

export function computeImageEffectiveDpi(
  layer: ImageLayer,
  scene: Scene,
  assetDims?: AssetDimensionsMap
): number | null {
  const dim = assetDims?.get(layer.assetId);
  const asset = dim
    ? { naturalWidth: dim.width, naturalHeight: dim.height }
    : getAsset(layer.assetId);
  if (!asset || asset.naturalWidth <= 0 || asset.naturalHeight <= 0) {
    return null;
  }
  const worldDecomp = decomposeMatrix(getLayerWorldMatrix(scene.layers, layer.id));
  const renderedW = Math.max(1, layer.width * Math.abs(worldDecomp.scaleX));
  const renderedH = Math.max(1, layer.height * Math.abs(worldDecomp.scaleY));
  return Math.min(
    (asset.naturalWidth / renderedW) * scene.dpi,
    (asset.naturalHeight / renderedH) * scene.dpi
  );
}

export function collectImageDpiBadges(scene: Scene): ImageDpiBadgeInfo[] {
  const out: ImageDpiBadgeInfo[] = [];
  for (const layer of collectVisibleLayers(scene.layers)) {
    if (layer.type !== 'image') continue;
    const effDpi = computeImageEffectiveDpi(layer, scene);
    if (effDpi === null) continue;
    const box = computeLayerWorldBBox(layer, scene.layers);
    out.push({
      layerId: layer.id,
      layerName: layer.name,
      x: box.x,
      y: box.y,
      width: box.width,
      height: box.height,
      effectiveDpi: Math.round(effDpi),
      status: classifyEffectiveDpi(effDpi),
    });
  }
  return out;
}

export interface PreflightIssue {
  id: string;
  severity: PreflightSeverity;
  category: PreflightCategory;
  layerId?: string;
  layerName?: string;
  message: string;
  suggestion: string;
  fixAction?: PreflightFixAction;
}

export interface PreflightReport {
  checkedAt: number;
  dpi: number;
  issues: PreflightIssue[];
  summary: string;
}

function resolveSolidOrStopHex(paint: Paint | null | undefined): string | null {
  if (!paint) return null;
  if (typeof paint === 'string') return normalizeHexColor(paint);
  if (isGradientPaint(paint) && paint.stops.length > 0) {
    return normalizeHexColor(paint.stops[0].color);
  }
  return null;
}

function boxesOverlap(a: BBox, b: BBox): boolean {
  return (
    a.x < b.x + b.width &&
    a.x + a.width > b.x &&
    a.y < b.y + b.height &&
    a.y + a.height > b.y
  );
}

function findArtboardForBox(
  box: BBox,
  artboards: Artboard[],
  fallback: Artboard
): Artboard {
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  const containing = artboards.find(
    (ab) => cx >= ab.x && cx <= ab.x + ab.width && cy >= ab.y && cy <= ab.y + ab.height
  );
  if (containing) return containing;
  const overlapping = artboards.find((ab) => boxesOverlap(box, ab));
  return overlapping ?? fallback;
}

function resolveTextBackgroundHex(
  textIdx: number,
  textBox: BBox,
  allFlat: Layer[],
  allBoxes: Map<string, BBox>,
  artboard: Artboard
): string {
  const cx = textBox.x + textBox.width / 2;
  const cy = textBox.y + textBox.height / 2;
  for (let i = textIdx - 1; i >= 0; i -= 1) {
    const candidate = allFlat[i];
    if (!candidate.visible || candidate.type !== 'path') continue;
    const fillHex = resolveSolidOrStopHex(candidate.fill);
    if (!fillHex) continue;
    const cBox = allBoxes.get(candidate.id);
    if (!cBox) continue;
    if (cx >= cBox.x && cx <= cBox.x + cBox.width && cy >= cBox.y && cy <= cBox.y + cBox.height) {
      return fillHex;
    }
  }
  return normalizeHexColor(artboard.background) ?? '#ffffff';
}

export function runPreflightCheck(
  scene: Scene,
  artboardId?: string,
  assetDims?: AssetDimensionsMap
): PreflightReport {
  const issues: PreflightIssue[] = [];
  const artboards = getSceneArtboards(scene);
  const fallbackAb = getActiveArtboard(scene, artboardId);
  const allFlat = collectVisibleLayers(scene.layers);

  const bleedMm = Math.max(0, scene.print?.bleedMm ?? 0);
  const safeMarginMm = Math.max(0, scene.print?.safeMarginMm ?? 0);
  const bleedPx = bleedMm > 0 ? mmToPx(bleedMm, scene.dpi) : 0;
  const safePx = safeMarginMm > 0 ? mmToPx(safeMarginMm, scene.dpi) : 0;
  const isCmykMode = scene.print?.colorMode === 'cmyk';

  const boxById = new Map<string, BBox>();
  for (const layer of allFlat) {
    if (!layer.visible || layer.type === 'group') continue;
    boxById.set(
      layer.id,
      computeLayerBBoxWithMatrix(layer, getParentWorldMatrix(scene.layers, layer.id))
    );
  }

  let hasRgbRaster = false;
  let hasRgbGradient = false;

  for (let idx = 0; idx < allFlat.length; idx += 1) {
    const layer = allFlat[idx];
    if (!layer.visible || layer.type === 'group') continue;
    const box = boxById.get(layer.id);
    if (!box) continue;

    const ab = findArtboardForBox(box, artboards, fallbackAb);

    // 1. Bounds check (out of artboard + bleed allowance)
    const outside =
      box.x + box.width < ab.x - bleedPx ||
      box.x > ab.x + ab.width + bleedPx ||
      box.y + box.height < ab.y - bleedPx ||
      box.y > ab.y + ab.height + bleedPx;
    if (outside) {
      issues.push({
        id: `bounds_${layer.id}`,
        severity: 'error',
        category: 'bounds',
        layerId: layer.id,
        layerName: layer.name,
        message: `Слой «${layer.name}» полностью находится за пределами артборда «${ab.name}».`,
        suggestion: `Переместите или впишите слой в область артборда (${ab.width}×${ab.height} px).`,
      });
    } else {
      const overhang = Math.max(
        ab.x - box.x,
        ab.y - box.y,
        box.x + box.width - (ab.x + ab.width),
        box.y + box.height - (ab.y + ab.height)
      );
      if (overhang > bleedPx + 2) {
        issues.push({
          id: `bounds_${layer.id}`,
          severity: 'warning',
          category: 'bounds',
          layerId: layer.id,
          layerName: layer.name,
          message: `Слой «${layer.name}» выступает за края артборда на ${Math.round(overhang)} px.`,
          suggestion: 'Скорректируйте положение или размер слоя, чтобы не обрезать края при экспорте.',
        });
      }
    }

    // 2. Bleed coverage check for edge-touching shapes and images
    if (!outside && bleedPx > 0.5 && (layer.type === 'path' || layer.type === 'image')) {
      const touchesLeftShort = box.x <= ab.x + 2 && box.x > ab.x - bleedPx + 1;
      const touchesRightShort =
        box.x + box.width >= ab.x + ab.width - 2 &&
        box.x + box.width < ab.x + ab.width + bleedPx - 1;
      const touchesTopShort = box.y <= ab.y + 2 && box.y > ab.y - bleedPx + 1;
      const touchesBottomShort =
        box.y + box.height >= ab.y + ab.height - 2 &&
        box.y + box.height < ab.y + ab.height + bleedPx - 1;

      if (touchesLeftShort || touchesRightShort || touchesTopShort || touchesBottomShort) {
        issues.push({
          id: `bleed_${layer.id}`,
          severity: 'warning',
          category: 'bleed',
          layerId: layer.id,
          layerName: layer.name,
          message: `Слой «${layer.name}» доходит до края листа, но не заходит в вылеты (${bleedMm} мм) — возможна белая полоса после обрезки.`,
          suggestion: `Продлите фон или иллюстрацию до красной пунктирной рамки вылетов (+${bleedMm} мм за край).`,
        });
      }
    }

    // 3. Image effective DPI check
    if (layer.type === 'image') {
      hasRgbRaster = true;
      const effDpi = computeImageEffectiveDpi(layer, scene, assetDims);
      if (effDpi !== null && scene.dpi >= 250) {
        if (effDpi < 150) {
          issues.push({
            id: `dpi_${layer.id}`,
            severity: 'error',
            category: 'dpi',
            layerId: layer.id,
            layerName: layer.name,
            message: `Низкое качество изображения «${layer.name}» для печати: ~${Math.round(effDpi)} DPI (нужно 250–300 DPI).`,
            suggestion: 'Уменьшите размер картинки на макете или замените её на файл более высокого разрешения.',
          });
        } else if (effDpi < 250) {
          issues.push({
            id: `dpi_${layer.id}`,
            severity: 'warning',
            category: 'dpi',
            layerId: layer.id,
            layerName: layer.name,
            message: `Пониженное разрешение изображения «${layer.name}»: ~${Math.round(effDpi)} DPI (рекомендуется 300 DPI).`,
            suggestion: 'При печати может быть заметна небольшая зернистость — по возможности используйте исходник покрупнее.',
          });
        }
      }
    }

    // 4. Gradient / CMYK color checks on PathLayer
    if (layer.type === 'path') {
      if (isGradientPaint(layer.fill) || (layer.stroke && isGradientPaint(layer.stroke.color))) {
        hasRgbGradient = true;
      }
      if (isCmykMode) {
        if (typeof layer.fill === 'string') {
          const cmyk = hexToCmyk(layer.fill);
          if (isExcessiveInk(cmyk)) {
            issues.push({
              id: `ink_fill_${layer.id}`,
              severity: 'warning',
              category: 'color',
              layerId: layer.id,
              layerName: layer.name,
              message: `Слишком плотная сумма красок у заливки «${layer.name}»: ${totalInkCoverage(cmyk)}% (${formatCmyk(cmyk)}).`,
              suggestion: 'Для офсетной печати желательно держать сумму C+M+Y+K не выше 280%, чтобы краска не смазывалась.',
            });
          }
        }
        if (layer.stroke && typeof layer.stroke.color === 'string') {
          const cmyk = hexToCmyk(layer.stroke.color);
          if (isExcessiveInk(cmyk)) {
            issues.push({
              id: `ink_stroke_${layer.id}`,
              severity: 'warning',
              category: 'color',
              layerId: layer.id,
              layerName: layer.name,
              message: `Слишком плотная сумма красок у обводки «${layer.name}»: ${totalInkCoverage(cmyk)}% (${formatCmyk(cmyk)}).`,
              suggestion: 'Ослабьте насыщенность обводки, чтобы сумма красок не превышала 280%.',
            });
          }
        }
      }
    }

    // 5. Typography, safe margin, contrast & CMYK rich black on TextLayer
    if (layer.type === 'text') {
      if (isGradientPaint(layer.fill) || (layer.stroke && isGradientPaint(layer.stroke.color))) {
        hasRgbGradient = true;
      }

      const worldDecomp = decomposeMatrix(getLayerWorldMatrix(scene.layers, layer.id));
      const effectivePx = layer.fontSize * Math.max(0.05, Math.abs(worldDecomp.scaleY));

      if (scene.dpi >= 250) {
        const pt = (effectivePx * 72) / scene.dpi;
        if (pt < 6) {
          issues.push({
            id: `type_${layer.id}`,
            severity: 'error',
            category: 'typography',
            layerId: layer.id,
            layerName: layer.name,
            message: `Слишком мелкий кегль для печати (${scene.dpi} dpi): «${layer.name}» ~${pt.toFixed(1)} pt.`,
            suggestion: `Увеличьте размер шрифта хотя бы до 8 pt (~${Math.ceil((8 * scene.dpi) / 72)} px при ${scene.dpi} dpi).`,
          });
        } else if (pt < 8) {
          issues.push({
            id: `type_${layer.id}`,
            severity: 'warning',
            category: 'typography',
            layerId: layer.id,
            layerName: layer.name,
            message: `Мелкий кегль для печати (${scene.dpi} dpi): «${layer.name}» ~${pt.toFixed(1)} pt (< 8 pt).`,
            suggestion: `Рекомендуемый минимальный кегль для ${scene.dpi} dpi — 8 pt.`,
          });
        }
      } else if (effectivePx < 10) {
        issues.push({
          id: `type_${layer.id}`,
          severity: 'warning',
          category: 'typography',
          layerId: layer.id,
          layerName: layer.name,
          message: `Мелкий шрифт у слоя «${layer.name}»: ${effectivePx.toFixed(1)} px (< 10 px).`,
          suggestion: 'Увеличьте размер шрифта для комфортной читаемости на экране.',
        });
      }

      if (!outside && safePx > 0.5) {
        const minMargin = Math.min(
          box.x - ab.x,
          box.y - ab.y,
          ab.x + ab.width - (box.x + box.width),
          ab.y + ab.height - (box.y + box.height)
        );
        if (minMargin < safePx - 0.5) {
          issues.push({
            id: `safe_${layer.id}`,
            severity: 'warning',
            category: 'safe_margin',
            layerId: layer.id,
            layerName: layer.name,
            message: `Текст «${layer.name}» ближе ${safeMarginMm} мм к краю обрезки — текст может попасть под нож.`,
            suggestion: `Сдвиньте текст внутрь за голубую пунктирную линию охранной зоны (${safeMarginMm} мм).`,
          });
        }
      }

      if (isCmykMode && typeof layer.fill === 'string') {
        const cmyk = hexToCmyk(layer.fill);
        if (isRichBlack(cmyk)) {
          issues.push({
            id: `rich_black_${layer.id}`,
            severity: 'warning',
            category: 'color',
            layerId: layer.id,
            layerName: layer.name,
            message: `Текст «${layer.name}» задан составным чёрным (${formatCmyk(cmyk)}) вместо чистого 0/0/0/100.`,
            suggestion: 'При смещении печатных форм у букв может появиться цветная окантовка — замените цвет на 100% Black.',
            fixAction: 'pure_black',
          });
        } else if (isExcessiveInk(cmyk)) {
          issues.push({
            id: `ink_text_${layer.id}`,
            severity: 'warning',
            category: 'color',
            layerId: layer.id,
            layerName: layer.name,
            message: `Сумма красок у текста «${layer.name}» превышает 280% (${totalInkCoverage(cmyk)}%).`,
            suggestion: 'Снизьте плотность цвета или используйте чистый чёрный 0/0/0/100.',
          });
        }
      }

      const textHex = resolveSolidOrStopHex(layer.fill);
      if (textHex) {
        const bgHex = resolveTextBackgroundHex(idx, box, allFlat, boxById, ab);
        const ratio = contrastRatio(textHex, bgHex);
        const isLarge =
          effectivePx >= 24 || (effectivePx >= 18.66 && layer.fontWeight >= 700);
        const minRequired = isLarge ? 3.0 : 4.5;
        if (ratio < minRequired) {
          issues.push({
            id: `contrast_${layer.id}`,
            severity: ratio < 3.0 ? 'error' : 'warning',
            category: 'contrast',
            layerId: layer.id,
            layerName: layer.name,
            message: `Низкий контраст текста «${layer.name}» (${ratio.toFixed(2)}:1, нужно ${minRequired}:1; текст ${textHex} на ${bgHex}).`,
            suggestion: 'Сделайте цвет текста темнее или светлее относительно подложки.',
          });
        }
      }
    }
  }

  if (isCmykMode && (hasRgbRaster || hasRgbGradient)) {
    issues.push({
      id: 'color_rgb_elements',
      severity: 'warning',
      category: 'color',
      message: `В CMYK-макете есть ${hasRgbRaster ? 'растровые фото' : ''}${hasRgbRaster && hasRgbGradient ? ' и ' : ''}${hasRgbGradient ? 'градиенты' : ''} — в PDF они сохраняются в DeviceRGB.`,
      suggestion: 'Сплошные векторные заливки, обводки и текст экспортируются в нативном DeviceCMYK.',
    });
  }

  const errCount = issues.filter((i) => i.severity === 'error').length;
  const warnCount = issues.filter((i) => i.severity === 'warning').length;
  const summary =
    issues.length === 0
      ? `Проверка макета (${scene.dpi} dpi): проблем не обнаружено.`
      : `Проверка макета (${scene.dpi} dpi): ошибок — ${errCount}, предупреждений — ${warnCount}.`;

  return {
    checkedAt: Date.now(),
    dpi: scene.dpi,
    issues,
    summary,
  };
}
