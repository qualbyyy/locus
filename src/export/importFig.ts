import JSZip from 'jszip';
import { ARTBOARD_DEFAULT_GAP, PRIMARY_ARTBOARD_ID } from '../core/artboards';
import { inferImageMimeType, registerAssetFromBytes } from '../core/assets';
import { createLayerId } from '../core/commands';
import { clamp } from '../core/math';
import { rgbToHex } from '../core/themes';
import type {
  AnchorPoint,
  Artboard,
  AssetEntry,
  AutoLayoutConfig,
  BlendMode,
  CornerRadius,
  FrameLayer,
  GradientStop,
  GroupLayer,
  ImageLayer,
  Layer,
  LayerEffects,
  Paint,
  PaintEntry,
  PathLayer,
  StrokeStyle,
  SubPath,
  TextAlign,
  TextLayer,
  TextTransform,
} from '../core/types';
import {
  buildRoundedRectSubPath,
  createEllipseSubPaths,
  createPolygonSubPaths,
  createStarSubPaths,
} from '../engine/geometry';
import {
  ByteReader,
  decodeKiwiMessage,
  decodeKiwiSchema,
  inflateChunk,
} from './figKiwi';
import {
  LOCUS_ROUNDTRIP_FILENAME,
  parseRoundTripBytes,
  restoreRoundTripBundle,
} from './roundTrip';
import type { ImportedSceneResult } from './importAi';

const MAX_FIG_ZIP_ENTRIES = 500;
const MAX_FIG_SINGLE_ENTRY_BYTES = 64 * 1024 * 1024;
const MAX_FIG_TOTAL_UNCOMPRESSED_BYTES = 256 * 1024 * 1024;

function getZipEntryUncompressedSize(entry: JSZip.JSZipObject): number | null {
  const data = (entry as unknown as { _data?: { uncompressedSize?: unknown } })._data;
  const size = data?.uncompressedSize;
  return typeof size === 'number' && Number.isFinite(size) && size >= 0 ? size : null;
}

/* ── Figma Node -> Locus Scene mapping ──────────────────────────────────────── */

interface FigGuid {
  sessionID?: number;
  localID?: number;
}

interface FigColor {
  r?: number;
  g?: number;
  b?: number;
  a?: number;
}

interface FigColorStop {
  color?: FigColor;
  position?: number;
}

interface FigMatrix {
  m00?: number;
  m01?: number;
  m02?: number;
  m10?: number;
  m11?: number;
  m12?: number;
}

interface FigPaint {
  type?: string;
  color?: FigColor;
  opacity?: number;
  visible?: boolean;
  stops?: FigColorStop[];
  transform?: FigMatrix;
  image?: { hash?: Uint8Array | string };
  imageThumbnail?: { hash?: Uint8Array | string };
}

interface FigEffect {
  type?: string;
  color?: FigColor;
  offset?: { x?: number; y?: number };
  radius?: number;
  visible?: boolean;
}

interface FigGeometryPath {
  windingRule?: string;
  commandsBlob?: number;
  styleID?: number;
}

interface FigSymbolOverride {
  guidPath?: { guids?: FigGuid[] };
  visible?: boolean;
  opacity?: number;
  size?: { x?: number; y?: number };
  transform?: FigMatrix;
  fillPaints?: FigPaint[];
  strokePaints?: FigPaint[];
  strokeWeight?: number;
  effects?: FigEffect[];
  fillGeometry?: FigGeometryPath[];
  strokeGeometry?: FigGeometryPath[];
  textData?: { characters?: string };
  fontSize?: number;
  fontName?: { family?: string; style?: string };
  textAlignHorizontal?: string;
}

interface FigNode {
  guid?: FigGuid;
  phase?: string;
  parentIndex?: { guid?: FigGuid; position?: string };
  type?: string;
  name?: string;
  internalOnly?: boolean;
  visible?: boolean;
  locked?: boolean;
  opacity?: number;
  blendMode?: string;
  size?: { x?: number; y?: number };
  transform?: FigMatrix;
  fillPaints?: FigPaint[];
  strokePaints?: FigPaint[];
  strokeWeight?: number;
  effects?: FigEffect[];
  cornerRadius?: number;
  rectangleCornerRadiiIndependent?: boolean;
  rectangleTopLeftCornerRadius?: number;
  rectangleTopRightCornerRadius?: number;
  rectangleBottomRightCornerRadius?: number;
  rectangleBottomLeftCornerRadius?: number;
  frameMaskDisabled?: boolean;
  resizeToFit?: boolean;
  stackMode?: string;
  stackSpacing?: number;
  stackHorizontalPadding?: number;
  stackVerticalPadding?: number;
  stackPaddingRight?: number;
  stackPaddingBottom?: number;
  fillGeometry?: FigGeometryPath[];
  strokeGeometry?: FigGeometryPath[];
  vectorData?: {
    vectorNetworkBlob?: number;
    normalizedSize?: { x?: number; y?: number };
  };
  symbolData?: {
    symbolID?: FigGuid;
    symbolOverrides?: FigSymbolOverride[];
    uniformScaleFactor?: number;
  };
  derivedSymbolData?: FigSymbolOverride[];
  textData?: { characters?: string };
  fontSize?: number;
  fontName?: { family?: string; style?: string };
  textAlignHorizontal?: string;
  textAutoResize?: string;
  textCase?: string;
  lineHeight?: { value?: number; units?: string };
  letterSpacing?: { value?: number; units?: string };
  count?: number;
  starInnerScale?: number;
}

function guidKey(g?: FigGuid): string {
  return `${g?.sessionID ?? 0}:${g?.localID ?? 0}`;
}

function hashToKey(hash?: Uint8Array | string): string {
  if (!hash) return '';
  if (typeof hash === 'string') return hash.trim().toLowerCase();
  if (hash.length === 0) return '';
  let out = '';
  for (let i = 0; i < hash.length; i += 1) {
    out += hash[i].toString(16).padStart(2, '0');
  }
  return out;
}

function figColorToHex(c?: FigColor): string {
  return rgbToHex(
    Math.round(clamp(c?.r ?? 0, 0, 1) * 255),
    Math.round(clamp(c?.g ?? 0, 0, 1) * 255),
    Math.round(clamp(c?.b ?? 0, 0, 1) * 255)
  );
}

const FIG_BLEND_MODE_MAP: Record<string, BlendMode> = {
  PASS_THROUGH: 'normal',
  NORMAL: 'normal',
  DARKEN: 'darken',
  MULTIPLY: 'multiply',
  COLOR_BURN: 'color-burn',
  LIGHTEN: 'lighten',
  SCREEN: 'screen',
  COLOR_DODGE: 'color-dodge',
  OVERLAY: 'overlay',
  SOFT_LIGHT: 'soft-light',
  HARD_LIGHT: 'hard-light',
  DIFFERENCE: 'difference',
  EXCLUSION: 'exclusion',
  HUE: 'hue',
  SATURATION: 'saturation',
  COLOR: 'color',
  LUMINOSITY: 'luminosity',
};

function mapFigBlendMode(raw?: string): BlendMode | undefined {
  if (!raw) return undefined;
  const mapped = FIG_BLEND_MODE_MAP[raw];
  return mapped && mapped !== 'normal' ? mapped : undefined;
}

