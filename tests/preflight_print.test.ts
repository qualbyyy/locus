import { deflateSync } from 'node:zlib';
import { beforeEach, describe, expect, it } from 'vitest';
import { registerAssetFromBytes } from '../src/core/assets';
import {
  createImageLayer,
  createShapeLayer,
  createTextLayer,
  resetDocument,
  updateLayers,
} from '../src/core/commands';
import { runPreflightCheck } from '../src/core/preflight';
import { useEditorStore } from '../src/core/store';
import { mmToPx } from '../src/core/units';

function makeRealPng(width: number, height: number): Uint8Array {
  const crcTable = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    crcTable[n] = c >>> 0;
  }
  const crc32 = (buf: Uint8Array): number => {
    let c = 0xffffffff;
    for (let i = 0; i < buf.length; i += 1) {
      c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
    }
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type: string, data: Uint8Array): Uint8Array => {
    const out = new Uint8Array(12 + data.length);
    const view = new DataView(out.buffer);
    view.setUint32(0, data.length, false);
    for (let i = 0; i < 4; i += 1) out[4 + i] = type.charCodeAt(i);
    out.set(data, 8);
    view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)), false);
    return out;
  };
  const ihdr = new Uint8Array(13);
  const ihdrView = new DataView(ihdr.buffer);
  ihdrView.setUint32(0, width, false);
  ihdrView.setUint32(4, height, false);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const raw = new Uint8Array(height * (1 + width * 4));
  const idat = new Uint8Array(deflateSync(raw));
  const sig = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const parts = [sig, chunk('IHDR', ihdr), chunk('IDAT', idat), chunk('IEND', new Uint8Array(0))];
  const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0));
  let off = 0;
  for (const p of parts) {
    out.set(p, off);
    off += p.length;
  }
  return out;
}

describe('Autonomous print preflight (DPI, bleed, safe margin, CMYK)', () => {
  beforeEach(() => {
    resetDocument({
      name: 'Флаер A5',
      width: 1748,
      height: 2480,
      dpi: 300,
      background: '#ffffff',
      unit: 'mm',
      print: { bleedMm: 3, safeMarginMm: 5, colorMode: 'cmyk' },
    });
  });

  it('checks effective raster DPI against 300 DPI print thresholds', async () => {
    const asset100 = await registerAssetFromBytes({
      bytes: makeRealPng(100, 100),
      name: 'small.png',
    });
    // Placed at 300x300 px in 300 DPI document => 100 DPI (< 150 error)
    const lowImg = createImageLayer({
      assetId: asset100.id,
      width: 300,
      height: 300,
      x: 800,
      y: 800,
    });

    const errReport = runPreflightCheck(useEditorStore.getState().scene);
    expect(
      errReport.issues.some(
        (i) => i.category === 'dpi' && i.severity === 'error' && i.layerId === lowImg.id
      )
    ).toBe(true);

    // Placed at 150x150 px => 200 DPI (150..249 warning)
    updateLayers([lowImg.id], { width: 150, height: 150 });
    const warnReport = runPreflightCheck(useEditorStore.getState().scene);
    expect(
      warnReport.issues.some(
        (i) => i.category === 'dpi' && i.severity === 'warning' && i.layerId === lowImg.id
      )
    ).toBe(true);

    // Placed at 100x100 px => 300 DPI (no dpi issue)
    updateLayers([lowImg.id], { width: 100, height: 100 });
    const okReport = runPreflightCheck(useEditorStore.getState().scene);
    expect(okReport.issues.some((i) => i.category === 'dpi')).toBe(false);
  });

  it('flags text inside safe margin and allows text safely inside', () => {
    const nearEdge = createTextLayer({
      content: 'Краевой текст',
      x: 10,
      y: 10,
      fontSize: 48,
      fill: '#000000',
    });

    const bad = runPreflightCheck(useEditorStore.getState().scene);
    expect(
      bad.issues.some(
        (i) => i.category === 'safe_margin' && i.layerId === nearEdge.id
      )
    ).toBe(true);

    const safeOffset = Math.ceil(mmToPx(6, 300));
    updateLayers([nearEdge.id], { x: safeOffset, y: safeOffset });
    const good = runPreflightCheck(useEditorStore.getState().scene);
    expect(good.issues.some((i) => i.category === 'safe_margin')).toBe(false);
  });

  it('flags edge-touching background without bleed and accepts full bleed without bounds overhang', () => {
    const bg = createShapeLayer({
      preset: 'rect',
      x: 1748 / 2,
      y: 2480 / 2,
      width: 1748,
      height: 2480,
      fill: '#f1f5f9',
      stroke: null,
    });

    const missingBleed = runPreflightCheck(useEditorStore.getState().scene);
    expect(
      missingBleed.issues.some(
        (i) => i.category === 'bleed' && i.layerId === bg.id
      )
    ).toBe(true);

    const bleedPx = mmToPx(3, 300);
    resetDocument({
      name: 'Флаер с вылетом',
      width: 1748,
      height: 2480,
      dpi: 300,
      background: '#ffffff',
      unit: 'mm',
      print: { bleedMm: 3, safeMarginMm: 5, colorMode: 'cmyk' },
    });
    const fullBg = createShapeLayer({
      preset: 'rect',
      x: 1748 / 2,
      y: 2480 / 2,
      width: 1748 + bleedPx * 2,
      height: 2480 + bleedPx * 2,
      fill: '#f1f5f9',
      stroke: null,
    });

    const clean = runPreflightCheck(useEditorStore.getState().scene);
    expect(clean.issues.some((i) => i.category === 'bleed' && i.layerId === fullBg.id)).toBe(false);
    expect(clean.issues.some((i) => i.category === 'bounds' && i.layerId === fullBg.id)).toBe(false);
  });

  it('flags rich black text and RGB elements in CMYK mode, while pure black passes', async () => {
    const txt = createTextLayer({
      content: 'Заголовок',
      x: 200,
      y: 200,
      fontSize: 48,
      fill: '#111827',
    });

    const richReport = runPreflightCheck(useEditorStore.getState().scene);
    expect(
      richReport.issues.some(
        (i) =>
          i.category === 'color' &&
          i.layerId === txt.id &&
          i.fixAction === 'pure_black'
      )
    ).toBe(true);

    updateLayers([txt.id], { fill: '#000000' });
    const pureReport = runPreflightCheck(useEditorStore.getState().scene);
    expect(pureReport.issues.some((i) => i.category === 'color')).toBe(false);

    const asset = await registerAssetFromBytes({
      bytes: makeRealPng(300, 300),
      name: 'photo.png',
    });
    createImageLayer({ assetId: asset.id, width: 300, height: 300, x: 500, y: 500 });
    const rgbReport = runPreflightCheck(useEditorStore.getState().scene);
    expect(
      rgbReport.issues.some(
        (i) => i.id === 'color_rgb_elements' && i.category === 'color'
      )
    ).toBe(true);
  });
});
