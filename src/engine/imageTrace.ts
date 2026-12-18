import { getAssetImageElement } from '../core/assets';
import { clamp } from '../core/math';
import type { AnchorPoint, ImageCrop, Point2D, SubPath } from '../core/types';
import { extractSubPath, withHeadlessProject } from './booleans';

export type ImageTraceQuality = 'fast' | 'high';

export interface ImageTraceOptions {
  mode: 'bw' | 'color';
  quality?: ImageTraceQuality; // 'fast' (512 px) | 'high' (1024 px)
  threshold?: number; // 0..255, default 140
  colors?: number; // 2..12, default 4
  invert?: boolean;
  simplify?: number; // 0.3..8, default 1.8
  ignoreWhite?: boolean;
}

export interface TracedVectorLayer {
  fill: string;
  subpaths: SubPath[];
  fillRule: 'evenodd';
}

export interface QuantizedPaletteSwatch {
  r: number;
  g: number;
  b: number;
  hex: string;
  count: number;
  weight: number;
}

function toHexChannel(n: number): string {
  return clamp(Math.round(n), 0, 255).toString(16).padStart(2, '0');
}

export function rgbToHex(r: number, g: number, b: number): string {
  return `#${toHexChannel(r)}${toHexChannel(g)}${toHexChannel(b)}`;
}

/** Перцептивная квадратичная дистанция (redmean) для устойчивой квантизации оттенков. */
function perceptualDistSq(
  r1: number,
  g1: number,
  b1: number,
  r2: number,
  g2: number,
  b2: number
): number {
  const rMean = (r1 + r2) * 0.5;
  const dr = r1 - r2;
  const dg = g1 - g2;
  const db = b1 - b2;
  return (
    ((512 + rMean) * dr * dr) / 256 +
    4 * dg * dg +
    ((767 - rMean) * db * db) / 256
  );
}

/**
 * Быстрый 3×3 билатеральный фильтр по непрозрачным пикселям:
 * сглаживает 8-битный дизеринг и шум сжатия внутри областей,
 * полностью сохраняя резкие границы объектов.
 */
function bilateralSmoothRgba(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  sigma = 22
): Uint8ClampedArray {
  if (width < 48 || height < 48) return rgba;
  const out = new Uint8ClampedArray(rgba.length);
  const invTwoSigmaSq = 1 / (2 * sigma * sigma);
  const maxDistSq = Math.round(sigma * sigma * 4.5);

  for (let y = 0; y < height; y += 1) {
    const y0 = Math.max(0, y - 1);
    const y1 = Math.min(height - 1, y + 1);
    for (let x = 0; x < width; x += 1) {
      const idx = (y * width + x) * 4;
      const a = rgba[idx + 3];
      out[idx + 3] = a;
      if (a < 128) {
        out[idx] = rgba[idx];
        out[idx + 1] = rgba[idx + 1];
        out[idx + 2] = rgba[idx + 2];
        continue;
      }

      const cr = rgba[idx];
      const cg = rgba[idx + 1];
      const cb = rgba[idx + 2];
      let sumR = cr * 2;
      let sumG = cg * 2;
      let sumB = cb * 2;
      let sumW = 2;

      const x0 = Math.max(0, x - 1);
      const x1 = Math.min(width - 1, x + 1);
      for (let ny = y0; ny <= y1; ny += 1) {
        const rowOff = ny * width;
        for (let nx = x0; nx <= x1; nx += 1) {
          if (nx === x && ny === y) continue;
          const nIdx = (rowOff + nx) * 4;
          if (rgba[nIdx + 3] < 128) continue;
          const nr = rgba[nIdx];
          const ng = rgba[nIdx + 1];
          const nb = rgba[nIdx + 2];
          const dr = nr - cr;
          const dg = ng - cg;
          const db = nb - cb;
          const distSq = dr * dr + dg * dg + db * db;
          if (distSq > maxDistSq) continue;
          const spatial = nx === x || ny === y ? 1.0 : 0.7;
          const w = spatial * Math.exp(-distSq * invTwoSigmaSq);
          sumR += nr * w;
          sumG += ng * w;
          sumB += nb * w;
          sumW += w;
        }
      }

      out[idx] = Math.round(sumR / sumW);
      out[idx + 1] = Math.round(sumG / sumW);
      out[idx + 2] = Math.round(sumB / sumW);
    }
  }
  return out;
}

/**
 * Детерминированная k-means квантизация видимых RGBA-пикселей (общая для Image Trace и ИИ-палитры).
 */
