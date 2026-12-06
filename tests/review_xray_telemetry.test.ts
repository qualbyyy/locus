import { deflateSync } from 'node:zlib';
import { beforeEach, describe, expect, it } from 'vitest';
import { registerAssetFromBytes } from '../src/core/assets';
import {
  createImageLayer,
  createShapeLayer,
  resetDocument,
  runCommandBatch,
} from '../src/core/commands';
import { openWorkspaceBytes } from '../src/core/documentFile';
import {
  classifyEffectiveDpi,
  collectImageDpiBadges,
  computeImageEffectiveDpi,
} from '../src/core/preflight';
import { useEditorStore } from '../src/core/store';
import { useReviewStore } from '../src/education/reviewStore';
import {
  buildStandaloneSubmissionLocus,
  buildTaskSubmissionLocus,
} from '../src/education/taskEvaluator';
import type { LocusTask, SubmissionMetadata } from '../src/education/taskTypes';
import { openLocusFromBytes } from '../src/export/projectFile';

function crc32(buf: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    c ^= buf[i];
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makePngChunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(4 + 4 + data.length + 4);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length, false);
  for (let i = 0; i < 4; i += 1) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  const crc = crc32(out.subarray(4, 8 + data.length));
  view.setUint32(8 + data.length, crc, false);
  return out;
}

function makeRealPng(width: number, height: number): Uint8Array {
  const ihdr = new Uint8Array(13);
  const view = new DataView(ihdr.buffer);
  view.setUint32(0, width, false);
  view.setUint32(4, height, false);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB
  const raw = new Uint8Array((1 + width * 3) * height);
  const idat = makePngChunk('IDAT', deflateSync(raw));
  const sig = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdrChunk = makePngChunk('IHDR', ihdr);
  const iendChunk = makePngChunk('IEND', new Uint8Array(0));
  const total = new Uint8Array(
    sig.length + ihdrChunk.length + idat.length + iendChunk.length
  );
  let off = 0;
  for (const part of [sig, ihdrChunk, idat, iendChunk]) {
    total.set(part, off);
    off += part.length;
  }
  return total;
}

const SAMPLE_SUBMISSION: SubmissionMetadata = {
  version: 1,
  studentName: 'Иван Иванов',
  studentGroup: 'Д-21',
  workTitle: 'Буклет',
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
    layerCount: 2,
    textLayerCount: 0,
    imageLayerCount: 0,
    fonts: [],
    artboardCount: 1,
  },
};

