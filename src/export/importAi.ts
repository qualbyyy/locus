import {
  PDFArray,
  PDFContext,
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFRawStream,
  PDFStream,
  PDFString,
  decodePDFRawStream,
} from 'pdf-lib';
import { ARTBOARD_DEFAULT_GAP, PRIMARY_ARTBOARD_ID } from '../core/artboards';
import { registerAssetFromBytes } from '../core/assets';
import { createLayerId } from '../core/commands';
import { clamp, computeSubPathsBBox } from '../core/math';
import { decodePdfImageXObject } from './pdfImageDecode';
import {
  buildGradientStopsFromShading,
  cmykFloatsToHex,
  decodePdfTextBytes,
  decodeStreamBytes,
  decodeStreamLatin1,
  emptyResourceBundle,
  evalColorToHex,
  extractPdfResources,
  mergeResourceBundles,
  resolvePdf,
  rgbFloatsToHex,
  type Matrix6,
  type PdfColorSpaceInfo,
  type PdfFontInfo,
  type PdfResourceBundle,
  type PdfShadingInfo,
} from './pdfResources';
import {
  LOCUS_ROUNDTRIP_FILENAME,
  parseRoundTripBytes,
  restoreRoundTripBundle,
} from './roundTrip';
import type {
  AnchorPoint,
  Artboard,
  AssetEntry,
  BlendMode,
  GradientPaint,
  ImageCrop,
  ImageLayer,
  Layer,
  PathLayer,
  Scene,
  StrokeStyle,
  SubPath,
  TextLayer,
} from '../core/types';

export interface ImportedSceneResult {
  scene: Scene;
  warnings: string[];
  isRoundTrip?: boolean;
}

const MAX_AI_INFLATED_BYTES = 64 * 1024 * 1024;
const MAX_AI_ARTBOARD_SIZE = 16000;
const MAX_PDF_TREE_DEPTH = 64;

interface ClipBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface GraphicsState {
  ctm: Matrix6;
  fillColor: string | null;
  strokeColor: string | null;
  fillColorSpace: PdfColorSpaceInfo;
  strokeColorSpace: PdfColorSpaceInfo;
  fillOpacity: number;
  strokeOpacity: number;
  blendMode?: BlendMode;
  smaskShading: PdfShadingInfo | null;
  clipRect: ClipBox | null;
  lineWidth: number;
  lineCap: StrokeStyle['lineCap'];
  lineJoin: StrokeStyle['lineJoin'];
  dashArray?: number[];
  dashOffset?: number;
}

interface RawPoint {
  x: number;
  y: number;
}

interface RawSubPath {
  anchors: AnchorPoint[];
  closed: boolean;
}

function stripExtension(name?: string): string {
  const cleaned = (name ?? '').replace(/\.[^.]+$/, '').trim();
  return cleaned || 'Импорт AI';
}

function multiplyMatrix6(m1: Matrix6, m2: Matrix6): Matrix6 {
  const [a1, b1, c1, d1, e1, f1] = m1;
  const [a2, b2, c2, d2, e2, f2] = m2;
  return [
    a1 * a2 + c1 * b2,
    b1 * a2 + d1 * b2,
    a1 * c2 + c1 * d2,
    b1 * c2 + d1 * d2,
    a1 * e2 + c1 * f2 + e1,
    b1 * e2 + d1 * f2 + f1,
  ];
}

function applyMatrix6(m: Matrix6, x: number, y: number): RawPoint {
  return {
    x: m[0] * x + m[2] * y + m[4],
    y: m[1] * x + m[3] * y + m[5],
  };
}

function matrixScaleEstimate(m: Matrix6): number {
  const sx = Math.hypot(m[0], m[1]);
  const sy = Math.hypot(m[2], m[3]);
  return Math.max(0.01, (sx + sy) / 2);
}

function intersectClipBox(a: ClipBox | null, b: ClipBox): ClipBox {
  if (!a) return b;
  const x0 = Math.max(a.x, b.x);
  const y0 = Math.max(a.y, b.y);
  const x1 = Math.min(a.x + a.width, b.x + b.width);
  const y1 = Math.min(a.y + a.height, b.y + b.height);
  return {
    x: x0,
    y: y0,
    width: Math.max(0, x1 - x0),
    height: Math.max(0, y1 - y0),
  };
}

function cloneState(s: GraphicsState): GraphicsState {
  return {
    ctm: [...s.ctm] as Matrix6,
    fillColor: s.fillColor,
    strokeColor: s.strokeColor,
    fillColorSpace: s.fillColorSpace,
    strokeColorSpace: s.strokeColorSpace,
    fillOpacity: s.fillOpacity,
    strokeOpacity: s.strokeOpacity,
    ...(s.blendMode ? { blendMode: s.blendMode } : {}),
    smaskShading: s.smaskShading,
    clipRect: s.clipRect ? { ...s.clipRect } : null,
    lineWidth: s.lineWidth,
    lineCap: s.lineCap,
    lineJoin: s.lineJoin,
    ...(s.dashArray ? { dashArray: [...s.dashArray] } : {}),
    ...(s.dashOffset !== undefined ? { dashOffset: s.dashOffset } : {}),
  };
}

function defaultState(): GraphicsState {
  return {
    ctm: [1, 0, 0, 1, 0, 0],
    fillColor: '#000000',
    strokeColor: '#000000',
    fillColorSpace: { kind: 'gray' },
    strokeColorSpace: { kind: 'gray' },
    fillOpacity: 1,
    strokeOpacity: 1,
    smaskShading: null,
    clipRect: null,
    lineWidth: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
  };
}

type PdfToken =
  | { type: 'number'; value: number }
  | { type: 'name'; value: string }
  | { type: 'bytes'; value: Uint8Array }
  | { type: 'array'; value: PdfToken[] }
  | { type: 'op'; value: string };

function decodePdfLiteralBytes(src: string, start: number): { value: Uint8Array; next: number } {
  let i = start + 1;
  let depth = 1;
  const out: number[] = [];
  while (i < src.length && depth > 0) {
    const ch = src[i];
    if (ch === '\\' && i + 1 < src.length) {
      const next = src[i + 1];
      if (next === 'n') {
        out.push(0x0a);
        i += 2;
      } else if (next === 'r') {
        out.push(0x0d);
        i += 2;
      } else if (next === 't') {
        out.push(0x09);
        i += 2;
      } else if (next === 'b') {
        out.push(0x08);
        i += 2;
      } else if (next === 'f') {
        out.push(0x0c);
        i += 2;
      } else if (next === '(' || next === ')' || next === '\\') {
        out.push(next.charCodeAt(0));
        i += 2;
      } else if (next === '\r') {
        i += src[i + 2] === '\n' ? 3 : 2;
      } else if (next === '\n') {
        i += 2;
      } else if (/[0-7]/.test(next)) {
        const oct = src.slice(i + 1, i + 4).match(/^[0-7]{1,3}/)?.[0] ?? '0';
        out.push(Number.parseInt(oct, 8) & 0xff);
        i += 1 + oct.length;
      } else {
        out.push(next.charCodeAt(0) & 0xff);
        i += 2;
      }
      continue;
    }
    if (ch === '(') {
      depth += 1;
      out.push(0x28);
      i += 1;
    } else if (ch === ')') {
      depth -= 1;
      if (depth > 0) out.push(0x29);
      i += 1;
    } else {
      out.push(ch.charCodeAt(0) & 0xff);
      i += 1;
    }
  }
  return { value: new Uint8Array(out), next: i };
}

