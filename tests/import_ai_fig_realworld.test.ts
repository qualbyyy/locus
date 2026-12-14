import { describe, expect, it } from 'vitest';
import JSZip from 'jszip';
import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFNumber,
  PDFRawStream,
} from 'pdf-lib';
import { clearAssets, getAsset } from '../src/core/assets';
import type { FrameLayer, GradientPaint, ImageLayer, PathLayer, TextLayer } from '../src/core/types';
import {
  ByteWriter,
  deflateRawChunk,
  encodeKiwiMessage,
  encodeKiwiSchema,
  inflateChunk,
  type KiwiDefinition,
} from '../src/export/figKiwi';
import { importAiBytes } from '../src/export/importAi';
import { importFigBytes } from '../src/export/importFig';

describe('26.12.7 Real-world .ai & .fig import fixes', () => {
  it('decodes Illustrator .ai with ICCBased CMYK scn, ToUnicode Cyrillic CMap, /Tf 1 + Tm sizing, FlateDecode image with clip crop, and DeviceN + SMask shading', async () => {
    clearAssets();
    const pdfDoc = await PDFDocument.create();
    const ctx = pdfDoc.context;
    const page = pdfDoc.addPage([600, 800]);

    // 1. ICCBased CMYK ColorSpace (/CS1, N=4)
    const iccDict = PDFDict.withContext(ctx);
    iccDict.set(PDFName.of('N'), PDFNumber.of(4));
    const iccStream = PDFRawStream.of(iccDict, new Uint8Array(16));
    const iccRef = ctx.register(iccStream);
    const cs1Arr = PDFArray.withContext(ctx);
    cs1Arr.push(PDFName.of('ICCBased'));
    cs1Arr.push(iccRef);

    // 2. RGB raw 2x2 Image XObject (/Im0)
    const imgDict = PDFDict.withContext(ctx);
    imgDict.set(PDFName.of('Type'), PDFName.of('XObject'));
    imgDict.set(PDFName.of('Subtype'), PDFName.of('Image'));
    imgDict.set(PDFName.of('Width'), PDFNumber.of(2));
    imgDict.set(PDFName.of('Height'), PDFNumber.of(2));
    imgDict.set(PDFName.of('BitsPerComponent'), PDFNumber.of(8));
    imgDict.set(PDFName.of('ColorSpace'), PDFName.of('DeviceRGB'));
    const rgbPixels = new Uint8Array([
      255, 0, 0, 0, 255, 0,
      0, 0, 255, 255, 255, 0,
    ]);
    const imgRef = ctx.register(PDFRawStream.of(imgDict, rgbPixels));

    // 3. Type0 Font with ToUnicode CMap for Cyrillic "ПРИВЕТ"
    const cmapText = `/CIDInit /ProcSet findresource begin
12 dict begin begincmap
1 begincodespacerange
<0000> <FFFF>
endcodespacerange
6 beginbfchar
<0101> <041F>
<0102> <0420>
<0103> <0418>
<0104> <0412>
<0105> <0415>
<0106> <0422>
endbfchar
endcmap end end`;
    const toUniRef = ctx.register(
      PDFRawStream.of(PDFDict.withContext(ctx), new TextEncoder().encode(cmapText))
    );
    const fontDict = PDFDict.withContext(ctx);
    fontDict.set(PDFName.of('Type'), PDFName.of('Font'));
    fontDict.set(PDFName.of('Subtype'), PDFName.of('Type0'));
    fontDict.set(PDFName.of('BaseFont'), PDFName.of('ABCDEF+DelaGothicOne-Bold'));
    fontDict.set(PDFName.of('ToUnicode'), toUniRef);
    const fontRef = ctx.register(fontDict);

    // 4. DeviceN Shading (/Sh0) + Luminosity SMask ExtGState (/GS1)
    const devNNames = PDFArray.withContext(ctx);
    devNNames.push(PDFName.of('Cyan'));
    devNNames.push(PDFName.of('Black'));
    const devNCs = PDFArray.withContext(ctx);
    devNCs.push(PDFName.of('DeviceN'));
    devNCs.push(devNNames);
    devNCs.push(PDFName.of('DeviceCMYK'));
    devNCs.push(PDFDict.withContext(ctx));

    const shFn = PDFDict.withContext(ctx);
    shFn.set(PDFName.of('FunctionType'), PDFNumber.of(2));
    const c0 = PDFArray.withContext(ctx);
    c0.push(PDFNumber.of(0));
    c0.push(PDFNumber.of(1)); // Black
    const c1 = PDFArray.withContext(ctx);
    c1.push(PDFNumber.of(1)); // Cyan
    c1.push(PDFNumber.of(0));
    shFn.set(PDFName.of('C0'), c0);
    shFn.set(PDFName.of('C1'), c1);
    shFn.set(PDFName.of('N'), PDFNumber.of(1));

    const shDict = PDFDict.withContext(ctx);
    shDict.set(PDFName.of('ShadingType'), PDFNumber.of(2));
    shDict.set(PDFName.of('ColorSpace'), devNCs);
    const coords = PDFArray.withContext(ctx);
    [0, 0, 1, 0].forEach((v) => coords.push(PDFNumber.of(v)));
    shDict.set(PDFName.of('Coords'), coords);
    shDict.set(PDFName.of('Function'), shFn);
    const shRef = ctx.register(shDict);

    // Luminosity SMask shading (0.8 -> 0)
    const maskFn = PDFDict.withContext(ctx);
    maskFn.set(PDFName.of('FunctionType'), PDFNumber.of(2));
    const mc0 = PDFArray.withContext(ctx);
    mc0.push(PDFNumber.of(0.8));
    const mc1 = PDFArray.withContext(ctx);
    mc1.push(PDFNumber.of(0));
    maskFn.set(PDFName.of('C0'), mc0);
    maskFn.set(PDFName.of('C1'), mc1);
    maskFn.set(PDFName.of('N'), PDFNumber.of(1));
    const maskSh = PDFDict.withContext(ctx);
    maskSh.set(PDFName.of('ShadingType'), PDFNumber.of(2));
    maskSh.set(PDFName.of('ColorSpace'), PDFName.of('DeviceGray'));
    maskSh.set(PDFName.of('Coords'), coords);
    maskSh.set(PDFName.of('Function'), maskFn);
    const maskShMap = PDFDict.withContext(ctx);
    maskShMap.set(PDFName.of('Sh0'), maskSh);
    const maskRes = PDFDict.withContext(ctx);
    maskRes.set(PDFName.of('Shading'), maskShMap);
    const maskFormDict = PDFDict.withContext(ctx);
    maskFormDict.set(PDFName.of('Subtype'), PDFName.of('Form'));
    maskFormDict.set(PDFName.of('Resources'), maskRes);
    const maskFormRef = ctx.register(PDFRawStream.of(maskFormDict, new Uint8Array(0)));
    const smaskDict = PDFDict.withContext(ctx);
    smaskDict.set(PDFName.of('S'), PDFName.of('Luminosity'));
    smaskDict.set(PDFName.of('G'), maskFormRef);
    const gs1Dict = PDFDict.withContext(ctx);
    gs1Dict.set(PDFName.of('SMask'), smaskDict);
    const gs1Ref = ctx.register(gs1Dict);

    // Attach Resources
    const csMap = PDFDict.withContext(ctx);
    csMap.set(PDFName.of('CS1'), cs1Arr);
    const xobjMap = PDFDict.withContext(ctx);
    xobjMap.set(PDFName.of('Im0'), imgRef);
    const fontMap = PDFDict.withContext(ctx);
    fontMap.set(PDFName.of('C2_0'), fontRef);
    const shMap = PDFDict.withContext(ctx);
    shMap.set(PDFName.of('Sh0'), shRef);
    const gsMap = PDFDict.withContext(ctx);
    gsMap.set(PDFName.of('GS1'), gs1Ref);

    const resources = PDFDict.withContext(ctx);
    resources.set(PDFName.of('ColorSpace'), csMap);
    resources.set(PDFName.of('XObject'), xobjMap);
    resources.set(PDFName.of('Font'), fontMap);
    resources.set(PDFName.of('Shading'), shMap);
    resources.set(PDFName.of('ExtGState'), gsMap);
    page.node.set(PDFName.of('Resources'), resources);

    // Content stream matching Adobe Illustrator output
    const stream = [
      'q 0 200 600 500 re W n',
      'q 600 0 0 600 0 200 cm /Im0 Do Q',
      'Q',
      '/CS1 cs 0 0 0 1 scn',
      '0 0 600 200 re f',
      'q 0 200 600 60 re W n',
      'q /GS1 gs 0 60 60 0 300 200 cm /Sh0 sh Q',
      'Q',
      'BT',
      '0.07 0.05 0.1 0 scn',
      '/C2_0 1 Tf',
      '36 0 0 36 28 120 Tm',
      '<010101020103010401050106> Tj',
      'ET',
    ].join('\n');
    const contentRef = ctx.register(
      PDFRawStream.of(PDFDict.withContext(ctx), new TextEncoder().encode(stream))
    );
    page.node.set(PDFName.of('Contents'), contentRef);

    const aiBytes = await pdfDoc.save();
    const res = await importAiBytes(aiBytes, 'real-poster.ai');

    expect(res.warnings).toHaveLength(0);
    const img = res.scene.layers.find((l): l is ImageLayer => l.type === 'image');
    expect(img).toBeDefined();
    expect(img!.width).toBe(2);
    expect(img!.height).toBe(2);
    expect(img!.crop).toBeDefined();
    expect(getAsset(img!.assetId)).toBeDefined();

    const gradPath = res.scene.layers.find(
      (l): l is PathLayer => l.type === 'path' && typeof l.fill === 'object' && l.fill !== null
    );
    expect(gradPath).toBeDefined();
    const grad = gradPath!.fill as GradientPaint;
    expect(grad.kind).toBe('linear');
    expect(grad.stops[0].color).toBe('#000000');
    expect(grad.stops[0].opacity).toBeCloseTo(0.8, 2);
    expect(grad.stops[grad.stops.length - 1].color).toBe('#00aeef');
    expect(grad.stops[grad.stops.length - 1].opacity).toBe(0);

    const txt = res.scene.layers.find((l): l is TextLayer => l.type === 'text');
    expect(txt).toBeDefined();
    expect(txt!.content).toBe('ПРИВЕТ');
    expect(txt!.fontSize).toBe(36); // NOT 144 (4x bug fixed!)
    expect(txt!.fontFamily).toBe('Dela Gothic One');
    expect(txt!.fontWeight).toBe(700);
    // CMYK (0.07, 0.05, 0.10, 0) -> light warm cream via SWOP v2 (#ecece0), NOT dark RGB (#120d1a)!
    expect(txt!.fill).toBe('#ecece0');

    clearAssets();
  });

  it('recovers vectors from .ai saved without PDF compatibility via AIPrivateData', async () => {
    const pdfDoc = await PDFDocument.create();
    const ctx = pdfDoc.context;
    const page = pdfDoc.addPage([300, 400]);

    const placeholderStream =
      'BT /F1 12 Tf 1 0 0 1 10 200 Tm (This is an Adobe Illustrator File that was saved without PDF Content) Tj ET';
    page.node.set(
      PDFName.of('Contents'),
      ctx.register(PDFRawStream.of(PDFDict.withContext(ctx), new TextEncoder().encode(placeholderStream)))
    );

    const psArtwork = `%!PS-Adobe-3.0
%%BoundingBox: 0 0 400 300
%%EndSetup
0 1 1 0 k
50 50 m
350 50 l
350 250 l
50 250 l
h
f
`;
    const privDict = PDFDict.withContext(ctx);
    privDict.set(
      PDFName.of('AIPrivateData1'),
      ctx.register(PDFRawStream.of(PDFDict.withContext(ctx), new TextEncoder().encode(psArtwork)))
    );
    const illDict = PDFDict.withContext(ctx);
    illDict.set(PDFName.of('Private'), privDict);
    const pieceInfo = PDFDict.withContext(ctx);
    pieceInfo.set(PDFName.of('Illustrator'), illDict);
    page.node.set(PDFName.of('PieceInfo'), pieceInfo);

    const bytes = await pdfDoc.save();
    const res = await importAiBytes(bytes, 'no-pdf-compat.ai');

    expect(res.scene.width).toBe(400);
    expect(res.scene.height).toBe(300);
    expect(res.scene.layers.some((l) => l.type === 'path')).toBe(true);
    expect(res.warnings.some((w) => w.includes('без PDF-совместимости'))).toBe(true);
  });

  it('imports .fig skipping Internal Only Canvas, decoding VECTOR commandsBlob, resolving INSTANCE->SYMBOL with overrides, and inflating >64KB chunks without deadlock', async () => {
    clearAssets();

    // Test >64KB chunk inflateChunk directly (regression test for DecompressionStream deadlock)
    const largeData = new Uint8Array(96 * 1024);
    for (let i = 0; i < largeData.length; i += 1) largeData[i] = i & 0xff;
    const compressedLarge = await deflateRawChunk(largeData);
    const decompressedLarge = await inflateChunk(compressedLarge);
    expect(decompressedLarge.byteLength).toBe(largeData.byteLength);
    expect(decompressedLarge[1000]).toBe(largeData[1000]);

    // Build a realistic Kiwi schema with internalOnly, fillGeometry, blobs, symbolData
    const defs: KiwiDefinition[] = [
      {
        name: 'GUID',
        kind: 1,
        fields: [
          { name: 'sessionID', typeId: -4, isArray: false, value: 1 },
          { name: 'localID', typeId: -4, isArray: false, value: 2 },
        ],
      },
      {
        name: 'ParentIndex',
        kind: 1,
        fields: [
          { name: 'guid', typeId: 0, isArray: false, value: 1 },
          { name: 'position', typeId: -6, isArray: false, value: 2 },
        ],
      },
      {
        name: 'Vector',
        kind: 1,
        fields: [
          { name: 'x', typeId: -5, isArray: false, value: 1 },
          { name: 'y', typeId: -5, isArray: false, value: 2 },
        ],
      },
      {
        name: 'Matrix',
        kind: 1,
        fields: [
          { name: 'm00', typeId: -5, isArray: false, value: 1 },
          { name: 'm01', typeId: -5, isArray: false, value: 2 },
          { name: 'm02', typeId: -5, isArray: false, value: 3 },
          { name: 'm10', typeId: -5, isArray: false, value: 4 },
          { name: 'm11', typeId: -5, isArray: false, value: 5 },
          { name: 'm12', typeId: -5, isArray: false, value: 6 },
        ],
      },
      {
        name: 'Color',
        kind: 1,
        fields: [
          { name: 'r', typeId: -5, isArray: false, value: 1 },
          { name: 'g', typeId: -5, isArray: false, value: 2 },
          { name: 'b', typeId: -5, isArray: false, value: 3 },
          { name: 'a', typeId: -5, isArray: false, value: 4 },
        ],
      },
      {
        name: 'Paint',
        kind: 2,
        fields: [
          { name: 'type', typeId: -6, isArray: false, value: 1 },
          { name: 'color', typeId: 4, isArray: false, value: 2 },
          { name: 'opacity', typeId: -5, isArray: false, value: 3 },
          { name: 'visible', typeId: -1, isArray: false, value: 4 },
        ],
      },
      {
        name: 'Path',
        kind: 2,
        fields: [
          { name: 'windingRule', typeId: -6, isArray: false, value: 1 },
          { name: 'commandsBlob', typeId: -4, isArray: false, value: 2 },
        ],
      },
      {
        name: 'GUIDPath',
        kind: 2,
        fields: [{ name: 'guids', typeId: 0, isArray: true, value: 1 }],
      },
      {
        name: 'SymbolOverride',
        kind: 2,
        fields: [
          { name: 'guidPath', typeId: 7, isArray: false, value: 1 },
          { name: 'fillPaints', typeId: 5, isArray: true, value: 2 },
        ],
      },
      {
        name: 'SymbolData',
        kind: 2,
        fields: [
          { name: 'symbolID', typeId: 0, isArray: false, value: 1 },
          { name: 'symbolOverrides', typeId: 8, isArray: true, value: 2 },
        ],
      },
      {
        name: 'NodeChange',
        kind: 2,
        fields: [
          { name: 'guid', typeId: 0, isArray: false, value: 1 },
          { name: 'parentIndex', typeId: 1, isArray: false, value: 2 },
          { name: 'type', typeId: -6, isArray: false, value: 3 },
          { name: 'name', typeId: -6, isArray: false, value: 4 },
          { name: 'internalOnly', typeId: -1, isArray: false, value: 5 },
          { name: 'visible', typeId: -1, isArray: false, value: 6 },
          { name: 'size', typeId: 2, isArray: false, value: 7 },
          { name: 'transform', typeId: 3, isArray: false, value: 8 },
          { name: 'fillPaints', typeId: 5, isArray: true, value: 9 },
          { name: 'fillGeometry', typeId: 6, isArray: true, value: 10 },
          { name: 'symbolData', typeId: 9, isArray: false, value: 11 },
        ],
      },
      {
        name: 'Blob',
        kind: 2,
        fields: [{ name: 'bytes', typeId: -2, isArray: true, value: 1 }],
      },
      {
        name: 'Message',
        kind: 2,
        fields: [
          { name: 'nodeChanges', typeId: 10, isArray: true, value: 1 },
          { name: 'blobs', typeId: 11, isArray: true, value: 2 },
        ],
      },
    ];

    // Triangle commandsBlob: M(20,0) L(40,40) L(0,40) Z
    const triBuf = new ArrayBuffer(1 + 8 + 1 + 8 + 1 + 8 + 1);
    const tdv = new DataView(triBuf);
    let o = 0;
    tdv.setUint8(o++, 1); tdv.setFloat32(o, 20, true); o += 4; tdv.setFloat32(o, 0, true); o += 4;
    tdv.setUint8(o++, 2); tdv.setFloat32(o, 40, true); o += 4; tdv.setFloat32(o, 40, true); o += 4;
    tdv.setUint8(o++, 2); tdv.setFloat32(o, 0, true); o += 4; tdv.setFloat32(o, 40, true); o += 4;
    tdv.setUint8(o++, 0);
    const triBytes = new Uint8Array(triBuf);

    const idMat = { m00: 1, m01: 0, m02: 0, m10: 0, m11: 1, m12: 0 };
    const msg = {
      nodeChanges: [
        { guid: { sessionID: 0, localID: 0 }, type: 'DOCUMENT', name: 'Doc' },
        // Internal Only Canvas comes FIRST (must be skipped!)
        {
          guid: { sessionID: 0, localID: 1 },
          parentIndex: { guid: { sessionID: 0, localID: 0 }, position: '!' },
          type: 'CANVAS',
          name: 'Internal Only Canvas',
          internalOnly: true,
        },
        {
          guid: { sessionID: 0, localID: 2 },
          parentIndex: { guid: { sessionID: 0, localID: 1 }, position: '!' },
          type: 'BRUSH',
          name: 'Brush1',
        },
        // Master SYMBOL living in internal canvas
        {
          guid: { sessionID: 0, localID: 10 },
          parentIndex: { guid: { sessionID: 0, localID: 1 }, position: '"' },
          type: 'SYMBOL',
          name: 'IconBadge',
          size: { x: 40, y: 40 },
          transform: idMat,
        },
        {
          guid: { sessionID: 0, localID: 11 },
          parentIndex: { guid: { sessionID: 0, localID: 10 }, position: '!' },
          type: 'VECTOR',
          name: 'TriangleIcon',
          visible: true,
          size: { x: 40, y: 40 },
          transform: idMat,
          fillPaints: [{ type: 'SOLID', color: { r: 1, g: 0, b: 0, a: 1 }, opacity: 1, visible: true }],
          fillGeometry: [{ windingRule: 'ODD', commandsBlob: 0 }],
        },
        // Real user canvas
        {
          guid: { sessionID: 1, localID: 1 },
          parentIndex: { guid: { sessionID: 0, localID: 0 }, position: '"' },
          type: 'CANVAS',
          name: 'Main Page',
        },
        {
          guid: { sessionID: 1, localID: 2 },
          parentIndex: { guid: { sessionID: 1, localID: 1 }, position: '!' },
          type: 'FRAME',
          name: 'Hero Screen',
          visible: true,
          size: { x: 800, y: 600 },
          transform: idMat,
          fillPaints: [{ type: 'SOLID', color: { r: 0.1, g: 0.1, b: 0.1, a: 1 }, opacity: 1, visible: true }],
        },
        // INSTANCE of IconBadge with color override to green (#00ff00)
        {
          guid: { sessionID: 1, localID: 3 },
          parentIndex: { guid: { sessionID: 1, localID: 2 }, position: '!' },
          type: 'INSTANCE',
          name: 'GreenBadge',
          visible: true,
          size: { x: 40, y: 40 },
          transform: { m00: 1, m01: 0, m02: 100, m10: 0, m11: 1, m12: 50 },
          symbolData: {
            symbolID: { sessionID: 0, localID: 10 },
            symbolOverrides: [
              {
                guidPath: { guids: [{ sessionID: 0, localID: 11 }] },
                fillPaints: [{ type: 'SOLID', color: { r: 0, g: 1, b: 0, a: 1 }, opacity: 1, visible: true }],
              },
            ],
          },
        },
      ],
      blobs: [{ bytes: triBytes }],
    };

    const schemaRaw = await deflateRawChunk(encodeKiwiSchema(defs));
    const dataRaw = await deflateRawChunk(encodeKiwiMessage(defs, 'Message', msg));
    const writer = new ByteWriter();
    writer.writeBytes(new TextEncoder().encode('fig-kiwi'));
    writer.writeUint32LE(15);
    writer.writeUint32LE(schemaRaw.byteLength);
    writer.writeBytes(schemaRaw);
    writer.writeUint32LE(dataRaw.byteLength);
    writer.writeBytes(dataRaw);

    const zip = new JSZip();
    zip.file('canvas.fig', writer.toUint8Array());
    zip.file('meta.json', JSON.stringify({ file_name: 'IconKit' }));
    const figBytes = await zip.generateAsync({ type: 'uint8array' });

    const res = await importFigBytes(figBytes, 'IconKit.fig');
    expect(res.scene.name).toBe('IconKit');
    expect(res.scene.width).toBe(800);
    expect(res.scene.height).toBe(600);
    expect(res.scene.background).toBe('#1a1a1a');

    // INSTANCE should resolve master SYMBOL's VECTOR child with 3 triangle anchors and overridden green fill!
    const badge = res.scene.layers[0] as FrameLayer;
    expect(badge.type).toBe('frame');
    expect(badge.name).toBe('GreenBadge');
    expect(badge.children).toHaveLength(1);
    const tri = badge.children[0] as PathLayer;
    expect(tri.type).toBe('path');
    expect(tri.subpaths[0].anchors).toHaveLength(3);
    expect(tri.subpaths[0].closed).toBe(true);
    expect(tri.fillRule).toBe('evenodd');
    expect(tri.fill).toBe('#00ff00');
  });
});
