import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type DragEvent,
} from 'react';
import { FONT_FILE_REGEX, importLocalFontEntries } from '../../core/fonts';
import { useReviewStore } from '../../education/reviewStore';
import {
  loadTracingReferenceFromBytes,
  TRACING_IMAGE_FILE_REGEX,
} from '../../education/taskStore';
import {
  IS_WEB_DEMO,
  isTauri,
  readFileBytes,
  subscribeFileDrop,
  takeLaunchFile,
  type FileDropPosition,
} from '../../platform/io';

let cachedLaunchFilePromise: ReturnType<typeof takeLaunchFile> | null = null;
let launchFileHandled = false;

export function resetLaunchFileCacheForTest(): void {
  cachedLaunchFilePromise = null;
  launchFileHandled = false;
}

export function isMissingFileError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : typeof err === 'string' ? err : '';
  return /enoent|no such file|cannot find the (?:file|path)|not found|os error (?:2|3)|не уда[ёе]тся найти/i.test(
    msg
  );
}

function findTracingDropzoneAt(pos?: FileDropPosition): HTMLElement | null {
  if (
    !pos ||
    typeof document === 'undefined' ||
    typeof document.elementFromPoint !== 'function'
  ) {
    return null;
  }
  const hit = document.elementFromPoint(pos.x, pos.y);
  const zone = hit instanceof Element ? hit.closest('[data-tracing-dropzone="true"]') : null;
  return zone instanceof HTMLElement ? zone : null;
}

export interface UseFileDropOptions {
  isFontImportOpen: boolean;
  guardUnsaved: (action: () => void) => void;
  showNotice: (message: string) => void;
  setIsHomeOpen?: (open: boolean) => void;
  applyOpenedWorkspaceBytes: (
    fileName: string,
    bytes: Uint8Array,
    filePath?: string
  ) => Promise<void>;
  handleOpenLocusPath: (path: string, name: string, recentId?: string) => Promise<void>;
  handleOpenReviewBatch: (
    entries: Array<{ name: string; path?: string; bytes: Uint8Array }>
  ) => Promise<void>;
  insertDroppedImages: (entries: Array<{ name: string; bytes: Uint8Array }>) => Promise<void>;
  insertSvgFiles: (
    entries: Array<{ name: string; bytes: Uint8Array }>,
    options?: { silent?: boolean }
  ) => Promise<number>;
}

