import { textExportNotice } from '../../engine/textLayout';
import { useCallback } from 'react';
import { copySelectionAsSvg } from '../../core/clipboard';
import {
  exportDocumentDialog,
  exportSelectionDialog,
  quickExportPngDialog,
  saveProjectDialog,
  type ExportKind,
} from '../../core/documentFile';
import {
  renderSceneThumbnailDataUrl,
  updateRecentProjectThumbnail,
} from '../../core/recentProjects';
import { useEditorStore } from '../../core/store';
import type { Scene } from '../../core/types';

export function scheduleThumbnailCapture(recId: string | undefined, scene: Scene): void {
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

export interface UseProjectExportOptions {
  showNotice: (message: string) => void;
  setActiveArtboardId: (id: string) => void;
  openRasterExport: (format: 'png' | 'jpg', scope?: 'artboard' | 'selection') => void;
}

export function useProjectExport({
  showNotice,
  setActiveArtboardId,
  openRasterExport,
}: UseProjectExportOptions) {
  const warnAboutText = useCallback((kind: ExportKind, ids?: string[]) => {
    const notice = textExportNotice(useEditorStore.getState().scene.layers, kind, ids);
    if (notice) showNotice(notice);
  }, [showNotice]);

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
          warnAboutText('svg', ids ?? useEditorStore.getState().selectedIds);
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
    [showNotice, warnAboutText]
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

  const handleExportDocument = useCallback(
    (format: ExportKind) => {
      if (format === 'png' || format === 'jpg') {
        openRasterExport(format, 'artboard');
        return;
      }
      void (async () => {
        try {
          warnAboutText(format);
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
    [openRasterExport, showNotice, warnAboutText]
  );

  const handleQuickExportPng = useCallback(() => {
    void (async () => {
      try {
        warnAboutText('png');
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
  }, [showNotice, warnAboutText]);

  const handleExportArtboard = useCallback(
    (kind: ExportKind, artboardId: string) => {
      if (kind === 'png' || kind === 'jpg') {
        setActiveArtboardId(artboardId);
        openRasterExport(kind, 'artboard');
        return;
      }
      void (async () => {
        try {
          warnAboutText(kind);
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
    [openRasterExport, setActiveArtboardId, showNotice, warnAboutText]
  );

  return {
    handleSaveProject,
    handleCopySvg,
    handleExportSelectionSvg,
    handleExportSelectionRaster,
    handleExportDocument,
    handleQuickExportPng,
    handleExportArtboard,
  };
}
