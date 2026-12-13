import {
  useCallback,
  useEffect,
  useState,
  type DragEvent,
  type RefObject,
} from 'react';
import { getActiveArtboard } from '../core/artboards';
import { inferImageMimeType, registerAssetFromBytes } from '../core/assets';
import { copySelectionAsSvg } from '../core/clipboard';
import {
  addLayer,
  addLayers,
  createImageLayer,
  createLayerId,
  deleteLayers,
  reorderLayer,
  replaceImageLayerAsset,
  runCommandBatch,
  updateLayers,
} from '../core/commands';
import {
  exportDocumentDialog,
  exportSelectionDialog,
  openWorkspaceBytes,
  openWorkspaceFileDialog,
  quickExportPngDialog,
  saveProjectDialog,
  type ExportKind,
} from '../core/documentFile';
import { activateLoadedTask } from '../education/taskStore';
import { loadReviewBatchFromFiles } from '../education/reviewBatch';
import {
  inferRecentFormatFromFileName,
  recordRecentProject,
  removeRecentProject,
  renderSceneThumbnailDataUrl,
  updateRecentProjectThumbnail,
  type RecentProjectItem,
} from '../core/recentProjects';
import { registerProjectFontFromBytes, resolveEffectiveFontStyle } from '../core/fonts';
import { findLayerById, flattenLayers } from '../core/layerTree';
import { useEditorStore } from '../core/store';
import type { ImageLayer, Scene, ToolType } from '../core/types';
import type { PaperCanvasHandle } from '../engine/PaperCanvas';
import { parseSvgToLayers } from '../export/importSvg';
import {
  isTauri,
  pickOpenFile,
  pickOpenFiles,
  readFileBytes,
  subscribeFileDrop,
  takeLaunchFile,
} from '../platform/io';

const BACKGROUND_LAYER_NAME = 'Фон артборда';

let cachedLaunchFilePromise: ReturnType<typeof takeLaunchFile> | null = null;
let launchFileHandled = false;

export function resetLaunchFileCacheForTest(): void {
  cachedLaunchFilePromise = null;
  launchFileHandled = false;
}

function stripFileExtension(fileName: string): string {
  const cleaned = fileName.replace(/\.[^.]+$/, '').trim();
  return cleaned || 'Изображение';
}

function isMissingFileError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : typeof err === 'string' ? err : '';
  return /enoent|no such file|cannot find the (?:file|path)|not found|os error (?:2|3)|не уда[ёе]тся найти/i.test(
    msg
  );
}

function scheduleThumbnailCapture(recId: string | undefined, scene: Scene): void {
  if (!recId) return;
  const run = () => {
    void renderSceneThumbnailDataUrl(scene).then((thumb) => {
      if (thumb) updateRecentProjectThumbnail(recId, thumb);
    });
  };
  if (typeof window !== 'undefined' && typeof window.requestIdleCallback === 'function') {
    window.requestIdleCallback(run, { timeout: 1500 });
  } else {
    setTimeout(run, 250);
  }
}

export interface GridImagePlacement {
  x: number;
  y: number;
  scale: number;
  width: number;
  height: number;
}

export function computeImageGridPlacements(
  items: Array<{ naturalWidth: number; naturalHeight: number }>,
  artboard: { x: number; y: number; width: number; height: number },
  options?: { padding?: number; gap?: number }
): GridImagePlacement[] {
  const count = items.length;
  if (count === 0) return [];
  const cols = Math.ceil(Math.sqrt(count));
  const rows = Math.ceil(count / cols);
  const padding = Math.min(
    options?.padding ?? 48,
    Math.floor(Math.min(artboard.width, artboard.height) * 0.1)
  );
  const gap = Math.min(
    options?.gap ?? 24,
    Math.floor(Math.min(artboard.width, artboard.height) * 0.05)
  );
  const availW = Math.max(16, artboard.width - padding * 2 - gap * Math.max(0, cols - 1));
  const availH = Math.max(16, artboard.height - padding * 2 - gap * Math.max(0, rows - 1));
  const cellW = availW / cols;
  const cellH = availH / rows;

  return items.map((item, idx) => {
    const col = idx % cols;
    const row = Math.floor(idx / cols);
    const width = Math.max(1, Math.round(item.naturalWidth));
    const height = Math.max(1, Math.round(item.naturalHeight));
    const scale = Number(Math.min(cellW / width, cellH / height).toFixed(4));
    const x = artboard.x + padding + col * (cellW + gap) + cellW / 2;
    const y = artboard.y + padding + row * (cellH + gap) + cellH / 2;
    return { x, y, scale, width, height };
  });
}

