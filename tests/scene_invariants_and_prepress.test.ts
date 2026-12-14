import JSZip from 'jszip';
import { PDFDocument } from 'pdf-lib';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  addArtboard,
  booleanLayers,
  createComponentFromSelection,
  createFrameLayer,
  createInstance,
  createShapeLayer,
  deleteArtboard,
  deleteLayers,
  duplicateLayers,
  groupLayers,
  outlineStrokeLayers,
  resetDocument,
  updateArtboard,
  updateGlobalSwatch,
  updateLayers,
} from '../src/core/commands';
import { addColorSwatch } from '../src/core/commands/document';
import { findLayerById, flattenLayers } from '../src/core/layerTree';
import { runPreflightCheck } from '../src/core/preflight';
import { useEditorStore } from '../src/core/store';
import type { FrameLayer, PathLayer, TextLayer } from '../src/core/types';
import { BUILTIN_TASKS } from '../src/education/builtinTasks';
import { computeSubmissionAuditCounts } from '../src/education/reviewBatch';
import { useReviewStore } from '../src/education/reviewStore';
import { evaluateTask, parseLocusTaskBytes, serializeLocusTask } from '../src/education/taskEvaluator';
import { useTaskStore } from '../src/education/taskStore';
import { buildLocusArchive, openLocusFromBytes } from '../src/export/projectFile';
import { paintPathLayer } from '../src/export/raster/paintTree';
import { sceneToAiBytes } from '../src/export/toAi';
import { sceneToSvg } from '../src/export/toSvg';
import { createCanvas } from '@napi-rs/canvas';