describe('Review X-Ray & Anti-download telemetry (Stage 2)', () => {
  beforeEach(() => {
    useReviewStore.getState().closeReview();
    resetDocument({
      name: 'Stage 2 Test',
      width: 2480,
      height: 3508,
      dpi: 300,
      unit: 'mm',
      print: { bleedMm: 3, safeMarginMm: 5, colorMode: 'cmyk' },
    });
  });

  it('toggles X-Ray options in reviewStore and resets them on openReview / closeReview', () => {
    const store = useReviewStore.getState();
    expect(store.xrayWireframe).toBe(false);
    expect(store.xrayPrintZones).toBe(false);
    expect(store.xrayDpiBadges).toBe(false);

    store.openReview(SAMPLE_SUBMISSION);
    expect(useReviewStore.getState().isPanelOpen).toBe(true);
    expect(useReviewStore.getState().xrayWireframe).toBe(false);

    useReviewStore.getState().toggleXrayOption('xrayWireframe');
    useReviewStore.getState().toggleXrayOption('xrayPrintZones');
    useReviewStore.getState().setXrayOption('xrayDpiBadges', true);

    expect(useReviewStore.getState().xrayWireframe).toBe(true);
    expect(useReviewStore.getState().xrayPrintZones).toBe(true);
    expect(useReviewStore.getState().xrayDpiBadges).toBe(true);

    useReviewStore.getState().openReview(SAMPLE_SUBMISSION);
    expect(useReviewStore.getState().xrayWireframe).toBe(false);
    expect(useReviewStore.getState().xrayPrintZones).toBe(false);
    expect(useReviewStore.getState().xrayDpiBadges).toBe(false);

    useReviewStore.getState().toggleXrayOption('xrayDpiBadges');
    useReviewStore.getState().closeReview();
    expect(useReviewStore.getState().xrayDpiBadges).toBe(false);
  });

  it('computes effective DPI and classifies badges accurately', async () => {
    expect(classifyEffectiveDpi(300)).toBe('good');
    expect(classifyEffectiveDpi(250)).toBe('good');
    expect(classifyEffectiveDpi(200)).toBe('warn');
    expect(classifyEffectiveDpi(150)).toBe('warn');
    expect(classifyEffectiveDpi(149)).toBe('low');

    const assetGood = await registerAssetFromBytes({
      bytes: makeRealPng(300, 300),
      name: 'good.png',
    });
    const assetWarn = await registerAssetFromBytes({
      bytes: makeRealPng(200, 200),
      name: 'warn.png',
    });
    const assetLow = await registerAssetFromBytes({
      bytes: makeRealPng(100, 100),
      name: 'low.png',
    });

    const layerGood = createImageLayer({ assetId: assetGood.id, width: 300, height: 300 });
    createImageLayer({ assetId: assetWarn.id, width: 300, height: 300 });
    createImageLayer({ assetId: assetLow.id, width: 300, height: 300 });

    const scene = useEditorStore.getState().scene;
    expect(Math.round(computeImageEffectiveDpi(layerGood, scene) ?? 0)).toBe(300);

    const badges = collectImageDpiBadges(scene);
    expect(badges).toHaveLength(3);
    expect(badges.map((b) => [b.effectiveDpi, b.status])).toEqual([
      [300, 'good'],
      [200, 'warn'],
      [100, 'low'],
    ]);
  });

  it('tracks active work telemetry across commands, batches, undo, timer, and SVG import', async () => {
    expect(useEditorStore.getState().workTelemetry).toEqual({
      activeSeconds: 0,
      commandCount: 0,
      importedExternalVector: false,
    });

    createShapeLayer({ preset: 'rect', x: 100, y: 100, width: 100, height: 100 });
    expect(useEditorStore.getState().workTelemetry.commandCount).toBe(1);

    runCommandBatch(() => {
      createShapeLayer({ preset: 'ellipse', x: 200, y: 200, width: 80, height: 80 });
      createShapeLayer({ preset: 'star', x: 300, y: 300, width: 90, height: 90 });
    });
    expect(useEditorStore.getState().workTelemetry.commandCount).toBe(2);

    useEditorStore.temporal.getState().undo();
    expect(useEditorStore.getState().workTelemetry.commandCount).toBe(2);

    useEditorStore.getState().tickActiveWorkTime(15);
    expect(useEditorStore.getState().workTelemetry.activeSeconds).toBe(15);

    const svgBytes = new TextEncoder().encode(
      '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><rect width="50" height="50"/></svg>'
    );
    await openWorkspaceBytes('logo.svg', svgBytes);
    expect(useEditorStore.getState().workTelemetry.importedExternalVector).toBe(true);
  });

  it('persists telemetry in task & standalone .locus submissions and restores on open', async () => {
    createShapeLayer({ preset: 'rect', x: 100, y: 100, width: 200, height: 120 });
    useEditorStore.getState().tickActiveWorkTime(125);
    useEditorStore.getState().markExternalVectorImported();

    const scene = useEditorStore.getState().scene;
    const task: LocusTask = {
      version: 1,
      id: 't_telemetry',
      title: 'Тестовое задание',
      brief: 'Проверка телеметрии',
      criteria: [{ id: 'c1', title: 'Слой', kind: 'min_layers', params: { count: 1 } }],
    };

    const taskBytes = await buildTaskSubmissionLocus(task, scene, {
      name: 'Мария Петрова',
      group: 'Д-22',
    });

    resetDocument();
    await openLocusFromBytes(taskBytes);
    expect(useReviewStore.getState().activeSubmission?.telemetry).toEqual({
      activeSeconds: 125,
      commandCount: 1,
      importedExternalVector: true,
    });
    expect(useEditorStore.getState().workTelemetry).toEqual({
      activeSeconds: 125,
      commandCount: 1,
      importedExternalVector: true,
    });

    const standaloneBytes = await buildStandaloneSubmissionLocus(
      useEditorStore.getState().scene,
      { name: 'Анна Смирнова', group: 'Д-23' },
      'Самостоятельная работа'
    );
    resetDocument();
    await openLocusFromBytes(standaloneBytes);
    expect(useReviewStore.getState().activeSubmission?.telemetry).toEqual({
      activeSeconds: 125,
      commandCount: 1,
      importedExternalVector: true,
    });
  });
});
