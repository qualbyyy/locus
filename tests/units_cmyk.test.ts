import JSZip from 'jszip';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  cmykToHex,
  formatCmyk,
  hexToCmyk,
  isExcessiveInk,
  isRichBlack,
  PURE_BLACK_CMYK,
  totalInkCoverage,
} from '../src/core/colorCmyk';
import { resetDocument, updateArtboard } from '../src/core/commands';
import { useEditorStore } from '../src/core/store';
import {
  cmToPx,
  formatDimensions,
  formatUnitValue,
  getRulerStepForUnit,
  mmToPt,
  mmToPx,
  pxToCm,
  pxToMm,
  pxToUnit,
  unitToPx,
} from '../src/core/units';
import { buildLocusArchive, LOCUS_SCENE_ENTRY, openLocusFromBytes } from '../src/export/projectFile';

describe('units & CMYK math + .locus backward compatibility', () => {
  beforeEach(() => {
    resetDocument();
  });

  it('converts px <-> mm <-> cm <-> pt accurately across DPIs', () => {
    expect(mmToPx(25.4, 300)).toBeCloseTo(300, 6);
    expect(pxToMm(300, 300)).toBeCloseTo(25.4, 6);
    expect(cmToPx(2.54, 300)).toBeCloseTo(300, 6);
    expect(pxToCm(300, 300)).toBeCloseTo(2.54, 6);
    expect(mmToPx(90, 300)).toBeCloseTo(1062.992, 2);
    expect(mmToPt(25.4)).toBeCloseTo(72, 6);

    expect(pxToUnit(150, 'mm', 300)).toBeCloseTo(12.7, 4);
    expect(unitToPx(12.7, 'mm', 300)).toBeCloseTo(150, 4);
    expect(formatUnitValue(1063, 'mm', 300)).toBe('90');
    expect(formatUnitValue(1063, 'cm', 300)).toBe('9');
    expect(formatDimensions(1063, 591, 'mm', 300)).toBe('90 × 50 мм');
  });

  it('picks readable ruler steps for px and metric units', () => {
    const pxStep = getRulerStepForUnit(1, 'px');
    expect(pxStep.step).toBe(100);
    expect(pxStep.subdivisions).toBe(5);

    const mmStep = getRulerStepForUnit(12, 'mm');
    expect(mmStep.step).toBe(5);
    expect(mmStep.subdivisions).toBe(5);

    const cmStep = getRulerStepForUnit(120, 'cm');
    expect(cmStep.step).toBe(0.5);
    expect(cmStep.subdivisions).toBe(5);
  });

  it('converts HEX <-> CMYK and detects rich black and excessive ink', () => {
    expect(hexToCmyk('#000000')).toEqual(PURE_BLACK_CMYK);
    expect(hexToCmyk('#ffffff')).toEqual({ c: 0, m: 0, y: 0, k: 0 });
    expect(hexToCmyk('#00ffff')).toEqual({ c: 100, m: 0, y: 0, k: 0 });
    expect(hexToCmyk('#ff00ff')).toEqual({ c: 0, m: 100, y: 0, k: 0 });
    expect(hexToCmyk('#ffff00')).toEqual({ c: 0, m: 0, y: 100, k: 0 });

    expect(cmykToHex(PURE_BLACK_CMYK)).toBe('#000000');
    expect(cmykToHex({ c: 0, m: 0, y: 0, k: 0 })).toBe('#ffffff');
    expect(cmykToHex({ c: 100, m: 0, y: 0, k: 0 })).toBe('#00ffff');

    expect(formatCmyk(PURE_BLACK_CMYK)).toBe('C0 M0 Y0 K100');
    expect(totalInkCoverage({ c: 80, m: 70, y: 70, k: 80 })).toBe(300);
    expect(isExcessiveInk({ c: 80, m: 70, y: 70, k: 80 })).toBe(true);
    expect(isExcessiveInk(PURE_BLACK_CMYK)).toBe(false);

    expect(isRichBlack(PURE_BLACK_CMYK)).toBe(false);
    expect(isRichBlack({ c: 0, m: 0, y: 0, k: 75 })).toBe(false);
    expect(isRichBlack(hexToCmyk('#111827'))).toBe(true);
  });

  it('roundtrips unit and print settings in .locus and opens v1 archives without them', async () => {
    updateArtboard({
      width: 1063,
      height: 591,
      dpi: 300,
      unit: 'mm',
      print: { bleedMm: 2, safeMarginMm: 4, colorMode: 'cmyk' },
    });

    const bytes = await buildLocusArchive(useEditorStore.getState().scene);
    resetDocument();
    const reopened = await openLocusFromBytes(bytes);

    expect(reopened.unit).toBe('mm');
    expect(reopened.print).toEqual({ bleedMm: 2, safeMarginMm: 4, colorMode: 'cmyk' });

    // Legacy v1 scene without unit/print
    const legacyZip = new JSZip();
    legacyZip.file(
      LOCUS_SCENE_ENTRY,
      JSON.stringify({
        version: 1,
        name: 'Legacy v1',
        width: 800,
        height: 600,
        dpi: 72,
        background: '#ffffff',
        layers: [],
      })
    );
    const legacyBytes = await legacyZip.generateAsync({ type: 'uint8array' });
    const loadedLegacy = await openLocusFromBytes(legacyBytes);
    expect(loadedLegacy.name).toBe('Legacy v1');
    expect(loadedLegacy.unit).toBeUndefined();
    expect(loadedLegacy.print).toBeUndefined();
  });
});
