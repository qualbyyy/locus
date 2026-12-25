import { createLayerId } from '../../core/commands/helpers';
import { centerSubPathsAtOrigin, computeSubPathsBBox } from '../../core/math';
import type { AnchorPoint, PathLayer, Point2D, SubPath } from '../../core/types';
import type {
  CatalogCubicSubPath,
  CatalogEntry,
  CatalogPrimitive,
  CatalogTab,
  CatalogViewBox,
} from './types';

const EPS = 1e-6;
const KAPPA = (4 * (Math.SQRT2 - 1)) / 3;

export interface CubicSeg {
  x0: number;
  y0: number;
  cx1: number;
  cy1: number;
  cx2: number;
  cy2: number;
  x1: number;
  y1: number;
}

export interface RawSubPath {
  closed: boolean;
  segments: CubicSeg[];
}

export function isClose(ax: number, ay: number, bx: number, by: number, eps = 1e-4): boolean {
  return Math.abs(ax - bx) <= eps && Math.abs(ay - by) <= eps;
}

function isSmoothPair(handleIn: Point2D, handleOut: Point2D): boolean {
  const lenIn = Math.hypot(handleIn.x, handleIn.y);
  const lenOut = Math.hypot(handleOut.x, handleOut.y);
  if (lenIn < EPS || lenOut < EPS) return false;
  const dot = (handleIn.x * handleOut.x + handleIn.y * handleOut.y) / (lenIn * lenOut);
  return dot <= -0.995;
}

function lineSeg(x0: number, y0: number, x1: number, y1: number): CubicSeg {
  return { x0, y0, cx1: x0, cy1: y0, cx2: x1, cy2: y1, x1, y1 };
}

function quadToCubic(
  x0: number,
  y0: number,
  qx: number,
  qy: number,
  x1: number,
  y1: number
): CubicSeg {
  return {
    x0,
    y0,
    cx1: x0 + (2 / 3) * (qx - x0),
    cy1: y0 + (2 / 3) * (qy - y0),
    cx2: x1 + (2 / 3) * (qx - x1),
    cy2: y1 + (2 / 3) * (qy - y1),
    x1,
    y1,
  };
}

/**
 * Преобразование эллиптической дуги SVG (W3C SVG 1.1 F.6.5 / F.6.6) в кубические кривые Безье.
 */
