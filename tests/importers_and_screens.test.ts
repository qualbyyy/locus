import { describe, expect, it } from 'vitest';
import JSZip from 'jszip';
import { deflateRawSync } from 'node:zlib';
import { sanitizeSettings } from '../src/core/settings';
import { resolveThemeTokens } from '../src/core/themes';
import { createDefaultScene, type Scene } from '../src/core/types';
import { buildRoundedRectSubPath } from '../src/engine/geometry';
import { importAiBytes } from '../src/export/importAi';
import { importFigBytes } from '../src/export/importFig';
import { sceneToAiBytes } from '../src/export/toAi';

/* ── Minimal Kiwi encoder helper for constructing valid .fig test fixtures ──── */

class KiwiWriter {
  private buf: number[] = [];

  writeByte(b: number) {
    this.buf.push(b & 0xff);
  }

  writeVarUint(v: number) {
    let val = v >>> 0;
    do {
      let byte = val & 0x7f;
      val >>>= 7;
      if (val !== 0) byte |= 0x80;
      this.buf.push(byte);
    } while (val !== 0);
  }

  writeVarInt(v: number) {
    this.writeVarUint(((v << 1) ^ (v >> 31)) >>> 0);
  }

  writeVarFloat(f: number) {
    if (f === 0) {
      this.buf.push(0);
      return;
    }
    const ab = new ArrayBuffer(4);
    const dv = new DataView(ab);
    dv.setFloat32(0, f, true);
    let bits = dv.getUint32(0, true);
    bits = ((bits >>> 23) | (bits << 9)) >>> 0;
    if ((bits & 0xff) === 0) {
      this.buf.push(0);
      return;
    }
    this.buf.push(bits & 0xff, (bits >>> 8) & 0xff, (bits >>> 16) & 0xff, (bits >>> 24) & 0xff);
  }

  writeString(s: string) {
    const encoded = new TextEncoder().encode(s);
    for (const b of encoded) this.buf.push(b);
    this.buf.push(0);
  }

  toUint8Array(): Uint8Array {
    return new Uint8Array(this.buf);
  }
}

