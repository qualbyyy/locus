import type { Font } from '@pdf-lib/fontkit';
import { isTauri } from '../platform/io';
import { updateLayers } from './commands/layerCrud';
import { findLayerById } from './layerTree';
import { useEditorStore } from './store';
import type { BuiltinFontFamily, FontFamily, FontStyle, FontWeight, Scene } from './types';
import { flattenLayers } from './layerTree';

export const FONT_FILE_REGEX = /\.(ttf|otf|woff2)$/i;

export const FONT_WEIGHT_LABELS: Record<number, string> = {
  100: 'Thin',
  200: 'ExtraLight',
  300: 'Light',
  400: 'Regular',
  500: 'Medium',
  600: 'SemiBold',
  700: 'Bold',
  800: 'ExtraBold',
  900: 'Black',
};

export function normalizeFontWeight(raw: unknown, fallback = 400): FontWeight {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return Math.max(1, Math.min(1000, Math.round(raw)));
  }
  if (typeof raw === 'string' && raw.trim() !== '') {
    const n = Number(raw);
    if (Number.isFinite(n)) return Math.max(1, Math.min(1000, Math.round(n)));
    const lower = raw.trim().toLowerCase();
    if (lower === 'bold') return 700;
    if (lower === 'normal' || lower === 'regular') return 400;
  }
  return fallback;
}

export function formatFontWeightLabel(weight: number): string {
  const w = normalizeFontWeight(weight);
  return FONT_WEIGHT_LABELS[w] ?? `W${w}`;
}

export interface FontFaceOption {
  key: string;
  label: string;
  weight: FontWeight;
  style: FontStyle;
  fontFaceId?: string;
  source: 'builtin' | 'project' | 'system';
  isVariable?: boolean;
  isOblique?: boolean;
}

export class MissingFontError extends Error {
  constructor(
    public readonly family: string,
    public readonly weight: number,
    public readonly style: FontStyle
  ) {
    super(
      `Шрифт «${family}» (${formatFontWeightLabel(weight)} ${weight}${style === 'italic' ? ' Italic' : ''}) не найден`
    );
    this.name = 'MissingFontError';
  }
}

export interface ImportLocalFontsResult {
  imported: ProjectFontEntry[];
  errors: string[];
  notice: string;
}

export interface BuiltinFontDescriptor {
  family: BuiltinFontFamily;
  label: string;
  files: Partial<Record<FontWeight, string>>;
  italicFiles?: Partial<Record<FontWeight, string>>;
}

export interface ProjectFontEntry {
  id: string;
  family: string;
  fileName: string;
  weight: FontWeight;
  style?: FontStyle;
  isVariable?: boolean;
  wghtMin?: number;
  wghtMax?: number;
  wghtDefault?: number;
  hasItalAxis?: boolean;
  hasSlntAxis?: boolean;
  mimeType: string;
  bytes: Uint8Array;
}

export interface SystemFontVariant {
  id: string;
  family: string;
  fileName: string;
  weight: FontWeight;
  style: FontStyle;
  isVariable?: boolean;
  wghtMin?: number;
  wghtMax?: number;
  wghtDefault?: number;
  hasItalAxis?: boolean;
  hasSlntAxis?: boolean;
}

export const PROJECT_FONT_MAX_BYTES = 10 * 1024 * 1024;

const fontAsset = (file: string): string => {
  const base = import.meta.env.BASE_URL || './';
  return `${base.endsWith('/') ? base : `${base}/`}fonts/${file}`;
};

export const BUILTIN_FONTS: BuiltinFontDescriptor[] = [
  {
    family: 'Lytkin',
    label: 'Lytkin',
    files: {
      400: fontAsset('Lytkin-Regular.ttf'),
      500: fontAsset('Lytkin-Medium.ttf'),
      600: fontAsset('Lytkin-SemiBold.ttf'),
      700: fontAsset('Lytkin-Bold.ttf'),
    },
  },
  {
    family: 'Inter',
    label: 'Inter',
    files: {
      400: fontAsset('Inter-Regular.ttf'),
      700: fontAsset('Inter-Bold.ttf'),
    },
    italicFiles: {
      400: fontAsset('Inter-Italic.ttf'),
      700: fontAsset('Inter-BoldItalic.ttf'),
    },
  },
  {
    family: 'Manrope',
    label: 'Manrope',
    files: {
      400: fontAsset('Manrope-Regular.ttf'),
      700: fontAsset('Manrope-Bold.ttf'),
    },
  },
  {
    family: 'Golos Text',
    label: 'Golos Text',
    files: {
      400: fontAsset('GolosText-Regular.ttf'),
      700: fontAsset('GolosText-Bold.ttf'),
    },
  },
  {
    family: 'Playfair Display',
    label: 'Playfair Display',
    files: {
      400: fontAsset('PlayfairDisplay-Regular.ttf'),
      700: fontAsset('PlayfairDisplay-Bold.ttf'),
    },
    italicFiles: {
      400: fontAsset('PlayfairDisplay-Italic.ttf'),
      700: fontAsset('PlayfairDisplay-BoldItalic.ttf'),
    },
  },
  {
    family: 'JetBrains Mono',
    label: 'JetBrains Mono',
    files: {
      400: fontAsset('JetBrainsMono-Regular.ttf'),
      700: fontAsset('JetBrainsMono-Bold.ttf'),
    },
    italicFiles: {
      400: fontAsset('JetBrainsMono-Italic.ttf'),
      700: fontAsset('JetBrainsMono-BoldItalic.ttf'),
    },
  },
  {
    family: 'Unbounded',
    label: 'Unbounded',
    files: {
      400: fontAsset('Unbounded-Regular.ttf'),
      700: fontAsset('Unbounded-Bold.ttf'),
    },
  },
];