export function quantizeRgbaPixels(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  k: number
): {
  centers: Array<[number, number, number]>;
  swatches: QuantizedPaletteSwatch[];
  clusterMap: Int16Array;
} {
  const totalPixels = width * height;
  const clusterCount = clamp(Math.round(k), 1, 12);
  const clusterMap = new Int16Array(totalPixels).fill(-1);

  if (totalPixels === 0 || rgba.length < totalPixels * 4) {
    return { centers: [], swatches: [], clusterMap };
  }

  const opaqueIndices: number[] = [];
  for (let i = 0; i < totalPixels; i += 1) {
    if (rgba[i * 4 + 3] >= 128) {
      opaqueIndices.push(i);
    }
  }

  if (opaqueIndices.length === 0) {
    return { centers: [], swatches: [], clusterMap };
  }

  // 2D-стратифицированная выборка без строчного алиасинга;
  // на изображениях >= 24px дополнительно отбираем внутренние (не граничные AA) пиксели,
  // чтобы 1-2px сглаживания на стыке контрастных цветов не создавали ложный серый кластер
  const step = Math.max(1, Math.floor(Math.sqrt(totalPixels / 8192)));
  const allSamples: Array<[number, number, number]> = [];
  const interiorSamples: Array<[number, number, number]> = [];
  const filterEdges = width >= 24 && height >= 24;
  for (let y = 0; y < height; y += step) {
    const rowOff = y * width;
    for (let x = 0; x < width; x += step) {
      const idx = (rowOff + x) * 4;
      if (rgba[idx + 3] < 128) continue;
      const r = rgba[idx];
      const g = rgba[idx + 1];
      const b = rgba[idx + 2];
      const sample: [number, number, number] = [r, g, b];
      allSamples.push(sample);

      if (filterEdges && x > 0 && y > 0 && x + 1 < width && y + 1 < height) {
        const nL = idx - 4;
        const nR = idx + 4;
        const nU = idx - width * 4;
        const nD = idx + width * 4;
        let isEdge = false;
        const neighbors = [nL, nR, nU, nD];
        for (let ni = 0; ni < 4; ni += 1) {
          const nOff = neighbors[ni];
          if (rgba[nOff + 3] < 128) {
            isEdge = true;
            break;
          }
          const diff = Math.max(
            Math.abs(rgba[nOff] - r),
            Math.abs(rgba[nOff + 1] - g),
            Math.abs(rgba[nOff + 2] - b)
          );
          if (diff > 36) {
            isEdge = true;
            break;
          }
        }
        if (!isEdge) {
          interiorSamples.push(sample);
        }
      }
    }
  }
  const samples =
    interiorSamples.length >= Math.max(16, Math.floor(allSamples.length * 0.08))
      ? interiorSamples
      : allSamples;
  if (samples.length === 0) {
    for (const pixIdx of opaqueIndices) {
      const idx = pixIdx * 4;
      samples.push([rgba[idx], rgba[idx + 1], rgba[idx + 2]]);
      if (samples.length >= 4096) break;
    }
  }

  // Находим самый массовый квантованный цветовой бин как детерминированный первый центр
  // и строим гистограмму бинов (5 бит на канал), чтобы 1px-артефакты сглаживания не становились центрами
  const binCounts = new Map<number, { count: number; r: number; g: number; b: number }>();
  for (const s of samples) {
    const key = ((s[0] >> 3) << 10) | ((s[1] >> 3) << 5) | (s[2] >> 3);
    const prev = binCounts.get(key);
    if (prev) {
      prev.count += 1;
      prev.r += s[0];
      prev.g += s[1];
      prev.b += s[2];
    } else {
      binCounts.set(key, { count: 1, r: s[0], g: s[1], b: s[2] });
    }
  }
  const bins = Array.from(binCounts.values())
    .map((b) => ({
      count: b.count,
      r: b.r / b.count,
      g: b.g / b.count,
      b: b.b / b.count,
    }))
    .sort((a, b) => b.count - a.count);

  const actualK = Math.min(clusterCount, bins.length);
  const centers: Array<[number, number, number]> = [[bins[0].r, bins[0].g, bins[0].b]];

  // Детерминированная инициализация дальними перцептивными точками, взвешенная по sqrt(count),
  // чтобы редкие шумовые/AA-пиксели не перехватывали кластеры у основных цветов
  while (centers.length < actualK) {
    let bestBinIdx = 0;
    let bestScore = -1;
    for (let i = 0; i < bins.length; i += 1) {
      const bin = bins[i];
      let minDist = Infinity;
      for (const c of centers) {
        const d = perceptualDistSq(bin.r, bin.g, bin.b, c[0], c[1], c[2]);
        if (d < minDist) minDist = d;
      }
      const score = minDist * Math.sqrt(bin.count);
      if (score > bestScore) {
        bestScore = score;
        bestBinIdx = i;
      }
    }
    if (bestScore <= 1) break;
    const chosen = bins[bestBinIdx];
    centers.push([chosen.r, chosen.g, chosen.b]);
  }

  const kUsed = centers.length;

  // До 12 итераций k-means с ранним выходом при сходимости
  for (let iter = 0; iter < 12; iter += 1) {
    const sumR = new Float64Array(kUsed);
    const sumG = new Float64Array(kUsed);
    const sumB = new Float64Array(kUsed);
    const counts = new Uint32Array(kUsed);

    for (const s of samples) {
      let bestC = 0;
      let bestDist = Infinity;
      for (let c = 0; c < kUsed; c += 1) {
        const ctr = centers[c];
        const d = perceptualDistSq(s[0], s[1], s[2], ctr[0], ctr[1], ctr[2]);
        if (d < bestDist) {
          bestDist = d;
          bestC = c;
        }
      }
      sumR[bestC] += s[0];
      sumG[bestC] += s[1];
      sumB[bestC] += s[2];
      counts[bestC] += 1;
    }

    let maxShiftSq = 0;
    for (let c = 0; c < kUsed; c += 1) {
      if (counts[c] > 0) {
        const nr = sumR[c] / counts[c];
        const ng = sumG[c] / counts[c];
        const nb = sumB[c] / counts[c];
        const shift =
          (nr - centers[c][0]) ** 2 +
          (ng - centers[c][1]) ** 2 +
          (nb - centers[c][2]) ** 2;
        if (shift > maxShiftSq) maxShiftSq = shift;
        centers[c] = [nr, ng, nb];
      }
    }
    if (maxShiftSq < 0.25) break;
  }

  const fullCounts = new Uint32Array(kUsed);
  for (const pixIdx of opaqueIndices) {
    const off = pixIdx * 4;
    const r = rgba[off];
    const g = rgba[off + 1];
    const b = rgba[off + 2];
    let bestC = 0;
    let bestDist = Infinity;
    for (let c = 0; c < kUsed; c += 1) {
      const ctr = centers[c];
      const d = perceptualDistSq(r, g, b, ctr[0], ctr[1], ctr[2]);
      if (d < bestDist) {
        bestDist = d;
        bestC = c;
      }
    }
    clusterMap[pixIdx] = bestC;
    fullCounts[bestC] += 1;
  }

  const totalOpaque = opaqueIndices.length;
  const swatches: QuantizedPaletteSwatch[] = centers.map((ctr, idx) => ({
    r: Math.round(ctr[0]),
    g: Math.round(ctr[1]),
    b: Math.round(ctr[2]),
    hex: rgbToHex(ctr[0], ctr[1], ctr[2]),
    count: fullCounts[idx],
    weight: fullCounts[idx] / Math.max(1, totalOpaque),
  }));

  return { centers, swatches, clusterMap };
}