function buildMinimalFigCanvasBytes(): Uint8Array {
  // Schema definitions:
  // 0: enum NodeType { CANVAS=1, FRAME=2, RECTANGLE=3, TEXT=4 }
  // 1: enum PaintType { SOLID=1 }
  // 2: struct GUID { uint sessionID, uint localID }
  // 3: struct ParentIndex { GUID guid, string position }
  // 4: struct Vector { float x, float y }
  // 5: struct Matrix { float m00, float m01, float m02, float m10, float m11, float m12 }
  // 6: struct Color { float r, float g, float b, float a }
  // 7: message Paint { 1: PaintType type, 2: Color color, 3: float opacity, 4: bool visible }
  // 8: message TextData { 1: string characters }
  // 9: message NodeChange { 1: GUID guid, 2: ParentIndex parentIndex, 3: NodeType type, 4: string name,
  //                         5: Vector size, 6: Matrix transform, 7: Paint[] fillPaints, 8: TextData textData, 9: float fontSize }
  // 10: message Message { 1: NodeChange[] nodeChanges }
  const sw = new KiwiWriter();
  const defs: Array<{
    name: string;
    kind: 0 | 1 | 2;
    fields: Array<[string, number, boolean, number]>;
  }> = [
    {
      name: 'NodeType',
      kind: 0,
      fields: [
        ['CANVAS', 0, false, 1],
        ['FRAME', 0, false, 2],
        ['RECTANGLE', 0, false, 3],
        ['TEXT', 0, false, 4],
      ],
    },
    { name: 'PaintType', kind: 0, fields: [['SOLID', 0, false, 1]] },
    {
      name: 'GUID',
      kind: 1,
      fields: [
        ['sessionID', -4, false, 1],
        ['localID', -4, false, 2],
      ],
    },
    {
      name: 'ParentIndex',
      kind: 1,
      fields: [
        ['guid', 2, false, 1],
        ['position', -6, false, 2],
      ],
    },
    {
      name: 'Vector',
      kind: 1,
      fields: [
        ['x', -5, false, 1],
        ['y', -5, false, 2],
      ],
    },
    {
      name: 'Matrix',
      kind: 1,
      fields: [
        ['m00', -5, false, 1],
        ['m01', -5, false, 2],
        ['m02', -5, false, 3],
        ['m10', -5, false, 4],
        ['m11', -5, false, 5],
        ['m12', -5, false, 6],
      ],
    },
    {
      name: 'Color',
      kind: 1,
      fields: [
        ['r', -5, false, 1],
        ['g', -5, false, 2],
        ['b', -5, false, 3],
        ['a', -5, false, 4],
      ],
    },
    {
      name: 'Paint',
      kind: 2,
      fields: [
        ['type', 1, false, 1],
        ['color', 6, false, 2],
        ['opacity', -5, false, 3],
        ['visible', -1, false, 4],
      ],
    },
    { name: 'TextData', kind: 2, fields: [['characters', -6, false, 1]] },
    {
      name: 'NodeChange',
      kind: 2,
      fields: [
        ['guid', 2, false, 1],
        ['parentIndex', 3, false, 2],
        ['type', 0, false, 3],
        ['name', -6, false, 4],
        ['size', 4, false, 5],
        ['transform', 5, false, 6],
        ['fillPaints', 7, true, 7],
        ['textData', 8, false, 8],
        ['fontSize', -5, false, 9],
      ],
    },
    { name: 'Message', kind: 2, fields: [['nodeChanges', 9, true, 1]] },
  ];

  sw.writeVarUint(defs.length);
  for (const def of defs) {
    sw.writeString(def.name);
    sw.writeByte(def.kind);
    sw.writeVarUint(def.fields.length);
    for (const [fName, typeId, isArray, val] of def.fields) {
      sw.writeString(fName);
      sw.writeVarInt(typeId);
      sw.writeByte(isArray ? 1 : 0);
      sw.writeVarUint(val);
    }
  }

  // Encode Message with 5 nodes: CANVAS(1:1), FRAME(1:2 "Home"), FRAME(1:3 "Profile"), RECTANGLE(1:4), TEXT(1:5)
  const dw = new KiwiWriter();
  dw.writeVarUint(1); // Message.nodeChanges
  dw.writeVarUint(5); // 5 nodes

  // 1. CANVAS 1:1
  dw.writeVarUint(1); dw.writeVarUint(1); dw.writeVarUint(1);
  dw.writeVarUint(3); dw.writeVarUint(1); // CANVAS
  dw.writeVarUint(4); dw.writeString('Page 1');
  dw.writeVarUint(0);

  // 2. FRAME 1:2 (child of 1:1)
  dw.writeVarUint(1); dw.writeVarUint(1); dw.writeVarUint(2);
  dw.writeVarUint(2); dw.writeVarUint(1); dw.writeVarUint(1); dw.writeString('a');
  dw.writeVarUint(3); dw.writeVarUint(2); // FRAME
  dw.writeVarUint(4); dw.writeString('Home');
  dw.writeVarUint(5); dw.writeVarFloat(393); dw.writeVarFloat(852);
  dw.writeVarUint(6);
  dw.writeVarFloat(1); dw.writeVarFloat(0); dw.writeVarFloat(0);
  dw.writeVarFloat(0); dw.writeVarFloat(1); dw.writeVarFloat(0);
  dw.writeVarUint(0);

  // 3. FRAME 1:3 (child of 1:1)
  dw.writeVarUint(1); dw.writeVarUint(1); dw.writeVarUint(3);
  dw.writeVarUint(2); dw.writeVarUint(1); dw.writeVarUint(1); dw.writeString('b');
  dw.writeVarUint(3); dw.writeVarUint(2); // FRAME
  dw.writeVarUint(4); dw.writeString('Profile');
  dw.writeVarUint(5); dw.writeVarFloat(393); dw.writeVarFloat(852);
  dw.writeVarUint(6);
  dw.writeVarFloat(1); dw.writeVarFloat(0); dw.writeVarFloat(480);
  dw.writeVarFloat(0); dw.writeVarFloat(1); dw.writeVarFloat(0);
  dw.writeVarUint(0);

  // 4. RECTANGLE 1:4 (child of 1:2)
  dw.writeVarUint(1); dw.writeVarUint(1); dw.writeVarUint(4);
  dw.writeVarUint(2); dw.writeVarUint(1); dw.writeVarUint(2); dw.writeString('a');
  dw.writeVarUint(3); dw.writeVarUint(3); // RECTANGLE
  dw.writeVarUint(4); dw.writeString('Button');
  dw.writeVarUint(5); dw.writeVarFloat(200); dw.writeVarFloat(48);
  dw.writeVarUint(6);
  dw.writeVarFloat(1); dw.writeVarFloat(0); dw.writeVarFloat(20);
  dw.writeVarFloat(0); dw.writeVarFloat(1); dw.writeVarFloat(100);
  dw.writeVarUint(7); dw.writeVarUint(1); // 1 fill paint
  dw.writeVarUint(1); dw.writeVarUint(1); // SOLID
  dw.writeVarUint(2); dw.writeVarFloat(0); dw.writeVarFloat(0.44); dw.writeVarFloat(0.9); dw.writeVarFloat(1);
  dw.writeVarUint(4); dw.writeByte(1);
  dw.writeVarUint(0); // end Paint
  dw.writeVarUint(0); // end NodeChange

  // 5. TEXT 1:5 (child of 1:2)
  dw.writeVarUint(1); dw.writeVarUint(1); dw.writeVarUint(5);
  dw.writeVarUint(2); dw.writeVarUint(1); dw.writeVarUint(2); dw.writeString('b');
  dw.writeVarUint(3); dw.writeVarUint(4); // TEXT
  dw.writeVarUint(4); dw.writeString('Heading');
  dw.writeVarUint(5); dw.writeVarFloat(180); dw.writeVarFloat(32);
  dw.writeVarUint(6);
  dw.writeVarFloat(1); dw.writeVarFloat(0); dw.writeVarFloat(20);
  dw.writeVarFloat(0); dw.writeVarFloat(1); dw.writeVarFloat(40);
  dw.writeVarUint(8); dw.writeVarUint(1); dw.writeString('Привет Figma'); dw.writeVarUint(0);
  dw.writeVarUint(9); dw.writeVarFloat(24);
  dw.writeVarUint(0); // end NodeChange

  dw.writeVarUint(0); // end Message

  const chunk0 = deflateRawSync(sw.toUint8Array());
  const chunk1 = deflateRawSync(dw.toUint8Array());

  const totalLen = 8 + 4 + 4 + chunk0.byteLength + 4 + chunk1.byteLength;
  const out = new Uint8Array(totalLen);
  const dv = new DataView(out.buffer);
  out.set(new TextEncoder().encode('fig-kiwi'), 0);
  dv.setUint32(8, 15, true);
  dv.setUint32(12, chunk0.byteLength, true);
  out.set(chunk0, 16);
  const c1Off = 16 + chunk0.byteLength;
  dv.setUint32(c1Off, chunk1.byteLength, true);
  out.set(chunk1, c1Off + 4);
  return out;
}