function decodePdfHexBytes(src: string, start: number): { value: Uint8Array; next: number } {
  const end = src.indexOf('>', start + 1);
  if (end < 0) return { value: new Uint8Array(0), next: src.length };
  const hex = src.slice(start + 1, end).replace(/\s+/g, '');
  const padded = hex.length % 2 === 1 ? `${hex}0` : hex;
  const out = new Uint8Array(padded.length / 2);
  for (let i = 0; i < padded.length; i += 2) {
    const code = Number.parseInt(padded.slice(i, i + 2), 16);
    out[i / 2] = Number.isFinite(code) ? code : 0;
  }
  return { value: out, next: end + 1 };
}

function tokenizePdfStream(src: string): PdfToken[] {
  const tokens: PdfToken[] = [];
  const stack: PdfToken[][] = [tokens];
  let i = 0;

  const push = (tok: PdfToken) => {
    stack[stack.length - 1].push(tok);
  };

  while (i < src.length) {
    const ch = src[i];
    if (ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n' || ch === '\f' || ch === '\0') {
      i += 1;
      continue;
    }
    if (ch === '%') {
      const nl = src.indexOf('\n', i);
      const cr = src.indexOf('\r', i);
      if (nl < 0 && cr < 0) {
        i = src.length;
      } else if (nl < 0) {
        i = cr + 1;
      } else if (cr < 0) {
        i = nl + 1;
      } else {
        i = Math.min(nl, cr) + 1;
      }
      continue;
    }
    if (ch === '(') {
      const parsed = decodePdfLiteralBytes(src, i);
      push({ type: 'bytes', value: parsed.value });
      i = parsed.next;
      continue;
    }
    if (ch === '<') {
      if (src[i + 1] === '<') {
        let depth = 1;
        i += 2;
        while (i < src.length && depth > 0) {
          if (src[i] === '(') {
            i = decodePdfLiteralBytes(src, i).next;
          } else if (src[i] === '<' && src[i + 1] === '<') {
            depth += 1;
            i += 2;
          } else if (src[i] === '>' && src[i + 1] === '>') {
            depth -= 1;
            i += 2;
          } else {
            i += 1;
          }
        }
        continue;
      }
      const parsed = decodePdfHexBytes(src, i);
      push({ type: 'bytes', value: parsed.value });
      i = parsed.next;
      continue;
    }
    if (ch === '[') {
      const arr: PdfToken[] = [];
      push({ type: 'array', value: arr });
      stack.push(arr);
      i += 1;
      continue;
    }
    if (ch === ']') {
      if (stack.length > 1) stack.pop();
      i += 1;
      continue;
    }
    if (ch === '/') {
      let j = i + 1;
      while (j < src.length && !/[\s()<>[\]{}/%]/.test(src[j])) j += 1;
      push({ type: 'name', value: src.slice(i + 1, j) });
      i = j;
      continue;
    }
    let j = i;
    while (j < src.length && !/[\s()<>[\]{}/%]/.test(src[j])) j += 1;
    const word = src.slice(i, j);
    i = j;
    if (!word) {
      i += 1;
      continue;
    }
    // Skip inline image binary data (BI ... ID <binary> EI)
    if (word === 'ID') {
      const eiIdx = src.search(/\sEI(?:\s|$)/);
      if (eiIdx >= i) {
        i = eiIdx + 3;
      }
      continue;
    }
    if (/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(word)) {
      push({ type: 'number', value: Number.parseFloat(word) });
    } else {
      push({ type: 'op', value: word });
    }
  }
  return tokens;
}

function buildPathLayerFromSubPaths(
  rawSubPaths: RawSubPath[],
  state: GraphicsState,
  doFill: boolean,
  doStroke: boolean,
  fillRule: 'nonzero' | 'evenodd',
  artboardOffsetX: number,
  artboardOffsetY: number,
  layerIndex: number
): PathLayer | null {
  const validSubPaths: SubPath[] = rawSubPaths.filter((sp) => sp.anchors.length >= 2);
  if (validSubPaths.length === 0) return null;

  const bbox = computeSubPathsBBox(validSubPaths);
  if (bbox.width < 0.05 && bbox.height < 0.05) return null;

  const cx = bbox.x + bbox.width / 2;
  const cy = bbox.y + bbox.height / 2;

  const normalizedSubPaths: SubPath[] = validSubPaths.map((sp) => ({
    closed: sp.closed,
    anchors: sp.anchors.map((a) => ({
      x: Number((a.x - cx).toFixed(2)),
      y: Number((a.y - cy).toFixed(2)),
      handleIn: {
        x: Number(a.handleIn.x.toFixed(2)),
        y: Number(a.handleIn.y.toFixed(2)),
      },
      handleOut: {
        x: Number(a.handleOut.x.toFixed(2)),
        y: Number(a.handleOut.y.toFixed(2)),
      },
      smooth: a.smooth,
    })),
  }));

  const scale = matrixScaleEstimate(state.ctm);
  const stroke: StrokeStyle | null =
    doStroke && state.strokeColor
      ? {
          color: state.strokeColor,
          width: Math.max(0.25, Number((state.lineWidth * scale).toFixed(2))),
          lineCap: state.lineCap,
          lineJoin: state.lineJoin,
          ...(state.dashArray && state.dashArray.length > 0
            ? { dashArray: state.dashArray.map((d) => Number((d * scale).toFixed(2))) }
            : {}),
          ...(state.dashOffset ? { dashOffset: Number((state.dashOffset * scale).toFixed(2)) } : {}),
        }
      : null;

  const effOpacity = clamp(
    doFill && !doStroke
      ? state.fillOpacity
      : doStroke && !doFill
        ? state.strokeOpacity
        : Math.max(state.fillOpacity, state.strokeOpacity),
    0,
    1
  );

  return {
    id: createLayerId('ai_path'),
    name: `Контур ${layerIndex}`,
    type: 'path',
    visible: true,
    locked: false,
    x: Number((artboardOffsetX + cx).toFixed(2)),
    y: Number((artboardOffsetY + cy).toFixed(2)),
    rotation: 0,
    scaleX: 1,
    scaleY: 1,
    opacity: effOpacity,
    ...(state.blendMode && state.blendMode !== 'normal' ? { blendMode: state.blendMode } : {}),
    subpaths: normalizedSubPaths,
    fill: doFill ? state.fillColor : null,
    stroke,
    fillRule,
  };
}