const fontBytesCache = new Map<string, Uint8Array>();
const projectFonts = new Map<string, ProjectFontEntry>();
const loadedFontFaces = new Map<string, FontFace[]>();
const fontListeners = new Set<() => void>();
let systemFonts: SystemFontVariant[] = [];
let systemFontsPromise: Promise<SystemFontVariant[]> | null = null;
const loadedSystemFontFaces = new Set<string>();

let fontIdCounter = 0;

function createProjectFontId(): string {
  if (
    typeof globalThis.crypto !== 'undefined' &&
    typeof globalThis.crypto.randomUUID === 'function'
  ) {
    return `font_${globalThis.crypto.randomUUID().slice(0, 8)}`;
  }
  fontIdCounter += 1;
  return `font_${Date.now().toString(36)}_${fontIdCounter}`;
}

function notifyFontListeners(): void {
  for (const listener of fontListeners) {
    listener();
  }
}

type FontkitCreateFn = (buf: Uint8Array) => Font;
let fontkitCreatePromise: Promise<FontkitCreateFn> | null = null;

async function getFontkitCreate(): Promise<FontkitCreateFn> {
  if (!fontkitCreatePromise) {
    fontkitCreatePromise = import('@pdf-lib/fontkit').then((mod) => {
      const m = mod as unknown as {
        create?: FontkitCreateFn;
        default?: { create?: FontkitCreateFn };
      };
      const fn = m.create ?? m.default?.create;
      if (!fn) {
        throw new Error('fontkit.create недоступен');
      }
      return fn;
    });
  }
  return fontkitCreatePromise;
}

export async function createFontkitFont(bytes: Uint8Array): Promise<Font> {
  const fn = await getFontkitCreate();
  return fn(bytes);
}

function asciiAt(bytes: Uint8Array, offset: number, length: number): string {
  let out = '';
  for (let i = 0; i < length && offset + i < bytes.length; i += 1) {
    out += String.fromCharCode(bytes[offset + i]);
  }
  return out;
}

export function inferFontMimeType(fileName: string, bytes?: Uint8Array): string {
  if (bytes && bytes.length >= 4) {
    const tag = asciiAt(bytes, 0, 4);
    if (tag === 'wOF2') return 'font/woff2';
    if (tag === 'OTTO') return 'font/otf';
    if (
      (bytes[0] === 0x00 && bytes[1] === 0x01 && bytes[2] === 0x00 && bytes[3] === 0x00) ||
      tag === 'true'
    ) {
      return 'font/ttf';
    }
  }
  const ext = fileName.split('.').pop()?.toLowerCase() ?? '';
  if (ext === 'woff2') return 'font/woff2';
  if (ext === 'otf') return 'font/otf';
  return 'font/ttf';
}

export function extensionForFontMime(mimeType: string): string {
  if (mimeType === 'font/woff2') return 'woff2';
  if (mimeType === 'font/otf') return 'otf';
  return 'ttf';
}

function fallbackFamilyFromFileName(fileName: string): string {
  const base = fileName
    .replace(/\.[^.]+$/, '')
    .replace(
      /[-_](regular|bold[-_]?italic|bolditalic|bold|italic|oblique|light|medium|semibold|black|400|700)$/i,
      ''
    )
    .trim();
  return base || 'Custom Font';
}

function isBrowserFontLoadingSupported(): boolean {
  if (
    typeof document === 'undefined' ||
    typeof FontFace === 'undefined' ||
    !('fonts' in document)
  ) {
    return false;
  }
  if (typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent)) {
    return false;
  }
  return true;
}

async function syncBrowserFontFacesForFamily(familyKey: string): Promise<void> {
  if (!isBrowserFontLoadingSupported()) return;

  const existing = loadedFontFaces.get(familyKey);
  if (existing) {
    for (const face of existing) {
      document.fonts.delete(face);
    }
    loadedFontFaces.delete(familyKey);
  }

  const entries = Array.from(projectFonts.values()).filter(
    (entry) => entry.family.toLowerCase() === familyKey
  );
  if (entries.length === 0) return;

  const createdFaces: FontFace[] = [];
  for (const entry of entries) {
    try {
      const style: FontStyle = entry.style ?? 'normal';
      const weightDescriptor =
        entry.isVariable &&
        entry.wghtMin !== undefined &&
        entry.wghtMax !== undefined &&
        entry.wghtMax > entry.wghtMin
          ? `${entry.wghtMin} ${entry.wghtMax}`
          : String(normalizeFontWeight(entry.weight));
      const bufferCopy = entry.bytes.buffer.slice(
        entry.bytes.byteOffset,
        entry.bytes.byteOffset + entry.bytes.byteLength
      ) as ArrayBuffer;
      const face = new FontFace(entry.family, bufferCopy, {
        weight: weightDescriptor,
        style,
      });
      await face.load();
      document.fonts.add(face);
      createdFaces.push(face);
    } catch {
      // Ignore browser decode failures; fontkit outline/AI export still works.
    }
  }
  if (createdFaces.length > 0) {
    loadedFontFaces.set(familyKey, createdFaces);
  }
}

