import { useCallback, useEffect, useRef } from 'react';
import {
  extractSvgMarkupFromClipboard,
  isLocusClipboardText,
  pasteLayers,
  pasteLayersFromJson,
} from '../../core/clipboard';
import { useReviewStore } from '../../education/reviewStore';
import {
  isTauri,
  readFileBytes,
  readSystemClipboardFiles,
  readSystemClipboardImage,
  readSystemClipboardText,
} from '../../platform/io';
import { defaultClipboardImageName } from './imagePlacement';

export function isEditableTarget(target: EventTarget | null): boolean {
  const candidates = [
    typeof document !== 'undefined' ? document.activeElement : null,
    target,
  ];
  for (const item of candidates) {
    if (!(item instanceof HTMLElement)) continue;
    const tag = item.tagName;
    if (
      tag === 'INPUT' ||
      tag === 'TEXTAREA' ||
      tag === 'SELECT' ||
      item.isContentEditable
    ) {
      return true;
    }
  }
  return false;
}

export interface UseClipboardPasteOptions {
  isPasteDisabled: boolean;
  insertDroppedImages: (entries: Array<{ name: string; bytes: Uint8Array }>) => Promise<void>;
  insertSvgFiles: (
    entries: Array<{ name: string; bytes: Uint8Array }>,
    options?: { silent?: boolean }
  ) => Promise<number>;
  showNotice: (message: string) => void;
}

