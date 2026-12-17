import {
  PDFArray,
  PDFContext,
  PDFDict,
  PDFName,
  PDFNumber,
  PDFRawStream,
  PDFRef,
  PDFStream,
  PDFString,
  PDFHexString,
  decodePDFRawStream,
} from 'pdf-lib';
import { cmykProfileToRgb } from '../core/colorCmyk';
import { clamp } from '../core/math';

/* ── Minimal Pure-JS PNG Encoder (works identically in Browser & Node) ─────── */

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) {
    c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function adler32(bytes: Uint8Array): number {
  let s1 = 1;
  let s2 = 0;
  const MOD = 65521;
  for (let i = 0; i < bytes.length; i += 1) {
    s1 = (s1 + bytes[i]) % MOD;
    s2 = (s2 + s1) % MOD;
  }
  return ((s2 << 16) | s1) >>> 0;
}

async function zlibDeflate(data: Uint8Array): Promise<Uint8Array> {
  if (typeof CompressionStream !== 'undefined') {
    try {
      const cs = new CompressionStream('deflate');
      const readPromise = new Response(cs.readable).arrayBuffer();
      const writer = cs.writable.getWriter();
      const writePromise = writer.write(new Uint8Array(data)).then(() => writer.close());
      const [buf] = await Promise.all([readPromise, writePromise]);
      return new Uint8Array(buf);
    } catch {
      // Fall through to stored zlib blocks
    }
  }

  // RFC 1950 zlib header + RFC 1951 stored deflate blocks + Adler-32
  const maxBlock = 65535;
  const blockCount = Math.max(1, Math.ceil(data.length / maxBlock));
  const out = new Uint8Array(2 + data.length + blockCount * 5 + 4);
  out[0] = 0x78;
  out[1] = 0x01;
  let pos = 2;
  let offset = 0;
  do {
    const len = Math.min(maxBlock, data.length - offset);
    const isFinal = offset + len >= data.length ? 1 : 0;
    const nlen = (~len) & 0xffff;
    out[pos++] = isFinal;
    out[pos++] = len & 0xff;
    out[pos++] = (len >>> 8) & 0xff;
    out[pos++] = nlen & 0xff;
    out[pos++] = (nlen >>> 8) & 0xff;
    out.set(data.subarray(offset, offset + len), pos);
    pos += len;
    offset += len;
  } while (offset < data.length);

  const checksum = adler32(data);
  out[pos++] = (checksum >>> 24) & 0xff;
  out[pos++] = (checksum >>> 16) & 0xff;
  out[pos++] = (checksum >>> 8) & 0xff;
  out[pos++] = checksum & 0xff;
  return out;
}

function makePngChunk(type: string, data: Uint8Array): Uint8Array {
  const chunk = new Uint8Array(12 + data.length);
  const dv = new DataView(chunk.buffer);
  dv.setUint32(0, data.length, false);
  chunk[4] = type.charCodeAt(0);
  chunk[5] = type.charCodeAt(1);
  chunk[6] = type.charCodeAt(2);
  chunk[7] = type.charCodeAt(3);
  chunk.set(data, 8);
  const crc = crc32(chunk.subarray(4, 8 + data.length));
  dv.setUint32(8 + data.length, crc, false);
  return chunk;
}

export async function encodeRgbaToPng(
  rgba: Uint8Array,
  width: number,
  height: number,
  hasAlpha: boolean
): Promise<Uint8Array> {
  const channels = hasAlpha ? 4 : 3;
  const rowBytes = width * channels;
  const scanlines = new Uint8Array((rowBytes + 1) * height);

  for (let y = 0; y < height; y += 1) {
    const rowOut = y * (rowBytes + 1);
    scanlines[rowOut] = 0; // Filter type 0 (None)
    if (hasAlpha) {
      const srcStart = y * width * 4;
      scanlines.set(rgba.subarray(srcStart, srcStart + width * 4), rowOut + 1);
    } else {
      let src = y * width * 4;
      let dst = rowOut + 1;
      for (let x = 0; x < width; x += 1) {
        scanlines[dst++] = rgba[src++];
        scanlines[dst++] = rgba[src++];
        scanlines[dst++] = rgba[src++];
        src += 1;
      }
    }
  }

  const ihdr = new Uint8Array(13);
  const ihdrView = new DataView(ihdr.buffer);
  ihdrView.setUint32(0, width, false);
  ihdrView.setUint32(4, height, false);
  ihdr[8] = 8; // bit depth
  ihdr[9] = hasAlpha ? 6 : 2; // color type: RGBA or RGB
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // interlace

  const compressed = await zlibDeflate(scanlines);
  const ihdrChunk = makePngChunk('IHDR', ihdr);
  const idatChunk = makePngChunk('IDAT', compressed);
  const iendChunk = makePngChunk('IEND', new Uint8Array(0));

  const sig = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  const out = new Uint8Array(sig.length + ihdrChunk.length + idatChunk.length + iendChunk.length);
  let p = 0;
  out.set(sig, p);
  p += sig.length;
  out.set(ihdrChunk, p);
  p += ihdrChunk.length;
  out.set(idatChunk, p);
  p += idatChunk.length;
  out.set(iendChunk, p);
  return out;
}

/* ── PDF Image XObject Decoder ─────────────────────────────────────────────── */

function resolvePdfObj(ctx: PDFContext, obj: unknown): unknown {
  return obj instanceof PDFRef ? ctx.lookup(obj) : obj;
}

function pdfNumber(ctx: PDFContext, obj: unknown, fallback = 0): number {
  const r = resolvePdfObj(ctx, obj);
  return r instanceof PDFNumber ? r.asNumber() : fallback;
}

function getFilterNames(ctx: PDFContext, dict: PDFDict): string[] {
  const f = resolvePdfObj(ctx, dict.get(PDFName.of('Filter')));
  if (f instanceof PDFName) return [f.asString().replace(/^\//, '')];
  if (f instanceof PDFArray) {
    const names: string[] = [];
    for (let i = 0; i < f.size(); i += 1) {
      const item = resolvePdfObj(ctx, f.get(i));
      if (item instanceof PDFName) names.push(item.asString().replace(/^\//, ''));
    }
    return names;
  }
  return [];
}

function paethPredictor(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

function unapplyPredictor(
  raw: Uint8Array,
  predictor: number,
  colors: number,
  bpc: number,
  columns: number,
  height: number
): Uint8Array {
  const bpp = Math.max(1, Math.ceil((colors * bpc) / 8));
  const rowBytes = Math.ceil((columns * colors * bpc) / 8);

  if (predictor === 2) {
    // TIFF horizontal differencing
    const out = new Uint8Array(raw);
    for (let y = 0; y < height; y += 1) {
      const rowStart = y * rowBytes;
      if (rowStart + rowBytes > out.length) break;
      for (let x = bpp; x < rowBytes; x += 1) {
        out[rowStart + x] = (out[rowStart + x] + out[rowStart + x - bpp]) & 0xff;
      }
    }
    return out;
  }

  if (predictor >= 10 && predictor <= 15) {
    const expectedStride = rowBytes + 1;
    if (raw.length < expectedStride * height) return raw;
    const out = new Uint8Array(rowBytes * height);
    for (let y = 0; y < height; y += 1) {
      const srcRow = y * expectedStride;
      const dstRow = y * rowBytes;
      const filterType = raw[srcRow];
      for (let x = 0; x < rowBytes; x += 1) {
        const val = raw[srcRow + 1 + x];
        const left = x >= bpp ? out[dstRow + x - bpp] : 0;
        const up = y > 0 ? out[dstRow - rowBytes + x] : 0;
        const upLeft = y > 0 && x >= bpp ? out[dstRow - rowBytes + x - bpp] : 0;
        let recon = val;
        if (filterType === 1) recon = (val + left) & 0xff;
        else if (filterType === 2) recon = (val + up) & 0xff;
        else if (filterType === 3) recon = (val + ((left + up) >>> 1)) & 0xff;
        else if (filterType === 4) recon = (val + paethPredictor(left, up, upLeft)) & 0xff;
        out[dstRow + x] = recon;
      }
    }
    return out;
  }

  return raw;
}

interface ImageColorSpaceInfo {
  kind: 'gray' | 'rgb' | 'cmyk' | 'indexed';
  components: number;
  base?: 'gray' | 'rgb' | 'cmyk';
  palette?: Uint8Array;
  hival?: number;
}

function resolveImageColorSpace(ctx: PDFContext, csObj: unknown): ImageColorSpaceInfo {
  const cs = resolvePdfObj(ctx, csObj);
  if (cs instanceof PDFName) {
    const name = cs.asString();
    if (name === '/DeviceGray' || name === '/G') return { kind: 'gray', components: 1 };
    if (name === '/DeviceCMYK' || name === '/CMYK') return { kind: 'cmyk', components: 4 };
    return { kind: 'rgb', components: 3 };
  }
  if (cs instanceof PDFArray && cs.size() > 0) {
    const first = resolvePdfObj(ctx, cs.get(0));
    const tag = first instanceof PDFName ? first.asString() : '';
    if (tag === '/ICCBased' && cs.size() >= 2) {
      const profile = resolvePdfObj(ctx, cs.get(1));
      if (profile instanceof PDFStream) {
        const n = pdfNumber(ctx, profile.dict.get(PDFName.of('N')), 3);
        if (n === 1) return { kind: 'gray', components: 1 };
        if (n === 4) return { kind: 'cmyk', components: 4 };
        return { kind: 'rgb', components: 3 };
      }
    }
    if (tag === '/CalGray') return { kind: 'gray', components: 1 };
    if (tag === '/CalRGB') return { kind: 'rgb', components: 3 };
    if (tag === '/Separation') return { kind: 'gray', components: 1 };
    if (tag === '/DeviceN' && cs.size() >= 2) {
      const names = resolvePdfObj(ctx, cs.get(1));
      const count = names instanceof PDFArray ? names.size() : 3;
      if (count === 4) return { kind: 'cmyk', components: 4 };
      if (count === 1) return { kind: 'gray', components: 1 };
      return { kind: 'rgb', components: 3 };
    }
    if (tag === '/Indexed' && cs.size() >= 4) {
      const baseInfo = resolveImageColorSpace(ctx, cs.get(1));
      const hival = pdfNumber(ctx, cs.get(2), 255);
      const lookupObj = resolvePdfObj(ctx, cs.get(3));
      let palette: Uint8Array = new Uint8Array(0);
      if (lookupObj instanceof PDFRawStream) {
        try {
          palette = decodePDFRawStream(lookupObj).decode();
        } catch {
          palette = lookupObj.getContents();
        }
      } else if (lookupObj instanceof PDFStream) {
        palette = lookupObj.getContents();
      } else if (lookupObj instanceof PDFString) {
        palette = lookupObj.asBytes();
      } else if (lookupObj instanceof PDFHexString) {
        palette = lookupObj.asBytes();
      }
      return {
        kind: 'indexed',
        components: 1,
        base: baseInfo.kind === 'indexed' ? 'rgb' : baseInfo.kind,
        palette,
        hival,
      };
    }
  }
  return { kind: 'rgb', components: 3 };
}

function readDecodeArray(ctx: PDFContext, dict: PDFDict): number[] | null {
  const dec = resolvePdfObj(ctx, dict.get(PDFName.of('Decode')));
  if (!(dec instanceof PDFArray) || dec.size() < 2) return null;
  const nums: number[] = [];
  for (let i = 0; i < dec.size(); i += 1) {
    nums.push(pdfNumber(ctx, dec.get(i), i % 2));
  }
  return nums;
}

function unpackSamplesTo8Bit(
  raw: Uint8Array,
  width: number,
  height: number,
  components: number,
  bpc: number,
  scaleTo8Bit = true
): Uint8Array {
  const totalSamples = width * height * components;
  if (bpc === 8) {
    return raw.length >= totalSamples ? raw : (() => {
      const padded = new Uint8Array(totalSamples);
      padded.set(raw);
      return padded;
    })();
  }
  const out = new Uint8Array(totalSamples);
  if (bpc === 16) {
    for (let i = 0; i < totalSamples; i += 1) {
      out[i] = raw[i * 2] ?? 0;
    }
    return out;
  }
  const maxVal = (1 << bpc) - 1;
  const rowBits = width * components * bpc;
  const rowBytes = Math.ceil(rowBits / 8);
  let dst = 0;
  for (let y = 0; y < height; y += 1) {
    const rowStart = y * rowBytes;
    let bitPos = 0;
    for (let i = 0; i < width * components; i += 1) {
      const byteIdx = rowStart + (bitPos >>> 3);
      const shift = 8 - bpc - (bitPos & 7);
      const v = byteIdx < raw.length ? (raw[byteIdx] >>> shift) & maxVal : 0;
      out[dst++] = scaleTo8Bit ? Math.round((v / maxVal) * 255) : v;
      bitPos += bpc;
    }
  }
  return out;
}

function decodeRawImageStreamBytes(ctx: PDFContext, stream: PDFStream, width: number, height: number, components: number, bpc: number): Uint8Array {
  let raw: Uint8Array;
  if (stream instanceof PDFRawStream) {
    raw = decodePDFRawStream(stream).decode();
  } else {
    raw = stream.getContents();
  }

  // Check if DecodeParms specifies a Predictor that pdf-lib did not already strip
  const parmsObj = resolvePdfObj(ctx, stream.dict.get(PDFName.of('DecodeParms')));
  const parms =
    parmsObj instanceof PDFDict
      ? parmsObj
      : parmsObj instanceof PDFArray && parmsObj.size() > 0
        ? (resolvePdfObj(ctx, parmsObj.get(0)) as PDFDict | undefined)
        : undefined;
  if (parms instanceof PDFDict) {
    const predictor = pdfNumber(ctx, parms.get(PDFName.of('Predictor')), 1);
    const pColors = pdfNumber(ctx, parms.get(PDFName.of('Colors')), components);
    const pBpc = pdfNumber(ctx, parms.get(PDFName.of('BitsPerComponent')), bpc);
    const pCols = pdfNumber(ctx, parms.get(PDFName.of('Columns')), width);
    const expectedUnpredicted = Math.ceil((pCols * pColors * pBpc) / 8) * height;
    if (predictor >= 10 && raw.length >= (Math.ceil((pCols * pColors * pBpc) / 8) + 1) * height) {
      raw = unapplyPredictor(raw, predictor, pColors, pBpc, pCols, height);
    } else if (predictor === 2 && raw.length >= expectedUnpredicted) {
      raw = unapplyPredictor(raw, predictor, pColors, pBpc, pCols, height);
    }
  }
  return raw;
}

export interface DecodedPdfImage {
  bytes: Uint8Array;
  mimeType: 'image/png' | 'image/jpeg';
  width: number;
  height: number;
}

const MAX_PDF_IMAGE_PIXELS = 32_000_000;

export async function decodePdfImageXObject(
  ctx: PDFContext,
  stream: PDFStream
): Promise<DecodedPdfImage | null> {
  const width = Math.round(pdfNumber(ctx, stream.dict.get(PDFName.of('Width')), 0));
  const height = Math.round(pdfNumber(ctx, stream.dict.get(PDFName.of('Height')), 0));
  if (
    width <= 0 ||
    height <= 0 ||
    width > 16000 ||
    height > 16000 ||
    width * height > MAX_PDF_IMAGE_PIXELS
  ) {
    return null;
  }

  const filters = getFilterNames(ctx, stream.dict);
  const cs = resolveImageColorSpace(ctx, stream.dict.get(PDFName.of('ColorSpace')));
  const bpc = Math.round(pdfNumber(ctx, stream.dict.get(PDFName.of('BitsPerComponent')), 8));
  const smaskObj = resolvePdfObj(ctx, stream.dict.get(PDFName.of('SMask')));
  const hasSMask = smaskObj instanceof PDFStream;

  // Direct JPEG passthrough for DCTDecode (when no SMask)
  if (filters.length === 1 && filters[0] === 'DCTDecode' && !hasSMask) {
    const jpegBytes = stream.getContents();
    if (jpegBytes.length >= 4 && jpegBytes[0] === 0xff && jpegBytes[1] === 0xd8) {
      return { bytes: jpegBytes, mimeType: 'image/jpeg', width, height };
    }
  }

  // Unsupported compressed formats without raw pixel decoding
  if (
    filters.some(
      (f) =>
        f === 'DCTDecode' ||
        f === 'JPXDecode' ||
        f === 'JBIG2Decode' ||
        f === 'CCITTFaxDecode'
    )
  ) {
    // If DCTDecode with SMask, still return the JPEG bytes so the image isn't completely lost
    if (filters.includes('DCTDecode')) {
      const jpegBytes = stream.getContents();
      if (jpegBytes.length >= 4 && jpegBytes[0] === 0xff && jpegBytes[1] === 0xd8) {
        return { bytes: jpegBytes, mimeType: 'image/jpeg', width, height };
      }
    }
    return null;
  }

  let raw: Uint8Array;
  try {
    raw = decodeRawImageStreamBytes(ctx, stream, width, height, cs.components, bpc);
  } catch {
    return null;
  }

  const samples = unpackSamplesTo8Bit(
    raw,
    width,
    height,
    cs.components,
    bpc,
    cs.kind !== 'indexed'
  );
  const decodeArr = readDecodeArray(ctx, stream.dict);
  const pixelCount = width * height;
  const rgba = new Uint8Array(pixelCount * 4);

  const mapChannel = (valByte: number, chIdx: number): number => {
    if (!decodeArr || decodeArr.length < (chIdx + 1) * 2) return valByte / 255;
    const dMin = decodeArr[chIdx * 2];
    const dMax = decodeArr[chIdx * 2 + 1];
    return clamp(dMin + (valByte / 255) * (dMax - dMin), 0, 1);
  };

  if (cs.kind === 'rgb') {
    for (let i = 0; i < pixelCount; i += 1) {
      const s = i * 3;
      const d = i * 4;
      if (decodeArr) {
        rgba[d] = Math.round(mapChannel(samples[s], 0) * 255);
        rgba[d + 1] = Math.round(mapChannel(samples[s + 1], 1) * 255);
        rgba[d + 2] = Math.round(mapChannel(samples[s + 2], 2) * 255);
      } else {
        rgba[d] = samples[s];
        rgba[d + 1] = samples[s + 1];
        rgba[d + 2] = samples[s + 2];
      }
      rgba[d + 3] = 255;
    }
  } else if (cs.kind === 'cmyk') {
    for (let i = 0; i < pixelCount; i += 1) {
      const s = i * 4;
      const d = i * 4;
      const c = decodeArr ? mapChannel(samples[s], 0) : samples[s] / 255;
      const m = decodeArr ? mapChannel(samples[s + 1], 1) : samples[s + 1] / 255;
      const y = decodeArr ? mapChannel(samples[s + 2], 2) : samples[s + 2] / 255;
      const k = decodeArr ? mapChannel(samples[s + 3], 3) : samples[s + 3] / 255;
      const [r, g, b] = cmykProfileToRgb(c, m, y, k);
      rgba[d] = r;
      rgba[d + 1] = g;
      rgba[d + 2] = b;
      rgba[d + 3] = 255;
    }
  } else if (cs.kind === 'gray') {
    for (let i = 0; i < pixelCount; i += 1) {
      const v = decodeArr ? Math.round(mapChannel(samples[i], 0) * 255) : samples[i];
      const d = i * 4;
      rgba[d] = v;
      rgba[d + 1] = v;
      rgba[d + 2] = v;
      rgba[d + 3] = 255;
    }
  } else if (cs.kind === 'indexed' && cs.palette) {
    const pal = cs.palette;
    const base = cs.base ?? 'rgb';
    const bComp = base === 'cmyk' ? 4 : base === 'gray' ? 1 : 3;
    const maxIdx = Math.min(cs.hival ?? 255, Math.floor(pal.length / bComp) - 1);
    if (maxIdx < 0) {
      for (let i = 0; i < pixelCount; i += 1) {
        rgba[i * 4 + 3] = 255;
      }
    } else {
      const maxCode = Math.max(1, (1 << Math.min(8, Math.max(1, bpc))) - 1);
      const hasIndexedDecode = Boolean(decodeArr && decodeArr.length >= 2);
      const dMin = hasIndexedDecode ? decodeArr![0] : 0;
      const dMax = hasIndexedDecode ? decodeArr![1] : maxCode;
      for (let i = 0; i < pixelCount; i += 1) {
        const rawCode = samples[i] ?? 0;
        const rawIdx = hasIndexedDecode
          ? Math.round(dMin + (rawCode / maxCode) * (dMax - dMin))
          : rawCode;
        const idx = Math.max(0, Math.min(maxIdx, rawIdx));
        const p = idx * bComp;
        const d = i * 4;
        if (base === 'cmyk') {
          const c = (pal[p] ?? 0) / 255;
          const m = (pal[p + 1] ?? 0) / 255;
          const y = (pal[p + 2] ?? 0) / 255;
          const k = (pal[p + 3] ?? 0) / 255;
          const [r, g, b] = cmykProfileToRgb(c, m, y, k);
          rgba[d] = r;
          rgba[d + 1] = g;
          rgba[d + 2] = b;
        } else if (base === 'gray') {
          const g = pal[p] ?? 0;
          rgba[d] = g;
          rgba[d + 1] = g;
          rgba[d + 2] = g;
        } else {
          rgba[d] = pal[p] ?? 0;
          rgba[d + 1] = pal[p + 1] ?? 0;
          rgba[d + 2] = pal[p + 2] ?? 0;
        }
        rgba[d + 3] = 255;
      }
    }
  }

  // Apply SMask alpha channel if present
  let hasAlpha = false;
  if (hasSMask && smaskObj instanceof PDFStream) {
    try {
      const mw = Math.round(pdfNumber(ctx, smaskObj.dict.get(PDFName.of('Width')), width));
      const mh = Math.round(pdfNumber(ctx, smaskObj.dict.get(PDFName.of('Height')), height));
      const mbpc = Math.round(pdfNumber(ctx, smaskObj.dict.get(PDFName.of('BitsPerComponent')), 8));
      if (
        mw > 0 &&
        mh > 0 &&
        mw <= 16000 &&
        mh <= 16000 &&
        mw * mh <= MAX_PDF_IMAGE_PIXELS
      ) {
        const mraw = decodeRawImageStreamBytes(ctx, smaskObj, mw, mh, 1, mbpc);
        const msamples = unpackSamplesTo8Bit(mraw, mw, mh, 1, mbpc);
        hasAlpha = true;
        if (mw === width && mh === height) {
          for (let i = 0; i < pixelCount; i += 1) {
            rgba[i * 4 + 3] = msamples[i] ?? 255;
          }
        } else {
          for (let y = 0; y < height; y += 1) {
            const sy = Math.min(mh - 1, Math.floor((y * mh) / height));
            for (let x = 0; x < width; x += 1) {
              const sx = Math.min(mw - 1, Math.floor((x * mw) / width));
              rgba[(y * width + x) * 4 + 3] = msamples[sy * mw + sx] ?? 255;
            }
          }
        }
      }
    } catch {
      // Ignore unreadable SMask and keep opaque image
    }
  }

  const pngBytes = await encodeRgbaToPng(rgba, width, height, hasAlpha);
  return { bytes: pngBytes, mimeType: 'image/png', width, height };
}