/**
 * Схлопывает почти неотличимые цветовые кластеры (например, слабый градиент
 * на тёмном фоне #1d1d1d vs #0e0e0e), убирая ложные горизонтальные швы квантизации.
 */
function consolidateCloseClusters(
  swatches: QuantizedPaletteSwatch[],
  clusterMap: Int16Array,
  minColorDist = 36,
  minWeight = 0.004
): { swatches: QuantizedPaletteSwatch[]; clusterMap: Int16Array } {
  if (swatches.length <= 1) return { swatches, clusterMap };
  const thresholdSq = minColorDist * minColorDist;

  // Сортируем по убыванию площади, чтобы доминирующий цвет поглощал близкие под-оттенки и мелкие AA-ореолы
  const order = swatches
    .map((sw, idx) => ({ sw, idx }))
    .sort((a, b) => b.sw.count - a.sw.count);

  const remap = new Int16Array(swatches.length).fill(-1);
  const merged: Array<{
    rSum: number;
    gSum: number;
    bSum: number;
    count: number;
    r: number;
    g: number;
    b: number;
  }> = [];

  for (const { sw, idx } of order) {
    if (sw.count === 0) continue;
    const isTinyNoise = merged.length > 0 && sw.weight < minWeight;
    let target = -1;
    let bestDistSq = isTinyNoise ? Infinity : thresholdSq;
    for (let m = 0; m < merged.length; m += 1) {
      const cur = merged[m];
      const dr = sw.r - cur.r;
      const dg = sw.g - cur.g;
      const db = sw.b - cur.b;
      const dSq = dr * dr + dg * dg + db * db;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        target = m;
      }
    }
    if (target >= 0) {
      const cur = merged[target];
      cur.rSum += sw.r * sw.count;
      cur.gSum += sw.g * sw.count;
      cur.bSum += sw.b * sw.count;
      cur.count += sw.count;
      cur.r = cur.rSum / cur.count;
      cur.g = cur.gSum / cur.count;
      cur.b = cur.bSum / cur.count;
      remap[idx] = target;
    } else {
      const nextId = merged.length;
      merged.push({
        rSum: sw.r * sw.count,
        gSum: sw.g * sw.count,
        bSum: sw.b * sw.count,
        count: sw.count,
        r: sw.r,
        g: sw.g,
        b: sw.b,
      });
      remap[idx] = nextId;
    }
  }

  if (merged.length === swatches.length) {
    return { swatches, clusterMap };
  }

  const nextMap = new Int16Array(clusterMap.length);
  let totalOpaque = 0;
  for (let i = 0; i < clusterMap.length; i += 1) {
    const oldC = clusterMap[i];
    if (oldC >= 0) {
      nextMap[i] = remap[oldC];
      totalOpaque += 1;
    } else {
      nextMap[i] = -1;
    }
  }

  const nextSwatches: QuantizedPaletteSwatch[] = merged.map((m) => ({
    r: Math.round(m.r),
    g: Math.round(m.g),
    b: Math.round(m.b),
    hex: rgbToHex(m.r, m.g, m.b),
    count: m.count,
    weight: m.count / Math.max(1, totalOpaque),
  }));

  return { swatches: nextSwatches, clusterMap: nextMap };
}

/** 3×3 мажоритарный фильтр карты кластеров: подавляет дизеринг-шум и 1px-вкрапления на стыках. */
function despeckleClusterMap(
  clusterMap: Int16Array,
  width: number,
  height: number,
  clusterCount: number,
  passes = 2
): Int16Array {
  if (width < 48 || height < 48 || clusterCount <= 1) return clusterMap;
  let cur: Int16Array = clusterMap;
  let next: Int16Array = new Int16Array(clusterMap.length);
  const hist = new Uint8Array(clusterCount);

  for (let pass = 0; pass < passes; pass += 1) {
    let changed = false;
    next.set(cur);
    for (let y = 1; y < height - 1; y += 1) {
      const row = y * width;
      for (let x = 1; x < width - 1; x += 1) {
        const idx = row + x;
        const self = cur[idx];
        if (self < 0) continue;

        hist.fill(0);
        let bestLabel = self;
        let bestCount = 0;
        let sameCount = 0;

        for (let dy = -1; dy <= 1; dy += 1) {
          const nRow = (y + dy) * width;
          for (let dx = -1; dx <= 1; dx += 1) {
            if (dx === 0 && dy === 0) continue;
            const lbl = cur[nRow + x + dx];
            if (lbl < 0) continue;
            if (lbl === self) sameCount += 1;
            const c = hist[lbl] + 1;
            hist[lbl] = c;
            if (c > bestCount) {
              bestCount = c;
              bestLabel = lbl;
            }
          }
        }

        if (bestLabel !== self && bestCount >= 5 && sameCount <= 2) {
          next[idx] = bestLabel;
          changed = true;
        }
      }
    }
    if (!changed) break;
    const tmp = cur;
    cur = next;
    next = tmp;
  }

  return cur;
}

/** 3×3 мажоритарный фильтр бинарной маски для Ч/Б режима. */
function despeckleBinaryMask(mask: Uint8Array, width: number, height: number): Uint8Array {
  if (width < 48 || height < 48) return mask;
  const out = new Uint8Array(mask);
  for (let y = 1; y < height - 1; y += 1) {
    const row = y * width;
    for (let x = 1; x < width - 1; x += 1) {
      const idx = row + x;
      const sum =
        mask[row - width + x - 1] +
        mask[row - width + x] +
        mask[row - width + x + 1] +
        mask[row + x - 1] +
        mask[row + x + 1] +
        mask[row + width + x - 1] +
        mask[row + width + x] +
        mask[row + width + x + 1];
      if (mask[idx] === 1 && sum <= 1) out[idx] = 0;
      else if (mask[idx] === 0 && sum >= 7) out[idx] = 1;
    }
  }
  return out;
}