function arcToCubics(
  x1: number,
  y1: number,
  rxIn: number,
  ryIn: number,
  xAxisRotationDeg: number,
  largeArcFlag: number,
  sweepFlag: number,
  x2: number,
  y2: number
): CubicSeg[] {
  if (isClose(x1, y1, x2, y2, 1e-7)) {
    return [];
  }
  let rx = Math.abs(rxIn);
  let ry = Math.abs(ryIn);
  if (rx < 1e-9 || ry < 1e-9) {
    return [lineSeg(x1, y1, x2, y2)];
  }

  const phi = ((xAxisRotationDeg % 360) * Math.PI) / 180;
  const cosPhi = Math.cos(phi);
  const sinPhi = Math.sin(phi);

  const dx = (x1 - x2) / 2;
  const dy = (y1 - y2) / 2;
  const x1p = cosPhi * dx + sinPhi * dy;
  const y1p = -sinPhi * dx + cosPhi * dy;

  // Увеличение радиусов при недостаточном размере (F.6.6.3)
  let rxSq = rx * rx;
  let rySq = ry * ry;
  const x1pSq = x1p * x1p;
  const y1pSq = y1p * y1p;
  const lambda = x1pSq / rxSq + y1pSq / rySq;
  if (lambda > 1) {
    const scale = Math.sqrt(lambda);
    rx *= scale;
    ry *= scale;
    rxSq = rx * rx;
    rySq = ry * ry;
  }

  const fA = largeArcFlag !== 0 ? 1 : 0;
  const fS = sweepFlag !== 0 ? 1 : 0;
  const sign = fA === fS ? -1 : 1;
  const denom = rxSq * y1pSq + rySq * x1pSq;
  const numer = Math.max(0, rxSq * rySq - denom);
  const coef = denom > 1e-12 ? sign * Math.sqrt(numer / denom) : 0;

  const cxp = (coef * (rx * y1p)) / ry;
  const cyp = (coef * -(ry * x1p)) / rx;

  const cx = cosPhi * cxp - sinPhi * cyp + (x1 + x2) / 2;
  const cy = sinPhi * cxp + cosPhi * cyp + (y1 + y2) / 2;

  const vectorAngle = (ux: number, uy: number, vx: number, vy: number): number => {
    const dot = ux * vx + uy * vy;
    const len = Math.hypot(ux, uy) * Math.hypot(vx, vy);
    if (len < 1e-12) return 0;
    const clamped = Math.max(-1, Math.min(1, dot / len));
    const ang = Math.acos(clamped);
    return ux * vy - uy * vx < 0 ? -ang : ang;
  };

  const ux = (x1p - cxp) / rx;
  const uy = (y1p - cyp) / ry;
  const vx = (-x1p - cxp) / rx;
  const vy = (-y1p - cyp) / ry;

  const theta1 = vectorAngle(1, 0, ux, uy);
  let dTheta = vectorAngle(ux, uy, vx, vy);
  if (fS === 0 && dTheta > 0) {
    dTheta -= Math.PI * 2;
  } else if (fS === 1 && dTheta < 0) {
    dTheta += Math.PI * 2;
  }

  const segCount = Math.max(1, Math.ceil(Math.abs(dTheta) / (Math.PI / 2)));
  const delta = dTheta / segCount;
  const t = (4 / 3) * Math.tan(delta / 4);

  const mapPoint = (px: number, py: number): Point2D => ({
    x: cosPhi * (rx * px) - sinPhi * (ry * py) + cx,
    y: sinPhi * (rx * px) + cosPhi * (ry * py) + cy,
  });

  const cubics: CubicSeg[] = [];
  let angle = theta1;
  let prevX = Math.cos(angle);
  let prevY = Math.sin(angle);
  for (let i = 0; i < segCount; i += 1) {
    const nextAngle = angle + delta;
    const nextX = Math.cos(nextAngle);
    const nextY = Math.sin(nextAngle);

    const p0 = i === 0 ? { x: x1, y: y1 } : mapPoint(prevX, prevY);
    const p1 = mapPoint(prevX - t * prevY, prevY + t * prevX);
    const p2 = mapPoint(nextX + t * nextY, nextY - t * nextX);
    const p3 = i === segCount - 1 ? { x: x2, y: y2 } : mapPoint(nextX, nextY);

    cubics.push({
      x0: p0.x,
      y0: p0.y,
      cx1: p1.x,
      cy1: p1.y,
      cx2: p2.x,
      cy2: p2.y,
      x1: p3.x,
      y1: p3.y,
    });

    angle = nextAngle;
    prevX = nextX;
    prevY = nextY;
  }
  return cubics;
}

const NUMBER_RE = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/;

function skipSeparators(src: string, pos: number): number {
  let i = pos;
  while (i < src.length) {
    const ch = src.charCodeAt(i);
    if (ch === 32 || ch === 9 || ch === 10 || ch === 13 || ch === 44) {
      i += 1;
    } else {
      break;
    }
  }
  return i;
}

function parseNumber(src: string, pos: number): { value: number; next: number } | null {
  const i = skipSeparators(src, pos);
  if (i >= src.length) return null;
  const match = NUMBER_RE.exec(src.slice(i));
  if (!match) return null;
  return { value: Number(match[0]), next: i + match[0].length };
}

function parseFlag(src: string, pos: number): { value: number; next: number } | null {
  const i = skipSeparators(src, pos);
  if (i >= src.length) return null;
  const ch = src[i];
  if (ch === '0' || ch === '1') {
    return { value: ch === '1' ? 1 : 0, next: i + 1 };
  }
  return null;
}

function parseNumberList(src: string): number[] {
  const out: number[] = [];
  let pos = 0;
  while (pos < src.length) {
    const parsed = parseNumber(src, pos);
    if (!parsed) break;
    out.push(parsed.value);
    pos = parsed.next;
  }
  return out;
}

/**
 * Парсит SVG path `d` в массив подконтуров из кубических кривых Безье.
 * Поддерживает все команды: M/m, L/l, H/h, V/v, C/c, S/s, Q/q, T/t, A/a, Z/z.
 */
