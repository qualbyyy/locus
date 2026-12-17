import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import JSZip from 'jszip';
import { PDFArray, PDFDict, PDFDocument, PDFName } from 'pdf-lib';
import { PRIMARY_ARTBOARD_ID } from '../src/core/artboards';
import { registerAssetFromBytes, clearAssets } from '../src/core/assets';
import { openWorkspaceBytes } from '../src/core/documentFile';
import { clearProjectFonts, registerProjectFontFromBytes } from '../src/core/fonts';
import { createDefaultScene, type FrameLayer, type PathLayer, type TextLayer } from '../src/core/types';
import {
  FIG_KIWI_SCHEMA,
  decodeKiwiMessage,
  decodeKiwiSchema,
  encodeKiwiMessage,
  encodeKiwiSchema,
  inflateChunk,
} from '../src/export/figKiwi';
import { importAiBytes } from '../src/export/importAi';
import { importFigBytes } from '../src/export/importFig';
import {
  LOCUS_ROUNDTRIP_FILENAME,
  extractSvgRoundTripMetadata,
  parseRoundTripBytes,
} from '../src/export/roundTrip';
import { sceneToAiBytes } from '../src/export/toAi';
import { sceneToFigBytes } from '../src/export/toFig';
import { sceneToSvg, sceneToSvgZip } from '../src/export/toSvg';
import { useTaskStore } from '../src/education/taskStore';

function makePath(id: string, name: string, x = 120, y = 100): PathLayer {
  return {
    id,
    name,
    type: 'path',
    visible: true,
    locked: false,
    x,
    y,
    rotation: 0,
    scaleX: 1,
    scaleY: 1,
    opacity: 0.9,
    fill: {
      kind: 'linear',
      start: { x: 0, y: 0 },
      end: { x: 1, y: 1 },
      stops: [
        { color: '#ff3366', offset: 0 },
        { color: '#3366ff', offset: 1 },
      ],
    },
    stroke: { color: '#111111', width: 2, lineCap: 'round', lineJoin: 'round' },
    fillRule: 'nonzero',
    effects: {
      blur: 4,
      dropShadow: { color: '#000000', opacity: 0.4, blur: 8, offsetX: 2, offsetY: 4 },
    },
    subpaths: [
      {
        closed: true,
        anchors: [
          { x: -50.1234, y: -30.5678, handleIn: { x: 0, y: 0 }, handleOut: { x: 0, y: 0 }, smooth: false },
          { x: 50.1234, y: -30.5678, handleIn: { x: 0, y: 0 }, handleOut: { x: 0, y: 0 }, smooth: false },
          { x: 50.1234, y: 30.5678, handleIn: { x: 0, y: 0 }, handleOut: { x: 0, y: 0 }, smooth: false },
          { x: -50.1234, y: 30.5678, handleIn: { x: 0, y: 0 }, handleOut: { x: 0, y: 0 }, smooth: false },
        ],
      },
    ],
  };
}

function makeText(id: string, content: string): TextLayer {
  return {
    id,
    name: 'Заголовок',
    type: 'text',
    visible: true,
    locked: false,
    x: 40,
    y: 40,
    rotation: 0,
    scaleX: 1,
    scaleY: 1,
    opacity: 1,
    content,
    fontSize: 24,
    fontFamily: 'OutlineTestFont',
    fontWeight: 400,
    lineHeight: 1.2,
    fill: '#18181b',
    align: 'left',
  };
}

