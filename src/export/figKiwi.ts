import { decompress as decompressZstd } from 'fzstd';
import {
  PDFContext,
  PDFDict,
  PDFName,
  PDFRawStream,
  decodePDFRawStream,
} from 'pdf-lib';

const MAX_KIWI_BYTE_ARRAY_BYTES = 64 * 1024 * 1024;
const MAX_KIWI_ARRAY_LENGTH = 1_000_000;
const MAX_KIWI_DEPTH = 64;
const MAX_INFLATED_BYTES = 64 * 1024 * 1024;
const INFLATE_LIMIT_ERROR = 'Распакованный поток превышает лимит 64 МБ';

function isInflateLimitError(err: unknown): boolean {
  return err instanceof Error && err.message === INFLATE_LIMIT_ERROR;
}

export interface KiwiField {
  name: string;
  typeId: number;
  isArray: boolean;
  value: number;
}

export interface KiwiDefinition {
  name: string;
  kind: 0 | 1 | 2; // 0 = ENUM, 1 = STRUCT, 2 = MESSAGE
  fields: KiwiField[];
}

export class ByteReader {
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

export class ByteWriter {
  private buf: number[] = [];
  private f32View = new DataView(new ArrayBuffer(4));

  writeByte(b: number): void {
    this.buf.push(b & 0xff);
  }

  writeBytes(bytes: Uint8Array): void {
    for (let i = 0; i < bytes.length; i += 1) {
      this.buf.push(bytes[i]);
    }
  }

  writeVarUint(value: number): void {
    let v = value >>> 0;
    while (v >= 0x80) {
      this.buf.push((v & 0x7f) | 0x80);
      v >>>= 7;
    }
    this.buf.push(v & 0x7f);
  }

  writeVarInt(value: number): void {
    const v = value | 0;
    const encoded = ((v << 1) ^ (v >> 31)) >>> 0;
    this.writeVarUint(encoded);
  }

  writeVarUint64(value: number): void {
    let v = Math.max(0, Math.floor(value));
    while (v >= 128) {
      this.buf.push((v % 128) | 0x80);
      v = Math.floor(v / 128);
    }
    this.buf.push(v % 128);
  }

  writeVarInt64(value: number): void {
    const v = Math.trunc(value);
    const u = v >= 0 ? v * 2 : -v * 2 - 1;
    this.writeVarUint64(u);
  }

  writeVarFloat(value: number): void {
    if (!Number.isFinite(value) || value === 0) {
      this.buf.push(0);
      return;
    }
    this.f32View.setFloat32(0, value, true);
    const bits = this.f32View.getUint32(0, true);
    const rotated = ((bits >>> 23) | (bits << 9)) >>> 0;
    const first = rotated & 0xff;
    if (first === 0) {
      this.buf.push(0);
      return;
    }
    this.buf.push(
      first,
      (rotated >>> 8) & 0xff,
      (rotated >>> 16) & 0xff,
      (rotated >>> 24) & 0xff
    );
  }

  writeString(value: string): void {
    const encoded = new TextEncoder().encode(value);
    for (let i = 0; i < encoded.length; i += 1) {
      if (encoded[i] !== 0) {
        this.buf.push(encoded[i]);
      }
    }
    this.buf.push(0);
  }

  writeUint32LE(value: number): void {
    const v = value >>> 0;
    this.buf.push(v & 0xff, (v >>> 8) & 0xff, (v >>> 16) & 0xff, (v >>> 24) & 0xff);
  }