function parseSvgPathDToRaw(d: string): RawSubPath[] {
  const subpaths: RawSubPath[] = [];
  let current: RawSubPath | null = null;
  let curX = 0;
  let curY = 0;
  let startX = 0;
  let startY = 0;
  let lastCmd = '';
  let lastCubicCx2 = 0;
  let lastCubicCy2 = 0;
  let lastQuadCx = 0;
  let lastQuadCy = 0;

  let pos = 0;
  let cmd = '';

  const startNewSubPath = (x: number, y: number) => {
    if (current && current.segments.length > 0) {
      subpaths.push(current);
    }
    current = { closed: false, segments: [] };
    curX = x;
    curY = y;
    startX = x;
    startY = y;
  };

  const ensureSubPath = () => {
    if (!current) {
      current = { closed: false, segments: [] };
      startX = curX;
      startY = curY;
    }
    return current;
  };

  const readNums = (count: number): number[] | null => {
    const vals: number[] = [];
    let p = pos;
    for (let i = 0; i < count; i += 1) {
      const n = parseNumber(d, p);
      if (!n) return null;
      vals.push(n.value);
      p = n.next;
    }
    pos = p;
    return vals;
  };

  while (pos < d.length) {
    pos = skipSeparators(d, pos);
    if (pos >= d.length) break;

    const ch = d[pos];
    if (/[a-zA-Z]/.test(ch)) {
      cmd = ch;
      pos += 1;
    } else if (!cmd) {
      break;
    }

    const isRel = cmd >= 'a' && cmd <= 'z';
    const upper = cmd.toUpperCase();

    if (upper === 'M') {
      const nums = readNums(2);
      if (!nums) break;
      const x = isRel ? curX + nums[0] : nums[0];
      const y = isRel ? curY + nums[1] : nums[1];
      startNewSubPath(x, y);
      lastCmd = upper;
      cmd = isRel ? 'l' : 'L';
      continue;
    }

    if (upper === 'L') {
      const nums = readNums(2);
      if (!nums) break;
      const x = isRel ? curX + nums[0] : nums[0];
      const y = isRel ? curY + nums[1] : nums[1];
      ensureSubPath().segments.push(lineSeg(curX, curY, x, y));
      curX = x;
      curY = y;
      lastCmd = upper;
      continue;
    }

    if (upper === 'H') {
      const nums = readNums(1);
      if (!nums) break;
      const x = isRel ? curX + nums[0] : nums[0];
      ensureSubPath().segments.push(lineSeg(curX, curY, x, curY));
      curX = x;
      lastCmd = upper;
      continue;
    }

    if (upper === 'V') {
      const nums = readNums(1);
      if (!nums) break;
      const y = isRel ? curY + nums[0] : nums[0];
      ensureSubPath().segments.push(lineSeg(curX, curY, curX, y));
      curY = y;
      lastCmd = upper;
      continue;
    }

    if (upper === 'C') {
      const nums = readNums(6);
      if (!nums) break;
      const cx1 = isRel ? curX + nums[0] : nums[0];
      const cy1 = isRel ? curY + nums[1] : nums[1];
      const cx2 = isRel ? curX + nums[2] : nums[2];
      const cy2 = isRel ? curY + nums[3] : nums[3];
      const x = isRel ? curX + nums[4] : nums[4];
      const y = isRel ? curY + nums[5] : nums[5];
      ensureSubPath().segments.push({ x0: curX, y0: curY, cx1, cy1, cx2, cy2, x1: x, y1: y });
      lastCubicCx2 = cx2;
      lastCubicCy2 = cy2;
      curX = x;
      curY = y;
      lastCmd = upper;
      continue;
    }

    if (upper === 'S') {
      const nums = readNums(4);
      if (!nums) break;
      const cx1 = lastCmd === 'C' || lastCmd === 'S' ? 2 * curX - lastCubicCx2 : curX;
      const cy1 = lastCmd === 'C' || lastCmd === 'S' ? 2 * curY - lastCubicCy2 : curY;
      const cx2 = isRel ? curX + nums[0] : nums[0];
      const cy2 = isRel ? curY + nums[1] : nums[1];
      const x = isRel ? curX + nums[2] : nums[2];
      const y = isRel ? curY + nums[3] : nums[3];
      ensureSubPath().segments.push({ x0: curX, y0: curY, cx1, cy1, cx2, cy2, x1: x, y1: y });
      lastCubicCx2 = cx2;
      lastCubicCy2 = cy2;
      curX = x;
      curY = y;
      lastCmd = upper;
      continue;
    }

    if (upper === 'Q') {
      const nums = readNums(4);
      if (!nums) break;
      const qx = isRel ? curX + nums[0] : nums[0];
      const qy = isRel ? curY + nums[1] : nums[1];
      const x = isRel ? curX + nums[2] : nums[2];
      const y = isRel ? curY + nums[3] : nums[3];
      ensureSubPath().segments.push(quadToCubic(curX, curY, qx, qy, x, y));
      lastQuadCx = qx;
      lastQuadCy = qy;
      curX = x;
      curY = y;
      lastCmd = upper;
      continue;
    }

    if (upper === 'T') {
      const nums = readNums(2);
      if (!nums) break;
      const qx = lastCmd === 'Q' || lastCmd === 'T' ? 2 * curX - lastQuadCx : curX;
      const qy = lastCmd === 'Q' || lastCmd === 'T' ? 2 * curY - lastQuadCy : curY;
      const x = isRel ? curX + nums[0] : nums[0];
      const y = isRel ? curY + nums[1] : nums[1];
      ensureSubPath().segments.push(quadToCubic(curX, curY, qx, qy, x, y));
      lastQuadCx = qx;
      lastQuadCy = qy;
      curX = x;
      curY = y;
      lastCmd = upper;
      continue;
    }

    if (upper === 'A') {
      const rxP = parseNumber(d, pos);
      if (!rxP) break;
      const ryP = parseNumber(d, rxP.next);
      if (!ryP) break;
      const rotP = parseNumber(d, ryP.next);
      if (!rotP) break;
      const laP = parseFlag(d, rotP.next);
      if (!laP) break;
      const swP = parseFlag(d, laP.next);
      if (!swP) break;
      const xP = parseNumber(d, swP.next);
      if (!xP) break;
      const yP = parseNumber(d, xP.next);
      if (!yP) break;
      pos = yP.next;

      const x = isRel ? curX + xP.value : xP.value;
      const y = isRel ? curY + yP.value : yP.value;
      const arcs = arcToCubics(curX, curY, rxP.value, ryP.value, rotP.value, laP.value, swP.value, x, y);
      const sp = ensureSubPath();
      for (const seg of arcs) {
        sp.segments.push(seg);
      }
      curX = x;
      curY = y;
      lastCmd = upper;
      continue;
    }

    if (upper === 'Z') {
      if (current) {
        const active: RawSubPath = current;
        active.closed = true;
        if (active.segments.length > 0) {
          subpaths.push(active);
        }
        current = null;
      }
      curX = startX;
      curY = startY;
      lastCmd = upper;
      cmd = '';
      continue;
    }

    // Неизвестная команда — прерываем разбор, чтобы не зациклиться
    break;
  }

  if (current) {
    const sp = current as RawSubPath;
    if (sp.segments.length > 0) {
      subpaths.push(sp);
    }
  }
  return subpaths;
}

