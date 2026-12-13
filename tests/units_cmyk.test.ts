import JSZip from 'jszip';
import { createCanvas as createNapiCanvas, loadImage } from '@napi-rs/canvas';
import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFNumber,
  PDFRawStream,
} from 'pdf-lib';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  cmykProfileToHex,
  cmykProfileToRgb,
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
import { decodePdfImageXObject } from '../src/export/pdfImageDecode';
import { evalColorToHex, type PdfColorSpaceInfo } from '../src/export/pdfResources';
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

    // SWOP v2 print-accurate CMYK -> sRGB (for .ai / PDF import)
    expect(cmykProfileToHex(0, 0, 0, 0)).toBe('#ffffff');
    expect(cmykProfileToHex(0, 0, 0, 1)).toBe('#000000');
    expect(cmykProfileToHex(1, 0, 0, 0)).toBe('#00aeef');
    expect(cmykProfileToHex(1, 1, 0, 0)).toBe('#2e3192'); // deep royal blue, not neon #0000ff
    expect(cmykProfileToHex(1, 0.85, 0, 0.2)).toBe('#213988'); // dark navy

    // Edge cases: NaN, negative, >1, Infinity -> always bounded valid RGB [0, 255]
    const nanRgb = cmykProfileToRgb(Number.NaN, -0.5, 1.8, Number.POSITIVE_INFINITY);
    expect(nanRgb).toHaveLength(3);
    for (const ch of nanRgb) {
      expect(Number.isInteger(ch)).toBe(true);
      expect(ch).toBeGreaterThanOrEqual(0);
      expect(ch).toBeLessThanOrEqual(255);
    }
    expect(cmykProfileToHex(Number.NaN, Number.NaN, Number.NaN, Number.NaN)).toBe('#ffffff');
    expect(cmykProfileToHex(-2, -1, -0.1, -5)).toBe('#ffffff');
    expect(cmykProfileToHex(2, 2, 0, 0)).toBe('#2e3192');

    // DeviceN / Separation evaluation (including 'All' not clobbering higher Cyan)
    const devNCm: PdfColorSpaceInfo = { kind: 'devicen', names: ['Cyan', 'Magenta'] };
    expect(evalColorToHex(devNCm, [1, 1])).toBe('#2e3192');
    const devNCyanAll: PdfColorSpaceInfo = { kind: 'devicen', names: ['Cyan', 'All'] };
    expect(evalColorToHex(devNCyanAll, [1, 0.2])).toBe(cmykProfileToHex(1, 0.2, 0.2, 0.2));
  });

  it('decodes DeviceCMYK (normal and /Decode inverted) and 4-bit Indexed CMYK raster XObjects using SWOP v2 profile', async () => {
    const pdfDoc = await PDFDocument.create();
    const ctx = pdfDoc.context;

    // 1. 8-bit DeviceCMYK 1x1 [255, 255, 0, 0] -> #2e3192 (46, 49, 146)
    const cmykDict = PDFDict.withContext(ctx);
    cmykDict.set(PDFName.of('Subtype'), PDFName.of('Image'));
    cmykDict.set(PDFName.of('Width'), PDFNumber.of(1));
    cmykDict.set(PDFName.of('Height'), PDFNumber.of(1));
    cmykDict.set(PDFName.of('BitsPerComponent'), PDFNumber.of(8));
    cmykDict.set(PDFName.of('ColorSpace'), PDFName.of('DeviceCMYK'));
    const cmykStream = PDFRawStream.of(cmykDict, new Uint8Array([255, 255, 0, 0]));
    const decodedCmyk = await decodePdfImageXObject(ctx, cmykStream);
    expect(decodedCmyk).not.toBeNull();
    const img1 = await loadImage(Buffer.from(decodedCmyk!.bytes));
    const c1 = createNapiCanvas(1, 1);
    const ctx1 = c1.getContext('2d');
    ctx1.drawImage(img1, 0, 0);
    const px1 = ctx1.getImageData(0, 0, 1, 1).data;
    expect([px1[0], px1[1], px1[2]]).toEqual([46, 49, 146]);

    // 2. Inverted /Decode [1 0 1 0 1 0 1 0] on [0, 0, 255, 255] -> same #2e3192
    const invDict = PDFDict.withContext(ctx);
    invDict.set(PDFName.of('Subtype'), PDFName.of('Image'));
    invDict.set(PDFName.of('Width'), PDFNumber.of(1));
    invDict.set(PDFName.of('Height'), PDFNumber.of(1));
    invDict.set(PDFName.of('BitsPerComponent'), PDFNumber.of(8));
    invDict.set(PDFName.of('ColorSpace'), PDFName.of('DeviceCMYK'));
    const decArr = PDFArray.withContext(ctx);
    for (const v of [1, 0, 1, 0, 1, 0, 1, 0]) decArr.push(PDFNumber.of(v));
    invDict.set(PDFName.of('Decode'), decArr);
    const invStream = PDFRawStream.of(invDict, new Uint8Array([0, 0, 255, 255]));
    const decodedInv = await decodePdfImageXObject(ctx, invStream);
    const img2 = await loadImage(Buffer.from(decodedInv!.bytes));
    const c2 = createNapiCanvas(1, 1);
    const ctx2 = c2.getContext('2d');
    ctx2.drawImage(img2, 0, 0);
    const px2 = ctx2.getImageData(0, 0, 1, 1).data;
    expect([px2[0], px2[1], px2[2]]).toEqual([46, 49, 146]);

    // 3. 4-bit /Indexed /DeviceCMYK 2x1: index 0 -> Cyan (0, 174, 239), index 1 -> Deep Blue (46, 49, 146)
    const palette = new Uint8Array([
      255, 0, 0, 0, // idx 0: Cyan
      255, 255, 0, 0, // idx 1: Royal Blue
    ]);
    const palRef = ctx.register(PDFRawStream.of(PDFDict.withContext(ctx), palette));
    const idxCs = PDFArray.withContext(ctx);
    idxCs.push(PDFName.of('Indexed'));
    idxCs.push(PDFName.of('DeviceCMYK'));
    idxCs.push(PDFNumber.of(1));
    idxCs.push(palRef);
    const idxDict = PDFDict.withContext(ctx);
    idxDict.set(PDFName.of('Subtype'), PDFName.of('Image'));
    idxDict.set(PDFName.of('Width'), PDFNumber.of(2));
    idxDict.set(PDFName.of('Height'), PDFNumber.of(1));
    idxDict.set(PDFName.of('BitsPerComponent'), PDFNumber.of(4));
    idxDict.set(PDFName.of('ColorSpace'), idxCs);
    // 4-bit packed: high nibble 0, low nibble 1 -> 0x01
    const idxStream = PDFRawStream.of(idxDict, new Uint8Array([0x01]));
    const decodedIdx = await decodePdfImageXObject(ctx, idxStream);
    expect(decodedIdx).not.toBeNull();
    const img3 = await loadImage(Buffer.from(decodedIdx!.bytes));
    const c3 = createNapiCanvas(2, 1);
    const ctx3 = c3.getContext('2d');
    ctx3.drawImage(img3, 0, 0);
    const px3 = ctx3.getImageData(0, 0, 2, 1).data;
    expect([px3[0], px3[1], px3[2]]).toEqual([0, 174, 239]);
    expect([px3[4], px3[5], px3[6]]).toEqual([46, 49, 146]);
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
