import { describe, beforeEach, expect, it } from 'vitest';
import { createDefaultScene, type PathLayer, type Scene } from '../src/core/types';
import { BUILTIN_TASKS } from '../src/education/builtinTasks';
import { useReviewStore } from '../src/education/reviewStore';
import {
  buildStandaloneSubmissionLocus,
  buildTaskSubmissionLocus,
} from '../src/education/taskEvaluator';
import {
  buildLocusArchive,
  openLocusFromBytes,
  parseLocusArchive,
} from '../src/export/projectFile';

function makeSampleScene(): Scene {
  const base = createDefaultScene();
  const rect: PathLayer = {
    id: 'rect_1',
    type: 'path',
    name: 'Фон',
    visible: true,
    locked: false,
    x: 200,
    y: 200,
    rotation: 0,
    scaleX: 1,
    scaleY: 1,
    opacity: 1,
    fillRule: 'nonzero',
    fill: '#1e293b',
    stroke: null,
    subpaths: [
      {
        closed: true,
        anchors: [
          { x: -100, y: -100, handleIn: { x: 0, y: 0 }, handleOut: { x: 0, y: 0 }, smooth: false },
          { x: 100, y: -100, handleIn: { x: 0, y: 0 }, handleOut: { x: 0, y: 0 }, smooth: false },
          { x: 100, y: 100, handleIn: { x: 0, y: 0 }, handleOut: { x: 0, y: 0 }, smooth: false },
          { x: -100, y: 100, handleIn: { x: 0, y: 0 }, handleOut: { x: 0, y: 0 }, smooth: false },
        ],
      },
    ],
  };
  return { ...base, name: 'Афиша тест', layers: [rect] };
}

describe('Stage 3: single .locus teacher submission and review panel', () => {
  beforeEach(() => {
    useReviewStore.getState().closeReview();
  });

  it('packages task submission as a single .locus with submission.json and opens in read-only review mode', async () => {
    const task = BUILTIN_TASKS[0];
    const scene = makeSampleScene();
    const locusBytes = await buildTaskSubmissionLocus(
      task,
      scene,
      { name: 'Петрова Мария', group: 'Р-22' },
      new Set(['manual_1'])
    );

    const parsed = await parseLocusArchive(locusBytes);
    expect(parsed.submission).not.toBeNull();
    expect(parsed.submission?.studentName).toBe('Петрова Мария');
    expect(parsed.submission?.studentGroup).toBe('Р-22');
    expect(parsed.submission?.task?.id).toBe(task.id);
    expect(parsed.submission?.manualCheckedIds).toEqual(['manual_1']);

    await openLocusFromBytes(locusBytes);
    const review = useReviewStore.getState();
    expect(review.activeSubmission?.studentName).toBe('Петрова Мария');
    expect(review.isPanelOpen).toBe(true);
    expect(review.isReviewReadOnly).toBe(true);
  });

  it('opens normal .locus without submission.json cleanly and keeps review mode off', async () => {
    const scene = makeSampleScene();
    const normalLocus = await buildLocusArchive(scene);
    const parsed = await parseLocusArchive(normalLocus);
    expect(parsed.submission).toBeNull();

    await openLocusFromBytes(normalLocus);
    const review = useReviewStore.getState();
    expect(review.activeSubmission).toBeNull();
    expect(review.isPanelOpen).toBe(false);
    expect(review.isReviewReadOnly).toBe(false);
  });

  it('packages standalone submission without a practicum task into a single .locus', async () => {
    const scene = makeSampleScene();
    const locusBytes = await buildStandaloneSubmissionLocus(
      scene,
      { name: 'Сидоров Алексей', group: 'Д-11' },
      'Плакат к выставке'
    );

    const parsed = await parseLocusArchive(locusBytes);
    expect(parsed.submission?.studentName).toBe('Сидоров Алексей');
    expect(parsed.submission?.studentGroup).toBe('Д-11');
    expect(parsed.submission?.workTitle).toBe('Плакат к выставке');
    expect(parsed.submission?.task).toBeUndefined();
    expect(parsed.submission?.techStats.layerCount).toBe(1);
  });
});