export async function prepareProjectFontEntry(params: {
  bytes: Uint8Array;
  fileName: string;
  family?: string;
  weight?: FontWeight;
  style?: FontStyle;
  id?: string;
  isVariable?: boolean;
  wghtMin?: number;
  wghtMax?: number;
  wghtDefault?: number;
  hasItalAxis?: boolean;
  hasSlntAxis?: boolean;
}): Promise<ProjectFontEntry> {
  if (params.bytes.byteLength > PROJECT_FONT_MAX_BYTES) {
    throw new Error('Файл шрифта превышает ограничение 10 МБ');
  }
  const copy = new Uint8Array(params.bytes.byteLength);
  copy.set(params.bytes);

  const font = await createFontkitFont(copy);
  const nameRecords = (
    font as unknown as {
      name?: {
        records?: {
          preferredFamily?: Record<string, string>;
          fontFamily?: Record<string, string>;
        };
      };
    }
  ).name?.records;
  const preferredFamily =
    nameRecords?.preferredFamily?.en?.trim() ||
    Object.values(nameRecords?.preferredFamily ?? {}).find((v) => typeof v === 'string' && v.trim())?.trim();
  const family =
    params.family?.trim() ||
    preferredFamily ||
    font.familyName?.trim() ||
    fallbackFamilyFromFileName(params.fileName);
  const os2 = font['OS/2'] as
    | {
        usWeightClass?: number;
        fsSelection?: number | { italic?: boolean; oblique?: boolean };
      }
    | undefined;
  const hint = `${font.subfamilyName ?? ''} ${params.fileName}`.toLowerCase();
  const inferredFromName = (): number => {
    if (/\b(black|heavy|900)\b/.test(hint)) return 900;
    if (/\b(extrabold|ultrabold|800)\b/.test(hint)) return 800;
    if (/\b(semibold|demibold|600)\b/.test(hint)) return 600;
    if (/\b(bold|700)\b/.test(hint)) return 700;
    if (/\b(medium|500)\b/.test(hint)) return 500;
    if (/\b(light|300)\b/.test(hint)) return 300;
    if (/\b(extralight|ultralight|200)\b/.test(hint)) return 200;
    if (/\b(thin|hairline|100)\b/.test(hint)) return 100;
    return 400;
  };
  const variationAxes = (
    font as unknown as {
      variationAxes?: Record<string, { min?: number; max?: number; default?: number }>;
    }
  ).variationAxes;
  const wghtAxis = variationAxes?.wght;
  const isVariable =
    params.isVariable ?? Boolean(variationAxes && Object.keys(variationAxes).length > 0);
  const wghtMin =
    params.wghtMin ??
    (typeof wghtAxis?.min === 'number' && Number.isFinite(wghtAxis.min)
      ? Math.max(1, Math.min(1000, Math.round(wghtAxis.min)))
      : undefined);
  const wghtMax =
    params.wghtMax ??
    (typeof wghtAxis?.max === 'number' && Number.isFinite(wghtAxis.max)
      ? Math.max(1, Math.min(1000, Math.round(wghtAxis.max)))
      : undefined);
  const wghtDefault =
    params.wghtDefault ??
    (typeof wghtAxis?.default === 'number' && Number.isFinite(wghtAxis.default)
      ? Math.max(1, Math.min(1000, Math.round(wghtAxis.default)))
      : undefined);
  const hasItalAxis =
    params.hasItalAxis ?? Boolean(variationAxes?.ital && (variationAxes.ital.max ?? 0) > 0);
  const hasSlntAxis =
    params.hasSlntAxis ??
    Boolean(
      variationAxes?.slnt &&
        Math.abs((variationAxes.slnt.max ?? 0) - (variationAxes.slnt.min ?? 0)) > 0.1
    );

  const os2Weight =
    typeof os2?.usWeightClass === 'number' &&
    Number.isFinite(os2.usWeightClass) &&
    os2.usWeightClass > 0
      ? normalizeFontWeight(os2.usWeightClass)
      : undefined;
  const weight: FontWeight =
    params.weight !== undefined
      ? normalizeFontWeight(params.weight)
      : wghtDefault ?? os2Weight ?? inferredFromName();
  const italicAngle = (font as { italicAngle?: number }).italicAngle;
  const fsSelectionItalic =
    typeof os2?.fsSelection === 'number'
      ? (os2.fsSelection & 0x01) !== 0
      : Boolean(os2?.fsSelection?.italic || os2?.fsSelection?.oblique);
  const inferredItalic =
    fsSelectionItalic ||
    (typeof italicAngle === 'number' && Math.abs(italicAngle) > 0.5) ||
    /italic|oblique/i.test(`${font.subfamilyName ?? ''} ${params.fileName}`);
  const style: FontStyle = params.style ?? (inferredItalic ? 'italic' : 'normal');
  const mimeType = inferFontMimeType(params.fileName, copy);

  return {
    id: params.id ?? createProjectFontId(),
    family,
    fileName: params.fileName,
    weight,
    style,
    ...(isVariable ? { isVariable: true } : {}),
    ...(wghtMin !== undefined ? { wghtMin } : {}),
    ...(wghtMax !== undefined ? { wghtMax } : {}),
    ...(wghtDefault !== undefined ? { wghtDefault } : {}),
    ...(hasItalAxis ? { hasItalAxis: true } : {}),
    ...(hasSlntAxis ? { hasSlntAxis: true } : {}),
    mimeType,
    bytes: copy,
  };
}