function ellipseToRawSubPath(cx: number, cy: number, rx: number, ry: number): RawSubPath {
  if (rx <= 0 || ry <= 0) {
    return { closed: true, segments: [] };
  }
  const ox = rx * KAPPA;
  const oy = ry * KAPPA;
  return {
    closed: true,
    segments: [
      { x0: cx, y0: cy - ry, cx1: cx + ox, cy1: cy - ry, cx2: cx + rx, cy2: cy - oy, x1: cx + rx, y1: cy },
      { x0: cx + rx, y0: cy, cx1: cx + rx, cy1: cy + oy, cx2: cx + ox, cy2: cy + ry, x1: cx, y1: cy + ry },
      { x0: cx, y0: cy + ry, cx1: cx - ox, cy1: cy + ry, cx2: cx - rx, cy2: cy + oy, x1: cx - rx, y1: cy },
      { x0: cx - rx, y0: cy, cx1: cx - rx, cy1: cy - oy, cx2: cx - ox, cy2: cy - ry, x1: cx, y1: cy - ry },
    ],
  };
}

function rectToRawSubPath(
  x: number,
  y: number,
  width: number,
  height: number,
  rawRx?: number,
  rawRy?: number
): RawSubPath {
  if (width <= 0 || height <= 0) {
    return { closed: true, segments: [] };
  }
  let rx = 0;
  let ry = 0;
  if (rawRx !== undefined && rawRy !== undefined) {
    rx = Math.max(0, rawRx);
    ry = Math.max(0, rawRy);
  } else if (rawRx !== undefined) {
    rx = Math.max(0, rawRx);
    ry = rx;
  } else if (rawRy !== undefined) {
    ry = Math.max(0, rawRy);
    rx = ry;
  }
  rx = Math.min(rx, width / 2);
  ry = Math.min(ry, height / 2);

  if (rx <= EPS || ry <= EPS) {
    return {
      closed: true,
      segments: [
        lineSeg(x, y, x + width, y),
        lineSeg(x + width, y, x + width, y + height),
        lineSeg(x + width, y + height, x, y + height),
        lineSeg(x, y + height, x, y),
      ],
    };
  }

  const ox = rx * KAPPA;
  const oy = ry * KAPPA;
  const right = x + width;
  const bottom = y + height;
  const segs: CubicSeg[] = [];

  // Верхняя грань + правый верхний угол
  if (width > 2 * rx + EPS) {
    segs.push(lineSeg(x + rx, y, right - rx, y));
  }
  segs.push({
    x0: right - rx,
    y0: y,
    cx1: right - rx + ox,
    cy1: y,
    cx2: right,
    cy2: y + ry - oy,
    x1: right,
    y1: y + ry,
  });

  // Правая грань + правый нижний угол
  if (height > 2 * ry + EPS) {
    segs.push(lineSeg(right, y + ry, right, bottom - ry));
  }
  segs.push({
    x0: right,
    y0: bottom - ry,
    cx1: right,
    cy1: bottom - ry + oy,
    cx2: right - rx + ox,
    cy2: bottom,
    x1: right - rx,
    y1: bottom,
  });

  // Нижняя грань + левый нижний угол
  if (width > 2 * rx + EPS) {
    segs.push(lineSeg(right - rx, bottom, x + rx, bottom));
  }
  segs.push({
    x0: x + rx,
    y0: bottom,
    cx1: x + rx - ox,
    cy1: bottom,
    cx2: x,
    cy2: bottom - ry + oy,
    x1: x,
    y1: bottom - ry,
  });

  // Левая грань + левый верхний угол
  if (height > 2 * ry + EPS) {
    segs.push(lineSeg(x, bottom - ry, x, y + ry));
  }
  segs.push({
    x0: x,
    y0: y + ry,
    cx1: x,
    cy1: y + ry - oy,
    cx2: x + rx - ox,
    cy2: y,
    x1: x + rx,
    y1: y,
  });

  return { closed: true, segments: segs };
}