function buildShadingLayer(
  shading: PdfShadingInfo,
  state: GraphicsState,
  toCanvas: (x: number, y: number) => RawPoint,
  pageWidth: number,
  pageHeight: number,
  artboardOffsetX: number,
  artboardOffsetY: number,
  layerIndex: number
): PathLayer | null {
  const rect = state.clipRect ?? { x: 0, y: 0, width: pageWidth, height: pageHeight };
  if (rect.width < 0.5 || rect.height < 0.5) return null;

  const stops = buildGradientStopsFromShading(shading, state.smaskShading);
  if (stops.length < 2) return null;

  let p0: RawPoint;
  let p1: RawPoint;
  if (shading.kind === 'linear') {
    p0 = toCanvas(shading.coords[0], shading.coords[1]);
    p1 = toCanvas(shading.coords[2], shading.coords[3]);
  } else {
    // Radial: [x0, y0, r0, x1, y1, r1]
    p0 = toCanvas(shading.coords[3], shading.coords[4]);
    const r1 = Math.max(0.01, shading.coords[5]);
    p1 = toCanvas(shading.coords[3] + r1, shading.coords[4]);
  }

  const grad: GradientPaint = {
    kind: shading.kind,
    start: {
      x: Number(((p0.x - rect.x) / rect.width).toFixed(4)),
      y: Number(((p0.y - rect.y) / rect.height).toFixed(4)),
    },
    end: {
      x: Number(((p1.x - rect.x) / rect.width).toFixed(4)),
      y: Number(((p1.y - rect.y) / rect.height).toFixed(4)),
    },
    stops,
  };

  const hw = rect.width / 2;
  const hh = rect.height / 2;
  const cx = rect.x + hw;
  const cy = rect.y + hh;

  const rectSubPath: SubPath = {
    closed: true,
    anchors: [
      { x: -hw, y: -hh, handleIn: { x: 0, y: 0 }, handleOut: { x: 0, y: 0 }, smooth: false },
      { x: hw, y: -hh, handleIn: { x: 0, y: 0 }, handleOut: { x: 0, y: 0 }, smooth: false },
      { x: hw, y: hh, handleIn: { x: 0, y: 0 }, handleOut: { x: 0, y: 0 }, smooth: false },
      { x: -hw, y: hh, handleIn: { x: 0, y: 0 }, handleOut: { x: 0, y: 0 }, smooth: false },
    ],
  };

  return {
    id: createLayerId('ai_grad'),
    name: `Градиент ${layerIndex}`,
    type: 'path',
    visible: true,
    locked: false,
    x: Number((artboardOffsetX + cx).toFixed(2)),
    y: Number((artboardOffsetY + cy).toFixed(2)),
    rotation: 0,
    scaleX: 1,
    scaleY: 1,
    opacity: clamp(state.fillOpacity, 0, 1),
    ...(state.blendMode && state.blendMode !== 'normal' ? { blendMode: state.blendMode } : {}),
    subpaths: [rectSubPath],
    fill: grad,
    stroke: null,
    fillRule: 'nonzero',
  };
}

function resolveColorSpaceByName(
  name: string,
  resources: PdfResourceBundle
): PdfColorSpaceInfo {
  if (name === 'DeviceGray' || name === 'G') return { kind: 'gray' };
  if (name === 'DeviceRGB' || name === 'RGB') return { kind: 'rgb' };
  if (name === 'DeviceCMYK' || name === 'CMYK') return { kind: 'cmyk' };
  return resources.colorSpaces.get(name) ?? { kind: 'rgb' };
}

interface InterpretStreamOptions {
  streamText: string;
  pageWidth: number;
  pageHeight: number;
  originX: number;
  originY: number;
  artboardOffsetX: number;
  artboardOffsetY: number;
  resources: PdfResourceBundle;
  pdfCtx?: PDFContext;
  imageAssetCache?: WeakMap<PDFStream, AssetEntry | null>;
  initialState?: GraphicsState;
  depth?: number;
}

