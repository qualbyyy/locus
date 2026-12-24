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

function solveOrientationUm(
  usableWUm: number,
  usableHUm: number,
  cellWUm: number,
  cellHUm: number,
  gapUm: number
): { cols: number; rows: number } {
  if (usableWUm <= 0 || usableHUm <= 0 || cellWUm <= 0 || cellHUm <= 0) {
    return { cols: 0, rows: 0 };
  }
  const cols = Math.floor((usableWUm + gapUm) / (cellWUm + gapUm));
  const rows = Math.floor((usableHUm + gapUm) / (cellHUm + gapUm));
  return {
    cols: Math.max(0, cols),
    rows: Math.max(0, rows),
  };
}

export function calculateImposition(input: ImpositionInput): ImpositionResult {
  const empty: ImpositionResult = {
    count: 0,
    cols: 0,
    rows: 0,
    rotated: false,
    cellWidthMm: 0,
    cellHeightMm: 0,
    offsetXMm: 0,
    offsetYMm: 0,
    efficiencyPercent: 0,
  };
  if (
    !Number.isFinite(input.sheetWidthMm) ||
    !Number.isFinite(input.sheetHeightMm) ||
    !Number.isFinite(input.itemWidthMm) ||
    !Number.isFinite(input.itemHeightMm) ||
    !Number.isFinite(input.bleedMm) ||
    !Number.isFinite(input.gapMm) ||
    !Number.isFinite(input.sheetMarginMm)
  ) {
    return empty;
  }
  const sheetW = input.sheetWidthMm;
  const sheetH = input.sheetHeightMm;
  const itemW = input.itemWidthMm;
  const itemH = input.itemHeightMm;
  if (sheetW <= 0 || sheetH <= 0 || itemW <= 0 || itemH <= 0) {
    return empty;
  }

  // Convert mm to integer micrometers to eliminate IEEE-754 truncation loss
  // (e.g. 297 / (148.3 + 0.4) -> 1.9999999999999996 -> 1).
  const toUm = (mm: number) => Math.round(mm * 1000);
  const sheetWUm = toUm(sheetW);
  const sheetHUm = toUm(sheetH);
  const marginUm = toUm(Math.max(0, input.sheetMarginMm));
  const gapUm = toUm(Math.max(0, input.gapMm));
  const bleedUm = toUm(Math.max(0, input.bleedMm));
  const baseWUm = toUm(itemW) + bleedUm * 2;
  const baseHUm = toUm(itemH) + bleedUm * 2;

  const usableWUm = sheetWUm - marginUm * 2;
  const usableHUm = sheetHUm - marginUm * 2;

  const normal = solveOrientationUm(usableWUm, usableHUm, baseWUm, baseHUm, gapUm);
  const normalCount = normal.cols * normal.rows;

  const rot = solveOrientationUm(usableWUm, usableHUm, baseHUm, baseWUm, gapUm);
  const rotCount = rot.cols * rot.rows;

  const rotated = rotCount > normalCount;
  const cols = rotated ? rot.cols : normal.cols;
  const rows = rotated ? rot.rows : normal.rows;
  const cellWidthMm = (rotated ? baseHUm : baseWUm) / 1000;
  const cellHeightMm = (rotated ? baseWUm : baseHUm) / 1000;
  const count = cols * rows;
  const gap = gapUm / 1000;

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
  if (
    !Number.isFinite(imageWidthPx) ||
    !Number.isFinite(imageHeightPx) ||
    !Number.isFinite(targetWidthMm) ||
    !Number.isFinite(targetHeightMm) ||
    imageWidthPx <= 0 ||
    imageHeightPx <= 0 ||
    targetWidthMm <= 0 ||
    targetHeightMm <= 0
  ) {
    return {
      dpiX: 0,
      dpiY: 0,
      effectiveDpi: 0,
      verdict: 'low',
      label: 'Укажите положительные размеры фото и печати',
    };
  }
  const rawDpiX = (imageWidthPx / targetWidthMm) * 25.4;
  const rawDpiY = (imageHeightPx / targetHeightMm) * 25.4;
  const rawMinDpi = Math.min(rawDpiX, rawDpiY);
  const dpiX = Math.round(rawDpiX);
  const dpiY = Math.round(rawDpiY);
  const effectiveDpi = Math.round(rawMinDpi);

  if (rawMinDpi >= 300) {
    return {
      dpiX,
      dpiY,
      effectiveDpi,
      verdict: 'excellent',
      label: 'Отлично для полиграфии (≥ 300 DPI)',
    };
  }
  if (rawMinDpi >= 150) {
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
