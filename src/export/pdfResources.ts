import {
  PDFArray,
  PDFContext,
  PDFDict,
  PDFName,
  PDFNumber,
  PDFRawStream,
  PDFRef,
  PDFStream,
  decodePDFRawStream,
} from 'pdf-lib';
import { cmykProfileToHex } from '../core/colorCmyk';
import { clamp } from '../core/math';
import { rgbToHex } from '../core/themes';
import type { BlendMode, GradientStop } from '../core/types';

export type Matrix6 = [number, number, number, number, number, number];

export function resolvePdf(ctx: PDFContext, obj: unknown): unknown {
  return obj instanceof PDFRef ? ctx.lookup(obj) : obj;
}

export function pdfNum(ctx: PDFContext, obj: unknown, fallback = 0): number {
  const r = resolvePdf(ctx, obj);
  return r instanceof PDFNumber ? r.asNumber() : fallback;
}

export function pdfNumArray(ctx: PDFContext, obj: unknown): number[] {
  const r = resolvePdf(ctx, obj);
  if (!(r instanceof PDFArray)) return [];
  const out: number[] = [];
  for (let i = 0; i < r.size(); i += 1) {
    out.push(pdfNum(ctx, r.get(i), 0));
  }
  return out;
}

export function decodeStreamBytes(stream: PDFStream): Uint8Array {
  if (stream instanceof PDFRawStream) {
    try {
      return decodePDFRawStream(stream).decode();
    } catch {
      return stream.getContents();
    }
  }
  return stream.getContents();
}

export function decodeStreamLatin1(stream: PDFStream): string {
  return new TextDecoder('latin1').decode(decodeStreamBytes(stream));
}

export function rgbFloatsToHex(r: number, g: number, b: number): string {
  return rgbToHex(
    Math.round(clamp(r, 0, 1) * 255),
    Math.round(clamp(g, 0, 1) * 255),
    Math.round(clamp(b, 0, 1) * 255)
  );
}

export function cmykFloatsToHex(c: number, m: number, y: number, k: number): string {
  return cmykProfileToHex(
    clamp(c, 0, 1),
    clamp(m, 0, 1),
    clamp(y, 0, 1),
    clamp(k, 0, 1)
  );
}

/* ── PDF ColorSpace Descriptor ─────────────────────────────────────────────── */

export type PdfColorSpaceInfo =
  | { kind: 'gray' }
  | { kind: 'rgb' }
  | { kind: 'cmyk' }
  | { kind: 'devicen'; names: string[]; tintFn?: PdfFunction | null; alternate?: PdfColorSpaceInfo };

