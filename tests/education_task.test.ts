import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import JSZip from 'jszip';
import { beforeAll, describe, expect, it } from 'vitest';
import { PRIMARY_ARTBOARD_ID } from '../src/core/artboards';
import { primeFontBytesCache } from '../src/core/fonts';
import { buildContextMenuModel } from '../src/core/contextMenu';
import { runPreflightCheck } from '../src/core/preflight';
import { isAiDisabled, isClassroomModeActive } from '../src/core/runtimePolicy';
import { sanitizeSettings } from '../src/core/settings';
import type { PathLayer, Scene, TextLayer } from '../src/core/types';
import { mmToPx } from '../src/core/units';
import { BUILTIN_TASKS } from '../src/education/builtinTasks';
import { DEMO_ITEMS } from '../src/education/demoScenes';
import {
  buildTaskSubmissionLocus,
  evaluateTask,
  parseLocusTaskBytes,
  serializeLocusTask,
} from '../src/education/taskEvaluator';
import { parseLocusArchive } from '../src/export/projectFile';
import { useTaskStore } from '../src/education/taskStore';
import type { LocusTask } from '../src/education/taskTypes';

beforeAll(() => {
  const interRegular = new Uint8Array(
    readFileSync(resolve(process.cwd(), 'public/fonts/Inter-Regular.ttf'))
  );
  primeFontBytesCache('Inter', 400, interRegular);
});