  toUint8Array(): Uint8Array {
    return new Uint8Array(this.buf);
  }
}

export function decodeKiwiSchema(bytes: Uint8Array): KiwiDefinition[] {
  const reader = new ByteReader(bytes);
  const definitionCount = reader.readVarUint();
  if (definitionCount > MAX_KIWI_ARRAY_LENGTH) {
    throw new Error('Kiwi schema contains too many definitions');
  }
  const defs: KiwiDefinition[] = [];
  for (let i = 0; i < definitionCount; i += 1) {
    const name = reader.readString();
    const kind = reader.readByte() as 0 | 1 | 2;
    const fieldCount = reader.readVarUint();
    if (fieldCount > MAX_KIWI_ARRAY_LENGTH) {
      throw new Error('Kiwi schema definition contains too many fields');
    }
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

export function encodeKiwiSchema(defs: KiwiDefinition[]): Uint8Array {
  const writer = new ByteWriter();
  writer.writeVarUint(defs.length);
  for (const def of defs) {
    writer.writeString(def.name);
    writer.writeByte(def.kind);
    writer.writeVarUint(def.fields.length);
    for (const field of def.fields) {
      writer.writeString(field.name);
      writer.writeVarInt(field.typeId);
      writer.writeByte(field.isArray ? 1 : 0);
      writer.writeVarUint(field.value);
    }
  }
  return writer.toUint8Array();
}

export function decodeKiwiMessage(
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

  const readValue = (typeId: number, depth: number): unknown => {
    if (depth > MAX_KIWI_DEPTH) {
      throw new Error('Kiwi message exceeds maximum nesting depth');
    }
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
      const obj: Record<string, unknown> = Object.create(null);
      for (const field of def.fields) {
        const val = readField(field, depth + 1);
        if (field.name !== '__proto__' && field.name !== 'constructor' && field.name !== 'prototype') {
          obj[field.name] = val;
        }
      }
      return obj;
    }

    // MESSAGE
    const obj: Record<string, unknown> = Object.create(null);
    const fMap = msgFieldMaps[typeId]!;
    while (reader.remaining > 0) {
      const tag = reader.readVarUint();
      if (tag === 0) break;
      const field = fMap.get(tag);
      if (!field) {
        throw new Error(`Unknown field tag ${tag} in Kiwi message ${def.name}`);
      }
      const val = readField(field, depth + 1);
      if (field.name !== '__proto__' && field.name !== 'constructor' && field.name !== 'prototype') {
        obj[field.name] = val;
      }
    }
    return obj;
  };

  const readField = (field: KiwiField, depth: number): unknown => {
    if (!field.isArray) return readValue(field.typeId, depth);
    const len = reader.readVarUint();
    if (field.typeId === -2) {
      if (len > MAX_KIWI_BYTE_ARRAY_BYTES) {
        throw new Error('Kiwi byte array exceeds maximum size');
      }
      if (len > reader.remaining) {
        throw new Error('Unexpected EOF in Kiwi byte array');
      }
      const out = new Uint8Array(len);
      for (let i = 0; i < len; i += 1) out[i] = reader.readByte();
      return out;
    }
    if (len > MAX_KIWI_ARRAY_LENGTH || len > reader.remaining) {
      throw new Error('Kiwi array length exceeds input bounds');
    }
    const arr: unknown[] = [];
    for (let i = 0; i < len; i += 1) {
      const before = reader.offset;
      arr.push(readValue(field.typeId, depth + 1));
      if (reader.offset <= before) {
        throw new Error('Kiwi array decoder made no progress');
      }
    }
    return arr;
  };

  const rootIdx = defs.findIndex((d) => d.name === rootTypeName);
  if (rootIdx < 0) {
    throw new Error(`Kiwi root type "${rootTypeName}" not found`);
  }
  return readValue(rootIdx, 0) as Record<string, unknown>;
}

export function encodeKiwiMessage(
  defs: KiwiDefinition[],
  rootTypeName: string,
  value: Record<string, unknown>
): Uint8Array {
  const writer = new ByteWriter();
  const enumReverseMaps = defs.map((def) => {
    if (def.kind !== 0) return null;
    const map = new Map<string, number>();
    for (const f of def.fields) map.set(f.name, f.value);
    return map;
  });

  const writeValue = (typeId: number, val: unknown): void => {
    if (typeId < 0) {
      switch (typeId) {
        case -1:
          writer.writeByte(val ? 1 : 0);
          return;
        case -2:
          writer.writeByte(typeof val === 'number' ? val : 0);
          return;
        case -3:
          writer.writeVarInt(typeof val === 'number' ? val : 0);
          return;
        case -4:
          writer.writeVarUint(typeof val === 'number' ? val : 0);
          return;
        case -5:
          writer.writeVarFloat(typeof val === 'number' ? val : 0);
          return;
        case -6:
          writer.writeString(typeof val === 'string' ? val : '');
          return;
        case -7:
          writer.writeVarInt64(typeof val === 'number' ? val : 0);
          return;
        case -8:
          writer.writeVarUint64(typeof val === 'number' ? val : 0);
          return;
        default:
          throw new Error(`Unknown Kiwi primitive typeId: ${typeId}`);
      }
    }

    const def = defs[typeId];
    if (!def) throw new Error(`Unknown Kiwi definition index: ${typeId}`);

    if (def.kind === 0) {
      if (typeof val === 'string') {
        const mapped = enumReverseMaps[typeId]?.get(val) ?? 0;
        writer.writeVarUint(mapped);
      } else {
        writer.writeVarUint(typeof val === 'number' ? val : 0);
      }
      return;
    }

    const obj = (val && typeof val === 'object' ? val : {}) as Record<string, unknown>;
    if (def.kind === 1) {
      for (const field of def.fields) {
        writeField(field, obj[field.name]);
      }
      return;
    }

    // MESSAGE
    for (const field of def.fields) {
      const fVal = obj[field.name];
      if (fVal === undefined || fVal === null) continue;
      writer.writeVarUint(field.value);
      writeField(field, fVal);
    }
    writer.writeVarUint(0);
  };

  const writeField = (field: KiwiField, val: unknown): void => {
    if (!field.isArray) {
      writeValue(field.typeId, val);
      return;
    }
    if (field.typeId === -2 && val instanceof Uint8Array) {
      writer.writeVarUint(val.byteLength);
      writer.writeBytes(val);
      return;
    }
    const arr = Array.isArray(val) ? val : [];
    writer.writeVarUint(arr.length);
    for (let i = 0; i < arr.length; i += 1) {
      writeValue(field.typeId, arr[i]);
    }
  };

  const rootIdx = defs.findIndex((d) => d.name === rootTypeName);
  if (rootIdx < 0) {
    throw new Error(`Kiwi root type "${rootTypeName}" not found`);
  }
  writeValue(rootIdx, value);
  return writer.toUint8Array();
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

async function readBoundedInflatedStream(
  stream: ReadableStream<Uint8Array>
): Promise<Uint8Array> {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value || value.byteLength === 0) continue;
      total += value.byteLength;
      if (total > MAX_INFLATED_BYTES) {
        await reader.cancel().catch(() => {});
        throw new Error(INFLATE_LIMIT_ERROR);
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

function readZstdFrameContentSize(chunk: Uint8Array): number | null {
  if (chunk.byteLength < 6) return null;
  const fhd = chunk[4];
  const fcsFlag = (fhd >> 6) & 3;
  const singleSegment = ((fhd >> 5) & 1) === 1;
  const dictIdFlag = fhd & 3;
  let pos = 5;
  if (!singleSegment) pos += 1; // Window_Descriptor
  const dictSizes = [0, 1, 2, 4];
  pos += dictSizes[dictIdFlag];
  const fcsSize = fcsFlag === 0 ? (singleSegment ? 1 : 0) : 1 << fcsFlag;
  if (fcsSize === 0 || pos + fcsSize > chunk.byteLength) return null;
  if (fcsSize === 1) return chunk[pos];
  if (fcsSize === 2) return (chunk[pos] | (chunk[pos + 1] << 8)) + 256;
  if (fcsSize === 4) {
    return (
      chunk[pos] +
      chunk[pos + 1] * 256 +
      chunk[pos + 2] * 65536 +
      chunk[pos + 3] * 16777216
    );
  }
  const low =
    chunk[pos] +
    chunk[pos + 1] * 256 +
    chunk[pos + 2] * 65536 +
    chunk[pos + 3] * 16777216;
  const high =
    chunk[pos + 4] +
    chunk[pos + 5] * 256 +
    chunk[pos + 6] * 65536 +
    chunk[pos + 7] * 16777216;
  return high > 0 ? Number.MAX_SAFE_INTEGER : low;
}

export async function inflateChunk(chunk: Uint8Array): Promise<Uint8Array> {
  if (chunk.byteLength > MAX_INFLATED_BYTES) {
    throw new Error(INFLATE_LIMIT_ERROR);
  }
  // Zstandard magic: 28 B5 2F FD
  if (
    chunk.byteLength >= 4 &&
    chunk[0] === 0x28 &&
    chunk[1] === 0xb5 &&
    chunk[2] === 0x2f &&
    chunk[3] === 0xfd
  ) {
    const declaredSize = readZstdFrameContentSize(chunk);
    if (declaredSize !== null && declaredSize > MAX_INFLATED_BYTES) {
      throw new Error(INFLATE_LIMIT_ERROR);
    }
    const out = decompressZstd(chunk);
    if (out.byteLength > MAX_INFLATED_BYTES) {
      throw new Error(INFLATE_LIMIT_ERROR);
    }
    return out;
  }

  if (typeof DecompressionStream !== 'undefined') {
    const runStream = async (format: 'deflate-raw' | 'deflate'): Promise<Uint8Array> => {
      const ds = new DecompressionStream(format);
      const readPromise = readBoundedInflatedStream(ds.readable);
      const writer = ds.writable.getWriter();
      const writePromise = writer.write(new Uint8Array(chunk)).then(() => writer.close());
      try {
        const [buf] = await Promise.all([readPromise, writePromise]);
        return buf;
      } catch (err) {
        writePromise.catch(() => {});
        await writer.abort().catch(() => {});
        throw err;
      }
    };
    try {
      return await runStream('deflate-raw');
    } catch (err) {
      if (isInflateLimitError(err)) throw err;
      try {
        return await runStream('deflate');
      } catch (err2) {
        if (isInflateLimitError(err2)) throw err2;
        // Fall through to pure-JS pdf-lib FlateDecode
      }
    }
  }

  try {
    const out = inflateWithPdfLib(chunk, false);
    if (out.byteLength > MAX_INFLATED_BYTES) {
      throw new Error(INFLATE_LIMIT_ERROR);
    }
    return out;
  } catch (err) {
    if (isInflateLimitError(err)) throw err;
    const out = inflateWithPdfLib(chunk, true);
    if (out.byteLength > MAX_INFLATED_BYTES) {
      throw new Error(INFLATE_LIMIT_ERROR);
    }
    return out;
  }
}

export async function deflateRawChunk(data: Uint8Array): Promise<Uint8Array> {
  if (typeof CompressionStream !== 'undefined') {
    try {
      const cs = new CompressionStream('deflate-raw');
      const readPromise = new Response(cs.readable).arrayBuffer();
      const writer = cs.writable.getWriter();
      const writePromise = writer.write(new Uint8Array(data)).then(() => writer.close());
      const [buf] = await Promise.all([readPromise, writePromise]);
      return new Uint8Array(buf);
    } catch {
      // Fall through to stored deflate blocks
    }
  }

  // RFC 1951 stored (uncompressed) deflate blocks
  const blocks: number[] = [];
  const maxBlock = 65535;
  let offset = 0;
  do {
    const len = Math.min(maxBlock, data.byteLength - offset);
    const isFinal = offset + len >= data.byteLength ? 1 : 0;
    const nlen = (~len) & 0xffff;
    blocks.push(
      isFinal,
      len & 0xff,
      (len >>> 8) & 0xff,
      nlen & 0xff,
      (nlen >>> 8) & 0xff
    );
    for (let i = 0; i < len; i += 1) {
      blocks.push(data[offset + i]);
    }
    offset += len;
  } while (offset < data.byteLength);

  return new Uint8Array(blocks);
}

/* ── Standard Figma-compatible Kiwi Schema for .fig export ─────────────────── */

function buildFigSchema(): KiwiDefinition[] {
  const defs: Array<{
    name: string;
    kind: 0 | 1 | 2;
    fields: Array<{ name: string; type: number | string; isArray?: boolean; value: number }>;
  }> = [
    {
      name: 'NodeType',
      kind: 0,
      fields: [
        { name: 'DOCUMENT', type: 0, value: 0 },
        { name: 'CANVAS', type: 0, value: 1 },
        { name: 'FRAME', type: 0, value: 2 },
        { name: 'GROUP', type: 0, value: 3 },
        { name: 'VECTOR', type: 0, value: 4 },
        { name: 'BOOLEAN_OPERATION', type: 0, value: 5 },
        { name: 'STAR', type: 0, value: 6 },
        { name: 'LINE', type: 0, value: 7 },
        { name: 'ELLIPSE', type: 0, value: 8 },
        { name: 'REGULAR_POLYGON', type: 0, value: 9 },
        { name: 'RECTANGLE', type: 0, value: 10 },
        { name: 'TEXT', type: 0, value: 11 },
        { name: 'SLICE', type: 0, value: 12 },
        { name: 'SYMBOL', type: 0, value: 13 },
        { name: 'INSTANCE', type: 0, value: 14 },
        { name: 'SECTION', type: 0, value: 22 },
        { name: 'COMPONENT', type: 0, value: 23 },
        { name: 'ROUNDED_RECTANGLE', type: 0, value: 24 },
      ],
    },
    {
      name: 'PaintType',
      kind: 0,
      fields: [
        { name: 'SOLID', type: 0, value: 0 },
        { name: 'GRADIENT_LINEAR', type: 0, value: 1 },
        { name: 'GRADIENT_RADIAL', type: 0, value: 2 },
        { name: 'GRADIENT_ANGULAR', type: 0, value: 3 },
        { name: 'GRADIENT_DIAMOND', type: 0, value: 4 },
        { name: 'IMAGE', type: 0, value: 5 },
      ],
    },
    {
      name: 'EffectType',
      kind: 0,
      fields: [
        { name: 'INNER_SHADOW', type: 0, value: 0 },
        { name: 'DROP_SHADOW', type: 0, value: 1 },
        { name: 'FOREGROUND_BLUR', type: 0, value: 2 },
        { name: 'BACKGROUND_BLUR', type: 0, value: 3 },
        { name: 'LAYER_BLUR', type: 0, value: 4 },
      ],
    },
    {
      name: 'StackMode',
      kind: 0,
      fields: [
        { name: 'NONE', type: 0, value: 0 },
        { name: 'HORIZONTAL', type: 0, value: 1 },
        { name: 'VERTICAL', type: 0, value: 2 },
      ],
    },
    {
      name: 'TextAlignHorizontal',
      kind: 0,
      fields: [
        { name: 'LEFT', type: 0, value: 0 },
        { name: 'CENTER', type: 0, value: 1 },
        { name: 'RIGHT', type: 0, value: 2 },
        { name: 'JUSTIFIED', type: 0, value: 3 },
      ],
    },
    {
      name: 'BlendMode',
      kind: 0,
      fields: [
        { name: 'PASS_THROUGH', type: 0, value: 0 },
        { name: 'NORMAL', type: 0, value: 1 },
        { name: 'DARKEN', type: 0, value: 2 },
        { name: 'MULTIPLY', type: 0, value: 3 },
        { name: 'COLOR_BURN', type: 0, value: 5 },
        { name: 'LIGHTEN', type: 0, value: 6 },
        { name: 'SCREEN', type: 0, value: 7 },
        { name: 'COLOR_DODGE', type: 0, value: 9 },
        { name: 'OVERLAY', type: 0, value: 10 },
        { name: 'SOFT_LIGHT', type: 0, value: 11 },
        { name: 'HARD_LIGHT', type: 0, value: 12 },
        { name: 'DIFFERENCE', type: 0, value: 13 },
        { name: 'EXCLUSION', type: 0, value: 14 },
        { name: 'HUE', type: 0, value: 15 },
        { name: 'SATURATION', type: 0, value: 16 },
        { name: 'COLOR', type: 0, value: 17 },
        { name: 'LUMINOSITY', type: 0, value: 18 },
      ],
    },
    {
      name: 'GUID',
      kind: 1,
      fields: [
        { name: 'sessionID', type: -4, value: 1 },
        { name: 'localID', type: -4, value: 2 },
      ],
    },
    {
      name: 'Vector',
      kind: 1,
      fields: [
        { name: 'x', type: -5, value: 1 },
        { name: 'y', type: -5, value: 2 },
      ],
    },
    {
      name: 'Matrix',
      kind: 1,
      fields: [
        { name: 'm00', type: -5, value: 1 },
        { name: 'm01', type: -5, value: 2 },
        { name: 'm02', type: -5, value: 3 },
        { name: 'm10', type: -5, value: 4 },
        { name: 'm11', type: -5, value: 5 },
        { name: 'm12', type: -5, value: 6 },
      ],
    },
    {
      name: 'Color',
      kind: 1,
      fields: [
        { name: 'r', type: -5, value: 1 },
        { name: 'g', type: -5, value: 2 },
        { name: 'b', type: -5, value: 3 },
        { name: 'a', type: -5, value: 4 },
      ],
    },
    {
      name: 'ParentIndex',
      kind: 2,
      fields: [
        { name: 'guid', type: 'GUID', value: 1 },
        { name: 'position', type: -6, value: 2 },
      ],
    },
    {
      name: 'ColorStop',
      kind: 2,
      fields: [
        { name: 'color', type: 'Color', value: 1 },
        { name: 'position', type: -5, value: 2 },
      ],
    },
    {
      name: 'FontName',
      kind: 2,
      fields: [
        { name: 'family', type: -6, value: 1 },
        { name: 'style', type: -6, value: 2 },
        { name: 'postscript', type: -6, value: 3 },
      ],
    },
    {
      name: 'Image',
      kind: 2,
      fields: [
        { name: 'hash', type: -2, isArray: true, value: 1 },
        { name: 'name', type: -6, value: 2 },
      ],
    },
    {
      name: 'Paint',
      kind: 2,
      fields: [
        { name: 'type', type: 'PaintType', value: 1 },
        { name: 'color', type: 'Color', value: 2 },
        { name: 'opacity', type: -5, value: 3 },
        { name: 'visible', type: -1, value: 4 },
        { name: 'blendMode', type: 'BlendMode', value: 5 },
        { name: 'stops', type: 'ColorStop', isArray: true, value: 6 },
        { name: 'transform', type: 'Matrix', value: 7 },
        { name: 'image', type: 'Image', value: 8 },
      ],
    },
    {
      name: 'Effect',
      kind: 2,
      fields: [
        { name: 'type', type: 'EffectType', value: 1 },
        { name: 'color', type: 'Color', value: 2 },
        { name: 'offset', type: 'Vector', value: 3 },
        { name: 'radius', type: -5, value: 4 },
        { name: 'visible', type: -1, value: 5 },
        { name: 'spread', type: -5, value: 6 },
      ],
    },
    {
      name: 'TextData',
      kind: 2,
      fields: [{ name: 'characters', type: -6, value: 1 }],
    },
    {
      name: 'NodeChange',
      kind: 2,
      fields: [
        { name: 'guid', type: 'GUID', value: 1 },
        { name: 'parentIndex', type: 'ParentIndex', value: 2 },
        { name: 'type', type: 'NodeType', value: 3 },
        { name: 'name', type: -6, value: 4 },
        { name: 'visible', type: -1, value: 5 },
        { name: 'locked', type: -1, value: 6 },
        { name: 'opacity', type: -5, value: 7 },
        { name: 'size', type: 'Vector', value: 8 },
        { name: 'transform', type: 'Matrix', value: 9 },
        { name: 'blendMode', type: 'BlendMode', value: 10 },
        { name: 'fillPaints', type: 'Paint', isArray: true, value: 11 },
        { name: 'strokePaints', type: 'Paint', isArray: true, value: 12 },
        { name: 'strokeWeight', type: -5, value: 13 },
        { name: 'cornerRadius', type: -5, value: 14 },
        { name: 'rectangleTopLeftCornerRadius', type: -5, value: 15 },
        { name: 'rectangleTopRightCornerRadius', type: -5, value: 16 },
        { name: 'rectangleBottomRightCornerRadius', type: -5, value: 17 },
        { name: 'rectangleBottomLeftCornerRadius', type: -5, value: 18 },
        { name: 'frameMaskDisabled', type: -1, value: 19 },
        { name: 'stackMode', type: 'StackMode', value: 20 },
        { name: 'stackSpacing', type: -5, value: 21 },
        { name: 'stackHorizontalPadding', type: -5, value: 22 },
        { name: 'stackVerticalPadding', type: -5, value: 23 },
        { name: 'stackPaddingRight', type: -5, value: 24 },
        { name: 'stackPaddingBottom', type: -5, value: 25 },
        { name: 'textData', type: 'TextData', value: 26 },
        { name: 'fontSize', type: -5, value: 27 },
        { name: 'fontName', type: 'FontName', value: 28 },
        { name: 'textAlignHorizontal', type: 'TextAlignHorizontal', value: 29 },
        { name: 'effects', type: 'Effect', isArray: true, value: 30 },
        { name: 'count', type: -4, value: 31 },
        { name: 'starInnerScale', type: -5, value: 32 },
      ],
    },
    {
      name: 'Message',
      kind: 2,
      fields: [{ name: 'nodeChanges', type: 'NodeChange', isArray: true, value: 1 }],
    },
  ];

  const idxByName = new Map<string, number>();
  defs.forEach((d, idx) => idxByName.set(d.name, idx));

  return defs.map((d) => ({
    name: d.name,
    kind: d.kind,
    fields: d.fields.map((f) => ({
      name: f.name,
      typeId: typeof f.type === 'string' ? (idxByName.get(f.type) ?? -1) : f.type,
      isArray: Boolean(f.isArray),
      value: f.value,
    })),
  }));
}

export const FIG_KIWI_SCHEMA: KiwiDefinition[] = buildFigSchema();