export function useClipboardPaste({
  isPasteDisabled,
  insertDroppedImages,
  insertSvgFiles,
  showNotice,
}: UseClipboardPasteOptions) {
  const isPasteDisabledRef = useRef(isPasteDisabled);
  isPasteDisabledRef.current = isPasteDisabled;
  const pasteFallbackTimerRef = useRef<number | null>(null);

  const clearPasteFallbackTimer = useCallback(() => {
    if (pasteFallbackTimerRef.current !== null && typeof window !== 'undefined') {
      window.clearTimeout(pasteFallbackTimerRef.current);
      pasteFallbackTimerRef.current = null;
    }
  }, []);

  const pasteSystemClipboardFiles = useCallback(async (): Promise<boolean> => {
    if (!isTauri()) return false;
    const pastedPaths = await readSystemClipboardFiles();
    if (pastedPaths.length === 0) return false;

    const svgPaths = pastedPaths.filter((p) => /\.svg$/i.test(p));
    const rasterPaths = pastedPaths.filter((p) => /\.(png|jpe?g|webp)$/i.test(p));
    let pastedAny = false;

    if (svgPaths.length > 0) {
      const entries = await Promise.all(
        svgPaths.map(async (filePath) => ({
          name: filePath.split(/[\\/]/).pop() || 'clipboard.svg',
          bytes: await readFileBytes(filePath),
        }))
      );
      const added = await insertSvgFiles(entries, { silent: true });
      if (added > 0) {
        showNotice('SVG вставлен из буфера');
        pastedAny = true;
      }
    }

    if (rasterPaths.length > 0) {
      const entries = await Promise.all(
        rasterPaths.map(async (filePath) => ({
          name: filePath.split(/[\\/]/).pop() || 'image.png',
          bytes: await readFileBytes(filePath),
        }))
      );
      await insertDroppedImages(entries);
      showNotice(
        entries.length > 1
          ? `Вставлено изображений из буфера: ${entries.length}`
          : 'Изображение вставлено из буфера'
      );
      pastedAny = true;
    }

    return pastedAny;
  }, [insertDroppedImages, insertSvgFiles, showNotice]);

  const pasteClipboardTextContent = useCallback(
    async (text: string): Promise<boolean> => {
      if (isLocusClipboardText(text)) {
        const created = pasteLayersFromJson(text, { inPlace: false });
        if (created.length === 0) {
          showNotice('Буфер обмена пуст');
        }
        return true;
      }
      const svgMarkup = extractSvgMarkupFromClipboard(text);
      if (svgMarkup) {
        const added = await insertSvgFiles(
          [
            {
              name: 'clipboard.svg',
              bytes: new TextEncoder().encode(svgMarkup),
            },
          ],
          { silent: true }
        );
        if (added > 0) {
          showNotice('SVG вставлен из буфера');
        }
        return true;
      }
      return false;
    },
    [insertSvgFiles, showNotice]
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handlePaste = (event: ClipboardEvent) => {
      clearPasteFallbackTimer();
      if (
        event.defaultPrevented ||
        isPasteDisabledRef.current ||
        useReviewStore.getState().isReviewReadOnly ||
        isEditableTarget(event.target)
      ) {
        return;
      }

      const clipboardData = event.clipboardData;
      if (!clipboardData) return;

      const collectedFiles: File[] = [];
      if (clipboardData.items && clipboardData.items.length > 0) {
        for (const item of Array.from(clipboardData.items)) {
          if (item.kind === 'file') {
            const file = item.getAsFile();
            if (file) collectedFiles.push(file);
          }
        }
      }
      if (
        collectedFiles.length === 0 &&
        clipboardData.files &&
        clipboardData.files.length > 0
      ) {
        collectedFiles.push(...Array.from(clipboardData.files));
      }

      const imageFiles = collectedFiles.filter(
        (f) =>
          /^image\/(png|jpeg|webp)$/i.test(f.type) ||
          /\.(png|jpe?g|webp)$/i.test(f.name)
      );
      const svgFiles = collectedFiles.filter(
        (f) => f.type === 'image/svg+xml' || /\.svg$/i.test(f.name)
      );
      const svgMimeText = clipboardData.getData('image/svg+xml') || '';
      const plainText = clipboardData.getData('text/plain') || '';

      event.preventDefault();

      void (async () => {
        try {
          if (imageFiles.length > 0) {
            const entries = await Promise.all(
              imageFiles.map(async (file, idx) => ({
                name:
                  file.name?.trim() ||
                  defaultClipboardImageName(file.type || 'image/png', idx),
                bytes: new Uint8Array(await file.arrayBuffer()),
              }))
            );
            await insertDroppedImages(entries);
            showNotice(
              entries.length > 1
                ? `Вставлено изображений из буфера: ${entries.length}`
                : 'Изображение вставлено из буфера'
            );
            return;
          }

          if (svgFiles.length > 0) {
            const entries = await Promise.all(
              svgFiles.map(async (file, idx) => ({
                name:
                  file.name?.trim() ||
                  (idx > 0 ? `clipboard_${idx + 1}.svg` : 'clipboard.svg'),
                bytes: new Uint8Array(await file.arrayBuffer()),
              }))
            );
            const added = await insertSvgFiles(entries, { silent: true });
            if (added > 0) {
              showNotice('SVG вставлен из буфера');
            }
            return;
          }

          const rawText = svgMimeText.trim() ? svgMimeText : plainText;
          if (await pasteClipboardTextContent(rawText)) {
            return;
          }

          if (await pasteSystemClipboardFiles()) {
            return;
          }

          if (!rawText.trim() && isTauri()) {
            const nativeImage = await readSystemClipboardImage();
            if (nativeImage) {
              await insertDroppedImages([
                {
                  name: defaultClipboardImageName(nativeImage.mimeType, 0),
                  bytes: nativeImage.bytes,
                },
              ]);
              showNotice('Изображение вставлено из буфера');
              return;
            }
            const nativeText = await readSystemClipboardText();
            if (nativeText && (await pasteClipboardTextContent(nativeText))) {
              return;
            }
          }

          const created = pasteLayers({ inPlace: false });
          if (created.length === 0) {
            showNotice('Буфер обмена пуст');
          }
        } catch (err) {
          showNotice(
            err instanceof Error
              ? err.message
              : 'Не удалось вставить из буфера обмена'
          );
        }
      })();
    };

    window.addEventListener('paste', handlePaste);
    return () => {
      clearPasteFallbackTimer();
      window.removeEventListener('paste', handlePaste);
    };
  }, [
    clearPasteFallbackTimer,
    insertDroppedImages,
    insertSvgFiles,
    pasteClipboardTextContent,
    pasteSystemClipboardFiles,
    showNotice,
  ]);

  const handlePasteFromClipboard = useCallback(
    async (inPlace = false) => {
      if (useReviewStore.getState().isReviewReadOnly) return;
      if (inPlace) {
        const created = pasteLayers({ inPlace: true });
        if (created.length === 0) {
          showNotice('Буфер обмена пуст');
        }
        return;
      }

      if (isTauri()) {
        try {
          if (await pasteSystemClipboardFiles()) {
            return;
          }
          const nativeImage = await readSystemClipboardImage();
          if (nativeImage) {
            await insertDroppedImages([
              {
                name: defaultClipboardImageName(nativeImage.mimeType, 0),
                bytes: nativeImage.bytes,
              },
            ]);
            showNotice('Изображение вставлено из буфера');
            return;
          }
          const nativeText = await readSystemClipboardText();
          if (nativeText && (await pasteClipboardTextContent(nativeText))) {
            return;
          }
        } catch {
          // Игнорируем ошибку нативного буфера и переходим к Web Clipboard API / локальному буферу
        }
      }

      const clipboard = globalThis.navigator?.clipboard;
      let readSucceeded = false;

      if (clipboard && typeof clipboard.read === 'function') {
        try {
          const items = await clipboard.read();
          readSucceeded = true;

          for (const item of items) {
            const imgType = item.types.find((t) =>
              /^image\/(png|jpeg|webp)$/i.test(t)
            );
            if (imgType) {
              const blob = await item.getType(imgType);
              const bytes = new Uint8Array(await blob.arrayBuffer());
              await insertDroppedImages([
                { name: defaultClipboardImageName(imgType, 0), bytes },
              ]);
              showNotice('Изображение вставлено из буфера');
              return;
            }
          }

          for (const item of items) {
            if (item.types.includes('image/svg+xml')) {
              const blob = await item.getType('image/svg+xml');
              const bytes = new Uint8Array(await blob.arrayBuffer());
              const added = await insertSvgFiles(
                [{ name: 'clipboard.svg', bytes }],
                { silent: true }
              );
              if (added > 0) {
                showNotice('SVG вставлен из буфера');
              }
              return;
            }
          }

          for (const item of items) {
            if (item.types.includes('text/plain')) {
              const blob = await item.getType('text/plain');
              const text = await blob.text();
              if (await pasteClipboardTextContent(text)) {
                return;
              }
            }
          }
        } catch {
          // Игнорируем отказ Clipboard API и переходим к readText / локальному буферу
        }
      }

      if (!readSucceeded && clipboard && typeof clipboard.readText === 'function') {
        try {
          const text = await clipboard.readText();
          if (await pasteClipboardTextContent(text)) {
            return;
          }
        } catch {
          // Переходим к локальному буферу
        }
      }

      const created = pasteLayers({ inPlace: false });
      if (created.length === 0) {
        showNotice('Буфер обмена пуст');
      }
    },
    [
      insertDroppedImages,
      insertSvgFiles,
      pasteClipboardTextContent,
      pasteSystemClipboardFiles,
      showNotice,
    ]
  );

  const scheduleNativePasteFallback = useCallback(() => {
    if (typeof window === 'undefined') return;
    clearPasteFallbackTimer();
    pasteFallbackTimerRef.current = window.setTimeout(() => {
      pasteFallbackTimerRef.current = null;
      if (
        isPasteDisabledRef.current ||
        useReviewStore.getState().isReviewReadOnly ||
        isEditableTarget(null)
      ) {
        return;
      }
      void handlePasteFromClipboard(false);
    }, 60);
  }, [clearPasteFallbackTimer, handlePasteFromClipboard]);

  return {
    handlePasteFromClipboard,
    scheduleNativePasteFallback,
  };
}
