import { describe, expect, it } from 'vitest';
import {
  calculateImposition,
  evaluateImageDpi,
  mmToPx,
  pxToMm,
} from '../src/core/printCalculator';

describe('printCalculator', () => {
  it('converts mm and px accurately at 300 DPI', () => {
    expect(mmToPx(25.4, 300)).toBe(300);
    expect(mmToPx(210, 300)).toBe(2480);
    expect(pxToMm(300, 300)).toBe(25.4);
  });

  it('chooses the optimal sheet orientation for business cards on SRA3', () => {
    const res = calculateImposition({
      sheetWidthMm: 450,
      sheetHeightMm: 320,
      itemWidthMm: 90,
      itemHeightMm: 50,
      bleedMm: 2,
      gapMm: 0,
      sheetMarginMm: 5,
    });
    expect(res.count).toBeGreaterThanOrEqual(24);
    expect(res.cols * res.rows).toBe(res.count);
    expect(res.efficiencyPercent).toBeGreaterThan(50);
  });

  it('evaluates image DPI thresholds cleanly', () => {
    expect(evaluateImageDpi(3000, 2000, 210, 140).verdict).toBe('excellent');
    expect(evaluateImageDpi(1500, 1000, 210, 140).verdict).toBe('acceptable');
    expect(evaluateImageDpi(600, 400, 210, 140).verdict).toBe('low');
  });
});
