import { createLayerId } from '../../core/commands/helpers';
import { centerSubPathsAtOrigin, computeSubPathsBBox } from '../../core/math';
import type { GroupLayer, PathLayer, SubPath } from '../../core/types';
import {
  computeViewBoxFitScale,
  fmtNum,
  isClose,
  parseColorRgb,
  primitiveToRawSubPaths,
  rawSubPathToLocus,
  relativeLuminance,
  type RawSubPath,
} from './geometry';
import type { CatalogPrimitive, CatalogViewBox } from './types';

export const SAFE_SVG_LIMITS = {
  maxBytes: 256 * 1024,
  maxElements: 512,
  maxDepth: 16,
  maxAnchors: 4096,
  maxCoordAbs: 1e6,
} as const;

export type SvgTone = 'mono' | 'light' | 'dark' | 'mixed';

export interface SafeSvgShape {
  /** Сериализованный SVG path `d` с уже применёнными transform-матрицами */
  d: string;
  fill: string | null; // hex/rgb/'currentColor' или null
  fillRule: 'nonzero' | 'evenodd';
  fillOpacity: number;
  stroke: string | null; // hex/rgb/'currentColor' или null
  strokeWidth: number;
  strokeLineCap: 'butt' | 'round' | 'square';
  strokeLineJoin: 'miter' | 'round' | 'bevel';
  strokeOpacity: number;
  opacity: number;
}

export interface SafeSvgIconData {
  viewBox: CatalogViewBox;
  shapes: SafeSvgShape[];
  isMonochrome: boolean;
  tone: SvgTone;
  anchorCount: number;
}

type Matrix2D = [number, number, number, number, number, number]; // [a, b, c, d, e, f]

const IDENTITY: Matrix2D = [1, 0, 0, 1, 0, 0];

const ALLOWED_TAGS = new Set([
  'svg',
  'g',
  'path',
  'circle',
  'ellipse',
  'rect',
  'line',
  'polyline',
  'polygon',
]);

const SKIPPED_META_TAGS = new Set(['title', 'desc', 'metadata']);

const FORBIDDEN_TAGS = new Set([
  'script',
  'foreignobject',
  'image',
  'use',
  'style',
  'filter',
  'feimage',
  'pattern',
  'mask',
  'marker',
  'clippath',
  'animate',
  'animatetransform',
  'animatemotion',
  'set',
  'a',
]);

const NAMED_COLORS: Record<string, string> = {
  black: '#000000',
  white: '#ffffff',
  red: '#ff0000',
  green: '#008000',
  blue: '#0000ff',
  yellow: '#ffff00',
  cyan: '#00ffff',
  magenta: '#ff00ff',
  gray: '#808080',
  grey: '#808080',
  silver: '#c0c0c0',
  maroon: '#800000',
  purple: '#800080',
  teal: '#008080',
  navy: '#000080',
  orange: '#ffa500',
  pink: '#ffc0cb',
  brown: '#a52a2a',
  gold: '#ffd700',
  indigo: '#4b0082',
  violet: '#ee82ee',
  coral: '#ff7f50',
  salmon: '#fa8072',
  crimson: '#dc143c',
  khaki: '#f0e68c',
  lime: '#00ff00',
  olive: '#808000',
  skyblue: '#87ceeb',
  dodgerblue: '#1e90ff',
  steelblue: '#4682b4',
  slategray: '#708090',
  darkgray: '#a9a9a9',
  lightgray: '#d3d3d3',
};

function mulMatrix(m1: Matrix2D, m2: Matrix2D): Matrix2D {
  return [
    m1[0] * m2[0] + m1[2] * m2[1],
    m1[1] * m2[0] + m1[3] * m2[1],
    m1[0] * m2[2] + m1[2] * m2[3],
    m1[1] * m2[2] + m1[3] * m2[3],
    m1[0] * m2[4] + m1[2] * m2[5] + m1[4],
    m1[1] * m2[4] + m1[3] * m2[5] + m1[5],
  ];
}

function applyMatPt(m: Matrix2D, x: number, y: number): [number, number] {
  return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
}