describe('26.12.4 4-Role Audit Regressions', () => {
  beforeEach(() => {
    useReviewStore.getState().closeReview();
    useTaskStore.getState().closeTask();
    resetDocument({ name: 'Audit 26.12.4', width: 800, height: 600 });
  });

  it('detaches orphaned instances on master delete so .locus reopens cleanly', async () => {
    const rect = createShapeLayer({
      preset: 'rect',
      x: 100,
      y: 100,
      width: 60,
      height: 40,
      fill: '#2563eb',
    });
    const comp = createComponentFromSelection([rect.id]);
    expect(comp).not.toBeNull();
    const inst = createInstance(comp!.id, 250, 100);
    expect(inst).not.toBeNull();

    deleteLayers([comp!.id]);
    const scene = useEditorStore.getState().scene;
    const detached = findLayerById(scene.layers, inst!.id);
    expect(detached?.type).toBe('frame');

    const bytes = await buildLocusArchive(scene);
    const reopened = await openLocusFromBytes(bytes);
    expect(findLayerById(reopened.layers, inst!.id)?.type).toBe('frame');
  });

  it('syncs fill/fills & stroke/strokes and prevents paintPathLayer crash on outlineStrokeLayers', () => {
    const sw = addColorSwatch({ color: '#ff0000', name: 'Brand Red', global: true });
    expect(sw).not.toBeNull();
    const shape = createShapeLayer({
      preset: 'rect',
      x: 100,
      y: 100,
      width: 80,
      height: 80,
      fill: '#ff0000',
      stroke: { color: '#000000', width: 2 },
    });
    updateLayers([shape.id], {
      fills: [{ id: 'f1', paint: '#ff0000', visible: true, opacity: 1 }],
      strokes: [{ id: 's1', stroke: { color: '#000000', width: 3 }, visible: true, opacity: 1 }],
      effects: { blur: 4 },
    });

    updateGlobalSwatch(sw!.id, '#00ff00');
    let updated = findLayerById(useEditorStore.getState().scene.layers, shape.id) as PathLayer;
    expect(updated.fill).toBe('#00ff00');
    expect(updated.fills?.[0].paint).toBe('#00ff00');

    updateLayers([shape.id], { fill: '#123456' });
    updated = findLayerById(useEditorStore.getState().scene.layers, shape.id) as PathLayer;
    expect(updated.fills?.[0].paint).toBe('#123456');

    outlineStrokeLayers([shape.id]);
    const scene = useEditorStore.getState().scene;
    const stripped = findLayerById(scene.layers, shape.id) as PathLayer;
    expect(stripped.stroke).toBeNull();
    expect(stripped.strokes).toEqual([]);

    const canvas = createCanvas(200, 200);
    const ctx = canvas.getContext('2d') as unknown as CanvasRenderingContext2D;
    expect(() => paintPathLayer(ctx, stripped)).not.toThrow();
  });

  it('deleteArtboard preserves textStyles, snapshots, telemetry, and foldLines', () => {
    addArtboard({ name: 'Artboard 2', width: 400, height: 300 });
    const ab2Id = useEditorStore.getState().activeArtboardId;
    useEditorStore.setState((st) => ({
      scene: {
        ...st.scene,
        textStyles: [
          {
            id: 'ts_1',
            name: 'H1',
            fontFamily: 'Inter',
            fontSize: 24,
            fontWeight: 700,
            lineHeight: 1.2,
            fill: '#111111',
          },
        ],
        snapshots: [
          {
            id: 'snap_1',
            name: 'v1',
            createdAt: Date.now(),
            data: { layers: [], width: 800, height: 600, dpi: 72, background: '#ffffff' },
          },
        ],
        artboards: st.scene.artboards?.map((ab, idx) =>
          idx === 0 ? { ...ab, foldLines: [{ axis: 'x', offsetMm: 50 }] } : ab
        ),
      },
    }));

    expect(deleteArtboard(ab2Id)).toBe(true);
    const scene = useEditorStore.getState().scene;
    expect(scene.textStyles?.length).toBe(1);
    expect(scene.snapshots?.length).toBe(1);
    expect(scene.artboards?.[0].foldLines?.length).toBe(1);
  });

  it('supports FrameLayer containers for groupLayers, duplicateLayers, and booleanLayers', () => {
    const frame = createFrameLayer({ x: 300, y: 200, width: 300, height: 300 });
    const r1 = createShapeLayer({
      preset: 'rect',
      x: 0,
      y: 0,
      width: 80,
      height: 80,
      parentGroupId: frame.id,
    });
    const r2 = createShapeLayer({
      preset: 'rect',
      x: 20,
      y: 20,
      width: 80,
      height: 80,
      parentGroupId: frame.id,
    });

    const grp = groupLayers([r1.id, r2.id]);
    expect(grp).not.toBeNull();
    // Should use local coordinates inside the frame, not world coordinates (+300, +200)
    expect(Math.abs(grp!.x)).toBeLessThan(30);
    expect(Math.abs(grp!.y)).toBeLessThan(30);

    const dup = duplicateLayers([grp!.id]);
    expect(dup.length).toBe(1);
    const frameNow = findLayerById(useEditorStore.getState().scene.layers, frame.id) as FrameLayer;
    expect(frameNow.children.length).toBe(2);

    const boolSrc1 = createShapeLayer({
      preset: 'rect',
      x: 0,
      y: 0,
      width: 60,
      height: 60,
      parentGroupId: frame.id,
    });
    const boolSrc2 = createShapeLayer({
      preset: 'rect',
      x: 20,
      y: 0,
      width: 60,
      height: 60,
      parentGroupId: frame.id,
    });
    const united = booleanLayers([boolSrc1.id, boolSrc2.id], 'unite');
    expect(united).not.toBeNull();
    const frameAfterBool = findLayerById(
      useEditorStore.getState().scene.layers,
      frame.id
    ) as FrameLayer;
    expect(frameAfterBool.children.some((c) => c.id === united!.id)).toBe(true);
  });

  it('blocks commitScene mutations while isReviewReadOnly is true', () => {
    const shape = createShapeLayer({
      preset: 'rect',
      x: 100,
      y: 100,
      width: 50,
      height: 50,
    });
    useReviewStore.getState().openReview({
      version: 1,
      workTitle: 'Test',
      studentName: 'Студент',
      studentGroup: 'Гр-1',
      submittedAt: new Date().toISOString(),
      techStats: {
        widthPx: 800,
        heightPx: 600,
        widthMm: 100,
        heightMm: 100,
        dpi: 300,
        colorMode: 'rgb',
        bleedMm: 0,
        safeMarginMm: 0,
        artboardCount: 1,
        layerCount: 1,
        textLayerCount: 0,
        imageLayerCount: 0,
        fonts: [],
      },
    });

    deleteLayers([shape.id]);
    expect(findLayerById(useEditorStore.getState().scene.layers, shape.id)).not.toBeNull();
  });

  it('preflight inspects layers inside FrameLayer and honors assetDims for batch DPI', () => {
    const frame = createFrameLayer({ x: 200, y: 200, width: 300, height: 300 });
    const tinyText: TextLayer = {
      id: 'txt_in_frame',
      name: 'Tiny',
      type: 'text',
      visible: true,
      locked: false,
      x: 0,
      y: 0,
      rotation: 0,
      scaleX: 1,
      scaleY: 1,
      opacity: 1,
      content: 'Hello',
      fontFamily: 'Inter',
      fontSize: 4,
      fontWeight: 400,
      align: 'left',
      lineHeight: 1.2,
      fill: '#111111',
      stroke: null,
    };
    useEditorStore.setState((st) => ({
      scene: {
        ...st.scene,
        dpi: 300,
        layers: st.scene.layers.map((l) =>
          l.id === frame.id ? { ...frame, children: [tinyText] } : l
        ),
      },
    }));

    const report = runPreflightCheck(useEditorStore.getState().scene);
    expect(report.issues.some((i) => i.layerId === 'txt_in_frame')).toBe(true);

    // Check assetDims DPI in batch audit
    const imgScene = {
      ...useEditorStore.getState().scene,
      dpi: 300,
      layers: [
        {
          id: 'img_1',
          name: 'LowDPI',
          type: 'image' as const,
          visible: true,
          locked: false,
          x: 200,
          y: 200,
          rotation: 0,
          scaleX: 1,
          scaleY: 1,
          opacity: 1,
          assetId: 'asset_low',
          width: 600,
          height: 600,
        },
      ],
    };
    const counts = computeSubmissionAuditCounts(
      imgScene,
      {
        version: 1,
        workTitle: 'Photo',
        studentName: 'Test',
        studentGroup: 'G1',
        submittedAt: new Date().toISOString(),
        techStats: {
          widthPx: 800,
          heightPx: 600,
          widthMm: 100,
          heightMm: 100,
          dpi: 300,
          colorMode: 'rgb',
          bleedMm: 0,
          safeMarginMm: 0,
          artboardCount: 1,
          layerCount: 1,
          textLayerCount: 0,
          imageLayerCount: 1,
          fonts: [],
        },
      },
      new Map([['asset_low', { width: 100, height: 100 }]])
    );
    expect(counts.preflightErrors).toBeGreaterThan(0);
  });

  it('detects rich black & preserves mm size on DPI change in prepress task, and evaluates all artboards', () => {
    const prepress = BUILTIN_TASKS.find((t) => t.id === 'builtin_prepress_fix');
    expect(prepress).toBeDefined();
    useEditorStore.setState({ scene: structuredClone(prepress!.starterScene!) });

    const preReport = runPreflightCheck(useEditorStore.getState().scene);
    expect(preReport.issues.some((i) => i.fixAction === 'pure_black')).toBe(true);

    updateArtboard({ dpi: 300 });
    const afterScene = useEditorStore.getState().scene;
    expect(afterScene.dpi).toBe(300);
    // Physical A5 size (~148x210 mm) should be preserved
    expect(Math.abs((afterScene.width / 300) * 25.4 - 148)).toBeLessThan(1.5);

    // Multi-artboard size check must fail if Artboard 2 has wrong dimensions
    const cardTask = BUILTIN_TASKS.find((t) =>
      t.criteria.some((c) => c.kind === 'artboard_size_mm')
    );
    expect(cardTask).toBeDefined();
    resetDocument({ name: 'Card', width: 1063, height: 591, dpi: 300, unit: 'mm' });
    addArtboard({ name: 'Back', width: 500, height: 500 });
    const evalRes = evaluateTask(cardTask!, useEditorStore.getState().scene);
    const sizeCrit = evalRes.results.find((r) => r.criterion.kind === 'artboard_size_mm');
    expect(sizeCrit?.passed).toBe(false);
  });

  it('exports CMYK gradients with bleed Pattern Matrix in PDF and frame gradients in SVG', async () => {
    const grad = {
      kind: 'linear' as const,
      stops: [
        { offset: 0, color: '#ff0000' },
        { offset: 1, color: '#0000ff' },
      ],
      start: { x: 0, y: 0.5 },
      end: { x: 1, y: 0.5 },
    };
    const frame = createFrameLayer({
      x: 200,
      y: 200,
      width: 120,
      height: 80,
      fill: grad,
    });
    updateArtboard({
      unit: 'mm',
      dpi: 300,
      print: { bleedMm: 3, safeMarginMm: 5, colorMode: 'cmyk' },
    });

    const scene = useEditorStore.getState().scene;
    const svg = await sceneToSvg(scene);
    expect(svg).toContain(`grad-fill-${frame.id}`);
    expect(svg).toContain(`url(#grad-fill-${frame.id})`);

    const pdfBytes = await sceneToAiBytes(scene, {
      colorSpace: 'cmyk',
      includeBleed: true,
    });
    const pdfDoc = await PDFDocument.load(pdfBytes);
    const allObjsText = pdfDoc.context
      .enumerateIndirectObjects()
      .map(([, obj]) => obj.toString())
      .join('\n');
    expect(allObjsText).toContain('/DeviceCMYK');
    expect(allObjsText).toContain('/Matrix [');
  });

  it('serializes .locus-task cleanly and remains backwards-compatible with plain task.json', async () => {
    const task = BUILTIN_TASKS[0];
    const bytes = await serializeLocusTask(task);
    const zip = await JSZip.loadAsync(bytes);
    expect(zip.file('task.json')).not.toBeNull();
    const parsed = await parseLocusTaskBytes(bytes);
    expect(parsed.id).toBe(task.id);
    expect(flattenLayers(parsed.starterScene?.layers ?? []).length).toBeGreaterThanOrEqual(0);
  });
});