export interface UseFileHandlersOptions {
  canvasRef: RefObject<PaperCanvasHandle | null>;
  guardUnsaved: (action: () => void) => void;
  showNotice: (message: string) => void;
  setIsStartModalOpen: (open: boolean) => void;
  setIsHomeOpen?: (open: boolean) => void;
  setActiveTool: (tool: ToolType) => void;
  setSelectedIds: (ids: string[]) => void;
  setActiveArtboardId: (id: string) => void;
  openRasterExport: (format: 'png' | 'jpg', scope?: 'artboard' | 'selection') => void;
}

export function useFileHandlers({
  canvasRef,
  guardUnsaved,
  showNotice,
  setIsStartModalOpen,
  setIsHomeOpen,
  setActiveTool,
  setSelectedIds,
  setActiveArtboardId,
  openRasterExport,
}: UseFileHandlersOptions) {
  const [isFileDragHover, setIsFileDragHover] = useState(false);

  const applyOpenedWorkspaceBytes = useCallback(
    async (fileName: string, bytes: Uint8Array, filePath?: string) => {
      const opened = await openWorkspaceBytes(fileName, bytes);
      if (opened.kind === 'task') {
        activateLoadedTask(opened.task);
        setIsStartModalOpen(false);
        setIsHomeOpen?.(false);
        recordRecentProject({
          name: opened.task.title,
          format: 'task',
          path: filePath,
          width: opened.task.starterScene?.width ?? 1080,
          height: opened.task.starterScene?.height ?? 1080,
          unit: opened.task.starterScene?.unit,
          colorMode: opened.task.starterScene?.print?.colorMode,
          background: opened.task.starterScene?.background ?? '#ffffff',
        });
        requestAnimationFrame(() => {
          canvasRef.current?.fitArtboard();
        });
        showNotice(`Задание «${opened.task.title}» открыто`);
        return;
      }
      setIsStartModalOpen(false);
      setIsHomeOpen?.(false);
      const recorded = recordRecentProject({
        name: opened.scene.name,
        format: inferRecentFormatFromFileName(fileName),
        path: filePath,
        width: opened.scene.width,
        height: opened.scene.height,
        unit: opened.scene.unit,
        colorMode: opened.scene.print?.colorMode,
        background: opened.scene.background,
      });
      const recId = recorded[0]?.id;
      scheduleThumbnailCapture(recId, opened.scene);
      requestAnimationFrame(() => {
        canvasRef.current?.fitArtboard();
      });
      const warnSuffix =
        opened.warnings && opened.warnings.length > 0
          ? ` (${opened.warnings[0]})`
          : '';
      showNotice(`Открыт файл «${opened.scene.name}»${warnSuffix}`);
    },
    [canvasRef, setIsHomeOpen, setIsStartModalOpen, showNotice]
  );

  const handleOpenProject = useCallback(async () => {
    try {
      const opened = await openWorkspaceFileDialog();
      if (!opened) return;
      if (opened.kind === 'task') {
        activateLoadedTask(opened.task);
        setIsStartModalOpen(false);
        setIsHomeOpen?.(false);
        recordRecentProject({
          name: opened.task.title,
          format: 'task',
          path: opened.filePath,
          width: opened.task.starterScene?.width ?? 1080,
          height: opened.task.starterScene?.height ?? 1080,
          unit: opened.task.starterScene?.unit,
          colorMode: opened.task.starterScene?.print?.colorMode,
          background: opened.task.starterScene?.background ?? '#ffffff',
        });
        requestAnimationFrame(() => {
          canvasRef.current?.fitArtboard();
        });
        showNotice(`Задание «${opened.task.title}» открыто`);
        return;
      }
      setIsStartModalOpen(false);
      setIsHomeOpen?.(false);
      const recorded = recordRecentProject({
        name: opened.scene.name,
        format: inferRecentFormatFromFileName(opened.fileName ?? ''),
        path: opened.filePath,
        width: opened.scene.width,
        height: opened.scene.height,
        unit: opened.scene.unit,
        colorMode: opened.scene.print?.colorMode,
        background: opened.scene.background,
      });
      const recId = recorded[0]?.id;
      scheduleThumbnailCapture(recId, opened.scene);
      requestAnimationFrame(() => {
        canvasRef.current?.fitArtboard();
      });
      const warnSuffix =
        opened.warnings && opened.warnings.length > 0
          ? ` (${opened.warnings[0]})`
          : '';
      showNotice(`Открыт файл «${opened.scene.name}»${warnSuffix}`);
    } catch (err) {
      showNotice(
        err instanceof Error ? err.message : 'Не удалось открыть файл'
      );
    }
  }, [canvasRef, setIsHomeOpen, setIsStartModalOpen, showNotice]);

  const requestOpenProject = useCallback(() => {
    guardUnsaved(() => {
      void handleOpenProject();
    });
  }, [guardUnsaved, handleOpenProject]);

  const requestNewProject = useCallback(() => {
    guardUnsaved(() => setIsStartModalOpen(true));
  }, [guardUnsaved, setIsStartModalOpen]);

  const handleOpenReviewBatch = useCallback(
    async (entries: Array<{ name: string; path?: string; bytes: Uint8Array }>) => {
      const { openedCount, skippedCount } = await loadReviewBatchFromFiles(entries);
      if (openedCount === 0) {
        showNotice('Среди выбранных .locus файлов нет работ со сдачей студента');
        return;
      }
      setIsStartModalOpen(false);
      setIsHomeOpen?.(false);
      requestAnimationFrame(() => {
        canvasRef.current?.fitArtboard();
      });
      const skippedNote =
        skippedCount > 0 ? ` (пропущено без сдачи: ${skippedCount})` : '';
      showNotice(`Открыта стопка работ: ${openedCount}${skippedNote}`);
    },
    [canvasRef, setIsHomeOpen, setIsStartModalOpen, showNotice]
  );

  const handleOpenLocusPath = useCallback(
    async (path: string, name: string, recentId?: string) => {
      try {
        const bytes = await readFileBytes(path);
        await applyOpenedWorkspaceBytes(name, bytes, path);
      } catch (err) {
        if (recentId && isMissingFileError(err)) {
          removeRecentProject(recentId);
          showNotice(`Файл «${name}» не найден (перемещён или удалён) — убран из недавних`);
          return;
        }
        const msg =
          err instanceof Error
            ? err.message
            : typeof err === 'string' && err.trim()
              ? err
              : `Не удалось открыть «${name}»`;
        showNotice(msg);
      }
    },
    [applyOpenedWorkspaceBytes, showNotice]
  );

  const handleOpenRecentProject = useCallback(
    (item: RecentProjectItem) => {
      guardUnsaved(() => {
        if (item.path && isTauri()) {
          const fallbackExt = item.format === 'task' ? 'locus-task' : item.format;
          const fileName =
            item.path.split(/[\\/]/).pop() || `${item.name}.${fallbackExt}`;
          void handleOpenLocusPath(item.path, fileName, item.id);
          return;
        }
        if (!isTauri()) {
          showNotice(`Выберите «${item.name}» с диска (браузер не хранит путь к файлу)`);
        }
        void handleOpenProject();
      });
    },
    [guardUnsaved, handleOpenLocusPath, handleOpenProject, showNotice]
  );

  const handleSaveProject = useCallback(async () => {
    try {
      const target = await saveProjectDialog();
      if (target !== null) {
        showNotice(`Проект сохранён: ${target}`);
      }
    } catch (err) {
      showNotice(
        err instanceof Error ? err.message : 'Не удалось сохранить проект'
      );
    }
  }, [showNotice]);

  const handleCopySvg = useCallback(
    (ids?: string[]) => {
      void (async () => {
        try {
          const svg = await copySelectionAsSvg(ids);
          if (!svg) {
            showNotice('Выберите хотя бы один слой для копирования');
            return;
          }
          showNotice('SVG скопирован в буфер обмена');
        } catch (err) {
          showNotice(
            err instanceof Error ? err.message : 'Не удалось скопировать SVG'
          );
        }
      })();
    },
    [showNotice]
  );

  const handleExportSelectionSvg = useCallback(
    (ids?: string[]) => {
      void (async () => {
        try {
          const target = await exportSelectionDialog('svg', ids);
          if (target !== null) {
            showNotice(`Экспортировано: ${target}`);
          }
        } catch (err) {
          showNotice(
            err instanceof Error ? err.message : 'Не удалось экспортировать выделенное'
          );
        }
      })();
    },
    [showNotice]
  );

  const handleExportSelectionRaster = useCallback(
    (ids?: string[]) => {
      const resolved = ids ?? useEditorStore.getState().selectedIds;
      if (resolved.length === 0) {
        showNotice('Выберите хотя бы один слой для экспорта');
        return;
      }
      if (ids && ids.length > 0) {
        useEditorStore.setState({ selectedIds: ids, selectedNode: null });
      }
      openRasterExport('png', 'selection');
    },
    [openRasterExport, showNotice]
  );

  const insertDroppedImages = useCallback(
    async (entries: Array<{ name: string; bytes: Uint8Array }>) => {
      if (entries.length === 0) return;
      const registered = await Promise.all(
        entries.map(async (entry) => ({
          name: stripFileExtension(entry.name),
          asset: await registerAssetFromBytes({
            bytes: entry.bytes,
            name: entry.name,
            mimeType: inferImageMimeType(entry.name, entry.bytes),
          }),
        }))
      );

      setIsStartModalOpen(false);
      setIsHomeOpen?.(false);
      const st = useEditorStore.getState();
      const activeAb = getActiveArtboard(st.scene, st.activeArtboardId);
      const createdIds: string[] = [];

      if (registered.length === 1) {
        const { name, asset } = registered[0];
        const created = createImageLayer({
          assetId: asset.id,
          width: asset.naturalWidth,
          height: asset.naturalHeight,
          x: activeAb.x + activeAb.width / 2,
          y: activeAb.y + activeAb.height / 2,
          name,
        });
        createdIds.push(created.id);
      } else {
        const placements = computeImageGridPlacements(
          registered.map((r) => r.asset),
          activeAb,
          { padding: 48, gap: 24 }
        );
        const imageLayers: ImageLayer[] = registered.map(({ name, asset }, idx) => {
          const place = placements[idx];
          return {
            id: createLayerId('img'),
            name: name || `Изображение ${idx + 1}`,
            type: 'image',
            visible: true,
            locked: false,
            x: place.x,
            y: place.y,
            rotation: 0,
            scaleX: place.scale,
            scaleY: place.scale,
            opacity: 1,
            assetId: asset.id,
            width: place.width,
            height: place.height,
          };
        });
        const added = addLayers(imageLayers, { select: true });
        for (const layer of added) {
          createdIds.push(layer.id);
        }
      }

      if (createdIds.length > 0) {
        setSelectedIds(createdIds);
        setActiveTool('select');
      }
    },
    [setActiveTool, setIsHomeOpen, setIsStartModalOpen, setSelectedIds]
  );

  const handleImportBackgroundImage = useCallback(async () => {
    try {
      const file = await pickOpenFile({
        title: 'Фон артборда из изображения',
        filters: [
          { name: 'Изображения', extensions: ['png', 'jpg', 'jpeg', 'webp', 'svg'] },
        ],
      });
      if (!file) return;

      const asset = await registerAssetFromBytes({
        bytes: file.bytes,
        name: file.name,
        mimeType: inferImageMimeType(file.name, file.bytes),
      });

      const st = useEditorStore.getState();
      const scene = st.scene;
      const activeAb = getActiveArtboard(scene, st.activeArtboardId);
      const previous = flattenLayers(scene.layers).find(
        (layer) => layer.type === 'image' && layer.name === BACKGROUND_LAYER_NAME
      );
      const coverScale = Math.max(
        activeAb.width / Math.max(1, asset.naturalWidth),
        activeAb.height / Math.max(1, asset.naturalHeight)
      );

      runCommandBatch(() => {
        if (previous) {
          deleteLayers([previous.id]);
        }
        const layer: ImageLayer = {
          id: createLayerId('img'),
          name: BACKGROUND_LAYER_NAME,
          type: 'image',
          visible: true,
          locked: true,
          x: activeAb.x + activeAb.width / 2,
          y: activeAb.y + activeAb.height / 2,
          rotation: 0,
          scaleX: coverScale,
          scaleY: coverScale,
          opacity: 1,
          assetId: asset.id,
          width: asset.naturalWidth,
          height: asset.naturalHeight,
        };
        const created = addLayer(layer, { select: false });
        reorderLayer(created.id, 'back');
      });

      showNotice('Фон артборда заменён изображением');
    } catch (err) {
      showNotice(
        err instanceof Error ? err.message : 'Не удалось загрузить фон артборда'
      );
    }
  }, [showNotice]);

  const handlePlaceImage = useCallback(async () => {
    let selectedName = '';
    try {
      const files = await pickOpenFiles({
        title: 'Вставить изображение',
        filters: [
          { name: 'Изображения', extensions: ['png', 'jpg', 'jpeg', 'webp'] },
        ],
      });
      if (files.length === 0) return;
      selectedName = files[0].name;
      await insertDroppedImages(files.map((f) => ({ name: f.name, bytes: f.bytes })));
    } catch (err) {
      showNotice(
        err instanceof Error
          ? err.message
          : selectedName
            ? `Не удалось загрузить изображение «${selectedName}»`
            : 'Не удалось выбрать изображение'
      );
    }
  }, [insertDroppedImages, showNotice]);

  const insertSvgFiles = useCallback(
    async (entries: Array<{ name: string; bytes: Uint8Array }>) => {
      if (entries.length === 0) return;
      const st = useEditorStore.getState();
      const activeAb = getActiveArtboard(st.scene, st.activeArtboardId);
      const decoder = new TextDecoder('utf-8');
      const collected: ReturnType<typeof addLayers> = [];
      const allWarnings = new Set<string>();

      for (const entry of entries) {
        const svgText = decoder.decode(entry.bytes);
        const result = await parseSvgToLayers(svgText, {
          fileName: entry.name,
          targetArtboard: {
            width: activeAb.width,
            height: activeAb.height,
          },
        });
        const shifted =
          activeAb.x !== 0 || activeAb.y !== 0
            ? result.layers.map((layer) => ({
                ...layer,
                x: layer.x + activeAb.x,
                y: layer.y + activeAb.y,
              }))
            : result.layers;
        collected.push(...shifted);
        for (const w of result.warnings) {
          allWarnings.add(w);
        }
      }

      if (collected.length === 0) {
        showNotice(
          entries.length === 1
            ? `В SVG «${entries[0].name}» не найдено векторных объектов`
            : 'В выбранных SVG не найдено векторных объектов'
        );
        return;
      }

      setIsStartModalOpen(false);
      setIsHomeOpen?.(false);
      addLayers(collected);
      useEditorStore.getState().markExternalVectorImported();
      setActiveTool('select');

      const firstWarning = allWarnings.values().next().value;
      const suffix = firstWarning ? ` (${firstWarning})` : '';
      showNotice(
        entries.length === 1
          ? `Импортировано из «${entries[0].name}»: ${collected.length} сл.${suffix}`
          : `Импортировано слоёв из SVG: ${collected.length}${suffix}`
      );
    },
    [setActiveTool, setIsHomeOpen, setIsStartModalOpen, showNotice]
  );

  const handleImportSvg = useCallback(async () => {
    let selectedName = '';
    try {
      const file = await pickOpenFile({
        title: 'Импорт SVG в векторные слои',
        filters: [{ name: 'SVG Vector', extensions: ['svg'] }],
      });
      if (!file) return;
      selectedName = file.name;
      await insertSvgFiles([file]);
    } catch (err) {
      showNotice(
        err instanceof Error
          ? err.message
          : selectedName
            ? `Не удалось импортировать SVG «${selectedName}»`
            : 'Не удалось выбрать SVG'
      );
    }
  }, [insertSvgFiles, showNotice]);

  const handleReplaceImage = useCallback(
    async (layerId: string) => {
      let selectedName = '';
      try {
        const file = await pickOpenFile({
          title: 'Заменить изображение',
          filters: [
            {
              name: 'Изображения',
              extensions: ['png', 'jpg', 'jpeg', 'webp', 'svg'],
            },
          ],
        });
        if (!file) return;
        selectedName = file.name;
        const asset = await registerAssetFromBytes({
          bytes: file.bytes,
          name: file.name,
          mimeType: inferImageMimeType(file.name, file.bytes),
        });
        replaceImageLayerAsset(layerId, asset);
      } catch (err) {
        showNotice(
          err instanceof Error
            ? err.message
            : selectedName
              ? `Не удалось заменить изображение «${selectedName}»`
              : 'Не удалось выбрать изображение'
        );
      }
    },
    [showNotice]
  );

  useEffect(() => {
    let disposed = false;
    let unlisten: (() => void) | undefined;

    if (!launchFileHandled) {
      void (async () => {
        try {
          cachedLaunchFilePromise ??= takeLaunchFile();
          const file = await cachedLaunchFilePromise;
          if (disposed || launchFileHandled || !file) return;
          launchFileHandled = true;
          if (/\.(?:locus(?:-task)?|ai|fig)$/i.test(file.name)) {
            await applyOpenedWorkspaceBytes(file.name, file.bytes, file.path);
          } else if (/\.svg$/i.test(file.name)) {
            await applyOpenedWorkspaceBytes(file.name, file.bytes, file.path);
          } else if (/\.(png|jpe?g|webp)$/i.test(file.name)) {
            setIsHomeOpen?.(false);
            await insertDroppedImages([{ name: file.name, bytes: file.bytes }]);
          }
        } catch (err) {
          showNotice(
            err instanceof Error
              ? err.message
              : 'Не удалось открыть файл запуска'
          );
        }
      })();
    }

    void subscribeFileDrop(
      (paths) => {
        if (disposed) return;
        void (async () => {
          const locusPaths = paths.filter((p) => /\.locus$/i.test(p));
          if (locusPaths.length > 1) {
            guardUnsaved(() => {
              void (async () => {
                try {
                  const entries = await Promise.all(
                    locusPaths.map(async (p) => ({
                      name: p.split(/[\\/]/).pop() || 'work.locus',
                      path: p,
                      bytes: await readFileBytes(p),
                    }))
                  );
                  await handleOpenReviewBatch(entries);
                } catch (err) {
                  showNotice(
                    err instanceof Error ? err.message : 'Не удалось открыть стопку работ'
                  );
                }
              })();
            });
            return;
          }
          const workspacePath = paths.find((p) => /\.(?:locus(?:-task)?|ai|fig)$/i.test(p));
          if (workspacePath) {
            guardUnsaved(() => {
              void handleOpenLocusPath(
                workspacePath,
                workspacePath.split(/[\\/]/).pop() || 'project.locus'
              );
            });
            return;
          }
          const svgPaths = paths.filter((p) => /\.svg$/i.test(p));
          const rasterPaths = paths.filter((p) =>
            /\.(png|jpe?g|webp)$/i.test(p)
          );
          if (svgPaths.length === 0 && rasterPaths.length === 0) return;

          try {
            if (svgPaths.length > 0) {
              const svgEntries = await Promise.all(
                svgPaths.map(async (p) => ({
                  name: p.split(/[\\/]/).pop() || 'vector.svg',
                  bytes: await readFileBytes(p),
                }))
              );
              await insertSvgFiles(svgEntries);
            }
            if (rasterPaths.length > 0) {
              const entries = await Promise.all(
                rasterPaths.map(async (p) => ({
                  name: p.split(/[\\/]/).pop() || 'image.png',
                  bytes: await readFileBytes(p),
                }))
              );
              await insertDroppedImages(entries);
            }
          } catch (err) {
            showNotice(
              err instanceof Error
                ? err.message
                : 'Не удалось прочитать перетащенный файл'
            );
          }
        })();
      },
      (hovering) => {
        if (!disposed) setIsFileDragHover(hovering);
      }
    )
      .then((fn) => {
        if (disposed) {
          fn();
        } else {
          unlisten = fn;
        }
      })
      .catch(() => {});

    return () => {
      disposed = true;
      unlisten?.();
    };
  }, [
    applyOpenedWorkspaceBytes,
    canvasRef,
    guardUnsaved,
    handleOpenLocusPath,
    handleOpenReviewBatch,
    insertDroppedImages,
    insertSvgFiles,
    setIsHomeOpen,
    setIsStartModalOpen,
    showNotice,
  ]);

  const handleExportDocument = useCallback(
    (format: ExportKind) => {
      if (format === 'png' || format === 'jpg') {
        openRasterExport(format, 'artboard');
        return;
      }
      void (async () => {
        try {
          const target = await exportDocumentDialog(format);
          if (target !== null) {
            showNotice(`Экспортировано: ${target}`);
          }
        } catch (err) {
          showNotice(
            err instanceof Error
              ? err.message
              : `Не удалось экспортировать .${format}`
          );
        }
      })();
    },
    [openRasterExport, showNotice]
  );

  const handleQuickExportPng = useCallback(() => {
    void (async () => {
      try {
        const target = await quickExportPngDialog();
        if (target !== null) {
          showNotice(`Экспортировано: ${target}`);
        }
      } catch (err) {
        showNotice(
          err instanceof Error ? err.message : 'Не удалось экспортировать PNG'
        );
      }
    })();
  }, [showNotice]);

  const handleUploadFont = useCallback(async () => {
    let selectedName = '';
    try {
      const file = await pickOpenFile({
        title: 'Загрузить шрифт в проект',
        filters: [{ name: 'Шрифты', extensions: ['ttf', 'otf', 'woff2'] }],
      });
      if (!file) return;
      selectedName = file.name;
      const entry = await registerProjectFontFromBytes({
        bytes: file.bytes,
        fileName: file.name,
      });
      const st = useEditorStore.getState();
      const textIds = st.selectedIds.filter((id) => {
        const layer = findLayerById(st.scene.layers, id);
        return layer?.type === 'text' && !layer.locked;
      });
      if (textIds.length > 0) {
        updateLayers(textIds, (l) => {
          if (l.type !== 'text') return l;
          const nextStyle =
            entry.style === 'italic'
              ? 'italic'
              : resolveEffectiveFontStyle(entry.family, l.fontStyle);
          return { ...l, fontFamily: entry.family, fontStyle: nextStyle };
        });
      }
      showNotice(`Шрифт «${entry.family}» загружен`);
    } catch (err) {
      showNotice(
        err instanceof Error
          ? err.message
          : selectedName
            ? `Не удалось загрузить шрифт «${selectedName}»`
            : 'Не удалось выбрать файл шрифта'
      );
    }
  }, [showNotice]);

  const handleExportArtboard = useCallback(
    (kind: ExportKind, artboardId: string) => {
      if (kind === 'png' || kind === 'jpg') {
        setActiveArtboardId(artboardId);
        openRasterExport(kind, 'artboard');
        return;
      }
      void (async () => {
        try {
          const target = await exportDocumentDialog(kind, artboardId);
          if (target !== null) {
            showNotice(`Экспортировано: ${target}`);
          }
        } catch (err) {
          showNotice(
            err instanceof Error ? err.message : `Не удалось экспортировать .${kind}`
          );
        }
      })();
    },
    [openRasterExport, setActiveArtboardId, showNotice]
  );

  const handleDragOver = useCallback((e: DragEvent<HTMLDivElement>) => {
    if (isTauri()) return;
    if (e.dataTransfer?.types.includes('Files')) {
      e.preventDefault();
      setIsFileDragHover(true);
    }
  }, []);

  const handleDragLeave = useCallback((e: DragEvent<HTMLDivElement>) => {
    if (isTauri()) return;
    if (
      e.currentTarget === e.target ||
      !e.currentTarget.contains(e.relatedTarget as Node)
    ) {
      setIsFileDragHover(false);
    }
  }, []);

  const handleDrop = useCallback(
    (e: DragEvent<HTMLDivElement>) => {
      if (isTauri()) return;
      e.preventDefault();
      setIsFileDragHover(false);
      const files = Array.from(e.dataTransfer?.files ?? []);
      const locusFiles = files.filter((f) => /\.locus$/i.test(f.name));
      if (locusFiles.length > 1) {
        showNotice('Проверка стопки работ (.locus) доступна только в полной версии для ПК');
        return;
      }
      const workspaceFile = files.find((f) => /\.(?:locus(?:-task)?|ai|fig)$/i.test(f.name));
      if (workspaceFile) {
        guardUnsaved(() => {
          void (async () => {
            try {
              await applyOpenedWorkspaceBytes(
                workspaceFile.name,
                new Uint8Array(await workspaceFile.arrayBuffer())
              );
            } catch (err) {
              showNotice(
                err instanceof Error ? err.message : 'Не удалось открыть файл'
              );
            }
          })();
        });
        return;
      }
      const svgFiles = files.filter((f) => /\.svg$/i.test(f.name));
      const rasterFiles = files.filter((f) =>
        /\.(png|jpe?g|webp)$/i.test(f.name)
      );
      if (svgFiles.length === 0 && rasterFiles.length === 0) return;

      void (async () => {
        try {
          if (svgFiles.length > 0) {
            const svgEntries = await Promise.all(
              svgFiles.map(async (file) => ({
                name: file.name,
                bytes: new Uint8Array(await file.arrayBuffer()),
              }))
            );
            await insertSvgFiles(svgEntries);
          }
          if (rasterFiles.length > 0) {
            const entries = await Promise.all(
              rasterFiles.map(async (file) => ({
                name: file.name,
                bytes: new Uint8Array(await file.arrayBuffer()),
              }))
            );
            await insertDroppedImages(entries);
          }
        } catch (err) {
          showNotice(
            err instanceof Error
              ? err.message
              : 'Не удалось прочитать перетащенный файл'
          );
        }
      })();
    },
    [
      applyOpenedWorkspaceBytes,
      canvasRef,
      guardUnsaved,
      insertDroppedImages,
      insertSvgFiles,
      setIsStartModalOpen,
      showNotice,
    ]
  );

  return {
    isFileDragHover,
    handleOpenProject,
    handleOpenRecentProject,
    requestOpenProject,
    requestNewProject,
    handleOpenLocusPath,
    handleSaveProject,
    handleCopySvg,
    handleExportSelectionSvg,
    handleExportSelectionRaster,
    handleImportBackgroundImage,
    handlePlaceImage,
    handleImportSvg,
    handleReplaceImage,
    handleExportDocument,
    handleQuickExportPng,
    handleUploadFont,
    handleExportArtboard,
    handleDragOver,
    handleDragLeave,
    handleDrop,
  };
}