async function interpretPdfContentStream(opts: InterpretStreamOptions): Promise<{
  layers: Layer[];
  detectedBackground: string | null;
}> {
  const {
    streamText,
    pageWidth,
    pageHeight,
    originX,
    originY,
    artboardOffsetX,
    artboardOffsetY,
    resources,
    pdfCtx,
    imageAssetCache = new WeakMap<PDFStream, AssetEntry | null>(),
    initialState,
    depth = 0,
  } = opts;
  if (depth > 8) return { layers: [], detectedBackground: null };

  const tokens = tokenizePdfStream(streamText);
  const operands: PdfToken[] = [];
  const stateStack: GraphicsState[] = [];
  let state = initialState ? cloneState(initialState) : defaultState();

  const layers: Layer[] = [];
  let detectedBackground: string | null = null;
  let currentSubPaths: RawSubPath[] = [];
  let activeSubPath: RawSubPath | null = null;
  let pendingClip = false;
  let pathCounter = 1;
  let textCounter = 1;
  let imageCounter = 1;

  // Text state
  let inText = false;
  let textMatrix: Matrix6 = [1, 0, 0, 1, 0, 0];
  let textLineMatrix: Matrix6 = [1, 0, 0, 1, 0, 0];
  let fontSize = 12;
  let textLeading = 0;
  let horizScaling = 100;
  let activeFont: PdfFontInfo | null = null;

  const toCanvas = (x: number, y: number): RawPoint => {
    const p = applyMatrix6(state.ctm, x, y);
    return {
      x: p.x - originX,
      y: pageHeight - (p.y - originY),
    };
  };

  const numArg = (idx: number, fallback = 0): number => {
    const tok = operands[idx];
    return tok && tok.type === 'number' ? tok.value : fallback;
  };

  const numericArgs = (): number[] =>
    operands
      .filter((t): t is { type: 'number'; value: number } => t.type === 'number')
      .map((t) => t.value);

  const resolveScnColor = (cs: PdfColorSpaceInfo): string | null => {
    const nums = numericArgs();
    if (nums.length === 0) return null;
    if (cs.kind === 'rgb' && nums.length === 4) {
      return cmykFloatsToHex(nums[0], nums[1], nums[2], nums[3]);
    }
    if (cs.kind === 'rgb' && nums.length === 1) {
      return rgbFloatsToHex(nums[0], nums[0], nums[0]);
    }
    return evalColorToHex(cs, nums);
  };

  const finishPath = (
    doFill: boolean,
    doStroke: boolean,
    closeFirst: boolean,
    fillRule: 'nonzero' | 'evenodd' = 'nonzero'
  ) => {
    if (closeFirst && activeSubPath && activeSubPath.anchors.length >= 2) {
      activeSubPath.closed = true;
    }

    if (pendingClip && currentSubPaths.length > 0) {
      const validClip = currentSubPaths.filter((sp) => sp.anchors.length >= 2);
      if (validClip.length > 0) {
        const cb = computeSubPathsBBox(validClip);
        if (cb.width >= 0.5 && cb.height >= 0.5) {
          state.clipRect = intersectClipBox(state.clipRect, cb);
        }
      }
      pendingClip = false;
    }

    if ((doFill || doStroke) && currentSubPaths.length > 0) {
      // Detect full-artboard background rectangle (first filled rect covering >=98% of page)
      if (
        depth === 0 &&
        layers.length === 0 &&
        detectedBackground === null &&
        doFill &&
        !doStroke &&
        state.fillColor &&
        state.fillOpacity >= 0.99 &&
        currentSubPaths.length === 1 &&
        currentSubPaths[0].anchors.length === 4
      ) {
        const bbox = computeSubPathsBBox(currentSubPaths);
        if (
          bbox.x <= 2 &&
          bbox.y <= 2 &&
          bbox.width >= pageWidth - 4 &&
          bbox.height >= pageHeight - 4
        ) {
          detectedBackground = state.fillColor;
          currentSubPaths = [];
          activeSubPath = null;
          return;
        }
      }

      const layer = buildPathLayerFromSubPaths(
        currentSubPaths,
        state,
        doFill,
        doStroke,
        fillRule,
        artboardOffsetX,
        artboardOffsetY,
        pathCounter
      );
      if (layer) {
        layers.push(layer);
        pathCounter += 1;
      }
    }
    currentSubPaths = [];
    activeSubPath = null;
  };

  const emitText = (rawContent: string) => {
    const trimmed = rawContent.trim();
    if (!trimmed) return;
    const combined = multiplyMatrix6(state.ctm, textMatrix);
    const pt = {
      x: combined[4] - originX,
      y: pageHeight - (combined[5] - originY),
    };
    const sy = Math.hypot(combined[2], combined[3]);
    const sx = Math.hypot(combined[0], combined[1]) * (horizScaling / 100);
    const effSize = clamp(Number((fontSize * sy).toFixed(2)), 4, 1000);
    const ratioX = sy > 0.001 ? sx / sy : 1;
    const scaleX = Math.abs(ratioX - 1) > 0.04 ? clamp(Number(ratioX.toFixed(3)), 0.2, 5) : 1;
    const rotDeg = Math.round((Math.atan2(-combined[1], combined[0]) * 180) / Math.PI);
    const rotation = Math.abs(rotDeg) <= 1 ? 0 : rotDeg;

    const textLayer: TextLayer = {
      id: createLayerId('ai_text'),
      name: trimmed.slice(0, 32) || `Текст ${textCounter}`,
      type: 'text',
      visible: true,
      locked: false,
      x: Number((artboardOffsetX + pt.x).toFixed(2)),
      y: Number((artboardOffsetY + pt.y - effSize * 0.85).toFixed(2)),
      rotation,
      scaleX,
      scaleY: 1,
      opacity: clamp(state.fillOpacity, 0, 1),
      ...(state.blendMode && state.blendMode !== 'normal' ? { blendMode: state.blendMode } : {}),
      content: trimmed,
      fontSize: effSize,
      fontFamily: activeFont?.family || 'Lytkin',
      fontWeight: activeFont?.weight ?? 400,
      ...(activeFont?.italic ? { fontStyle: 'italic' as const } : {}),
      lineHeight: 1.2,
      fill: state.fillColor ?? '#000000',
      align: 'left',
    };
    layers.push(textLayer);
    textCounter += 1;
  };

  for (const tok of tokens) {
    if (tok.type !== 'op') {
      operands.push(tok);
      continue;
    }

    const op = tok.value;
    switch (op) {
      case 'q':
        stateStack.push(cloneState(state));
        break;
      case 'Q':
        if (stateStack.length > 0) {
          state = stateStack.pop()!;
        }
        break;
      case 'cm':
        if (operands.length >= 6) {
          const m: Matrix6 = [
            numArg(0, 1),
            numArg(1, 0),
            numArg(2, 0),
            numArg(3, 1),
            numArg(4, 0),
            numArg(5, 0),
          ];
          state.ctm = multiplyMatrix6(state.ctm, m);
        }
        break;
      case 'gs':
        if (operands[0]?.type === 'name') {
          const gsInfo = resources.extGStates.get(operands[0].value);
          if (gsInfo) {
            if (gsInfo.fillOpacity !== undefined) state.fillOpacity = gsInfo.fillOpacity;
            if (gsInfo.strokeOpacity !== undefined) state.strokeOpacity = gsInfo.strokeOpacity;
            if (gsInfo.blendMode !== undefined) state.blendMode = gsInfo.blendMode;
            if (gsInfo.lineWidth !== undefined) state.lineWidth = gsInfo.lineWidth;
            if (gsInfo.smaskShading !== undefined) state.smaskShading = gsInfo.smaskShading;
          }
        }
        break;
      case 'cs':
        if (operands[0]?.type === 'name') {
          state.fillColorSpace = resolveColorSpaceByName(operands[0].value, resources);
        }
        break;
      case 'CS':
        if (operands[0]?.type === 'name') {
          state.strokeColorSpace = resolveColorSpaceByName(operands[0].value, resources);
        }
        break;
      case 'rg':
      case 'Xa':
        if (operands.length >= 3) {
          state.fillColorSpace = { kind: 'rgb' };
          state.fillColor = rgbFloatsToHex(numArg(0), numArg(1), numArg(2));
        }
        break;
      case 'RG':
      case 'XA':
        if (operands.length >= 3) {
          state.strokeColorSpace = { kind: 'rgb' };
          state.strokeColor = rgbFloatsToHex(numArg(0), numArg(1), numArg(2));
        }
        break;
      case 'sc':
      case 'scn': {
        const hex = resolveScnColor(state.fillColorSpace);
        if (hex) state.fillColor = hex;
        break;
      }
      case 'SC':
      case 'SCN': {
        const hex = resolveScnColor(state.strokeColorSpace);
        if (hex) state.strokeColor = hex;
        break;
      }
      case 'g':
        if (operands.length >= 1) {
          const g = numArg(0);
          state.fillColorSpace = { kind: 'gray' };
          state.fillColor = rgbFloatsToHex(g, g, g);
        }
        break;
      case 'G':
        if (operands.length >= 1) {
          const g = numArg(0);
          state.strokeColorSpace = { kind: 'gray' };
          state.strokeColor = rgbFloatsToHex(g, g, g);
        }
        break;
      case 'k':
      case 'x':
        if (operands.length >= 4) {
          state.fillColorSpace = { kind: 'cmyk' };
          state.fillColor = cmykFloatsToHex(numArg(0), numArg(1), numArg(2), numArg(3));
        }
        break;
      case 'K':
      case 'X':
        if (operands.length >= 4) {
          state.strokeColorSpace = { kind: 'cmyk' };
          state.strokeColor = cmykFloatsToHex(numArg(0), numArg(1), numArg(2), numArg(3));
        }
        break;
      case 'w':
        if (operands.length >= 1) {
          state.lineWidth = Math.max(0.1, numArg(0, 1));
        }
        break;
      case 'J': {
        const cap = Math.round(numArg(0, 0));
        state.lineCap = cap === 1 ? 'round' : cap === 2 ? 'square' : 'butt';
        break;
      }
      case 'j': {
        const join = Math.round(numArg(0, 0));
        state.lineJoin = join === 1 ? 'round' : join === 2 ? 'bevel' : 'miter';
        break;
      }
      case 'd':
        if (operands.length >= 2 && operands[0].type === 'array') {
          const dashes = operands[0].value
            .filter((t): t is { type: 'number'; value: number } => t.type === 'number')
            .map((t) => t.value);
          state.dashArray = dashes.length > 0 ? dashes : undefined;
          state.dashOffset = numArg(1, 0);
        }
        break;
      case 'm':
        if (operands.length >= 2) {
          const p = toCanvas(numArg(0), numArg(1));
          activeSubPath = {
            closed: false,
            anchors: [
              {
                x: p.x,
                y: p.y,
                handleIn: { x: 0, y: 0 },
                handleOut: { x: 0, y: 0 },
                smooth: false,
              },
            ],
          };
          currentSubPaths.push(activeSubPath);
        }
        break;
      case 'l':
      case 'L':
        if (operands.length >= 2 && activeSubPath) {
          const p = toCanvas(numArg(0), numArg(1));
          activeSubPath.anchors.push({
            x: p.x,
            y: p.y,
            handleIn: { x: 0, y: 0 },
            handleOut: { x: 0, y: 0 },
            smooth: false,
          });
        }
        break;
      case 'c':
      case 'C':
        if (operands.length >= 6 && activeSubPath && activeSubPath.anchors.length > 0) {
          const prev = activeSubPath.anchors[activeSubPath.anchors.length - 1];
          const cp1 = toCanvas(numArg(0), numArg(1));
          const cp2 = toCanvas(numArg(2), numArg(3));
          const end = toCanvas(numArg(4), numArg(5));
          prev.handleOut = { x: cp1.x - prev.x, y: cp1.y - prev.y };
          activeSubPath.anchors.push({
            x: end.x,
            y: end.y,
            handleIn: { x: cp2.x - end.x, y: cp2.y - end.y },
            handleOut: { x: 0, y: 0 },
            smooth: false,
          });
        }
        break;
      case 'v':
      case 'V':
        if (operands.length >= 4 && activeSubPath && activeSubPath.anchors.length > 0) {
          const cp2 = toCanvas(numArg(0), numArg(1));
          const end = toCanvas(numArg(2), numArg(3));
          activeSubPath.anchors.push({
            x: end.x,
            y: end.y,
            handleIn: { x: cp2.x - end.x, y: cp2.y - end.y },
            handleOut: { x: 0, y: 0 },
            smooth: false,
          });
        }
        break;
      case 'y':
      case 'Y':
        if (operands.length >= 4 && activeSubPath && activeSubPath.anchors.length > 0) {
          const prev = activeSubPath.anchors[activeSubPath.anchors.length - 1];
          const cp1 = toCanvas(numArg(0), numArg(1));
          const end = toCanvas(numArg(2), numArg(3));
          prev.handleOut = { x: cp1.x - prev.x, y: cp1.y - prev.y };
          activeSubPath.anchors.push({
            x: end.x,
            y: end.y,
            handleIn: { x: 0, y: 0 },
            handleOut: { x: 0, y: 0 },
            smooth: false,
          });
        }
        break;
      case 're':
        if (operands.length >= 4) {
          const rx = numArg(0);
          const ry = numArg(1);
          const rw = numArg(2);
          const rh = numArg(3);
          const p0 = toCanvas(rx, ry);
          const p1 = toCanvas(rx + rw, ry);
          const p2 = toCanvas(rx + rw, ry + rh);
          const p3 = toCanvas(rx, ry + rh);
          activeSubPath = {
            closed: true,
            anchors: [p0, p1, p2, p3].map((p) => ({
              x: p.x,
              y: p.y,
              handleIn: { x: 0, y: 0 },
              handleOut: { x: 0, y: 0 },
              smooth: false,
            })),
          };
          currentSubPaths.push(activeSubPath);
        }
        break;
      case 'h':
        if (activeSubPath && activeSubPath.anchors.length >= 2) {
          const first = activeSubPath.anchors[0];
          const last = activeSubPath.anchors[activeSubPath.anchors.length - 1];
          if (Math.hypot(first.x - last.x, first.y - last.y) < 0.05 && activeSubPath.anchors.length > 2) {
            first.handleIn = last.handleIn;
            activeSubPath.anchors.pop();
          }
          activeSubPath.closed = true;
        }
        break;
      case 'W':
      case 'W*':
        pendingClip = true;
        break;
      case 'S':
        finishPath(false, true, false);
        break;
      case 's':
        finishPath(false, true, true);
        break;
      case 'f':
      case 'F':
        finishPath(true, false, true, 'nonzero');
        break;
      case 'f*':
        finishPath(true, false, true, 'evenodd');
        break;
      case 'B':
        finishPath(true, true, false, 'nonzero');
        break;
      case 'B*':
        finishPath(true, true, false, 'evenodd');
        break;
      case 'b':
        finishPath(true, true, true, 'nonzero');
        break;
      case 'b*':
        finishPath(true, true, true, 'evenodd');
        break;
      case 'n':
      case 'N':
        finishPath(false, false, false);
        break;
      case 'sh':
        if (operands[0]?.type === 'name') {
          const sh = resources.shadings.get(operands[0].value);
          if (sh) {
            const gradLayer = buildShadingLayer(
              sh,
              state,
              toCanvas,
              pageWidth,
              pageHeight,
              artboardOffsetX,
              artboardOffsetY,
              pathCounter
            );
            if (gradLayer) {
              layers.push(gradLayer);
              pathCounter += 1;
            }
          }
        }
        break;
      case 'BT':
        inText = true;
        textMatrix = [1, 0, 0, 1, 0, 0];
        textLineMatrix = [1, 0, 0, 1, 0, 0];
        break;
      case 'ET':
        inText = false;
        break;
      case 'Tf':
        if (operands.length >= 2) {
          if (operands[0].type === 'name') {
            activeFont = resources.fonts.get(operands[0].value) ?? null;
          }
          const rawSz = Math.abs(numArg(1, 12));
          fontSize = rawSz > 0 ? rawSz : 12;
        }
        break;
      case 'TL':
        if (operands.length >= 1) {
          textLeading = numArg(0, 0);
        }
        break;
      case 'Tz':
        if (operands.length >= 1) {
          const sc = numArg(0, 100);
          if (sc > 0) horizScaling = sc;
        }
        break;
      case 'Tm':
        if (operands.length >= 6) {
          textMatrix = [
            numArg(0, 1),
            numArg(1, 0),
            numArg(2, 0),
            numArg(3, 1),
            numArg(4, 0),
            numArg(5, 0),
          ];
          textLineMatrix = [...textMatrix] as Matrix6;
        }
        break;
      case 'Td':
        if (operands.length >= 2) {
          const tx = numArg(0);
          const ty = numArg(1);
          textLineMatrix = multiplyMatrix6(textLineMatrix, [1, 0, 0, 1, tx, ty]);
          textMatrix = [...textLineMatrix] as Matrix6;
        }
        break;
      case 'TD':
        if (operands.length >= 2) {
          const tx = numArg(0);
          const ty = numArg(1);
          textLeading = -ty;
          textLineMatrix = multiplyMatrix6(textLineMatrix, [1, 0, 0, 1, tx, ty]);
          textMatrix = [...textLineMatrix] as Matrix6;
        }
        break;
      case 'T*':
        textLineMatrix = multiplyMatrix6(textLineMatrix, [1, 0, 0, 1, 0, -textLeading]);
        textMatrix = [...textLineMatrix] as Matrix6;
        break;
      case 'Tj':
      case 'TJ':
      case "'":
      case '"':
        if (inText) {
          if (op === "'" || op === '"') {
            textLineMatrix = multiplyMatrix6(textLineMatrix, [1, 0, 0, 1, 0, -textLeading]);
            textMatrix = [...textLineMatrix] as Matrix6;
          }
          let content = '';
          if (op === 'TJ' && operands[0]?.type === 'array') {
            for (const item of operands[0].value) {
              if (item.type === 'bytes') {
                content += decodePdfTextBytes(item.value, activeFont);
              } else if (item.type === 'number' && item.value < -250) {
                if (content.length > 0 && !content.endsWith(' ')) {
                  content += ' ';
                }
              }
            }
          } else {
            const bytesTok =
              op === '"' ? operands[2] : operands[0];
            if (bytesTok?.type === 'bytes') {
              content = decodePdfTextBytes(bytesTok.value, activeFont);
            }
          }
          emitText(content);
        }
        break;
      case 'Do':
        if (operands[0]?.type === 'name') {
          const xName = operands[0].value;
          const form = resources.forms.get(xName);
          if (form) {
            const nextState = cloneState(state);
            nextState.ctm = multiplyMatrix6(state.ctm, form.matrix);
            const sub = await interpretPdfContentStream({
              streamText: form.streamText,
              pageWidth,
              pageHeight,
              originX,
              originY,
              artboardOffsetX,
              artboardOffsetY,
              resources: mergeResourceBundles(resources, form.resources),
              pdfCtx,
              imageAssetCache,
              initialState: nextState,
              depth: depth + 1,
            });
            layers.push(...sub.layers);
            break;
          }

          const imgStream = resources.images.get(xName);
          if (imgStream && pdfCtx) {
            let asset: AssetEntry | null | undefined = imageAssetCache.get(imgStream);
            if (asset === undefined) {
              const decoded = await decodePdfImageXObject(pdfCtx, imgStream);
              if (decoded) {
                const ext = decoded.mimeType === 'image/jpeg' ? 'jpg' : 'png';
                asset = await registerAssetFromBytes({
                  bytes: decoded.bytes,
                  name: `AI Image ${imageCounter}.${ext}`,
                  mimeType: decoded.mimeType,
                });
              } else {
                asset = null;
              }
              imageAssetCache.set(imgStream, asset);
            }
            if (asset) {
              const tl = toCanvas(0, 1);
              const tr = toCanvas(1, 1);
              const bl = toCanvas(0, 0);
              const center = toCanvas(0.5, 0.5);
              const drawW = Math.hypot(tr.x - tl.x, tr.y - tl.y);
              const drawH = Math.hypot(bl.x - tl.x, bl.y - tl.y);
              if (drawW >= 0.5 && drawH >= 0.5) {
                const rotDeg = Math.round(
                  (Math.atan2(tr.y - tl.y, tr.x - tl.x) * 180) / Math.PI
                );
                const rotation = Math.abs(rotDeg) <= 1 ? 0 : rotDeg;
                // Detect vertical flip (cross product of right-vector and down-vector)
                const cross =
                  (tr.x - tl.x) * (bl.y - tl.y) - (tr.y - tl.y) * (bl.x - tl.x);
                const flipY = cross < 0 ? -1 : 1;

                let crop: ImageCrop | undefined;
                if (rotation === 0 && flipY === 1 && state.clipRect) {
                  const imgLeft = center.x - drawW / 2;
                  const imgTop = center.y - drawH / 2;
                  const imgRight = center.x + drawW / 2;
                  const imgBottom = center.y + drawH / 2;
                  const cLeft = Math.max(imgLeft, state.clipRect.x);
                  const cTop = Math.max(imgTop, state.clipRect.y);
                  const cRight = Math.min(imgRight, state.clipRect.x + state.clipRect.width);
                  const cBottom = Math.min(imgBottom, state.clipRect.y + state.clipRect.height);
                  const isClipped =
                    cLeft > imgLeft + 0.5 ||
                    cTop > imgTop + 0.5 ||
                    cRight < imgRight - 0.5 ||
                    cBottom < imgBottom - 0.5;
                  if (isClipped && cRight > cLeft + 0.5 && cBottom > cTop + 0.5) {
                    crop = {
                      x: clamp(Number(((cLeft - imgLeft) / drawW).toFixed(4)), 0, 0.99),
                      y: clamp(Number(((cTop - imgTop) / drawH).toFixed(4)), 0, 0.99),
                      width: clamp(Number(((cRight - cLeft) / drawW).toFixed(4)), 0.01, 1),
                      height: clamp(Number(((cBottom - cTop) / drawH).toFixed(4)), 0.01, 1),
                    };
                  }
                }

                const imgLayer: ImageLayer = {
                  id: createLayerId('ai_img'),
                  name: `Изображение ${imageCounter}`,
                  type: 'image',
                  visible: true,
                  locked: false,
                  x: Number((artboardOffsetX + center.x).toFixed(2)),
                  y: Number((artboardOffsetY + center.y).toFixed(2)),
                  rotation,
                  scaleX: Number((drawW / Math.max(1, asset.naturalWidth)).toFixed(6)),
                  scaleY: Number(
                    ((drawH / Math.max(1, asset.naturalHeight)) * flipY).toFixed(6)
                  ),
                  opacity: clamp(state.fillOpacity, 0, 1),
                  ...(state.blendMode && state.blendMode !== 'normal'
                    ? { blendMode: state.blendMode }
                    : {}),
                  assetId: asset.id,
                  width: asset.naturalWidth,
                  height: asset.naturalHeight,
                  ...(crop ? { crop } : {}),
                };
                layers.push(imgLayer);
                imageCounter += 1;
              }
            }
          }
        }
        break;
      default:
        break;
    }

    operands.length = 0;
  }

  return { layers, detectedBackground };
}