function parseTransformAttr(raw: string | undefined): Matrix2D {
  if (!raw) return IDENTITY;
  let m: Matrix2D = IDENTITY;
  const re = /(matrix|translate|scale|rotate|skewX|skewY)\s*\(([^)]*)\)/gi;
  let match: RegExpExecArray | null;
  while ((match = re.exec(raw)) !== null) {
    const fn = match[1].toLowerCase();
    const nums = (match[2].match(/[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi) ?? []).map(Number);
    if (nums.some((n) => !Number.isFinite(n))) {
      throw new Error('Некорректный transform в SVG');
    }
    let next: Matrix2D = IDENTITY;
    if (fn === 'matrix' && nums.length >= 6) {
      next = [nums[0], nums[1], nums[2], nums[3], nums[4], nums[5]];
    } else if (fn === 'translate' && nums.length >= 1) {
      next = [1, 0, 0, 1, nums[0], nums[1] ?? 0];
    } else if (fn === 'scale' && nums.length >= 1) {
      const sx = nums[0];
      const sy = nums[1] ?? sx;
      next = [sx, 0, 0, sy, 0, 0];
    } else if (fn === 'rotate' && nums.length >= 1) {
      const rad = (nums[0] * Math.PI) / 180;
      const cos = Math.cos(rad);
      const sin = Math.sin(rad);
      if (nums.length >= 3) {
        const cx = nums[1];
        const cy = nums[2];
        next = mulMatrix(
          mulMatrix([1, 0, 0, 1, cx, cy], [cos, sin, -sin, cos, 0, 0]),
          [1, 0, 0, 1, -cx, -cy]
        );
      } else {
        next = [cos, sin, -sin, cos, 0, 0];
      }
    } else if (fn === 'skewx' && nums.length >= 1) {
      next = [1, 0, Math.tan((nums[0] * Math.PI) / 180), 1, 0, 0];
    } else if (fn === 'skewy' && nums.length >= 1) {
      next = [1, Math.tan((nums[0] * Math.PI) / 180), 0, 1, 0, 0];
    }
    m = mulMatrix(m, next);
  }
  return m;
}

function isValidStrokeTransform(m: Matrix2D): boolean {
  const lenX = Math.hypot(m[0], m[1]);
  const lenY = Math.hypot(m[2], m[3]);
  if (lenX < 1e-6 || lenY < 1e-6) return true;
  const dot = Math.abs((m[0] * m[2] + m[1] * m[3]) / (lenX * lenY));
  const ratio = Math.max(lenX / lenY, lenY / lenX);
  // Разрешаем повороты, отражения (scale(-1,1)) и равномерный масштаб; отклоняем сильный сдвиг/растяжение
  return dot <= 0.05 && ratio <= 1.05;
}

function applyAlphaToColor(color: string | null, alpha: number): string | null {
  if (!color) return null;
  if (alpha >= 0.999) return color;
  if (color === 'currentColor') return color;
  const rgb = parseColorRgb(color);
  if (!rgb) return color;
  const a = Math.max(0, Math.min(1, Math.round(alpha * 1000) / 1000));
  return `rgba(${Math.round(rgb[0])}, ${Math.round(rgb[1])}, ${Math.round(rgb[2])}, ${a})`;
}

