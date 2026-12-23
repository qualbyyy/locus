import {
  PDFDocument,
  PDFName,
  PDFNumber,
  PDFRef,
} from 'pdf-lib';
import type { Matrix2D } from '../core/math';
import type { BBox, Layer, Scene } from '../core/types';
import { getEffectsPadding } from '../engine/effects';
import { resolveLayerPaintedWorldBBox } from '../engine/geometryBounds';
import type { PdfColorSpace } from './printInspect';
import {
  createCanvas,
  isCanvas2dSupported,
  zeroCanvas,
} from './raster/canvasPool';
import { defaultPaintLayer } from './raster/paintTree';

export const PRINT_RASTER_DPI = 300;
export const PRINT_SCRATCH_BUDGET_BYTES = 64 * 1024 * 1024;
export const PRINT_JOB_BUDGET_BYTES = 192 * 1024 * 1024;

export interface PrintMemoryBudget {
  accumulatedBytes: number;
  maxJobBytes: number;
  maxScratchBytes: number;
}

export function createPrintMemoryBudget(): PrintMemoryBudget {
  return {
    accumulatedBytes: 0,
    maxJobBytes: PRINT_JOB_BUDGET_BYTES,
    maxScratchBytes: PRINT_SCRATCH_BUDGET_BYTES,
  };
}

/**
 * Численная конверсия unpremultiplied RGBA пикселей в 8-битный DeviceCMYK без ICC + альфа-маску.
 * Нулевая альфа кодируется как чистый 0/0/0/0 (без ореолов на границе).
 */
export function rgbPixelsToCmykAndAlpha(rgba: Uint8ClampedArray): {
  cmyk: Uint8Array;
  alpha: Uint8Array;
  hasTransparency: boolean;
} {
  const pixelCount = Math.floor(rgba.length / 4);
  const cmyk = new Uint8Array(pixelCount * 4);
  const alpha = new Uint8Array(pixelCount);
  let hasTransparency = false;

  for (let i = 0; i < pixelCount; i += 1) {
    const srcIdx = i * 4;
    const a = rgba[srcIdx + 3];
    alpha[i] = a;
    if (a < 255) hasTransparency = true;
    if (a === 0) {
      continue;
    }

    const r = rgba[srcIdx] / 255;
    const g = rgba[srcIdx + 1] / 255;
    const b = rgba[srcIdx + 2] / 255;

    const k = 1 - Math.max(r, g, b);
    if (k >= 1 - 1e-6) {
      cmyk[srcIdx + 3] = 255;
      continue;
    }
    const denom = 1 - k;
    const c = (1 - r - k) / denom;
    const m = (1 - g - k) / denom;
    const y = (1 - b - k) / denom;

    cmyk[srcIdx] = Math.round(Math.min(1, Math.max(0, c)) * 255);
    cmyk[srcIdx + 1] = Math.round(Math.min(1, Math.max(0, m)) * 255);
    cmyk[srcIdx + 2] = Math.round(Math.min(1, Math.max(0, y)) * 255);
    cmyk[srcIdx + 3] = Math.round(Math.min(1, Math.max(0, k)) * 255);
  }

  return { cmyk, alpha, hasTransparency };
}

/**
 * Создаёт PDF Image XObject в DeviceCMYK (8 бит, FlateDecode) и опциональный DeviceGray SMask.
 */
export function embedCmykRgbaXObject(
  doc: PDFDocument,
  rgba: Uint8ClampedArray,
  width: number,
  height: number
): { ref: PDFRef; compressedBytes: number; hasSmask: boolean } {
  const { cmyk, alpha, hasTransparency } = rgbPixelsToCmykAndAlpha(rgba);

  let smaskRef: PDFRef | undefined;
  let compressedBytes = 0;

  if (hasTransparency) {
    const smaskStream = doc.context.flateStream(alpha, {
      Type: PDFName.of('XObject'),
      Subtype: PDFName.of('Image'),
      Width: PDFNumber.of(width),
      Height: PDFNumber.of(height),
      ColorSpace: PDFName.of('DeviceGray'),
      BitsPerComponent: PDFNumber.of(8),
    });
    smaskRef = doc.context.register(smaskStream);
    compressedBytes += smaskStream.getContentsSize();
  }

  const imageStream = doc.context.flateStream(cmyk, {
    Type: PDFName.of('XObject'),
    Subtype: PDFName.of('Image'),
    Width: PDFNumber.of(width),
    Height: PDFNumber.of(height),
    ColorSpace: PDFName.of('DeviceCMYK'),
    BitsPerComponent: PDFNumber.of(8),
    ...(smaskRef ? { SMask: smaskRef } : {}),
  });
  const ref = doc.context.register(imageStream);
  compressedBytes += imageStream.getContentsSize();

  return { ref, compressedBytes, hasSmask: hasTransparency };
}