export async function commitLoadedProjectFonts(entries: ProjectFontEntry[]): Promise<void> {
  clearProjectFonts();
  const families = new Set<string>();
  for (const entry of entries) {
    projectFonts.set(entry.id, entry);
    families.add(entry.family.toLowerCase());
  }
  for (const familyKey of families) {
    await syncBrowserFontFacesForFamily(familyKey);
  }
  notifyFontListeners();
}

export async function registerProjectFontFromBytes(params: {
  bytes: Uint8Array;
  fileName: string;
  family?: string;
  weight?: FontWeight;
  style?: FontStyle;
  id?: string;
}): Promise<ProjectFontEntry> {
  const entry = await prepareProjectFontEntry(params);
  const familyKey = entry.family.toLowerCase();
  const entryStyle = entry.style ?? 'normal';
  for (const [existingId, existing] of projectFonts.entries()) {
    if (
      existing.family.toLowerCase() === familyKey &&
      existing.weight === entry.weight &&
      (existing.style ?? 'normal') === entryStyle
    ) {
      projectFonts.delete(existingId);
    }
  }
  projectFonts.set(entry.id, entry);
  await syncBrowserFontFacesForFamily(familyKey);
  notifyFontListeners();
  return entry;
}

export function getProjectFonts(): ProjectFontEntry[] {
  return Array.from(projectFonts.values());
}

export function getSystemFonts(): SystemFontVariant[] {
  return systemFonts;
}

export function getSystemFontFamilies(): string[] {
  const builtinNames = new Set(BUILTIN_FONTS.map((f) => f.family.toLowerCase()));
  const seen = new Set<string>();
  const out: string[] = [];
  for (const variant of systemFonts) {
    const key = variant.family.trim().toLowerCase();
    if (!key || builtinNames.has(key) || seen.has(key)) continue;
    seen.add(key);
    out.push(variant.family);
  }
  return out.sort((a, b) => a.localeCompare(b, 'ru'));
}

export function setSystemFontsForTest(variants: SystemFontVariant[]): void {
  const builtinNames = new Set(BUILTIN_FONTS.map((f) => f.family.toLowerCase()));
  systemFonts = variants.filter(
    (v) => v.family.trim().length > 0 && !builtinNames.has(v.family.trim().toLowerCase())
  );
  systemFontsPromise = null;
  loadedSystemFontFaces.clear();
  notifyFontListeners();
}

function findSystemFontVariant(
  family: string,
  weight: FontWeight,
  style: FontStyle = 'normal'
): SystemFontVariant | undefined {
  const familyKey = family.trim().toLowerCase();
  const candidates = systemFonts.filter((v) => v.family.trim().toLowerCase() === familyKey);
  if (candidates.length === 0) return undefined;
  const exact = candidates.find((v) => v.weight === weight && v.style === style);
  if (exact) return exact;
  const variableCover = candidates.find(
    (v) =>
      v.style === style &&
      v.isVariable &&
      v.wghtMin !== undefined &&
      v.wghtMax !== undefined &&
      weight >= v.wghtMin &&
      weight <= v.wghtMax
  );
  if (variableCover) return variableCover;
  const sameStyle = candidates
    .filter((v) => v.style === style)
    .sort((a, b) => Math.abs(a.weight - weight) - Math.abs(b.weight - weight));
  if (sameStyle[0]) return sameStyle[0];
  const normalClosest = candidates
    .filter((v) => v.style === 'normal')
    .sort((a, b) => Math.abs(a.weight - weight) - Math.abs(b.weight - weight));
  return normalClosest[0] ?? candidates[0];
}

async function registerSystemFontFace(
  variant: SystemFontVariant,
  bytes: Uint8Array
): Promise<void> {
  const faceKey = `${variant.id}:${variant.weight}:${variant.style}`;
  if (!isBrowserFontLoadingSupported() || loadedSystemFontFaces.has(faceKey)) {
    return;
  }
  loadedSystemFontFaces.add(faceKey);
  try {
    const weightDescriptor =
      variant.isVariable &&
      variant.wghtMin !== undefined &&
      variant.wghtMax !== undefined &&
      variant.wghtMax > variant.wghtMin
        ? `${variant.wghtMin} ${variant.wghtMax}`
        : String(normalizeFontWeight(variant.weight));
    const bufferCopy = bytes.buffer.slice(
      bytes.byteOffset,
      bytes.byteOffset + bytes.byteLength
    ) as ArrayBuffer;
    const face = new FontFace(variant.family, bufferCopy, {
      weight: weightDescriptor,
      style: variant.style,
    });
    await face.load();
    document.fonts.add(face);
  } catch {
    loadedSystemFontFaces.delete(faceKey);
  }
}

