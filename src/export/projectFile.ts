import JSZip from 'jszip';
import { getSceneArtboards } from '../core/artboards';
import {
  commitLoadedAssets,
  disposePreparedAssets,
  getAllAssets,
  prepareAssetFromBytes,
  type PreparedAsset,
} from '../core/assets';
import { loadScene } from '../core/commands';
import {
  commitLoadedProjectFonts,
  extensionForFontMime,
  getProjectFonts,
  prepareProjectFontEntry,
  type ProjectFontEntry,
} from '../core/fonts';
import { flattenLayers, mapLayerTree } from '../core/layerTree';
import { isFullImageCrop, normalizeImageCrop } from '../core/math';
import { getEffectiveWorkTelemetry, useEditorStore } from '../core/store';
import type {
  Artboard,
  CompositionOverlay,
  FontStyle,
  ImageCrop,
  Layer,
  Scene,
  SceneSnapshot,
  WorkTelemetry,
} from '../core/types';
import { useReviewStore } from '../education/reviewStore';
import { useTaskStore } from '../education/taskStore';
import type { SubmissionMetadata } from '../education/taskTypes';

export const LOCUS_SCENE_ENTRY = 'scene.json';
export const LOCUS_SUBMISSION_ENTRY = 'submission.json';
export const LOCUS_ASSET_DIR = 'assets';
export const LOCUS_FONT_DIR = 'fonts';
export const LOCUS_FONT_MANIFEST = 'fonts/manifest.json';
export const LOCUS_SNAPSHOT_DIR = 'snapshots';
export const LOCUS_SNAPSHOT_MANIFEST = 'snapshots/manifest.json';

const MAX_ZIP_ENTRIES = 2000;
const MAX_SINGLE_ENTRY_BYTES = 64 * 1024 * 1024;
const MAX_TOTAL_UNCOMPRESSED_BYTES = 256 * 1024 * 1024;
const MAX_LAYER_DEPTH = 64;

function getZipEntryUncompressedSize(entry: JSZip.JSZipObject): number | null {
  const data = (entry as unknown as { _data?: { uncompressedSize?: unknown } })._data;
  const size = data?.uncompressedSize;
  return typeof size === 'number' && Number.isFinite(size) && size >= 0 ? size : null;
}

interface StoredFontManifestEntry {
  id: string;
  family: string;
  fileName: string;
  weight: number;
  style?: FontStyle;
  isVariable?: boolean;
  wghtMin?: number;
  wghtMax?: number;
  wghtDefault?: number;
  hasItalAxis?: boolean;
  hasSlntAxis?: boolean;
  mimeType: string;
  entryName: string;
}

/** ID картинок, на которые реально ссылаются ImageLayer и InstanceOverride (включая вложенные и снимки). */
export function collectUsedAssetIds(scene: Scene): Set<string> {
  const used = new Set<string>();
  const scan = (layers: Layer[]) => {
    for (const layer of flattenLayers(layers)) {
      if (layer.type === 'image' && layer.assetId) {
        used.add(layer.assetId);
      } else if (layer.type === 'instance' && layer.overrides) {
        for (const ov of Object.values(layer.overrides)) {
          if (ov?.assetId) used.add(ov.assetId);
        }
      }
    }
  };
  scan(scene.layers);
  if (scene.snapshots) {
    for (const snap of scene.snapshots) {
      scan(snap.data.layers);
    }
  }
  return used;
}

function extensionForMime(mimeType: string): string {
  switch (mimeType) {
    case 'image/jpeg':
      return 'jpg';
    case 'image/webp':
      return 'webp';
    case 'image/svg+xml':
      return 'svg';
    case 'image/png':
    default:
      return 'png';
  }
}

function mimeForExtension(ext: string): string {
  switch (ext.toLowerCase()) {
    case 'jpg':
    case 'jpeg':
      return 'image/jpeg';
    case 'webp':
      return 'image/webp';
    case 'svg':
      return 'image/svg+xml';
    case 'png':
    default:
      return 'image/png';
  }
}

/** Копия сцены без служебных полей, которые не входят в формат (`version: 1`). */
function sanitizeScene(scene: Scene): Scene {
  return {
    version: 1,
    name: scene.name,
    width: scene.width,
    height: scene.height,
    dpi: scene.dpi,
    background: scene.background,
    ...(scene.unit !== undefined ? { unit: scene.unit } : {}),
    ...(scene.print !== undefined ? { print: scene.print } : {}),
    ...(scene.swatches && scene.swatches.length > 0 ? { swatches: scene.swatches } : {}),
    ...(scene.colorStyles && scene.colorStyles.length > 0
      ? { colorStyles: scene.colorStyles }
      : {}),
    ...(scene.textStyles && scene.textStyles.length > 0
      ? { textStyles: scene.textStyles }
      : {}),
    ...(scene.artboards && scene.artboards.length > 0
      ? { artboards: scene.artboards }
      : {}),
    ...(scene.guides && scene.guides.length > 0 ? { guides: scene.guides } : {}),
    ...(scene.reviewPins !== undefined ? { reviewPins: scene.reviewPins } : {}),
    ...(scene.telemetry !== undefined ? { telemetry: scene.telemetry } : {}),
    layers: scene.layers,
  };
}

