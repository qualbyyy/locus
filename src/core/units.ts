import type { DocumentUnit } from './types';

export const MM_PER_INCH = 25.4;
export const PT_PER_INCH = 72;

export function safeDpi(dpi: number | undefined): number {
  return typeof dpi === 'number' && Number.isFinite(dpi) && dpi > 0 ? dpi : 72;
}

export function mmToPx(mm: number, dpi: number): number {
  if (!Number.isFinite(mm)) return 0;
  return (mm * safeDpi(dpi)) / MM_PER_INCH;
}

export function pxToMm(px: number, dpi: number): number {
  if (!Number.isFinite(px)) return 0;
  return (px * MM_PER_INCH) / safeDpi(dpi);
}

export function cmToPx(cm: number, dpi: number): number {
  return mmToPx(cm * 10, dpi);
}

export function pxToCm(px: number, dpi: number): number {
  return pxToMm(px, dpi) / 10;
}

export function mmToPt(mm: number): number {
  if (!Number.isFinite(mm)) return 0;
  return (mm * PT_PER_INCH) / MM_PER_INCH;
}

export function pxToUnit(px: number, unit: DocumentUnit, dpi: number): number {
  switch (unit) {
    case 'mm':
      return pxToMm(px, dpi);
    case 'cm':
      return pxToCm(px, dpi);
    case 'px':
    default:
      return Number.isFinite(px) ? px : 0;
  }
}

export function unitToPx(value: number, unit: DocumentUnit, dpi: number): number {
  switch (unit) {
    case 'mm':
      return mmToPx(value, dpi);
    case 'cm':
      return cmToPx(value, dpi);
    case 'px':
    default:
      return Number.isFinite(value) ? value : 0;
  }
}

export function getUnitLabel(unit: DocumentUnit): string {
  switch (unit) {
    case 'mm':
      return 'мм';
    case 'cm':
      return 'см';
    case 'px':
    default:
      return 'px';
  }
}

export function formatUnitValue(px: number, unit: DocumentUnit, dpi: number): string {
  const val = pxToUnit(px, unit, dpi);
  if (unit === 'px') {
    return String(Math.round(val));
  }
  const decimals = unit === 'cm' ? 2 : 1;
  const rounded = Number(val.toFixed(decimals));
  return Object.is(rounded, -0) ? '0' : String(rounded);
}

export function formatDimensions(
  widthPx: number,
  heightPx: number,
  unit: DocumentUnit,
  dpi: number
): string {
  return `${formatUnitValue(widthPx, unit, dpi)} × ${formatUnitValue(heightPx, unit, dpi)} ${getUnitLabel(unit)}`;
}

const PX_RULER_STEPS = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000, 5000];
const METRIC_RULER_STEPS = [
  0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000,
];

export function getRulerStepForUnit(
  pxPerUnit: number,
  unit: DocumentUnit
): { step: number; subdivisions: number } {
  const safeScale = Math.max(1e-4, pxPerUnit);
  const steps = unit === 'px' ? PX_RULER_STEPS : METRIC_RULER_STEPS;
  let chosen = steps[steps.length - 1];
  for (const step of steps) {
    if (step * safeScale >= 56) {
      chosen = step;
      break;
    }
  }
  const sig = String(chosen).replace(/^0\.?0*/, '').replace(/\./g, '');
  const subdivisions = sig.startsWith('2') && !sig.startsWith('25') ? 4 : 5;
  return { step: chosen, subdivisions };
}