async function fetchSystemFontBytes(variant: SystemFontVariant): Promise<Uint8Array> {
  const cacheKey = `system:${variant.id}`;
  const cached = fontBytesCache.get(cacheKey);
  if (cached) {
    await registerSystemFontFace(variant, cached);
    return cached;
  }
  if (!isTauri()) {
    throw new Error(`Системный шрифт «${variant.family}» недоступен в браузере`);
  }
  const { invoke } = await import('@tauri-apps/api/core');
  const raw = await invoke<number[]>('read_system_font_bytes', { fontId: variant.id });
  const bytes = new Uint8Array(raw);
  fontBytesCache.set(cacheKey, bytes);
  await registerSystemFontFace(variant, bytes);
  return bytes;
}

export async function activateSystemFontFamily(family: string): Promise<void> {
  const familyKey = family.trim().toLowerCase();
  const variants = systemFonts.filter((v) => v.family.trim().toLowerCase() === familyKey);
  if (variants.length === 0) return;
  await Promise.allSettled(variants.map((variant) => fetchSystemFontBytes(variant)));
  notifyFontListeners();
}

export async function loadSystemFonts(): Promise<SystemFontVariant[]> {
  if (!isTauri()) return [];
  if (systemFontsPromise) return systemFontsPromise;

  systemFontsPromise = (async () => {
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      const raw = await invoke<
        Array<{
          id: string;
          family: string;
          fileName: string;
          weight: number;
          style: string;
          isVariable?: boolean;
          wghtMin?: number;
          wghtMax?: number;
          wghtDefault?: number;
          hasItalAxis?: boolean;
          hasSlntAxis?: boolean;
        }>
      >('list_system_fonts');

      const builtinNames = new Set(BUILTIN_FONTS.map((f) => f.family.toLowerCase()));
      systemFonts = (Array.isArray(raw) ? raw : [])
        .filter(
          (item) =>
            typeof item?.id === 'string' &&
            typeof item?.family === 'string' &&
            item.family.trim().length > 0 &&
            !builtinNames.has(item.family.trim().toLowerCase())
        )
        .map((item) => ({
          id: item.id,
          family: item.family.trim(),
          fileName: item.fileName || 'font.ttf',
          weight: normalizeFontWeight(item.weight),
          style: item.style === 'italic' ? ('italic' as const) : ('normal' as const),
          ...(item.isVariable ? { isVariable: true } : {}),
          ...(typeof item.wghtMin === 'number' ? { wghtMin: item.wghtMin } : {}),
          ...(typeof item.wghtMax === 'number' ? { wghtMax: item.wghtMax } : {}),
          ...(typeof item.wghtDefault === 'number' ? { wghtDefault: item.wghtDefault } : {}),
          ...(item.hasItalAxis ? { hasItalAxis: true } : {}),
          ...(item.hasSlntAxis ? { hasSlntAxis: true } : {}),
        }));
      notifyFontListeners();
      return systemFonts;
    } catch {
      return systemFonts;
    }
  })();

  return systemFontsPromise;
}

export function hasItalicFont(family: FontFamily): boolean {
  const builtin = BUILTIN_FONTS.find((font) => font.family === family);
  if (builtin) {
    return Boolean(builtin.italicFiles);
  }
  const familyKey = family.trim().toLowerCase();
  for (const entry of projectFonts.values()) {
    if (
      entry.family.toLowerCase() === familyKey &&
      ((entry.style ?? 'normal') === 'italic' || entry.hasItalAxis)
    ) {
      return true;
    }
  }
  for (const variant of systemFonts) {
    if (
      variant.family.toLowerCase() === familyKey &&
      (variant.style === 'italic' || variant.hasItalAxis)
    ) {
      return true;
    }
  }
  return false;
}