function intersectBBox(a: BBox, b: BBox): BBox | null {
  const minX = Math.max(a.x, b.x);
  const minY = Math.max(a.y, b.y);
  const maxX = Math.min(a.x + a.width, b.x + b.width);
  const maxY = Math.min(a.y + a.height, b.y + b.height);
  if (maxX <= minX + 1e-4 || maxY <= minY + 1e-4) return null;
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

export interface PrintRasterizedXObject {
  ref: PDFRef;
  xPt: number;
  yPt: number;
  widthPt: number;
  heightPt: number;
  pixelWidth: number;
  pixelHeight: number;
  compressedBytes: number;
}

/**
 * Растеризует поддерево слоя с растровыми эффектами в 300 DPI для печатного PDF/AI.
 * Соблюдает бюджеты памяти (64 МиБ scratch / 192 МиБ job) без тихого снижения DPI.
 */
export async function rasterizeLayerForPrintPdf(
  doc: PDFDocument,
  layer: Layer,
  parentMatrix: Matrix2D,
  scene: Scene,
  ptScale: number,
  bleedPx: number,
  colorSpace: PdfColorSpace,
  budget: PrintMemoryBudget
): Promise<PrintRasterizedXObject | null> {
  if (!isCanvas2dSupported()) return null;

  const worldBox = resolveLayerPaintedWorldBBox(layer, parentMatrix, scene.layers);
  const effectPad = getEffectsPadding(layer.effects);
  const paddedBox: BBox = {
    x: worldBox.x - effectPad,
    y: worldBox.y - effectPad,
    width: worldBox.width + effectPad * 2,
    height: worldBox.height + effectPad * 2,
  };

  const pageArea: BBox = {
    x: -bleedPx,
    y: -bleedPx,
    width: scene.width + bleedPx * 2,
    height: scene.height + bleedPx * 2,
  };

  const clipped = intersectBBox(paddedBox, pageArea);
  if (!clipped) return null;

  // Масштаб печати: 300 DPI = 300 / 72 px на 1 pt
  const printScale = (PRINT_RASTER_DPI * ptScale) / 72;
  const pxLeft = Math.floor(clipped.x * printScale);
  const pxTop = Math.floor(clipped.y * printScale);
  const pxRight = Math.ceil((clipped.x + clipped.width) * printScale);
  const pxBottom = Math.ceil((clipped.y + clipped.height) * printScale);
  const pixelWidth = Math.max(1, pxRight - pxLeft);
  const pixelHeight = Math.max(1, pxBottom - pxTop);

  // Оценка scratch памяти: RGBA canvas (4 B/px) + CMYK/alpha copy (5 B/px)
  const scratchBytes = pixelWidth * pixelHeight * (colorSpace === 'cmyk' ? 9 : 4);
  if (scratchBytes > budget.maxScratchBytes) {
    const estMb = Math.ceil(scratchBytes / (1024 * 1024));
    throw new Error(
      `Слой «${layer.name}» требует ~${estMb} МБ для растеризации в 300 DPI (лимит 64 МБ). Экспортируйте листы по отдельности или уменьшите область эффекта.`
    );
  }

  const canvas = createCanvas(pixelWidth, pixelHeight);
  try {
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.clearRect(0, 0, pixelWidth, pixelHeight);
    ctx.save();
    ctx.translate(-pxLeft, -pxTop);
    ctx.scale(printScale, printScale);
    ctx.transform(
      parentMatrix.a,
      parentMatrix.b,
      parentMatrix.c,
      parentMatrix.d,
      parentMatrix.tx,
      parentMatrix.ty
    );
    await defaultPaintLayer(ctx, layer, scene.layers);
    ctx.restore();

    let ref: PDFRef;
    let compressedBytes: number;

    if (colorSpace === 'cmyk') {
      const imgData = ctx.getImageData(0, 0, pixelWidth, pixelHeight);
      const embedded = embedCmykRgbaXObject(doc, imgData.data, pixelWidth, pixelHeight);
      ref = embedded.ref;
      compressedBytes = embedded.compressedBytes;
    } else {
      const dataUrl = canvas.toDataURL('image/png');
      const base64 = dataUrl.slice(dataUrl.indexOf(',') + 1);
      const raw = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
      const pngImg = await doc.embedPng(raw);
      ref = pngImg.ref;
      compressedBytes = raw.byteLength;
    }

    if (budget.accumulatedBytes + compressedBytes > budget.maxJobBytes) {
      const estMb = Math.ceil((budget.accumulatedBytes + compressedBytes) / (1024 * 1024));
      throw new Error(
        `Превышен бюджет печатного PDF (${estMb} МБ > 192 МБ). Экспортируйте артборды отдельными файлами.`
      );
    }
    budget.accumulatedBytes += compressedBytes;

    const worldX = pxLeft / printScale;
    const worldY = pxTop / printScale;
    const worldW = pixelWidth / printScale;
    const worldH = pixelHeight / printScale;

    return {
      ref,
      xPt: worldX * ptScale,
      yPt: (scene.height - (worldY + worldH)) * ptScale,
      widthPt: worldW * ptScale,
      heightPt: worldH * ptScale,
      pixelWidth,
      pixelHeight,
      compressedBytes,
    };
  } finally {
    zeroCanvas(canvas);
  }
}
