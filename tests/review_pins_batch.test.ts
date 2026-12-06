import JSZip from 'jszip';
import { beforeEach, describe, expect, it } from 'vitest';
import { APP_INFO } from '../src/core/appInfo';
import { createShapeLayer, resetDocument } from '../src/core/commands';
import { useEditorStore } from '../src/core/store';
import {
  buildReviewGradebookCsv,
  loadReviewBatchFromFiles,
  switchReviewBatchIndex,
} from '../src/education/reviewBatch';
import { useReviewStore } from '../src/education/reviewStore';
import { buildStandaloneSubmissionLocus } from '../src/education/taskEvaluator';
import { activateLoadedTask, useTaskStore } from '../src/education/taskStore';
import type { LocusTask, SubmissionMetadata } from '../src/education/taskTypes';
import { hitTestReviewPin } from '../src/engine/overlay/reviewOverlay';
import { buildLocusArchive, openLocusFromBytes } from '../src/export/projectFile';

describe('About license format, review pins, batch stack, and CSV gradebook (Stage 3)', () => {
  beforeEach(() => {
    useReviewStore.getState().closeReview();
    resetDocument({
      name: 'Stage 3 Test',
      width: 2480,
      height: 3508,
      dpi: 300,
      unit: 'mm',
      print: { bleedMm: 3, safeMarginMm: 5, colorMode: 'cmyk' },
    });
  });

  it('formats APP_INFO.license without hyphens and keeps version', () => {
    expect(APP_INFO.license).toBe('PolyForm Noncommercial 1.0.0');
    expect(APP_INFO.license).not.toContain('-');
  });

  it('manages pin-notes, verdict, hitTestReviewPin, and .locus round-trip', async () => {
    createShapeLayer({ preset: 'rect', x: 100, y: 100, width: 200, height: 120 });
    const bytes = await buildStandaloneSubmissionLocus(
      useEditorStore.getState().scene,
      { name: 'Иван Иванов', group: 'Д-21' },
      'Афиша'
    );
    await openLocusFromBytes(bytes);

    const store = useReviewStore.getState();
    store.setReviewStatus('rework');
    const pin = useReviewStore.getState().addReviewNote(120, 240, '');
    expect(pin).not.toBeNull();
    useReviewStore.getState().updateReviewNote(pin!.id, 'Подвинь заголовок в безопасную зону');

    const hit = hitTestReviewPin(
      { x: 125, y: 245 },
      useReviewStore.getState().activeSubmission?.reviewNotes,
      1
    );
    expect(hit?.id).toBe(pin!.id);
    expect(
      hitTestReviewPin(
        { x: 300, y: 300 },
        useReviewStore.getState().activeSubmission?.reviewNotes,
        1
      )
    ).toBeNull();

    const checkedBytes = await buildLocusArchive(
      useEditorStore.getState().scene,
      useReviewStore.getState().activeSubmission!
    );
    useReviewStore.getState().closeReview();
    await openLocusFromBytes(checkedBytes);

    const reloaded = useReviewStore.getState().activeSubmission;
    expect(reloaded?.reviewStatus).toBe('rework');
    expect(reloaded?.reviewNotes).toHaveLength(1);
    expect(reloaded?.reviewNotes?.[0].text).toBe('Подвинь заголовок в безопасную зону');

    // Rejects malformed reviewNotes in submission.json
    const zip = await JSZip.loadAsync(checkedBytes);
    const sub = JSON.parse(await zip.file('submission.json')!.async('string'));
    sub.reviewNotes = [{ id: '', x: 'bad', y: 0, text: 123 }];
    zip.file('submission.json', JSON.stringify(sub));
    const badBytes = await zip.generateAsync({ type: 'uint8array' });
    await openLocusFromBytes(badBytes);
    expect(useReviewStore.getState().activeSubmission).toBeNull();

    // Delete pin note
    await openLocusFromBytes(checkedBytes);
    const loadedPinId = useReviewStore.getState().activeSubmission!.reviewNotes![0].id;
    useReviewStore.getState().deleteReviewNote(loadedPinId);
    expect(useReviewStore.getState().activeSubmission?.reviewNotes).toHaveLength(0);
  });

  it('loads a batch stack, skips plain .locus files, and preserves edits across switching', async () => {
    resetDocument({ name: 'Work 1', width: 1080, height: 1080, dpi: 300 });
    createShapeLayer({ preset: 'rect', x: 50, y: 50, width: 100, height: 100 });
    const sub1Bytes = await buildStandaloneSubmissionLocus(
      useEditorStore.getState().scene,
      { name: 'Студент 1', group: 'Д-21' },
      'Работа 1'
    );

    resetDocument({ name: 'Work 2', width: 1080, height: 1080, dpi: 300 });
    createShapeLayer({ preset: 'ellipse', x: 80, y: 80, width: 120, height: 120 });
    const sub2Bytes = await buildStandaloneSubmissionLocus(
      useEditorStore.getState().scene,
      { name: 'Студент 2', group: 'Д-21' },
      'Работа 2'
    );

    resetDocument({ name: 'Plain Project', width: 800, height: 600, dpi: 72 });
    const plainBytes = await buildLocusArchive(useEditorStore.getState().scene);

    const res = await loadReviewBatchFromFiles([
      { name: 'plain.locus', bytes: plainBytes },
      { name: 'w1.locus', bytes: sub1Bytes },
      { name: 'w2.locus', bytes: sub2Bytes },
    ]);

    expect(res).toEqual({ openedCount: 2, skippedCount: 1 });
    expect(useReviewStore.getState().batchItems).toHaveLength(2);
    expect(useReviewStore.getState().activeBatchIndex).toBe(0);
    expect(useReviewStore.getState().activeSubmission?.studentName).toBe('Студент 1');

    // Annotate work #1, switch to #2, then back to #1
    useReviewStore.getState().setReviewStatus('approved');
    useReviewStore.getState().addReviewNote(100, 100, 'Отлично');

    expect(await switchReviewBatchIndex(1)).toBe(true);
    expect(useReviewStore.getState().activeBatchIndex).toBe(1);
    expect(useReviewStore.getState().activeSubmission?.studentName).toBe('Студент 2');

    expect(await switchReviewBatchIndex(0)).toBe(true);
    expect(useReviewStore.getState().activeSubmission?.reviewStatus).toBe('approved');
    expect(useReviewStore.getState().activeSubmission?.reviewNotes?.[0].text).toBe('Отлично');
  });

  it('builds UTF-8 BOM CSV gradebook with Russian headers and proper escaping', () => {
    const sub1: SubmissionMetadata = {
      version: 1,
      studentName: 'Иванов; "Иван"',
      studentGroup: 'Д-21',
      workTitle: 'Буклет',
      submittedAt: '2026-12-06T12:00:00.000Z',
      reviewStatus: 'approved',
      reviewNotes: [{ id: 'p1', x: 10, y: 20, text: 'Ок', createdAt: '2026-12-06T12:05:00.000Z' }],
      telemetry: { activeSeconds: 180, commandCount: 24, importedExternalVector: false },
      techStats: {
        widthPx: 3508,
        heightPx: 2480,
        widthMm: 297,
        heightMm: 210,
        dpi: 300,
        colorMode: 'cmyk',
        bleedMm: 3,
        safeMarginMm: 5,
        layerCount: 5,
        textLayerCount: 2,
        imageLayerCount: 1,
        fonts: ['Inter'],
        artboardCount: 1,
      },
    };
    const sub2: SubmissionMetadata = {
      ...sub1,
      studentName: 'Петрова Анна',
      reviewStatus: 'rework',
      reviewNotes: [],
    };

    const csv = buildReviewGradebookCsv([
      {
        submission: sub1,
        preflightErrors: 0,
        preflightWarnings: 1,
        criteriaPassed: 4,
        criteriaTotal: 4,
      },
      {
        submission: sub2,
        preflightErrors: 2,
        preflightWarnings: 0,
        criteriaPassed: null,
        criteriaTotal: null,
      },
    ]);

    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(csv).toContain('ФИО;Группа;Работа;Статус;Формат (мм);DPI;Цвет');
    expect(csv).toContain('"Иванов; ""Иван""";Д-21;Буклет;Принято;297×210;300;CMYK;3;5;0;1;4/4;1;3;24;Locus');
    expect(csv).toContain('Петрова Анна;Д-21;Буклет;На доработку;');
    expect(csv).toContain(';2;0;—;0;');
  });

  it('neutralizes Excel formula injection in CSV gradebook', () => {
    const sub: SubmissionMetadata = {
      version: 1,
      studentName: '=CMD("calc")',
      studentGroup: '+1+1',
      workTitle: '@SUM(A1:A2)',
      submittedAt: '2026-12-06T12:00:00.000Z',
      techStats: {
        widthPx: 1080,
        heightPx: 1080,
        widthMm: 91.4,
        heightMm: 91.4,
        dpi: 300,
        colorMode: 'cmyk',
        bleedMm: 3,
        safeMarginMm: 5,
        layerCount: 1,
        textLayerCount: 0,
        imageLayerCount: 0,
        fonts: [],
        artboardCount: 1,
      },
    };
    const csv = buildReviewGradebookCsv([
      {
        submission: sub,
        preflightErrors: 0,
        preflightWarnings: 0,
        criteriaPassed: null,
        criteriaTotal: null,
      },
    ]);
    expect(csv).toContain("'=CMD(\"\"calc\"\")");
    expect(csv).toContain("'+1+1");
    expect(csv).toContain("'@SUM(A1:A2)");
  });

  it('skips broken first batch file with missing asset, preserves scene edits on switch, and closes review on task load', async () => {
    resetDocument({ name: 'Broken First', width: 800, height: 600, dpi: 72 });
    const goodBytes = await buildStandaloneSubmissionLocus(
      useEditorStore.getState().scene,
      { name: 'Валидный Студент', group: 'Д-21' },
      'Валидная работа'
    );
    // Corrupt first submission by adding an image layer whose asset is missing from zip
    const zip = await JSZip.loadAsync(goodBytes);
    const sceneJson = JSON.parse(await zip.file('scene.json')!.async('string'));
    sceneJson.layers.push({
      id: 'missing_img_1',
      type: 'image',
      name: 'Missing',
      visible: true,
      locked: false,
      x: 0,
      y: 0,
      rotation: 0,
      scaleX: 1,
      scaleY: 1,
      opacity: 1,
      assetId: 'asset_nonexistent',
      width: 100,
      height: 100,
    });
    zip.file('scene.json', JSON.stringify(sceneJson));
    const brokenFirstBytes = await zip.generateAsync({ type: 'uint8array' });

    resetDocument({ name: 'Second Work', width: 800, height: 600, dpi: 72 });
    const secondBytes = await buildStandaloneSubmissionLocus(
      useEditorStore.getState().scene,
      { name: 'Второй Студент', group: 'Д-22' },
      'Вторая работа'
    );

    const res = await loadReviewBatchFromFiles([
      { name: 'broken.locus', bytes: brokenFirstBytes },
      { name: 'valid1.locus', bytes: goodBytes },
      { name: 'valid2.locus', bytes: secondBytes },
    ]);
    expect(res).toEqual({ openedCount: 2, skippedCount: 1 });
    expect(useReviewStore.getState().activeSubmission?.studentName).toBe('Валидный Студент');

    // Unlock read-only and edit scene (without touching reviewNotes/status)
    useReviewStore.getState().setReadOnly(false);
    createShapeLayer({ preset: 'rect', x: 50, y: 50, width: 100, height: 100 });
    expect(useEditorStore.getState().isDirty).toBe(true);
    expect(useReviewStore.getState().isReviewDirty).toBe(false);

    // Switch away and back — scene edit must be preserved
    expect(await switchReviewBatchIndex(1)).toBe(true);
    expect(await switchReviewBatchIndex(0)).toBe(true);
    expect(useEditorStore.getState().scene.layers.length).toBeGreaterThan(0);

    // Loading a Practicum task closes active review
    const task: LocusTask = {
      version: 1,
      id: 't_close_review',
      title: 'Новое задание',
      brief: 'Проверка закрытия ревью',
      criteria: [{ id: 'c1', title: 'Слои', kind: 'min_layers', params: { count: 1 } }],
    };
    activateLoadedTask(task);
    expect(useReviewStore.getState().activeSubmission).toBeNull();
    expect(useTaskStore.getState().activeTask?.id).toBe('t_close_review');
  });
});