/** Honest list of really available font faces (no faux weights or fake italics). */
export function getAvailableFontFaces(family: FontFamily): FontFaceOption[] {
  const byKey = new Map<string, FontFaceOption>();
  const addOption = (opt: FontFaceOption) => {
    const dedup = `${opt.weight}:${opt.style}`;
    if (!byKey.has(dedup)) byKey.set(dedup, opt);
  };
  const addVariableStops = (
    min: number,
    max: number,
    style: FontStyle,
    baseWeight: number,
    source: FontFaceOption['source'],
    fontFaceId?: string,
    hasItal?: boolean,
    hasSlnt?: boolean
  ) => {
    const stops = new Set<number>([baseWeight]);
    for (let w = 100; w <= 900; w += 100) {
      if (w >= min && w <= max) stops.add(w);
    }
    for (const w of stops) {
      const styleLabel = style === 'italic' ? ' Italic' : '';
      addOption({
        key: `${w}:${style}`,
        label: `${formatFontWeightLabel(w)} ${w}${styleLabel}`,
        weight: w,
        style,
        fontFaceId,
        source,
        isVariable: true,
        ...(hasSlnt && !hasItal && style === 'italic' ? { isOblique: true } : {}),
      });
    }
  };

  const familyKey = family.trim().toLowerCase();
  // Project fonts win over builtin/system faces for same weight+style
  for (const entry of projectFonts.values()) {
    if (entry.family.toLowerCase() !== familyKey) continue;
    const style: FontStyle = entry.style ?? 'normal';
    if (entry.isVariable && entry.wghtMin !== undefined && entry.wghtMax !== undefined && entry.wghtMax > entry.wghtMin) {
      addVariableStops(entry.wghtMin, entry.wghtMax, style, entry.weight, 'project', entry.id, entry.hasItalAxis, entry.hasSlntAxis);
      if (entry.hasItalAxis) {
        addVariableStops(entry.wghtMin, entry.wghtMax, 'italic', entry.weight, 'project', entry.id, true, entry.hasSlntAxis);
      }
    } else {
      addOption({
        key: `${entry.weight}:${style}`,
        label: `${formatFontWeightLabel(entry.weight)} ${entry.weight}${style === 'italic' ? ' Italic' : ''}`,
        weight: entry.weight,
        style,
        fontFaceId: entry.id,
        source: 'project',
        isVariable: entry.isVariable,
      });
    }
  }

  const builtin = BUILTIN_FONTS.find((f) => f.family.toLowerCase() === familyKey);
  if (builtin) {
    for (const wStr of Object.keys(builtin.files)) {
      const w = Number(wStr);
      if (builtin.files[w]) {
        addOption({
          key: `${w}:normal`,
          label: `${formatFontWeightLabel(w)} ${w}`,
          weight: w,
          style: 'normal',
          source: 'builtin',
        });
      }
    }
    if (builtin.italicFiles) {
      for (const wStr of Object.keys(builtin.italicFiles)) {
        const w = Number(wStr);
        if (builtin.italicFiles[w]) {
          addOption({
            key: `${w}:italic`,
            label: `${formatFontWeightLabel(w)} ${w} Italic`,
            weight: w,
            style: 'italic',
            source: 'builtin',
          });
        }
      }
    }
  }

  for (const variant of systemFonts) {
    if (variant.family.toLowerCase() !== familyKey) continue;
    if (variant.isVariable && variant.wghtMin !== undefined && variant.wghtMax !== undefined && variant.wghtMax > variant.wghtMin) {
      addVariableStops(variant.wghtMin, variant.wghtMax, variant.style, variant.weight, 'system', variant.id, variant.hasItalAxis, variant.hasSlntAxis);
      if (variant.hasItalAxis) {
        addVariableStops(variant.wghtMin, variant.wghtMax, 'italic', variant.weight, 'system', variant.id, true, variant.hasSlntAxis);
      }
    } else {
      addOption({
        key: `${variant.weight}:${variant.style}`,
        label: `${formatFontWeightLabel(variant.weight)} ${variant.weight}${variant.style === 'italic' ? ' Italic' : ''}`,
        weight: variant.weight,
        style: variant.style,
        fontFaceId: variant.id,
        source: 'system',
        isVariable: variant.isVariable,
      });
    }
  }

  return Array.from(byKey.values()).sort((a, b) => {
    if (a.style !== b.style) return a.style === 'normal' ? -1 : 1;
    return a.weight - b.weight;
  });
}

export function resolveEffectiveFontStyle(
  family: FontFamily,
  style?: FontStyle
): FontStyle {
  return style === 'italic' && hasItalicFont(family) ? 'italic' : 'normal';
}

export function buildCanvasFontString(layer: {
  fontFamily: FontFamily;
  fontWeight: FontWeight;
  fontStyle?: FontStyle;
  fontSize: number;
}): string {
  const style = resolveEffectiveFontStyle(layer.fontFamily, layer.fontStyle);
  return `${style === 'italic' ? 'italic ' : ''}${normalizeFontWeight(layer.fontWeight)} ${layer.fontSize}px "${layer.fontFamily}", sans-serif`;
}

export function getProjectFontBytes(
  family: string,
  weight: FontWeight,
  style: FontStyle = 'normal'
): ProjectFontEntry | undefined {
  const familyKey = family.trim().toLowerCase();
  const candidates = Array.from(projectFonts.values()).filter(
    (e) => e.family.toLowerCase() === familyKey
  );
  if (candidates.length === 0) return undefined;
  const exact = candidates.find(
    (e) => e.weight === weight && (e.style ?? 'normal') === style
  );
  if (exact) return exact;
  const variableCover = candidates.find(
    (e) =>
      (e.style ?? 'normal') === style &&
      e.isVariable &&
      e.wghtMin !== undefined &&
      e.wghtMax !== undefined &&
      weight >= e.wghtMin &&
      weight <= e.wghtMax
  );
  if (variableCover) return variableCover;
  const sameStyle = candidates
    .filter((e) => (e.style ?? 'normal') === style)
    .sort((a, b) => Math.abs(a.weight - weight) - Math.abs(b.weight - weight));
  if (sameStyle[0]) return sameStyle[0];
  const normalClosest = candidates
    .filter((e) => (e.style ?? 'normal') === 'normal')
    .sort((a, b) => Math.abs(a.weight - weight) - Math.abs(b.weight - weight));
  return normalClosest[0] ?? candidates[0];
}

