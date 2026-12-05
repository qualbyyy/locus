import JSZip from 'jszip';
import {
  PDFContext,
  PDFDict,
  PDFName,
  PDFRawStream,
  decodePDFRawStream,
} from 'pdf-lib';
import { ARTBOARD_DEFAULT_GAP, PRIMARY_ARTBOARD_ID } from '../core/artboards';
import { inferImageMimeType, registerAssetFromBytes } from '../core/assets';
import { createLayerId } from '../core/commands';
import { clamp } from '../core/math';
import { rgbToHex } from '../core/themes';
import type {
  Artboard,
  AutoLayoutConfig,
  FrameLayer,
  GroupLayer,
  ImageLayer,
  Layer,
  Paint,
  PathLayer,
  StrokeStyle,
  TextAlign,
  TextLayer,
} from '../core/types';
import {
  buildRoundedRectSubPath,
  createEllipseSubPaths,
  createPolygonSubPaths,
  createStarSubPaths,
} from '../engine/geometry';
import type { ImportedSceneResult } from './importAi';

/* ── Compact Figma Kiwi binary decoder ──────────────────────────────────────── */

interface KiwiField {
  name: string;
  typeId: number;
  isArray: boolean;
  value: number;
}

interface KiwiDefinition {
  name: string;
  kind: 0 | 1 | 2; // 0 = ENUM, 1 = STRUCT, 2 = MESSAGE
  fields: KiwiField[];
}

class ByteReader {
  private view: DataView;
  offset = 0;

  constructor(private bytes: Uint8Array) {
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }

  get remaining(): number {
    return this.bytes.byteLength - this.offset;
  }

  readByte(): number {
    if (this.offset >= this.bytes.byteLength) {
      throw new Error('Unexpected EOF in Kiwi stream');
    }
    return this.bytes[this.offset++];
  }

  readVarUint(): number {
    let value = 0;
    let shift = 0;
    for (let i = 0; i < 6; i += 1) {
      const byte = this.readByte();
      value |= (byte & 0x7f) << shift;
      if ((byte & 0x80) === 0) return value >>> 0;
      shift += 7;
    }
    return value >>> 0;
  }

  readVarInt(): number {
    const u = this.readVarUint();
    return (u >>> 1) ^ -(u & 1);
  }

  readVarUint64(): number {
    let result = 0;
    let mult = 1;
    for (let i = 0; i < 10; i += 1) {
      const byte = this.readByte();
      result += (byte & 0x7f) * mult;
      if ((byte & 0x80) === 0) break;
      mult *= 128;
    }
    return result;
  }

  readVarInt64(): number {
    const u = this.readVarUint64();
    return u % 2 === 0 ? u / 2 : -(u + 1) / 2;
  }

  readVarFloat(): number {
    const first = this.readByte();
    if (first === 0) return 0;
    const b1 = this.readByte();
    const b2 = this.readByte();
    const b3 = this.readByte();
    const rotated = (first | (b1 << 8) | (b2 << 16) | (b3 << 24)) >>> 0;
    const bits = ((rotated << 23) | (rotated >>> 9)) >>> 0;
    const buf = new ArrayBuffer(4);
    const dv = new DataView(buf);
    dv.setUint32(0, bits, true);
    return dv.getFloat32(0, true);
  }

  readString(): string {
    const start = this.offset;
    while (this.offset < this.bytes.byteLength && this.bytes[this.offset] !== 0) {
      this.offset += 1;
    }
    const slice = this.bytes.subarray(start, this.offset);
    if (this.offset < this.bytes.byteLength) this.offset += 1; // consume NUL
    return new TextDecoder('utf-8').decode(slice);
  }

  readUint32LE(): number {
    if (this.offset + 4 > this.bytes.byteLength) {
      throw new Error('Unexpected EOF reading uint32');
    }
    const v = this.view.getUint32(this.offset, true);
    this.offset += 4;
    return v;
  }
}

function decodeKiwiSchema(bytes: Uint8Array): KiwiDefinition[] {
  const reader = new ByteReader(bytes);
  const definitionCount = reader.readVarUint();
  const defs: KiwiDefinition[] = [];
  for (let i = 0; i < definitionCount; i += 1) {
    const name = reader.readString();
    const kind = reader.readByte() as 0 | 1 | 2;
    const fieldCount = reader.readVarUint();
    const fields: KiwiField[] = [];
    for (let j = 0; j < fieldCount; j += 1) {
      const fName = reader.readString();
      const typeId = reader.readVarInt();
      const isArray = (reader.readByte() & 1) !== 0;
      const value = reader.readVarUint();
      fields.push({ name: fName, typeId, isArray, value });
    }
    defs.push({ name, kind, fields });
  }
  return defs;
}

