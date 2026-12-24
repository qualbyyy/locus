import { getActiveArtboard, getSceneArtboards } from '../core/artboards';
import { loadScene } from '../core/commands';
import { clearSceneDraft } from './settings';
import { ensureSceneFontsEmbedded } from './fonts';
import { getEffectiveWorkTelemetry, useEditorStore } from '../core/store';
import {
  useDocumentTabsStore,
  type TabViewportCamera,
} from './documentTabs';
import type { Scene } from '../core/types';
import { IS_WEB_DEMO, isTauri, pickOpenFile, saveFileBytes } from '../platform/io';
import { parseLocusTaskBytes } from '../education/taskEvaluator';
import { useReviewStore } from '../education/reviewStore';
import { useTaskStore } from '../education/taskStore';
import type { LocusTask } from '../education/taskTypes';
import { parseSvgToLayers } from '../export/importSvg';
import { openLocusFromBytes, buildLocusArchive } from '../export/projectFile';
import {
  extractSvgRoundTripMetadata,
  restoreRoundTripBundle,
} from '../export/roundTrip';
import { extractSelectionScene } from '../export/selectionScene';
import { sceneToSvg, sceneToSvgZip, type SvgExportOptions } from '../export/toSvg';
import type { AiExportOptions } from '../export/toAi';
import type { FigExportOptions } from '../export/toFig';
import {
  rasterizeSceneToBytes,
  type RasterExportOptions,
} from '../export/rasterize';

export type { RasterExportOptions } from '../export/rasterize';
export type ExportKind = 'ai' | 'svg' | 'fig' | 'psd' | 'png' | 'jpg';
export type VectorSaveFormat = 'locus' | 'fig' | 'ai' | 'svg';

