import type { Font } from '@pdf-lib/fontkit';
import { isTauri } from '../platform/io';
import { updateLayers } from './commands/layerCrud';
import { findLayerById } from './layerTree';
import { useEditorStore } from './store';
import type { BuiltinFontFamily, FontFamily, FontStyle } from './types';

export const FONT_FILE_REGEX = /\.(ttf|otf|woff2)$/i;

export interface ImportLocalFontsResult {
  imported: ProjectFontEntry[];
  errors: string[];
  notice: string;
}

export interface BuiltinFontDescriptor {
  family: BuiltinFontFamily;
  label: string;
  files: Record<400 | 700, string>;
  italicFiles?: Record<400 | 700, string>;
}

export interface ProjectFontEntry {
  id: string;
  family: string;
  fileName: string;
  weight: 400 | 700;
  style?: FontStyle;
  mimeType: string;
  bytes: Uint8Array;
}

export interface SystemFontVariant {
  id: string;
  family: string;
  fileName: string;
  weight: 400 | 700;
  style: FontStyle;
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
      const weightsForStyle = new Set(
        entries
          .filter((e) => (e.style ?? 'normal') === style)
          .map((e) => e.weight)
      );
      const bufferCopy = entry.bytes.buffer.slice(
        entry.bytes.byteOffset,
        entry.bytes.byteOffset + entry.bytes.byteLength
      ) as ArrayBuffer;
      const face = new FontFace(entry.family, bufferCopy, {
        weight: weightsForStyle.size > 1 ? String(entry.weight) : '100 900',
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
  weight?: 400 | 700;
  style?: FontStyle;
  id?: string;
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
  const inferredBold =
    (os2?.usWeightClass !== undefined && os2.usWeightClass >= 600) ||
    /bold|semibold|demibold|black|heavy|700|800|900/i.test(
      `${font.subfamilyName ?? ''} ${params.fileName}`
    );
  const weight: 400 | 700 = params.weight ?? (inferredBold ? 700 : 400);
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
  weight?: 400 | 700;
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
  weight: 400 | 700,
  style: FontStyle = 'normal'
): SystemFontVariant | undefined {
  const familyKey = family.trim().toLowerCase();
  let sameStyleFallback: SystemFontVariant | undefined;
  let sameWeightNormalFallback: SystemFontVariant | undefined;
  let anyFallback: SystemFontVariant | undefined;

  for (const variant of systemFonts) {
    if (variant.family.trim().toLowerCase() !== familyKey) continue;
    if (variant.weight === weight && variant.style === style) {
      return variant;
    }
    if (variant.style === style && !sameStyleFallback) {
      sameStyleFallback = variant;
    }
    if (variant.weight === weight && variant.style === 'normal' && !sameWeightNormalFallback) {
      sameWeightNormalFallback = variant;
    }
    if (!anyFallback) {
      anyFallback = variant;
    }
  }
  return sameStyleFallback ?? sameWeightNormalFallback ?? anyFallback;
}

async function registerSystemFontFace(
  variant: SystemFontVariant,
  bytes: Uint8Array
): Promise<void> {
  const familyVariants = systemFonts.filter(
    (v) => v.family.toLowerCase() === variant.family.toLowerCase() && v.style === variant.style
  );
  const uniqueIdsForStyle = new Set(familyVariants.map((v) => v.id));
  const isSingleFileForStyle = uniqueIdsForStyle.size <= 1;
  const faceKey = isSingleFileForStyle
    ? `${variant.id}:${variant.style}:all`
    : `${variant.id}:${variant.weight}:${variant.style}`;

  if (!isBrowserFontLoadingSupported() || loadedSystemFontFaces.has(faceKey)) {
    return;
  }
  loadedSystemFontFaces.add(faceKey);
  try {
    const weightsForStyle = new Set(familyVariants.map((v) => v.weight));
    const bufferCopy = bytes.buffer.slice(
      bytes.byteOffset,
      bytes.byteOffset + bytes.byteLength
    ) as ArrayBuffer;
    const face = new FontFace(variant.family, bufferCopy, {
      weight:
        !isSingleFileForStyle && weightsForStyle.size > 1
          ? String(variant.weight)
          : '100 900',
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
          weight: item.weight >= 600 ? (700 as const) : (400 as const),
          style: item.style === 'italic' ? ('italic' as const) : ('normal' as const),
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
      (entry.style ?? 'normal') === 'italic'
    ) {
      return true;
    }
  }
  for (const variant of systemFonts) {
    if (variant.family.toLowerCase() === familyKey && variant.style === 'italic') {
      return true;
    }
  }
  return false;
}

export function resolveEffectiveFontStyle(
  family: FontFamily,
  style?: FontStyle
): FontStyle {
  return style === 'italic' && hasItalicFont(family) ? 'italic' : 'normal';
}

export function buildCanvasFontString(layer: {
  fontFamily: FontFamily;
  fontWeight: 400 | 700;
  fontStyle?: FontStyle;
  fontSize: number;
}): string {
  const style = resolveEffectiveFontStyle(layer.fontFamily, layer.fontStyle);
  return `${style === 'italic' ? 'italic ' : ''}${layer.fontWeight} ${layer.fontSize}px "${layer.fontFamily}", sans-serif`;
}

export function getProjectFontBytes(
  family: string,
  weight: 400 | 700,
  style: FontStyle = 'normal'
): ProjectFontEntry | undefined {
  const familyKey = family.trim().toLowerCase();
  let sameStyleFallback: ProjectFontEntry | undefined;
  let sameWeightNormalFallback: ProjectFontEntry | undefined;
  let anyFallback: ProjectFontEntry | undefined;

  for (const entry of projectFonts.values()) {
    if (entry.family.toLowerCase() !== familyKey) continue;
    const entryStyle = entry.style ?? 'normal';
    if (entry.weight === weight && entryStyle === style) {
      return entry;
    }
    if (entryStyle === style && !sameStyleFallback) {
      sameStyleFallback = entry;
    }
    if (entry.weight === weight && entryStyle === 'normal' && !sameWeightNormalFallback) {
      sameWeightNormalFallback = entry;
    }
    if (!anyFallback) {
      anyFallback = entry;
    }
  }
  return sameStyleFallback ?? sameWeightNormalFallback ?? anyFallback;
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
  weight: 400 | 700,
  bytes: Uint8Array,
  style: FontStyle = 'normal'
): void {
  fontBytesCache.set(`${family}:${weight}:${style}`, bytes);
}

export function getFontUrl(
  family: FontFamily,
  weight: 400 | 700,
  style: FontStyle = 'normal'
): string {
  const entry = BUILTIN_FONTS.find((font) => font.family === family) ?? BUILTIN_FONTS[0];
  if (style === 'italic' && entry.italicFiles) {
    return entry.italicFiles[weight];
  }
  return entry.files[weight];
}

export async function loadFontBytes(
  family: FontFamily,
  weight: 400 | 700,
  style: FontStyle = 'normal'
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

  const url = getFontUrl(family, weight, effectiveStyle);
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