function decodeKiwiMessage(
  defs: KiwiDefinition[],
  rootTypeName: string,
  bytes: Uint8Array
): Record<string, unknown> {
  const reader = new ByteReader(bytes);
  const enumMaps = defs.map((def) => {
    if (def.kind !== 0) return null;
    const map = new Map<number, string>();
    for (const f of def.fields) map.set(f.value, f.name);
    return map;
  });
  const msgFieldMaps = defs.map((def) => {
    if (def.kind !== 2) return null;
    const map = new Map<number, KiwiField>();
    for (const f of def.fields) map.set(f.value, f);
    return map;
  });

  const readValue = (typeId: number): unknown => {
    if (typeId < 0) {
      switch (typeId) {
        case -1:
          return reader.readByte() !== 0; // bool
        case -2:
          return reader.readByte(); // byte
        case -3:
          return reader.readVarInt(); // int
        case -4:
          return reader.readVarUint(); // uint
        case -5:
          return reader.readVarFloat(); // float
        case -6:
          return reader.readString(); // string
        case -7:
          return reader.readVarInt64(); // int64
        case -8:
          return reader.readVarUint64(); // uint64
        default:
          throw new Error(`Unknown Kiwi primitive typeId: ${typeId}`);
      }
    }

    const def = defs[typeId];
    if (!def) throw new Error(`Unknown Kiwi definition index: ${typeId}`);

    if (def.kind === 0) {
      const val = reader.readVarUint();
      return enumMaps[typeId]?.get(val) ?? val;
    }

    if (def.kind === 1) {
      const obj: Record<string, unknown> = {};
      for (const field of def.fields) {
        obj[field.name] = readField(field);
      }
      return obj;
    }

    // MESSAGE
    const obj: Record<string, unknown> = {};
    const fMap = msgFieldMaps[typeId]!;
    while (reader.remaining > 0) {
      const tag = reader.readVarUint();
      if (tag === 0) break;
      const field = fMap.get(tag);
      if (!field) {
        throw new Error(`Unknown field tag ${tag} in Kiwi message ${def.name}`);
      }
      obj[field.name] = readField(field);
    }
    return obj;
  };

  const readField = (field: KiwiField): unknown => {
    if (!field.isArray) return readValue(field.typeId);
    const len = reader.readVarUint();
    if (field.typeId === -2) {
      // byte[] -> Uint8Array
      const out = new Uint8Array(len);
      for (let i = 0; i < len; i += 1) out[i] = reader.readByte();
      return out;
    }
    const arr: unknown[] = [];
    for (let i = 0; i < len; i += 1) {
      arr.push(readValue(field.typeId));
    }
    return arr;
  };

  const rootIdx = defs.findIndex((d) => d.name === rootTypeName);
  if (rootIdx < 0) {
    throw new Error(`Kiwi root type "${rootTypeName}" not found`);
  }
  return readValue(rootIdx) as Record<string, unknown>;
}

function inflateWithPdfLib(chunk: Uint8Array, hasZlibHeader: boolean): Uint8Array {
  let payload = chunk;
  if (!hasZlibHeader) {
    payload = new Uint8Array(chunk.byteLength + 2);
    payload[0] = 0x78;
    payload[1] = 0x9c;
    payload.set(chunk, 2);
  }
  const ctx = PDFContext.create();
  const dict = PDFDict.withContext(ctx);
  dict.set(PDFName.of('Filter'), PDFName.of('FlateDecode'));
  const stream = PDFRawStream.of(dict, payload);
  return decodePDFRawStream(stream).decode();
}

