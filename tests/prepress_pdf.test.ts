import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { inflateSync } from 'node:zlib';
import { PDFArray, PDFDocument, PDFName, PDFRawStream } from 'pdf-lib';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { registerAssetFromBytes } from '../src/core/assets';
import {
  createImageLayer,
  createShapeLayer,
  createTextLayer,
  resetDocument,
} from '../src/core/commands';
import { primeFontBytesCache } from '../src/core/fonts';
import { useEditorStore } from '../src/core/store';
import { mmToPt, mmToPx } from '../src/core/units';
import { shiftHexHsl } from '../src/core/recolor';
import {
  embedCmykRgbaXObject,
  rgbPixelsToCmykAndAlpha,
} from '../src/export/printRaster';
import { inspectSceneForPrintExport, sceneToAiBytes } from '../src/export/toAi';

const TINY_PNG_BYTES = Uint8Array.from(
  atob(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
  ),
  (c) => c.charCodeAt(0)
);

function decodePageContent(doc: PDFDocument, pageIndex = 0): string {
  const page = doc.getPage(pageIndex);
  const contents = page.node.get(PDFName.of('Contents'));
  const streams: PDFRawStream[] = [];
  if (contents instanceof PDFRawStream) {
    streams.push(contents);
  } else if (contents instanceof PDFArray) {
    for (let i = 0; i < contents.size(); i += 1) {
      const item = doc.context.lookup(contents.get(i));
      if (item instanceof PDFRawStream) {
        streams.push(item);
      }
    }
  } else {
    const resolved = contents ? doc.context.lookup(contents) : null;
    if (resolved instanceof PDFRawStream) {
      streams.push(resolved);
    } else if (resolved instanceof PDFArray) {
      for (let i = 0; i < resolved.size(); i += 1) {
        const item = doc.context.lookup(resolved.get(i));
        if (item instanceof PDFRawStream) {
          streams.push(item);
        }
      }
    }
  }
  return streams
    .map((s) => {
      const filter = s.dict.lookup(PDFName.of('Filter'));
      const raw = s.contents;
      const decoded =
        filter === PDFName.of('FlateDecode') ? inflateSync(raw) : Buffer.from(raw);
      return decoded.toString('latin1');
    })
    .join('\n');
}