describe('Unified AI & Figma (.fig) importers', () => {
  it('round-trips a Locus scene through Adobe Illustrator (.ai) PDF stream', async () => {
    const source: Scene = {
      version: 1,
      name: 'Poster AI',
      width: 600,
      height: 400,
      dpi: 72,
      background: '#ffffff',
      layers: [
        {
          id: 'rect_1',
          name: 'Card',
          type: 'path',
          visible: true,
          locked: false,
          x: 300,
          y: 200,
          rotation: 0,
          scaleX: 1,
          scaleY: 1,
          opacity: 1,
          subpaths: [buildRoundedRectSubPath(200, 120, 0)],
          fill: '#0070e7',
          stroke: null,
          fillRule: 'nonzero',
        },
      ],
    };

    const aiBytes = await sceneToAiBytes(source);
    const imported = await importAiBytes(aiBytes, 'Poster AI.ai');

    expect(imported.scene.name).toBe('Poster AI');
    expect(imported.scene.width).toBe(600);
    expect(imported.scene.height).toBe(400);
    expect(imported.scene.layers.length).toBeGreaterThanOrEqual(1);
    const firstPath = imported.scene.layers.find((l) => l.type === 'path');
    expect(firstPath).toBeDefined();
    expect(firstPath?.fill).toBe('#0070e7');
  });

  it('imports legacy PostScript .ai vector contours', async () => {
    const ps = `%!PS-Adobe-3.0
%%BoundingBox: 0 0 400 300
%%EndSetup
0 0 1 0 k
50 50 m
250 50 l
250 150 l
50 150 l
f
`;
    const imported = await importAiBytes(new TextEncoder().encode(ps), 'Legacy.ai');
    expect(imported.scene.width).toBe(400);
    expect(imported.scene.height).toBe(300);
    expect(imported.scene.layers.length).toBe(1);
    expect(imported.scene.layers[0].type).toBe('path');
  });

  it('imports a ZIP-wrapped Figma (.fig) Kiwi file into multi-screen artboards and layers', async () => {
    const zip = new JSZip();
    zip.file('meta.json', JSON.stringify({ file_name: 'Mobile App UI' }));
    zip.file('canvas.fig', buildMinimalFigCanvasBytes());
    const figBytes = await zip.generateAsync({ type: 'uint8array' });

    const imported = await importFigBytes(figBytes, 'app.fig');
    expect(imported.scene.name).toBe('Mobile App UI');
    expect(imported.scene.artboards?.length).toBe(2);
    expect(imported.scene.artboards?.[0].name).toBe('Home');
    expect(imported.scene.artboards?.[1].name).toBe('Profile');
    expect(imported.scene.artboards?.[0].width).toBe(393);
    expect(imported.scene.artboards?.[0].height).toBe(852);

    const rectLayer = imported.scene.layers.find((l) => l.type === 'path');
    const textLayer = imported.scene.layers.find((l) => l.type === 'text');
    expect(rectLayer?.name).toBe('Button');
    expect(textLayer && textLayer.type === 'text' ? textLayer.content : '').toBe('Привет Figma');
  });
});