function makePath(id: string, fill: string): PathLayer {
  return {
    id,
    name: id,
    type: 'path',
    visible: true,
    locked: false,
    x: 100,
    y: 100,
    rotation: 0,
    scaleX: 1,
    scaleY: 1,
    opacity: 1,
    blendMode: 'normal',
    fill,
    fillRule: 'nonzero',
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

function makeText(id: string, content = 'Привет'): TextLayer {
  return {
    id,
    name: id,
    type: 'text',
    visible: true,
    locked: false,
    x: 150,
    y: 150,
    rotation: 0,
    scaleX: 1,
    scaleY: 1,
    opacity: 1,
    blendMode: 'normal',
    content,
    fontSize: 28,
    fontFamily: 'Inter',
    fontWeight: 400,
    letterSpacing: 0,
    lineHeight: 1.2,
    fill: '#000000',
    align: 'center',
  };
}

function makeScene(overrides: Partial<Scene> = {}): Scene {
  const w = mmToPx(90, 300);
  const h = mmToPx(50, 300);
  return {
    version: 1,
    name: 'Тест',
    width: w,
    height: h,
    dpi: 300,
    background: '#ffffff',
    unit: 'mm',
    print: { bleedMm: 2, safeMarginMm: 4, colorMode: 'cmyk' },
    artboards: [
      {
        id: PRIMARY_ARTBOARD_ID,
        name: 'Артборд 1',
        x: 0,
        y: 0,
        width: w,
        height: h,
        background: '#ffffff',
      },
    ],
    layers: [makePath('p1', '#1d4ed8'), makePath('p2', '#ef4444')],
    ...overrides,
  };
}

describe('Education tasks (.locus-task)', () => {
  it('round-trips a task through ZIP and raw JSON', async () => {
    const task = BUILTIN_TASKS[0];
    const zipBytes = await serializeLocusTask(task);
    const decodedZip = await parseLocusTaskBytes(zipBytes);
    expect(decodedZip.id).toBe(task.id);
    expect(decodedZip.criteria).toHaveLength(task.criteria.length);

    const jsonBytes = new TextEncoder().encode(JSON.stringify(task));
    const decodedJson = await parseLocusTaskBytes(jsonBytes);
    expect(decodedJson.title).toBe(task.title);
  });

  it('evaluates all 8 criterion kinds accurately', () => {
    const fullTask: LocusTask = {
      version: 1,
      id: 'all_criteria',
      title: 'Полная проверка',
      brief: 'Тест всех критериев',
      criteria: [
        { id: 'c_size', title: 'Размер', kind: 'artboard_size_mm', params: { widthMm: 90, heightMm: 50, toleranceMm: 1 } },
        { id: 'c_dpi', title: 'DPI', kind: 'min_dpi', params: { minDpi: 300 } },
        { id: 'c_bleed', title: 'Вылеты', kind: 'bleed_required', params: { minBleedMm: 2 } },
        { id: 'c_preflight', title: 'Preflight', kind: 'preflight_no_errors' },
        { id: 'c_layers', title: 'Слои', kind: 'min_layers', params: { count: 2 } },
        { id: 'c_outlined', title: 'Кривые', kind: 'text_outlined' },
        { id: 'c_colors', title: 'Цвета', kind: 'swatches_limit', params: { maxColors: 2 } },
        { id: 'c_manual', title: 'Ручной пункт', kind: 'custom_checklist' },
      ],
    };

    const passingScene = makeScene();
    const passSummary = evaluateTask(fullTask, passingScene, new Set(['c_manual']));
    expect(passSummary.passedCount).toBe(8);
    expect(passSummary.allPassed).toBe(true);

    const failingScene = makeScene({
      dpi: 72,
      print: { bleedMm: 0, safeMarginMm: 4, colorMode: 'cmyk' },
      layers: [makeText('t1')],
    });
    const failSummary = evaluateTask(fullTask, failingScene, new Set());
    const byId = Object.fromEntries(failSummary.results.map((r) => [r.criterion.id, r.passed]));
    expect(byId.c_dpi).toBe(false);
    expect(byId.c_bleed).toBe(false);
    expect(byId.c_layers).toBe(false);
    expect(byId.c_outlined).toBe(false);
    expect(byId.c_manual).toBe(false);
    expect(byId.c_colors).toBe(true);
  });

  it('builds a single submission .locus archive with embedded submission.json', async () => {
    const task = BUILTIN_TASKS[2];
    const scene = makeScene({ layers: [makePath('logo_bg', '#0f172a'), makeText('logo_txt', 'ЛОГО')] });
    const locusBytes = await buildTaskSubmissionLocus(
      task,
      scene,
      { name: 'Иванов Иван', group: 'Р-21' },
      new Set()
    );

    const parsed = await parseLocusArchive(locusBytes);
    expect(parsed.submission?.studentName).toBe('Иванов Иван');
    expect(parsed.submission?.task?.id).toBe(task.id);
    const zip = await JSZip.loadAsync(locusBytes);
    const names = Object.keys(zip.files).filter((n) => !zip.files[n].dir);
    expect(names).toContain('scene.json');
    expect(names).toContain('submission.json');
  });

  it('updates taskStore state cleanly and ships 4 built-in tasks', () => {
    expect(BUILTIN_TASKS).toHaveLength(4);
    const store = useTaskStore.getState();
    store.openTask(BUILTIN_TASKS[1]);
    expect(useTaskStore.getState().activeTask?.id).toBe(BUILTIN_TASKS[1].id);
    expect(useTaskStore.getState().isPanelOpen).toBe(true);

    useTaskStore.getState().toggleManualCriterion('poster_grid_selfcheck');
    expect(useTaskStore.getState().manualCheckedIds).toContain('poster_grid_selfcheck');

    useTaskStore.getState().closeTask();
    expect(useTaskStore.getState().activeTask).toBeNull();
  });

  it('evaluates Classroom mode and AI-hiding policies cleanly', () => {
    const defaultPolicy = {
      classroomMode: false,
      aiEnabled: true,
      portableDataDir: null,
      courseLabel: null,
    };
    const classroomPolicy = {
      classroomMode: true,
      aiEnabled: false,
      portableDataDir: '/tmp/locus-data',
      courseLabel: 'Аудитория 304',
    };

    expect(isAiDisabled(defaultPolicy, false)).toBe(false);
    expect(isAiDisabled(defaultPolicy, true)).toBe(true);
    expect(isAiDisabled(classroomPolicy, false)).toBe(true);
    expect(isClassroomModeActive(defaultPolicy)).toBe(false);
    expect(isClassroomModeActive(classroomPolicy)).toBe(true);

    const parsedSettings = sanitizeSettings({ hideAi: true });
    expect(parsedSettings.hideAi).toBe(true);

    const normalMenu = buildContextMenuModel({
      area: 'canvas',
      layerIds: ['p1'],
      hasCopiedLayers: false,
    });
    expect(normalMenu.some((i) => i.id === 'ai')).toBe(true);

    const hiddenAiMenu = buildContextMenuModel({
      area: 'canvas',
      layerIds: ['p1'],
      hasCopiedLayers: false,
      aiDisabled: true,
    });
    expect(hiddenAiMenu.some((i) => i.id === 'ai')).toBe(false);
  });

  it('provides pitch demo items with working print preflight inspection', () => {
    expect(DEMO_ITEMS).toHaveLength(2);
    const posterDemo = DEMO_ITEMS[0];
    expect(posterDemo.kind).toBe('scene');
    if (posterDemo.kind === 'scene') {
      const report = runPreflightCheck(posterDemo.scene);
      expect(report.issues.some((i) => i.fixAction === 'pure_black')).toBe(true);
      expect(report.issues.some((i) => i.category === 'safe_margin')).toBe(true);
    }

    const taskDemo = DEMO_ITEMS[1];
    expect(taskDemo.kind).toBe('task');
  });

  it('rejects .locus-task archives with too many entries or oversized task.json', async () => {
    const oversizedJson = new Uint8Array(4 * 1024 * 1024 + 16);
    oversizedJson.fill(0x20);
    oversizedJson[0] = 0x7b; // '{'
    await expect(parseLocusTaskBytes(oversizedJson)).rejects.toThrow(/слишком большой/);

    const tooManyZip = new JSZip();
    tooManyZip.file('task.json', JSON.stringify(BUILTIN_TASKS[0]));
    for (let i = 0; i < 105; i += 1) {
      tooManyZip.file(`extra/${i}.txt`, 'x');
    }
    const tooManyBytes = await tooManyZip.generateAsync({ type: 'uint8array' });
    await expect(parseLocusTaskBytes(tooManyBytes)).rejects.toThrow(/слишком много файлов/);

    const hugeZip = new JSZip();
    hugeZip.file('task.json', 'x'.repeat(4 * 1024 * 1024 + 64));
    const hugeZipBytes = await hugeZip.generateAsync({
      type: 'uint8array',
      compression: 'DEFLATE',
    });
    await expect(parseLocusTaskBytes(hugeZipBytes)).rejects.toThrow(/слишком большой/);
  });
});
