// @vitest-environment jsdom
import { act, createElement, type ReactElement } from 'react';
import { createRoot } from 'react-dom/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { clearClipboard } from '../src/core/clipboard';
import {
  createShapeLayer,
  createTextLayer,
  groupLayers,
  resetDocument,
} from '../src/core/commands';
import { saveProjectDialog } from '../src/core/documentFile';
import { clearProjectFonts } from '../src/core/fonts';
import { formatLayerCount } from '../src/core/layerTree';
import { DEFAULT_SMART_SHAPE_OPTIONS, useEditorStore } from '../src/core/store';
import {
  appendPinPresetText,
  loadReviewBatchFromFiles,
  REVIEW_PIN_PRESETS,
  saveReviewedSubmissionLocus,
  switchReviewBatchIndex,
} from '../src/education/reviewBatch';
import { useReviewStore } from '../src/education/reviewStore';
import { buildStandaloneSubmissionLocus } from '../src/education/taskEvaluator';
import {
  loadTracingReferenceFromBytes,
  TRACING_REFERENCE_MAX_BYTES,
  useTaskStore,
} from '../src/education/taskStore';
import type { LocusTask } from '../src/education/taskTypes';
import { Inspector } from '../src/ui/Inspector';
import { SubmitWorkModal } from '../src/ui/education/SubmitWorkModal';
import { TaskPanel } from '../src/ui/education/TaskPanel';
import { TeacherReviewPanel } from '../src/ui/education/TeacherReviewPanel';
import { InspectorArtboard } from '../src/ui/inspector/InspectorArtboard';
import { InspectorMultiSelect } from '../src/ui/inspector/InspectorMultiSelect';
import { InspectorText } from '../src/ui/inspector/InspectorText';
import { InspectorToolOptions } from '../src/ui/inspector/InspectorToolOptions';
import { InspectorTransform } from '../src/ui/inspector/InspectorTransform';
import { TINY_PNG_BYTES } from './helpers/fixtures';