/**
 * Заполняет внутренние «дыры» нижнего цветового слоя, которые полностью
 * перекрыты более верхними слоями (и не касаются прозрачного/белого фона).
 * Убирает микрозазоры на стыках фигур без искажения настоящих вырезов.
 */
function fillCoveredInteriorHoles(
  mask: Uint8Array,
  aboveCoverage: Uint8Array,
  width: number,
  height: number
): Uint8Array {
  const total = width * height;
  // Помечаем «незаполняемые» нули: все граничные нули и все нули, НЕ покрытые верхними слоями.
  const keepZero = new Uint8Array(total);
  const queue = new Int32Array(total);
  let head = 0;
  let tail = 0;

  const enqueue = (idx: number) => {
    if (keepZero[idx] === 0 && mask[idx] === 0) {
      keepZero[idx] = 1;
      queue[tail++] = idx;
    }
  };

  for (let x = 0; x < width; x += 1) {
    enqueue(x);
    enqueue((height - 1) * width + x);
  }
  for (let y = 0; y < height; y += 1) {
    enqueue(y * width);
    enqueue(y * width + width - 1);
  }
  for (let i = 0; i < total; i += 1) {
    if (mask[i] === 0 && aboveCoverage[i] === 0) {
      enqueue(i);
    }
  }

  while (head < tail) {
    const idx = queue[head++];
    const x = idx % width;
    const y = (idx - x) / width;
    if (x > 0) enqueue(idx - 1);
    if (x + 1 < width) enqueue(idx + 1);
    if (y > 0) enqueue(idx - width);
    if (y + 1 < height) enqueue(idx + width);
  }

  const out = new Uint8Array(mask);
  for (let i = 0; i < total; i += 1) {
    if (mask[i] === 0 && keepZero[i] === 0) {
      out[i] = 1;
    }
  }
  return out;
}

/**
 * Подсув (trapping/underlap) нижнего цветового слоя на 1 px строго под верхние слои
 * (`aboveCoverage === 1`): закрывает тонкие микрощели на стыках соседних оттенков,
 * не изменяя внешний силуэт, граничащий с фоном или прозрачностью.
 */
function trapMaskIntoUpperLayers(
  mask: Uint8Array,
  aboveCoverage: Uint8Array,
  width: number,
  height: number
): Uint8Array {
  const out = new Uint8Array(mask);
  for (let y = 0; y < height; y += 1) {
    const y0 = Math.max(0, y - 1);
    const y1 = Math.min(height - 1, y + 1);
    const row = y * width;
    for (let x = 0; x < width; x += 1) {
      const idx = row + x;
      if (mask[idx] === 1 || aboveCoverage[idx] === 0) continue;
      const x0 = Math.max(0, x - 1);
      const x1 = Math.min(width - 1, x + 1);
      let touchesSelf = false;
      for (let ny = y0; ny <= y1 && !touchesSelf; ny += 1) {
        const nRow = ny * width;
        for (let nx = x0; nx <= x1; nx += 1) {
          if (mask[nRow + nx] === 1) {
            touchesSelf = true;
            break;
          }
        }
      }
      if (touchesSelf) {
        out[idx] = 1;
      }
    }
  }
  return out;
}

function keyVertex(x: number, y: number): number {
  return (x & 0xffff) | ((y & 0xffff) << 16);
}

interface DirectedEdge {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  dx: number;
  dy: number;
  used: boolean;
}

function traceMaskLoops(
  mask: Uint8Array,
  width: number,
  height: number,
  minArea2 = 4
): Point2D[][] {
  const edges: DirectedEdge[] = [];
  const outgoing = new Map<number, DirectedEdge[]>();

  const pushEdge = (x0: number, y0: number, x1: number, y1: number) => {
    const edge: DirectedEdge = {
      x0,
      y0,
      x1,
      y1,
      dx: x1 - x0,
      dy: y1 - y0,
      used: false,
    };
    edges.push(edge);
    const k = keyVertex(x0, y0);
    const list = outgoing.get(k);
    if (list) list.push(edge);
    else outgoing.set(k, [edge]);
  };

  const filled = (x: number, y: number): boolean =>
    x >= 0 && y >= 0 && x < width && y < height && mask[y * width + x] === 1;

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (!filled(x, y)) continue;
      // Clockwise around foreground pixels in Y-down space
      if (!filled(x, y - 1)) pushEdge(x, y, x + 1, y);
      if (!filled(x + 1, y)) pushEdge(x + 1, y, x + 1, y + 1);
      if (!filled(x, y + 1)) pushEdge(x + 1, y + 1, x, y + 1);
      if (!filled(x - 1, y)) pushEdge(x, y + 1, x, y);
    }
  }

  const rawLoops: Point2D[][] = [];

  for (const startEdge of edges) {
    if (startEdge.used) continue;
    const loop: Point2D[] = [{ x: startEdge.x0, y: startEdge.y0 }];
    let cur = startEdge;
    cur.used = true;

    let guard = 0;
    const maxSteps = edges.length + 4;
    while ((cur.x1 !== startEdge.x0 || cur.y1 !== startEdge.y0) && guard < maxSteps) {
      guard += 1;
      loop.push({ x: cur.x1, y: cur.y1 });
      const candidates = outgoing.get(keyVertex(cur.x1, cur.y1))?.filter((e) => !e.used) ?? [];
      if (candidates.length === 0) break;

      let chosen = candidates[0];
      if (candidates.length > 1) {
        // Prefer right turn (in Y-down coords: cross product cur x cand < 0) to resolve saddle vertices cleanly
        const rightTurn = candidates.find(
          (cand) => cur.dx * cand.dy - cur.dy * cand.dx < 0
        );
        if (rightTurn) chosen = rightTurn;
      }

      chosen.used = true;
      cur = chosen;
    }

    if (loop.length >= 4) {
      let area2 = 0;
      for (let i = 0; i < loop.length; i += 1) {
        const a = loop[i];
        const b = loop[(i + 1) % loop.length];
        area2 += a.x * b.y - b.x * a.y;
      }
      if (Math.abs(area2) >= minArea2) {
        rawLoops.push(loop);
      }
    }
  }

  return rawLoops;
}