async function inflateChunk(chunk: Uint8Array): Promise<Uint8Array> {
  // Check for zstd magic: 28 B5 2F FD
  if (
    chunk.byteLength >= 4 &&
    chunk[0] === 0x28 &&
    chunk[1] === 0xb5 &&
    chunk[2] === 0x2f &&
    chunk[3] === 0xfd
  ) {
    throw new Error('ZSTD_UNSUPPORTED');
  }

  if (typeof DecompressionStream !== 'undefined') {
    const runStream = async (format: 'deflate-raw' | 'deflate'): Promise<Uint8Array> => {
      const ds = new DecompressionStream(format);
      const writer = ds.writable.getWriter();
      await writer.write(new Uint8Array(chunk));
      await writer.close();
      const buf = await new Response(ds.readable).arrayBuffer();
      return new Uint8Array(buf);
    };
    try {
      return await runStream('deflate-raw');
    } catch {
      try {
        return await runStream('deflate');
      } catch {
        // Fall through to pure-JS pdf-lib FlateDecode
      }
    }
  }

  try {
    return inflateWithPdfLib(chunk, false);
  } catch {
    return inflateWithPdfLib(chunk, true);
  }
}

/* ── Figma Node -> Locus Scene mapping ──────────────────────────────────────── */

interface FigGuid {
  sessionID?: number;
  localID?: number;
}

interface FigPaint {
  type?: string;
  color?: { r?: number; g?: number; b?: number; a?: number };
  opacity?: number;
  visible?: boolean;
  image?: { hash?: Uint8Array };
}

interface FigNode {
  guid?: FigGuid;
  parentIndex?: { guid?: FigGuid; position?: string };
  type?: string;
  name?: string;
  visible?: boolean;
  locked?: boolean;
  opacity?: number;
  size?: { x?: number; y?: number };
  transform?: {
    m00?: number;
    m01?: number;
    m02?: number;
    m10?: number;
    m11?: number;
    m12?: number;
  };
  fillPaints?: FigPaint[];
  strokePaints?: FigPaint[];
  strokeWeight?: number;
  cornerRadius?: number;
  rectangleTopLeftCornerRadius?: number;
  rectangleTopRightCornerRadius?: number;
  rectangleBottomRightCornerRadius?: number;
  rectangleBottomLeftCornerRadius?: number;
  frameMaskDisabled?: boolean;
  stackMode?: string;
  stackSpacing?: number;
  stackHorizontalPadding?: number;
  stackVerticalPadding?: number;
  stackPaddingRight?: number;
  stackPaddingBottom?: number;
  textData?: { characters?: string };
  fontSize?: number;
  fontName?: { family?: string; style?: string };
  textAlignHorizontal?: string;
  count?: number;
  starInnerScale?: number;
}

function guidKey(g?: FigGuid): string {
  return `${g?.sessionID ?? 0}:${g?.localID ?? 0}`;
}

function bytesToHex(bytes?: Uint8Array): string {
  if (!bytes) return '';
  let out = '';
  for (let i = 0; i < bytes.length; i += 1) {
    out += bytes[i].toString(16).padStart(2, '0');
  }
  return out;
}

function figColorToHex(c?: { r?: number; g?: number; b?: number }): string {
  return rgbToHex(
    Math.round(clamp(c?.r ?? 0, 0, 1) * 255),
    Math.round(clamp(c?.g ?? 0, 0, 1) * 255),
    Math.round(clamp(c?.b ?? 0, 0, 1) * 255)
  );
}

function extractFirstSolidColor(paints?: FigPaint[]): {
  color: string | null;
  imageHash: string | null;
} {
  if (!Array.isArray(paints)) return { color: null, imageHash: null };
  let imageHash: string | null = null;
  for (let i = paints.length - 1; i >= 0; i -= 1) {
    const p = paints[i];
    if (!p || p.visible === false || (typeof p.opacity === 'number' && p.opacity <= 0.001)) {
      continue;
    }
    if (p.type === 'IMAGE' && p.image?.hash) {
      imageHash = bytesToHex(p.image.hash);
    }
    if (p.type === 'SOLID' && p.color) {
      return { color: figColorToHex(p.color), imageHash };
    }
  }
  return { color: null, imageHash };
}

function extractNodePose(node: FigNode): {
  x: number;
  y: number;
  w: number;
  h: number;
  rotation: number;
} {
  const w = Math.max(1, Number(node.size?.x ?? 100));
  const h = Math.max(1, Number(node.size?.y ?? 100));
  const t = node.transform;
  const m00 = t?.m00 ?? 1;
  const m10 = t?.m10 ?? 0;
  const m02 = t?.m02 ?? 0;
  const m12 = t?.m12 ?? 0;
  const rotation = Math.round((Math.atan2(m10, m00) * 180) / Math.PI);
  return { x: m02, y: m12, w, h, rotation };
}