export function parsePdfColorSpace(ctx: PDFContext, obj: unknown): PdfColorSpaceInfo {
  const cs = resolvePdf(ctx, obj);
  if (cs instanceof PDFName) {
    const n = cs.asString();
    if (n === '/DeviceGray' || n === '/G') return { kind: 'gray' };
    if (n === '/DeviceCMYK' || n === '/CMYK') return { kind: 'cmyk' };
    return { kind: 'rgb' };
  }
  if (cs instanceof PDFArray && cs.size() > 0) {
    const first = resolvePdf(ctx, cs.get(0));
    const tag = first instanceof PDFName ? first.asString() : '';
    if (tag === '/ICCBased' && cs.size() >= 2) {
      const prof = resolvePdf(ctx, cs.get(1));
      if (prof instanceof PDFStream) {
        const n = Math.round(pdfNum(ctx, prof.dict.get(PDFName.of('N')), 3));
        if (n === 1) return { kind: 'gray' };
        if (n === 4) return { kind: 'cmyk' };
        return { kind: 'rgb' };
      }
    }
    if (tag === '/CalGray') return { kind: 'gray' };
    if (tag === '/CalRGB') return { kind: 'rgb' };
    if (tag === '/Separation' && cs.size() >= 4) {
      const nameObj = resolvePdf(ctx, cs.get(1));
      const cname = nameObj instanceof PDFName ? nameObj.asString().replace(/^\//, '') : '';
      const alt = parsePdfColorSpace(ctx, cs.get(2));
      const tintFn = parsePdfFunction(ctx, cs.get(3));
      return { kind: 'devicen', names: [cname], tintFn, alternate: alt };
    }
    if (tag === '/DeviceN' && cs.size() >= 4) {
      const namesArr = resolvePdf(ctx, cs.get(1));
      const names: string[] = [];
      if (namesArr instanceof PDFArray) {
        for (let i = 0; i < namesArr.size(); i += 1) {
          const item = resolvePdf(ctx, namesArr.get(i));
          if (item instanceof PDFName) names.push(item.asString().replace(/^\//, ''));
        }
      }
      const alt = parsePdfColorSpace(ctx, cs.get(2));
      const tintFn = parsePdfFunction(ctx, cs.get(3));
      return { kind: 'devicen', names, tintFn, alternate: alt };
    }
  }
  return { kind: 'rgb' };
}

export function evalColorToHex(cs: PdfColorSpaceInfo, components: number[]): string {
  if (cs.kind === 'gray') {
    const g = components[0] ?? 0;
    return rgbFloatsToHex(g, g, g);
  }
  if (cs.kind === 'cmyk') {
    return cmykFloatsToHex(
      components[0] ?? 0,
      components[1] ?? 0,
      components[2] ?? 0,
      components[3] ?? 0
    );
  }
  if (cs.kind === 'rgb') {
    return rgbFloatsToHex(components[0] ?? 0, components[1] ?? 0, components[2] ?? 0);
  }
  // DeviceN / Separation
  const lowerNames = cs.names.map((n) => n.toLowerCase());
  const isProcessCmykSubset =
    lowerNames.length > 0 &&
    lowerNames.every(
      (n) =>
        n === 'cyan' ||
        n === 'magenta' ||
        n === 'yellow' ||
        n === 'black' ||
        n === 'all' ||
        n === 'none'
    );
  if (isProcessCmykSubset) {
    let c = 0;
    let m = 0;
    let y = 0;
    let k = 0;
    for (let i = 0; i < lowerNames.length; i += 1) {
      const v = clamp(components[i] ?? 0, 0, 1);
      const name = lowerNames[i];
      if (name === 'cyan') c = Math.max(c, v);
      else if (name === 'magenta') m = Math.max(m, v);
      else if (name === 'yellow') y = Math.max(y, v);
      else if (name === 'black') k = Math.max(k, v);
      else if (name === 'all') {
        c = Math.max(c, v);
        m = Math.max(m, v);
        y = Math.max(y, v);
        k = Math.max(k, v);
      }
    }
    return cmykFloatsToHex(c, m, y, k);
  }
  if (cs.tintFn && cs.alternate && components.length === 1) {
    const mapped = evalPdfFunction(cs.tintFn, components[0]);
    if (mapped.length > 0) {
      return evalColorToHex(cs.alternate, mapped);
    }
  }
  if (components.length >= 4) {
    return cmykFloatsToHex(components[0], components[1], components[2], components[3]);
  }
  if (components.length >= 3) {
    return rgbFloatsToHex(components[0], components[1], components[2]);
  }
  const t = 1 - clamp(components[0] ?? 0, 0, 1);
  return rgbFloatsToHex(t, t, t);
}

/* ── PDF Functions (Type 0, 2, 3) for Shadings ─────────────────────────────── */

export type PdfFunction =
  | { type: 2; c0: number[]; c1: number[]; n: number; domain: [number, number] }
  | {
      type: 3;
      functions: PdfFunction[];
      bounds: number[];
      encode: number[];
      domain: [number, number];
    }
  | {
      type: 0;
      samples: Uint8Array;
      size: number;
      bps: number;
      outCount: number;
      domain: [number, number];
      range: number[];
    };

export function parsePdfFunction(ctx: PDFContext, obj: unknown): PdfFunction | null {
  const fn = resolvePdf(ctx, obj);
  const dict = fn instanceof PDFStream ? fn.dict : fn instanceof PDFDict ? fn : null;
  if (!dict) return null;

  const ftype = Math.round(pdfNum(ctx, dict.get(PDFName.of('FunctionType')), -1));
  const domArr = pdfNumArray(ctx, dict.get(PDFName.of('Domain')));
  const domain: [number, number] =
    domArr.length >= 2 ? [domArr[0], domArr[1]] : [0, 1];

  if (ftype === 2) {
    const c0 = pdfNumArray(ctx, dict.get(PDFName.of('C0')));
    const c1 = pdfNumArray(ctx, dict.get(PDFName.of('C1')));
    const n = pdfNum(ctx, dict.get(PDFName.of('N')), 1);
    return {
      type: 2,
      c0: c0.length > 0 ? c0 : [0],
      c1: c1.length > 0 ? c1 : [1],
      n,
      domain,
    };
  }

  if (ftype === 3) {
    const fnsArr = resolvePdf(ctx, dict.get(PDFName.of('Functions')));
    const functions: PdfFunction[] = [];
    if (fnsArr instanceof PDFArray) {
      for (let i = 0; i < fnsArr.size(); i += 1) {
        const sub = parsePdfFunction(ctx, fnsArr.get(i));
        if (sub) functions.push(sub);
      }
    }
    if (functions.length === 0) return null;
    const bounds = pdfNumArray(ctx, dict.get(PDFName.of('Bounds')));
    const encode = pdfNumArray(ctx, dict.get(PDFName.of('Encode')));
    return { type: 3, functions, bounds, encode, domain };
  }

  if (ftype === 0 && fn instanceof PDFStream) {
    const sizes = pdfNumArray(ctx, dict.get(PDFName.of('Size')));
    const range = pdfNumArray(ctx, dict.get(PDFName.of('Range')));
    const bps = Math.round(pdfNum(ctx, dict.get(PDFName.of('BitsPerSample')), 8));
    if (sizes.length === 1 && range.length >= 2 && (bps === 8 || bps === 16)) {
      const samples = decodeStreamBytes(fn);
      return {
        type: 0,
        samples,
        size: sizes[0],
        bps,
        outCount: Math.floor(range.length / 2),
        domain,
        range,
      };
    }
  }

  return null;
}

export function evalPdfFunction(fn: PdfFunction, xRaw: number): number[] {
  const x = clamp(xRaw, fn.domain[0], fn.domain[1]);
  if (fn.type === 2) {
    const t =
      fn.domain[1] > fn.domain[0]
        ? (x - fn.domain[0]) / (fn.domain[1] - fn.domain[0])
        : 0;
    const p = fn.n === 1 ? t : Math.pow(clamp(t, 0, 1), fn.n);
    const len = Math.max(fn.c0.length, fn.c1.length);
    const out: number[] = [];
    for (let i = 0; i < len; i += 1) {
      const a = fn.c0[i] ?? 0;
      const b = fn.c1[i] ?? 1;
      out.push(a + p * (b - a));
    }
    return out;
  }

  if (fn.type === 3) {
    const k = fn.functions.length;
    let idx = 0;
    let segStart = fn.domain[0];
    let segEnd = fn.domain[1];
    for (let i = 0; i < fn.bounds.length; i += 1) {
      if (x < fn.bounds[i]) {
        segEnd = fn.bounds[i];
        break;
      }
      segStart = fn.bounds[i];
      idx = Math.min(k - 1, i + 1);
    }
    if (idx < fn.bounds.length) {
      segEnd = fn.bounds[idx];
    }
    const e0 = fn.encode[idx * 2] ?? 0;
    const e1 = fn.encode[idx * 2 + 1] ?? 1;
    const u = segEnd > segStart ? (x - segStart) / (segEnd - segStart) : 0;
    const mapped = e0 + u * (e1 - e0);
    return evalPdfFunction(fn.functions[idx], mapped);
  }

  // Type 0 sampled
  const t =
    fn.domain[1] > fn.domain[0]
      ? (x - fn.domain[0]) / (fn.domain[1] - fn.domain[0])
      : 0;
  const idx = clamp(Math.round(t * (fn.size - 1)), 0, fn.size - 1);
  const bytesPerSample = fn.bps === 16 ? 2 : 1;
  const maxVal = fn.bps === 16 ? 65535 : 255;
  const out: number[] = [];
  for (let c = 0; c < fn.outCount; c += 1) {
    const pos = (idx * fn.outCount + c) * bytesPerSample;
    const raw =
      fn.bps === 16
        ? ((fn.samples[pos] ?? 0) << 8) | (fn.samples[pos + 1] ?? 0)
        : (fn.samples[pos] ?? 0);
    const r0 = fn.range[c * 2] ?? 0;
    const r1 = fn.range[c * 2 + 1] ?? 1;
    out.push(r0 + (raw / maxVal) * (r1 - r0));
  }
  return out;
}

/* ── PDF Shading & ExtGState ───────────────────────────────────────────────── */

export interface PdfShadingInfo {
  kind: 'linear' | 'radial';
  coords: number[];
  domain: [number, number];
  colorSpace: PdfColorSpaceInfo;
  fn: PdfFunction;
  stopPositions: number[];
}

export function parsePdfShading(ctx: PDFContext, obj: unknown): PdfShadingInfo | null {
  const sh = resolvePdf(ctx, obj);
  if (!(sh instanceof PDFDict)) return null;
  const shType = Math.round(pdfNum(ctx, sh.get(PDFName.of('ShadingType')), 0));
  if (shType !== 2 && shType !== 3) return null;

  const coords = pdfNumArray(ctx, sh.get(PDFName.of('Coords')));
  if ((shType === 2 && coords.length < 4) || (shType === 3 && coords.length < 6)) {
    return null;
  }
  const domArr = pdfNumArray(ctx, sh.get(PDFName.of('Domain')));
  const domain: [number, number] =
    domArr.length >= 2 ? [domArr[0], domArr[1]] : [0, 1];
  const colorSpace = parsePdfColorSpace(ctx, sh.get(PDFName.of('ColorSpace')));
  const fn = parsePdfFunction(ctx, sh.get(PDFName.of('Function')));
  if (!fn) return null;

  const positions = new Set<number>([0, 1]);
  if (fn.type === 3) {
    const span = domain[1] - domain[0] || 1;
    for (const b of fn.bounds) {
      positions.add(clamp((b - domain[0]) / span, 0, 1));
    }
  }
  if (positions.size <= 2 && fn.type !== 2) {
    positions.add(0.25);
    positions.add(0.5);
    positions.add(0.75);
  }
  const stopPositions = Array.from(positions).sort((a, b) => a - b);

  return {
    kind: shType === 3 ? 'radial' : 'linear',
    coords,
    domain,
    colorSpace,
    fn,
    stopPositions,
  };
}

export interface PdfExtGStateInfo {
  fillOpacity?: number;
  strokeOpacity?: number;
  blendMode?: BlendMode;
  lineWidth?: number;
  smaskShading?: PdfShadingInfo | null;
}

const PDF_BLEND_MODE_MAP: Record<string, BlendMode> = {
  Normal: 'normal',
  Compatible: 'normal',
  Multiply: 'multiply',
  Screen: 'screen',
  Overlay: 'overlay',
  Darken: 'darken',
  Lighten: 'lighten',
  ColorDodge: 'color-dodge',
  ColorBurn: 'color-burn',
  HardLight: 'hard-light',
  SoftLight: 'soft-light',
  Difference: 'difference',
  Exclusion: 'exclusion',
  Hue: 'hue',
  Saturation: 'saturation',
  Color: 'color',
  Luminosity: 'luminosity',
};

function parseExtGState(ctx: PDFContext, obj: unknown): PdfExtGStateInfo | null {
  const gs = resolvePdf(ctx, obj);
  if (!(gs instanceof PDFDict)) return null;
  const info: PdfExtGStateInfo = {};

  const ca = gs.get(PDFName.of('ca'));
  if (ca !== undefined) info.fillOpacity = clamp(pdfNum(ctx, ca, 1), 0, 1);

  const CA = gs.get(PDFName.of('CA'));
  if (CA !== undefined) info.strokeOpacity = clamp(pdfNum(ctx, CA, 1), 0, 1);

  const lw = gs.get(PDFName.of('LW'));
  if (lw !== undefined) info.lineWidth = Math.max(0.1, pdfNum(ctx, lw, 1));

  const bmObj = resolvePdf(ctx, gs.get(PDFName.of('BM')));
  const bmName =
    bmObj instanceof PDFName
      ? bmObj.asString().replace(/^\//, '')
      : bmObj instanceof PDFArray && bmObj.size() > 0
        ? (resolvePdf(ctx, bmObj.get(0)) as PDFName | undefined)?.asString?.().replace(/^\//, '')
        : undefined;
  if (bmName && PDF_BLEND_MODE_MAP[bmName]) {
    info.blendMode = PDF_BLEND_MODE_MAP[bmName];
  }

  // Parse SMask luminosity shading (used by Illustrator for transparent gradients)
  const smaskObj = resolvePdf(ctx, gs.get(PDFName.of('SMask')));
  if (smaskObj instanceof PDFDict) {
    const gStream = resolvePdf(ctx, smaskObj.get(PDFName.of('G')));
    if (gStream instanceof PDFStream) {
      const gRes = resolvePdf(ctx, gStream.dict.get(PDFName.of('Resources')));
      if (gRes instanceof PDFDict) {
        const shDict = resolvePdf(ctx, gRes.get(PDFName.of('Shading')));
        if (shDict instanceof PDFDict) {
          for (const [, shVal] of shDict.entries()) {
            const parsedSh = parsePdfShading(ctx, shVal);
            if (parsedSh) {
              info.smaskShading = parsedSh;
              break;
            }
          }
        }
      }
    }
  } else if (smaskObj instanceof PDFName && smaskObj.asString() === '/None') {
    info.smaskShading = null;
  }

  return info;
}

export function buildGradientStopsFromShading(
  shading: PdfShadingInfo,
  smaskShading?: PdfShadingInfo | null
): GradientStop[] {
  const posSet = new Set<number>(shading.stopPositions);
  if (smaskShading) {
    for (const p of smaskShading.stopPositions) posSet.add(p);
  }
  const positions = Array.from(posSet).sort((a, b) => a - b);
  const span = shading.domain[1] - shading.domain[0] || 1;
  const maskSpan = smaskShading
    ? smaskShading.domain[1] - smaskShading.domain[0] || 1
    : 1;

  return positions.map((pos) => {
    const x = shading.domain[0] + pos * span;
    const comps = evalPdfFunction(shading.fn, x);
    const color = evalColorToHex(shading.colorSpace, comps);
    let opacity: number | undefined;
    if (smaskShading) {
      const mx = smaskShading.domain[0] + pos * maskSpan;
      const mComps = evalPdfFunction(smaskShading.fn, mx);
      const lum =
        mComps.length >= 3
          ? 0.299 * mComps[0] + 0.587 * mComps[1] + 0.114 * mComps[2]
          : (mComps[0] ?? 1);
      const clampedLum = clamp(Number(lum.toFixed(3)), 0, 1);
      if (clampedLum < 0.999) {
        opacity = clampedLum;
      }
    }
    return {
      offset: clamp(Number(pos.toFixed(4)), 0, 1),
      color,
      ...(opacity !== undefined ? { opacity } : {}),
    };
  });
}

/* ── PDF Font & ToUnicode CMap / Encoding Decoder ──────────────────────────── */

const WIN_ANSI_HIGH: Record<number, number> = {
  0x80: 0x20ac, 0x82: 0x201a, 0x83: 0x0192, 0x84: 0x201e, 0x85: 0x2026,
  0x86: 0x2020, 0x87: 0x2021, 0x88: 0x02c6, 0x89: 0x2030, 0x8a: 0x0160,
  0x8b: 0x2039, 0x8c: 0x0152, 0x8e: 0x017d, 0x91: 0x2018, 0x92: 0x2019,
  0x93: 0x201c, 0x94: 0x201d, 0x95: 0x2022, 0x96: 0x2013, 0x97: 0x2014,
  0x98: 0x02dc, 0x99: 0x2122, 0x9a: 0x0161, 0x9b: 0x203a, 0x9c: 0x0153,
  0x9e: 0x017e, 0x9f: 0x0178,
};

const COMMON_GLYPH_UNICODE: Record<string, string> = {
  space: ' ',
  exclam: '!',
  quotedbl: '"',
  numbersign: '#',
  dollar: '$',
  percent: '%',
  ampersand: '&',
  quotesingle: "'",
  parenleft: '(',
  parenright: ')',
  asterisk: '*',
  plus: '+',
  comma: ',',
  hyphen: '-',
  period: '.',
  slash: '/',
  colon: ':',
  semicolon: ';',
  less: '<',
  equal: '=',
  greater: '>',
  question: '?',
  at: '@',
  bracketleft: '[',
  backslash: '\\',
  bracketright: ']',
  underscore: '_',
  bullet: '•',
  endash: '–',
  emdash: '—',
  ellipsis: '…',
  quotedblleft: '“',
  quotedblright: '”',
  quoteleft: '‘',
  quoteright: '’',
  guillemotleft: '«',
  guillemotright: '»',
  Euro: '€',
  registered: '®',
  copyright: '©',
  trademark: '™',
  degree: '°',
  plusminus: '±',
  multiply: '×',
  divide: '÷',
  fi: 'fi',
  fl: 'fl',
  // Standard Adobe Cyrillic afii10017..afii10097
  afii10017: 'А', afii10018: 'Б', afii10019: 'В', afii10020: 'Г', afii10021: 'Д',
  afii10022: 'Е', afii10023: 'Ё', afii10024: 'Ж', afii10025: 'З', afii10026: 'И',
  afii10027: 'Й', afii10028: 'К', afii10029: 'Л', afii10030: 'М', afii10031: 'Н',
  afii10032: 'О', afii10033: 'П', afii10034: 'Р', afii10035: 'С', afii10036: 'Т',
  afii10037: 'У', afii10038: 'Ф', afii10039: 'Х', afii10040: 'Ц', afii10041: 'Ч',
  afii10042: 'Ш', afii10043: 'Щ', afii10044: 'Ъ', afii10045: 'Ы', afii10046: 'Ь',
  afii10047: 'Э', afii10048: 'Ю', afii10049: 'Я',
  afii10065: 'а', afii10066: 'б', afii10067: 'в', afii10068: 'г', afii10069: 'д',
  afii10070: 'е', afii10071: 'ё', afii10072: 'ж', afii10073: 'з', afii10074: 'и',
  afii10075: 'й', afii10076: 'к', afii10077: 'л', afii10078: 'м', afii10079: 'н',
  afii10080: 'о', afii10081: 'п', afii10082: 'р', afii10083: 'с', afii10084: 'т',
  afii10085: 'у', afii10086: 'ф', afii10087: 'х', afii10088: 'ц', afii10089: 'ч',
  afii10090: 'ш', afii10091: 'щ', afii10092: 'ъ', afii10093: 'ы', afii10094: 'ь',
  afii10095: 'э', afii10096: 'ю', afii10097: 'я',
  afii61352: '№',
};

function glyphNameToUnicode(name: string): string | null {
  if (COMMON_GLYPH_UNICODE[name]) return COMMON_GLYPH_UNICODE[name];
  if (name.length === 1) return name;
  const uniMatch = name.match(/^uni([0-9A-Fa-f]{4})$/);
  if (uniMatch) return String.fromCharCode(Number.parseInt(uniMatch[1], 16));
  const uMatch = name.match(/^u([0-9A-Fa-f]{4,6})$/);
  if (uMatch) return String.fromCodePoint(Number.parseInt(uMatch[1], 16));
  return null;
}

function decodeUtf16BeHex(hex: string): string {
  const clean = hex.replace(/\s+/g, '');
  if (clean.length === 0) return '';
  if (clean.length <= 2) {
    return String.fromCharCode(Number.parseInt(clean, 16));
  }
  const padded = clean.length % 4 === 0 ? clean : clean.padStart(Math.ceil(clean.length / 4) * 4, '0');
  let out = '';
  for (let i = 0; i < padded.length; i += 4) {
    const code = Number.parseInt(padded.slice(i, i + 4), 16);
    if (Number.isFinite(code) && code > 0) {
      out += String.fromCharCode(code);
    }
  }
  return out;
}

interface CMapData {
  byteLengths: number[]; // sorted descending, e.g. [2, 1] or [2]
  map: Map<string, string>; // key: `${byteLen}:${code}`
}

function parseToUnicodeCMap(cmapText: string): CMapData {
  const map = new Map<string, string>();
  const lengths = new Set<number>();

  // Parse codespacerange to discover byte lengths
  const csBlocks = cmapText.matchAll(/begincodespacerange([\s\S]*?)endcodespacerange/g);
  for (const m of csBlocks) {
    const pairs = m[1].matchAll(/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g);
    for (const p of pairs) {
      const byteLen = Math.max(1, Math.ceil(p[1].length / 2));
      lengths.add(byteLen);
    }
  }

  // Parse beginbfchar ... endbfchar
  const charBlocks = cmapText.matchAll(/beginbfchar([\s\S]*?)endbfchar/g);
  for (const m of charBlocks) {
    const pairs = m[1].matchAll(/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g);
    for (const p of pairs) {
      const byteLen = Math.max(1, Math.ceil(p[1].length / 2));
      lengths.add(byteLen);
      const src = Number.parseInt(p[1], 16);
      const dst = decodeUtf16BeHex(p[2]);
      if (dst) map.set(`${byteLen}:${src}`, dst);
    }
  }

  // Parse beginbfrange ... endbfrange
  const rangeBlocks = cmapText.matchAll(/beginbfrange([\s\S]*?)endbfrange/g);
  for (const m of rangeBlocks) {
    const body = m[1];
    // Form 1: <start> <end> <dstStart>
    // Form 2: <start> <end> [<dst0> <dst1> ...]
    const regex = /<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*(?:<([0-9A-Fa-f]+)>|\[([^\]]*)\])/g;
    let match: RegExpExecArray | null;
    while ((match = regex.exec(body)) !== null) {
      const byteLen = Math.max(1, Math.ceil(match[1].length / 2));
      lengths.add(byteLen);
      const start = Number.parseInt(match[1], 16);
      const end = Number.parseInt(match[2], 16);
      const count = Math.min(4096, Math.max(0, end - start + 1));

      if (match[3] !== undefined) {
        const dstHex = match[3];
        if (dstHex.length <= 4) {
          const baseCode = Number.parseInt(dstHex, 16);
          for (let i = 0; i < count; i += 1) {
            map.set(`${byteLen}:${start + i}`, String.fromCharCode(baseCode + i));
          }
        } else {
          // Multi-code-unit UTF-16BE: increment last 16-bit code unit
          const prefix = decodeUtf16BeHex(dstHex.slice(0, -4));
          const lastBase = Number.parseInt(dstHex.slice(-4), 16);
          for (let i = 0; i < count; i += 1) {
            map.set(`${byteLen}:${start + i}`, prefix + String.fromCharCode(lastBase + i));
          }
        }
      } else if (match[4] !== undefined) {
        const items = Array.from(match[4].matchAll(/<([0-9A-Fa-f]+)>/g));
        for (let i = 0; i < Math.min(count, items.length); i += 1) {
          const dst = decodeUtf16BeHex(items[i][1]);
          if (dst) map.set(`${byteLen}:${start + i}`, dst);
        }
      }
    }
  }

  const byteLengths = Array.from(lengths).sort((a, b) => b - a);
  if (byteLengths.length === 0) byteLengths.push(1);
  return { byteLengths, map };
}

export interface PdfFontInfo {
  family: string;
  weight: number;
  italic: boolean;
  isTwoByte: boolean;
  cmap: CMapData | null;
  differences: Map<number, string> | null;
}

function parseBaseFontMeta(rawName: string): {
  family: string;
  weight: number;
  italic: boolean;
} {
  let clean = rawName.replace(/^\//, '').replace(/^[A-Z]{6}\+/, '');
  // Replace PDF name hex escapes like #20
  clean = clean.replace(/#([0-9A-Fa-f]{2})/g, (_, h) =>
    String.fromCharCode(Number.parseInt(h, 16))
  );
  const weight: number = /(?:black|heavy|900)/i.test(clean)
    ? 900
    : /(?:extrabold|ultrabold|800)/i.test(clean)
      ? 800
      : /(?:semibold|demibold|600)/i.test(clean)
        ? 600
        : /(?:bold|700)/i.test(clean)
          ? 700
          : /(?:medium|500)/i.test(clean)
            ? 500
            : /(?:light|300)/i.test(clean)
              ? 300
              : /(?:extralight|ultralight|200)/i.test(clean)
                ? 200
                : /(?:thin|hairline|100)/i.test(clean)
                  ? 100
                  : 400;
  const italic = /(?:italic|oblique)/i.test(clean);

  // Strip trailing style suffix after hyphen
  const baseFamily = clean
    .replace(
      /[-,](?:Regular|Bold|Italic|Oblique|BoldItalic|BoldOblique|Medium|SemiBold|Light|Thin|Black|Heavy|ExtraBold|ExtraLight|MT|PSMT|Std|Pro).*$/i,
      ''
    )
    .replace(/MT$/i, '')
    .trim();

  // Map common PostScript names to human-readable family names
  let family = baseFamily || 'Lytkin';
  if (/^IBMPlexMono$/i.test(family)) family = 'IBM Plex Mono';
  else if (/^DelaGothicOne$/i.test(family)) family = 'Dela Gothic One';
  else if (/^PlayfairDisplay$/i.test(family)) family = 'Playfair Display';
  else if (/^JetBrainsMono$/i.test(family)) family = 'JetBrains Mono';
  else if (/^GolosText$/i.test(family)) family = 'Golos Text';
  else if (/^Helvetica(?:Neue)?$/i.test(family)) family = 'Inter';
  else if (/^Arial$/i.test(family)) family = 'Inter';

  return { family, weight, italic };
}

function parsePdfFont(ctx: PDFContext, obj: unknown): PdfFontInfo | null {
  const font = resolvePdf(ctx, obj);
  if (!(font instanceof PDFDict)) return null;

  const baseFontObj = resolvePdf(ctx, font.get(PDFName.of('BaseFont')));
  const baseFontStr = baseFontObj instanceof PDFName ? baseFontObj.asString() : '';
  const meta = parseBaseFontMeta(baseFontStr);

  const subtypeObj = resolvePdf(ctx, font.get(PDFName.of('Subtype')));
  const isType0 = subtypeObj instanceof PDFName && subtypeObj.asString() === '/Type0';

  let cmap: CMapData | null = null;
  const toUnicodeObj = resolvePdf(ctx, font.get(PDFName.of('ToUnicode')));
  if (toUnicodeObj instanceof PDFStream) {
    try {
      cmap = parseToUnicodeCMap(decodeStreamLatin1(toUnicodeObj));
    } catch {
      cmap = null;
    }
  }

  let differences: Map<number, string> | null = null;
  const encObj = resolvePdf(ctx, font.get(PDFName.of('Encoding')));
  if (encObj instanceof PDFDict) {
    const diffArr = resolvePdf(ctx, encObj.get(PDFName.of('Differences')));
    if (diffArr instanceof PDFArray) {
      differences = new Map<number, string>();
      let code = 0;
      for (let i = 0; i < diffArr.size(); i += 1) {
        const item = resolvePdf(ctx, diffArr.get(i));
        if (item instanceof PDFNumber) {
          code = item.asNumber();
        } else if (item instanceof PDFName) {
          const gname = item.asString().replace(/^\//, '');
          const ch = glyphNameToUnicode(gname);
          if (ch) differences.set(code, ch);
          code += 1;
        }
      }
    }
  }

  return {
    family: meta.family,
    weight: meta.weight,
    italic: meta.italic,
    isTwoByte: isType0,
    cmap,
    differences,
  };
}

export function decodePdfTextBytes(bytes: Uint8Array, font: PdfFontInfo | null): string {
  if (bytes.length === 0) return '';

  // 1. ToUnicode CMap lookup (handles CID/Type0 Cyrillic, CJK, custom subsets!)
  if (font?.cmap && font.cmap.map.size > 0) {
    const { byteLengths, map } = font.cmap;
    let out = '';
    let i = 0;
    let matched = 0;
    while (i < bytes.length) {
      let found = false;
      for (const bl of byteLengths) {
        if (i + bl > bytes.length) continue;
        let code = 0;
        for (let k = 0; k < bl; k += 1) {
          code = (code << 8) | bytes[i + k];
        }
        const hit = map.get(`${bl}:${code}`);
        if (hit !== undefined) {
          out += hit;
          i += bl;
          matched += 1;
          found = true;
          break;
        }
      }
      if (!found) {
        const step = font.isTwoByte && i + 2 <= bytes.length ? 2 : 1;
        if (step === 1) {
          const b = bytes[i];
          if (b >= 32 && b < 127) out += String.fromCharCode(b);
        }
        i += step;
      }
    }
    if (matched > 0) return out;
  }

  // 2. UTF-16BE BOM check
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    let out = '';
    for (let i = 2; i + 1 < bytes.length; i += 2) {
      const code = (bytes[i] << 8) | bytes[i + 1];
      if (code > 0) out += String.fromCharCode(code);
    }
    return out;
  }

  // 3. Encoding / Differences / WinAnsi single-byte decode
  let out = '';
  for (let i = 0; i < bytes.length; i += 1) {
    const b = bytes[i];
    if (font?.differences?.has(b)) {
      out += font.differences.get(b)!;
    } else if (WIN_ANSI_HIGH[b] !== undefined) {
      out += String.fromCharCode(WIN_ANSI_HIGH[b]);
    } else if (b >= 32 && b !== 127) {
      out += String.fromCharCode(b);
    } else if (b === 9 || b === 10 || b === 13) {
      out += ' ';
    }
  }
  return out;
}

/* ── Aggregated PDF Page/Form Resource Bundle ──────────────────────────────── */

export interface PdfFormXObject {
  streamText: string;
  matrix: Matrix6;
  bbox: [number, number, number, number] | null;
  resources: PdfResourceBundle;
}

export interface PdfResourceBundle {
  colorSpaces: Map<string, PdfColorSpaceInfo>;
  fonts: Map<string, PdfFontInfo>;
  extGStates: Map<string, PdfExtGStateInfo>;
  shadings: Map<string, PdfShadingInfo>;
  forms: Map<string, PdfFormXObject>;
  images: Map<string, PDFStream>;
}

export function emptyResourceBundle(): PdfResourceBundle {
  return {
    colorSpaces: new Map(),
    fonts: new Map(),
    extGStates: new Map(),
    shadings: new Map(),
    forms: new Map(),
    images: new Map(),
  };
}

export function mergeResourceBundles(
  parent: PdfResourceBundle,
  child: PdfResourceBundle
): PdfResourceBundle {
  return {
    colorSpaces: new Map([...parent.colorSpaces, ...child.colorSpaces]),
    fonts: new Map([...parent.fonts, ...child.fonts]),
    extGStates: new Map([...parent.extGStates, ...child.extGStates]),
    shadings: new Map([...parent.shadings, ...child.shadings]),
    forms: new Map([...parent.forms, ...child.forms]),
    images: new Map([...parent.images, ...child.images]),
  };
}

export function extractPdfResources(
  ctx: PDFContext,
  resourcesObj: unknown,
  depth = 0
): PdfResourceBundle {
  const bundle = emptyResourceBundle();
  if (depth > 5) return bundle;
  const resources = resolvePdf(ctx, resourcesObj);
  if (!(resources instanceof PDFDict)) return bundle;

  const csDict = resolvePdf(ctx, resources.get(PDFName.of('ColorSpace')));
  if (csDict instanceof PDFDict) {
    for (const [k, v] of csDict.entries()) {
      bundle.colorSpaces.set(k.asString().replace(/^\//, ''), parsePdfColorSpace(ctx, v));
    }
  }

  const fontDict = resolvePdf(ctx, resources.get(PDFName.of('Font')));
  if (fontDict instanceof PDFDict) {
    for (const [k, v] of fontDict.entries()) {
      const parsed = parsePdfFont(ctx, v);
      if (parsed) bundle.fonts.set(k.asString().replace(/^\//, ''), parsed);
    }
  }

  const gsDict = resolvePdf(ctx, resources.get(PDFName.of('ExtGState')));
  if (gsDict instanceof PDFDict) {
    for (const [k, v] of gsDict.entries()) {
      const parsed = parseExtGState(ctx, v);
      if (parsed) bundle.extGStates.set(k.asString().replace(/^\//, ''), parsed);
    }
  }

  const shDict = resolvePdf(ctx, resources.get(PDFName.of('Shading')));
  if (shDict instanceof PDFDict) {
    for (const [k, v] of shDict.entries()) {
      const parsed = parsePdfShading(ctx, v);
      if (parsed) bundle.shadings.set(k.asString().replace(/^\//, ''), parsed);
    }
  }

  const xObjDict = resolvePdf(ctx, resources.get(PDFName.of('XObject')));
  if (xObjDict instanceof PDFDict) {
    for (const [k, v] of xObjDict.entries()) {
      const resolved = resolvePdf(ctx, v);
      if (!(resolved instanceof PDFStream)) continue;
      const cleanName = k.asString().replace(/^\//, '');
      const subtype = resolvePdf(ctx, resolved.dict.get(PDFName.of('Subtype')));
      if (subtype instanceof PDFName && subtype.asString() === '/Image') {
        bundle.images.set(cleanName, resolved);
      } else if (subtype instanceof PDFName && subtype.asString() === '/Form') {
        try {
          const matArr = pdfNumArray(ctx, resolved.dict.get(PDFName.of('Matrix')));
          const matrix: Matrix6 =
            matArr.length >= 6
              ? [matArr[0], matArr[1], matArr[2], matArr[3], matArr[4], matArr[5]]
              : [1, 0, 0, 1, 0, 0];
          const bboxArr = pdfNumArray(ctx, resolved.dict.get(PDFName.of('BBox')));
          const bbox: [number, number, number, number] | null =
            bboxArr.length >= 4
              ? [bboxArr[0], bboxArr[1], bboxArr[2], bboxArr[3]]
              : null;
          const formRes = extractPdfResources(
            ctx,
            resolved.dict.get(PDFName.of('Resources')),
            depth + 1
          );
          bundle.forms.set(cleanName, {
            streamText: decodeStreamLatin1(resolved),
            matrix,
            bbox,
            resources: formRes,
          });
        } catch {
          // Skip unreadable form streams
        }
      }
    }
  }

  return bundle;
}