/** Имя файла из имени документа: пробелы → `_`, запрещённые символы убираются. */
export function documentFileBaseName(name: string): string {
  const cleaned = name
    .trim()
    .replace(/[\\/:*?"<>|]+/g, '')
    .replace(/\s+/g, '_')
    .replace(/^_+|_+$/g, '');
  return cleaned || 'Без_названия';
}

export function locusFileName(sceneName: string): string {
  return `${documentFileBaseName(sceneName)}.locus`;
}

export function exportFileName(sceneName: string, kind: ExportKind): string {
  return `${documentFileBaseName(sceneName)}.${kind}`;
}

export type OpenedWorkspaceFile =
  | {
      kind: 'scene';
      scene: Scene;
      warnings?: string[];
      fileName?: string;
      filePath?: string;
      existingTab?: boolean;
      existingCamera?: TabViewportCamera | null;
    }
  | { kind: 'task'; task: LocusTask; fileName?: string; filePath?: string };

function commitImportedScene(scene: Scene): Scene {
  useReviewStore.getState().closeReview();
  useTaskStore.getState().closeTask();
  const loaded = loadScene(scene);
  useEditorStore.setState({
    editingGroupId: null,
    activeArtboardId: getSceneArtboards(loaded)[0].id,
  });
  return loaded;
}

/** Единое открытие `.locus`, `.locus-task`, `.svg`, `.ai` и `.fig` из байтов. */
export async function openWorkspaceBytes(
  fileName: string,
  bytes: Uint8Array,
  options?: { filePath?: string; camera?: TabViewportCamera | null }
): Promise<OpenedWorkspaceFile> {
  if (/\.locus-task$/i.test(fileName)) {
    if (IS_WEB_DEMO) {
      throw new Error('Практикум (.locus-task) недоступен в веб-демо');
    }
    const task = await parseLocusTaskBytes(bytes);
    useDocumentTabsStore
      .getState()
      .prepareSlotForIncomingDocument(options?.filePath ?? null, options?.camera ?? null);
    return { kind: 'task', task };
  }

  const slot = useDocumentTabsStore
    .getState()
    .prepareSlotForIncomingDocument(options?.filePath ?? null, options?.camera ?? null);
  if (slot.outcome === 'existing') {
    return {
      kind: 'scene',
      scene: useEditorStore.getState().scene,
      existingTab: true,
      existingCamera: slot.camera,
    };
  }
  if (/\.svg$/i.test(fileName)) {
    const svgText = new TextDecoder('utf-8').decode(bytes);
    const roundTrip = extractSvgRoundTripMetadata(svgText);
    if (roundTrip) {
      const restored = await restoreRoundTripBundle(roundTrip);
      const loaded = commitImportedScene(restored);
      return { kind: 'scene', scene: loaded };
    }
    const parsed = await parseSvgToLayers(svgText, {
      fileName,
      fitToArtboard: false,
      centerInArtboard: false,
    });
    const width = Math.max(64, Math.min(16000, Math.round(parsed.sourceWidth || 1080)));
    const height = Math.max(64, Math.min(16000, Math.round(parsed.sourceHeight || 1080)));
    const baseName = fileName.replace(/\.[^.]+$/, '').trim() || 'Импорт SVG';
    const loaded = commitImportedScene({
      version: 1,
      name: baseName,
      width,
      height,
      dpi: 72,
      background: '#ffffff',
      telemetry: { activeSeconds: 0, commandCount: 0, importedExternalVector: true },
      layers: parsed.layers,
    });
    return { kind: 'scene', scene: loaded, warnings: parsed.warnings };
  }
  if (/\.ai$/i.test(fileName)) {
    if (IS_WEB_DEMO) {
      throw new Error('Импорт .ai недоступен в веб-демо');
    }
    const { importAiBytes } = await import('../export/importAi');
    const result = await importAiBytes(bytes, fileName);
    const loaded = commitImportedScene(
      result.isRoundTrip
        ? result.scene
        : {
            ...result.scene,
            telemetry: { activeSeconds: 0, commandCount: 0, importedExternalVector: true },
          }
    );
    return { kind: 'scene', scene: loaded, warnings: result.warnings };
  }
  if (/\.fig$/i.test(fileName)) {
    if (IS_WEB_DEMO) {
      throw new Error('Импорт .fig недоступен в веб-демо');
    }
    const { importFigBytes } = await import('../export/importFig');
    const result = await importFigBytes(bytes, fileName);
    const loaded = commitImportedScene(
      result.isRoundTrip
        ? result.scene
        : {
            ...result.scene,
            telemetry: { activeSeconds: 0, commandCount: 0, importedExternalVector: true },
          }
    );
    return { kind: 'scene', scene: loaded, warnings: result.warnings };
  }
  const scene = await openLocusFromBytes(bytes);
  return { kind: 'scene', scene };
}

/** Единый диалог «Открыть» → `.locus`, `.svg`, `.ai`, `.fig`, `.locus-task`. */
export async function openWorkspaceFileDialog(options?: {
  camera?: TabViewportCamera | null;
}): Promise<OpenedWorkspaceFile | null> {
  const file = await pickOpenFile({
    title: IS_WEB_DEMO
      ? 'Открыть файл (Locus, SVG)'
      : 'Открыть файл (Locus, SVG, AI, Figma)',
    filters: IS_WEB_DEMO
      ? [
          { name: 'Все поддерживаемые (Locus, SVG)', extensions: ['locus', 'svg'] },
          { name: 'Locus Project', extensions: ['locus'] },
          { name: 'SVG Vector', extensions: ['svg'] },
        ]
      : [
          {
            name: 'Все поддерживаемые (Locus, SVG, AI, Figma)',
            extensions: ['locus', 'locus-task', 'svg', 'ai', 'fig'],
          },
          { name: 'Locus Project', extensions: ['locus'] },
          { name: 'SVG Vector', extensions: ['svg'] },
          { name: 'Adobe Illustrator', extensions: ['ai'] },
          { name: 'Figma Design', extensions: ['fig'] },
          { name: 'Locus Task', extensions: ['locus-task'] },
        ],
  });
  if (!file) return null;
  const opened = await openWorkspaceBytes(file.name, file.bytes, {
    filePath: file.path,
    camera: options?.camera ?? null,
  });
  if (opened.kind === 'scene' && !opened.existingTab && file.path && /\.locus$/i.test(file.name)) {
    useEditorStore.getState().setCurrentFilePath(file.path);
  }
  return { ...opened, fileName: file.name, filePath: file.path };
}

/** Диалог «Открыть» → `.locus`. Возвращает `Scene | null`. */
export async function openProjectDialog(): Promise<Scene | null> {
  const file = await pickOpenFile({
    title: 'Открыть проект Locus',
    filters: [{ name: 'Locus Project', extensions: ['locus'] }],
  });
  if (!file) return null;
  return openLocusFromBytes(file.bytes);
}

/** Сохранить проект → `.locus` (перезаписывает текущий файл, если путь уже известен и не `saveAs`). */
export async function saveProjectDialog(options?: {
  saveAs?: boolean;
}): Promise<string | null> {
  const { scene, currentFilePath } = useEditorStore.getState();
  const telemetry = getEffectiveWorkTelemetry(scene);
  const hasTelemetry =
    telemetry.activeSeconds > 0 || telemetry.commandCount > 0 || telemetry.importedExternalVector;
  const sceneToSave = hasTelemetry ? { ...scene, telemetry } : scene;
  // Auto-embed every system font used anywhere in the scene so `.locus` stays portable
  await ensureSceneFontsEmbedded(sceneToSave);
  const reviewState = useReviewStore.getState();
  const activeSubmission = reviewState.activeSubmission;
  const bytes = await buildLocusArchive(sceneToSave, activeSubmission ?? undefined);
  const batchFilePath =
    reviewState.activeBatchIndex >= 0
      ? reviewState.batchItems[reviewState.activeBatchIndex]?.filePath
      : undefined;
  const existingPath = options?.saveAs
    ? undefined
    : (currentFilePath ?? batchFilePath ?? undefined);
  const target = await saveFileBytes(bytes, {
    defaultName: locusFileName(scene.name),
    filters: [{ name: 'Locus Project', extensions: ['locus'] }],
    currentPath: existingPath,
  });
  if (target !== null) {
    useEditorStore.getState().setDirty(false);
    const savedPath = isTauri() ? target : undefined;
    if (savedPath && !options?.saveAs) {
      useEditorStore.getState().setCurrentFilePath(savedPath);
    } else if (savedPath && options?.saveAs && !activeSubmission) {
      useEditorStore.getState().setCurrentFilePath(savedPath);
    }
    if (activeSubmission) {
      useReviewStore
        .getState()
        .markReviewSaved(bytes, options?.saveAs ? undefined : savedPath);
    }
    void clearSceneDraft();
  }
  return target;
}

export async function exportDocumentDialog(
  kind: ExportKind,
  artboardId?: string | 'all'
): Promise<string | null> {
  const { scene, activeArtboardId } = useEditorStore.getState();
  const artboards = getSceneArtboards(scene);
  let bytes: Uint8Array;
  let defaultBaseName = documentFileBaseName(scene.name);

  if (kind === 'ai') {
    if (IS_WEB_DEMO) {
      throw new Error('Экспорт в .ai недоступен в веб-демо');
    }
    const { sceneToAiBytes } = await import('../export/toAi');
    const resolvedId = artboardId ?? (artboards.length > 1 ? 'all' : undefined);
    bytes = await sceneToAiBytes(scene, resolvedId ? { artboardId: resolvedId } : {});
    if (resolvedId && resolvedId !== 'all' && artboards.length > 1) {
      const ab = getActiveArtboard(scene, resolvedId);
      defaultBaseName = `${defaultBaseName}_${documentFileBaseName(ab.name)}`;
    }
  } else if (kind === 'fig') {
    if (IS_WEB_DEMO) {
      throw new Error('Экспорт в .fig недоступен в веб-демо');
    }
    const { sceneToFigBytes } = await import('../export/toFig');
    const resolvedId = artboardId ?? (artboards.length > 1 ? 'all' : undefined);
    bytes = await sceneToFigBytes(scene, resolvedId ? { artboardId: resolvedId } : {});
  } else {
    const useSpecificAb = artboards.length > 1 || (artboardId && artboardId !== 'all');
    const resolvedAb = useSpecificAb
      ? getActiveArtboard(
          scene,
          artboardId && artboardId !== 'all' ? artboardId : activeArtboardId
        )
      : null;
    if (kind === 'svg') {
      const svg = await sceneToSvg(
        scene,
        resolvedAb ? { artboardId: resolvedAb.id } : {}
      );
      bytes = new TextEncoder().encode(svg);
    } else {
      if (IS_WEB_DEMO) {
        throw new Error('Экспорт в .psd недоступен в веб-демо');
      }
      const { sceneToPsdBytes } = await import('../export/toPsd');
      bytes = await sceneToPsdBytes(
        scene,
        resolvedAb ? { artboardId: resolvedAb.id } : {}
      );
    }
    if (resolvedAb && artboards.length > 1) {
      defaultBaseName = `${defaultBaseName}_${documentFileBaseName(resolvedAb.name)}`;
    }
  }

  const filters =
    kind === 'svg'
      ? [{ name: 'SVG', extensions: ['svg'] }]
      : kind === 'fig'
        ? [{ name: 'Figma Design', extensions: ['fig'] }]
        : kind === 'ai'
          ? [{ name: 'Adobe Illustrator', extensions: ['ai'] }]
          : [{ name: 'Photoshop PSD', extensions: ['psd'] }];
  return saveFileBytes(bytes, {
    defaultName: `${defaultBaseName}.${kind}`,
    filters,
  });
}

export async function saveVectorAsDialog(
  format: VectorSaveFormat,
  options?: {
    fig?: FigExportOptions;
    ai?: AiExportOptions;
    svg?: SvgExportOptions & { allArtboardsZip?: boolean };
  }
): Promise<string | null> {
  if (format === 'locus') {
    return saveProjectDialog({ saveAs: true });
  }

  const { scene, activeArtboardId } = useEditorStore.getState();
  const artboards = getSceneArtboards(scene);
  const baseName = documentFileBaseName(scene.name);

  if (format === 'fig') {
    if (IS_WEB_DEMO) {
      throw new Error('Сохранение в .fig недоступно в веб-демо');
    }
    const { sceneToFigBytes } = await import('../export/toFig');
    const opts = options?.fig ?? {};
    const bytes = await sceneToFigBytes(scene, opts);
    const target = await saveFileBytes(bytes, {
      defaultName: `${baseName}.fig`,
      filters: [{ name: 'Figma Design', extensions: ['fig'] }],
    });
    if (target !== null && opts.embedLocusProject !== false) {
      useEditorStore.getState().setDirty(false);
      void clearSceneDraft();
    }
    return target;
  }

  if (format === 'ai') {
    if (IS_WEB_DEMO) {
      throw new Error('Сохранение в .ai недоступно в веб-демо');
    }
    const { sceneToAiBytes } = await import('../export/toAi');
    const opts = options?.ai ?? {};
    const bytes = await sceneToAiBytes(scene, opts);
    const target = await saveFileBytes(bytes, {
      defaultName: `${baseName}.ai`,
      filters: [{ name: 'Adobe Illustrator', extensions: ['ai'] }],
    });
    if (target !== null && opts.embedLocusProject !== false) {
      useEditorStore.getState().setDirty(false);
      void clearSceneDraft();
    }
    return target;
  }

  const svgOpts = options?.svg ?? {};
  if (svgOpts.allArtboardsZip && artboards.length > 1) {
    const bytes = await sceneToSvgZip(scene, svgOpts);
    return saveFileBytes(bytes, {
      defaultName: `${baseName}_svg.zip`,
      filters: [{ name: 'SVG Archive (ZIP)', extensions: ['zip'] }],
    });
  }

  const resolvedAbId =
    svgOpts.artboardId ?? (artboards.length > 1 ? activeArtboardId : undefined);
  const svg = await sceneToSvg(scene, {
    ...svgOpts,
    ...(resolvedAbId ? { artboardId: resolvedAbId } : {}),
  });
  const bytes = new TextEncoder().encode(svg);
  const target = await saveFileBytes(bytes, {
    defaultName: `${baseName}.svg`,
    filters: [{ name: 'SVG Vector', extensions: ['svg'] }],
  });
  if (target !== null && svgOpts.embedLocusProject !== false) {
    useEditorStore.getState().setDirty(false);
    void clearSceneDraft();
  }
  return target;
}

export async function exportPrintPdfDialog(
  options: AiExportOptions
): Promise<string | null> {
  if (IS_WEB_DEMO) {
    throw new Error('Печатный PDF недоступен в веб-демо');
  }
  const { sceneToAiBytes } = await import('../export/toAi');
  const { scene, activeArtboardId } = useEditorStore.getState();
  const artboards = getSceneArtboards(scene);
  const resolvedId =
    options.artboardId ?? (artboards.length > 1 ? activeArtboardId : undefined);
  const bytes = await sceneToAiBytes(scene, {
    ...options,
    ...(resolvedId ? { artboardId: resolvedId } : {}),
  });
  let defaultBaseName = documentFileBaseName(scene.name);
  if (resolvedId && resolvedId !== 'all' && artboards.length > 1) {
    const ab = getActiveArtboard(scene, resolvedId);
    defaultBaseName = `${defaultBaseName}_${documentFileBaseName(ab.name)}`;
  }
  return saveFileBytes(bytes, {
    defaultName: `${defaultBaseName}-print.pdf`,
    filters: [{ name: 'Print PDF', extensions: ['pdf'] }],
  });
}

export async function exportSelectionDialog(
  kind: 'svg' | 'ai' | 'psd',
  layerIds?: string[]
): Promise<string | null> {
  const { scene, selectedIds } = useEditorStore.getState();
  const ids = layerIds ?? selectedIds;
  const sub = extractSelectionScene(scene, ids);
  if (!sub) {
    throw new Error('Выберите хотя бы один слой для экспорта');
  }

  let bytes: Uint8Array;
  if (kind === 'svg') {
    const svg = await sceneToSvg(sub, { includeBackground: false });
    bytes = new TextEncoder().encode(svg);
  } else if (kind === 'ai') {
    if (IS_WEB_DEMO) {
      throw new Error('Экспорт в .ai недоступен в веб-демо');
    }
    const { sceneToAiBytes } = await import('../export/toAi');
    bytes = await sceneToAiBytes(sub);
  } else {
    if (IS_WEB_DEMO) {
      throw new Error('Экспорт в .psd недоступен в веб-демо');
    }
    const { sceneToPsdBytes } = await import('../export/toPsd');
    bytes = await sceneToPsdBytes(sub);
  }

  const filters =
    kind === 'svg'
      ? [{ name: 'SVG', extensions: ['svg'] }]
      : kind === 'ai'
        ? [{ name: 'Adobe Illustrator', extensions: ['ai'] }]
        : [{ name: 'Photoshop PSD', extensions: ['psd'] }];

  return saveFileBytes(bytes, {
    defaultName: `${documentFileBaseName(scene.name)}-selection.${kind}`,
    filters,
  });
}

export async function exportRasterDialog(
  options: RasterExportOptions
): Promise<string | null> {
  const { scene, activeArtboardId } = useEditorStore.getState();
  const artboards = getSceneArtboards(scene);
  const resolvedAbId =
    options.scope === 'artboard'
      ? (options.artboardId ?? activeArtboardId)
      : options.artboardId;

  const { bytes } = await rasterizeSceneToBytes(scene, {
    ...options,
    artboardId: resolvedAbId,
  });
  const filters =
    kindOrFormatFilters(options.format);
  let defaultBaseName = documentFileBaseName(scene.name);
  if (artboards.length > 1 && options.scope === 'artboard' && resolvedAbId) {
    const ab = getActiveArtboard(scene, resolvedAbId);
    defaultBaseName = `${defaultBaseName}_${documentFileBaseName(ab.name)}`;
  }
  return saveFileBytes(bytes, {
    defaultName: `${defaultBaseName}.${options.format}`,
    filters,
  });
}

function kindOrFormatFilters(format: RasterExportOptions['format']) {
  if (format === 'jpg') return [{ name: 'JPEG Image', extensions: ['jpg', 'jpeg'] }];
  if (format === 'webp') return [{ name: 'WebP Image', extensions: ['webp'] }];
  return [{ name: 'PNG Image', extensions: ['png'] }];
}

export async function quickExportPngDialog(): Promise<string | null> {
  const { scene, activeArtboardId } = useEditorStore.getState();
  const artboards = getSceneArtboards(scene);
  const activeAb = getActiveArtboard(scene, activeArtboardId);
  return exportRasterDialog({
    format: 'png',
    scale: 2,
    quality: 1,
    transparent: false,
    backgroundColor: activeAb.background || '#ffffff',
    scope: 'artboard',
    artboardId: artboards.length > 1 ? activeAb.id : undefined,
  });
}

export async function exportBatchZipDialog(
  bytes: Uint8Array,
  sceneName: string
): Promise<string | null> {
  const baseName = documentFileBaseName(sceneName);
  return saveFileBytes(bytes, {
    defaultName: `${baseName}_export.zip`,
    filters: [{ name: 'ZIP архив', extensions: ['zip'] }],
  });
}
