import { describe, expect, it, vi } from 'vitest';
import JSZip from 'jszip';
import { PRIMARY_ARTBOARD_ID } from '../src/core/artboards';
import {
  createQrCodeLayer,
  findTextLayersInScene,
  redoCommand,
  replaceTextInLayers,
  undoCommand,
} from '../src/core/commands';
import {
  encodeQrMatrix,
  qrMatrixToSubPaths,
  qrMatrixToSvgPathD,
} from '../src/core/qrCode';
import { sanitizeRuntimePolicy } from '../src/core/runtimePolicy';
import { matchShortcut } from '../src/core/shortcuts';
import { useEditorStore } from '../src/core/store';
import { createDefaultScene, type ImageLayer, type Scene, type TextLayer } from '../src/core/types';
import {
  evaluateTask,
  parseLocusTaskBytes,
  serializeLocusTask,
} from '../src/education/taskEvaluator';
import type { LocusTask } from '../src/education/taskTypes';
import { buildBatchExportZip } from '../src/export/batchExport';
import { canvasToBytes } from '../src/export/raster/canvasPool';

function makeTextLayer(
  id: string,
  name: string,
  content: string,
  fill = '#000000',
  locked = false
): TextLayer {
  return {
    id,
    name,
    type: 'text',
    visible: true,
    locked,
    x: 100,
    y: 100,
    rotation: 0,
    scaleX: 1,
    scaleY: 1,
    opacity: 1,
    blendMode: 'normal',
    content,
    fontSize: 24,
    fontFamily: 'Inter',
    fontWeight: 400,
    letterSpacing: 0,
    lineHeight: 1.2,
    fill,
    align: 'left',
  };
}

function assertFinderBox(modules: boolean[][], top: number, left: number): void {
  for (let dr = 0; dr < 7; dr += 1) {
    for (let dc = 0; dc < 7; dc += 1) {
      const onOuter = dr === 0 || dr === 6 || dc === 0 || dc === 6;
      const inInner = dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4;
      expect(modules[top + dr][left + dc]).toBe(onOuter || inInner);
    }
  }
}

