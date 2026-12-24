import { useCallback, type RefObject } from 'react';
import {
  openWorkspaceBytes,
  openWorkspaceFileDialog,
} from '../core/documentFile';
import {
  inferRecentFormatFromFileName,
  recordRecentProject,
  removeRecentProject,
  type RecentProjectItem,
} from '../core/recentProjects';
import { useEditorStore } from '../core/store';
import type { ToolType } from '../core/types';
import { loadReviewBatchFromFiles } from '../education/reviewBatch';
import { activateLoadedTask } from '../education/taskStore';
import type { PaperCanvasHandle } from '../engine/PaperCanvas';
import { isTauri, readFileBytes } from '../platform/io';
import { useClipboardPaste } from './fileHandlers/clipboardPaste';
import {
  isMissingFileError,
  resetLaunchFileCacheForTest,
  useFileDrop,
} from './fileHandlers/fileDrop';
import {
  computeImageGridPlacements,
  useImageAndSvgPlacement,
  type GridImagePlacement,
} from './fileHandlers/imagePlacement';
import {
  scheduleThumbnailCapture,
  useProjectExport,
} from './fileHandlers/projectExport';

export {
  computeImageGridPlacements,
  resetLaunchFileCacheForTest,
  type GridImagePlacement,
};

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
  isFontImportOpen?: boolean;
  isPasteDisabled?: boolean;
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
  isFontImportOpen = false,
  isPasteDisabled = false,
}: UseFileHandlersOptions) {
  const applyOpenedWorkspaceBytes = useCallback(
    async (fileName: string, bytes: Uint8Array, filePath?: string) => {
      const currentCamera = canvasRef.current?.getViewportCamera() ?? null;
      const opened = await openWorkspaceBytes(fileName, bytes, {
        filePath,
        camera: currentCamera,
      });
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
      if (opened.existingTab) {
        setIsStartModalOpen(false);
        setIsHomeOpen?.(false);
        requestAnimationFrame(() => {
          if (opened.existingCamera) {
            canvasRef.current?.setViewportCamera(opened.existingCamera);
          }
        });
        showNotice(`Переключено на открытую вкладку «${opened.scene.name}»`);
        return;
      }
      if (filePath && /\.locus$/i.test(fileName)) {
        useEditorStore.getState().setCurrentFilePath(filePath);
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
      const currentCamera = canvasRef.current?.getViewportCamera() ?? null;
      const opened = await openWorkspaceFileDialog({ camera: currentCamera });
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
      if (opened.existingTab) {
        setIsStartModalOpen(false);
        setIsHomeOpen?.(false);
        requestAnimationFrame(() => {
          if (opened.existingCamera) {
            canvasRef.current?.setViewportCamera(opened.existingCamera);
          }
        });
        showNotice(`Переключено на открытую вкладку «${opened.scene.name}»`);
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
    void handleOpenProject();
  }, [handleOpenProject]);

  const requestNewProject = useCallback(() => {
    setIsStartModalOpen(true);
  }, [setIsStartModalOpen]);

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
    },
    [handleOpenLocusPath, handleOpenProject, showNotice]
  );

  const placement = useImageAndSvgPlacement({
    showNotice,
    setIsStartModalOpen,
    setIsHomeOpen,
    setActiveTool,
    setSelectedIds,
  });

  const clipboard = useClipboardPaste({
    isPasteDisabled,
    insertDroppedImages: placement.insertDroppedImages,
    insertSvgFiles: placement.insertSvgFiles,
    showNotice,
  });

  const fileDrop = useFileDrop({
    isFontImportOpen,
    guardUnsaved,
    showNotice,
    setIsHomeOpen,
    applyOpenedWorkspaceBytes,
    handleOpenLocusPath,
    handleOpenReviewBatch,
    insertDroppedImages: placement.insertDroppedImages,
    insertSvgFiles: placement.insertSvgFiles,
  });

  const exporter = useProjectExport({
    showNotice,
    setActiveArtboardId,
    openRasterExport,
  });

  return {
    isFileDragHover: fileDrop.isFileDragHover,
    handleOpenProject,
    handleOpenRecentProject,
    requestOpenProject,
    requestNewProject,
    handleOpenLocusPath,
    handleSaveProject: exporter.handleSaveProject,
    handleCopySvg: exporter.handleCopySvg,
    handlePasteFromClipboard: clipboard.handlePasteFromClipboard,
    scheduleNativePasteFallback: clipboard.scheduleNativePasteFallback,
    handleExportSelectionSvg: exporter.handleExportSelectionSvg,
    handleExportSelectionRaster: exporter.handleExportSelectionRaster,
    handleImportBackgroundImage: placement.handleImportBackgroundImage,
    handlePlaceImage: placement.handlePlaceImage,
    handleImportSvg: placement.handleImportSvg,
    handleReplaceImage: placement.handleReplaceImage,
    handleExportDocument: exporter.handleExportDocument,
    handleQuickExportPng: exporter.handleQuickExportPng,
    handleExportArtboard: exporter.handleExportArtboard,
    handleDragOver: fileDrop.handleDragOver,
    handleDragLeave: fileDrop.handleDragLeave,
    handleDrop: fileDrop.handleDrop,
  };
}