function polyToRawSubPath(pointsStr: string, closed: boolean): RawSubPath {
  const nums = parseNumberList(pointsStr);
  const segs: CubicSeg[] = [];
  const count = Math.floor(nums.length / 2);
  if (count < 2) {
    return { closed, segments: [] };
  }
  for (let i = 0; i < count - 1; i += 1) {
    segs.push(lineSeg(nums[i * 2], nums[i * 2 + 1], nums[(i + 1) * 2], nums[(i + 1) * 2 + 1]));
  }
  if (closed && !isClose(nums[(count - 1) * 2], nums[(count - 1) * 2 + 1], nums[0], nums[1], 1e-5)) {
    segs.push(lineSeg(nums[(count - 1) * 2], nums[(count - 1) * 2 + 1], nums[0], nums[1]));
  }
  return { closed, segments: segs };
}

export function primitiveToRawSubPaths(prim: CatalogPrimitive): RawSubPath[] {
  switch (prim.tag) {
    case 'path':
      return parseSvgPathDToRaw(prim.d);
    case 'circle':
      return [ellipseToRawSubPath(prim.cx, prim.cy, prim.r, prim.r)];
    case 'ellipse':
      return [ellipseToRawSubPath(prim.cx, prim.cy, prim.rx, prim.ry)];
    case 'rect':
      return [rectToRawSubPath(prim.x, prim.y, prim.width, prim.height, prim.rx, prim.ry)];
    case 'line':
      return [{ closed: false, segments: [lineSeg(prim.x1, prim.y1, prim.x2, prim.y2)] }];
    case 'polyline':
      return [polyToRawSubPath(prim.points, false)];
    case 'polygon':
      return [polyToRawSubPath(prim.points, true)];
  }
}