function extractCornerRadius(node: FigNode): number {
  if (typeof node.cornerRadius === 'number' && node.cornerRadius > 0) {
    return node.cornerRadius;
  }
  const tl = node.rectangleTopLeftCornerRadius ?? 0;
  const tr = node.rectangleTopRightCornerRadius ?? 0;
  const br = node.rectangleBottomRightCornerRadius ?? 0;
  const bl = node.rectangleBottomLeftCornerRadius ?? 0;
  return Math.max(0, Math.round((tl + tr + br + bl) / 4));
}

function mapTextAlign(raw?: string): TextAlign {
  if (raw === 'CENTER') return 'center';
  if (raw === 'RIGHT') return 'right';
  if (raw === 'JUSTIFIED') return 'justify';
  return 'left';
}

function stripExt(fileName?: string): string {
  const cleaned = (fileName ?? '').replace(/\.[^.]+$/, '').trim();
  return cleaned || 'Импорт Figma';
}

function isZipBytes(bytes: Uint8Array): boolean {
  return (
    bytes.byteLength >= 4 &&
    bytes[0] === 0x50 &&
    bytes[1] === 0x4b &&
    bytes[2] === 0x03 &&
    bytes[3] === 0x04
  );
}

async function parseKiwiFigPayload(
  canvasBytes: Uint8Array
): Promise<FigNode[]> {
  const prelude = new TextDecoder('ascii').decode(canvasBytes.subarray(0, 8));
  if (prelude !== 'fig-kiwi' && prelude !== 'fig-jam.') {
    throw new Error('Некорректный заголовок .fig (ожидается fig-kiwi)');
  }
  const reader = new ByteReader(canvasBytes);
  reader.offset = 8;
  reader.readUint32LE(); // version

  const chunks: Uint8Array[] = [];
  while (reader.remaining >= 4 && chunks.length < 2) {
    const len = reader.readUint32LE();
    if (len === 0 || len > reader.remaining) break;
    chunks.push(canvasBytes.subarray(reader.offset, reader.offset + len));
    reader.offset += len;
  }

  if (chunks.length < 2) {
    throw new Error('В файле .fig отсутствуют данные схемы или узлов');
  }

  const schemaBytes = await inflateChunk(chunks[0]);
  const dataBytes = await inflateChunk(chunks[1]);

  const defs = decodeKiwiSchema(schemaBytes);
  const message = decodeKiwiMessage(defs, 'Message', dataBytes);
  return Array.isArray(message.nodeChanges)
    ? (message.nodeChanges as FigNode[])
    : [];
}