function extractPageContentAndResources(
  pdfDoc: PDFDocument,
  pageNode: PDFDict
): {
  streamText: string;
  resources: PdfResourceBundle;
} {
  const ctx = pdfDoc.context;
  const parts: string[] = [];

  const contents = pageNode.get(PDFName.of('Contents'));
  const collectStream = (obj: unknown) => {
    const resolved = resolvePdf(ctx, obj);
    if (resolved instanceof PDFStream) {
      parts.push(decodeStreamLatin1(resolved));
    } else if (resolved instanceof PDFArray) {
      for (let i = 0; i < resolved.size(); i += 1) {
        collectStream(resolved.get(i));
      }
    }
  };
  if (contents) collectStream(contents);

  const resources = extractPdfResources(ctx, pageNode.get(PDFName.of('Resources')));
  return { streamText: parts.join('\n'), resources };
}

function inflateZlibBytes(payload: Uint8Array): Uint8Array | null {
  try {
    const ctx = PDFContext.create();
    const dict = PDFDict.withContext(ctx);
    dict.set(PDFName.of('Filter'), PDFName.of('FlateDecode'));
    const stream = PDFRawStream.of(dict, payload);
    const out = decodePDFRawStream(stream).decode();
    if (out.byteLength > MAX_AI_INFLATED_BYTES) {
      return null;
    }
    return out;
  } catch {
    return null;
  }
}