function cubicsToRawSubPaths(cubics: ReadonlyArray<CatalogCubicSubPath>): RawSubPath[] {
  return cubics.map((sp) => ({
    closed: sp.closed,
    segments: sp.segments.map((s) => ({
      x0: s[0],
      y0: s[1],
      cx1: s[2],
      cy1: s[3],
      cx2: s[4],
      cy2: s[5],
      x1: s[6],
      y1: s[7],
    })),
  }));
}

/**
 * Извлекает все сырые подконтуры из записи каталога.
 */
function entryToRawSubPaths(entry: CatalogEntry): RawSubPath[] {
  const raw: RawSubPath[] = [];
  if (entry.primitives) {
    for (const prim of entry.primitives) {
      for (const sp of primitiveToRawSubPaths(prim)) {
        if (sp.segments.length > 0) {
          raw.push(sp);
        }
      }
    }
  }
  if (entry.cubics) {
    for (const sp of cubicsToRawSubPaths(entry.cubics)) {
      if (sp.segments.length > 0) {
        raw.push(sp);
      }
    }
  }
  return raw;
}

/**
 * Переводит последовательность кубических кривых Безье (P0, P1, P2, P3)
 * в SubPath формата Locus без дублирования замыкающей точки.
 */
export function rawSubPathToLocus(raw: RawSubPath): SubPath | null {
  const segs = raw.segments;
  if (segs.length === 0) return null;

  const anchors: AnchorPoint[] = [];
  const first = segs[0];
  anchors.push({
    x: first.x0,
    y: first.y0,
    handleIn: { x: 0, y: 0 },
    handleOut: { x: first.cx1 - first.x0, y: first.cy1 - first.y0 },
    smooth: false,
  });

  for (let i = 0; i < segs.length; i += 1) {
    const seg = segs[i];
    const nextSeg = i + 1 < segs.length ? segs[i + 1] : null;
    const isLast = nextSeg === null;

    if (isLast && raw.closed && isClose(seg.x1, seg.y1, first.x0, first.y0, 1e-4)) {
      anchors[0].handleIn = {
        x: seg.cx2 - seg.x1,
        y: seg.cy2 - seg.y1,
      };
      break;
    }

    const handleIn: Point2D = { x: seg.cx2 - seg.x1, y: seg.cy2 - seg.y1 };
    const handleOut: Point2D = nextSeg
      ? { x: nextSeg.cx1 - seg.x1, y: nextSeg.cy1 - seg.y1 }
      : { x: 0, y: 0 };

    anchors.push({
      x: seg.x1,
      y: seg.y1,
      handleIn,
      handleOut,
      smooth: false,
    });
  }

  for (const anchor of anchors) {
    anchor.smooth = isSmoothPair(anchor.handleIn, anchor.handleOut);
  }

  return {
    closed: raw.closed,
    anchors,
  };
}

function transformSubPaths(
  subpaths: SubPath[],
  scale: number,
  originX: number,
  originY: number,
  centerX: number,
  centerY: number
): SubPath[] {
  return subpaths.map((sp) => ({
    closed: sp.closed,
    anchors: sp.anchors.map((a) => ({
      x: centerX + scale * (a.x - originX),
      y: centerY + scale * (a.y - originY),
      handleIn: { x: a.handleIn.x * scale, y: a.handleIn.y * scale },
      handleOut: { x: a.handleOut.x * scale, y: a.handleOut.y * scale },
      smooth: a.smooth,
    })),
  }));
}

export interface BuildCatalogLayerOptions {
  size: number;
  color: string;
  centerX: number;
  centerY: number;
  idPrefix?: string;
  /**
   * 'viewBox': сохраняет авторские поля внутри viewBox (для иконок Lucide / Heroicons).
   * 'bounds': масштабирует по реальному bbox контура (для фигур Material 3 Expressive).
   */
  fit?: 'viewBox' | 'bounds';
}

/**
 * Вычисляет коэффициент масштабирования xMidYMid meet для произвольного viewBox
 * (включая неквадратный и с отрицательными minX/minY).
 */
export function computeViewBoxFitScale(
  vb: CatalogViewBox,
  targetW: number,
  targetH: number
): number {
  const safeW = vb.width > EPS ? vb.width : 1;
  const safeH = vb.height > EPS ? vb.height : 1;
  return Math.min(targetW / safeW, targetH / safeH);
}

/**
 * Собирает один редактируемый PathLayer из записи каталога без DOMParser и Paper.js.
 * Сохраняет индивидуальный флаг `closed` каждого подконтура, `fillRule` и точную толщину обводки.
 */
