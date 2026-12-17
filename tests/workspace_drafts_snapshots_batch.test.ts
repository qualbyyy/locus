import JSZip from 'jszip';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PRIMARY_ARTBOARD_ID } from '../src/core/artboards';
import {
  addGuide,
  attachTextToPath,
  clearGuides,
  createQrCodeLayer,
  createShapeLayer,
  createTextLayer,
  deleteGuide,
  findTextLayersInScene,
  groupLayers,
  redoCommand,
  replaceTextInLayers,
  resetDocument,
  undoCommand,
  updateArtboard,
  updateGuide,
  updateLayerEffects,
} from '../src/core/commands';
import {
  createSceneSnapshot,
  deleteSceneSnapshot,
  renameSceneSnapshot,
  restoreSceneSnapshot,
} from '../src/core/commands/snapshots';
import { extractPaletteFromPixels } from '../src/core/imagePalette';
import {
  encodeQrMatrix,
  qrMatrixToSubPaths,
  qrMatrixToSvgPathD,
} from '../src/core/qrCode';
import { sanitizeRuntimePolicy } from '../src/core/runtimePolicy';
import {
  clearSceneDraft,
  loadSceneDraft,
  saveSceneDraft,
  useSettingsStore,
} from '../src/core/settings';
import { matchShortcut } from '../src/core/shortcuts';
import { useEditorStore } from '../src/core/store';
import {
  createDefaultScene,
  type ImageLayer,
  type PathLayer,
  type Scene,
  type TextLayer,
} from '../src/core/types';
import {
  evaluateTask,
  parseLocusTaskBytes,
  serializeLocusTask,
} from '../src/education/taskEvaluator';
import type { LocusTask } from '../src/education/taskTypes';
import { snapBoundsMove } from '../src/engine/snapping';
import { buildBatchExportZip } from '../src/export/batchExport';
import {
  buildLocusArchive,
  collectUsedAssetIds,
  openLocusFromBytes,
  parseLocusArchive,
} from '../src/export/projectFile';
import { canvasToBytes } from '../src/export/raster/canvasPool';
import { extractSelectionScene } from '../src/export/selectionScene';
import { sceneToSvg } from '../src/export/toSvg';
import { DEFAULT_EFFECT_PATCH } from '../src/ui/inspector/InspectorEffects';