const ioMocks = vi.hoisted(() => ({
  isTauri: vi.fn(() => false),
  saveFileBytes: vi.fn(async () => null as string | null),
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function renderHtml(node: ReactElement): string {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  try {
    act(() => {
      root.render(node);
    });
    return container.innerHTML;
  } finally {
    act(() => {
      root.unmount();
    });
    container.remove();
  }
}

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


const SAMPLE_TASK: LocusTask = {
  version: 1,
  id: 'task_qol',
  title: 'Плакат для афиши',
  brief: 'Сверстайте плакат с соблюдением вылетов 3 мм.',
  criteria: [
    {
      id: 'c_layers',
      title: 'Минимум 2 слоя',
      kind: 'min_layers',
      params: { count: 2 },
    },
    {
      id: 'c_preflight',
      title: 'Без ошибок печати',
      kind: 'preflight_no_errors',
    },
  ],
};

describe('Teacher review workflow, submission readiness, and UI labels', () => {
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


  describe('Block 2: teacher review overwrite save, batch filePath sync & pin presets', () => {
    it('syncs currentFilePath across batch load/switch, overwrites on direct save, and uses *_checked.locus on saveAs', async () => {
      ioMocks.isTauri.mockReturnValue(true);

      resetDocument({ name: 'Work 1', width: 1080, height: 1080, dpi: 300 });
      createShapeLayer({ preset: 'rect', x: 100, y: 100, width: 200, height: 200 });
      const sub1Bytes = await buildStandaloneSubmissionLocus(
        useEditorStore.getState().scene,
        { name: 'Иванова Анна', group: 'Д-21' },
        'Афиша'
      );

      resetDocument({ name: 'Work 2', width: 1080, height: 1080, dpi: 300 });
      createShapeLayer({ preset: 'ellipse', x: 200, y: 200, width: 200, height: 200 });
      const sub2Bytes = await buildStandaloneSubmissionLocus(
        useEditorStore.getState().scene,
        { name: 'Петров Олег', group: 'Д-21' },
        'Буклет'
      );

      const loaded = await loadReviewBatchFromFiles([
        { name: 'ivanova.locus', path: '/works/ivanova.locus', bytes: sub1Bytes },
        { name: 'petrov.locus', path: '/works/petrov.locus', bytes: sub2Bytes },
      ]);
      expect(loaded).toEqual({ openedCount: 2, skippedCount: 0 });
      expect(useEditorStore.getState().currentFilePath).toBe('/works/ivanova.locus');

      expect(await switchReviewBatchIndex(1)).toBe(true);
      expect(useEditorStore.getState().currentFilePath).toBe('/works/petrov.locus');

      expect(await switchReviewBatchIndex(0)).toBe(true);
      expect(useEditorStore.getState().currentFilePath).toBe('/works/ivanova.locus');

      useReviewStore.getState().setReviewStatus('approved');
      expect(useReviewStore.getState().isReviewDirty).toBe(true);

      ioMocks.saveFileBytes.mockResolvedValueOnce('/works/ivanova.locus');
      const directTarget = await saveReviewedSubmissionLocus(
        useEditorStore.getState().scene,
        useReviewStore.getState().activeSubmission!
      );
      expect(directTarget).toBe('/works/ivanova.locus');
      expect(ioMocks.saveFileBytes).toHaveBeenLastCalledWith(
        expect.any(Uint8Array),
        expect.objectContaining({
          currentPath: '/works/ivanova.locus',
          defaultName: 'Афиша_Иванова_Анна_checked.locus',
        })
      );
      expect(useReviewStore.getState().isReviewDirty).toBe(false);
      expect(useEditorStore.getState().isDirty).toBe(false);
      expect(useReviewStore.getState().batchItems[0].filePath).toBe('/works/ivanova.locus');

      useReviewStore.getState().setReviewStatus('rework');
      ioMocks.saveFileBytes.mockResolvedValueOnce('/exports/ivanova_checked.locus');
      const copyTarget = await saveReviewedSubmissionLocus(
        useEditorStore.getState().scene,
        useReviewStore.getState().activeSubmission!,
        { saveAs: true }
      );
      expect(copyTarget).toBe('/exports/ivanova_checked.locus');
      expect(ioMocks.saveFileBytes).toHaveBeenLastCalledWith(
        expect.any(Uint8Array),
        expect.objectContaining({
          currentPath: undefined,
          defaultName: 'Афиша_Иванова_Анна_checked.locus',
        })
      );
      expect(useEditorStore.getState().currentFilePath).toBe('/works/ivanova.locus');
      expect(useReviewStore.getState().batchItems[0].filePath).toBe('/works/ivanova.locus');

      useReviewStore.getState().addReviewNote(120, 120, 'Хорошо');
      ioMocks.saveFileBytes.mockResolvedValueOnce('/works/ivanova.locus');
      const ctrlSTarget = await saveProjectDialog();
      expect(ctrlSTarget).toBe('/works/ivanova.locus');
      expect(ioMocks.saveFileBytes).toHaveBeenLastCalledWith(
        expect.any(Uint8Array),
        expect.objectContaining({ currentPath: '/works/ivanova.locus' })
      );
      expect(useReviewStore.getState().isReviewDirty).toBe(false);
    });

    it('appends review pin presets cleanly without duplicates', () => {
      expect(appendPinPresetText('', 'Вылеты 3 мм')).toBe('Вылеты 3 мм');
      expect(appendPinPresetText('Вылеты 3 мм', 'Охранная зона')).toBe(
        'Вылеты 3 мм · Охранная зона'
      );
      expect(appendPinPresetText('Проверь фон.', 'Контраст текста')).toBe(
        'Проверь фон. Контраст текста'
      );
      expect(appendPinPresetText('Нужен контраст текста!', 'Контраст текста')).toBe(
        'Нужен контраст текста!'
      );
      expect(REVIEW_PIN_PRESETS).toContain('Шрифт в кривые');
    });
  });

  describe('Block 3: tracing reference loader & submission readiness summary', () => {
    it('validates and loads tracing reference bytes (PNG/JPG/WebP up to 2 MB)', () => {
      const ref = loadTracingReferenceFromBytes('maket.png', TINY_PNG_BYTES);
      expect(ref.name).toBe('maket.png');
      expect(ref.visible).toBe(true);
      expect(ref.dataUrl.startsWith('data:image/png;base64,')).toBe(true);

      expect(() =>
        loadTracingReferenceFromBytes('vector.svg', new TextEncoder().encode('<svg/>'))
      ).toThrow(/PNG, JPG и WebP/);

      const oversized = new Uint8Array(TRACING_REFERENCE_MAX_BYTES + 1);
      oversized.set(TINY_PNG_BYTES.subarray(0, 8), 0);
      expect(() => loadTracingReferenceFromBytes('huge.png', oversized)).toThrow(/2 МБ/);
    });

    it('renders SubmitWorkModal readiness card without blocking submission', () => {
      useTaskStore.getState().openTask(SAMPLE_TASK);
      // Invisible text on white background triggers a preflight error and task criteria fail (0 of 2)
      createTextLayer({
        content: 'Белый текст на белом фоне',
        x: 300,
        y: 300,
        fontSize: 28,
        fill: '#ffffff',
      });

      const onOpenPreflight = vi.fn();
      const { container, cleanup } = mountNode(
        createElement(SubmitWorkModal, {
          isOpen: true,
          scene: useEditorStore.getState().scene,
          onClose: vi.fn(),
          onNotice: vi.fn(),
          onOpenPreflight,
        })
      );
      try {
        const html = container.innerHTML;
        expect(html).toContain('Готовность к сдаче');
        expect(html).toContain('Критерии задания');
        expect(html).toContain('0 из 2');
        expect(html).toContain('Ошибок печати');
        expect(html).toContain('Открыть проверку');

        const submitBtn = container.querySelector('button[type="submit"]');
        expect(submitBtn).not.toBeNull();
        expect(submitBtn?.hasAttribute('disabled')).toBe(false);

        const openPreflightBtn = Array.from(container.querySelectorAll('button')).find(
          (b) => b.textContent?.includes('Открыть проверку')
        );
        expect(openPreflightBtn).toBeDefined();
        act(() => {
          openPreflightBtn?.click();
        });
        expect(onOpenPreflight).toHaveBeenCalledTimes(1);
      } finally {
        cleanup();
      }
    });
  });

  describe('Block 4: UI full labels and zero abbreviated actions', () => {
    it('formats Russian layer count declensions accurately', () => {
      expect(formatLayerCount(0)).toBe('0 слоёв');
      expect(formatLayerCount(1)).toBe('1 слой');
      expect(formatLayerCount(2)).toBe('2 слоя');
      expect(formatLayerCount(4)).toBe('4 слоя');
      expect(formatLayerCount(5)).toBe('5 слоёв');
      expect(formatLayerCount(11)).toBe('11 слоёв');
      expect(formatLayerCount(14)).toBe('14 слоёв');
      expect(formatLayerCount(21)).toBe('21 слой');
      expect(formatLayerCount(22)).toBe('22 слоя');
      expect(formatLayerCount(25)).toBe('25 слоёв');
    });

    it('renders full labels without abbreviations across Review, Task, and Inspector panels', async () => {
      const rect = createShapeLayer({
        preset: 'rect',
        x: 200,
        y: 200,
        width: 120,
        height: 120,
        fill: '#ffffff',
      });
      const text = createTextLayer({
        content: 'Тест',
        x: 400,
        y: 400,
        fontSize: 24,
        fill: '#ffffff',
      });
      const grp = groupLayers([rect.id, text.id])!;

      const scene = useEditorStore.getState().scene;
      const artboard = {
        id: 'artboard_1',
        name: 'Артборд 1',
        x: 0,
        y: 0,
        width: scene.width,
        height: scene.height,
        background: scene.background,
      };

      const artboardHtml = renderHtml(
        createElement(InspectorArtboard, {
          artboards: [artboard],
          activeArtboard: artboard,
          dpi: scene.dpi,
          onSelectArtboard: vi.fn(),
          onAddArtboard: vi.fn(),
          onDuplicateArtboard: vi.fn(),
          onDeleteArtboard: vi.fn(),
          onUpdateArtboard: vi.fn(),
          onImportBackgroundImage: vi.fn(),
        })
      );
      expect(artboardHtml).toContain('grid-cols-2');
      expect(artboardHtml).toContain('Правило третей');
      expect(artboardHtml).toContain('Золотое сечение');
      expect(artboardHtml).toContain('Диагонали');

      const transformHtml = renderHtml(
        createElement(InspectorTransform, {
          layer: rect,
          layerIndex: 0,
          totalLayers: 2,
          onUpdateLayers: vi.fn(),
          onAlignLayers: vi.fn(),
          onFlipLayers: vi.fn(),
          onReorderLayer: vi.fn(),
        })
      );
      expect(transformHtml).toContain('Непрозрачность');

      const textHtml = renderHtml(
        createElement(InspectorText, {
          layer: text,
          documentColors: ['#111111'],
          onUpdateLayers: vi.fn(),
          onEditTextOnCanvas: vi.fn(),
          onTransformTextCase: vi.fn(),
          onConvertToOutlines: vi.fn(),
        })
      );
      expect(textHtml).toContain('Интерлиньяж');
      expect(textHtml).toContain('Трекинг');
      expect(textHtml).toContain('Аа');
      expect(textHtml).toContain('АА');
      expect(textHtml).toContain('аа');
      expect(textHtml).toContain('Строка');
      expect(textHtml).toContain('В рамке');

      const inspectorGroupHtml = renderHtml(
        createElement(Inspector, {
          scene,
          selectedIds: [grp.id],
          activeArtboardId: 'artboard_1',
          activeTool: 'select',
          smartShapeOptions: {
            ...DEFAULT_SMART_SHAPE_OPTIONS,
            preset: 'rect',
          },
          pencilSmoothness: 3,
          onChangeSmartShapeOptions: vi.fn(),
          onChangePencilSmoothness: vi.fn(),
          onSelectArtboard: vi.fn(),
          onAddArtboard: vi.fn(),
          onDuplicateArtboard: vi.fn(),
          onDeleteArtboard: vi.fn(),
          onUpdateArtboard: vi.fn(),
          onImportBackgroundImage: vi.fn(),
          onUpdateLayers: vi.fn(),
          onGroupLayers: vi.fn(),
          onUngroupLayers: vi.fn(),
          onEnterGroup: vi.fn(),
          onUploadFont: vi.fn(),
          onSmoothLayers: vi.fn(),
          onWobbleLayers: vi.fn(),
          onDuplicateLayers: vi.fn(),
          onDeleteLayers: vi.fn(),
          onReorderLayer: vi.fn(),
          onAlignLayers: vi.fn(),
          onFlipLayers: vi.fn(),
          onBooleanOp: vi.fn(),
          onCreateClipMask: vi.fn(),
          onReleaseClipMask: vi.fn(),
          onDetachFromMask: vi.fn(),
          onReplaceImage: vi.fn(),
          onTraceImage: vi.fn(),
          onEditTextOnCanvas: vi.fn(),
          onTransformTextCase: vi.fn(),
          onConvertToOutlines: vi.fn(),
          onAttachTextToPath: vi.fn(),
          onDetachTextFromPath: vi.fn(),
          onSplitCompound: vi.fn(),
          onCombineCompound: vi.fn(),
          onOffsetLayers: vi.fn(),
          onOutlineStroke: vi.fn(),
          onSimplifyLayers: vi.fn(),
          focusedEffect: null,
          onConsumeFocusedEffect: vi.fn(),
          onUpdateEffects: vi.fn(),
          onExpandAppearance: vi.fn(),
          onCopySvg: vi.fn(),
          onExportSelectionRaster: vi.fn(),
        })
      );
      expect(inspectorGroupHtml).toContain('Группа · 2 слоя');

      const multiSelectHtml = renderHtml(
        createElement(InspectorMultiSelect, {
          selectedIds: [rect.id, text.id],
          selectedLayers: [rect, text],
          documentColors: ['#111111'],
          isLayerActiveMask: () => false,
          focusedEffect: null,
          onConsumeFocusedEffect: vi.fn(),
          onUpdateLayers: vi.fn(),
          onAlignLayers: vi.fn(),
          onFlipLayers: vi.fn(),
          onGroupLayers: vi.fn(),
          onUngroupLayers: vi.fn(),
          onAttachTextToPath: vi.fn(),
          onConvertToOutlines: vi.fn(),
          onBooleanOp: vi.fn(),
          onCombineCompound: vi.fn(),
          onCreateClipMask: vi.fn(),
          onReleaseClipMask: vi.fn(),
          onDetachFromMask: vi.fn(),
          onSmoothLayers: vi.fn(),
          onUpdateEffects: vi.fn(),
          onExpandAppearance: vi.fn(),
          onCopySvg: vi.fn(),
          onExportSelectionRaster: vi.fn(),
          onDuplicateLayers: vi.fn(),
          onDeleteLayers: vi.fn(),
        })
      );
      expect(multiSelectHtml).toContain('Непрозрачность (%)');

      const toolOptionsHtml = renderHtml(
        createElement(InspectorToolOptions, {
          activeTool: 'blob',
          smartShapeOptions: {
            ...DEFAULT_SMART_SHAPE_OPTIONS,
            preset: 'rect',
          },
          pencilSmoothness: 3,
          onChangeSmartShapeOptions: vi.fn(),
          onChangePencilSmoothness: vi.fn(),
        })
      );
      expect(toolOptionsHtml).toContain('Прямоугольник');

      useTaskStore.getState().openTask(SAMPLE_TASK);
      const taskHtml = renderHtml(
        createElement(TaskPanel, {
          scene,
          embedded: true,
          onRunPreflight: vi.fn(),
          onOpenDocSetup: vi.fn(),
          onNotice: vi.fn(),
        })
      );
      expect(taskHtml).toContain('data-tracing-dropzone="true"');
      expect(taskHtml).toContain('Префлайт');
      expect(taskHtml).toContain('Параметры листа');
      expect(taskHtml).toContain('Перетащите образец сюда');
      expect(taskHtml).not.toContain('Проверка к печати');

      useTaskStore.getState().closeTask();
      const sub1Bytes = await buildStandaloneSubmissionLocus(
        scene,
        { name: 'Сидорова Дарья', group: 'Д-21' },
        'Афиша'
      );
      const sub2Bytes = await buildStandaloneSubmissionLocus(
        scene,
        { name: 'Кузнецов Илья', group: 'Д-21' },
        'Афиша'
      );
      await loadReviewBatchFromFiles([
        { name: 's1.locus', path: '/works/s1.locus', bytes: sub1Bytes },
        { name: 's2.locus', path: '/works/s2.locus', bytes: sub2Bytes },
      ]);
      const pin = useReviewStore.getState().addReviewNote(120, 140, '');
      expect(pin).not.toBeNull();

      const reviewMount = mountNode(
        createElement(TeacherReviewPanel, {
          scene: useEditorStore.getState().scene,
          onFocusLayer: vi.fn(),
        })
      );
      let reviewHtml = '';
      try {
        reviewHtml = reviewMount.container.innerHTML;
        expect(reviewHtml).toContain('Проверено 0 из 2');
        expect(reviewHtml).toContain('Стопка работ');
        expect(reviewHtml).toContain('Ведомость CSV');
        expect(reviewHtml).toContain('Сохранить проверку');
        expect(reviewHtml).toContain('Сохранить копию…');
        expect(reviewHtml).toContain('Слоёв / Фото');
        expect(reviewHtml).toContain('Вылеты 3 мм');

        const presetBtn = Array.from(
          reviewMount.container.querySelectorAll('button')
        ).find((b) => b.textContent?.trim() === 'Вылеты 3 мм');
        expect(presetBtn).toBeDefined();
        act(() => {
          presetBtn?.click();
        });
        expect(
          useReviewStore.getState().activeSubmission?.reviewNotes?.[0].text
        ).toBe('Вылеты 3 мм');
      } finally {
        reviewMount.cleanup();
      }

      const combinedHtml = [
        artboardHtml,
        transformHtml,
        textHtml,
        inspectorGroupHtml,
        multiSelectHtml,
        toolOptionsHtml,
        taskHtml,
        reviewHtml,
      ].join('\n');

      for (const forbidden of [
        'Диаг.',
        'Непрозр.',
        'Интерл.',
        'Пред.',
        'След.',
        'ош.',
        'пред.',
        'Прям.',
        ' сл.',
      ]) {
        expect(combinedHtml).not.toContain(forbidden);
      }
    });
  });

});
