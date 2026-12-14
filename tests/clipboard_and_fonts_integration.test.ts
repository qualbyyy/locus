// @vitest-environment jsdom
import { act, createElement, useRef, type ReactElement } from 'react';
import { createRoot } from 'react-dom/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useFileHandlers } from '../src/app/useFileHandlers';
import { useGlobalShortcuts } from '../src/app/useGlobalShortcuts';
import {
  clearClipboard,
  copySelectedLayers,
  extractSvgMarkupFromClipboard,
  isLocusClipboardText,
} from '../src/core/clipboard';
import {
  createTextLayer,
  resetDocument,
  updateLayers,
} from '../src/core/commands';
import {
  clearProjectFonts,
  getProjectFonts,
  importLocalFontEntries,
} from '../src/core/fonts';
import { useEditorStore } from '../src/core/store';
import { loadReviewBatchFromFiles } from '../src/education/reviewBatch';
import { useReviewStore } from '../src/education/reviewStore';
import { buildStandaloneSubmissionLocus } from '../src/education/taskEvaluator';
import { useTaskStore } from '../src/education/taskStore';
import { loadInterRegularBytes } from './helpers/fixtures';

const ioMocks = vi.hoisted(() => ({
  isTauri: vi.fn(() => false),
  saveFileBytes: vi.fn(async () => null as string | null),
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function mountNode(node: ReactElement) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(node);
  });
  return {
    container,
    cleanup: () => {
      act(() => {
        root.unmount();
      });
      container.remove();
    },
  };
}

vi.mock('../src/platform/io', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/platform/io')>();
  return {
    ...actual,
    isTauri: ioMocks.isTauri,
    saveFileBytes: ioMocks.saveFileBytes,
  };
});


const SAMPLE_FONT_BYTES = loadInterRegularBytes();