function isValidWorkTelemetry(value: unknown): value is WorkTelemetry {
  if (!value || typeof value !== 'object') return false;
  const t = value as Partial<WorkTelemetry>;
  return (
    isFiniteNum(t.activeSeconds) &&
    t.activeSeconds >= 0 &&
    isFiniteNum(t.commandCount) &&
    t.commandCount >= 0 &&
    typeof t.importedExternalVector === 'boolean'
  );
}

function isValidLayoutGrid(grid: unknown): boolean {
  if (!grid || typeof grid !== 'object') return false;
  const g = grid as Record<string, unknown>;
  return (
    typeof g.enabled === 'boolean' &&
    isFiniteNum(g.columns) &&
    g.columns >= 1 &&
    g.columns <= 24 &&
    isFiniteNum(g.gutter) &&
    g.gutter >= 0 &&
    isFiniteNum(g.marginX) &&
    g.marginX >= 0 &&
    isFiniteNum(g.marginY) &&
    g.marginY >= 0 &&
    typeof g.color === 'string'
  );
}

function isValidFoldLine(value: unknown): boolean {
  if (!value || typeof value !== 'object') return false;
  const f = value as { axis?: unknown; offsetMm?: unknown };
  return (
    (f.axis === 'x' || f.axis === 'y') &&
    isFiniteNum(f.offsetMm) &&
    f.offsetMm > 0 &&
    f.offsetMm <= 5000
  );
}

function isValidCompositionOverlay(value: unknown): value is CompositionOverlay {
  return (
    value === 'none' ||
    value === 'thirds' ||
    value === 'golden' ||
    value === 'diagonals'
  );
}

function isValidImageCrop(value: unknown): value is ImageCrop {
  if (!value || typeof value !== 'object') return false;
  const c = value as Partial<ImageCrop>;
  return (
    isFiniteNum(c.x) &&
    isFiniteNum(c.y) &&
    isFiniteNum(c.width) &&
    isFiniteNum(c.height)
  );
}

function isValidArtboard(ab: unknown): ab is Artboard {
  if (!ab || typeof ab !== 'object') return false;
  const a = ab as Partial<Artboard>;
  return (
    typeof a.id === 'string' &&
    a.id.length > 0 &&
    typeof a.name === 'string' &&
    typeof a.x === 'number' &&
    Number.isFinite(a.x) &&
    typeof a.y === 'number' &&
    Number.isFinite(a.y) &&
    typeof a.width === 'number' &&
    Number.isFinite(a.width) &&
    a.width > 0 &&
    typeof a.height === 'number' &&
    Number.isFinite(a.height) &&
    a.height > 0 &&
    typeof a.background === 'string' &&
    (a.layoutGrid === undefined || isValidLayoutGrid(a.layoutGrid)) &&
    (a.foldLines === undefined ||
      (Array.isArray(a.foldLines) &&
        a.foldLines.length <= 32 &&
        a.foldLines.every(isValidFoldLine))) &&
    (a.compositionOverlay === undefined ||
      isValidCompositionOverlay(a.compositionOverlay))
  );
}

function isSafeArchivePath(path: string): boolean {
  if (!path || path.length > 260) return false;
  if (path.startsWith('/') || path.includes('\\') || path.includes('\0')) return false;
  const parts = path.split('/');
  return parts.every((part) => part.length > 0 && part !== '.' && part !== '..');
}

function isSafeArchiveId(id: string): boolean {
  return (
    id.length > 0 &&
    id.length <= 128 &&
    !id.includes('/') &&
    !id.includes('\\') &&
    !id.includes('..') &&
    !id.includes('\0')
  );
}

