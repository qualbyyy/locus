import { getAsset } from './assets';
import { createCanvas, zeroCanvas } from '../export/raster/canvasPool';

interface RgbSample {
  r: number;
  g: number;
  b: number;
}

function toHex(r: number, g: number, b: number): string {
  const clampByte = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  return (
    '#' +
    [clampByte(r), clampByte(g), clampByte(b)]
      .map((c) => c.toString(16).padStart(2, '0'))
      .join('')
  );
}

function colorDistance(a: RgbSample, b: RgbSample): number {
  return Math.hypot(a.r - b.r, a.g - b.g, a.b - b.b);
}

function channelRange(bucket: RgbSample[]): { channel: 'r' | 'g' | 'b'; span: number } {
  let minR = 255;
  let maxR = 0;
  let minG = 255;
  let maxG = 0;
  let minB = 255;
  let maxB = 0;
  for (const p of bucket) {
    if (p.r < minR) minR = p.r;
    if (p.r > maxR) maxR = p.r;
    if (p.g < minG) minG = p.g;
    if (p.g > maxG) maxG = p.g;
    if (p.b < minB) minB = p.b;
    if (p.b > maxB) maxB = p.b;
  }
  const rSpan = maxR - minR;
  const gSpan = maxG - minG;
  const bSpan = maxB - minB;
  if (rSpan >= gSpan && rSpan >= bSpan) return { channel: 'r', span: rSpan };
  if (gSpan >= rSpan && gSpan >= bSpan) return { channel: 'g', span: gSpan };
  return { channel: 'b', span: bSpan };
}

function averageColor(bucket: RgbSample[]): RgbSample {
  let r = 0;
  let g = 0;
  let b = 0;
  for (const p of bucket) {
    r += p.r;
    g += p.g;
    b += p.b;
  }
  const n = Math.max(1, bucket.length);
  return { r: r / n, g: g / n, b: b / n };
}

/** Локальное извлечение гармоничной палитры из RGBA-пикселей методом median-cut (без ИИ). */
export function extractPaletteFromPixels(
  rgba: Uint8ClampedArray | Uint8Array,
  count = 6
): string[] {
  const targetCount = Math.max(2, Math.min(12, Math.round(count)));
  const samples: RgbSample[] = [];
  const totalPixels = Math.floor(rgba.length / 4);
  const stride = Math.max(1, Math.floor(totalPixels / 8192));

  for (let i = 0; i < totalPixels; i += stride) {
    const idx = i * 4;
    if (rgba[idx + 3] < 128) continue;
    samples.push({ r: rgba[idx], g: rgba[idx + 1], b: rgba[idx + 2] });
  }

  if (samples.length === 0) return [];

  const buckets: RgbSample[][] = [samples];
  const maxBuckets = targetCount * 2;

  while (buckets.length < maxBuckets) {
    let bestIdx = -1;
    let bestSpan = 0;
    let bestChannel: 'r' | 'g' | 'b' = 'r';

    for (let i = 0; i < buckets.length; i += 1) {
      if (buckets[i].length < 2) continue;
      const { channel, span } = channelRange(buckets[i]);
      if (span > bestSpan) {
        bestSpan = span;
        bestIdx = i;
        bestChannel = channel;
      }
    }

    if (bestIdx === -1 || bestSpan <= 8) break;
    const target = buckets.splice(bestIdx, 1)[0];
    target.sort((a, b) => a[bestChannel] - b[bestChannel]);
    const mid = Math.floor(target.length / 2);
    buckets.push(target.slice(0, mid), target.slice(mid));
  }

  const ranked = buckets
    .map((bucket) => ({ avg: averageColor(bucket), weight: bucket.length }))
    .sort((a, b) => b.weight - a.weight);

  const selected: RgbSample[] = [];
  for (const item of ranked) {
    if (selected.some((existing) => colorDistance(existing, item.avg) < 28)) {
      continue;
    }
    selected.push(item.avg);
    if (selected.length >= targetCount) break;
  }

  if (selected.length < targetCount) {
    for (const item of ranked) {
      if (selected.length >= targetCount) break;
      const hex = toHex(item.avg.r, item.avg.g, item.avg.b);
      if (!selected.some((s) => toHex(s.r, s.g, s.b) === hex)) {
        selected.push(item.avg);
      }
    }
  }

  return selected.map((c) => toHex(c.r, c.g, c.b));
}

/** Извлекает палитру из изображения-ассета (с даунскейлом до 128×128 px на временном canvas). */
export async function extractPaletteFromAsset(
  assetId: string,
  count = 6
): Promise<string[]> {
  const asset = getAsset(assetId);
  if (!asset) return [];

  const img = new Image();
  const url = asset.objectUrl;
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error('Не удалось декодировать изображение для палитры'));
    img.src = url;
  });

  const maxDim = 128;
  const srcW = Math.max(1, img.naturalWidth || asset.naturalWidth || 128);
  const srcH = Math.max(1, img.naturalHeight || asset.naturalHeight || 128);
  const scale = Math.min(1, maxDim / Math.max(srcW, srcH));
  const w = Math.max(1, Math.round(srcW * scale));
  const h = Math.max(1, Math.round(srcH * scale));

  const canvas = createCanvas(w, h);
  try {
    const ctx = canvas.getContext('2d');
    if (!ctx) return [];
    ctx.drawImage(img, 0, 0, w, h);
    const data = ctx.getImageData(0, 0, w, h).data;
    return extractPaletteFromPixels(data, count);
  } finally {
    zeroCanvas(canvas);
  }
}
