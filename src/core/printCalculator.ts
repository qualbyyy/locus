export interface PrintFormatPreset {
  id: string;
  label: string;
  widthMm: number;
  heightMm: number;
  defaultBleedMm: number;
  category: 'print' | 'social';
}

export const PRINT_FORMAT_PRESETS: PrintFormatPreset[] = [
  { id: 'card', label: 'Визитка (РФ)', widthMm: 90, heightMm: 50, defaultBleedMm: 3, category: 'print' },
  { id: 'card-eu', label: 'Визитка (EU)', widthMm: 85, heightMm: 55, defaultBleedMm: 3, category: 'print' },
  { id: 'euro', label: 'Еврофлаер', widthMm: 210, heightMm: 99, defaultBleedMm: 3, category: 'print' },
  { id: 'a6', label: 'A6 (открытка)', widthMm: 105, heightMm: 148, defaultBleedMm: 3, category: 'print' },
  { id: 'a5', label: 'A5 (листовка)', widthMm: 148, heightMm: 210, defaultBleedMm: 3, category: 'print' },
  { id: 'a4', label: 'A4', widthMm: 210, heightMm: 297, defaultBleedMm: 3, category: 'print' },
  { id: 'a3', label: 'A3 (плакат)', widthMm: 297, heightMm: 420, defaultBleedMm: 3, category: 'print' },
];

export const SHEET_PRESETS: Array<{ id: string; label: string; widthMm: number; heightMm: number }> = [
  { id: 'sra3', label: 'SRA3 (450×320)', widthMm: 450, heightMm: 320 },
  { id: 'a3', label: 'A3 (420×297)', widthMm: 420, heightMm: 297 },
  { id: 'a4', label: 'A4 (297×210)', widthMm: 297, heightMm: 210 },
  { id: 'b2', label: 'B2 (707×500)', widthMm: 707, heightMm: 500 },
];

export function mmToPx(mm: number, dpi: number): number {
  if (!Number.isFinite(mm) || !Number.isFinite(dpi) || dpi <= 0) return 0;
  return Math.round((mm / 25.4) * dpi);
}

export function pxToMm(px: number, dpi: number): number {
  if (!Number.isFinite(px) || !Number.isFinite(dpi) || dpi <= 0) return 0;
  return Number(((px / dpi) * 25.4).toFixed(1));
}

export interface ImpositionInput {
  sheetWidthMm: number;
  sheetHeightMm: number;
  itemWidthMm: number;
  itemHeightMm: number;
  bleedMm: number;
  gapMm: number;
  sheetMarginMm: number;
}

export interface ImpositionResult {
  count: number;
  cols: number;
  rows: number;
  rotated: boolean;
  cellWidthMm: number;
  cellHeightMm: number;
  offsetXMm: number;
  offsetYMm: number;
  efficiencyPercent: number;
}

function solveOrientation(
  usableW: number,
  usableH: number,
  cellW: number,
  cellH: number,
  gap: number
): { cols: number; rows: number } {
  if (usableW <= 0 || usableH <= 0 || cellW <= 0 || cellH <= 0) {
    return { cols: 0, rows: 0 };
  }
  const cols = Math.floor((usableW + gap) / (cellW + gap));
  const rows = Math.floor((usableH + gap) / (cellH + gap));
  return {
    cols: Math.max(0, cols),
    rows: Math.max(0, rows),
  };
}

export function calculateImposition(input: ImpositionInput): ImpositionResult {
  const sheetW = Math.max(0, input.sheetWidthMm);
  const sheetH = Math.max(0, input.sheetHeightMm);
  const margin = Math.max(0, input.sheetMarginMm);
  const gap = Math.max(0, input.gapMm);
  const bleed = Math.max(0, input.bleedMm);
  const itemW = Math.max(0, input.itemWidthMm);
  const itemH = Math.max(0, input.itemHeightMm);

  const usableW = sheetW - margin * 2;
  const usableH = sheetH - margin * 2;
  const baseW = itemW + bleed * 2;
  const baseH = itemH + bleed * 2;

  const normal = solveOrientation(usableW, usableH, baseW, baseH, gap);
  const normalCount = normal.cols * normal.rows;

  const rot = solveOrientation(usableW, usableH, baseH, baseW, gap);
  const rotCount = rot.cols * rot.rows;

  const rotated = rotCount > normalCount;
  const cols = rotated ? rot.cols : normal.cols;
  const rows = rotated ? rot.rows : normal.rows;
  const cellWidthMm = rotated ? baseH : baseW;
  const cellHeightMm = rotated ? baseW : baseH;
  const count = cols * rows;

  const gridW = cols > 0 ? cols * cellWidthMm + (cols - 1) * gap : 0;
  const gridH = rows > 0 ? rows * cellHeightMm + (rows - 1) * gap : 0;
  const offsetXMm = (sheetW - gridW) / 2;
  const offsetYMm = (sheetH - gridH) / 2;

  const sheetArea = sheetW * sheetH;
  const usedArea = count * itemW * itemH;
  const efficiencyPercent =
    sheetArea > 0 ? Math.min(100, Math.round((usedArea / sheetArea) * 100)) : 0;

  return {
    count,
    cols,
    rows,
    rotated,
    cellWidthMm,
    cellHeightMm,
    offsetXMm,
    offsetYMm,
    efficiencyPercent,
  };
}

export interface DpiCheckResult {
  dpiX: number;
  dpiY: number;
  effectiveDpi: number;
  verdict: 'excellent' | 'acceptable' | 'low';
  label: string;
}

export function evaluateImageDpi(
  imageWidthPx: number,
  imageHeightPx: number,
  targetWidthMm: number,
  targetHeightMm: number
): DpiCheckResult {
  const safeW = Math.max(1, targetWidthMm);
  const safeH = Math.max(1, targetHeightMm);
  const dpiX = Math.round((Math.max(0, imageWidthPx) / safeW) * 25.4);
  const dpiY = Math.round((Math.max(0, imageHeightPx) / safeH) * 25.4);
  const effectiveDpi = Math.min(dpiX, dpiY);

  if (effectiveDpi >= 300) {
    return {
      dpiX,
      dpiY,
      effectiveDpi,
      verdict: 'excellent',
      label: 'Отлично для полиграфии (≥ 300 DPI)',
    };
  }
  if (effectiveDpi >= 150) {
    return {
      dpiX,
      dpiY,
      effectiveDpi,
      verdict: 'acceptable',
      label: 'Подойдёт для плаката/широкоформата (150–299 DPI)',
    };
  }
  return {
    dpiX,
    dpiY,
    effectiveDpi,
    verdict: 'low',
    label: 'Низкое качество для печати (< 150 DPI)',
  };
}