function isFiniteNum(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

function validTextFormat(value: { underline?: unknown; textTransform?: unknown }) {
  return (value.underline === undefined || typeof value.underline === 'boolean') &&
    (value.textTransform === undefined || value.textTransform === 'none' ||
      value.textTransform === 'uppercase' || value.textTransform === 'lowercase');
}

function isValidLayerNode(value: unknown, depth: number): value is Layer {
  if (depth > MAX_LAYER_DEPTH || !value || typeof value !== 'object') return false;
  const l = value as Partial<Layer>;
  if (
    typeof l.id !== 'string' ||
    l.id.length === 0 ||
    typeof l.name !== 'string' ||
    typeof l.visible !== 'boolean' ||
    typeof l.locked !== 'boolean' ||
    !isFiniteNum(l.x) ||
    !isFiniteNum(l.y) ||
    !isFiniteNum(l.rotation) ||
    !isFiniteNum(l.scaleX) ||
    !isFiniteNum(l.scaleY) ||
    !isFiniteNum(l.opacity)
  ) {
    return false;
  }
  switch (l.type) {
    case 'path':
      return Array.isArray(l.subpaths);
    case 'text':
      return (
        typeof l.content === 'string' &&
        isFiniteNum(l.fontSize) &&
        l.fontSize > 0 &&
        typeof l.fontFamily === 'string' && validTextFormat(l) &&
        (l.boxWidth === undefined || (isFiniteNum(l.boxWidth) && l.boxWidth > 0)) &&
        (l.boxHeight === undefined || (isFiniteNum(l.boxHeight) && l.boxHeight > 0)) &&
        (l.spans === undefined || (Array.isArray(l.spans) && l.spans.every(span =>
          span && Number.isInteger(span.start) && Number.isInteger(span.end) &&
          span.start >= 0 && span.end > span.start && span.end <= l.content!.length &&
          validTextFormat(span) && (span.fontFamily === undefined || typeof span.fontFamily === 'string') &&
          (span.fontWeight === undefined || isFiniteNum(span.fontWeight)) &&
          (span.fontSize === undefined || (isFiniteNum(span.fontSize) && span.fontSize > 0)) &&
          (span.letterSpacing === undefined || isFiniteNum(span.letterSpacing)) &&
          (span.fontStyle === undefined || span.fontStyle === 'normal' || span.fontStyle === 'italic')
        )))
      );
    case 'image':
      return (
        typeof l.assetId === 'string' &&
        l.assetId.length > 0 &&
        isFiniteNum(l.width) &&
        l.width > 0 &&
        isFiniteNum(l.height) &&
        l.height > 0 &&
        (l.crop === undefined || isValidImageCrop(l.crop))
      );
    case 'group':
      return (
        Array.isArray(l.children) &&
        l.children.every((child) => isValidLayerNode(child, depth + 1))
      );
    case 'frame':
      return (
        isFiniteNum(l.width) &&
        l.width > 0 &&
        isFiniteNum(l.height) &&
        l.height > 0 &&
        Array.isArray(l.children) &&
        l.children.every((child) => isValidLayerNode(child, depth + 1))
      );
    case 'instance':
      return (
        typeof l.masterId === 'string' &&
        l.masterId.length > 0 &&
        isFiniteNum(l.width) &&
        l.width > 0 &&
        isFiniteNum(l.height) &&
        l.height > 0 &&
        Array.isArray(l.children) &&
        l.children.every((child) => isValidLayerNode(child, depth + 1))
      );
    default:
      return false;
  }
}

export function isValidScene(value: unknown): value is Scene {
  if (!value || typeof value !== 'object') return false;
  const s = value as Partial<Scene>;
  if (
    s.version !== 1 ||
    typeof s.name !== 'string' ||
    typeof s.width !== 'number' ||
    !Number.isFinite(s.width) ||
    s.width <= 0 ||
    typeof s.height !== 'number' ||
    !Number.isFinite(s.height) ||
    s.height <= 0 ||
    typeof s.dpi !== 'number' ||
    !Number.isFinite(s.dpi) ||
    s.dpi <= 0 ||
    typeof s.background !== 'string' ||
    !Array.isArray(s.layers) ||
    !s.layers.every((layer) => isValidLayerNode(layer, 0))
  ) {
    return false;
  }
  if (
    s.artboards !== undefined &&
    (!Array.isArray(s.artboards) || !s.artboards.every(isValidArtboard))
  ) {
    return false;
  }
  if (
    s.guides !== undefined &&
    (!Array.isArray(s.guides) ||
      !s.guides.every(
        (g) =>
          Boolean(g) &&
          typeof g === 'object' &&
          typeof g.id === 'string' &&
          g.id.length > 0 &&
          (g.orientation === 'horizontal' || g.orientation === 'vertical') &&
          typeof g.position === 'number' &&
          Number.isFinite(g.position) &&
          (g.artboardId === undefined ||
            (typeof g.artboardId === 'string' && g.artboardId.length > 0))
      ))
  ) {
    return false;
  }
  if (
    s.unit !== undefined &&
    s.unit !== 'px' &&
    s.unit !== 'mm' &&
    s.unit !== 'cm'
  ) {
    return false;
  }
  if (s.print !== undefined) {
    if (!s.print || typeof s.print !== 'object') return false;
    const p = s.print as Partial<NonNullable<Scene['print']>>;
    if (
      !isFiniteNum(p.bleedMm) ||
      p.bleedMm < 0 ||
      !isFiniteNum(p.safeMarginMm) ||
      p.safeMarginMm < 0 ||
      (p.colorMode !== 'rgb' && p.colorMode !== 'cmyk')
    ) {
      return false;
    }
  }
  if (s.swatches !== undefined) {
    if (
      !Array.isArray(s.swatches) ||
      !s.swatches.every((sw) => {
        if (!sw || typeof sw !== 'object') return false;
        const item = sw as unknown as Record<string, unknown>;
        return (
          typeof item.id === 'string' &&
          item.id.length > 0 &&
          typeof item.name === 'string' &&
          typeof item.color === 'string' &&
          typeof item.global === 'boolean'
        );
      })
    ) {
      return false;
    }
  }
  if (s.telemetry !== undefined && !isValidWorkTelemetry(s.telemetry)) {
    return false;
  }
  return true;
}

function isValidReviewPinNote(value: unknown): boolean {
  if (!value || typeof value !== 'object') return false;
  const n = value as Record<string, unknown>;
  return (
    typeof n.id === 'string' &&
    n.id.length > 0 &&
    isFiniteNum(n.x) &&
    isFiniteNum(n.y) &&
    typeof n.text === 'string' &&
    typeof n.createdAt === 'string'
  );
}

export function isValidSubmissionMetadata(value: unknown): value is SubmissionMetadata {
  if (!value || typeof value !== 'object') return false;
  const obj = value as Record<string, unknown>;
  if (obj.version !== 1) return false;
  if (typeof obj.studentName !== 'string' || !obj.studentName.trim()) return false;
  if (typeof obj.studentGroup !== 'string') return false;
  if (typeof obj.workTitle !== 'string' || !obj.workTitle.trim()) return false;
  if (typeof obj.submittedAt !== 'string' || !obj.submittedAt.trim()) return false;
  if (obj.telemetry !== undefined && !isValidWorkTelemetry(obj.telemetry)) return false;
  if (
    obj.reviewStatus !== undefined &&
    obj.reviewStatus !== 'pending' &&
    obj.reviewStatus !== 'approved' &&
    obj.reviewStatus !== 'rework'
  ) {
    return false;
  }
  if (
    obj.reviewNotes !== undefined &&
    (!Array.isArray(obj.reviewNotes) ||
      obj.reviewNotes.length > 200 ||
      !obj.reviewNotes.every(isValidReviewPinNote))
  ) {
    return false;
  }
  if (!obj.techStats || typeof obj.techStats !== 'object') return false;
  const stats = obj.techStats as Record<string, unknown>;
  return (
    typeof stats.widthPx === 'number' &&
    typeof stats.heightPx === 'number' &&
    typeof stats.dpi === 'number'
  );
}

/**
 * Сериализует проект в `.locus` (ZIP): `scene.json`, используемые ассеты, шрифты и опциональные метаданные сдачи.
 */
export async function packSceneResourcesToZip(
  zip: JSZip,
  scene: Scene
): Promise<void> {
  const usedIds = collectUsedAssetIds(scene);
  for (const entry of getAllAssets()) {
    if (!usedIds.has(entry.id)) continue;
    const buffer = await entry.blob.arrayBuffer();
    const ext = extensionForMime(entry.mimeType);
    zip.file(`${LOCUS_ASSET_DIR}/${entry.id}.${ext}`, buffer);
  }

  const fonts = getProjectFonts();
  if (fonts.length > 0) {
    const manifest: StoredFontManifestEntry[] = fonts.map((font) => {
      const ext = extensionForFontMime(font.mimeType);
      const entryName = `${LOCUS_FONT_DIR}/${font.id}.${ext}`;
      zip.file(entryName, font.bytes);
      return {
        id: font.id,
        family: font.family,
        fileName: font.fileName,
        weight: font.weight,
        style: font.style ?? 'normal',
        ...(font.isVariable ? { isVariable: true } : {}),
        ...(font.wghtMin !== undefined ? { wghtMin: font.wghtMin } : {}),
        ...(font.wghtMax !== undefined ? { wghtMax: font.wghtMax } : {}),
        ...(font.wghtDefault !== undefined ? { wghtDefault: font.wghtDefault } : {}),
        ...(font.hasItalAxis ? { hasItalAxis: true } : {}),
        ...(font.hasSlntAxis ? { hasSlntAxis: true } : {}),
        mimeType: font.mimeType,
        entryName,
      };
    });
    zip.file(LOCUS_FONT_MANIFEST, JSON.stringify(manifest));
  }
}

export async function restoreZipResources(zip: JSZip): Promise<void> {
  const allEntries = Object.values(zip.files);
  if (allEntries.length > MAX_ZIP_ENTRIES) {
    throw new Error(`Архив содержит слишком много файлов (${allEntries.length})`);
  }
  let totalUncompressed = 0;
  const readBoundedBytes = async (entry: JSZip.JSZipObject): Promise<Uint8Array> => {
    const declared = getZipEntryUncompressedSize(entry);
    if (declared !== null) {
      if (declared > MAX_SINGLE_ENTRY_BYTES) {
        throw new Error(`Файл ${entry.name} превышает допустимый размер`);
      }
      if (totalUncompressed + declared > MAX_TOTAL_UNCOMPRESSED_BYTES) {
        throw new Error('Распакованный размер архива превышает лимит 256 МБ');
      }
    }
    const data = await entry.async('uint8array');
    if (data.byteLength > MAX_SINGLE_ENTRY_BYTES) {
      throw new Error(`Файл ${entry.name} превышает допустимый размер`);
    }
    totalUncompressed += data.byteLength;
    if (totalUncompressed > MAX_TOTAL_UNCOMPRESSED_BYTES) {
      throw new Error('Распакованный размер архива превышает лимит 256 МБ');
    }
    return data;
  };
  const assets: Array<{ id: string; name: string; mimeType: string; bytes: Uint8Array }> = [];
  for (const file of allEntries) {
    if (file.dir || !file.name.startsWith(`${LOCUS_ASSET_DIR}/`)) continue;
    if (!isSafeArchivePath(file.name)) {
      throw new Error(`Небезопасный путь ассета в архиве: ${file.name}`);
    }
    const base = file.name.split('/').pop() ?? '';
    const dot = base.lastIndexOf('.');
    const id = dot > 0 ? base.slice(0, dot) : base;
    if (!isSafeArchiveId(id)) {
      throw new Error(`Некорректный идентификатор ассета: ${file.name}`);
    }
    const ext = dot > 0 ? base.slice(dot + 1) : 'png';
    assets.push({
      id,
      name: base,
      mimeType: mimeForExtension(ext),
      bytes: await readBoundedBytes(file),
    });
  }

  const fonts: Array<{
    id: string;
    family: string;
    fileName: string;
    weight: number;
    style?: FontStyle;
    isVariable?: boolean;
    wghtMin?: number;
    wghtMax?: number;
    wghtDefault?: number;
    hasItalAxis?: boolean;
    hasSlntAxis?: boolean;
    mimeType: string;
    bytes: Uint8Array;
  }> = [];
  const manifestFile = zip.file(LOCUS_FONT_MANIFEST);
  if (manifestFile) {
    try {
      const manifestBytes = await readBoundedBytes(manifestFile);
      const manifest = JSON.parse(new TextDecoder('utf-8').decode(manifestBytes)) as unknown;
      if (Array.isArray(manifest)) {
        for (const item of manifest) {
          if (!item || typeof item !== 'object') continue;
          const meta = item as Partial<StoredFontManifestEntry>;
          if (
            typeof meta.id !== 'string' ||
            typeof meta.family !== 'string' ||
            typeof meta.entryName !== 'string'
          ) {
            continue;
          }
          if (!isSafeArchiveId(meta.id) || !isSafeArchivePath(meta.entryName)) {
            throw new Error(`Небезопасный путь шрифта в архиве: ${meta.entryName}`);
          }
          if (!meta.entryName.startsWith(`${LOCUS_FONT_DIR}/`)) continue;
          const fontFile = zip.file(meta.entryName);
          if (!fontFile) continue;
          fonts.push({
            id: meta.id,
            family: meta.family,
            fileName: typeof meta.fileName === 'string' ? meta.fileName : `${meta.family}.ttf`,
            weight:
              typeof meta.weight === 'number' && Number.isFinite(meta.weight)
                ? Math.max(1, Math.min(1000, Math.round(meta.weight)))
                : 400,
            style:
              meta.style === 'italic'
                ? 'italic'
                : meta.style === 'normal'
                  ? 'normal'
                  : undefined,
            isVariable: Boolean(meta.isVariable),
            wghtMin: typeof meta.wghtMin === 'number' ? meta.wghtMin : undefined,
            wghtMax: typeof meta.wghtMax === 'number' ? meta.wghtMax : undefined,
            wghtDefault: typeof meta.wghtDefault === 'number' ? meta.wghtDefault : undefined,
            hasItalAxis: Boolean(meta.hasItalAxis),
            hasSlntAxis: Boolean(meta.hasSlntAxis),
            mimeType: typeof meta.mimeType === 'string' ? meta.mimeType : 'font/ttf',
            bytes: await readBoundedBytes(fontFile),
          });
        }
      }
    } catch (err) {
      if (err instanceof Error && /превышает|Небезопасный/i.test(err.message)) {
        throw err;
      }
    }
  }

  if (assets.length === 0 && fonts.length === 0) return;

  const preparedAssets: PreparedAsset[] = [];
  const preparedFonts: ProjectFontEntry[] = [];
  try {
    for (const asset of assets) {
      preparedAssets.push(
        await prepareAssetFromBytes({
          id: asset.id,
          name: asset.name,
          mimeType: asset.mimeType,
          bytes: asset.bytes,
        })
      );
    }
    for (const font of fonts) {
      preparedFonts.push(
        await prepareProjectFontEntry({
          id: font.id,
          family: font.family,
          fileName: font.fileName,
          weight: font.weight,
          style: font.style,
          bytes: font.bytes,
        })
      );
    }
  } catch (err) {
    disposePreparedAssets(preparedAssets);
    throw err;
  }
  commitLoadedAssets(preparedAssets);
  await commitLoadedProjectFonts(preparedFonts);
}

export async function buildLocusArchive(
  scene: Scene,
  submission?: SubmissionMetadata
): Promise<Uint8Array> {
  const zip = new JSZip();
  const telemetry = getEffectiveWorkTelemetry(scene);
  const hasTelemetry =
    Boolean(scene.telemetry) ||
    telemetry.activeSeconds > 0 ||
    telemetry.commandCount > 0 ||
    telemetry.importedExternalVector;
  const sceneToSave = hasTelemetry ? { ...scene, telemetry } : scene;
  zip.file(LOCUS_SCENE_ENTRY, JSON.stringify(sanitizeScene(sceneToSave)));
  if (submission) {
    const syncedSubmission =
      scene.reviewPins !== undefined
        ? {
            ...submission,
            reviewNotes: scene.reviewPins.slice(0, 200).map((p) => ({
              id: p.id,
              x: p.x,
              y: p.y,
              text: p.text,
              createdAt: p.createdAt,
            })),
          }
        : submission;
    zip.file(LOCUS_SUBMISSION_ENTRY, JSON.stringify(syncedSubmission, null, 2));
  }

  await packSceneResourcesToZip(zip, scene);

  const snapshots = scene.snapshots ?? [];
  if (snapshots.length > 0) {
    const snapManifest: Array<{ id: string; name: string; createdAt: number; entryName: string }> = [];
    for (const snap of snapshots) {
      if (!isSafeArchiveId(snap.id)) continue;
      const entryName = `${LOCUS_SNAPSHOT_DIR}/${snap.id}.json`;
      zip.file(entryName, JSON.stringify(snap));
      snapManifest.push({
        id: snap.id,
        name: snap.name,
        createdAt: snap.createdAt,
        entryName,
      });
    }
    if (snapManifest.length > 0) {
      zip.file(LOCUS_SNAPSHOT_MANIFEST, JSON.stringify(snapManifest));
    }
  }

  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}

function migrateLayerList(layers: Layer[]): Layer[] {
  return mapLayerTree(layers, (layer) => {
    if (layer.type === 'path') {
      if (layer.fills || layer.strokes) return layer;
      return {
        ...layer,
        ...(layer.fill
          ? {
              fills: [
                {
                  id: `fill_${layer.id}_0`,
                  paint: layer.fill,
                  visible: true,
                  opacity: 1,
                },
              ],
            }
          : {}),
        ...(layer.stroke
          ? {
              strokes: [
                {
                  id: `stroke_${layer.id}_0`,
                  stroke: layer.stroke,
                  visible: true,
                  opacity: 1,
                },
              ],
            }
          : {}),
      };
    }
    if (layer.type === 'image' && layer.crop) {
      const normalized = normalizeImageCrop(layer.crop);
      if (isFullImageCrop(normalized)) {
        const copy = { ...layer };
        delete copy.crop;
        return copy;
      }
      if (
        normalized.x !== layer.crop.x ||
        normalized.y !== layer.crop.y ||
        normalized.width !== layer.crop.width ||
        normalized.height !== layer.crop.height
      ) {
        return { ...layer, crop: normalized };
      }
    }
    return layer;
  });
}

/** Парсит `.locus` без применения к стору — для тестов и предпросмотра. */
export function migrateScene(scene: Scene): Scene {
  const migratedLayers = migrateLayerList(scene.layers);
  let snapshotsChanged = false;
  const migratedSnapshots = scene.snapshots?.map((snap) => {
    const nextSnapLayers = migrateLayerList(snap.data.layers);
    if (nextSnapLayers === snap.data.layers) return snap;
    snapshotsChanged = true;
    return { ...snap, data: { ...snap.data, layers: nextSnapLayers } };
  });
  if (migratedLayers === scene.layers && !snapshotsChanged) return scene;
  return {
    ...scene,
    layers: migratedLayers,
    ...(migratedSnapshots ? { snapshots: migratedSnapshots } : {}),
  };
}

export async function parseLocusArchive(bytes: Uint8Array): Promise<{
  scene: Scene;
  assets: Array<{ id: string; name: string; mimeType: string; bytes: Uint8Array }>;
  fonts: Array<{
    id: string;
    family: string;
    fileName: string;
    weight: number;
    style?: FontStyle;
    isVariable?: boolean;
    wghtMin?: number;
    wghtMax?: number;
    wghtDefault?: number;
    hasItalAxis?: boolean;
    hasSlntAxis?: boolean;
    mimeType: string;
    bytes: Uint8Array;
  }>;
  submission: SubmissionMetadata | null;
}> {
  const zip = await JSZip.loadAsync(bytes);
  const allEntries = Object.values(zip.files);
  if (allEntries.length > MAX_ZIP_ENTRIES) {
    throw new Error('Архив .locus содержит слишком много записей');
  }
  for (const entry of allEntries) {
    const cleanName = entry.dir ? entry.name.replace(/\/+$/, '') : entry.name;
    if (cleanName && !isSafeArchivePath(cleanName)) {
      throw new Error(`Небезопасный путь в архиве: ${entry.name}`);
    }
  }
  let declaredTotalUncompressed = 0;
  for (const entry of allEntries) {
    if (entry.dir) continue;
    const declared = getZipEntryUncompressedSize(entry);
    if (declared === null) continue;
    if (declared > MAX_SINGLE_ENTRY_BYTES) {
      throw new Error(`Файл ${entry.name} превышает допустимый размер`);
    }
    declaredTotalUncompressed += declared;
    if (declaredTotalUncompressed > MAX_TOTAL_UNCOMPRESSED_BYTES) {
      throw new Error('Распакованный размер архива .locus превышает лимит 256 МБ');
    }
  }

  let totalUncompressed = 0;
  const readBoundedBytes = async (entry: JSZip.JSZipObject): Promise<Uint8Array> => {
    const declared = getZipEntryUncompressedSize(entry);
    if (declared !== null) {
      if (declared > MAX_SINGLE_ENTRY_BYTES) {
        throw new Error(`Файл ${entry.name} превышает допустимый размер`);
      }
      if (totalUncompressed + declared > MAX_TOTAL_UNCOMPRESSED_BYTES) {
        throw new Error('Распакованный размер архива .locus превышает лимит 256 МБ');
      }
    }
    const data = await entry.async('uint8array');
    if (data.byteLength > MAX_SINGLE_ENTRY_BYTES) {
      throw new Error(`Файл ${entry.name} превышает допустимый размер`);
    }
    totalUncompressed += data.byteLength;
    if (totalUncompressed > MAX_TOTAL_UNCOMPRESSED_BYTES) {
      throw new Error('Распакованный размер архива .locus превышает лимит 256 МБ');
    }
    return data;
  };

  const sceneFile = zip.file(LOCUS_SCENE_ENTRY);
  if (!sceneFile) {
    throw new Error('Файл не является проектом Locus: отсутствует scene.json');
  }

  const sceneBytes = await readBoundedBytes(sceneFile);
  const parsed = JSON.parse(new TextDecoder('utf-8').decode(sceneBytes)) as unknown;
  if (!isValidScene(parsed)) {
    throw new Error('Файл не является проектом Locus: неверная версия или структура сцены');
  }
  const scene = parsed;

  const assets: Array<{ id: string; name: string; mimeType: string; bytes: Uint8Array }> = [];
  const assetEntries = allEntries.filter(
    (f) => !f.dir && f.name.startsWith(`${LOCUS_ASSET_DIR}/`)
  );
  for (const file of assetEntries) {
    const base = file.name.split('/').pop() ?? '';
    const dot = base.lastIndexOf('.');
    const id = dot > 0 ? base.slice(0, dot) : base;
    if (!isSafeArchiveId(id)) {
      throw new Error(`Некорректный идентификатор ассета: ${file.name}`);
    }
    const ext = dot > 0 ? base.slice(dot + 1) : 'png';
    assets.push({
      id,
      name: base,
      mimeType: mimeForExtension(ext),
      bytes: await readBoundedBytes(file),
    });
  }

  const fonts: Array<{
    id: string;
    family: string;
    fileName: string;
    weight: number;
    style?: FontStyle;
    isVariable?: boolean;
    wghtMin?: number;
    wghtMax?: number;
    wghtDefault?: number;
    hasItalAxis?: boolean;
    hasSlntAxis?: boolean;
    mimeType: string;
    bytes: Uint8Array;
  }> = [];
  const manifestFile = zip.file(LOCUS_FONT_MANIFEST);
  if (manifestFile) {
    try {
      const manifestBytes = await readBoundedBytes(manifestFile);
      const manifest = JSON.parse(new TextDecoder('utf-8').decode(manifestBytes)) as unknown;
      if (Array.isArray(manifest)) {
        for (const item of manifest) {
          if (!item || typeof item !== 'object') continue;
          const meta = item as Partial<StoredFontManifestEntry>;
          if (
            typeof meta.id !== 'string' ||
            typeof meta.family !== 'string' ||
            typeof meta.entryName !== 'string'
          ) {
            continue;
          }
          if (!isSafeArchiveId(meta.id) || !isSafeArchivePath(meta.entryName)) {
            throw new Error(`Небезопасный путь шрифта в архиве: ${meta.entryName}`);
          }
          if (!meta.entryName.startsWith(`${LOCUS_FONT_DIR}/`)) {
            continue;
          }
          const fontFile = zip.file(meta.entryName);
          if (!fontFile) continue;
          fonts.push({
            id: meta.id,
            family: meta.family,
            fileName: typeof meta.fileName === 'string' ? meta.fileName : `${meta.family}.ttf`,
            weight:
              typeof meta.weight === 'number' && Number.isFinite(meta.weight)
                ? Math.max(1, Math.min(1000, Math.round(meta.weight)))
                : 400,
            style:
              meta.style === 'italic'
                ? 'italic'
                : meta.style === 'normal'
                  ? 'normal'
                  : undefined,
            isVariable: Boolean(meta.isVariable),
            wghtMin: typeof meta.wghtMin === 'number' ? meta.wghtMin : undefined,
            wghtMax: typeof meta.wghtMax === 'number' ? meta.wghtMax : undefined,
            wghtDefault: typeof meta.wghtDefault === 'number' ? meta.wghtDefault : undefined,
            hasItalAxis: Boolean(meta.hasItalAxis),
            hasSlntAxis: Boolean(meta.hasSlntAxis),
            mimeType: typeof meta.mimeType === 'string' ? meta.mimeType : 'font/ttf',
            bytes: await readBoundedBytes(fontFile),
          });
        }
      }
    } catch (err) {
      if (err instanceof Error && /превышает|Небезопасный/i.test(err.message)) {
        throw err;
      }
      // Ignore malformed font manifest and continue loading scene.
    }
  }

  let submission: SubmissionMetadata | null = null;
  const submissionEntry = zip.file(LOCUS_SUBMISSION_ENTRY);
  if (submissionEntry) {
    try {
      const subText = new TextDecoder().decode(await readBoundedBytes(submissionEntry));
      const parsedSub = JSON.parse(subText) as unknown;
      if (isValidSubmissionMetadata(parsedSub)) {
        submission = parsedSub;
      }
    } catch (err) {
      if (err instanceof Error && /превышает|Небезопасный/i.test(err.message)) {
        throw err;
      }
      // Игнорируем повреждённый submission.json и открываем саму сцену
    }
  }

  const snapManifestEntry = zip.file(LOCUS_SNAPSHOT_MANIFEST);
  if (snapManifestEntry) {
    try {
      const snapManifestText = new TextDecoder().decode(await readBoundedBytes(snapManifestEntry));
      const snapManifest = JSON.parse(snapManifestText) as unknown;
      if (Array.isArray(snapManifest)) {
        const loadedSnapshots: SceneSnapshot[] = [];
        for (const item of snapManifest) {
          if (!item || typeof item !== 'object') continue;
          const meta = item as { id?: unknown; entryName?: unknown };
          if (typeof meta.id !== 'string' || typeof meta.entryName !== 'string') continue;
          if (!isSafeArchiveId(meta.id) || !isSafeArchivePath(meta.entryName)) {
            throw new Error(`Небезопасный путь снимка в архиве: ${meta.entryName}`);
          }
          if (!meta.entryName.startsWith(`${LOCUS_SNAPSHOT_DIR}/`)) continue;
          const snapFile = zip.file(meta.entryName);
          if (!snapFile) continue;
          const snapText = new TextDecoder().decode(await readBoundedBytes(snapFile));
          const parsedSnap = JSON.parse(snapText) as SceneSnapshot;
          if (
            parsedSnap &&
            typeof parsedSnap.id === 'string' &&
            typeof parsedSnap.name === 'string' &&
            parsedSnap.data &&
            Array.isArray(parsedSnap.data.layers) &&
            parsedSnap.data.layers.every((l) => isValidLayerNode(l, 0))
          ) {
            loadedSnapshots.push(parsedSnap);
          }
        }
        if (loadedSnapshots.length > 0) {
          scene.snapshots = loadedSnapshots;
        }
      }
    } catch (err) {
      if (err instanceof Error && /превышает|Небезопасный/i.test(err.message)) {
        throw err;
      }
      // Ignore malformed snapshots manifest and continue loading scene.
    }
  }

  if (scene.reviewPins === undefined && submission?.reviewNotes && submission.reviewNotes.length > 0) {
    scene.reviewPins = submission.reviewNotes.slice(0, 200).map((n) => ({
      id: n.id,
      x: n.x,
      y: n.y,
      text: n.text,
      createdAt: n.createdAt,
      resolved: false,
    }));
  }

  return { scene: migrateScene(scene), assets, fonts, submission };
}

/**
 * Открывает `.locus` транзакционно: валидирует и подготавливает все ресурсы до изменения стора.
 */
export async function openLocusFromBytes(
  bytes: Uint8Array,
  options?: { skipOpenReview?: boolean }
): Promise<Scene> {
  const { scene, assets, fonts, submission } = await parseLocusArchive(bytes);

  const available = new Set(assets.map((a) => a.id));
  const missing = flattenLayers(scene.layers).filter(
    (l) => l.type === 'image' && !available.has(l.assetId)
  );
  if (missing.length > 0) {
    throw new Error(
      `В проекте отсутствуют изображения для ${missing.length} слой(ёв): ` +
        missing.map((l) => l.name).join(', ')
    );
  }

  const preparedAssets: PreparedAsset[] = [];
  const preparedFonts: ProjectFontEntry[] = [];
  try {
    for (const asset of assets) {
      preparedAssets.push(
        await prepareAssetFromBytes({
          id: asset.id,
          name: asset.name,
          mimeType: asset.mimeType,
          bytes: asset.bytes,
        })
      );
    }

    for (const font of fonts) {
      preparedFonts.push(
        await prepareProjectFontEntry({
          id: font.id,
          family: font.family,
          fileName: font.fileName,
          weight: font.weight,
          style: font.style,
          bytes: font.bytes,
        })
      );
    }
  } catch (err) {
    disposePreparedAssets(preparedAssets);
    throw err;
  }

  commitLoadedAssets(preparedAssets);
  await commitLoadedProjectFonts(preparedFonts);

  const loaded = loadScene(scene);
  useEditorStore.setState({
    editingGroupId: null,
    croppingImageId: null,
    activeArtboardId: getSceneArtboards(loaded)[0].id,
  });
  useTaskStore.getState().closeTask();
  if (submission) {
    if (!options?.skipOpenReview) {
      useReviewStore.getState().openReview(submission);
    }
  } else if (!options?.skipOpenReview) {
    useReviewStore.getState().closeReview();
  }
  return loaded;
}