function invertFigGradientTransform(
  t: FigMatrix | undefined,
  isRadial: boolean
): { start: { x: number; y: number }; end: { x: number; y: number } } {
  const m00 = t?.m00 ?? 1;
  const m01 = t?.m01 ?? 0;
  const m02 = t?.m02 ?? 0;
  const m10 = t?.m10 ?? 0;
  const m11 = t?.m11 ?? 1;
  const m12 = t?.m12 ?? 0;
  const det = m00 * m11 - m01 * m10;

  if (Math.abs(det) > 1e-7) {
    const inv00 = m11 / det;
    const inv01 = -m01 / det;
    const inv10 = -m10 / det;
    const inv11 = m00 / det;
    const inv02 = -(inv00 * m02 + inv01 * m12);
    const inv12 = -(inv10 * m02 + inv11 * m12);
    const mapPt = (gx: number, gy: number) => ({
      x: Number(clamp(inv00 * gx + inv01 * gy + inv02, -2, 3).toFixed(4)),
      y: Number(clamp(inv10 * gx + inv11 * gy + inv12, -2, 3).toFixed(4)),
    });
    if (isRadial) {
      return { start: mapPt(0.5, 0.5), end: mapPt(1, 0.5) };
    }
    return { start: mapPt(0, 0.5), end: mapPt(1, 0.5) };
  }

  const rad = Math.atan2(m10, m00);
  const dx = Math.cos(rad) * 0.5;
  const dy = Math.sin(rad) * 0.5;
  return {
    start: { x: Number((0.5 - dx).toFixed(4)), y: Number((0.5 - dy).toFixed(4)) },
    end: { x: Number((0.5 + dx).toFixed(4)), y: Number((0.5 + dy).toFixed(4)) },
  };
}

interface ExtractedPaints {
  paint: Paint | null;
  solidHex: string | null;
  paintOpacity: number;
  fills?: PaintEntry[];
  imageHash: string | null;
  imageThumbHash: string | null;
}

function extractPaints(paints?: FigPaint[]): ExtractedPaints {
  if (!Array.isArray(paints) || paints.length === 0) {
    return {
      paint: null,
      solidHex: null,
      paintOpacity: 1,
      imageHash: null,
      imageThumbHash: null,
    };
  }

  let imageHash: string | null = null;
  let imageThumbHash: string | null = null;
  const entries: PaintEntry[] = [];
  let topSolidHex: string | null = null;

  for (let i = 0; i < paints.length; i += 1) {
    const p = paints[i];
    if (!p || p.visible === false || (typeof p.opacity === 'number' && p.opacity <= 0.001)) {
      continue;
    }
    const pOp = clamp(typeof p.opacity === 'number' ? p.opacity : 1, 0, 1);

    if (p.type === 'IMAGE') {
      const h = hashToKey(p.image?.hash);
      const th = hashToKey(p.imageThumbnail?.hash);
      if (h) imageHash = h;
      if (th) imageThumbHash = th;
      continue;
    }

    if (p.type === 'SOLID' && p.color) {
      const hex = figColorToHex(p.color);
      const effOp = clamp(pOp * (typeof p.color.a === 'number' ? p.color.a : 1), 0, 1);
      if (effOp <= 0.001) continue;
      topSolidHex = hex;
      entries.push({
        id: `fig_fill_${i}`,
        paint: hex,
        visible: true,
        opacity: Number(effOp.toFixed(3)),
      });
      continue;
    }

    if (
      (p.type === 'GRADIENT_LINEAR' ||
        p.type === 'GRADIENT_RADIAL' ||
        p.type === 'GRADIENT_ANGULAR' ||
        p.type === 'GRADIENT_DIAMOND') &&
      Array.isArray(p.stops) &&
      p.stops.length >= 2
    ) {
      const stops: GradientStop[] = p.stops.map((s, idx) => {
        const stopAlpha = clamp(
          (typeof s.color?.a === 'number' ? s.color.a : 1) * pOp,
          0,
          1
        );
        return {
          color: figColorToHex(s.color),
          offset: clamp(
            typeof s.position === 'number' ? s.position : idx / Math.max(1, p.stops!.length - 1),
            0,
            1
          ),
          ...(stopAlpha < 0.999 ? { opacity: Number(stopAlpha.toFixed(3)) } : {}),
        };
      });
      const isRadial = p.type === 'GRADIENT_RADIAL';
      const { start, end } = invertFigGradientTransform(p.transform, isRadial);
      const gradPaint: Paint = {
        kind: isRadial ? 'radial' : 'linear',
        start,
        end,
        stops,
      };
      topSolidHex = stops[0]?.color ?? topSolidHex;
      entries.push({
        id: `fig_fill_${i}`,
        paint: gradPaint,
        visible: true,
        opacity: pOp,
      });
    }
  }

  if (entries.length === 0) {
    return {
      paint: null,
      solidHex: null,
      paintOpacity: 1,
      imageHash,
      imageThumbHash,
    };
  }

  const primary = entries[entries.length - 1];
  return {
    paint: primary.paint,
    solidHex: topSolidHex,
    paintOpacity: primary.opacity,
    ...(entries.length > 1 ? { fills: entries } : {}),
    imageHash,
    imageThumbHash,
  };
}

function extractFigEffects(effects?: FigEffect[]): LayerEffects | undefined {
  if (!Array.isArray(effects) || effects.length === 0) return undefined;
  const out: LayerEffects = {};
  let hasAny = false;
  for (const fx of effects) {
    if (!fx || fx.visible === false) continue;
    if (fx.type === 'DROP_SHADOW') {
      out.dropShadow = {
        color: figColorToHex(fx.color),
        opacity: clamp(fx.color?.a ?? 0.35, 0, 1),
        blur: Math.max(0, Number((fx.radius ?? 4).toFixed(2))),
        offsetX: Number((fx.offset?.x ?? 0).toFixed(2)),
        offsetY: Number((fx.offset?.y ?? 4).toFixed(2)),
      };
      hasAny = true;
    } else if (fx.type === 'INNER_SHADOW') {
      out.innerShadow = {
        color: figColorToHex(fx.color),
        opacity: clamp(fx.color?.a ?? 0.35, 0, 1),
        blur: Math.max(0, Number((fx.radius ?? 4).toFixed(2))),
        offsetX: Number((fx.offset?.x ?? 0).toFixed(2)),
        offsetY: Number((fx.offset?.y ?? 2).toFixed(2)),
      };
      hasAny = true;
    } else if (fx.type === 'FOREGROUND_BLUR' || fx.type === 'LAYER_BLUR') {
      if (typeof fx.radius === 'number' && fx.radius > 0.1) {
        out.blur = Number(fx.radius.toFixed(2));
        hasAny = true;
      }
    }
  }
  return hasAny ? out : undefined;
}