describe('Prepress PDF export (CMYK, BleedBox/TrimBox, crop marks, outlineText)', () => {
  beforeAll(() => {
    const interReg = new Uint8Array(
      readFileSync(resolve(process.cwd(), 'public/fonts/Inter-Regular.ttf'))
    );
    primeFontBytesCache('Inter', 400, interReg);
  });

  beforeEach(() => {
    resetDocument({
      name: 'Визитка',
      width: Math.round(mmToPx(90, 300)),
      height: Math.round(mmToPx(50, 300)),
      dpi: 300,
      background: '#ffffff',
      unit: 'mm',
      print: { bleedMm: 3, safeMarginMm: 4, colorMode: 'cmyk' },
    });
  });

  it('writes TrimBox, BleedBox, MediaBox, crop marks (0.25 w) and native DeviceCMYK operators', async () => {
    createShapeLayer({
      preset: 'rect',
      x: 200,
      y: 200,
      width: 120,
      height: 80,
      fill: '#000000',
      stroke: { color: '#ff00ff', width: 2 },
    });
    createTextLayer({
      content: 'Визитка',
      x: 300,
      y: 250,
      fontSize: 40,
      fill: '#000000',
    });

    const bytes = await sceneToAiBytes(useEditorStore.getState().scene, {
      colorSpace: 'cmyk',
      includeBleed: true,
      cropMarks: true,
      outlineText: false,
    });

    const loaded = await PDFDocument.load(bytes);
    const page = loaded.getPage(0);
    const trim = page.getTrimBox();
    const bleed = page.getBleedBox();
    const media = page.getMediaBox();

    expect(trim.width).toBeCloseTo(mmToPt(90), 0);
    expect(trim.height).toBeCloseTo(mmToPt(50), 0);
    expect(bleed.width).toBeCloseTo(mmToPt(96), 0);
    expect(bleed.height).toBeCloseTo(mmToPt(56), 0);
    expect(media.width).toBeGreaterThan(bleed.width);
    expect(media.height).toBeGreaterThan(bleed.height);

    const streamText = decodePageContent(loaded, 0);
    expect(streamText).toMatch(/0 0 0 1 k\b/);
    expect(streamText).toMatch(/0 1 0 0 K\b/);
    expect(streamText).toMatch(/0\.25 w\b/);
    expect(streamText).toMatch(/\bBT\b/);
  });

  it('converts text to vector outlines when outlineText is true without mutating source scene', async () => {
    createTextLayer({
      content: 'Печать',
      x: 200,
      y: 200,
      fontSize: 48,
      fill: '#000000',
    });

    const sceneBefore = useEditorStore.getState().scene;
    const bytes = await sceneToAiBytes(sceneBefore, {
      colorSpace: 'cmyk',
      includeBleed: true,
      cropMarks: false,
      outlineText: true,
    });

    const loaded = await PDFDocument.load(bytes);
    const streamText = decodePageContent(loaded, 0);
    expect(streamText).not.toMatch(/\bBT\b/);
    expect(streamText).not.toMatch(/\bTj\b/);
    expect(streamText).toMatch(/0 0 0 1 k\b/);

    const sceneAfter = useEditorStore.getState().scene;
    expect(sceneAfter.layers).toHaveLength(1);
    expect(sceneAfter.layers[0].type).toBe('text');
  });

  it('inspectSceneForPrintExport flags raster images and gradients honestly', async () => {
    createShapeLayer({
      preset: 'rect',
      x: 100,
      y: 100,
      width: 100,
      height: 100,
      fill: '#000000',
    });
    expect(inspectSceneForPrintExport(useEditorStore.getState().scene)).toMatchObject({
      hasRasterImages: false,
      hasGradients: false,
      bleedMm: 3,
      colorMode: 'cmyk',
    });

    createShapeLayer({
      preset: 'rect',
      x: 200,
      y: 200,
      width: 100,
      height: 100,
      fill: {
        kind: 'linear',
        start: { x: 0, y: 0.5 },
        end: { x: 1, y: 0.5 },
        stops: [
          { offset: 0, color: '#000000' },
          { offset: 1, color: '#da7756' },
        ],
      },
    });
    const asset = await registerAssetFromBytes({ bytes: TINY_PNG_BYTES, name: 'photo.png' });
    createImageLayer({ assetId: asset.id, width: 100, height: 100 });

    const info = inspectSceneForPrintExport(useEditorStore.getState().scene);
    expect(info.hasRasterImages).toBe(true);
    expect(info.hasGradients).toBe(true);
  });

  it('skips transparent paints and converts percentage rgb() cleanly in CMYK mode', async () => {
    createShapeLayer({
      preset: 'rect',
      x: 100,
      y: 100,
      width: 80,
      height: 80,
      fill: 'transparent',
    });
    createShapeLayer({
      preset: 'rect',
      x: 150,
      y: 100,
      width: 80,
      height: 80,
      fill: 'rgba(0, 0, 0, 0)',
    });
    createTextLayer({
      content: 'Прозрачный',
      x: 180,
      y: 150,
      fontSize: 24,
      fill: 'transparent',
      stroke: { color: 'rgba(0, 0, 0, 0)', width: 2 },
    });
    createShapeLayer({
      preset: 'rect',
      x: 240,
      y: 150,
      width: 60,
      height: 60,
      fill: 'rgb(50%, 0%, 0%)',
    });

    const bytes = await sceneToAiBytes(useEditorStore.getState().scene, {
      colorSpace: 'cmyk',
      includeBackground: false,
      includeBleed: false,
      cropMarks: false,
      outlineText: false,
    });

    const loaded = await PDFDocument.load(bytes);
    const streamText = decodePageContent(loaded, 0);
    expect(streamText).not.toMatch(/0 0 0 1 [kK]\b/);
    expect(streamText).toMatch(/0 1 1 0\.5 k\b/);
  });

  it('converts RGBA pixels to DeviceCMYK + DeviceGray SMask, inspects raster effects, and shifts HSL cleanly', async () => {
    const rgba = new Uint8ClampedArray([
      0, 0, 0, 255,
      255, 255, 255, 0,
    ]);
    const { cmyk, alpha, hasTransparency } = rgbPixelsToCmykAndAlpha(rgba);
    expect(hasTransparency).toBe(true);
    expect(Array.from(cmyk.slice(0, 4))).toEqual([0, 0, 0, 255]);
    expect(Array.from(cmyk.slice(4, 8))).toEqual([0, 0, 0, 0]);
    expect(Array.from(alpha)).toEqual([255, 0]);

    const doc = await PDFDocument.create();
    const embedded = embedCmykRgbaXObject(doc, rgba, 2, 1);
    expect(embedded.hasSmask).toBe(true);
    expect(embedded.compressedBytes).toBeGreaterThan(0);

    const shape = createShapeLayer({
      preset: 'rect',
      x: 100,
      y: 100,
      width: 100,
      height: 100,
      fill: '#2563eb',
    });
    useEditorStore.setState((s) => ({
      scene: {
        ...s.scene,
        layers: s.scene.layers.map((l) =>
          l.id === shape.id ? { ...l, effects: { blur: 12 } } : l
        ),
      },
    }));
    const info = inspectSceneForPrintExport(useEditorStore.getState().scene, 'cmyk');
    expect(info.rasterEffectLayers).toContain(shape.name);
    expect(info.targetDpi).toBe(300);
    expect(info.colorProfileLabel).toBe('DeviceCMYK без ICC');

    expect(shiftHexHsl('#2563eb', 0, 0, 0)).toBe('#2563eb');
    expect(shiftHexHsl('#ff0000', 120, 0, 0)).toBe('#00ff00');
    expect(shiftHexHsl('#2563eb', 0, 0, 100)).toBe('#ffffff');
    expect(shiftHexHsl('#2563eb', 0, 0, -100)).toBe('#000000');
  });
});