async function convertFigNodeToLayer(
  node: FigNode,
  childrenMap: Map<string, FigNode[]>,
  imageMap: Map<string, Uint8Array>,
  offsetX: number,
  offsetY: number,
  depth = 0
): Promise<Layer | null> {
  if (depth > 16) return null;
  const pose = extractNodePose(node);
  const visible = node.visible !== false;
  const locked = Boolean(node.locked);
  const opacity = clamp(typeof node.opacity === 'number' ? node.opacity : 1, 0, 1);
  const cx = Number((offsetX + pose.x + pose.w / 2).toFixed(2));
  const cy = Number((offsetY + pose.y + pose.h / 2).toFixed(2));
  const name = (node.name ?? '').trim() || node.type || 'Слой';

  const fillInfo = extractFirstSolidColor(node.fillPaints);
  const strokeInfo = extractFirstSolidColor(node.strokePaints);
  const stroke: StrokeStyle | null =
    strokeInfo.color && (node.strokeWeight ?? 0) > 0
      ? {
          color: strokeInfo.color,
          width: Math.max(0.5, Number((node.strokeWeight ?? 1).toFixed(2))),
          lineCap: 'round',
          lineJoin: 'round',
        }
      : null;

  if (node.type === 'TEXT') {
    const content = node.textData?.characters?.trim() ?? '';
    if (!content) return null;
    const fontSize = clamp(Math.round(node.fontSize ?? 16), 6, 400);
    const isBold = /bold|semibold|heavy|black|700|800|900/i.test(node.fontName?.style ?? '');
    const textLayer: TextLayer = {
      id: createLayerId('fig_txt'),
      name: name.slice(0, 40),
      type: 'text',
      visible,
      locked,
      x: Number((offsetX + pose.x).toFixed(2)),
      y: Number((offsetY + pose.y).toFixed(2)),
      rotation: pose.rotation,
      scaleX: 1,
      scaleY: 1,
      opacity,
      content,
      fontSize,
      fontFamily: 'Lytkin',
      fontWeight: isBold ? 700 : 400,
      lineHeight: 1.25,
      fill: (fillInfo.color ?? '#111111') as Paint,
      align: mapTextAlign(node.textAlignHorizontal),
      ...(pose.w > 20 ? { boxWidth: Math.round(pose.w) } : {}),
    };
    return textLayer;
  }

  // Image fill on rectangle / frame without children
  const rawChildren = childrenMap.get(guidKey(node.guid)) ?? [];
  if (fillInfo.imageHash && rawChildren.length === 0) {
    const imgBytes = imageMap.get(fillInfo.imageHash);
    if (imgBytes) {
      const mimeType = inferImageMimeType(`${fillInfo.imageHash}.png`, imgBytes);
      const asset = await registerAssetFromBytes({
        bytes: imgBytes,
        name: `${name}.png`,
        mimeType,
      });
      const imgLayer: ImageLayer = {
        id: createLayerId('fig_img'),
        name,
        type: 'image',
        visible,
        locked,
        x: cx,
        y: cy,
        rotation: pose.rotation,
        scaleX: pose.w / Math.max(1, asset.naturalWidth),
        scaleY: pose.h / Math.max(1, asset.naturalHeight),
        opacity,
        assetId: asset.id,
        width: asset.naturalWidth,
        height: asset.naturalHeight,
      };
      return imgLayer;
    }
  }

  if (
    node.type === 'FRAME' ||
    node.type === 'COMPONENT' ||
    node.type === 'INSTANCE' ||
    node.type === 'SYMBOL' ||
    node.type === 'SECTION'
  ) {
    const children: Layer[] = [];
    for (const child of rawChildren) {
      const mapped = await convertFigNodeToLayer(
        child,
        childrenMap,
        imageMap,
        -pose.w / 2,
        -pose.h / 2,
        depth + 1
      );
      if (mapped) children.push(mapped);
    }

    let autoLayout: AutoLayoutConfig | undefined;
    if (node.stackMode === 'HORIZONTAL' || node.stackMode === 'VERTICAL') {
      autoLayout = {
        enabled: true,
        direction: node.stackMode === 'HORIZONTAL' ? 'horizontal' : 'vertical',
        gap: Math.max(0, Math.round(node.stackSpacing ?? 8)),
        paddingTop: Math.max(0, Math.round(node.stackVerticalPadding ?? 0)),
        paddingRight: Math.max(0, Math.round(node.stackPaddingRight ?? node.stackHorizontalPadding ?? 0)),
        paddingBottom: Math.max(0, Math.round(node.stackPaddingBottom ?? node.stackVerticalPadding ?? 0)),
        paddingLeft: Math.max(0, Math.round(node.stackHorizontalPadding ?? 0)),
        alignItems: 'start',
        justifyContent: 'start',
      };
    }

    const radius = extractCornerRadius(node);
    const frameLayer: FrameLayer = {
      id: createLayerId('fig_frame'),
      name,
      type: 'frame',
      visible,
      locked,
      x: cx,
      y: cy,
      rotation: pose.rotation,
      scaleX: 1,
      scaleY: 1,
      opacity,
      width: Math.round(pose.w),
      height: Math.round(pose.h),
      fill: fillInfo.color,
      stroke,
      ...(radius > 0 ? { cornerRadius: radius } : {}),
      clipContent: node.frameMaskDisabled !== true,
      ...(autoLayout ? { autoLayout } : {}),
      ...(node.type === 'COMPONENT' || node.type === 'SYMBOL' ? { isComponent: true } : {}),
      children,
    };
    return frameLayer;
  }

  if (node.type === 'GROUP' || node.type === 'BOOLEAN_OPERATION') {
    const children: Layer[] = [];
    for (const child of rawChildren) {
      const mapped = await convertFigNodeToLayer(
        child,
        childrenMap,
        imageMap,
        offsetX,
        offsetY,
        depth + 1
      );
      if (mapped) children.push(mapped);
    }
    if (children.length === 0) return null;
    const group: GroupLayer = {
      id: createLayerId('fig_grp'),
      name,
      type: 'group',
      visible,
      locked,
      x: 0,
      y: 0,
      rotation: 0,
      scaleX: 1,
      scaleY: 1,
      opacity,
      children,
    };
    return group;
  }

  // Shapes: RECTANGLE, ROUNDED_RECTANGLE, ELLIPSE, REGULAR_POLYGON, STAR, LINE, VECTOR
  const radius = extractCornerRadius(node);
  let subpaths;
  if (node.type === 'ELLIPSE') {
    subpaths = createEllipseSubPaths(pose.w, pose.h);
  } else if (node.type === 'REGULAR_POLYGON') {
    subpaths = createPolygonSubPaths(pose.w, pose.h, Math.max(3, Math.round(node.count ?? 3)));
  } else if (node.type === 'STAR') {
    subpaths = createStarSubPaths(
      pose.w,
      pose.h,
      Math.max(3, Math.round(node.count ?? 5)),
      clamp(node.starInnerScale ?? 0.382, 0.1, 0.9)
    );
  } else if (node.type === 'LINE') {
    subpaths = [
      {
        closed: false,
        anchors: [
          { x: -pose.w / 2, y: 0, handleIn: { x: 0, y: 0 }, handleOut: { x: 0, y: 0 }, smooth: false },
          { x: pose.w / 2, y: 0, handleIn: { x: 0, y: 0 }, handleOut: { x: 0, y: 0 }, smooth: false },
        ],
      },
    ];
  } else {
    subpaths = [buildRoundedRectSubPath(pose.w, pose.h, radius)];
  }

  const pathLayer: PathLayer = {
    id: createLayerId('fig_shape'),
    name,
    type: 'path',
    visible,
    locked,
    x: cx,
    y: cy,
    rotation: pose.rotation,
    scaleX: 1,
    scaleY: 1,
    opacity,
    subpaths,
    fill: fillInfo.color,
    stroke,
    fillRule: 'nonzero',
  };
  return pathLayer;
}