function normalizePaint(raw: string | undefined): string | null | undefined {
  if (raw === undefined) return undefined;
  const s = raw.trim().toLowerCase();
  if (!s || s === 'inherit') return undefined;
  if (s === 'none' || s === 'transparent') return null;
  if (s === 'currentcolor') return 'currentColor';
  if (/url\s*\(/i.test(s)) {
    throw new Error('Градиенты/ссылки url(...) пока не поддерживаются в профиле каталога');
  }
  if (/^#[0-9a-f]{3}$/i.test(s)) {
    return `#${s[1]}${s[1]}${s[2]}${s[2]}${s[3]}${s[3]}`;
  }
  if (/^#[0-9a-f]{6}([0-9a-f]{2})?$/i.test(s)) {
    return s.slice(0, 7);
  }
  if (/^rgba?\(/i.test(s)) {
    const rgb = parseColorRgb(s);
    if (!rgb) return undefined;
    const hex = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
    return `#${hex(rgb[0])}${hex(rgb[1])}${hex(rgb[2])}`;
  }
  if (s in NAMED_COLORS) {
    return NAMED_COLORS[s];
  }
  return undefined;
}

function parseFiniteNum(raw: string | undefined, fallback = 0): number {
  if (raw === undefined) return fallback;
  const clean = raw.trim().replace(/px$/i, '');
  if (!clean) return fallback;
  if (/%$/.test(clean)) return fallback;
  const n = Number(clean);
  if (!Number.isFinite(n) || Math.abs(n) > SAFE_SVG_LIMITS.maxCoordAbs) {
    throw new Error('Координаты SVG выходят за допустимый предел');
  }
  return n;
}

function parseUnitOpacity(raw: string | undefined): number | undefined {
  if (raw === undefined) return undefined;
  const n = Number(raw.trim());
  if (!Number.isFinite(n)) return undefined;
  return Math.max(0, Math.min(1, n));
}

function decodeXmlEntities(s: string): string {
  return s
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

function parseInlineStyle(raw: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!raw) return out;
  for (const part of raw.split(';')) {
    const colon = part.indexOf(':');
    if (colon <= 0) continue;
    const key = part.slice(0, colon).trim().toLowerCase();
    const val = part.slice(colon + 1).trim();
    if (!key || !val) continue;
    if (/url\s*\(/i.test(val)) {
      throw new Error('Небезопасный url(...) в style SVG');
    }
    out[key] = val;
  }
  return out;
}

interface InheritedStyle {
  fill: string | null;
  fillRule: 'nonzero' | 'evenodd';
  fillOpacity: number;
  stroke: string | null;
  strokeWidth: number;
  strokeLineCap: 'butt' | 'round' | 'square';
  strokeLineJoin: 'miter' | 'round' | 'bevel';
  strokeOpacity: number;
  opacity: number;
  matrix: Matrix2D;
}

function matrixStrokeScale(m: Matrix2D): number {
  const det = Math.abs(m[0] * m[3] - m[1] * m[2]);
  return det > 1e-12 ? Math.sqrt(det) : 1;
}

function assertTransformedCoord(v: number): void {
  if (!Number.isFinite(v) || Math.abs(v) > SAFE_SVG_LIMITS.maxCoordAbs) {
    throw new Error('Координаты SVG после трансформации выходят за допустимый предел');
  }
}

function rawSubPathsToD(raw: RawSubPath[], matrix: Matrix2D): { d: string; anchors: number } {
  const parts: string[] = [];
  let anchors = 0;
  for (const sp of raw) {
    if (sp.segments.length === 0) continue;
    const [sx, sy] = applyMatPt(matrix, sp.segments[0].x0, sp.segments[0].y0);
    assertTransformedCoord(sx);
    assertTransformedCoord(sy);
    parts.push(`M${fmtNum(sx)} ${fmtNum(sy)}`);
    anchors += 1;
    for (const seg of sp.segments) {
      const [x0, y0] = applyMatPt(matrix, seg.x0, seg.y0);
      const [cx1, cy1] = applyMatPt(matrix, seg.cx1, seg.cy1);
      const [cx2, cy2] = applyMatPt(matrix, seg.cx2, seg.cy2);
      const [x1, y1] = applyMatPt(matrix, seg.x1, seg.y1);
      assertTransformedCoord(x0);
      assertTransformedCoord(y0);
      assertTransformedCoord(cx1);
      assertTransformedCoord(cy1);
      assertTransformedCoord(cx2);
      assertTransformedCoord(cy2);
      assertTransformedCoord(x1);
      assertTransformedCoord(y1);
      const isLine = isClose(cx1, cy1, x0, y0, 1e-5) && isClose(cx2, cy2, x1, y1, 1e-5);
      if (isLine) {
        parts.push(`L${fmtNum(x1)} ${fmtNum(y1)}`);
      } else {
        parts.push(`C${fmtNum(cx1)} ${fmtNum(cy1)} ${fmtNum(cx2)} ${fmtNum(cy2)} ${fmtNum(x1)} ${fmtNum(y1)}`);
      }
      anchors += 1;
    }
    if (sp.closed) {
      parts.push('Z');
    }
  }
  return { d: parts.join(''), anchors };
}

function elementAttrsToPrimitive(
  tag: string,
  attrs: Map<string, string>
): CatalogPrimitive | null {
  switch (tag) {
    case 'path': {
      const d = attrs.get('d');
      if (!d || !d.trim()) return null;
      const fr = (attrs.get('fill-rule') ?? '').trim().toLowerCase();
      return {
        tag: 'path',
        d,
        fillRule: fr === 'evenodd' ? 'evenodd' : fr === 'nonzero' ? 'nonzero' : undefined,
      };
    }
    case 'circle': {
      const r = parseFiniteNum(attrs.get('r'), 0);
      if (r <= 0) return null;
      return {
        tag: 'circle',
        cx: parseFiniteNum(attrs.get('cx'), 0),
        cy: parseFiniteNum(attrs.get('cy'), 0),
        r,
      };
    }
    case 'ellipse': {
      const rx = parseFiniteNum(attrs.get('rx'), 0);
      const ry = parseFiniteNum(attrs.get('ry'), 0);
      if (rx <= 0 || ry <= 0) return null;
      return {
        tag: 'ellipse',
        cx: parseFiniteNum(attrs.get('cx'), 0),
        cy: parseFiniteNum(attrs.get('cy'), 0),
        rx,
        ry,
      };
    }
    case 'rect': {
      const width = parseFiniteNum(attrs.get('width'), 0);
      const height = parseFiniteNum(attrs.get('height'), 0);
      if (width <= 0 || height <= 0) return null;
      return {
        tag: 'rect',
        x: parseFiniteNum(attrs.get('x'), 0),
        y: parseFiniteNum(attrs.get('y'), 0),
        width,
        height,
        rx: attrs.has('rx') ? parseFiniteNum(attrs.get('rx'), 0) : undefined,
        ry: attrs.has('ry') ? parseFiniteNum(attrs.get('ry'), 0) : undefined,
      };
    }
    case 'line':
      return {
        tag: 'line',
        x1: parseFiniteNum(attrs.get('x1'), 0),
        y1: parseFiniteNum(attrs.get('y1'), 0),
        x2: parseFiniteNum(attrs.get('x2'), 0),
        y2: parseFiniteNum(attrs.get('y2'), 0),
      };
    case 'polyline': {
      const pts = attrs.get('points');
      return pts ? { tag: 'polyline', points: pts } : null;
    }
    case 'polygon': {
      const pts = attrs.get('points');
      return pts ? { tag: 'polygon', points: pts } : null;
    }
    default:
      return null;
  }
}

function isWsChar(ch: number): boolean {
  return ch === 32 || ch === 9 || ch === 10 || ch === 13;
}

function isNameChar(ch: number): boolean {
  return (
    (ch >= 65 && ch <= 90) || // A-Z
    (ch >= 97 && ch <= 122) || // a-z
    (ch >= 48 && ch <= 57) || // 0-9
    ch === 95 || // _
    ch === 45 || // -
    ch === 58 || // :
    ch === 46 // .
  );
}

/**
 * Линейный (O(n), без ReDoS) сканер атрибутов XML-тега.
 */
function parseAttributes(attrStr: string): Map<string, string> {
  const attrs = new Map<string, string>();
  const len = attrStr.length;
  let i = 0;

  while (i < len) {
    while (i < len && isWsChar(attrStr.charCodeAt(i))) i += 1;
    if (i >= len) break;

    const nameStart = i;
    while (i < len && isNameChar(attrStr.charCodeAt(i))) i += 1;
    if (i === nameStart) {
      throw new Error('Некорректный синтаксис атрибутов SVG');
    }
    const key = attrStr.slice(nameStart, i).toLowerCase();

    while (i < len && isWsChar(attrStr.charCodeAt(i))) i += 1;
    if (i >= len || attrStr.charCodeAt(i) !== 61 /* = */) {
      throw new Error('Некорректное значение атрибута SVG');
    }
    i += 1;
    while (i < len && isWsChar(attrStr.charCodeAt(i))) i += 1;
    if (i >= len) {
      throw new Error('Незакрытый атрибут SVG');
    }

    const quote = attrStr.charCodeAt(i);
    if (quote !== 34 /* " */ && quote !== 39 /* ' */) {
      throw new Error('Значения атрибутов SVG должны быть в кавычках');
    }
    i += 1;
    const valStart = i;
    while (i < len && attrStr.charCodeAt(i) !== quote) i += 1;
    if (i >= len) {
      throw new Error('Незакрытая кавычка в атрибуте SVG');
    }
    const rawVal = attrStr.slice(valStart, i);
    i += 1;

    if (key.startsWith('on')) {
      throw new Error('SVG содержит обработчик событий (on*)');
    }
    if (key === 'xml:base' || key.startsWith('data-paper-')) {
      throw new Error(`Недопустимый атрибут SVG: ${key}`);
    }
    if (key === 'href' || key === 'xlink:href') {
      throw new Error('Внешние ссылки в SVG не разрешены');
    }
    const val = decodeXmlEntities(rawVal);
    if (key === 'clip-path' || key === 'mask' || key === 'filter') {
      if (val && val.toLowerCase() !== 'none') {
        throw new Error(`Атрибут ${key} не поддерживается в профиле каталога`);
      }
    }
    attrs.set(key, val);
  }
  return attrs;
}

interface ScannedTag {
  isClosing: boolean;
  rawTag: string;
  attrStr: string;
  isSelfClosing: boolean;
}

/**
 * Линейный (O(n), без ReDoS) сканер XML-тегов с точным определением самозакрытия `/>`.
 */
function scanXmlTags(src: string): ScannedTag[] {
  const tags: ScannedTag[] = [];
  const len = src.length;
  let i = 0;

  while (i < len) {
    const lt = src.indexOf('<', i);
    if (lt === -1) break;
    i = lt + 1;
    if (i >= len) throw new Error('Незакрытый тег в SVG');

    while (i < len && isWsChar(src.charCodeAt(i))) i += 1;
    let isClosing = false;
    if (i < len && src.charCodeAt(i) === 47 /* / */) {
      isClosing = true;
      i += 1;
      while (i < len && isWsChar(src.charCodeAt(i))) i += 1;
    }

    const nameStart = i;
    while (i < len && isNameChar(src.charCodeAt(i))) i += 1;
    if (i === nameStart) {
      throw new Error('Некорректное имя тега в SVG');
    }
    const rawTag = src.slice(nameStart, i);

    const attrStart = i;
    let inQuote = 0;
    let gt = -1;
    while (i < len) {
      const code = src.charCodeAt(i);
      if (inQuote !== 0) {
        if (code === inQuote) inQuote = 0;
      } else if (code === 34 /* " */ || code === 39 /* ' */) {
        inQuote = code;
      } else if (code === 62 /* > */) {
        gt = i;
        break;
      }
      i += 1;
    }
    if (gt === -1) {
      throw new Error('Незакрытый тег в SVG');
    }

    let attrEnd = gt;
    while (attrEnd > attrStart && isWsChar(src.charCodeAt(attrEnd - 1))) {
      attrEnd -= 1;
    }
    let isSelfClosing = false;
    if (!isClosing && attrEnd > attrStart && src.charCodeAt(attrEnd - 1) === 47 /* / */) {
      isSelfClosing = true;
      attrEnd -= 1;
    }

    tags.push({
      isClosing,
      rawTag,
      attrStr: src.slice(attrStart, attrEnd),
      isSelfClosing,
    });
    i = gt + 1;
  }

  return tags;
}

function parseViewBoxFromSvg(attrs: Map<string, string>): CatalogViewBox {
  const vbRaw = attrs.get('viewbox');
  if (vbRaw) {
    const nums = (vbRaw.match(/[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi) ?? []).map(Number);
    if (nums.length >= 4 && nums.every(Number.isFinite) && nums[2] > 0 && nums[3] > 0) {
      return { minX: nums[0], minY: nums[1], width: nums[2], height: nums[3] };
    }
  }
  const w = parseFiniteNum(attrs.get('width'), 24);
  const h = parseFiniteNum(attrs.get('height'), 24);
  return { minX: 0, minY: 0, width: w > 0 ? w : 24, height: h > 0 ? h : 24 };
}

export function detectSvgTone(shapes: ReadonlyArray<SafeSvgShape>): SvgTone {
  const colors = new Set<string>();
  for (const s of shapes) {
    if (s.fill) colors.add(s.fill);
    if (s.stroke) colors.add(s.stroke);
  }
  if (colors.size === 0) return 'mono';
  if (colors.size === 1 && colors.has('currentColor')) return 'mono';

  let lightCount = 0;
  let darkCount = 0;
  for (const c of colors) {
    if (c === 'currentColor') continue;
    const rgb = parseColorRgb(c);
    if (!rgb) continue;
    const lum = relativeLuminance(rgb);
    if (lum >= 0.55) lightCount += 1;
    else darkCount += 1;
  }
  if (lightCount > 0 && darkCount === 0) return 'light';
  if (darkCount > 0 && lightCount === 0) return 'dark';
  return 'mixed';
}

/**
 * Безопасный парсер SVG без DOMParser и Paper.js (общий для вкладки "Мои" и Iconify).
 * Проверяет белый список тегов, запрещает скрипты/внешние ресурсы/CSS/DOCTYPE и соблюдает лимиты.
 */
export function parseSafeSvgIcon(rawSvg: string): SafeSvgIconData {
  const cleaned = rawSvg.replace(/^\uFEFF/, '').trim();
  const byteLen = new TextEncoder().encode(cleaned).byteLength;
  if (byteLen === 0) {
    throw new Error('Пустой SVG-файл');
  }
  if (byteLen > SAFE_SVG_LIMITS.maxBytes) {
    throw new Error(`SVG превышает лимит ${Math.round(SAFE_SVG_LIMITS.maxBytes / 1024)} КБ`);
  }

  // Жёсткий отсев опасных XML-конструкций до разбора
  if (/<!\s*(DOCTYPE|ENTITY)\b/i.test(cleaned)) {
    throw new Error('SVG содержит DOCTYPE или ENTITY');
  }
  if (/<\?\s*xml-stylesheet\b/i.test(cleaned)) {
    throw new Error('SVG содержит внешнюю таблицу стилей');
  }

  // Убираем XML-заголовок и комментарии (без рекурсии)
  const src = cleaned
    .replace(/<\?xml[\s\S]*?\?>/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '');

  const stack: Array<{ tag: string; style: InheritedStyle; skip: boolean }> = [];
  const shapes: SafeSvgShape[] = [];
  let viewBox: CatalogViewBox | null = null;
  let elementCount = 0;
  let totalAnchors = 0;
  let sawRootSvg = false;

  const scannedTags = scanXmlTags(src);

  for (const token of scannedTags) {
    const isClosing = token.isClosing;
    const rawTag = token.rawTag.toLowerCase();
    const tag = rawTag.includes(':') ? rawTag.split(':').pop()! : rawTag;
    const attrStr = token.attrStr;
    const isSelfClosing = token.isSelfClosing;

    if (isClosing) {
      if (stack.length > 0 && stack[stack.length - 1].tag === tag) {
        stack.pop();
      }
      continue;
    }

    const parentSkip = stack.length > 0 && stack[stack.length - 1].skip;
    if (parentSkip || SKIPPED_META_TAGS.has(tag)) {
      if (!isSelfClosing) {
        stack.push({
          tag,
          style: stack[stack.length - 1]?.style ?? {
            fill: '#000000',
            fillRule: 'nonzero',
            fillOpacity: 1,
            stroke: null,
            strokeWidth: 1,
            strokeLineCap: 'butt',
            strokeLineJoin: 'miter',
            strokeOpacity: 1,
            opacity: 1,
            matrix: IDENTITY,
          },
          skip: true,
        });
      }
      continue;
    }

    if (FORBIDDEN_TAGS.has(tag)) {
      throw new Error(`Неподдерживаемый или небезопасный тег <${tag}>`);
    }
    if (!ALLOWED_TAGS.has(tag)) {
      throw new Error(`Неподдерживаемый тег <${tag}>`);
    }

    elementCount += 1;
    if (elementCount > SAFE_SVG_LIMITS.maxElements) {
      throw new Error(`Слишком много элементов в SVG (лимит ${SAFE_SVG_LIMITS.maxElements})`);
    }
    if (stack.length + 1 > SAFE_SVG_LIMITS.maxDepth) {
      throw new Error(`Слишком глубокая вложенность SVG (лимит ${SAFE_SVG_LIMITS.maxDepth})`);
    }

    const attrs = parseAttributes(attrStr);

    if (tag === 'svg') {
      if (sawRootSvg) {
        throw new Error('Вложенные теги <svg> не поддерживаются');
      }
      sawRootSvg = true;
      viewBox = parseViewBoxFromSvg(attrs);
    }

    const parentStyle: InheritedStyle = stack[stack.length - 1]?.style ?? {
      fill: '#000000',
      fillRule: 'nonzero',
      fillOpacity: 1,
      stroke: null,
      strokeWidth: 1,
      strokeLineCap: 'butt',
      strokeLineJoin: 'miter',
      strokeOpacity: 1,
      opacity: 1,
      matrix: IDENTITY,
    };

    const inlineStyle = parseInlineStyle(attrs.get('style'));
    const getProp = (k: string): string | undefined => inlineStyle[k] ?? attrs.get(k);

    const fillRaw = normalizePaint(getProp('fill'));
    const strokeRaw = normalizePaint(getProp('stroke'));
    const frRaw = getProp('fill-rule')?.toLowerCase();
    const lcRaw = getProp('stroke-linecap')?.toLowerCase();
    const ljRaw = getProp('stroke-linejoin')?.toLowerCase();
    const swRaw = getProp('stroke-width');
    const opRaw = parseUnitOpacity(getProp('opacity'));
    const fOpRaw = parseUnitOpacity(getProp('fill-opacity'));
    const sOpRaw = parseUnitOpacity(getProp('stroke-opacity'));
    const localMat = parseTransformAttr(attrs.get('transform'));

    const nextStyle: InheritedStyle = {
      fill: fillRaw !== undefined ? fillRaw : parentStyle.fill,
      fillRule:
        frRaw === 'evenodd'
          ? 'evenodd'
          : frRaw === 'nonzero'
            ? 'nonzero'
            : parentStyle.fillRule,
      fillOpacity: fOpRaw !== undefined ? fOpRaw : parentStyle.fillOpacity,
      stroke: strokeRaw !== undefined ? strokeRaw : parentStyle.stroke,
      strokeWidth: swRaw !== undefined ? Math.max(0, parseFiniteNum(swRaw, 1)) : parentStyle.strokeWidth,
      strokeLineCap:
        lcRaw === 'round' || lcRaw === 'square' || lcRaw === 'butt'
          ? lcRaw
          : parentStyle.strokeLineCap,
      strokeLineJoin:
        ljRaw === 'round' || ljRaw === 'bevel' || ljRaw === 'miter'
          ? ljRaw
          : parentStyle.strokeLineJoin,
      strokeOpacity: sOpRaw !== undefined ? sOpRaw : parentStyle.strokeOpacity,
      opacity: opRaw !== undefined ? parentStyle.opacity * opRaw : parentStyle.opacity,
      matrix: mulMatrix(parentStyle.matrix, localMat),
    };

    if (tag !== 'svg' && tag !== 'g') {
      const prim = elementAttrsToPrimitive(tag, attrs);
      if (prim) {
        const rawSubPaths = primitiveToRawSubPaths(prim);
        const { d, anchors } = rawSubPathsToD(rawSubPaths, nextStyle.matrix);
        totalAnchors += anchors;
        if (totalAnchors > SAFE_SVG_LIMITS.maxAnchors) {
          throw new Error(`Слишком много опорных точек в SVG (лимит ${SAFE_SVG_LIMITS.maxAnchors})`);
        }
        const effectiveFill = tag === 'line' || tag === 'polyline' ? null : nextStyle.fill;
        const effectiveStroke = nextStyle.stroke;
        if (d && (effectiveFill || (effectiveStroke && nextStyle.strokeWidth > 0))) {
          if (effectiveStroke && nextStyle.strokeWidth > 0 && !isValidStrokeTransform(nextStyle.matrix)) {
            throw new Error('Неравномерный масштаб или сдвиг обводки SVG не поддерживается');
          }
          shapes.push({
            d,
            fill: effectiveFill,
            fillRule: nextStyle.fillRule,
            fillOpacity: nextStyle.fillOpacity,
            stroke: effectiveStroke,
            strokeWidth: nextStyle.strokeWidth * matrixStrokeScale(nextStyle.matrix),
            strokeLineCap: nextStyle.strokeLineCap,
            strokeLineJoin: nextStyle.strokeLineJoin,
            strokeOpacity: nextStyle.strokeOpacity,
            opacity: nextStyle.opacity,
          });
        }
      }
    }

    if (!isSelfClosing) {
      stack.push({ tag, style: nextStyle, skip: false });
    }
  }

  if (!sawRootSvg || !viewBox) {
    throw new Error('Не найден корневой тег <svg>');
  }
  if (shapes.length === 0) {
    throw new Error('В SVG нет подходящих векторных фигур');
  }

  const tone = detectSvgTone(shapes);
  const allColors = new Set<string>();
  for (const s of shapes) {
    if (s.fill) allColors.add(s.fill);
    if (s.stroke) allColors.add(s.stroke);
  }
  const isMonochrome =
    allColors.size === 1 && (allColors.has('currentColor') || shapes.every((s) => !(s.fill && s.stroke)));

  return {
    viewBox,
    shapes,
    isMonochrome,
    tone,
    anchorCount: totalAnchors,
  };
}

function shapeToSubPaths(shape: SafeSvgShape): SubPath[] {
  const raw = primitiveToRawSubPaths({
    tag: 'path',
    d: shape.d,
    fillRule: shape.fillRule,
  });
  const out: SubPath[] = [];
  for (const r of raw) {
    const sp = rawSubPathToLocus(r);
    if (sp && sp.anchors.length > 0) out.push(sp);
  }
  return out;
}

function scaleSubPaths(
  subpaths: SubPath[],
  scale: number,
  originX: number,
  originY: number
): SubPath[] {
  return subpaths.map((sp) => ({
    closed: sp.closed,
    anchors: sp.anchors.map((a) => ({
      x: scale * (a.x - originX),
      y: scale * (a.y - originY),
      handleIn: { x: a.handleIn.x * scale, y: a.handleIn.y * scale },
      handleOut: { x: a.handleOut.x * scale, y: a.handleOut.y * scale },
      smooth: a.smooth,
    })),
  }));
}

function canMergeToSingleLayer(shapes: ReadonlyArray<SafeSvgShape>): boolean {
  if (shapes.length <= 1) return true;
  const first = shapes[0];
  return shapes.every(
    (s) =>
      s.fill === first.fill &&
      s.stroke === first.stroke &&
      Math.abs(s.strokeWidth - first.strokeWidth) < 1e-4 &&
      s.strokeLineCap === first.strokeLineCap &&
      s.strokeLineJoin === first.strokeLineJoin &&
      Math.abs(s.opacity - first.opacity) < 1e-4 &&
      Math.abs(s.fillOpacity - first.fillOpacity) < 1e-4 &&
      Math.abs(s.strokeOpacity - first.strokeOpacity) < 1e-4 &&
      s.fillRule === first.fillRule
  );
}

/**
 * Превращает разобранный SafeSvgIconData в один редактируемый PathLayer
 * (для одноцветных иконок) или GroupLayer (для многоцветных/смешанных).
 */
export function buildLayerFromSafeSvg(
  data: SafeSvgIconData,
  name: string,
  options: {
    size: number;
    color: string;
    centerX: number;
    centerY: number;
    fit?: 'viewBox' | 'bounds';
    idPrefix?: string;
  }
): PathLayer | GroupLayer {
  const fit = options.fit ?? 'viewBox';
  const vb = data.viewBox;
  const perShape = data.shapes.map((s) => ({
    shape: s,
    subpaths: shapeToSubPaths(s),
  })).filter((entry) => entry.subpaths.length > 0);

  if (perShape.length === 0) {
    throw new Error('Иконка не содержит геометрии');
  }

  let scale: number;
  let originX: number;
  let originY: number;
  if (fit === 'bounds') {
    const allSubs = perShape.flatMap((p) => p.subpaths);
    const bbox = computeSubPathsBBox(allSubs);
    const maxDim = Math.max(bbox.width, bbox.height, 1e-6);
    scale = options.size / maxDim;
    originX = bbox.x + bbox.width / 2;
    originY = bbox.y + bbox.height / 2;
  } else {
    scale = computeViewBoxFitScale(vb, options.size, options.size);
    originX = vb.minX + vb.width / 2;
    originY = vb.minY + vb.height / 2;
  }

  const resolveColor = (c: string | null): string | null => {
    if (!c) return null;
    return c === 'currentColor' ? options.color : c;
  };

  const prefix = options.idPrefix ?? 'icon';

  if (canMergeToSingleLayer(perShape.map((p) => p.shape))) {
    const first = perShape[0].shape;
    const mergedScaled = scaleSubPaths(
      perShape.flatMap((p) => p.subpaths),
      scale,
      originX,
      originY
    );
    const { subpaths, offset } = centerSubPathsAtOrigin(mergedScaled);
    const resolvedFill = applyAlphaToColor(resolveColor(first.fill), first.fillOpacity);
    const resolvedStroke = applyAlphaToColor(resolveColor(first.stroke), first.strokeOpacity);
    return {
      id: createLayerId(prefix),
      name,
      type: 'path',
      visible: true,
      locked: false,
      x: options.centerX + offset.x,
      y: options.centerY + offset.y,
      rotation: 0,
      scaleX: 1,
      scaleY: 1,
      opacity: first.opacity,
      subpaths,
      fillRule: first.fillRule,
      fill: resolvedFill,
      stroke: resolvedStroke
        ? {
            color: resolvedStroke,
            width: first.strokeWidth * scale,
            lineCap: first.strokeLineCap,
            lineJoin: first.strokeLineJoin,
          }
        : null,
    };
  }

  const children: PathLayer[] = perShape.map(({ shape, subpaths: rawSubs }, idx) => {
    const scaled = scaleSubPaths(rawSubs, scale, originX, originY);
    const { subpaths, offset } = centerSubPathsAtOrigin(scaled);
    const resolvedFill = applyAlphaToColor(resolveColor(shape.fill), shape.fillOpacity);
    const resolvedStroke = applyAlphaToColor(resolveColor(shape.stroke), shape.strokeOpacity);
    return {
      id: createLayerId(`${prefix}_p`),
      name: `${name} ${idx + 1}`,
      type: 'path',
      visible: true,
      locked: false,
      x: options.centerX + offset.x,
      y: options.centerY + offset.y,
      rotation: 0,
      scaleX: 1,
      scaleY: 1,
      opacity: Math.max(0, Math.min(1, shape.opacity)),
      subpaths,
      fillRule: shape.fillRule,
      fill: resolvedFill,
      stroke: resolvedStroke
        ? {
            color: resolvedStroke,
            width: shape.strokeWidth * scale,
            lineCap: shape.strokeLineCap,
            lineJoin: shape.strokeLineJoin,
          }
        : null,
    };
  });

  return {
    id: createLayerId(`${prefix}_grp`),
    name,
    type: 'group',
    visible: true,
    locked: false,
    x: 0,
    y: 0,
    rotation: 0,
    scaleX: 1,
    scaleY: 1,
    opacity: 1,
    children,
  };
}