/**
 * Сглаживание замкнутой единичной пиксельной границы с ограничением смещения (±0.52 px)
 * и защитой острых углов: превращает пиксельную «лесенку» в ровные линии и плавные дуги
 * без усадки формы и без заваливания острых вершин.
 */
function relaxUnitPixelLoop(loop: Point2D[], isHighQuality = false): Point2D[] {
  const n = loop.length;
  if (n < 6) return loop;

  // Определяем жёсткие углы по макро-касательным на окне ±k шагов
  const k = Math.min(4, Math.max(2, Math.floor(n / 8)));
  const cornerCosThreshold = isHighQuality ? 0.58 : 0.52;
  const stiffness = new Float32Array(n);
  for (let i = 0; i < n; i += 1) {
    const prev = loop[(i - k + n) % n];
    const curr = loop[i];
    const next = loop[(i + k) % n];
    const v1x = curr.x - prev.x;
    const v1y = curr.y - prev.y;
    const v2x = next.x - curr.x;
    const v2y = next.y - curr.y;
    const len1 = Math.hypot(v1x, v1y);
    const len2 = Math.hypot(v2x, v2y);
    if (len1 > 1e-4 && len2 > 1e-4) {
      const cosA = clamp((v1x * v2x + v1y * v2y) / (len1 * len2), -1, 1);
      // Острые углы и вершины сохраняем почти неподвижными
      stiffness[i] = cosA < cornerCosThreshold ? 0.12 : 1.0;
    } else {
      stiffness[i] = 1.0;
    }
  }

  let cur = loop.map((p) => ({ x: p.x, y: p.y }));
  const maxDrift = isHighQuality ? 0.42 : 0.50;
  const passes = isHighQuality ? 4 : 5;

  for (let iter = 0; iter < passes; iter += 1) {
    const next = new Array<Point2D>(n);
    for (let i = 0; i < n; i += 1) {
      const prev = cur[(i - 1 + n) % n];
      const self = cur[i];
      const fwd = cur[(i + 1) % n];
      const w = 0.25 * stiffness[i];
      const tx = self.x + w * (prev.x + fwd.x - 2 * self.x);
      const ty = self.y + w * (prev.y + fwd.y - 2 * self.y);
      const orig = loop[i];
      next[i] = {
        x: clamp(tx, orig.x - maxDrift, orig.x + maxDrift),
        y: clamp(ty, orig.y - maxDrift, orig.y + maxDrift),
      };
    }
    cur = next;
  }

  return cur;
}