describe('Clipboard SVG, local font import, and hotkeys integration', () => {
  beforeEach(() => {
    clearClipboard();
    clearProjectFonts();
    useTaskStore.getState().closeTask();
    useReviewStore.getState().closeReview();
    resetDocument({
      name: 'QoL Test Doc',
      width: 1080,
      height: 1080,
      dpi: 300,
      unit: 'mm',
      background: '#ffffff',
      print: { bleedMm: 3, safeMarginMm: 5, colorMode: 'cmyk' },
    });
    ioMocks.isTauri.mockReset();
    ioMocks.isTauri.mockReturnValue(false);
    ioMocks.saveFileBytes.mockReset();
    ioMocks.saveFileBytes.mockResolvedValue(null);
  });

  describe('Block 1: clipboard SVG parser & shared local font import', () => {
    it('extracts external SVG markup from clipboard text and ignores locus/layers and plain text', () => {
      const plainSvg = '<svg width="24" height="24"><rect width="10" height="10"/></svg>';
      expect(extractSvgMarkupFromClipboard(`  ${plainSvg}\n`)).toBe(plainSvg);

      const withPrologue =
        '\uFEFF<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd">\n<!-- icon -->\n<svg viewBox="0 0 16 16"><circle cx="8" cy="8" r="6"/></svg><!-- end -->';
      expect(extractSvgMarkupFromClipboard(withPrologue)).toBe(
        '<svg viewBox="0 0 16 16"><circle cx="8" cy="8" r="6"/></svg>'
      );

      const locusJson = JSON.stringify({
        kind: 'locus/layers',
        version: 1,
        layers: [{ id: 'a' }],
      });
      expect(isLocusClipboardText(locusJson)).toBe(true);
      expect(extractSvgMarkupFromClipboard(locusJson)).toBeNull();

      expect(isLocusClipboardText(plainSvg)).toBe(false);
      expect(isLocusClipboardText('{"kind":"other","layers":[]}')).toBe(false);
      expect(isLocusClipboardText('обычный текст')).toBe(false);

      expect(extractSvgMarkupFromClipboard('Привет мир')).toBeNull();
      expect(extractSvgMarkupFromClipboard('Текст перед <svg></svg> текстом')).toBeNull();

      expect(extractSvgMarkupFromClipboard(`\`\`\`svg\n${plainSvg}\n\`\`\``)).toBe(plainSvg);
      expect(extractSvgMarkupFromClipboard(`${plainSvg}\n\`\`\``)).toBe(plainSvg);
    });

    it('registers dropped local fonts, applies to unlocked selected text layers, and ignores non-fonts', async () => {
      const unlockedText = createTextLayer({
        content: 'Заголовок',
        x: 200,
        y: 200,
        fontFamily: 'Lytkin',
      });
      const lockedText = createTextLayer({
        content: 'Заблокирован',
        x: 200,
        y: 300,
        fontFamily: 'Lytkin',
      });
      updateLayers([lockedText.id], { locked: true });
      useEditorStore.getState().setSelectedIds([unlockedText.id, lockedText.id]);

      const emptyRes = await importLocalFontEntries([
        { name: 'notes.txt', bytes: new Uint8Array([1, 2, 3]) },
      ]);
      expect(emptyRes.imported).toHaveLength(0);
      expect(emptyRes.notice).toBe('');

      const res = await importLocalFontEntries([
        { name: 'readme.md', bytes: new Uint8Array([1, 2]) },
        { name: 'Inter-Regular.ttf', bytes: SAMPLE_FONT_BYTES },
      ]);

      expect(res.errors).toHaveLength(0);
      expect(res.imported).toHaveLength(1);
      expect(res.imported[0].family).toBe('Inter');
      expect(res.notice).toContain('Inter');
      expect(getProjectFonts().some((f) => f.family === 'Inter')).toBe(true);

      const layers = useEditorStore.getState().scene.layers;
      const updatedUnlocked = layers.find((l) => l.id === unlockedText.id);
      const updatedLocked = layers.find((l) => l.id === lockedText.id);
      expect(updatedUnlocked?.type === 'text' && updatedUnlocked.fontFamily).toBe('Inter');
      expect(updatedLocked?.type === 'text' && updatedLocked.fontFamily).toBe('Lytkin');
    });
  });


  describe('Integration: Ctrl+V priority, teacher hotkeys & FontImportModal drop guard', () => {
    it('routes Ctrl+V for SVG markup, Locus layers, editable inputs, and blocks read-only review', async () => {
      const showNotice = vi.fn();
      let handlersApi: ReturnType<typeof useFileHandlers> | null = null;
      const onSaveReviewCopy = vi.fn();
      const onSwitchReviewBatch = vi.fn();

      function Harness({
        isFontImportOpen = false,
        isPasteDisabled = false,
      }: {
        isFontImportOpen?: boolean;
        isPasteDisabled?: boolean;
      }) {
        const canvasRef = useRef(null);
        handlersApi = useFileHandlers({
          canvasRef,
          guardUnsaved: (fn) => fn(),
          showNotice,
          setIsStartModalOpen: vi.fn(),
          setActiveTool: (tool) => useEditorStore.getState().setActiveTool(tool),
          setSelectedIds: (ids) => useEditorStore.getState().setSelectedIds(ids),
          setActiveArtboardId: (id) =>
            useEditorStore.getState().setActiveArtboardId(id),
          openRasterExport: vi.fn(),
          isFontImportOpen,
          isPasteDisabled,
        });
        useGlobalShortcuts({
          canvasRef,
          isStartModalOpen: false,
          isAcademyOpen: false,
          isCommandBarOpen: false,
          rasterExportOpen: false,
          fontImportOpen: isFontImportOpen,
          isUnsavedOpen: false,
          effectModalTarget: null,
          setActiveTool: (tool) => useEditorStore.getState().setActiveTool(tool),
          setSelectedIds: (ids) => useEditorStore.getState().setSelectedIds(ids),
          setSelectedNode: (node) => useEditorStore.getState().setSelectedNode(node),
          setEditingGroupId: (id) =>
            useEditorStore.getState().setEditingGroupId(id),
          setOutlineMode: vi.fn(),
          setNotice: vi.fn(),
          openTutorial: vi.fn(),
          toggleSettingsModal: vi.fn(),
          openCommandBar: vi.fn(),
          openRasterExport: vi.fn(),
          openVectorExport: vi.fn(),
          requestNewProject: vi.fn(),
          requestOpenProject: vi.fn(),
          handleSaveProject: vi.fn(),
          handlePasteFromClipboard: handlersApi.handlePasteFromClipboard,
          scheduleNativePasteFallback: handlersApi.scheduleNativePasteFallback,
          onSaveReviewCopy,
          onSwitchReviewBatch,
          handlePlaceImage: vi.fn(),
          handleCopySvg: vi.fn(),
          handleToggleRulers: vi.fn(),
          handleToggleGrid: vi.fn(),
          handleToggleSnap: vi.fn(),
          handleConvertToOutlines: vi.fn(),
          handleCombineCompound: vi.fn(),
          handleSplitCompound: vi.fn(),
          handleGroupLayers: vi.fn(),
          handleUngroupLayers: vi.fn(),
          handleToggleLock: vi.fn(),
          showNotice,
        });
        return null;
      }

      const mounted = mountNode(createElement(Harness));
      try {
        // 1. Native Ctrl+V keydown must NOT call preventDefault so native paste event fires
        const ctrlVDown = new KeyboardEvent('keydown', {
          code: 'KeyV',
          key: 'v',
          ctrlKey: true,
          cancelable: true,
        });
        act(() => {
          window.dispatchEvent(ctrlVDown);
        });
        expect(ctrlVDown.defaultPrevented).toBe(false);

        // 2. Paste external SVG markup via native paste event
        const svgPasteEvent = new Event('paste', { cancelable: true });
        Object.defineProperty(svgPasteEvent, 'clipboardData', {
          value: {
            items: [],
            files: [],
            getData: (type: string) =>
              type === 'text/plain'
                ? '<svg width="80" height="80"><rect width="80" height="80" fill="#ff0000"/></svg>'
                : '',
          },
        });
        await act(async () => {
          window.dispatchEvent(svgPasteEvent);
          await new Promise((r) => setTimeout(r, 85));
        });
        expect(svgPasteEvent.defaultPrevented).toBe(true);
        expect(useEditorStore.getState().scene.layers.length).toBeGreaterThan(0);

        // Native paste fired and cancelled fallback -> copiedLayers must not paste additionally
        const afterSvgCount = useEditorStore.getState().scene.layers.length;

        // 3. Copy Locus layer and paste via locus/layers clipboardData
        const firstLayerId = useEditorStore.getState().scene.layers[0].id;
        copySelectedLayers([firstLayerId]);
        const countBefore = afterSvgCount;
        const locusPasteEvent = new Event('paste', { cancelable: true });
        Object.defineProperty(locusPasteEvent, 'clipboardData', {
          value: {
            items: [],
            files: [],
            getData: (type: string) =>
              type === 'text/plain'
                ? JSON.stringify({ kind: 'locus/layers', version: 1, layers: [] })
                : '',
          },
        });
        await act(async () => {
          window.dispatchEvent(locusPasteEvent);
          await new Promise((r) => setTimeout(r, 20));
        });
        expect(useEditorStore.getState().scene.layers.length).toBe(countBefore + 1);

        // 3b. WebKitGTK fallback: Ctrl+V keydown WITHOUT native paste triggers 60ms fallback once
        const beforeFallbackCount = useEditorStore.getState().scene.layers.length;
        const fallbackDown = new KeyboardEvent('keydown', {
          code: 'KeyV',
          key: 'v',
          ctrlKey: true,
          cancelable: true,
        });
        await act(async () => {
          window.dispatchEvent(fallbackDown);
          await new Promise((r) => setTimeout(r, 95));
        });
        expect(fallbackDown.defaultPrevented).toBe(false);
        expect(useEditorStore.getState().scene.layers.length).toBe(beforeFallbackCount + 1);

        // 4. Paste inside <input> is ignored so browser text paste works natively
        const input = document.createElement('input');
        document.body.appendChild(input);
        input.focus();
        const inputPasteEvent = new Event('paste', { cancelable: true });
        Object.defineProperty(inputPasteEvent, 'clipboardData', {
          value: {
            items: [],
            files: [],
            getData: () => '<svg width="10" height="10"><rect width="10" height="10"/></svg>',
          },
        });
        act(() => {
          input.dispatchEvent(inputPasteEvent);
        });
        expect(inputPasteEvent.defaultPrevented).toBe(false);
        input.remove();

        // 5. FontImportModal open prevents global drag-and-drop font import
        const rerendered = mountNode(
          createElement(Harness, { isFontImportOpen: true })
        );
        try {
          const fakeDrop = {
            preventDefault: vi.fn(),
            target: document.body,
            dataTransfer: {
              files: [
                new File([SAMPLE_FONT_BYTES], 'Inter-Regular.ttf', {
                  type: 'font/ttf',
                }),
              ],
            },
          } as unknown as React.DragEvent<HTMLDivElement>;
          act(() => {
            handlersApi!.handleDrop(fakeDrop);
          });
          await new Promise((r) => setTimeout(r, 30));
          expect(getProjectFonts()).toHaveLength(0);
        } finally {
          rerendered.cleanup();
        }

        // 6. Teacher review hotkeys: P toggles pinMode only in read-only; Alt+2 sets approved; Ctrl+Shift+S saves copy
        const subBytes = await buildStandaloneSubmissionLocus(
          useEditorStore.getState().scene,
          { name: 'Тест Студент', group: 'Д-21' },
          'Плакат'
        );
        const sub2Bytes = await buildStandaloneSubmissionLocus(
          useEditorStore.getState().scene,
          { name: 'Тест Студент 2', group: 'Д-21' },
          'Плакат'
        );
        await loadReviewBatchFromFiles([
          { name: 'w1.locus', bytes: subBytes },
          { name: 'w2.locus', bytes: sub2Bytes },
        ]);

        // Blocked paste while read-only
        const roPaste = new Event('paste', { cancelable: true });
        Object.defineProperty(roPaste, 'clipboardData', {
          value: {
            items: [],
            files: [],
            getData: () => '<svg width="10" height="10"><rect width="10" height="10"/></svg>',
          },
        });
        act(() => {
          window.dispatchEvent(roPaste);
        });
        expect(roPaste.defaultPrevented).toBe(false);

        // KeyP in read-only toggles pinMode
        expect(useReviewStore.getState().pinMode).toBe(false);
        act(() => {
          window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyP', key: 'p' }));
        });
        expect(useReviewStore.getState().pinMode).toBe(true);

        // When read-only is disabled, KeyP selects pen tool instead of toggling pinMode
        useReviewStore.getState().setPinMode(false);
        useReviewStore.getState().setReadOnly(false);
        act(() => {
          window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyP', key: 'p' }));
        });
        expect(useReviewStore.getState().pinMode).toBe(false);
        expect(useEditorStore.getState().activeTool).toBe('pen');

        // Alt+2 sets verdict to approved; Alt+ArrowRight switches batch; Ctrl+Shift+S calls onSaveReviewCopy
        act(() => {
          window.dispatchEvent(
            new KeyboardEvent('keydown', { code: 'Digit2', key: '2', altKey: true })
          );
          window.dispatchEvent(
            new KeyboardEvent('keydown', { code: 'ArrowRight', key: 'ArrowRight', altKey: true })
          );
          window.dispatchEvent(
            new KeyboardEvent('keydown', {
              code: 'KeyS',
              key: 'S',
              ctrlKey: true,
              shiftKey: true,
            })
          );
        });
        expect(useReviewStore.getState().activeSubmission?.reviewStatus).toBe('approved');
        expect(onSwitchReviewBatch).toHaveBeenCalledWith(1);
        expect(onSaveReviewCopy).toHaveBeenCalledTimes(1);
      } finally {
        mounted.cleanup();
      }
    });
  });
});