function extractAiPrivatePostScript(pdfDoc: PDFDocument): string | null {
  try {
    const ctx = pdfDoc.context;
    const page = pdfDoc.getPages()[0];
    if (!page) return null;
    const pieceInfo = resolvePdf(ctx, page.node.get(PDFName.of('PieceInfo')));
    if (!(pieceInfo instanceof PDFDict)) return null;
    const ill = resolvePdf(ctx, pieceInfo.get(PDFName.of('Illustrator')));
    if (!(ill instanceof PDFDict)) return null;
    const priv = resolvePdf(ctx, ill.get(PDFName.of('Private')));
    if (!(priv instanceof PDFDict)) return null;

    const blocks: Array<{ idx: number; bytes: Uint8Array }> = [];
    let totalLen = 0;
    for (const [k, v] of priv.entries()) {
      const m = k.asString().match(/^\/AIPrivateData(\d+)$/);
      if (!m) continue;
      const st = resolvePdf(ctx, v);
      if (st instanceof PDFStream) {
        const blockBytes = decodeStreamBytes(st);
        totalLen += blockBytes.length;
        if (totalLen > MAX_AI_INFLATED_BYTES) return null;
        blocks.push({ idx: Number.parseInt(m[1], 10), bytes: blockBytes });
      }
    }
    if (blocks.length === 0) return null;
    blocks.sort((a, b) => a.idx - b.idx);

    const merged = new Uint8Array(totalLen);
    let offset = 0;
    for (const b of blocks) {
      merged.set(b.bytes, offset);
      offset += b.bytes.length;
    }

    const latin1 = new TextDecoder('latin1').decode(merged);
    const marker = '%AI12_CompressedData';
    const markerIdx = latin1.indexOf(marker);
    if (markerIdx >= 0) {
      let start = markerIdx + marker.length;
      while (start < merged.length && (merged[start] === 0x0d || merged[start] === 0x0a)) {
        start += 1;
      }
      const inflated = inflateZlibBytes(merged.subarray(start));
      if (inflated && inflated.length > 0) {
        return new TextDecoder('latin1').decode(inflated);
      }
    }

    if (latin1.includes('%%BoundingBox') || latin1.includes('%!PS-Adobe')) {
      return latin1;
    }
    return null;
  } catch {
    return null;
  }
}