describe('Multi-screen UI scenes and Free layout settings', () => {
  it('creates multiple side-by-side screens when screenCount > 1', () => {
    const scene = createDefaultScene({
      name: 'App Flow',
      width: 393,
      height: 852,
      screenCount: 3,
    });
    expect(scene.artboards?.length).toBe(3);
    expect(scene.artboards?.[0].x).toBe(0);
    expect(scene.artboards?.[1].x).toBe(393 + 80);
    expect(scene.artboards?.[2].x).toBe((393 + 80) * 2);
  });

  it('preserves free workspace layout and floating panel coordinates in settings', () => {
    const sanitized = sanitizeSettings({
      workspaceLayout: 'free',
      layersFloatingPos: { x: 120, y: 90 },
      layersFloatingHeight: 460,
      inspectorFloatingPos: { x: 840, y: 110 },
      inspectorFloatingHeight: 520,
    });
    expect(sanitized.workspaceLayout).toBe('free');
    expect(sanitized.layersFloatingPos).toEqual({ x: 120, y: 90 });
    expect(sanitized.layersFloatingHeight).toBe(460);
    expect(sanitized.inspectorFloatingPos).toEqual({ x: 840, y: 110 });
    expect(sanitized.inspectorFloatingHeight).toBe(520);
  });

  it('recomputes the full surface palette dynamically for the Material theme when accent changes', () => {
    const green = resolveThemeTokens('midnight', '#1f9d74');
    const rose = resolveThemeTokens('midnight', '#d4497a');
    expect(green.bg).not.toBe(rose.bg);
    expect(green.panel).not.toBe(rose.panel);
    expect(green.canvas).not.toBe(rose.canvas);
    expect(green.shell).not.toBe(rose.shell);
    expect(green.border).not.toBe(rose.border);
  });
});