function extractNodePose(node: FigNode): {
  x: number;
  y: number;
  cx: number;
  cy: number;
  w: number;
  h: number;
  rotation: number;
  scaleX: number;
  scaleY: number;
} {
  const w = Math.max(0.5, Number(node.size?.x ?? 100));
  const h = Math.max(0.5, Number(node.size?.y ?? 100));
  const t = node.transform;
  const m00 = t?.m00 ?? 1;
  const m01 = t?.m01 ?? 0;
  const m02 = t?.m02 ?? 0;
  const m10 = t?.m10 ?? 0;
  const m11 = t?.m11 ?? 1;
  const m12 = t?.m12 ?? 0;

  // Exact center of [0..w] x [0..h] transformed by affine matrix
  const cx = m00 * (w / 2) + m01 * (h / 2) + m02;
  const cy = m10 * (w / 2) + m11 * (h / 2) + m12;

  const det = m00 * m11 - m01 * m10;
  const rawSx = Math.hypot(m00, m10);
  const rawSy = Math.hypot(m01, m11) * (det < 0 ? -1 : 1);
  const scaleX = Math.abs(rawSx - 1) < 0.005 ? 1 : Number(rawSx.toFixed(4));
  const scaleY = Math.abs(rawSy - 1) < 0.005 ? 1 : Number(rawSy.toFixed(4));

  const rawRot = (Math.atan2(m10, m00) * 180) / Math.PI;
  const rotation = Math.abs(rawRot) < 0.05 ? 0 : Number(rawRot.toFixed(2));

  return { x: m02, y: m12, cx, cy, w, h, rotation, scaleX, scaleY };
}

function extractCornerRadius(node: FigNode): CornerRadius | undefined {
  const tl = Math.max(0, node.rectangleTopLeftCornerRadius ?? 0);
  const tr = Math.max(0, node.rectangleTopRightCornerRadius ?? 0);
  const br = Math.max(0, node.rectangleBottomRightCornerRadius ?? 0);
  const bl = Math.max(0, node.rectangleBottomLeftCornerRadius ?? 0);
  const hasIndividual = tl > 0 || tr > 0 || br > 0 || bl > 0;
  if (hasIndividual && (node.rectangleCornerRadiiIndependent || tl !== tr || tl !== br || tl !== bl)) {
    return [
      Number(tl.toFixed(2)),
      Number(tr.toFixed(2)),
      Number(br.toFixed(2)),
      Number(bl.toFixed(2)),
    ];
  }
  if (typeof node.cornerRadius === 'number' && node.cornerRadius > 0) {
    return Number(node.cornerRadius.toFixed(2));
  }
  if (hasIndividual) {
    return Number(tl.toFixed(2));
  }
  return undefined;
}

function scalarCornerRadius(cr?: CornerRadius): number {
  if (typeof cr === 'number') return cr;
  if (Array.isArray(cr)) return Math.max(0, (cr[0] + cr[1] + cr[2] + cr[3]) / 4);
  return 0;
}

function mapTextAlign(raw?: string): TextAlign {
  if (raw === 'CENTER') return 'center';
  if (raw === 'RIGHT') return 'right';
  if (raw === 'JUSTIFIED') return 'justify';
  return 'left';
}