describe('26.12.3 Block 2: Vector formats (.fig, .ai, .svg) & round-trip', () => {
  it('round-trips Kiwi schema and Message (floats, ints, enums, arrays, bytes)', () => {
    const schemaBytes = encodeKiwiSchema(FIG_KIWI_SCHEMA);
    const decodedDefs = decodeKiwiSchema(schemaBytes);
    expect(decodedDefs.length).toBe(FIG_KIWI_SCHEMA.length);

    const payload = {
      nodeChanges: [
        {
          guid: { sessionID: 1, localID: 2 },
          parentIndex: { guid: { sessionID: 0, localID: 1 }, position: '!0000' },
          type: 'RECTANGLE',
          name: 'Rect',
          visible: true,
          opacity: 0.75,
          size: { x: 240.5, y: 120.25 },
          transform: { m00: 1, m01: 0, m02: -12.5, m10: 0, m11: 1, m12: 33.75 },
          fillPaints: [
            {
              type: 'SOLID',
              color: { r: 0.5, g: 0.25, b: 0.75, a: 1 },
              opacity: 1,
              visible: true,
              blendMode: 'NORMAL',
            },
          ],
        },
      ],
    };

    const encoded = encodeKiwiMessage(decodedDefs, 'Message', payload);
    const decoded = decodeKiwiMessage(decodedDefs, 'Message', encoded);
    const nodes = decoded.nodeChanges as Array<Record<string, unknown>>;
    expect(nodes).toHaveLength(1);
    expect(nodes[0].name).toBe('Rect');
    expect(nodes[0].type).toBe('RECTANGLE');
    expect((nodes[0].opacity as number)).toBeCloseTo(0.75, 4);
    expect(((nodes[0].transform as Record<string, number>).m02)).toBeCloseTo(-12.5, 4);
  });

  it('decompresses Zstandard chunks via fzstd in inflateChunk', async () => {
    const zstdHello = new Uint8Array([
      0x28, 0xb5, 0x2f, 0xfd, 0x20, 0x05, 0x29, 0x00, 0x00, 0x68, 0x65, 0x6c, 0x6c, 0x6f,
    ]);
    const out = await inflateChunk(zstdHello);
    expect(new TextDecoder().decode(out)).toBe('hello');
  });

  it('exports .fig ZIP with Kiwi canvas.fig, gradients, effects, and supports both round-trip and external import', async () => {
    clearAssets();
    const pngHeader = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
    const asset = await registerAssetFromBytes({
      bytes: pngHeader,
      name: 'pic.png',
      mimeType: 'image/png',
    });

    const scene = createDefaultScene();
    scene.name = 'Fig Test';
    const frame: FrameLayer = {
      id: 'frame_1',
      name: 'Карточка',
      type: 'frame',
      visible: true,
      locked: false,
      x: 200,
      y: 200,
      rotation: 0,
      scaleX: 1,
      scaleY: 1,
      opacity: 1,
      width: 300,
      height: 220,
      fill: '#ffffff',
      stroke: null,
      clipContent: true,
      cornerRadius: 12,
      children: [makePath('p_in', 'Градиент', 0, 0), makeText('t_in', 'Привет Figma')],
    };
    scene.layers = [
      frame,
      {
        id: 'img_1',
        name: 'Фото',
        type: 'image',
        visible: true,
        locked: false,
        x: 500,
        y: 300,
        rotation: 0,
        scaleX: 1,
        scaleY: 1,
        opacity: 1,
        assetId: asset.id,
        width: 100,
        height: 80,
      },
    ];
    scene.guides = [{ id: 'g1', orientation: 'horizontal', position: 120 }];

    const figBytes = await sceneToFigBytes(scene, {
      includeThumbnail: false,
      embedLocusProject: true,
    });
    const zip = await JSZip.loadAsync(figBytes);
    expect(zip.file('canvas.fig')).not.toBeNull();
    expect(zip.file('meta.json')).not.toBeNull();
    expect(zip.file(LOCUS_ROUNDTRIP_FILENAME)).not.toBeNull();
    expect(Object.keys(zip.files).some((k) => k.startsWith('images/'))).toBe(true);

    // 1. Полный round-trip
    const rt = await importFigBytes(figBytes, 'Fig Test.fig');
    expect(rt.isRoundTrip).toBe(true);
    expect(rt.scene.guides).toHaveLength(1);
    expect(rt.scene.layers).toHaveLength(2);
    expect((rt.scene.layers[0] as FrameLayer).children).toHaveLength(2);

    // 2. Внешний Kiwi-импорт без round-trip (проверяем, что градиенты и эффекты реально декодируются)
    const ext = await importFigBytes(figBytes, 'Fig Test.fig', { ignoreRoundTrip: true });
    expect(ext.isRoundTrip).toBeUndefined();
    const extFrame = ext.scene.layers[0] as FrameLayer;
    expect(extFrame.type).toBe('frame');
    const extPath = extFrame.children[0] as PathLayer;
    expect(typeof extPath.fill).toBe('object');
    expect(extPath.effects?.dropShadow?.blur).toBe(8);
    expect(extPath.effects?.blur).toBe(4);
    clearAssets();
  });

  it('exports .ai with PDF OCG layers and restores 100% lossless round-trip', async () => {
    clearProjectFonts();
    const fontBytes = new Uint8Array(
      fs.readFileSync(path.resolve(process.cwd(), 'public/fonts/Inter-Regular.ttf'))
    );
    await registerProjectFontFromBytes({
      family: 'OutlineTestFont',
      fileName: 'Inter-Regular.ttf',
      weight: 400,
      bytes: fontBytes,
    });

    const scene = createDefaultScene();
    scene.name = 'AI OCG Test';
    scene.print = { bleedMm: 3, safeMarginMm: 5, colorMode: 'cmyk' };
    scene.layers = [makePath('ai_p1', 'Плашка'), makeText('ai_t1', 'Заголовок')];

    const aiBytes = await sceneToAiBytes(scene, {
      colorSpace: 'cmyk',
      includeLayers: true,
      includeBleed: true,
      cropMarks: true,
      outlineText: true,
      embedLocusProject: true,
    });

    const pdfDoc = await PDFDocument.load(aiBytes);
    const ocProps = pdfDoc.catalog.lookup(PDFName.of('OCProperties'), PDFDict);
    const ocgs = ocProps.lookup(PDFName.of('OCGs'), PDFArray);
    expect(ocgs.size()).toBeGreaterThanOrEqual(2);

    const rt = await importAiBytes(aiBytes, 'test.ai');
    expect(rt.isRoundTrip).toBe(true);
    expect(rt.scene.layers).toHaveLength(2);
    expect(rt.scene.layers[1].type).toBe('text');
    expect(rt.scene.print?.bleedMm).toBe(3);

    // Внешний PDF-импорт при ignoreRoundTrip также работает
    const ext = await importAiBytes(aiBytes, 'test.ai', { ignoreRoundTrip: true });
    expect(ext.isRoundTrip).toBeUndefined();
    expect(ext.scene.layers.length).toBeGreaterThan(0);
  });

  it('exports .svg with precision, minify, responsive viewBox, outlineText, ZIP, and round-trip', async () => {
    clearProjectFonts();
    const fontBytes = new Uint8Array(
      fs.readFileSync(path.resolve(process.cwd(), 'public/fonts/Inter-Regular.ttf'))
    );
    await registerProjectFontFromBytes({
      family: 'OutlineTestFont',
      fileName: 'Inter-Regular.ttf',
      weight: 400,
      bytes: fontBytes,
    });

    const scene = createDefaultScene();
    scene.name = 'SVG Opts';
    scene.artboards = [
      { id: PRIMARY_ARTBOARD_ID, name: 'Экран 1', x: 0, y: 0, width: 400, height: 300, background: '#ffffff' },
      { id: 'ab_2', name: 'Экран 2', x: 500, y: 0, width: 320, height: 240, background: '#f4f4f6' },
    ];
    scene.layers = [makePath('s_p1', 'Фигура', 120, 100), makeText('s_t1', 'Текст')];

    const compactSvg = await sceneToSvg(scene, {
      artboardId: PRIMARY_ARTBOARD_ID,
      precision: 1,
      minify: true,
      responsive: true,
      outlineText: true,
      embedLocusProject: true,
    });

    expect(compactSvg).not.toContain('\n');
    expect(compactSvg).not.toMatch(/<svg[^>]*\swidth="/);
    expect(compactSvg).toContain('viewBox="0 0 400 300"');
    expect(compactSvg).not.toContain('<text ');
    expect(compactSvg).not.toContain('.1234');
    expect(extractSvgRoundTripMetadata(compactSvg)).not.toBeNull();

    // Восстановление 100% сцены через openWorkspaceBytes
    const opened = await openWorkspaceBytes('SVG Opts.svg', new TextEncoder().encode(compactSvg));
    expect(opened.kind).toBe('scene');
    if (opened.kind === 'scene') {
      expect(opened.scene.artboards).toHaveLength(2);
      expect(opened.scene.layers[1].type).toBe('text');
    }

    // Экспорт всех артбордов в ZIP
    const zipBytes = await sceneToSvgZip(scene, { minify: true });
    const zip = await JSZip.loadAsync(zipBytes);
    const names = Object.keys(zip.files);
    expect(names).toHaveLength(2);
    expect(names[0]).toMatch(/^01_.*\.svg$/);
    expect(names[1]).toMatch(/^02_.*\.svg$/);
  });

  it('validates round-trip bundles strictly and rejects oversized resource lists', () => {
    const scene = createDefaultScene();
    const encode = (value: unknown) =>
      new TextEncoder().encode(JSON.stringify(value));

    expect(
      parseRoundTripBytes(encode({ format: 'locus-project', version: 1, scene }))
    ).not.toBeNull();

    const brokenScene = {
      ...scene,
      layers: [
        {
          id: 'bad',
          name: 'bad',
          type: 'path',
          visible: true,
          locked: false,
          x: 'oops',
          y: 0,
          rotation: 0,
          scaleX: 1,
          scaleY: 1,
          opacity: 1,
          subpaths: [],
        },
      ],
    };
    expect(
      parseRoundTripBytes(encode({ format: 'locus-project', version: 1, scene: brokenScene }))
    ).toBeNull();

    const tooManyAssets = {
      format: 'locus-project',
      version: 1,
      scene,
      assets: Array.from({ length: 1001 }, (_, i) => ({
        id: `a${i}`,
        name: 'a.png',
        mimeType: 'image/png',
        base64: 'AQ==',
      })),
    };
    expect(parseRoundTripBytes(encode(tooManyAssets))).toBeNull();
  });

  it('guards Kiwi decoder against oversized arrays and excessive nesting depth', () => {
    const arrayDefs = [
      {
        name: 'Root',
        kind: 2 as const,
        fields: [{ name: 'items', typeId: -3, isArray: true, value: 1 }],
      },
    ];
    // message tag 1 + array length 200 without any payload bytes
    expect(() =>
      decodeKiwiMessage(arrayDefs, 'Root', new Uint8Array([1, 0xc8, 0x01]))
    ).toThrow();

    const recursiveDefs = [
      {
        name: 'Node',
        kind: 1 as const,
        fields: [{ name: 'next', typeId: 0, isArray: false, value: 1 }],
      },
    ];
    expect(() =>
      decodeKiwiMessage(recursiveDefs, 'Node', new Uint8Array(0))
    ).toThrow(/nesting depth/i);
  });

  it('rejects .fig ZIP archives with too many entries', async () => {
    const zip = new JSZip();
    for (let i = 0; i < 502; i += 1) {
      zip.file(`f${i}.txt`, 'x');
    }
    const bytes = await zip.generateAsync({ type: 'uint8array' });
    await expect(importFigBytes(bytes, 'bomb.fig')).rejects.toThrow(
      /слишком много записей/i
    );
  });

  it('rejects oversized PSD canvas before rasterizing', async () => {
    const { sceneToPsd } = await import('../src/export/toPsd');
    const scene = createDefaultScene();
    scene.width = 20000;
    scene.height = 20000;
    await expect(sceneToPsd(scene)).rejects.toThrow(/Слишком большой размер холста/);
  });

  it('closes active Практикум task when opening a new scene', async () => {
    const scene = createDefaultScene();
    const zip = new JSZip();
    zip.file('scene.json', JSON.stringify(scene));
    const locusBytes = await zip.generateAsync({ type: 'uint8array' });

    useTaskStore.setState({ activeTask: { id: 'task_1' } as never, isPanelOpen: true });
    await openWorkspaceBytes('doc.locus', locusBytes);
    expect(useTaskStore.getState().activeTask).toBeNull();

    useTaskStore.setState({ activeTask: { id: 'task_2' } as never, isPanelOpen: true });
    const svgBytes = new TextEncoder().encode(
      '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><rect x="10" y="10" width="20" height="20" fill="#111111"/></svg>'
    );
    await openWorkspaceBytes('doc.svg', svgBytes);
    expect(useTaskStore.getState().activeTask).toBeNull();
  });
});
