import JSZip from 'jszip';
import { beforeEach, describe, expect, it } from 'vitest';
import { computeArtboardFoldLinesPx, getSceneArtboards } from '../src/core/artboards';
import {
  duplicateArtboard,
  resetDocument,
  updateArtboardById,
} from '../src/core/commands';
import { runPreflightCheck } from '../src/core/preflight';
import { useEditorStore } from '../src/core/store';
import { DOCUMENT_PRESETS, createDefaultScene } from '../src/core/types';
import { mmToPx } from '../src/core/units';
import { parseLocusTaskBytes, serializeLocusTask } from '../src/education/taskEvaluator';
import { useTaskStore } from '../src/education/taskStore';
import type { LocusTask } from '../src/education/taskTypes';
import { buildLocusArchive, openLocusFromBytes } from '../src/export/projectFile';
import { sceneToSvg } from '../src/export/toSvg';

const TINY_PNG_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

describe('Fold lines and tracing reference (Stage 1)', () => {
  beforeEach(() => {
    useTaskStore.getState().closeTask();
    resetDocument({
      name: 'Fold Test',
      width: 3508,
      height: 2480,
      dpi: 300,
      unit: 'mm',
      print: { bleedMm: 3, safeMarginMm: 5, colorMode: 'cmyk' },
    });
  });

  it('includes euro_booklet and a4_bifold print presets with fold lines', () => {
    const euro = DOCUMENT_PRESETS.find((p) => p.id === 'euro_booklet');
    const bifold = DOCUMENT_PRESETS.find((p) => p.id === 'a4_bifold');

    expect(euro).toBeDefined();
    expect(euro?.width).toBe(3508);
    expect(euro?.height).toBe(2480);
    expect(euro?.dpi).toBe(300);
    expect(euro?.foldLines).toEqual([
      { axis: 'x', offsetMm: 99 },
      { axis: 'x', offsetMm: 198 },
    ]);

    expect(bifold).toBeDefined();
    expect(bifold?.width).toBe(3508);
    expect(bifold?.height).toBe(2480);
    expect(bifold?.foldLines).toEqual([{ axis: 'x', offsetMm: 148.5 }]);
  });

  it('stores foldLines in createDefaultScene and computes exact pixel offsets', () => {
    const scene = createDefaultScene({
      width: 3508,
      height: 2480,
      dpi: 300,
      foldLines: [
        { axis: 'x', offsetMm: 99 },
        { axis: 'x', offsetMm: 198 },
        { axis: 'y', offsetMm: 999 }, // out of bounds for 210 mm height
        { axis: 'y', offsetMm: -5 }, // invalid negative
      ],
    });

    const ab = getSceneArtboards(scene)[0];
    expect(ab.foldLines).toHaveLength(4);

    const computed = computeArtboardFoldLinesPx(ab, scene.dpi);
    expect(computed.vertical).toHaveLength(2);
    expect(computed.vertical[0].pos).toBeCloseTo(mmToPx(99, 300), 1);
    expect(computed.vertical[1].pos).toBeCloseTo(mmToPx(198, 300), 1);
    expect(computed.horizontal).toHaveLength(0);
  });

  it('updates, clears, undoes, and duplicates foldLines cleanly', () => {
    updateArtboardById('artboard_1', {
      foldLines: [{ axis: 'x', offsetMm: 148.5 }],
    });
    expect(getSceneArtboards(useEditorStore.getState().scene)[0].foldLines).toEqual([
      { axis: 'x', offsetMm: 148.5 },
    ]);

    const dup = duplicateArtboard('artboard_1', false);
    expect(dup?.foldLines).toEqual([{ axis: 'x', offsetMm: 148.5 }]);

    updateArtboardById('artboard_1', { foldLines: [] });
    expect(getSceneArtboards(useEditorStore.getState().scene)[0].foldLines).toBeUndefined();

    useEditorStore.temporal.getState().undo();
    expect(getSceneArtboards(useEditorStore.getState().scene)[0].foldLines).toEqual([
      { axis: 'x', offsetMm: 148.5 },
    ]);
  });

  it('preserves foldLines in .locus archive and rejects malformed foldLines', async () => {
    const scene = createDefaultScene({
      width: 3508,
      height: 2480,
      dpi: 300,
      foldLines: [
        { axis: 'x', offsetMm: 99 },
        { axis: 'x', offsetMm: 198 },
      ],
    });
    const bytes = await buildLocusArchive(scene);
    const loaded = await openLocusFromBytes(bytes);
    expect(getSceneArtboards(loaded)[0].foldLines).toEqual([
      { axis: 'x', offsetMm: 99 },
      { axis: 'x', offsetMm: 198 },
    ]);

    const zip = await JSZip.loadAsync(bytes);
    const sceneText = await zip.file('scene.json')!.async('string');
    const parsed = JSON.parse(sceneText);
    parsed.artboards[0].foldLines = [{ axis: 'z', offsetMm: -10 }];
    zip.file('scene.json', JSON.stringify(parsed));
    const badBytes = await zip.generateAsync({ type: 'uint8array' });

    await expect(openLocusFromBytes(badBytes)).rejects.toThrow();
  });

  it('excludes foldLines and tracingReference from SVG export and preflight', async () => {
    resetDocument({
      name: 'NonPrint Test',
      width: 3508,
      height: 2480,
      dpi: 300,
      unit: 'mm',
      print: { bleedMm: 3, safeMarginMm: 5, colorMode: 'cmyk' },
      foldLines: [
        { axis: 'x', offsetMm: 99 },
        { axis: 'x', offsetMm: 198 },
      ],
    });

    useTaskStore.getState().setTracingReference({
      dataUrl: TINY_PNG_DATA_URL,
      name: 'tracing-ref.png',
      opacity: 0.4,
      placement: 'over',
    });

    const scene = useEditorStore.getState().scene;
    const svg = await sceneToSvg(scene);
    expect(svg).not.toContain('tracing-ref');
    expect(svg).not.toContain('99 мм');
    expect(svg).not.toContain('#f59e0b');
    expect(svg).not.toContain('iVBORw0KGgo');

    const preflight = runPreflightCheck(scene);
    expect(preflight.issues.some((i) => i.severity === 'error')).toBe(false);
    expect(preflight.issues.some((i) => i.category === 'dpi')).toBe(false);
  });

  it('round-trips LocusTask referenceImage, clamps opacity, toggles placement, and clears on close', async () => {
    const task: LocusTask = {
      version: 1,
      id: 'task_ref_1',
      title: 'Вёрстка буклета по эталону',
      brief: 'Сверстайте евробуклет поверх кальки.',
      referenceImage: {
        dataUrl: TINY_PNG_DATA_URL,
        name: 'maket-sample.png',
        opacity: 0.99,
        placement: 'over',
      },
      criteria: [
        {
          id: 'c1',
          title: 'Проверка к печати',
          kind: 'preflight_no_errors',
        },
      ],
    };

    const bytes = await serializeLocusTask(task);
    const parsed = await parseLocusTaskBytes(bytes);
    expect(parsed.referenceImage?.dataUrl).toBe(TINY_PNG_DATA_URL);

    useTaskStore.getState().openTask(parsed);
    const ref1 = useTaskStore.getState().tracingReference;
    expect(ref1).not.toBeNull();
    expect(ref1?.name).toBe('maket-sample.png');
    expect(ref1?.opacity).toBe(0.9); // clamped from 0.99
    expect(ref1?.placement).toBe('over');
    expect(ref1?.visible).toBe(false);

    useTaskStore.getState().updateTracingReference({
      visible: true,
      opacity: 0.01,
      placement: 'under',
    });
    const ref2 = useTaskStore.getState().tracingReference;
    expect(ref2?.visible).toBe(true);
    expect(ref2?.opacity).toBe(0.1); // clamped from 0.01
    expect(ref2?.placement).toBe('under');

    useTaskStore.getState().closeTask();
    expect(useTaskStore.getState().tracingReference).toBeNull();
  });
});