export function useFileDrop({
  isFontImportOpen,
  guardUnsaved,
  showNotice,
  setIsHomeOpen,
  applyOpenedWorkspaceBytes,
  handleOpenLocusPath,
  handleOpenReviewBatch,
  insertDroppedImages,
  insertSvgFiles,
}: UseFileDropOptions) {
  const [isFileDragHover, setIsFileDragHover] = useState(false);
  const isFontImportOpenRef = useRef(isFontImportOpen);
  isFontImportOpenRef.current = isFontImportOpen;
  const tauriTracingZoneRef = useRef<HTMLElement | null>(null);

  const setTauriTracingDropActive = useCallback((zone: HTMLElement | null) => {
    const prev = tauriTracingZoneRef.current;
    if (prev && prev !== zone) {
      prev.removeAttribute('data-tauri-drop-active');
    }
    if (zone) {
      zone.setAttribute('data-tauri-drop-active', 'true');
    }
    tauriTracingZoneRef.current = zone;
  }, []);

  useEffect(() => {
    if (isFontImportOpen) {
      setIsFileDragHover(false);
      setTauriTracingDropActive(null);
    }
  }, [isFontImportOpen, setTauriTracingDropActive]);

  const importDroppedFontEntries = useCallback(
    async (entries: Array<{ name: string; bytes: Uint8Array }>) => {
      if (entries.length === 0) return;
      const result = await importLocalFontEntries(entries, {
        applyToSelection: !useReviewStore.getState().isReviewReadOnly,
      });
      if (result.notice && result.errors.length > 0) {
        showNotice(`${result.notice} · Ошибка: ${result.errors[0]}`);
      } else if (result.notice) {
        showNotice(result.notice);
      } else if (result.errors.length > 0) {
        showNotice(result.errors.join(' · '));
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
      (paths, position) => {
        if (disposed) return;
        setTauriTracingDropActive(null);
        void (async () => {
          const tracingZone = findTracingDropzoneAt(position);
          if (tracingZone) {
            const rasterPath = paths.find((p) => TRACING_IMAGE_FILE_REGEX.test(p));
            if (rasterPath) {
              try {
                const name = rasterPath.split(/[\\/]/).pop() || 'reference.png';
                const bytes = await readFileBytes(rasterPath);
                const ref = loadTracingReferenceFromBytes(name, bytes);
                showNotice(`Эталон загружен: ${ref.name}`);
              } catch (err) {
                showNotice(
                  err instanceof Error
                    ? err.message
                    : 'Не удалось загрузить эталон для кальки'
                );
              }
              return;
            }
            if (
              !paths.some((p) =>
                /\.(?:locus(?:-task)?|ai|fig|ttf|otf|woff2)$/i.test(p)
              )
            ) {
              showNotice('Для кальки поддерживаются только изображения PNG, JPG и WebP');
              return;
            }
          }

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
          const fontPaths = isFontImportOpenRef.current
            ? []
            : paths.filter((p) => FONT_FILE_REGEX.test(p));
          const svgPaths = paths.filter((p) => /\.svg$/i.test(p));
          const rasterPaths = paths.filter((p) =>
            /\.(png|jpe?g|webp)$/i.test(p)
          );
          if (
            fontPaths.length === 0 &&
            svgPaths.length === 0 &&
            rasterPaths.length === 0
          ) {
            return;
          }

          try {
            if (
              useReviewStore.getState().isReviewReadOnly &&
              (fontPaths.length > 0 || svgPaths.length > 0 || rasterPaths.length > 0)
            ) {
              showNotice('В режиме проверки работы нельзя вставлять файлы на холст');
              return;
            }
            if (fontPaths.length > 0) {
              const fontEntries = await Promise.all(
                fontPaths.map(async (p) => ({
                  name: p.split(/[\\/]/).pop() || 'font.ttf',
                  bytes: await readFileBytes(p),
                }))
              );
              await importDroppedFontEntries(fontEntries);
            }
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
      (hovering, position) => {
        if (disposed) return;
        if (!hovering || isFontImportOpenRef.current) {
          setTauriTracingDropActive(null);
          setIsFileDragHover(false);
          return;
        }
        const tracingZone = findTracingDropzoneAt(position);
        setTauriTracingDropActive(tracingZone);
        setIsFileDragHover(!tracingZone);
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
      setTauriTracingDropActive(null);
      unlisten?.();
    };
  }, [
    applyOpenedWorkspaceBytes,
    guardUnsaved,
    handleOpenLocusPath,
    handleOpenReviewBatch,
    importDroppedFontEntries,
    insertDroppedImages,
    insertSvgFiles,
    setIsHomeOpen,
    setTauriTracingDropActive,
    showNotice,
  ]);

  const handleDragOver = useCallback((e: DragEvent<HTMLDivElement>) => {
    if (isTauri()) return;
    if (
      isFontImportOpenRef.current ||
      (e.target instanceof Element &&
        e.target.closest('[data-tracing-dropzone="true"]'))
    ) {
      setIsFileDragHover(false);
      return;
    }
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
      if (
        e.target instanceof Element &&
        e.target.closest('[data-tracing-dropzone="true"]')
      ) {
        setIsFileDragHover(false);
        return;
      }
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
        if (IS_WEB_DEMO && /\.(?:locus-task|ai|fig)$/i.test(workspaceFile.name)) {
          showNotice('Форматы .locus-task, .ai и .fig доступны только в полной версии для ПК');
          return;
        }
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
      const fontFiles = isFontImportOpenRef.current
        ? []
        : files.filter((f) => FONT_FILE_REGEX.test(f.name));
      const svgFiles = files.filter((f) => /\.svg$/i.test(f.name));
      const rasterFiles = files.filter((f) =>
        /\.(png|jpe?g|webp)$/i.test(f.name)
      );
      if (
        fontFiles.length === 0 &&
        svgFiles.length === 0 &&
        rasterFiles.length === 0
      ) {
        return;
      }

      void (async () => {
        try {
          if (
            useReviewStore.getState().isReviewReadOnly &&
            (fontFiles.length > 0 || svgFiles.length > 0 || rasterFiles.length > 0)
          ) {
            showNotice('В режиме проверки работы нельзя вставлять файлы на холст');
            return;
          }
          if (fontFiles.length > 0) {
            const fontEntries = await Promise.all(
              fontFiles.map(async (file) => ({
                name: file.name,
                bytes: new Uint8Array(await file.arrayBuffer()),
              }))
            );
            await importDroppedFontEntries(fontEntries);
          }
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
      guardUnsaved,
      importDroppedFontEntries,
      insertDroppedImages,
      insertSvgFiles,
      showNotice,
    ]
  );

  return {
    isFileDragHover,
    handleDragOver,
    handleDragLeave,
    handleDrop,
  };
}