function mapTextCase(raw?: string): TextTransform | undefined {
  if (raw === 'UPPER') return 'uppercase';
  if (raw === 'LOWER') return 'lowercase';
  return undefined;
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

/* ── Figma Binary Vector Path Decoders ─────────────────────────────────────── */

function decodeFigCommandsBlob(
  bytes: Uint8Array,
  halfW: number,
  halfH: number
): SubPath[] {
  if (!bytes || bytes.byteLength === 0) return [];
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const subpaths: SubPath[] = [];
  let active: { closed: boolean; anchors: AnchorPoint[] } | null = null;
  let offset = 0;

  while (offset < bytes.byteLength) {
    const cmd = bytes[offset++];
    if (cmd === 0) {
      // CLOSE
      if (active && active.anchors.length >= 2) {
        const first = active.anchors[0];
        const last = active.anchors[active.anchors.length - 1];
        if (Math.hypot(first.x - last.x, first.y - last.y) < 0.05 && active.anchors.length > 2) {
          first.handleIn = last.handleIn;
          active.anchors.pop();
        }
        active.closed = true;
      }
    } else if (cmd === 1) {
      // MOVE_TO (x, y)
      if (offset + 8 > bytes.byteLength) break;
      const x = dv.getFloat32(offset, true) - halfW;
      const y = dv.getFloat32(offset + 4, true) - halfH;
      offset += 8;
      active = {
        closed: false,
        anchors: [
          {
            x: Number(x.toFixed(2)),
            y: Number(y.toFixed(2)),
            handleIn: { x: 0, y: 0 },
            handleOut: { x: 0, y: 0 },
            smooth: false,
          },
        ],
      };
      subpaths.push(active);
    } else if (cmd === 2) {
      // LINE_TO (x, y)
      if (offset + 8 > bytes.byteLength) break;
      const x = dv.getFloat32(offset, true) - halfW;
      const y = dv.getFloat32(offset + 4, true) - halfH;
      offset += 8;
      if (!active) {
        active = { closed: false, anchors: [] };
        subpaths.push(active);
      }
      active.anchors.push({
        x: Number(x.toFixed(2)),
        y: Number(y.toFixed(2)),
        handleIn: { x: 0, y: 0 },
        handleOut: { x: 0, y: 0 },
        smooth: false,
      });
    } else if (cmd === 3) {
      // QUAD_TO (cx, cy, x, y) -> exact degree elevation to cubic
      if (offset + 16 > bytes.byteLength) break;
      const qx = dv.getFloat32(offset, true) - halfW;
      const qy = dv.getFloat32(offset + 4, true) - halfH;
      const x = dv.getFloat32(offset + 8, true) - halfW;
      const y = dv.getFloat32(offset + 12, true) - halfH;
      offset += 16;
      if (active && active.anchors.length > 0) {
        const prev = active.anchors[active.anchors.length - 1];
        const cp1x = prev.x + (2 / 3) * (qx - prev.x);
        const cp1y = prev.y + (2 / 3) * (qy - prev.y);
        const cp2x = x + (2 / 3) * (qx - x);
        const cp2y = y + (2 / 3) * (qy - y);
        prev.handleOut = {
          x: Number((cp1x - prev.x).toFixed(2)),
          y: Number((cp1y - prev.y).toFixed(2)),
        };
        active.anchors.push({
          x: Number(x.toFixed(2)),
          y: Number(y.toFixed(2)),
          handleIn: {
            x: Number((cp2x - x).toFixed(2)),
            y: Number((cp2y - y).toFixed(2)),
          },
          handleOut: { x: 0, y: 0 },
          smooth: false,
        });
      }
    } else if (cmd === 4) {
      // CUBIC_TO (cp1x, cp1y, cp2x, cp2y, x, y)
      if (offset + 24 > bytes.byteLength) break;
      const cp1x = dv.getFloat32(offset, true) - halfW;
      const cp1y = dv.getFloat32(offset + 4, true) - halfH;
      const cp2x = dv.getFloat32(offset + 8, true) - halfW;
      const cp2y = dv.getFloat32(offset + 12, true) - halfH;
      const x = dv.getFloat32(offset + 16, true) - halfW;
      const y = dv.getFloat32(offset + 20, true) - halfH;
      offset += 24;
      if (active && active.anchors.length > 0) {
        const prev = active.anchors[active.anchors.length - 1];
        prev.handleOut = {
          x: Number((cp1x - prev.x).toFixed(2)),
          y: Number((cp1y - prev.y).toFixed(2)),
        };
        active.anchors.push({
          x: Number(x.toFixed(2)),
          y: Number(y.toFixed(2)),
          handleIn: {
            x: Number((cp2x - x).toFixed(2)),
            y: Number((cp2y - y).toFixed(2)),
          },
          handleOut: { x: 0, y: 0 },
          smooth: false,
        });
      }
    } else {
      break;
    }
  }

  return subpaths.filter((sp) => sp.anchors.length >= 2);
}

function decodeFigVectorNetworkBlob(
  bytes: Uint8Array,
  scaleX: number,
  scaleY: number,
  halfW: number,
  halfH: number
): SubPath[] {
  if (!bytes || bytes.byteLength < 12) return [];
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const numVertices = dv.getUint32(0, true);
  const numSegments = dv.getUint32(4, true);
  if (numVertices === 0 || numSegments === 0 || numVertices > 50000 || numSegments > 50000) {
    return [];
  }
  let offset = 12;
  if (offset + numVertices * 12 + numSegments * 28 > bytes.byteLength) return [];

  const verts: Array<{ x: number; y: number }> = [];
  for (let i = 0; i < numVertices; i += 1) {
    // styleID (4 bytes), x (f32), y (f32)
    const x = dv.getFloat32(offset + 4, true) * scaleX - halfW;
    const y = dv.getFloat32(offset + 8, true) * scaleY - halfH;
    verts.push({ x, y });
    offset += 12;
  }

  interface NetSeg {
    start: number;
    sdx: number;
    sdy: number;
    end: number;
    edx: number;
    edy: number;
  }
  const segs: NetSeg[] = [];
  for (let i = 0; i < numSegments; i += 1) {
    // styleID (4), startVertex (4), startDx (f32), startDy (f32), endVertex (4), endDx (f32), endDy (f32)
    const start = dv.getUint32(offset + 4, true);
    const sdx = dv.getFloat32(offset + 8, true) * scaleX;
    const sdy = dv.getFloat32(offset + 12, true) * scaleY;
    const end = dv.getUint32(offset + 16, true);
    const edx = dv.getFloat32(offset + 20, true) * scaleX;
    const edy = dv.getFloat32(offset + 24, true) * scaleY;
    if (start < numVertices && end < numVertices) {
      segs.push({ start, sdx, sdy, end, edx, edy });
    }
    offset += 28;
  }

  // Chain segments into connected subpaths
  const used = new Uint8Array(segs.length);
  const subpaths: SubPath[] = [];

  for (let i = 0; i < segs.length; i += 1) {
    if (used[i]) continue;
    used[i] = 1;
    const first = segs[i];
    const startV = verts[first.start];
    const endV = verts[first.end];
    const anchors: AnchorPoint[] = [
      {
        x: Number(startV.x.toFixed(2)),
        y: Number(startV.y.toFixed(2)),
        handleIn: { x: 0, y: 0 },
        handleOut: { x: Number(first.sdx.toFixed(2)), y: Number(first.sdy.toFixed(2)) },
        smooth: false,
      },
      {
        x: Number(endV.x.toFixed(2)),
        y: Number(endV.y.toFixed(2)),
        handleIn: { x: Number(first.edx.toFixed(2)), y: Number(first.edy.toFixed(2)) },
        handleOut: { x: 0, y: 0 },
        smooth: false,
      },
    ];
    let headIdx = first.start;
    let tailIdx = first.end;
    let closed = false;

    for (let step = 0; step < segs.length; step += 1) {
      if (tailIdx === headIdx) {
        const last = anchors.pop()!;
        anchors[0].handleIn = last.handleIn;
        closed = true;
        break;
      }
      let nextIdx = -1;
      let reversed = false;
      for (let j = 0; j < segs.length; j += 1) {
        if (used[j]) continue;
        if (segs[j].start === tailIdx) {
          nextIdx = j;
          reversed = false;
          break;
        }
        if (segs[j].end === tailIdx) {
          nextIdx = j;
          reversed = true;
          break;
        }
      }
      if (nextIdx < 0) break;
      used[nextIdx] = 1;
      const seg = segs[nextIdx];
      const prevAnchor = anchors[anchors.length - 1];
      if (!reversed) {
        prevAnchor.handleOut = { x: Number(seg.sdx.toFixed(2)), y: Number(seg.sdy.toFixed(2)) };
        const nv = verts[seg.end];
        anchors.push({
          x: Number(nv.x.toFixed(2)),
          y: Number(nv.y.toFixed(2)),
          handleIn: { x: Number(seg.edx.toFixed(2)), y: Number(seg.edy.toFixed(2)) },
          handleOut: { x: 0, y: 0 },
          smooth: false,
        });
        tailIdx = seg.end;
      } else {
        prevAnchor.handleOut = { x: Number(seg.edx.toFixed(2)), y: Number(seg.edy.toFixed(2)) };
        const nv = verts[seg.start];
        anchors.push({
          x: Number(nv.x.toFixed(2)),
          y: Number(nv.y.toFixed(2)),
          handleIn: { x: Number(seg.sdx.toFixed(2)), y: Number(seg.sdy.toFixed(2)) },
          handleOut: { x: 0, y: 0 },
          smooth: false,
        });
        tailIdx = seg.start;
      }
    }

    if (anchors.length >= 2) {
      subpaths.push({ closed, anchors });
    }
  }

  return subpaths;
}

function decodeGeometryList(
  geomList: FigGeometryPath[] | undefined,
  blobs: Uint8Array[],
  halfW: number,
  halfH: number
): { subpaths: SubPath[]; fillRule: 'nonzero' | 'evenodd' } | null {
  if (!Array.isArray(geomList) || geomList.length === 0) return null;
  const all: SubPath[] = [];
  let fillRule: 'nonzero' | 'evenodd' = 'nonzero';
  for (const g of geomList) {
    if (typeof g.commandsBlob !== 'number') continue;
    const blob = blobs[g.commandsBlob];
    if (!blob) continue;
    if (g.windingRule === 'ODD') fillRule = 'evenodd';
    const sp = decodeFigCommandsBlob(blob, halfW, halfH);
    all.push(...sp);
  }
  return all.length > 0 ? { subpaths: all, fillRule } : null;
}

/* ── Kiwi Payload Parser ───────────────────────────────────────────────────── */

async function parseKiwiFigPayload(
  canvasBytes: Uint8Array
): Promise<{ nodes: FigNode[]; blobs: Uint8Array[] }> {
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
  const nodes = Array.isArray(message.nodeChanges)
    ? (message.nodeChanges as FigNode[])
    : [];
  const rawBlobs = Array.isArray(message.blobs)
    ? (message.blobs as Array<{ bytes?: Uint8Array }>)
    : [];
  const blobs = rawBlobs.map((b) => (b?.bytes instanceof Uint8Array ? b.bytes : new Uint8Array(0)));
  return { nodes, blobs };
}

/* ── Recursive Figma Node Converter ────────────────────────────────────────── */

interface FigConvertContext {
  nodeMap: Map<string, FigNode>;
  childrenMap: Map<string, FigNode[]>;
  imageMap: Map<string, Uint8Array>;
  assetCache: Map<string, AssetEntry | null>;
  blobs: Uint8Array[];
}

async function resolveFigImageAsset(
  ctx: FigConvertContext,
  hash: string | null,
  thumbHash: string | null,
  name: string
): Promise<AssetEntry | null> {
  const key =
    (hash && ctx.imageMap.has(hash) ? hash : null) ??
    (thumbHash && ctx.imageMap.has(thumbHash) ? thumbHash : null);
  if (!key) return null;

  const cached = ctx.assetCache.get(key);
  if (cached !== undefined) return cached;

  const imgBytes = ctx.imageMap.get(key);
  if (!imgBytes) {
    ctx.assetCache.set(key, null);
    return null;
  }

  const mimeType = inferImageMimeType(`${key}.png`, imgBytes);
  const asset = await registerAssetFromBytes({
    bytes: imgBytes,
    name: `${name}.png`,
    mimeType,
  });
  ctx.assetCache.set(key, asset);
  return asset;
}

function mergeNodeWithOverride(node: FigNode, override?: FigSymbolOverride): FigNode {
  if (!override) return node;
  return {
    ...node,
    ...(override.visible !== undefined ? { visible: override.visible } : {}),
    ...(override.opacity !== undefined ? { opacity: override.opacity } : {}),
    ...(override.size !== undefined ? { size: override.size } : {}),
    ...(override.transform !== undefined ? { transform: override.transform } : {}),
    ...(override.fillPaints !== undefined ? { fillPaints: override.fillPaints } : {}),
    ...(override.strokePaints !== undefined ? { strokePaints: override.strokePaints } : {}),
    ...(override.strokeWeight !== undefined ? { strokeWeight: override.strokeWeight } : {}),
    ...(override.effects !== undefined ? { effects: override.effects } : {}),
    ...(override.fillGeometry !== undefined ? { fillGeometry: override.fillGeometry } : {}),
    ...(override.strokeGeometry !== undefined ? { strokeGeometry: override.strokeGeometry } : {}),
    ...(override.textData !== undefined ? { textData: override.textData } : {}),
    ...(override.fontSize !== undefined ? { fontSize: override.fontSize } : {}),
    ...(override.fontName !== undefined ? { fontName: override.fontName } : {}),
    ...(override.textAlignHorizontal !== undefined
      ? { textAlignHorizontal: override.textAlignHorizontal }
      : {}),
  };
}

function buildInstanceOverrideMap(instance: FigNode): Map<string, FigSymbolOverride> {
  const map = new Map<string, FigSymbolOverride>();
  const applyList = (list?: FigSymbolOverride[]) => {
    if (!Array.isArray(list)) return;
    for (const item of list) {
      const guids = item?.guidPath?.guids;
      if (!Array.isArray(guids) || guids.length === 0) continue;
      // Target is the last guid in path (also index full path for nested disambiguation)
      const leafKey = guidKey(guids[guids.length - 1]);
      const prev = map.get(leafKey);
      map.set(leafKey, prev ? { ...prev, ...item } : item);
    }
  };
  applyList(instance.derivedSymbolData);
  applyList(instance.symbolData?.symbolOverrides);
  return map;
}

async function convertFigNodeToLayer(
  rawNode: FigNode,
  ctx: FigConvertContext,
  offsetX: number,
  offsetY: number,
  depth = 0,
  overrides?: Map<string, FigSymbolOverride>,
  visitedSymbols?: Set<string>
): Promise<Layer | null> {
  if (depth > 20 || rawNode.phase === 'REMOVED') return null;

  const nodeKey = guidKey(rawNode.guid);
  const node = overrides?.has(nodeKey)
    ? mergeNodeWithOverride(rawNode, overrides.get(nodeKey))
    : rawNode;

  if (node.type === 'SLICE' || node.type === 'BRUSH' || node.type === 'CANVAS' || node.type === 'DOCUMENT') {
    return null;
  }

  const pose = extractNodePose(node);
  const visible = node.visible !== false;
  const locked = Boolean(node.locked);
  const nodeOpacity = clamp(typeof node.opacity === 'number' ? node.opacity : 1, 0, 1);
  const cx = Number((offsetX + pose.cx).toFixed(2));
  const cy = Number((offsetY + pose.cy).toFixed(2));
  const name = (node.name ?? '').trim() || node.type || 'Слой';

  const fillInfo = extractPaints(node.fillPaints);
  const strokeInfo = extractPaints(node.strokePaints);
  const effects = extractFigEffects(node.effects);
  const blendMode = mapFigBlendMode(node.blendMode);
  const stroke: StrokeStyle | null =
    strokeInfo.paint && (node.strokeWeight ?? 0) > 0
      ? {
          color: strokeInfo.paint,
          width: Math.max(0.5, Number((node.strokeWeight ?? 1).toFixed(2))),
          lineCap: 'round',
          lineJoin: 'round',
        }
      : null;

  /* ── TEXT ───────────────────────────────────────────────────────────────── */
  if (node.type === 'TEXT') {
    const content = node.textData?.characters?.trim() ?? '';
    if (!content) return null;
    const fontSize = clamp(Math.round(node.fontSize ?? 16), 6, 600);
    const fontStyleRaw = node.fontName?.style ?? '';
    const isBold = /bold|semibold|semi bold|demibold|heavy|black|extrabold|700|800|900/i.test(
      fontStyleRaw
    );
    const isItalic = /italic|oblique/i.test(fontStyleRaw);
    const align = mapTextAlign(node.textAlignHorizontal);
    const textTransform = mapTextCase(node.textCase);

    let lineHeight = 1.25;
    if (node.lineHeight && typeof node.lineHeight.value === 'number' && node.lineHeight.value > 0) {
      if (node.lineHeight.units === 'PIXELS') {
        lineHeight = clamp(Number((node.lineHeight.value / fontSize).toFixed(2)), 0.8, 4);
      } else if (node.lineHeight.units === 'PERCENT') {
        lineHeight = clamp(Number((node.lineHeight.value / 100).toFixed(2)), 0.8, 4);
      } else if (node.lineHeight.units === 'RAW') {
        lineHeight = clamp(Number(node.lineHeight.value.toFixed(2)), 0.8, 4);
      }
    }

    let letterSpacing: number | undefined;
    if (node.letterSpacing && typeof node.letterSpacing.value === 'number' && Math.abs(node.letterSpacing.value) > 0.01) {
      const px =
        node.letterSpacing.units === 'PERCENT'
          ? (node.letterSpacing.value / 100) * fontSize
          : node.letterSpacing.value;
      if (Math.abs(px) >= 0.1) {
        letterSpacing = Number(clamp(px, -20, 100).toFixed(2));
      }
    }

    // Locus text x anchor depends on align (left: left edge, center: center, right: right edge)
    const anchorOffsetX = align === 'center' ? pose.w / 2 : align === 'right' ? pose.w : 0;
    const useFixedBox =
      pose.w > 20 &&
      node.textAutoResize !== 'WIDTH_AND_HEIGHT';

    const textLayer: TextLayer = {
      id: createLayerId('fig_txt'),
      name: name.slice(0, 40),
      type: 'text',
      visible,
      locked,
      x: Number((offsetX + pose.x + anchorOffsetX).toFixed(2)),
      y: Number((offsetY + pose.y).toFixed(2)),
      rotation: pose.rotation,
      scaleX: pose.scaleX,
      scaleY: pose.scaleY,
      opacity: clamp(nodeOpacity * (fillInfo.fills ? 1 : fillInfo.paintOpacity), 0, 1),
      ...(blendMode ? { blendMode } : {}),
      ...(effects ? { effects } : {}),
      content,
      fontSize,
      fontFamily: node.fontName?.family?.trim() || 'Lytkin',
      fontWeight: isBold ? 700 : 400,
      ...(isItalic ? { fontStyle: 'italic' as const } : {}),
      lineHeight,
      ...(letterSpacing !== undefined ? { letterSpacing } : {}),
      ...(textTransform ? { textTransform } : {}),
      fill: (fillInfo.paint ?? '#111111') as Paint,
      ...(stroke ? { stroke } : {}),
      align,
      ...(useFixedBox ? { boxWidth: Math.round(pose.w) } : {}),
    };
    return textLayer;
  }

  /* ── Resolve children (including SYMBOL master children for INSTANCE) ───── */
  let rawChildren = ctx.childrenMap.get(nodeKey) ?? [];
  let effectiveNode = node;
  let childOverrides = overrides;
  let nextVisited = visitedSymbols;
  let instanceScaleX = 1;
  let instanceScaleY = 1;

  if (node.type === 'INSTANCE' && rawChildren.length === 0 && node.symbolData?.symbolID) {
    const symKey = guidKey(node.symbolData.symbolID);
    const master = ctx.nodeMap.get(symKey);
    const visited = visitedSymbols ?? new Set<string>();
    if (master && !visited.has(symKey)) {
      nextVisited = new Set(visited);
      nextVisited.add(symKey);
      rawChildren = ctx.childrenMap.get(symKey) ?? [];
      childOverrides = buildInstanceOverrideMap(node);
      // Merge master visual properties if not overridden on instance
      effectiveNode = {
        ...master,
        ...node,
        fillPaints: node.fillPaints ?? master.fillPaints,
        strokePaints: node.strokePaints ?? master.strokePaints,
        strokeWeight: node.strokeWeight ?? master.strokeWeight,
        cornerRadius: node.cornerRadius ?? master.cornerRadius,
        effects: node.effects ?? master.effects,
        frameMaskDisabled: node.frameMaskDisabled ?? master.frameMaskDisabled,
      };
      if (
        (!node.derivedSymbolData || node.derivedSymbolData.length === 0) &&
        master.size?.x &&
        master.size?.y &&
        master.size.x > 0 &&
        master.size.y > 0
      ) {
        instanceScaleX = pose.w / master.size.x;
        instanceScaleY = pose.h / master.size.y;
      }
    }
  }

  const effFill = effectiveNode === node ? fillInfo : extractPaints(effectiveNode.fillPaints);
  const effStrokeInfo = effectiveNode === node ? strokeInfo : extractPaints(effectiveNode.strokePaints);
  const effEffects = effectiveNode === node ? effects : extractFigEffects(effectiveNode.effects);
  const effStroke: StrokeStyle | null =
    effStrokeInfo.paint && (effectiveNode.strokeWeight ?? 0) > 0
      ? {
          color: effStrokeInfo.paint,
          width: Math.max(0.5, Number((effectiveNode.strokeWeight ?? 1).toFixed(2))),
          lineCap: 'round',
          lineJoin: 'round',
        }
      : null;

  /* ── Pure Image node (rectangle/frame with IMAGE fill and no children) ─── */
  if ((effFill.imageHash || effFill.imageThumbHash) && rawChildren.length === 0) {
    const asset = await resolveFigImageAsset(ctx, effFill.imageHash, effFill.imageThumbHash, name);
    if (asset) {
      const imgLayer: ImageLayer = {
        id: createLayerId('fig_img'),
        name,
        type: 'image',
        visible,
        locked,
        x: cx,
        y: cy,
        rotation: pose.rotation,
        scaleX: Number(((pose.w / Math.max(1, asset.naturalWidth)) * pose.scaleX).toFixed(6)),
        scaleY: Number(((pose.h / Math.max(1, asset.naturalHeight)) * pose.scaleY).toFixed(6)),
        opacity: nodeOpacity,
        ...(blendMode ? { blendMode } : {}),
        ...(effEffects ? { effects: effEffects } : {}),
        assetId: asset.id,
        width: asset.naturalWidth,
        height: asset.naturalHeight,
      };
      return imgLayer;
    }
  }

  /* ── FRAME / COMPONENT / INSTANCE / SYMBOL / SECTION ────────────────────── */
  if (
    effectiveNode.type === 'FRAME' ||
    effectiveNode.type === 'COMPONENT' ||
    effectiveNode.type === 'INSTANCE' ||
    effectiveNode.type === 'SYMBOL' ||
    effectiveNode.type === 'SECTION'
  ) {
    const children: Layer[] = [];

    // If frame has an IMAGE fill AND children, insert image as background child
    if (effFill.imageHash || effFill.imageThumbHash) {
      const asset = await resolveFigImageAsset(ctx, effFill.imageHash, effFill.imageThumbHash, `${name} bg`);
      if (asset) {
        children.push({
          id: createLayerId('fig_bg_img'),
          name: `${name} (фон)`,
          type: 'image',
          visible: true,
          locked: false,
          x: 0,
          y: 0,
          rotation: 0,
          scaleX: Number((pose.w / Math.max(1, asset.naturalWidth)).toFixed(6)),
          scaleY: Number((pose.h / Math.max(1, asset.naturalHeight)).toFixed(6)),
          opacity: 1,
          assetId: asset.id,
          width: asset.naturalWidth,
          height: asset.naturalHeight,
        });
      }
    }

    const childSpaceW = instanceScaleX !== 1 ? pose.w / instanceScaleX : pose.w;
    const childSpaceH = instanceScaleY !== 1 ? pose.h / instanceScaleY : pose.h;
    for (const child of rawChildren) {
      const mapped = await convertFigNodeToLayer(
        child,
        ctx,
        -childSpaceW / 2,
        -childSpaceH / 2,
        depth + 1,
        childOverrides,
        nextVisited
      );
      if (mapped) {
        if (Math.abs(instanceScaleX - 1) > 0.01 || Math.abs(instanceScaleY - 1) > 0.01) {
          mapped.x = Number((mapped.x * instanceScaleX).toFixed(2));
          mapped.y = Number((mapped.y * instanceScaleY).toFixed(2));
          mapped.scaleX = Number((mapped.scaleX * instanceScaleX).toFixed(4));
          mapped.scaleY = Number((mapped.scaleY * instanceScaleY).toFixed(4));
        }
        children.push(mapped);
      }
    }

    let autoLayout: AutoLayoutConfig | undefined;
    if (effectiveNode.stackMode === 'HORIZONTAL' || effectiveNode.stackMode === 'VERTICAL') {
      autoLayout = {
        enabled: true,
        direction: effectiveNode.stackMode === 'HORIZONTAL' ? 'horizontal' : 'vertical',
        gap: Math.max(0, Math.round(effectiveNode.stackSpacing ?? 8)),
        paddingTop: Math.max(0, Math.round(effectiveNode.stackVerticalPadding ?? 0)),
        paddingRight: Math.max(
          0,
          Math.round(effectiveNode.stackPaddingRight ?? effectiveNode.stackHorizontalPadding ?? 0)
        ),
        paddingBottom: Math.max(
          0,
          Math.round(effectiveNode.stackPaddingBottom ?? effectiveNode.stackVerticalPadding ?? 0)
        ),
        paddingLeft: Math.max(0, Math.round(effectiveNode.stackHorizontalPadding ?? 0)),
        alignItems: 'start',
        justifyContent: 'start',
      };
    }

    const radius = extractCornerRadius(effectiveNode);
    const isFigmaGroup = effectiveNode.resizeToFit === true;
    const frameLayer: FrameLayer = {
      id: createLayerId('fig_frame'),
      name,
      type: 'frame',
      visible,
      locked,
      x: cx,
      y: cy,
      rotation: pose.rotation,
      scaleX: pose.scaleX,
      scaleY: pose.scaleY,
      opacity: nodeOpacity,
      width: Math.max(1, Math.round(pose.w)),
      height: Math.max(1, Math.round(pose.h)),
      fill: effFill.paint,
      ...(effFill.fills ? { fills: effFill.fills } : {}),
      stroke: effStroke,
      ...(blendMode ? { blendMode } : {}),
      ...(effEffects ? { effects: effEffects } : {}),
      ...(radius !== undefined ? { cornerRadius: radius } : {}),
      clipContent: isFigmaGroup ? false : effectiveNode.frameMaskDisabled !== true,
      ...(autoLayout ? { autoLayout } : {}),
      ...(effectiveNode.type === 'COMPONENT' || effectiveNode.type === 'SYMBOL'
        ? { isComponent: true }
        : {}),
      children,
    };
    return frameLayer;
  }

  /* ── BOOLEAN_OPERATION (prefer baked fillGeometry, else Group) ──────────── */
  if (node.type === 'BOOLEAN_OPERATION') {
    const geom = decodeGeometryList(node.fillGeometry, ctx.blobs, pose.w / 2, pose.h / 2);
    if (geom) {
      return {
        id: createLayerId('fig_bool'),
        name,
        type: 'path',
        visible,
        locked,
        x: cx,
        y: cy,
        rotation: pose.rotation,
        scaleX: pose.scaleX,
        scaleY: pose.scaleY,
        opacity: clamp(nodeOpacity * (fillInfo.fills ? 1 : fillInfo.paintOpacity), 0, 1),
        ...(blendMode ? { blendMode } : {}),
        ...(effects ? { effects } : {}),
        subpaths: geom.subpaths,
        fill: fillInfo.paint,
        ...(fillInfo.fills ? { fills: fillInfo.fills } : {}),
        stroke,
        fillRule: geom.fillRule,
      };
    }
  }

  /* ── GROUP ──────────────────────────────────────────────────────────────── */
  if (node.type === 'GROUP' || node.type === 'BOOLEAN_OPERATION') {
    const children: Layer[] = [];
    for (const child of rawChildren) {
      const mapped = await convertFigNodeToLayer(
        child,
        ctx,
        0,
        0,
        depth + 1,
        childOverrides,
        nextVisited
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
      x: Number((offsetX + pose.x).toFixed(2)),
      y: Number((offsetY + pose.y).toFixed(2)),
      rotation: pose.rotation,
      scaleX: pose.scaleX,
      scaleY: pose.scaleY,
      opacity: nodeOpacity,
      ...(blendMode ? { blendMode } : {}),
      ...(effects ? { effects } : {}),
      children,
    };
    return group;
  }

  /* ── VECTOR & SHAPES (RECTANGLE, ROUNDED_RECTANGLE, ELLIPSE, STAR, ...) ── */
  const radius = extractCornerRadius(node);
  let subpaths: SubPath[] | null = null;
  let fillRule: 'nonzero' | 'evenodd' = 'nonzero';
  let resolvedFill: Paint | null = fillInfo.paint;
  let resolvedFills = fillInfo.fills;
  let resolvedStroke = stroke;

  // 1. Prefer exact baked Figma vector geometry when available
  if (
    node.type === 'VECTOR' ||
    node.type === 'STAR' ||
    node.type === 'REGULAR_POLYGON' ||
    node.type === 'ELLIPSE' ||
    node.type === 'LINE'
  ) {
    const fillGeom = decodeGeometryList(node.fillGeometry, ctx.blobs, pose.w / 2, pose.h / 2);
    if (fillGeom) {
      subpaths = fillGeom.subpaths;
      fillRule = fillGeom.fillRule;
    } else if (node.type === 'VECTOR') {
      // Stroke-only vector (e.g. icon line art)
      const strokeGeom = decodeGeometryList(node.strokeGeometry, ctx.blobs, pose.w / 2, pose.h / 2);
      if (strokeGeom && strokeInfo.paint) {
        subpaths = strokeGeom.subpaths;
        fillRule = strokeGeom.fillRule;
        resolvedFill = strokeInfo.paint;
        resolvedFills = strokeInfo.fills;
        resolvedStroke = null;
      } else if (typeof node.vectorData?.vectorNetworkBlob === 'number') {
        const netBlob = ctx.blobs[node.vectorData.vectorNetworkBlob];
        if (netBlob) {
          const normW = node.vectorData.normalizedSize?.x || pose.w || 1;
          const normH = node.vectorData.normalizedSize?.y || pose.h || 1;
          const netPaths = decodeFigVectorNetworkBlob(
            netBlob,
            pose.w / normW,
            pose.h / normH,
            pose.w / 2,
            pose.h / 2
          );
          if (netPaths.length > 0) subpaths = netPaths;
        }
      }
    }
  }

  // 2. Procedural fallback for primitives or Locus-exported .fig without baked blobs
  if (!subpaths) {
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
      subpaths = [buildRoundedRectSubPath(pose.w, pose.h, scalarCornerRadius(radius))];
    }
  }

  const singleFillOpacity =
    resolvedFill && !resolvedFills && !resolvedStroke ? fillInfo.paintOpacity : 1;

  const pathLayer: PathLayer = {
    id: createLayerId('fig_shape'),
    name,
    type: 'path',
    visible,
    locked,
    x: cx,
    y: cy,
    rotation: pose.rotation,
    scaleX: pose.scaleX,
    scaleY: pose.scaleY,
    opacity: clamp(nodeOpacity * singleFillOpacity, 0, 1),
    ...(blendMode ? { blendMode } : {}),
    ...(effects ? { effects } : {}),
    ...(radius !== undefined ? { cornerRadius: radius } : {}),
    subpaths,
    fill: resolvedFill,
    ...(resolvedFills ? { fills: resolvedFills } : {}),
    stroke: resolvedStroke,
    fillRule,
  };
  return pathLayer;
}

/* ── Main .fig Importer Entrypoint ─────────────────────────────────────────── */

export async function importFigBytes(
  bytes: Uint8Array,
  fileName?: string,
  options?: { ignoreRoundTrip?: boolean }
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
    const zipEntries = Object.values(zip.files);
    if (zipEntries.length > MAX_FIG_ZIP_ENTRIES) {
      throw new Error('Архив .fig содержит слишком много записей');
    }
    let totalUncompressed = 0;
    const readBoundedBytes = async (entry: JSZip.JSZipObject): Promise<Uint8Array> => {
      const declared = getZipEntryUncompressedSize(entry);
      if (declared !== null) {
        if (declared > MAX_FIG_SINGLE_ENTRY_BYTES) {
          throw new Error(`Файл ${entry.name} превышает допустимый размер`);
        }
        if (totalUncompressed + declared > MAX_FIG_TOTAL_UNCOMPRESSED_BYTES) {
          throw new Error('Распакованный размер архива .fig превышает лимит 256 МБ');
        }
      }
      const data = await entry.async('uint8array');
      if (data.byteLength > MAX_FIG_SINGLE_ENTRY_BYTES) {
        throw new Error(`Файл ${entry.name} превышает допустимый размер`);
      }
      totalUncompressed += data.byteLength;
      if (totalUncompressed > MAX_FIG_TOTAL_UNCOMPRESSED_BYTES) {
        throw new Error('Распакованный размер архива .fig превышает лимит 256 МБ');
      }
      return data;
    };
    if (!options?.ignoreRoundTrip) {
      const roundTripEntry = zip.file(LOCUS_ROUNDTRIP_FILENAME);
      if (roundTripEntry) {
        const bundle = parseRoundTripBytes(await readBoundedBytes(roundTripEntry));
        if (bundle) {
          const restored = await restoreRoundTripBundle(bundle);
          return { scene: restored, warnings: [], isRoundTrip: true };
        }
      }
    }
    const metaEntry = zip.file('meta.json');
    if (metaEntry) {
      try {
        const meta = JSON.parse(
          new TextDecoder('utf-8').decode(await readBoundedBytes(metaEntry))
        ) as { file_name?: string };
        if (typeof meta.file_name === 'string' && meta.file_name.trim()) {
          docName = meta.file_name.trim();
        }
      } catch (err) {
        if (err instanceof Error && /превышает/i.test(err.message)) {
          throw err;
        }
        // ignore invalid meta.json
      }
    }
    const canvasEntry = zip.file('canvas.fig');
    if (canvasEntry) {
      canvasBytes = await readBoundedBytes(canvasEntry);
    }
    const thumbEntry = zip.file('thumbnail.png');
    if (thumbEntry) {
      thumbnailBytes = await readBoundedBytes(thumbEntry);
    }
    for (const [entryPath, entry] of Object.entries(zip.files)) {
      if (!entry.dir && entryPath.startsWith('images/')) {
        const hash = entryPath.slice('images/'.length).trim().toLowerCase();
        if (hash) {
          imageMap.set(hash, await readBoundedBytes(entry));
        }
      }
    }
  } else {
    canvasBytes = bytes;
  }

  let nodes: FigNode[] = [];
  let blobs: Uint8Array[] = [];
  if (canvasBytes) {
    try {
      const decoded = await parseKiwiFigPayload(canvasBytes);
      nodes = decoded.nodes;
      blobs = decoded.blobs;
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

  // Build guid lookup & parent -> sorted children index (skip REMOVED nodes)
  const nodeMap = new Map<string, FigNode>();
  const childrenMap = new Map<string, FigNode[]>();
  const canvases: FigNode[] = [];

  for (const node of nodes) {
    if (node.phase === 'REMOVED') continue;
    if (node.guid) {
      nodeMap.set(guidKey(node.guid), node);
    }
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

  // Filter out Figma's internal brush/style canvas ("Internal Only Canvas")
  const userCanvases = canvases.filter(
    (c) =>
      c.internalOnly !== true &&
      !/^Internal Only Canvas$/i.test((c.name ?? '').trim()) &&
      (childrenMap.get(guidKey(c.guid))?.length ?? 0) > 0
  );
  const targetCanvases = userCanvases.length > 0 ? userCanvases : canvases.slice(0, 1);

  const ctx: FigConvertContext = {
    nodeMap,
    childrenMap,
    imageMap,
    assetCache: new Map(),
    blobs,
  };

  // Collect top-level screens across user canvases
  const screenEntries: Array<{ canvas: FigNode; screen: FigNode }> = [];
  for (const canvas of targetCanvases) {
    const kids = childrenMap.get(guidKey(canvas.guid)) ?? [];
    for (const n of kids) {
      if (
        n.visible !== false &&
        (n.type === 'FRAME' || n.type === 'SECTION' || n.type === 'COMPONENT' || n.type === 'SYMBOL')
      ) {
        screenEntries.push({ canvas, screen: n });
      }
    }
  }

  const artboards: Artboard[] = [];
  const allLayers: Layer[] = [];

  if (screenEntries.length > 0) {
    const multiCanvas = new Set(screenEntries.map((e) => guidKey(e.canvas.guid))).size > 1;
    let cursorX = 0;

    for (let i = 0; i < screenEntries.length; i += 1) {
      const { canvas, screen } = screenEntries[i];
      const pose = extractNodePose(screen);
      const width = clamp(Math.round(pose.w), 64, 16000);
      const height = clamp(Math.round(pose.h), 64, 16000);
      const abX = cursorX;
      const abY = 0;
      cursorX += width + ARTBOARD_DEFAULT_GAP;

      const bgInfo = extractPaints(screen.fillPaints);
      const rawScreenName = (screen.name ?? '').trim() || `Экран ${i + 1}`;
      const canvasName = (canvas.name ?? '').trim();
      const abName =
        multiCanvas && canvasName ? `${canvasName} / ${rawScreenName}` : rawScreenName;

      artboards.push({
        id: i === 0 ? PRIMARY_ARTBOARD_ID : `artboard_${i + 1}`,
        name: abName,
        x: abX,
        y: abY,
        width,
        height,
        background: bgInfo.solidHex ?? '#ffffff',
      });

      // If screen itself has a background image fill, add it inside the artboard
      if (bgInfo.imageHash || bgInfo.imageThumbHash) {
        const asset = await resolveFigImageAsset(
          ctx,
          bgInfo.imageHash,
          bgInfo.imageThumbHash,
          `${rawScreenName} bg`
        );
        if (asset) {
          allLayers.push({
            id: createLayerId('fig_ab_img'),
            name: `${rawScreenName} (фон)`,
            type: 'image',
            visible: true,
            locked: false,
            x: Number((abX + width / 2).toFixed(2)),
            y: Number((abY + height / 2).toFixed(2)),
            rotation: 0,
            scaleX: Number((width / Math.max(1, asset.naturalWidth)).toFixed(6)),
            scaleY: Number((height / Math.max(1, asset.naturalHeight)).toFixed(6)),
            opacity: 1,
            assetId: asset.id,
            width: asset.naturalWidth,
            height: asset.naturalHeight,
          });
        }
      }

      const screenChildren = childrenMap.get(guidKey(screen.guid)) ?? [];
      for (const child of screenChildren) {
        const mapped = await convertFigNodeToLayer(child, ctx, abX, abY, 0);
        if (mapped) allLayers.push(mapped);
      }
    }
  } else {
    // Loose shapes without top-level screens
    const activeCanvas = targetCanvases[0];
    const topNodes = activeCanvas ? (childrenMap.get(guidKey(activeCanvas.guid)) ?? []) : [];
    let minX = Number.POSITIVE_INFINITY;
    let minY = Number.POSITIVE_INFINITY;
    let maxX = Number.NEGATIVE_INFINITY;
    let maxY = Number.NEGATIVE_INFINITY;
    for (const node of topNodes) {
      const pose = extractNodePose(node);
      minX = Math.min(minX, pose.cx - pose.w / 2);
      minY = Math.min(minY, pose.cy - pose.h / 2);
      maxX = Math.max(maxX, pose.cx + pose.w / 2);
      maxY = Math.max(maxY, pose.cy + pose.h / 2);
    }
    const shiftX = Number.isFinite(minX) && minX < 0 ? -minX + 20 : 0;
    const shiftY = Number.isFinite(minY) && minY < 0 ? -minY + 20 : 0;
    const width = Number.isFinite(maxX)
      ? clamp(Math.round(maxX + shiftX + 40), 64, 16000)
      : 1080;
    const height = Number.isFinite(maxY)
      ? clamp(Math.round(maxY + shiftY + 40), 64, 16000)
      : 1080;

    for (const node of topNodes) {
      const mapped = await convertFigNodeToLayer(node, ctx, shiftX, shiftY, 0);
      if (mapped) allLayers.push(mapped);
    }
    artboards.push({
      id: PRIMARY_ARTBOARD_ID,
      name: activeCanvas?.name?.trim() || 'Экран 1',
      x: 0,
      y: 0,
      width,
      height,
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