export async function importFigBytes(
  bytes: Uint8Array,
  fileName?: string
): Promise<ImportedSceneResult> {
  if (!bytes || bytes.byteLength < 12) {
    throw new Error('Файл .fig пуст или повреждён');
  }

  const warnings: string[] = [];
  let docName = stripExt(fileName);
  let canvasBytes: Uint8Array | null = null;
  let thumbnailBytes: Uint8Array | null = null;
  const imageMap = new Map<string, Uint8Array>();

  if (isZipBytes(bytes)) {
    const zip = await JSZip.loadAsync(bytes);
    const metaEntry = zip.file('meta.json');
    if (metaEntry) {
      try {
        const meta = JSON.parse(await metaEntry.async('text')) as { file_name?: string };
        if (typeof meta.file_name === 'string' && meta.file_name.trim()) {
          docName = meta.file_name.trim();
        }
      } catch {
        // ignore invalid meta.json
      }
    }
    const canvasEntry = zip.file('canvas.fig');
    if (canvasEntry) {
      canvasBytes = await canvasEntry.async('uint8array');
    }
    const thumbEntry = zip.file('thumbnail.png');
    if (thumbEntry) {
      thumbnailBytes = await thumbEntry.async('uint8array');
    }
    for (const [entryPath, entry] of Object.entries(zip.files)) {
      if (!entry.dir && entryPath.startsWith('images/')) {
        const hash = entryPath.slice('images/'.length).trim().toLowerCase();
        if (hash) {
          imageMap.set(hash, await entry.async('uint8array'));
        }
      }
    }
  } else {
    canvasBytes = bytes;
  }

  let nodes: FigNode[] = [];
  if (canvasBytes) {
    try {
      nodes = await parseKiwiFigPayload(canvasBytes);
    } catch (err) {
      if (thumbnailBytes) {
        const asset = await registerAssetFromBytes({
          bytes: thumbnailBytes,
          name: `${docName}.png`,
          mimeType: 'image/png',
        });
        const w = Math.max(320, asset.naturalWidth);
        const h = Math.max(240, asset.naturalHeight);
        return {
          scene: {
            version: 1,
            name: docName,
            width: w,
            height: h,
            dpi: 72,
            background: '#ffffff',
            layers: [
              {
                id: createLayerId('fig_thumb'),
                name: `${docName} (превью)`,
                type: 'image',
                visible: true,
                locked: false,
                x: w / 2,
                y: h / 2,
                rotation: 0,
                scaleX: 1,
                scaleY: 1,
                opacity: 1,
                assetId: asset.id,
                width: asset.naturalWidth,
                height: asset.naturalHeight,
              },
            ],
          },
          warnings: [
            err instanceof Error && err.message === 'ZSTD_UNSUPPORTED'
              ? 'Файл .fig сжат Zstandard — открыто встроенное превью. Для редактируемых слоёв экспортируйте из Figma в SVG.'
              : 'Открыто встроенное превью .fig (часть векторных данных не поддерживается).',
          ],
        };
      }
      throw new Error(
        err instanceof Error && err.message === 'ZSTD_UNSUPPORTED'
          ? 'Этот .fig использует сжатие Zstandard. Экспортируйте макет из Figma в SVG и откройте его в Locus.'
          : err instanceof Error
            ? err.message
            : 'Не удалось прочитать файл Figma (.fig)'
      );
    }
  }

  // Build parent -> sorted children index
  const childrenMap = new Map<string, FigNode[]>();
  const canvases: FigNode[] = [];
  for (const node of nodes) {
    if (node.type === 'CANVAS') {
      canvases.push(node);
    }
    const pGuid = node.parentIndex?.guid;
    if (pGuid) {
      const key = guidKey(pGuid);
      const list = childrenMap.get(key) ?? [];
      list.push(node);
      childrenMap.set(key, list);
    }
  }
  for (const list of childrenMap.values()) {
    list.sort((a, b) =>
      (a.parentIndex?.position ?? '').localeCompare(b.parentIndex?.position ?? '')
    );
  }

  // Pick the first canvas with visible children
  const activeCanvas =
    canvases.find((c) => (childrenMap.get(guidKey(c.guid))?.length ?? 0) > 0) ??
    canvases[0];
  const topNodes = activeCanvas ? (childrenMap.get(guidKey(activeCanvas.guid)) ?? []) : [];

  const screenNodes = topNodes.filter(
    (n) => n.type === 'FRAME' || n.type === 'SECTION' || n.type === 'COMPONENT'
  );

  const artboards: Artboard[] = [];
  const allLayers: Layer[] = [];

  if (screenNodes.length > 0) {
    let cursorX = 0;
    for (let i = 0; i < screenNodes.length; i += 1) {
      const screen = screenNodes[i];
      const pose = extractNodePose(screen);
      const width = clamp(Math.round(pose.w), 64, 16000);
      const height = clamp(Math.round(pose.h), 64, 16000);
      const abX = cursorX;
      const abY = 0;
      cursorX += width + ARTBOARD_DEFAULT_GAP;

      const bgInfo = extractFirstSolidColor(screen.fillPaints);
      artboards.push({
        id: i === 0 ? PRIMARY_ARTBOARD_ID : `artboard_${i + 1}`,
        name: (screen.name ?? '').trim() || `Экран ${i + 1}`,
        x: abX,
        y: abY,
        width,
        height,
        background: bgInfo.color ?? '#ffffff',
      });

      const screenChildren = childrenMap.get(guidKey(screen.guid)) ?? [];
      for (const child of screenChildren) {
        const mapped = await convertFigNodeToLayer(
          child,
          childrenMap,
          imageMap,
          abX,
          abY,
          0
        );
        if (mapped) allLayers.push(mapped);
      }
    }
  } else {
    // Loose shapes without top-level screens
    let maxW = 1080;
    let maxH = 1080;
    for (const node of topNodes) {
      const pose = extractNodePose(node);
      maxW = Math.max(maxW, Math.round(pose.x + pose.w + 40));
      maxH = Math.max(maxH, Math.round(pose.y + pose.h + 40));
      const mapped = await convertFigNodeToLayer(node, childrenMap, imageMap, 0, 0, 0);
      if (mapped) allLayers.push(mapped);
    }
    artboards.push({
      id: PRIMARY_ARTBOARD_ID,
      name: activeCanvas?.name?.trim() || 'Экран 1',
      x: 0,
      y: 0,
      width: clamp(maxW, 64, 16000),
      height: clamp(maxH, 64, 16000),
      background: '#ffffff',
    });
  }

  const first = artboards[0];
  return {
    scene: {
      version: 1,
      name: docName,
      width: first.width,
      height: first.height,
      dpi: 72,
      background: first.background,
      ...(artboards.length > 1 ? { artboards } : {}),
      layers: allLayers,
    },
    warnings,
  };
}