export function buildCatalogLayer(
  entry: CatalogEntry,
  options: BuildCatalogLayerOptions
): PathLayer {
  const rawSubPaths = entryToRawSubPaths(entry);
  const baseSubPaths: SubPath[] = [];
  for (const raw of rawSubPaths) {
    const converted = rawSubPathToLocus(raw);
    if (converted && converted.anchors.length > 0) {
      baseSubPaths.push(converted);
    }
  }

  const fit = options.fit ?? (entry.pack === 'material-expressive' ? 'bounds' : 'viewBox');
  const vb = entry.viewBox;

  let scale: number;
  let originX: number;
  let originY: number;

  if (fit === 'bounds' && baseSubPaths.length > 0) {
    const bbox = computeSubPathsBBox(baseSubPaths);
    const maxDim = Math.max(bbox.width, bbox.height, EPS);
    scale = options.size / maxDim;
    originX = bbox.x + bbox.width / 2;
    originY = bbox.y + bbox.height / 2;
  } else {
    scale = computeViewBoxFitScale(vb, options.size, options.size);
    originX = vb.minX + vb.width / 2;
    originY = vb.minY + vb.height / 2;
  }

  const scaled = transformSubPaths(
    baseSubPaths,
    scale,
    originX,
    originY,
    0,
    0
  );

  // Центрируем один раз для всего объединённого массива подконтуров
  const { subpaths, offset } = centerSubPathsAtOrigin(scaled);

  const hasEvenOdd =
    entry.primitives?.some((p) => p.tag === 'path' && p.fillRule === 'evenodd') ?? false;
  const fillRule: 'nonzero' | 'evenodd' = hasEvenOdd ? 'evenodd' : 'nonzero';

  const isStroke = entry.style === 'stroke';
  const baseStrokeWidth = entry.strokeWidth ?? 2;
  const scaledStrokeWidth = baseStrokeWidth * scale;

  const prefix = options.idPrefix ?? (entry.pack === 'material-expressive' ? 'shape' : 'icon');

  return {
    id: createLayerId(prefix),
    name: entry.ru,
    type: 'path',
    visible: true,
    locked: false,
    x: options.centerX + offset.x,
    y: options.centerY + offset.y,
    rotation: 0,
    scaleX: 1,
    scaleY: 1,
    opacity: 1,
    subpaths,
    fillRule,
    fill: isStroke ? null : options.color,
    stroke: isStroke
      ? {
          color: options.color,
          width: scaledStrokeWidth,
          lineCap: 'round',
          lineJoin: 'round',
        }
      : null,
  };
}

export function fmtNum(n: number): string {
  const r = Math.round(n * 10000) / 10000;
  return Object.is(r, -0) ? '0' : String(r);
}

/**
 * Сериализует геометрию записи каталога в единую строку SVG path `d`
 * (для безопасного превью через `Path2D` или отладки).
 */
export function catalogEntryToSvgPathD(entry: CatalogEntry): string {
  const raw = entryToRawSubPaths(entry);
  const parts: string[] = [];
  for (const sp of raw) {
    if (sp.segments.length === 0) continue;
    const first = sp.segments[0];
    parts.push(`M${fmtNum(first.x0)} ${fmtNum(first.y0)}`);
    for (const seg of sp.segments) {
      const isLine =
        isClose(seg.cx1, seg.cy1, seg.x0, seg.y0, 1e-6) &&
        isClose(seg.cx2, seg.cy2, seg.x1, seg.y1, 1e-6);
      if (isLine) {
        parts.push(`L${fmtNum(seg.x1)} ${fmtNum(seg.y1)}`);
      } else {
        parts.push(
          `C${fmtNum(seg.cx1)} ${fmtNum(seg.cy1)} ${fmtNum(seg.cx2)} ${fmtNum(seg.cy2)} ${fmtNum(seg.x1)} ${fmtNum(seg.y1)}`
        );
      }
    }
    if (sp.closed) {
      parts.push('Z');
    }
  }
  return parts.join('');
}

function roundTo8(n: number): number {
  return Math.round(n / 8) * 8;
}

/**
 * Вычисляет размер по умолчанию при вставке из каталога в зависимости от артборда.
 */