function pointSegmentDistSq(p: Point2D, a: Point2D, b: Point2D): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq <= 1e-10) {
    return (p.x - a.x) ** 2 + (p.y - a.y) ** 2;
  }
  const t = clamp(((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq, 0, 1);
  const px = a.x + dx * t;
  const py = a.y + dy * t;
  return (p.x - px) ** 2 + (p.y - py) ** 2;
}

function rdpOpen(pts: Point2D[], epsSq: number): Point2D[] {
  if (pts.length <= 2) return pts;
  const first = pts[0];
  const last = pts[pts.length - 1];
  let maxDistSq = -1;
  let splitIdx = -1;
  for (let i = 1; i < pts.length - 1; i += 1) {
    const dSq = pointSegmentDistSq(pts[i], first, last);
    if (dSq > maxDistSq) {
      maxDistSq = dSq;
      splitIdx = i;
    }
  }
  if (maxDistSq > epsSq && splitIdx > 0) {
    const left = rdpOpen(pts.slice(0, splitIdx + 1), epsSq);
    const right = rdpOpen(pts.slice(splitIdx), epsSq);
    return [...left.slice(0, -1), ...right];
  }
  return [first, last];
}

/** Замкнутое упрощение Дугласа–Пекера: схлопывает прямые края в идеальные отрезки. */
function simplifyClosedPolyline(pts: Point2D[], epsilon: number): Point2D[] {
  const n = pts.length;
  if (n <= 4) return pts;

  // Находим пару максимально удалённых вершин для стабильного разреза замкнутого контура
  let idxA = 0;
  let idxB = Math.floor(n / 2);
  let maxSpanSq = -1;
  const sampleStep = Math.max(1, Math.floor(n / 64));
  for (let i = 0; i < n; i += sampleStep) {
    for (let j = i + 1; j < n; j += sampleStep) {
      const dSq = (pts[i].x - pts[j].x) ** 2 + (pts[i].y - pts[j].y) ** 2;
      if (dSq > maxSpanSq) {
        maxSpanSq = dSq;
        idxA = i;
        idxB = j;
      }
    }
  }
  if (idxA === idxB) return pts;

  const epsSq = epsilon * epsilon;
  const chain1 = pts.slice(idxA, idxB + 1);
  const chain2 = [...pts.slice(idxB), ...pts.slice(0, idxA + 1)];
  const s1 = rdpOpen(chain1, epsSq);
  const s2 = rdpOpen(chain2, epsSq);
  const combined = [...s1.slice(0, -1), ...s2.slice(0, -1)];
  return combined.length >= 3 ? combined : pts;
}

/** Определяет индексы реальных острых углов в упрощённом полигоне. */
function detectSharpCornerIndices(pts: Point2D[]): number[] {
  const n = pts.length;
  if (n < 3) return [];
  const corners: number[] = [];
  for (let i = 0; i < n; i += 1) {
    const prev = pts[(i - 1 + n) % n];
    const curr = pts[i];
    const next = pts[(i + 1) % n];
    const v1x = curr.x - prev.x;
    const v1y = curr.y - prev.y;
    const v2x = next.x - curr.x;
    const v2y = next.y - curr.y;
    const len1 = Math.hypot(v1x, v1y);
    const len2 = Math.hypot(v2x, v2y);
    if (len1 < 1e-4 || len2 < 1e-4) continue;
    const cosTurn = clamp((v1x * v2x + v1y * v2y) / (len1 * len2), -1, 1);
    // Угол поворота > ~52° (cos < 0.62) считается углом; на очень коротких сегментах требуем более резкий поворот (> 72°)
    const minEdge = Math.min(len1, len2);
    const thresholdCos = minEdge >= 2.2 ? 0.62 : 0.31;
    if (cosTurn < thresholdCos) {
      corners.push(i);
    }
  }
  return corners;
}

function fitChainToAnchors(
  scope: paper.PaperScope,
  chain: Point2D[],
  closed: boolean,
  fitTolerance: number
): AnchorPoint[] {
  if (chain.length < 2) return [];
  if (!closed && chain.length === 2) {
    return [
      {
        x: chain[0].x,
        y: chain[0].y,
        handleIn: { x: 0, y: 0 },
        handleOut: { x: 0, y: 0 },
        smooth: false,
      },
      {
        x: chain[1].x,
        y: chain[1].y,
        handleIn: { x: 0, y: 0 },
        handleOut: { x: 0, y: 0 },
        smooth: false,
      },
    ];
  }

  const path = new scope.Path({
    segments: chain.map((p) => new scope.Point(p.x, p.y)),
    closed,
    applyMatrix: false,
    insert: false,
  });
  if (path.segments.length > 2 && fitTolerance > 0.05) {
    path.simplify(fitTolerance);
  }
  const sp = extractSubPath(path);
  return sp ? sp.anchors : [];
}

/**
 * Защита от патологических вылетов усиков Безье (overshoot), возникающих при
 * подгонке кривых через Paper.js simplify() на стыках прямых и дуг:
 * ограничивает длину каждого усика до 0.65 длины хорды и обнуляет обратные петли.
 */
function clampOvershootHandles(anchors: AnchorPoint[]): AnchorPoint[] {
  const n = anchors.length;
  if (n < 2) return anchors;

  for (let i = 0; i < n; i += 1) {
    const a = anchors[i];
    const b = anchors[(i + 1) % n];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const chord = Math.hypot(dx, dy);

    if (chord <= 1e-4) {
      a.handleOut = { x: 0, y: 0 };
      b.handleIn = { x: 0, y: 0 };
      continue;
    }

    const ux = dx / chord;
    const uy = dy / chord;
    const maxLen = chord * 0.65;

    const outLen = Math.hypot(a.handleOut.x, a.handleOut.y);
    if (outLen > 1e-4) {
      const projOut = a.handleOut.x * ux + a.handleOut.y * uy;
      if (projOut < -outLen * 0.25) {
        a.handleOut = { x: 0, y: 0 };
        a.smooth = false;
      } else if (outLen > maxLen) {
        const s = maxLen / outLen;
        a.handleOut = { x: a.handleOut.x * s, y: a.handleOut.y * s };
      }
    }

    const inLen = Math.hypot(b.handleIn.x, b.handleIn.y);
    if (inLen > 1e-4) {
      const projIn = b.handleIn.x * -ux + b.handleIn.y * -uy;
      if (projIn < -inLen * 0.25) {
        b.handleIn = { x: 0, y: 0 };
        b.smooth = false;
      } else if (inLen > maxLen) {
        const s = maxLen / inLen;
        b.handleIn = { x: b.handleIn.x * s, y: b.handleIn.y * s };
      }
    }
  }

  return anchors;
}

function loopsToSubPaths(
  loops: Point2D[][],
  imgWidth: number,
  imgHeight: number,
  targetWidth: number,
  targetHeight: number,
  simplifyTolerance: number,
  quality: ImageTraceQuality = 'fast'
): SubPath[] {
  if (loops.length === 0) return [];
  const isHigh = quality === 'high';
  const sx = targetWidth / Math.max(1, imgWidth);
  const sy = targetHeight / Math.max(1, imgHeight);
  const avgScale = (sx + sy) * 0.5;
  const halfW = targetWidth / 2;
  const halfH = targetHeight / 2;

  // Эпсилон для RDP в пикселях исходной трассировки: убирает микролесенку, сохраняет дуги
  const rdpEpsPx = isHigh
    ? clamp(0.22 + simplifyTolerance * 0.1, 0.2, 0.85)
    : clamp(0.45 + simplifyTolerance * 0.16, 0.4, 1.4);
  // Точность подгонки Безье в целевых координатах (без чрезмерного ослабления, вызывающего вылеты)
  const bezierTol = isHigh
    ? clamp(simplifyTolerance * 0.45 * Math.max(0.5, Math.min(1.4, avgScale)), 0.18, 2.2)
    : clamp(simplifyTolerance * Math.max(0.6, Math.min(1.8, avgScale)), 0.3, 4.5);
  const straightEdgeMinPx = isHigh ? 10 : 14;

  return withHeadlessProject((scope) => {
    const out: SubPath[] = [];
    for (const rawLoop of loops) {
      const relaxed = relaxUnitPixelLoop(rawLoop, isHigh);
      const polyPx = simplifyClosedPolyline(relaxed, rdpEpsPx);
      if (polyPx.length < 3) continue;

      const n = polyPx.length;
      const splitSet = new Set<number>(detectSharpCornerIndices(polyPx));
      const straightEdgeStarts = new Set<number>();

      // Выделяем длинные прямые стороны (например, грани сквиркла или ровные полосы),
      // чтобы Paper.js simplify() не смешивал 200px прямую и 6px дугу в одну кривую с вылетом усика
      for (let i = 0; i < n; i += 1) {
        const a = polyPx[i];
        const b = polyPx[(i + 1) % n];
        if (Math.hypot(b.x - a.x, b.y - a.y) >= straightEdgeMinPx) {
          straightEdgeStarts.add(i);
          splitSet.add(i);
          splitSet.add((i + 1) % n);
        }
      }

      const toTarget = (p: Point2D): Point2D => ({
        x: p.x * sx - halfW,
        y: p.y * sy - halfH,
      });

      const splitIndices = Array.from(splitSet).sort((a, b) => a - b);

      // Защита от пограничного случая с 1 точкой разреза: добавляем дальнюю противоположную вершину
      if (splitIndices.length === 1) {
        const anchorIdx = splitIndices[0];
        let bestOpp = (anchorIdx + Math.floor(n / 2)) % n;
        let bestDistSq = -1;
        for (let i = 0; i < n; i += 1) {
          if (i === anchorIdx) continue;
          const dSq =
            (polyPx[i].x - polyPx[anchorIdx].x) ** 2 +
            (polyPx[i].y - polyPx[anchorIdx].y) ** 2;
          if (dSq > bestDistSq) {
            bestDistSq = dSq;
            bestOpp = i;
          }
        }
        splitIndices.push(bestOpp);
        splitIndices.sort((a, b) => a - b);
      }

      if (splitIndices.length === 0) {
        const anchors = clampOvershootHandles(
          fitChainToAnchors(scope, polyPx.map(toTarget), true, bezierTol)
        );
        if (anchors.length >= 2) {
          out.push({ closed: true, anchors });
        }
        continue;
      }

      // Разбиваем замкнутый контур по углам и границам прямых участков и подбираем кривые независимо
      const mergedAnchors: AnchorPoint[] = [];
      const splitCount = splitIndices.length;

      for (let c = 0; c < splitCount; c += 1) {
        const startIdx = splitIndices[c];
        const endIdx = splitIndices[(c + 1) % splitCount];
        const isSingleStraightEdge =
          straightEdgeStarts.has(startIdx) && (startIdx + 1) % n === endIdx;

        let fitted: AnchorPoint[];
        if (isSingleStraightEdge) {
          const p0 = toTarget(polyPx[startIdx]);
          const p1 = toTarget(polyPx[endIdx]);
          fitted = [
            {
              x: p0.x,
              y: p0.y,
              handleIn: { x: 0, y: 0 },
              handleOut: { x: 0, y: 0 },
              smooth: false,
            },
            {
              x: p1.x,
              y: p1.y,
              handleIn: { x: 0, y: 0 },
              handleOut: { x: 0, y: 0 },
              smooth: false,
            },
          ];
        } else {
          const chainPx: Point2D[] = [];
          let idx = startIdx;
          let guard = 0;
          while (guard <= n) {
            chainPx.push(polyPx[idx]);
            if (idx === endIdx && chainPx.length > 1) break;
            idx = (idx + 1) % n;
            guard += 1;
          }
          if (chainPx.length < 2) continue;

          fitted = fitChainToAnchors(
            scope,
            chainPx.map(toTarget),
            false,
            bezierTol
          );
        }
        if (fitted.length < 2) continue;

        if (mergedAnchors.length === 0) {
          mergedAnchors.push(...fitted);
        } else {
          // Сшиваем стык: handleIn от предыдущей ветки + handleOut от новой
          const seam = mergedAnchors[mergedAnchors.length - 1];
          seam.handleOut = { ...fitted[0].handleOut };
          seam.smooth = false;
          for (let j = 1; j < fitted.length; j += 1) {
            mergedAnchors.push(fitted[j]);
          }
        }
      }

      // Сшиваем последний узел с первым (замкнутый цикл)
      if (mergedAnchors.length >= 3) {
        const last = mergedAnchors.pop()!;
        mergedAnchors[0].handleIn = { ...last.handleIn };
        mergedAnchors[0].smooth = false;
        out.push({ closed: true, anchors: clampOvershootHandles(mergedAnchors) });
      }
    }
    return out;
  });
}

function maskAreaCount(mask: Uint8Array): number {
  let count = 0;
  for (let i = 0; i < mask.length; i += 1) count += mask[i];
  return count;
}

export function traceRgbaToVectorPaths(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  targetWidth: number,
  targetHeight: number,
  options?: Partial<ImageTraceOptions>
): TracedVectorLayer[] {
  const mode = options?.mode ?? 'bw';
  const quality: ImageTraceQuality = options?.quality === 'high' ? 'high' : 'fast';
  const isHigh = quality === 'high';
  const threshold = clamp(options?.threshold ?? 140, 1, 254);
  const invert = Boolean(options?.invert);
  const simplifyTolerance = clamp(options?.simplify ?? 1.8, 0.2, 12);
  const ignoreWhite = options?.ignoreWhite !== false;
  const totalPixels = width * height;
  if (totalPixels === 0 || rgba.length < totalPixels * 4) return [];

  const filteredRgba = bilateralSmoothRgba(rgba, width, height, isHigh ? 14 : 22);
  const minArea2 = Math.max(4, Math.floor(totalPixels / (isHigh ? 36000 : 14000)) * 2);

  if (mode === 'bw') {
    const rawMask = new Uint8Array(totalPixels);
    for (let i = 0; i < totalPixels; i += 1) {
      const off = i * 4;
      if (filteredRgba[off + 3] < 128) continue;
      const lum =
        0.2126 * filteredRgba[off] +
        0.7152 * filteredRgba[off + 1] +
        0.0722 * filteredRgba[off + 2];
      const hit = invert ? lum > threshold : lum < threshold;
      if (hit) rawMask[i] = 1;
    }
    const mask = despeckleBinaryMask(rawMask, width, height);
    const loops = traceMaskLoops(mask, width, height, minArea2);
    const subpaths = loopsToSubPaths(
      loops,
      width,
      height,
      targetWidth,
      targetHeight,
      simplifyTolerance,
      quality
    );
    if (subpaths.length === 0) return [];
    return [
      {
        fill: invert ? '#ffffff' : '#1c1b1a',
        subpaths,
        fillRule: 'evenodd',
      },
    ];
  }

  const k = clamp(Math.round(options?.colors ?? 4), 2, 12);
  const quantized = quantizeRgbaPixels(filteredRgba, width, height, k);
  if (quantized.swatches.length === 0) return [];

  const consolidated = consolidateCloseClusters(
    quantized.swatches,
    quantized.clusterMap,
    isHigh ? 18 : 32,
    isHigh ? 0.002 : 0.004
  );
  const swatches = consolidated.swatches;
  const clusterMap = despeckleClusterMap(
    consolidated.clusterMap,
    width,
    height,
    swatches.length,
    isHigh ? 1 : 2
  );

  // При ignoreWhite отсекаем только связный с краем изображения почти белый фон,
  // сохраняя белые элементы внутри тёмных фигур (например, белую эмблему на тёмной иконке на белом JPEG-фоне)
  const borderWhiteBg = new Uint8Array(totalPixels);
  if (ignoreWhite) {
    const isNearWhiteCluster = new Uint8Array(swatches.length);
    for (let c = 0; c < swatches.length; c += 1) {
      const sw = swatches[c];
      if (sw.r >= 242 && sw.g >= 242 && sw.b >= 242) {
        isNearWhiteCluster[c] = 1;
      }
    }
    const q = new Int32Array(totalPixels);
    let qHead = 0;
    let qTail = 0;
    const trySeed = (idx: number) => {
      if (borderWhiteBg[idx] === 1) return;
      const c = clusterMap[idx];
      if (c >= 0 && isNearWhiteCluster[c] === 1) {
        borderWhiteBg[idx] = 1;
        q[qTail++] = idx;
      }
    };
    for (let x = 0; x < width; x += 1) {
      trySeed(x);
      trySeed((height - 1) * width + x);
    }
    for (let y = 0; y < height; y += 1) {
      trySeed(y * width);
      trySeed(y * width + width - 1);
    }
    while (qHead < qTail) {
      const idx = q[qHead++];
      const x = idx % width;
      const y = (idx - x) / width;
      if (x > 0) trySeed(idx - 1);
      if (x + 1 < width) trySeed(idx + 1);
      if (y > 0) trySeed(idx - width);
      if (y + 1 < height) trySeed(idx + width);
    }
  }

  const candidates: Array<{ area: number; fill: string; mask: Uint8Array }> = [];
  for (let c = 0; c < swatches.length; c += 1) {
    const sw = swatches[c];
    const mask = new Uint8Array(totalPixels);
    for (let i = 0; i < totalPixels; i += 1) {
      if (clusterMap[i] === c && borderWhiteBg[i] === 0) mask[i] = 1;
    }
    const area = maskAreaCount(mask);
    if (area < 2) continue;
    candidates.push({ area, fill: sw.hex, mask });
  }

  // Draw largest regions first (bottom), small details on top
  candidates.sort((a, b) => b.area - a.area);

  // Накопительное покрытие верхних слоёв для бесшовного наложения (без щелей и дыр под верхними фигурами)
  const aboveCoverages: Uint8Array[] = new Array(candidates.length);
  let runningAbove = new Uint8Array(totalPixels);
  for (let i = candidates.length - 1; i >= 0; i -= 1) {
    aboveCoverages[i] = runningAbove;
    if (i > 0) {
      const nextAbove = new Uint8Array(runningAbove);
      const curMask = candidates[i].mask;
      for (let p = 0; p < totalPixels; p += 1) {
        if (curMask[p] === 1) nextAbove[p] = 1;
      }
      runningAbove = nextAbove;
    }
  }

  const out: TracedVectorLayer[] = [];
  for (let i = 0; i < candidates.length; i += 1) {
    const item = candidates[i];
    let effectiveMask = item.mask;
    if (i === 0 && candidates.length > 1) {
      // Нижний базовый слой охватывает весь передний план под верхними цветами — полностью исключает швы между ними
      const baseMask = new Uint8Array(item.mask);
      const above = aboveCoverages[0];
      for (let p = 0; p < totalPixels; p += 1) {
        if (above[p] === 1) baseMask[p] = 1;
      }
      effectiveMask = baseMask;
    } else if (i < candidates.length - 1) {
      const holesFilled = fillCoveredInteriorHoles(
        item.mask,
        aboveCoverages[i],
        width,
        height
      );
      effectiveMask = trapMaskIntoUpperLayers(
        holesFilled,
        aboveCoverages[i],
        width,
        height
      );
    }
    const loops = traceMaskLoops(effectiveMask, width, height, minArea2);
    const subpaths = loopsToSubPaths(
      loops,
      width,
      height,
      targetWidth,
      targetHeight,
      simplifyTolerance,
      quality
    );
    if (subpaths.length > 0) {
      out.push({
        fill: item.fill,
        subpaths,
        fillRule: 'evenodd',
      });
    }
  }
  return out;
}

export function rasterizeImageAssetToRgba(
  assetId: string,
  maxDim = 512,
  crop?: ImageCrop
): { data: Uint8ClampedArray; width: number; height: number } | null {
  const img = getAssetImageElement(assetId);
  if (!img || typeof document === 'undefined') return null;
  const nw = Math.max(1, img.naturalWidth || img.width || 1);
  const nh = Math.max(1, img.naturalHeight || img.height || 1);

  const sx = crop ? clamp(crop.x, 0, 1) * nw : 0;
  const sy = crop ? clamp(crop.y, 0, 1) * nh : 0;
  const sw = crop ? Math.max(1, clamp(crop.width, 1e-4, 1) * nw) : nw;
  const sh = crop ? Math.max(1, clamp(crop.height, 1e-4, 1) * nh) : nh;

  const scale = Math.min(1, maxDim / Math.max(sw, sh));
  const w = Math.max(1, Math.round(sw * scale));
  const h = Math.max(1, Math.round(sh * scale));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, w, h);
  const imgData = ctx.getImageData(0, 0, w, h);
  return { data: imgData.data, width: w, height: h };
}