export function removeProjectFont(id: string): void {
  const existing = projectFonts.get(id);
  if (!existing) return;
  projectFonts.delete(id);
  void syncBrowserFontFacesForFamily(existing.family.toLowerCase());
  notifyFontListeners();
}

export function removeProjectFontFamily(family: string): void {
  const familyKey = family.trim().toLowerCase();
  let removed = false;
  for (const [id, entry] of projectFonts.entries()) {
    if (entry.family.toLowerCase() === familyKey) {
      projectFonts.delete(id);
      removed = true;
    }
  }
  if (!removed) return;
  void syncBrowserFontFacesForFamily(familyKey);
  notifyFontListeners();
}

export function clearProjectFonts(): void {
  if (projectFonts.size === 0 && loadedFontFaces.size === 0) return;
  projectFonts.clear();
  if (typeof document !== 'undefined' && 'fonts' in document) {
    for (const faces of loadedFontFaces.values()) {
      for (const face of faces) {
        document.fonts.delete(face);
      }
    }
  }
  loadedFontFaces.clear();
  notifyFontListeners();
}

export function subscribeFonts(listener: () => void): () => void {
  fontListeners.add(listener);
  return () => {
    fontListeners.delete(listener);
  };
}

export function primeFontBytesCache(
  family: FontFamily,
  weight: FontWeight,
  bytes: Uint8Array,
  style: FontStyle = 'normal'
): void {
  fontBytesCache.set(`${family}:${weight}:${style}`, bytes);
}

export function findBuiltinFontUrl(
  family: FontFamily,
  weight: FontWeight,
  style: FontStyle = 'normal'
): string | null {
  const entry = BUILTIN_FONTS.find(
    (font) => font.family.toLowerCase() === family.trim().toLowerCase()
  );
  if (!entry) return null;
  const map = style === 'italic' && entry.italicFiles ? entry.italicFiles : entry.files;
  if (map[weight]) return map[weight]!;
  const available = Object.keys(map).map(Number).filter((w) => Boolean(map[w]));
  if (available.length === 0) return null;
  available.sort((a, b) => Math.abs(a - weight) - Math.abs(b - weight));
  return map[available[0]] ?? null;
}

export function getFontUrl(
  family: FontFamily,
  weight: FontWeight,
  style: FontStyle = 'normal'
): string {
  return (
    findBuiltinFontUrl(family, weight, style) ??
    BUILTIN_FONTS[0].files[400] ??
    fontAsset('Lytkin-Regular.ttf')
  );
}

export interface UsedFontRequest {
  family: string;
  weight: FontWeight;
  style: FontStyle;
}

export function collectUsedSceneFonts(scene: Scene): UsedFontRequest[] {
  const map = new Map<string, UsedFontRequest>();
  const add = (family: string | undefined, weight: number | undefined, style?: FontStyle) => {
    if (!family || !family.trim()) return;
    const w = normalizeFontWeight(weight);
    const s: FontStyle = style === 'italic' ? 'italic' : 'normal';
    const key = `${family.trim().toLowerCase()}:${w}:${s}`;
    if (!map.has(key)) map.set(key, { family: family.trim(), weight: w, style: s });
  };
  const scanLayers = (layers: Scene['layers']) => {
    for (const layer of flattenLayers(layers)) {
      if (layer.type !== 'text') continue;
      add(layer.fontFamily, layer.fontWeight, layer.fontStyle);
      for (const span of layer.spans ?? []) {
        add(span.fontFamily ?? layer.fontFamily, span.fontWeight ?? layer.fontWeight, span.fontStyle ?? layer.fontStyle);
      }
    }
  };
  scanLayers(scene.layers);
  for (const style of scene.textStyles ?? []) {
    add(style.fontFamily, style.fontWeight, style.fontStyle);
  }
  for (const snap of scene.snapshots ?? []) {
    scanLayers(snap.data.layers);
    for (const style of snap.data.textStyles ?? []) {
      add(style.fontFamily, style.fontWeight, style.fontStyle);
    }
  }
  return Array.from(map.values());
}

/**
 * Ensures every system font used anywhere in the scene is embedded into `projectFonts`
 * before saving `.locus` so files open identically on other PCs (e.g. college PCs).
 */
export async function ensureSceneFontsEmbedded(scene: Scene): Promise<{
  embeddedCount: number;
  missing: UsedFontRequest[];
}> {
  const used = collectUsedSceneFonts(scene);
  const builtinNames = new Set(BUILTIN_FONTS.map((f) => f.family.toLowerCase()));
  let embeddedCount = 0;
  const missing: UsedFontRequest[] = [];

  for (const req of used) {
    if (builtinNames.has(req.family.toLowerCase())) continue;
    const existing = getProjectFontBytes(req.family, req.weight, req.style);
    if (existing && (existing.weight === req.weight || existing.isVariable)) {
      continue;
    }
    if (isTauri() && systemFonts.length === 0) {
      await loadSystemFonts();
    }
    const sys = findSystemFontVariant(req.family, req.weight, req.style);
    if (sys) {
      try {
        const bytes = await fetchSystemFontBytes(sys);
        const already = Array.from(projectFonts.values()).some(
          (e) =>
            e.family.toLowerCase() === sys.family.toLowerCase() &&
            e.weight === sys.weight &&
            (e.style ?? 'normal') === sys.style
        );
        if (!already) {
          await registerProjectFontFromBytes({
            bytes,
            fileName: sys.fileName,
            family: sys.family,
            weight: sys.weight,
            style: sys.style,
          });
          embeddedCount += 1;
        }
        continue;
      } catch {
        // Fall through to missing list
      }
    }
    if (!existing) missing.push(req);
  }
  return { embeddedCount, missing };
}