describe('Section 3 Roadmap UX & Reliability', () => {
  beforeEach(async () => {
    resetDocument({ name: 'TestDoc', width: 800, height: 600 });
    await clearSceneDraft();
  });

  it('1. Autosave draft saves, loads for crash recovery, and clears on save/discard', async () => {
    createShapeLayer({
      preset: 'rect',
      x: 150,
      y: 120,
      width: 100,
      height: 80,
      fill: '#da7756',
    });

    const savedAt = await saveSceneDraft(useEditorStore.getState().scene);
    expect(savedAt).not.toBeNull();
    expect(useSettingsStore.getState().lastAutosaveAt).toBe(savedAt);

    const loaded = await loadSceneDraft();
    expect(loaded).not.toBeNull();
    expect(loaded!.scene.name).toBe('TestDoc');
    expect(loaded!.scene.layers).toHaveLength(1);

    await clearSceneDraft();
    expect(await loadSceneDraft()).toBeNull();
    expect(useSettingsStore.getState().lastAutosaveAt).toBeNull();
  });

  it('2. Export selection and Copy as SVG crop bounds, deduplicate group+child, bake group transforms, and keep textPath host', async () => {
    const inside = createShapeLayer({
      preset: 'rect',
      x: 100,
      y: 100,
      width: 80,
      height: 40,
      fill: '#da7756',
      stroke: null,
    });
    const outside = createShapeLayer({
      preset: 'ellipse',
      x: 600,
      y: 450,
      width: 60,
      height: 60,
      fill: '#1e3a8a',
      stroke: null,
    });
    const grp = groupLayers([inside.id]);
    expect(grp).not.toBeNull();

    const curve = createShapeLayer({
      preset: 'ellipse',
      x: 140,
      y: 180,
      width: 120,
      height: 60,
      fill: null,
      stroke: { color: '#111111', width: 2 },
    });
    const txt = createTextLayer({
      content: 'CURVE',
      x: 140,
      y: 180,
      fontSize: 18,
    });
    attachTextToPath(txt.id, curve.id);

    const scene = useEditorStore.getState().scene;
    // Pass both group ID and child ID plus curved text (without selecting outside shape or host path directly)
    const sub = extractSelectionScene(scene, [grp!.id, inside.id, txt.id], 0);
    expect(sub).not.toBeNull();
    expect(sub!.background).toBe('transparent');
    expect(sub!.width).toBeLessThan(300);
    expect(sub!.layers.some((l) => l.id === outside.id)).toBe(false);
    // Deduplicated: group present, child not duplicated at root
    expect(sub!.layers.filter((l) => l.id === grp!.id)).toHaveLength(1);
    expect(sub!.layers.some((l) => l.id === inside.id)).toBe(false);

    const svg = await sceneToSvg(scene, {
      layerIds: [grp!.id, txt.id],
      includeBackground: true,
    });
    expect(svg).toContain('<textPath');
    expect(svg).not.toContain('#1e3a8a');
    // Background rect skipped for transparent selection scene
    expect(svg).not.toMatch(/<svg[^>]*>\s*<rect x="0" y="0" width="\d+" height="\d+" fill="rgb/);
  });

  it('3. Live inspector effect patches apply cleanly and undo in a single step', () => {
    const rect = createShapeLayer({
      preset: 'rect',
      x: 200,
      y: 200,
      width: 120,
      height: 80,
      fill: '#da7756',
    });

    updateLayerEffects([rect.id], DEFAULT_EFFECT_PATCH.dropShadow);
    const updated = useEditorStore.getState().scene.layers[0];
    expect(updated.effects?.dropShadow?.blur).toBe(12);

    updateLayerEffects([rect.id], { blur: 6 });
    expect(useEditorStore.getState().scene.layers[0].effects?.blur).toBe(6);

    undoCommand();
    expect(useEditorStore.getState().scene.layers[0].effects?.blur).toBeUndefined();
    expect(useEditorStore.getState().scene.layers[0].effects?.dropShadow?.blur).toBe(12);

    undoCommand();
    expect(useEditorStore.getState().scene.layers[0].effects).toBeUndefined();
  });

  it('4. Manual guides support add/update/delete/undo/redo, .locus serialization, and snapping', async () => {
    const gx = addGuide('vertical', 240);
    const gy = addGuide('horizontal', 180);
    expect(useEditorStore.getState().scene.guides).toHaveLength(2);

    updateGuide(gx.id, 250);
    expect(useEditorStore.getState().scene.guides?.[0].position).toBe(250);

    undoCommand();
    expect(useEditorStore.getState().scene.guides?.[0].position).toBe(240);
    redoCommand();
    expect(useEditorStore.getState().scene.guides?.[0].position).toBe(250);

    // .locus archive preserves manual guides
    const archive = await buildLocusArchive(useEditorStore.getState().scene);
    resetDocument();
    expect(useEditorStore.getState().scene.guides).toBeUndefined();
    const reopened = await openLocusFromBytes(archive);
    expect(reopened.guides).toHaveLength(2);
    expect(reopened.guides?.[0].position).toBe(250);

    // Snapping to manual guide
    const snap = snapBoundsMove(
      { x: 247, y: 50, width: 100, height: 60 },
      [],
      { x: 0, y: 0, width: 800, height: 600 },
      {
        snapToGrid: false,
        gridSize: 16,
        snapToObjects: false,
        snapToArtboard: false,
        snapToGuides: true,
        manualGuides: reopened.guides,
        thresholdWorld: 6,
      }
    );
    expect(snap.dx).toBe(3);
    expect(snap.guides.some((g) => g.orientation === 'vertical' && g.pos === 250)).toBe(
      true
    );

    deleteGuide(gy.id);
    expect(useEditorStore.getState().scene.guides).toHaveLength(1);
    clearGuides();
    expect(useEditorStore.getState().scene.guides).toBeUndefined();
  });
});

function makeRect(id: string, x: number): PathLayer {
  return {
    id,
    name: id,
    type: 'path',
    visible: true,
    locked: false,
    x,
    y: 40,
    rotation: 0,
    scaleX: 1,
    scaleY: 1,
    opacity: 1,
    fillRule: 'nonzero',
    fill: '#da7756',
    stroke: null,
    subpaths: [
      {
        closed: true,
        anchors: [
          { x: -20, y: -20, handleIn: { x: 0, y: 0 }, handleOut: { x: 0, y: 0 }, smooth: false },
          { x: 20, y: -20, handleIn: { x: 0, y: 0 }, handleOut: { x: 0, y: 0 }, smooth: false },
          { x: 20, y: 20, handleIn: { x: 0, y: 0 }, handleOut: { x: 0, y: 0 }, smooth: false },
          { x: -20, y: 20, handleIn: { x: 0, y: 0 }, handleOut: { x: 0, y: 0 }, smooth: false },
        ],
      },
    ],
  };
}

describe('26.12.3 Phase 2: Snapshots, Batch Export, Local Palette & Live Hover', () => {
  it('creates, restores, renames, deletes snapshots and preserves snapshot-only assetIds in .locus', async () => {
    const imgLayer: ImageLayer = {
      id: 'img_snap',
      name: 'Photo',
      type: 'image',
      visible: true,
      locked: false,
      x: 100,
      y: 100,
      rotation: 0,
      scaleX: 1,
      scaleY: 1,
      opacity: 1,
      assetId: 'asset_in_snap',
      width: 120,
      height: 80,
    };
    const baseScene: Scene = { ...createDefaultScene(), layers: [imgLayer, makeRect('r1', 50)] };
    useEditorStore.setState({ scene: baseScene, selectedIds: ['r1'] });
    useEditorStore.temporal.getState().clear();

    const snap = createSceneSnapshot('Вариант А');
    expect(snap.name).toBe('Вариант А');
    expect(renameSceneSnapshot(snap.id, 'Вариант А финальный')).toBe(true);

    // Replace active layers so img_snap only exists inside the snapshot now
    useEditorStore.setState((st) => ({
      scene: { ...st.scene, layers: [makeRect('r2', 200)] },
    }));
    const currentScene = useEditorStore.getState().scene;
    expect(collectUsedAssetIds(currentScene).has('asset_in_snap')).toBe(true);

    const zipBytes = await buildLocusArchive(currentScene);
    const parsed = await parseLocusArchive(zipBytes);
    expect(parsed.scene.snapshots?.length).toBe(1);
    expect(parsed.scene.snapshots?.[0].name).toBe('Вариант А финальный');

    expect(restoreSceneSnapshot(snap.id)).toBe(true);
    expect(useEditorStore.getState().scene.layers.some((l) => l.id === 'img_snap')).toBe(true);

    // Undo restores previous state cleanly
    useEditorStore.temporal.getState().undo();
    expect(useEditorStore.getState().scene.layers[0].id).toBe('r2');

    expect(deleteSceneSnapshot(snap.id)).toBe(true);
    expect(useEditorStore.getState().scene.snapshots).toBeUndefined();
  });

  it('restoreSceneSnapshot clears unit and print when absent in snapshot', () => {
    resetDocument({ name: 'Unit Print Snap', width: 800, height: 600 });
    expect(useEditorStore.getState().scene.unit).toBeUndefined();
    expect(useEditorStore.getState().scene.print).toBeUndefined();

    const snap = createSceneSnapshot('До печати');
    updateArtboard({
      unit: 'mm',
      print: { bleedMm: 3, safeMarginMm: 5, colorMode: 'cmyk' },
    });
    expect(useEditorStore.getState().scene.unit).toBe('mm');
    expect(useEditorStore.getState().scene.print?.colorMode).toBe('cmyk');

    expect(restoreSceneSnapshot(snap.id)).toBe(true);
    expect(useEditorStore.getState().scene.unit).toBeUndefined();
    expect(useEditorStore.getState().scene.print).toBeUndefined();
  });

  it('extracts distinct dominant colors via median-cut without AI', () => {
    const colors: Array<[number, number, number]> = [
      [220, 40, 40],
      [35, 160, 75],
      [30, 95, 220],
      [240, 200, 45],
    ];
    const pixels = new Uint8ClampedArray(colors.length * 16 * 4);
    let offset = 0;
    for (const [r, g, b] of colors) {
      for (let i = 0; i < 16; i += 1) {
        pixels[offset] = r;
        pixels[offset + 1] = g;
        pixels[offset + 2] = b;
        pixels[offset + 3] = 255;
        offset += 4;
      }
    }
    const palette = extractPaletteFromPixels(pixels, 4);
    expect(palette.length).toBe(4);
    expect(new Set(palette).size).toBe(4);
    expect(palette).toContain('#dc2828');
    expect(palette).toContain('#23a04b');
    expect(palette).toContain('#1e5fdc');
    expect(palette).toContain('#f0c82d');
  });

  it('builds valid ZIP archive in Batch Export for multiple artboards and vector formats', async () => {
    const scene: Scene = {
      ...createDefaultScene(),
      name: 'Poster Pack',
      artboards: [
        { id: 'ab_1', name: 'Cover', x: 0, y: 0, width: 400, height: 400, background: '#ffffff' },
        { id: 'ab_2', name: 'Back', x: 500, y: 0, width: 400, height: 400, background: '#f5f2eb' },
      ],
      layers: [makeRect('rect_1', 100), makeRect('rect_2', 600)],
    };
    const res = await buildBatchExportZip(scene, {
      artboardIds: ['ab_1', 'ab_2'],
      formats: ['svg', 'ai'],
    });
    expect(res.fileCount).toBe(4);
    const zip = await JSZip.loadAsync(res.bytes);
    const names = Object.keys(zip.files).filter((n) => !zip.files[n].dir);
    expect(names.length).toBe(4);
    expect(names.some((n) => n.endsWith('.svg'))).toBe(true);
    expect(names.some((n) => n.endsWith('.ai'))).toBe(true);
  });

  it('keeps livePreview out of zundo undo history', () => {
    useEditorStore.setState({ scene: createDefaultScene(), livePreview: null });
    useEditorStore.temporal.getState().clear();
    const pastBefore = useEditorStore.temporal.getState().pastStates.length;

    useEditorStore.getState().setLivePreview({
      layerIds: ['layer_1'],
      patch: { blendMode: 'multiply' },
    });
    expect(useEditorStore.getState().livePreview?.patch.blendMode).toBe('multiply');
    expect(useEditorStore.temporal.getState().pastStates.length).toBe(pastBefore);

    useEditorStore.getState().setLivePreview(null);
    expect(useEditorStore.getState().livePreview).toBeNull();
  });
});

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