async function importLegacyPostScriptAi(
  text: string,
  fileName?: string
): Promise<ImportedSceneResult> {
  const warnings: string[] = [];
  const bbMatch = text.match(
    /%%(?:HiRes)?BoundingBox:\s*([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)/
  );
  const x0 = bbMatch ? Number.parseFloat(bbMatch[1]) : 0;
  const y0 = bbMatch ? Number.parseFloat(bbMatch[2]) : 0;
  const x1 = bbMatch ? Number.parseFloat(bbMatch[3]) : 1080;
  const y1 = bbMatch ? Number.parseFloat(bbMatch[4]) : 1080;
  const width = clamp(Math.round(x1 - x0) || 1080, 64, 16000);
  const height = clamp(Math.round(y1 - y0) || 1080, 64, 16000);

  const setupIdx = text.indexOf('%%EndSetup');
  const prologIdx = text.indexOf('%%EndProlog');
  const body =
    setupIdx >= 0
      ? text.slice(setupIdx + 10)
      : prologIdx >= 0
        ? text.slice(prologIdx + 11)
        : text;

  const { layers, detectedBackground } = await interpretPdfContentStream({
    streamText: body,
    pageWidth: width,
    pageHeight: height,
    originX: x0,
    originY: y0,
    artboardOffsetX: 0,
    artboardOffsetY: 0,
    resources: emptyResourceBundle(),
  });

  if (layers.length === 0) {
    warnings.push('В PostScript .ai не найдено поддерживаемых векторных контуров');
  }

  return {
    scene: {
      version: 1,
      name: stripExtension(fileName),
      width,
      height,
      dpi: 72,
      background: detectedBackground ?? '#ffffff',
      layers,
    },
    warnings,
  };
}

function extractEmbeddedLocusAttachment(pdfDoc: PDFDocument): Uint8Array | null {
  try {
    const ctx = pdfDoc.context;
    const namesRef = pdfDoc.catalog.get(PDFName.of('Names'));
    const namesDict = resolvePdf(ctx, namesRef);
    if (!(namesDict instanceof PDFDict)) return null;
    const efRef = namesDict.get(PDFName.of('EmbeddedFiles'));
    const efDict = resolvePdf(ctx, efRef);
    if (!(efDict instanceof PDFDict)) return null;

    const visited = new Set<PDFDict>();
    const searchNameTree = (
      node: PDFDict,
      depth: number
    ): Uint8Array | null => {
      if (depth > MAX_PDF_TREE_DEPTH || visited.has(node)) return null;
      visited.add(node);
      const namesArr = resolvePdf(ctx, node.get(PDFName.of('Names')));
      if (namesArr instanceof PDFArray) {
        for (let i = 0; i + 1 < namesArr.size(); i += 2) {
          const nameObj = namesArr.get(i);
          const nameStr =
            nameObj instanceof PDFString || nameObj instanceof PDFHexString
              ? nameObj.decodeText()
              : '';
          if (nameStr === LOCUS_ROUNDTRIP_FILENAME) {
            const specDict = resolvePdf(ctx, namesArr.get(i + 1));
            if (specDict instanceof PDFDict) {
              const efSub = resolvePdf(ctx, specDict.get(PDFName.of('EF')));
              if (efSub instanceof PDFDict) {
                const fileRef = efSub.get(PDFName.of('F')) ?? efSub.get(PDFName.of('UF'));
                const fileStream = resolvePdf(ctx, fileRef);
                if (fileStream instanceof PDFStream) {
                  return decodeStreamBytes(fileStream);
                }
              }
            }
          }
        }
      }
      const kidsArr = resolvePdf(ctx, node.get(PDFName.of('Kids')));
      if (kidsArr instanceof PDFArray) {
        for (let i = 0; i < kidsArr.size(); i += 1) {
          const kid = resolvePdf(ctx, kidsArr.get(i));
          if (kid instanceof PDFDict) {
            const found = searchNameTree(kid, depth + 1);
            if (found) return found;
          }
        }
      }
      return null;
    };

    return searchNameTree(efDict, 0);
  } catch {
    return null;
  }
}

function isPlaceholderWithoutPdfContent(layers: Layer[]): boolean {
  if (layers.length === 0) return false;
  let hasWarningText = false;
  for (const layer of layers) {
    if (layer.type !== 'text') return false;
    if (/saved without PDF Content|Create PDF Compatible File/i.test(layer.content)) {
      hasWarningText = true;
    }
  }
  return hasWarningText;
}

export async function importAiBytes(
  bytes: Uint8Array,
  fileName?: string,
  options?: { ignoreRoundTrip?: boolean }
): Promise<ImportedSceneResult> {
  if (!bytes || bytes.byteLength === 0) {
    throw new Error('AI-файл пуст');
  }

  const header = new TextDecoder('latin1').decode(bytes.subarray(0, 1024));
  if (header.includes('%PDF-')) {
    const pdfDoc = await PDFDocument.load(bytes, {
      ignoreEncryption: true,
      throwOnInvalidObject: false,
    });
    if (!options?.ignoreRoundTrip) {
      const embeddedBytes = extractEmbeddedLocusAttachment(pdfDoc);
      if (embeddedBytes) {
        const bundle = parseRoundTripBytes(embeddedBytes);
        if (bundle) {
          const restored = await restoreRoundTripBundle(bundle);
          return { scene: restored, warnings: [], isRoundTrip: true };
        }
      }
    }
    const pages = pdfDoc.getPages();
    if (pages.length === 0) {
      throw new Error('В AI-файле не найдено ни одной монтажной области');
    }

    const artboards: Artboard[] = [];
    const allLayers: Layer[] = [];
    const warnings: string[] = [];
    const imageAssetCache = new WeakMap<PDFStream, AssetEntry | null>();
    let cursorX = 0;

    for (let idx = 0; idx < pages.length; idx += 1) {
      const page = pages[idx];
      const box = page.getCropBox() ?? page.getMediaBox();
      const width = clamp(Math.round(box.width) || 64, 64, MAX_AI_ARTBOARD_SIZE);
      const height = clamp(Math.round(box.height) || 64, 64, MAX_AI_ARTBOARD_SIZE);
      const abX = cursorX;
      const abY = 0;
      cursorX += width + ARTBOARD_DEFAULT_GAP;

      let background = '#ffffff';
      try {
        const { streamText, resources } = extractPageContentAndResources(pdfDoc, page.node);
        const parsed = await interpretPdfContentStream({
          streamText,
          pageWidth: width,
          pageHeight: height,
          originX: box.x,
          originY: box.y,
          artboardOffsetX: abX,
          artboardOffsetY: abY,
          resources,
          pdfCtx: pdfDoc.context,
          imageAssetCache,
        });
        if (parsed.detectedBackground) {
          background = parsed.detectedBackground;
        }
        allLayers.push(...parsed.layers);
      } catch {
        warnings.push(`Часть объектов на странице ${idx + 1} не удалось декодировать`);
      }

      artboards.push({
        id: idx === 0 ? PRIMARY_ARTBOARD_ID : `artboard_${idx + 1}`,
        name: pages.length === 1 ? 'Артборд 1' : `Артборд ${idx + 1}`,
        x: abX,
        y: abY,
        width,
        height,
        background,
      });
    }

    // Fallback: Illustrator file saved WITHOUT "Create PDF Compatible File"
    if (allLayers.length === 0 || isPlaceholderWithoutPdfContent(allLayers)) {
      const privatePs = extractAiPrivatePostScript(pdfDoc);
      if (privatePs) {
        const psResult = await importLegacyPostScriptAi(privatePs, fileName);
        if (psResult.scene.layers.length > 0) {
          psResult.warnings.unshift(
            'AI-файл был сохранён без PDF-совместимости — векторные контуры восстановлены из встроенного блока Illustrator.'
          );
          return psResult;
        }
      }
      if (isPlaceholderWithoutPdfContent(allLayers)) {
        warnings.push(
          'Файл .ai сохранён без PDF-совместимости. Пересохраните его в Illustrator с опцией «Создать PDF-совместимый файл».'
        );
      }
    }

    if (allLayers.length === 0) {
      warnings.push(
        'Файл открыт, но векторные контуры не найдены (возможно, AI сохранён без PDF-совместимости)'
      );
    }

    const first = artboards[0];
    return {
      scene: {
        version: 1,
        name: stripExtension(fileName),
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

  if (header.includes('%!PS-Adobe')) {
    const fullText = new TextDecoder('latin1').decode(bytes);
    return importLegacyPostScriptAi(fullText, fileName);
  }

  throw new Error(
    'Неподдерживаемый формат .ai. Сохраните файл в Illustrator с включённой опцией «Создать PDF-совместимый файл».'
  );
}