describe('26.12.5 features', () => {
  it('encodes ISO-18004 QR matrices with mirrored MSB-first format strips, UTF-8 Cyrillic, and subpaths', () => {
    const asciiQr = encodeQrMatrix('https://mipkif.mskobr.ru', 'M');
    expect(asciiQr.version).toBeGreaterThanOrEqual(2);
    expect(asciiQr.size).toBe(asciiQr.version * 4 + 17);

    // 3 Finder patterns + dark module (4*v + 9, 8)
    assertFinderBox(asciiQr.modules, 0, 0);
    assertFinderBox(asciiQr.modules, 0, asciiQr.size - 7);
    assertFinderBox(asciiQr.modules, asciiQr.size - 7, 0);
    expect(asciiQr.modules[4 * asciiQr.version + 9][8]).toBe(true);

    // Both format info strips must match bit-for-bit per ISO 18004 Figure 25
    const s = asciiQr.size;
    for (let i = 0; i <= 5; i += 1) {
      expect(asciiQr.modules[8][i]).toBe(asciiQr.modules[s - 1 - i][8]);
    }
    expect(asciiQr.modules[8][7]).toBe(asciiQr.modules[s - 7][8]);
    expect(asciiQr.modules[8][8]).toBe(asciiQr.modules[8][s - 8]);
    expect(asciiQr.modules[7][8]).toBe(asciiQr.modules[8][s - 7]);
    for (let i = 9; i < 15; i += 1) {
      expect(asciiQr.modules[14 - i][8]).toBe(asciiQr.modules[8][s - 15 + i]);
    }

    // Known ISO-18004 format strip check for v1-M/Q/H/L (any valid v1 encodes 15 format bits symmetrically)
    const v1 = encodeQrMatrix('HELLO', 'H');
    expect(v1.version).toBe(1);
    expect(v1.size).toBe(21);
    for (let i = 0; i <= 5; i += 1) {
      expect(v1.modules[8][i]).toBe(v1.modules[20 - i][8]);
    }

    // Cyrillic UTF-8 encoding
    const ruQr = encodeQrMatrix('МПК им. И. Фёдорова — Реклама', 'Q');
    expect(ruQr.version).toBeGreaterThanOrEqual(2);
    const subpaths = qrMatrixToSubPaths(ruQr.modules, 200);
    expect(subpaths.length).toBeGreaterThan(20);
    expect(subpaths[0].closed).toBe(true);
    expect(subpaths[0].anchors).toHaveLength(4);

    const svgPreview = qrMatrixToSvgPathD(ruQr.modules, 2);
    expect(svgPreview.viewBoxSize).toBe(ruQr.size + 4);
    expect(svgPreview.d.startsWith('M')).toBe(true);
  });

  it('creates vector QR layer (group with background or standalone path) in a single Undo step', () => {
    const baseScene = createDefaultScene();
    useEditorStore.setState({
      scene: baseScene,
      activeArtboardId: PRIMARY_ARTBOARD_ID,
      selectedIds: [],
      selectedNode: null,
    });
    useEditorStore.temporal.getState().clear();

    const qrGroup = createQrCodeLayer({
      content: 'https://locus.qualby.ru',
      sizePx: 240,
      includeBackground: true,
    });
    expect(qrGroup.type).toBe('group');
    if (qrGroup.type === 'group') {
      expect(qrGroup.children).toHaveLength(2);
      expect(qrGroup.children[0].name).toBe('Фон QR');
      expect(qrGroup.children[1].name).toBe('Модули QR');
    }
    expect(useEditorStore.getState().scene.layers).toHaveLength(1);

    undoCommand();
    expect(useEditorStore.getState().scene.layers).toHaveLength(0);
    redoCommand();
    expect(useEditorStore.getState().scene.layers).toHaveLength(1);

    const qrPath = createQrCodeLayer({
      content: 'tel:+74950000000',
      includeBackground: false,
    });
    expect(qrPath.type).toBe('path');
  });

  it('finds and replaces text across artboards with case/whole-word options, skipping locked layers in 1 Undo step', () => {
    const scene: Scene = {
      ...createDefaultScene(),
      layers: [
        makeTextLayer('t1', 'Заголовок', 'День открытых дверей 2026'),
        makeTextLayer('t2', 'Подзаголовок', 'Открытых лекций: мир и открытых'),
        makeTextLayer('t3', 'Замороженный', 'Открытых стенд 2026', '#000000', true),
      ],
    };
    useEditorStore.setState({ scene, selectedIds: [], selectedNode: null });
    useEditorStore.temporal.getState().clear();

    const allMatches = findTextLayersInScene(scene, 'открытых', { caseSensitive: false });
    expect(allMatches).toHaveLength(3);

    const caseMatches = findTextLayersInScene(scene, 'Открытых', {
      caseSensitive: true,
      wholeWord: true,
    });
    expect(caseMatches.map((m) => m.layerId)).toEqual(['t2', 't3']);

    const res = replaceTextInLayers('открытых', 'закрытых', {
      caseSensitive: false,
      wholeWord: true,
    });
    expect(res).toEqual({ layersChanged: 2, replacements: 3 });

    const after = useEditorStore.getState().scene.layers as TextLayer[];
    expect(after[0].content).toBe('День закрытых дверей 2026');
    expect(after[1].content).toBe('закрытых лекций: мир и закрытых');
    expect(after[2].content).toBe('Открытых стенд 2026'); // locked untouched

    undoCommand();
    const reverted = useEditorStore.getState().scene.layers as TextLayer[];
    expect(reverted[0].content).toBe('День открытых дверей 2026');
    expect(reverted[1].content).toBe('Открытых лекций: мир и открытых');
  });

  it('evaluates new polygraphy .locus-task criteria (CMYK, pure black K=100%, min image DPI) and round-trips task ZIP', async () => {
    const assetId = 'asset_qr_test_photo';
    const assetDims = new Map([[assetId, { width: 100, height: 100 }]]);

    const imgLayer: ImageLayer = {
      id: 'img_1',
      name: 'Фото',
      type: 'image',
      visible: true,
      locked: false,
      x: 200,
      y: 200,
      rotation: 0,
      scaleX: 1,
      scaleY: 1,
      opacity: 1,
      assetId,
      width: 300, // 100px / 300 * 300 dpi = 100 effective DPI
      height: 300,
    };

    const scene: Scene = {
      ...createDefaultScene(),
      dpi: 300,
      print: { colorMode: 'rgb', bleedMm: 3, safeMarginMm: 4 },
      layers: [makeTextLayer('txt_rich', 'Мелкий текст', 'Адрес', '#101520'), imgLayer],
    };

    const task: LocusTask = {
      version: 1,
      id: 'task_poly_26_12_5',
      title: 'Печатный буклет МПК',
      brief: 'Проверка полиграфии',
      criteria: [
        { id: 'c1', title: 'Режим CMYK', kind: 'cmyk_mode' },
        { id: 'c2', title: 'Чистый чёрный K=100%', kind: 'pure_black_text' },
        { id: 'c3', title: 'Фото от 250 DPI', kind: 'min_image_dpi', params: { minImageDpi: 250 } },
      ],
    };

    const failSummary = evaluateTask(task, scene, new Set(), undefined, assetDims);
    expect(failSummary.allPassed).toBe(false);
    expect(failSummary.results.map((r) => r.passed)).toEqual([false, false, false]);

    const fixedScene: Scene = {
      ...scene,
      print: { colorMode: 'cmyk', bleedMm: 3, safeMarginMm: 4 },
      layers: [
        makeTextLayer('txt_rich', 'Мелкий текст', 'Адрес', '#000000'),
        { ...imgLayer, width: 100, height: 100 }, // 300 effective DPI
      ],
    };

    const passSummary = evaluateTask(task, fixedScene, new Set(), undefined, assetDims);
    expect(passSummary.allPassed).toBe(true);
    expect(passSummary.passedCount).toBe(3);

    const bytes = await serializeLocusTask(task);
    const parsed = await parseLocusTaskBytes(bytes);
    expect(parsed.criteria.map((c) => c.kind)).toEqual([
      'cmyk_mode',
      'pure_black_text',
      'min_image_dpi',
    ]);
  });

  it('encodes WebP in canvasToBytes and buildBatchExportZip', async () => {
    const fakeBlob = new Blob([new Uint8Array([0x52, 0x49, 0x46, 0x46])], {
      type: 'image/webp',
    });
    const toBlobSpy = vi
      .spyOn(HTMLCanvasElement.prototype, 'toBlob')
      .mockImplementation((cb) => {
        cb(fakeBlob);
      });
    const getCtxSpy = vi
      .spyOn(HTMLCanvasElement.prototype, 'getContext')
      .mockImplementation(() => {
        return {
          save: () => {},
          restore: () => {},
          scale: () => {},
          translate: () => {},
          transform: () => {},
          fillRect: () => {},
          clearRect: () => {},
          beginPath: () => {},
          closePath: () => {},
          moveTo: () => {},
          lineTo: () => {},
          bezierCurveTo: () => {},
          fill: () => {},
          stroke: () => {},
          fillStyle: '#000000',
          strokeStyle: '#000000',
          globalAlpha: 1,
          globalCompositeOperation: 'source-over',
        } as unknown as CanvasRenderingContext2D;
      });

    try {
      const dummyCanvas = document.createElement('canvas');
      const webpBytes = await canvasToBytes(dummyCanvas, 'webp', 0.85);
      expect(webpBytes.byteLength).toBe(4);
      expect(toBlobSpy).toHaveBeenCalledWith(expect.any(Function), 'image/webp', 0.85);

      const scene = createDefaultScene();
      const { bytes, fileCount } = await buildBatchExportZip(scene, {
        artboardIds: [PRIMARY_ARTBOARD_ID],
        formats: ['webp'],
        transparentPng: true,
      });
      expect(fileCount).toBe(1);
      const zip = await JSZip.loadAsync(bytes);
      const names = Object.keys(zip.files);
      expect(names.some((n) => n.endsWith('.webp'))).toBe(true);
    } finally {
      toBlobSpy.mockRestore();
      getCtxSpy.mockRestore();
    }
  });

  it('sanitizes examDurationMinutes and submissionsDir in RuntimePolicy and matches Tab / Ctrl+F shortcuts', () => {
    const policy = sanitizeRuntimePolicy({
      classroomMode: true,
      aiEnabled: true, // forced false in classroomMode
      examDurationMinutes: 180,
      submissionsDir: '  \\\\SERVER\\Submissions  ',
    });
    expect(policy.classroomMode).toBe(true);
    expect(policy.aiEnabled).toBe(false);
    expect(policy.examDurationMinutes).toBe(180);
    expect(policy.submissionsDir).toBe('\\\\SERVER\\Submissions');

    const clamped = sanitizeRuntimePolicy({ examDurationMinutes: 5000 });
    expect(clamped.examDurationMinutes).toBe(720);

    expect(
      matchShortcut({ code: 'Tab', ctrlKey: false, metaKey: false, altKey: false, shiftKey: false })
    ).toBe('view.togglePresentation');
    expect(
      matchShortcut({ code: 'KeyF', ctrlKey: true, metaKey: false, altKey: false, shiftKey: false })
    ).toBe('edit.findReplace');
  });
});