export function computeDefaultInsertSize(
  tab: CatalogTab,
  artboard: { width: number; height: number } | undefined
): number {
  if (!artboard || !Number.isFinite(artboard.width) || !Number.isFinite(artboard.height)) {
    return tab === 'icons' ? 64 : 256;
  }
  const minSide = Math.min(Math.abs(artboard.width), Math.abs(artboard.height));
  if (minSide <= 0) {
    return tab === 'icons' ? 64 : 256;
  }
  if (tab === 'icons') {
    return Math.max(48, roundTo8(minSide / 12));
  }
  return Math.max(96, roundTo8(minSide / 3));
}

export function parseColorRgb(color: string): [number, number, number] | null {
  const s = color.trim().toLowerCase();
  if (s === 'transparent' || s === 'none') return null;

  const hex3 = /^#([0-9a-f]{3})$/.exec(s);
  if (hex3) {
    const h = hex3[1];
    return [
      parseInt(h[0] + h[0], 16),
      parseInt(h[1] + h[1], 16),
      parseInt(h[2] + h[2], 16),
    ];
  }
  const hex6 = /^#([0-9a-f]{6})(?:[0-9a-f]{2})?$/.exec(s);
  if (hex6) {
    const h = hex6[1];
    return [
      parseInt(h.slice(0, 2), 16),
      parseInt(h.slice(2, 4), 16),
      parseInt(h.slice(4, 6), 16),
    ];
  }
  const rgb = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)/.exec(s);
  if (rgb) {
    return [
      Math.max(0, Math.min(255, Number(rgb[1]))),
      Math.max(0, Math.min(255, Number(rgb[2]))),
      Math.max(0, Math.min(255, Number(rgb[3]))),
    ];
  }
  return null;
}

export function relativeLuminance([r, g, b]: [number, number, number]): number {
  const channel = (v: number): number => {
    const n = v / 255;
    return n <= 0.03928 ? n / 12.92 : Math.pow((n + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

function contrastRatio(lumA: number, lumB: number): number {
  const lighter = Math.max(lumA, lumB);
  const darker = Math.min(lumA, lumB);
  return (lighter + 0.05) / (darker + 0.05);
}

/**
 * Подбирает контрастный цвет вставки относительно фона артборда.
 */
export function computeDefaultInsertColor(
  preferredFill: string | null | undefined,
  artboardBg: string | null | undefined
): string {
  const bgRgb = artboardBg ? parseColorRgb(artboardBg) : null;
  const bgLum = bgRgb ? relativeLuminance(bgRgb) : 1; // по умолчанию считаем светлый фон

  if (preferredFill) {
    const prefRgb = parseColorRgb(preferredFill);
    if (prefRgb) {
      const prefLum = relativeLuminance(prefRgb);
      if (contrastRatio(prefLum, bgLum) >= 3) {
        return preferredFill;
      }
    }
  }

  const whiteContrast = contrastRatio(1, bgLum);
  const darkContrast = contrastRatio(relativeLuminance([0x1c, 0x1b, 0x1a]), bgLum);
  return whiteContrast > darkContrast ? '#ffffff' : '#1c1b1a';
}

/**
 * Вычисляет центр вставки: центр текущего вьюпорта, если он попадает в артборд,
 * иначе центр артборда, со ступенчатым сдвигом для повторных вставок.
 */
export function computeCatalogInsertCenter(
  artboard: { x: number; y: number; width: number; height: number } | undefined,
  viewportCenter: Point2D | null | undefined,
  repeatIndex = 0
): Point2D {
  const shift = repeatIndex * 16;
  if (!artboard) {
    const base =
      viewportCenter && Number.isFinite(viewportCenter.x) && Number.isFinite(viewportCenter.y)
        ? viewportCenter
        : { x: 0, y: 0 };
    return { x: base.x + shift, y: base.y + shift };
  }

  const inside =
    viewportCenter !== null &&
    viewportCenter !== undefined &&
    Number.isFinite(viewportCenter.x) &&
    Number.isFinite(viewportCenter.y) &&
    viewportCenter.x >= artboard.x &&
    viewportCenter.x <= artboard.x + artboard.width &&
    viewportCenter.y >= artboard.y &&
    viewportCenter.y <= artboard.y + artboard.height;

  const baseX = inside ? viewportCenter.x : artboard.x + artboard.width / 2;
  const baseY = inside ? viewportCenter.y : artboard.y + artboard.height / 2;
  return { x: baseX + shift, y: baseY + shift };
}