export async function loadFontBytes(
  family: FontFamily,
  weight: FontWeight,
  style: FontStyle = 'normal',
  opts?: { strict?: boolean }
): Promise<Uint8Array> {
  const effectiveStyle = resolveEffectiveFontStyle(family, style);
  const projectEntry = getProjectFontBytes(family, weight, effectiveStyle);
  if (projectEntry) {
    return projectEntry.bytes;
  }

  const key = `${family}:${weight}:${effectiveStyle}`;
  const cached = fontBytesCache.get(key);
  if (cached) {
    return cached;
  }

  if (isTauri() && systemFonts.length === 0) {
    const isBuiltin = BUILTIN_FONTS.some(
      (f) => f.family.toLowerCase() === family.trim().toLowerCase()
    );
    if (!isBuiltin) {
      await loadSystemFonts();
    }
  }

  const systemVariant = findSystemFontVariant(family, weight, effectiveStyle);
  if (systemVariant) {
    const bytes = await fetchSystemFontBytes(systemVariant);
    fontBytesCache.set(key, bytes);
    return bytes;
  }

  const builtinUrl = findBuiltinFontUrl(family, weight, effectiveStyle);
  if (!builtinUrl && opts?.strict) {
    throw new MissingFontError(family, weight, effectiveStyle);
  }
  const url = builtinUrl ?? getFontUrl(family, weight, effectiveStyle);
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(
      `Не удалось загрузить шрифт ${family} (${weight}${effectiveStyle === 'italic' ? ' italic' : ''}): ${response.status}`
    );
  }
  const bytes = new Uint8Array(await response.arrayBuffer());
  fontBytesCache.set(key, bytes);
  return bytes;
}

export async function preloadBuiltinFonts(): Promise<void> {
  if (typeof document === 'undefined' || !('fonts' in document)) {
    return;
  }

  const loads = BUILTIN_FONTS.flatMap((font) => [
    document.fonts.load(`400 16px "${font.family}"`),
    document.fonts.load(`700 16px "${font.family}"`),
    ...(font.italicFiles
      ? [
          document.fonts.load(`italic 400 16px "${font.family}"`),
          document.fonts.load(`italic 700 16px "${font.family}"`),
        ]
      : []),
  ]);

  await Promise.allSettled(loads);
}

function formatImportedFontsNotice(entries: ProjectFontEntry[]): string {
  if (entries.length === 0) return '';
  const families = Array.from(new Set(entries.map((e) => e.family)));
  if (families.length === 1) {
    return entries.length > 1
      ? `Шрифт «${families[0]}» загружен (начертаний: ${entries.length})`
      : `Шрифт «${families[0]}» загружен`;
  }
  const preview = families.slice(0, 3).join(', ');
  const suffix = families.length > 3 ? '…' : '';
  return `Загружено шрифтов: ${families.length} (${preview}${suffix})`;
}

export function applyImportedFontsToSelection(entries: ProjectFontEntry[]): string {
  if (entries.length === 0) return '';
  const primary = entries[0];
  const st = useEditorStore.getState();
  const textIds = st.selectedIds.filter((id) => {
    const layer = findLayerById(st.scene.layers, id);
    return layer?.type === 'text' && !layer.locked;
  });
  if (textIds.length > 0) {
    const hasNormal = entries.some(
      (e) => e.family === primary.family && (e.style ?? 'normal') === 'normal'
    );
    updateLayers(textIds, (l) => {
      if (l.type !== 'text') return l;
      const nextStyle =
        !hasNormal && primary.style === 'italic'
          ? 'italic'
          : resolveEffectiveFontStyle(primary.family, l.fontStyle);
      return { ...l, fontFamily: primary.family, fontStyle: nextStyle };
    });
  }

  return formatImportedFontsNotice(entries);
}

export async function importLocalFontEntries(
  files: Array<{ name: string; bytes: Uint8Array }>,
  options?: { applyToSelection?: boolean }
): Promise<ImportLocalFontsResult> {
  const fontFiles = files.filter((f) => FONT_FILE_REGEX.test(f.name));
  if (fontFiles.length === 0) {
    return { imported: [], errors: [], notice: '' };
  }

  const imported: ProjectFontEntry[] = [];
  const errors: string[] = [];

  for (const file of fontFiles) {
    try {
      const entry = await registerProjectFontFromBytes({
        bytes: file.bytes,
        fileName: file.name,
      });
      imported.push(entry);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'не удалось прочитать файл';
      errors.push(`${file.name}: ${msg}`);
    }
  }

  const notice =
    imported.length > 0
      ? options?.applyToSelection === false
        ? formatImportedFontsNotice(imported)
        : applyImportedFontsToSelection(imported)
      : '';

  return { imported, errors, notice };
}
