import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFRawStream,
  PDFRef,
  PDFStream,
  PDFString,
  decodePDFRawStream,
} from 'pdf-lib';
import { ARTBOARD_DEFAULT_GAP, PRIMARY_ARTBOARD_ID } from '../core/artboards';
import { cmykToHex } from '../core/colorCmyk';
import { createLayerId } from '../core/commands';
import { clamp, computeSubPathsBBox } from '../core/math';
import { rgbToHex } from '../core/themes';
import {
  LOCUS_ROUNDTRIP_FILENAME,
  parseRoundTripBytes,
  restoreRoundTripBundle,
} from './roundTrip';
import type {
  AnchorPoint,
  Artboard,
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

type Matrix6 = [number, number, number, number, number, number];

interface GraphicsState {
  ctm: Matrix6;
  fillColor: string | null;
  strokeColor: string | null;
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

function rgbFloatsToHex(r: number, g: number, b: number): string {
  return rgbToHex(
    Math.round(clamp(r, 0, 1) * 255),
    Math.round(clamp(g, 0, 1) * 255),
    Math.round(clamp(b, 0, 1) * 255)
  );
}

function cmykFloatsToHex(c: number, m: number, y: number, k: number): string {
  return cmykToHex({
    c: Math.round(clamp(c, 0, 1) * 100),
    m: Math.round(clamp(m, 0, 1) * 100),
    y: Math.round(clamp(y, 0, 1) * 100),
    k: Math.round(clamp(k, 0, 1) * 100),
  });
}

function cloneState(s: GraphicsState): GraphicsState {
  return {
    ctm: [...s.ctm] as Matrix6,
    fillColor: s.fillColor,
    strokeColor: s.strokeColor,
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
    lineWidth: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
  };
}

type PdfToken =
  | { type: 'number'; value: number }
  | { type: 'name'; value: string }
  | { type: 'string'; value: string }
  | { type: 'array'; value: PdfToken[] }
  | { type: 'op'; value: string };

function decodePdfLiteralString(src: string, start: number): { value: string; next: number } {
  let i = start + 1;
  let depth = 1;
  let out = '';
  while (i < src.length && depth > 0) {
    const ch = src[i];
    if (ch === '\\' && i + 1 < src.length) {
      const next = src[i + 1];
      if (next === 'n') {
        out += '\n';
        i += 2;
      } else if (next === 'r') {
        out += '\r';
        i += 2;
      } else if (next === 't') {
        out += '\t';
        i += 2;
      } else if (next === '(' || next === ')' || next === '\\') {
        out += next;
        i += 2;
      } else if (/[0-7]/.test(next)) {
        const oct = src.slice(i + 1, i + 4).match(/^[0-7]{1,3}/)?.[0] ?? '0';
        out += String.fromCharCode(Number.parseInt(oct, 8));
        i += 1 + oct.length;
      } else {
        i += 2;
      }
      continue;
    }
    if (ch === '(') {
      depth += 1;
      out += ch;
      i += 1;
    } else if (ch === ')') {
      depth -= 1;
      if (depth > 0) out += ch;
      i += 1;
    } else {
      out += ch;
      i += 1;
    }
  }
  return { value: out, next: i };
}

function decodePdfHexString(src: string, start: number): { value: string; next: number } {
  const end = src.indexOf('>', start + 1);
  if (end < 0) return { value: '', next: src.length };
  const hex = src.slice(start + 1, end).replace(/\s+/g, '');
  const padded = hex.length % 2 === 1 ? `${hex}0` : hex;
  let out = '';
  for (let i = 0; i < padded.length; i += 2) {
    const code = Number.parseInt(padded.slice(i, i + 2), 16);
    if (Number.isFinite(code) && code >= 32 && code < 127) {
      out += String.fromCharCode(code);
    }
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
      i = nl < 0 ? src.length : nl + 1;
      continue;
    }
    if (ch === '(') {
      const parsed = decodePdfLiteralString(src, i);
      push({ type: 'string', value: parsed.value });
      i = parsed.next;
      continue;
    }
    if (ch === '<') {
      if (src[i + 1] === '<') {
        // Inline dictionary — skip until matching >>
        let depth = 1;
        i += 2;
        while (i < src.length && depth > 0) {
          if (src[i] === '<' && src[i + 1] === '<') {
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
      const parsed = decodePdfHexString(src, i);
      push({ type: 'string', value: parsed.value });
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
    opacity: 1,
    subpaths: normalizedSubPaths,
    fill: doFill ? state.fillColor : null,
    stroke,
    fillRule: 'nonzero',
  };
}

interface InterpretStreamOptions {
  streamText: string;
  pageWidth: number;
  pageHeight: number;
  originX: number;
  originY: number;
  artboardOffsetX: number;
  artboardOffsetY: number;
  formStreams?: Map<string, string>;
  depth?: number;
}

function interpretPdfContentStream(opts: InterpretStreamOptions): {
  layers: Layer[];
  detectedBackground: string | null;
} {
  const {
    streamText,
    pageWidth,
    pageHeight,
    originX,
    originY,
    artboardOffsetX,
    artboardOffsetY,
    formStreams,
    depth = 0,
  } = opts;
  if (depth > 6) return { layers: [], detectedBackground: null };

  const tokens = tokenizePdfStream(streamText);
  const operands: PdfToken[] = [];
  const stateStack: GraphicsState[] = [];
  let state = defaultState();

  const layers: Layer[] = [];
  let detectedBackground: string | null = null;
  let currentSubPaths: RawSubPath[] = [];
  let activeSubPath: RawSubPath | null = null;
  let pathCounter = 1;
  let textCounter = 1;

  // Basic text state
  let inText = false;
  let textMatrix: Matrix6 = [1, 0, 0, 1, 0, 0];
  let textLineMatrix: Matrix6 = [1, 0, 0, 1, 0, 0];
  let fontSize = 16;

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

  const finishPath = (doFill: boolean, doStroke: boolean, closeFirst: boolean) => {
    if (closeFirst && activeSubPath && activeSubPath.anchors.length >= 2) {
      activeSubPath.closed = true;
    }
    if ((doFill || doStroke) && currentSubPaths.length > 0) {
      // Detect full-artboard background rectangle (first filled rect covering >=98% of page)
      if (
        layers.length === 0 &&
        detectedBackground === null &&
        doFill &&
        !doStroke &&
        state.fillColor &&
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
      case 'rg':
      case 'sc':
      case 'scn':
        if (operands.length >= 3) {
          state.fillColor = rgbFloatsToHex(numArg(0), numArg(1), numArg(2));
        } else if (operands.length === 1 && operands[0].type === 'number') {
          const g = numArg(0);
          state.fillColor = rgbFloatsToHex(g, g, g);
        }
        break;
      case 'RG':
      case 'SC':
      case 'SCN':
        if (operands.length >= 3) {
          state.strokeColor = rgbFloatsToHex(numArg(0), numArg(1), numArg(2));
        } else if (operands.length === 1 && operands[0].type === 'number') {
          const g = numArg(0);
          state.strokeColor = rgbFloatsToHex(g, g, g);
        }
        break;
      case 'g':
        if (operands.length >= 1) {
          const g = numArg(0);
          state.fillColor = rgbFloatsToHex(g, g, g);
        }
        break;
      case 'G':
        if (operands.length >= 1) {
          const g = numArg(0);
          state.strokeColor = rgbFloatsToHex(g, g, g);
        }
        break;
      case 'k':
        if (operands.length >= 4) {
          state.fillColor = cmykFloatsToHex(numArg(0), numArg(1), numArg(2), numArg(3));
        }
        break;
      case 'K':
        if (operands.length >= 4) {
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
      case 'S':
        finishPath(false, true, false);
        break;
      case 's':
        finishPath(false, true, true);
        break;
      case 'f':
      case 'F':
      case 'f*':
        finishPath(true, false, true);
        break;
      case 'B':
      case 'B*':
        finishPath(true, true, false);
        break;
      case 'b':
      case 'b*':
        finishPath(true, true, true);
        break;
      case 'n':
      case 'N':
        finishPath(false, false, false);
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
          fontSize = Math.max(4, Math.abs(numArg(1, 16)));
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
      case 'TD':
        if (operands.length >= 2) {
          const tx = numArg(0);
          const ty = numArg(1);
          textLineMatrix = multiplyMatrix6(textLineMatrix, [1, 0, 0, 1, tx, ty]);
          textMatrix = [...textLineMatrix] as Matrix6;
        }
        break;
      case 'Tj':
      case 'TJ':
      case "'":
        if (inText) {
          let content = '';
          if (op === 'TJ' && operands[0]?.type === 'array') {
            content = operands[0].value
              .filter((t): t is { type: 'string'; value: string } => t.type === 'string')
              .map((t) => t.value)
              .join('');
          } else if (operands[0]?.type === 'string') {
            content = operands[0].value;
          }
          const trimmed = content.trim();
          if (trimmed) {
            const combined = multiplyMatrix6(state.ctm, textMatrix);
            const pt = {
              x: combined[4] - originX,
              y: pageHeight - (combined[5] - originY),
            };
            const effSize = clamp(
              Math.round(fontSize * Math.hypot(combined[2], combined[3])),
              6,
              600
            );
            const textLayer: TextLayer = {
              id: createLayerId('ai_text'),
              name: trimmed.slice(0, 28) || `Текст ${textCounter}`,
              type: 'text',
              visible: true,
              locked: false,
              x: Number((artboardOffsetX + pt.x).toFixed(2)),
              y: Number((artboardOffsetY + pt.y - effSize * 0.4).toFixed(2)),
              rotation: 0,
              scaleX: 1,
              scaleY: 1,
              opacity: 1,
              content: trimmed,
              fontSize: effSize,
              fontFamily: 'Lytkin',
              fontWeight: 400,
              lineHeight: 1.2,
              fill: state.fillColor ?? '#000000',
              align: 'left',
            };
            layers.push(textLayer);
            textCounter += 1;
          }
        }
        break;
      case 'Do':
        if (formStreams && operands[0]?.type === 'name') {
          const subStream = formStreams.get(operands[0].value);
          if (subStream) {
            const sub = interpretPdfContentStream({
              streamText: subStream,
              pageWidth,
              pageHeight,
              originX,
              originY,
              artboardOffsetX,
              artboardOffsetY,
              formStreams,
              depth: depth + 1,
            });
            layers.push(...sub.layers);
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

function decodePdfStreamToLatin1(stream: PDFStream): string {
  const bytes =
    stream instanceof PDFRawStream
      ? decodePDFRawStream(stream).decode()
      : stream.getContents();
  return new TextDecoder('latin1').decode(bytes);
}

function extractPageContentText(pdfDoc: PDFDocument, pageNode: PDFDict): {
  streamText: string;
  formStreams: Map<string, string>;
} {
  const ctx = pdfDoc.context;
  const parts: string[] = [];

  const contents = pageNode.get(PDFName.of('Contents'));
  const collectStream = (obj: unknown) => {
    const resolved = obj instanceof PDFRef ? ctx.lookup(obj) : obj;
    if (resolved instanceof PDFStream) {
      parts.push(decodePdfStreamToLatin1(resolved));
    } else if (resolved instanceof PDFArray) {
      for (let i = 0; i < resolved.size(); i += 1) {
        collectStream(resolved.get(i));
      }
    }
  };
  if (contents) collectStream(contents);

  const formStreams = new Map<string, string>();
  const resourcesObj = pageNode.get(PDFName.of('Resources'));
  const resources =
    resourcesObj instanceof PDFRef ? ctx.lookup(resourcesObj) : resourcesObj;
  if (resources instanceof PDFDict) {
    const xObjRef = resources.get(PDFName.of('XObject'));
    const xObj = xObjRef instanceof PDFRef ? ctx.lookup(xObjRef) : xObjRef;
    if (xObj instanceof PDFDict) {
      for (const [key, val] of xObj.entries()) {
        const resolved = val instanceof PDFRef ? ctx.lookup(val) : val;
        if (resolved instanceof PDFStream) {
          const subtype = resolved.dict.get(PDFName.of('Subtype'));
          if (subtype instanceof PDFName && subtype.asString() === '/Form') {
            const cleanName = key.asString().replace(/^\//, '');
            try {
              formStreams.set(cleanName, decodePdfStreamToLatin1(resolved));
            } catch {
              // Skip unreadable form streams
            }
          }
        }
      }
    }
  }

  return { streamText: parts.join('\n'), formStreams };
}

function importLegacyPostScriptAi(text: string, fileName?: string): ImportedSceneResult {
  const warnings: string[] = [];
  const bbMatch = text.match(/%%(?:HiRes)?BoundingBox:\s*([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)/);
  const x0 = bbMatch ? Number.parseFloat(bbMatch[1]) : 0;
  const y0 = bbMatch ? Number.parseFloat(bbMatch[2]) : 0;
  const x1 = bbMatch ? Number.parseFloat(bbMatch[3]) : 1080;
  const y1 = bbMatch ? Number.parseFloat(bbMatch[4]) : 1080;
  const width = Math.max(64, Math.round(x1 - x0) || 1080);
  const height = Math.max(64, Math.round(y1 - y0) || 1080);

  // Strip comments/header before %%EndProlog or %%EndSetup if present
  const setupIdx = text.indexOf('%%EndSetup');
  const prologIdx = text.indexOf('%%EndProlog');
  const body =
    setupIdx >= 0
      ? text.slice(setupIdx + 10)
      : prologIdx >= 0
        ? text.slice(prologIdx + 11)
        : text;

  const { layers, detectedBackground } = interpretPdfContentStream({
    streamText: body,
    pageWidth: width,
    pageHeight: height,
    originX: x0,
    originY: y0,
    artboardOffsetX: 0,
    artboardOffsetY: 0,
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
    const namesDict = namesRef instanceof PDFRef ? ctx.lookup(namesRef) : namesRef;
    if (!(namesDict instanceof PDFDict)) return null;
    const efRef = namesDict.get(PDFName.of('EmbeddedFiles'));
    const efDict = efRef instanceof PDFRef ? ctx.lookup(efRef) : efRef;
    if (!(efDict instanceof PDFDict)) return null;

    const searchNameTree = (node: PDFDict): Uint8Array | null => {
      const namesArrRef = node.get(PDFName.of('Names'));
      const namesArr = namesArrRef instanceof PDFRef ? ctx.lookup(namesArrRef) : namesArrRef;
      if (namesArr instanceof PDFArray) {
        for (let i = 0; i + 1 < namesArr.size(); i += 2) {
          const nameObj = namesArr.get(i);
          const nameStr =
            nameObj instanceof PDFString || nameObj instanceof PDFHexString
              ? nameObj.decodeText()
              : '';
          if (nameStr === LOCUS_ROUNDTRIP_FILENAME) {
            const specRef = namesArr.get(i + 1);
            const specDict = specRef instanceof PDFRef ? ctx.lookup(specRef) : specRef;
            if (specDict instanceof PDFDict) {
              const efSubRef = specDict.get(PDFName.of('EF'));
              const efSub = efSubRef instanceof PDFRef ? ctx.lookup(efSubRef) : efSubRef;
              if (efSub instanceof PDFDict) {
                const fileRef = efSub.get(PDFName.of('F')) ?? efSub.get(PDFName.of('UF'));
                const fileStream = fileRef instanceof PDFRef ? ctx.lookup(fileRef) : fileRef;
                if (fileStream instanceof PDFRawStream) {
                  return decodePDFRawStream(fileStream).decode();
                }
                if (fileStream instanceof PDFStream) {
                  return fileStream.getContents();
                }
              }
            }
          }
        }
      }
      const kidsRef = node.get(PDFName.of('Kids'));
      const kidsArr = kidsRef instanceof PDFRef ? ctx.lookup(kidsRef) : kidsRef;
      if (kidsArr instanceof PDFArray) {
        for (let i = 0; i < kidsArr.size(); i += 1) {
          const kidRef = kidsArr.get(i);
          const kid = kidRef instanceof PDFRef ? ctx.lookup(kidRef) : kidRef;
          if (kid instanceof PDFDict) {
            const found = searchNameTree(kid);
            if (found) return found;
          }
        }
      }
      return null;
    };

    return searchNameTree(efDict);
  } catch {
    return null;
  }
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
    let cursorX = 0;

    pages.forEach((page, idx) => {
      const box = page.getCropBox() ?? page.getMediaBox();
      const width = Math.max(64, Math.round(box.width));
      const height = Math.max(64, Math.round(box.height));
      const abX = cursorX;
      const abY = 0;
      cursorX += width + ARTBOARD_DEFAULT_GAP;

      let background = '#ffffff';
      try {
        const { streamText, formStreams } = extractPageContentText(pdfDoc, page.node);
        const parsed = interpretPdfContentStream({
          streamText,
          pageWidth: width,
          pageHeight: height,
          originX: box.x,
          originY: box.y,
          artboardOffsetX: abX,
          artboardOffsetY: abY,
          formStreams,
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
    });

    if (allLayers.length === 0) {
      warnings.push('Файл открыт, но векторные контуры не найдены (возможно, AI сохранён без PDF-совместимости)');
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
