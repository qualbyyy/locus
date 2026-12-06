import { documentFileBaseName } from '../core/documentFile';
import { runPreflightCheck } from '../core/preflight';
import { useEditorStore } from '../core/store';
import type { Scene } from '../core/types';
import {
  buildLocusArchive,
  openLocusFromBytes,
  parseLocusArchive,
} from '../export/projectFile';
import { saveFileBytes } from '../platform/io';
import { useReviewStore, type ReviewBatchItem } from './reviewStore';
import { evaluateTask } from './taskEvaluator';
import type { ReviewStatus, SubmissionMetadata } from './taskTypes';

export const REVIEW_STATUS_LABELS: Record<ReviewStatus, string> = {
  pending: 'На проверке',
  approved: 'Принято',
  rework: 'На доработку',
};

export interface GradebookEntry {
  submission: SubmissionMetadata;
  preflightErrors: number;
  preflightWarnings: number;
  criteriaPassed: number | null;
  criteriaTotal: number | null;
}

export function computeSubmissionAuditCounts(
  scene: Scene,
  submission: SubmissionMetadata
): {
  preflightErrors: number;
  preflightWarnings: number;
  criteriaPassed: number | null;
  criteriaTotal: number | null;
} {
  const preflight = runPreflightCheck(scene);
  const preflightErrors = preflight.issues.filter((i) => i.severity === 'error').length;
  const preflightWarnings = preflight.issues.filter((i) => i.severity === 'warning').length;
  if (!submission.task) {
    return {
      preflightErrors,
      preflightWarnings,
      criteriaPassed: null,
      criteriaTotal: null,
    };
  }
  const summary = evaluateTask(
    submission.task,
    scene,
    new Set(submission.manualCheckedIds ?? []),
    preflight
  );
  return {
    preflightErrors,
    preflightWarnings,
    criteriaPassed: summary.passedCount,
    criteriaTotal: summary.totalCount,
  };
}

export async function loadReviewBatchFromFiles(
  files: Array<{ name: string; path?: string; bytes: Uint8Array }>
): Promise<{ openedCount: number; skippedCount: number }> {
  const items: ReviewBatchItem[] = [];
  let skippedCount = 0;

  for (let idx = 0; idx < files.length; idx += 1) {
    const file = files[idx];
    try {
      const parsed = await parseLocusArchive(file.bytes);
      if (!parsed.submission) {
        skippedCount += 1;
        continue;
      }
      const counts = computeSubmissionAuditCounts(parsed.scene, parsed.submission);
      items.push({
        id: `batch_${idx}_${file.name}`,
        fileName: file.name,
        filePath: file.path,
        bytes: file.bytes,
        submission: parsed.submission,
        ...counts,
      });
    } catch {
      skippedCount += 1;
    }
  }

  if (items.length === 0) {
    return { openedCount: 0, skippedCount };
  }

  let openedIdx = -1;
  for (let i = 0; i < items.length; i += 1) {
    try {
      await openLocusFromBytes(items[i].bytes, { skipOpenReview: true });
      openedIdx = i;
      break;
    } catch {
      skippedCount += 1;
    }
  }

  if (openedIdx === -1) {
    return { openedCount: 0, skippedCount };
  }

  const validItems = items.slice(openedIdx);
  const liveScene = useEditorStore.getState().scene;
  const liveCounts = computeSubmissionAuditCounts(liveScene, validItems[0].submission);
  validItems[0] = { ...validItems[0], ...liveCounts };
  useReviewStore.getState().openBatchReview(validItems, 0);

  return { openedCount: validItems.length, skippedCount };
}

export async function switchReviewBatchIndex(nextIndex: number): Promise<boolean> {
  const state = useReviewStore.getState();
  const { batchItems, activeBatchIndex, activeSubmission, isReviewDirty } = state;
  if (
    nextIndex < 0 ||
    nextIndex >= batchItems.length ||
    nextIndex === activeBatchIndex
  ) {
    return false;
  }

  const isSceneDirty = useEditorStore.getState().isDirty;
  if ((isReviewDirty || isSceneDirty) && activeSubmission && activeBatchIndex >= 0) {
    const currentScene = useEditorStore.getState().scene;
    const updatedBytes = await buildLocusArchive(currentScene, activeSubmission);
    const updatedStats = computeSubmissionAuditCounts(currentScene, activeSubmission);
    state.updateBatchItemBytes(
      activeBatchIndex,
      updatedBytes,
      activeSubmission,
      updatedStats
    );
  }

  const target = useReviewStore.getState().batchItems[nextIndex];
  if (!target) return false;

  await openLocusFromBytes(target.bytes, { skipOpenReview: true });
  const liveScene = useEditorStore.getState().scene;
  const liveCounts = computeSubmissionAuditCounts(liveScene, target.submission);
  useReviewStore.getState().activateBatchIndex(nextIndex, liveCounts);
  return true;
}

export async function saveReviewedSubmissionLocus(
  scene: Scene,
  submission: SubmissionMetadata
): Promise<string | null> {
  const bytes = await buildLocusArchive(scene, submission);
  const work = documentFileBaseName(submission.workTitle || 'work');
  const who = documentFileBaseName(submission.studentName || 'student');
  const target = await saveFileBytes(bytes, {
    defaultName: `${work}_${who}_checked.locus`,
    filters: [{ name: 'Проверенная работа Locus', extensions: ['locus'] }],
  });
  if (target !== null) {
    useReviewStore.getState().markReviewSaved(bytes);
  }
  return target;
}

function csvCell(value: string | number): string {
  const raw = String(value);
  const safe =
    typeof value === 'string' && /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  if (/[;"\n\r]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function buildReviewGradebookCsv(entries: GradebookEntry[]): string {
  const header = [
    'ФИО',
    'Группа',
    'Работа',
    'Статус',
    'Формат (мм)',
    'DPI',
    'Цвет',
    'Вылеты (мм)',
    'Поля (мм)',
    'Ошибки Preflight',
    'Предупреждения',
    'Критерии',
    'Заметки',
    'Активное время (мин)',
    'Команд',
    'Внешний вектор',
  ];

  const rows = entries.map((entry) => {
    const { submission } = entry;
    const stats = submission.techStats;
    const status = REVIEW_STATUS_LABELS[submission.reviewStatus ?? 'pending'];
    const criteriaStr =
      entry.criteriaPassed !== null && entry.criteriaTotal !== null
        ? `${entry.criteriaPassed}/${entry.criteriaTotal}`
        : '—';
    const notesCount = submission.reviewNotes?.length ?? 0;
    const activeMin = submission.telemetry
      ? Math.round((submission.telemetry.activeSeconds / 60) * 10) / 10
      : '—';
    const commandCount = submission.telemetry ? submission.telemetry.commandCount : '—';
    const vectorSource = submission.telemetry
      ? submission.telemetry.importedExternalVector
        ? 'Импорт SVG/AI'
        : 'Locus'
      : '—';

    return [
      submission.studentName,
      submission.studentGroup,
      submission.workTitle,
      status,
      `${stats.widthMm}×${stats.heightMm}`,
      stats.dpi,
      stats.colorMode.toUpperCase(),
      stats.bleedMm,
      stats.safeMarginMm,
      entry.preflightErrors,
      entry.preflightWarnings,
      criteriaStr,
      notesCount,
      activeMin,
      commandCount,
      vectorSource,
    ]
      .map(csvCell)
      .join(';');
  });

  return '\uFEFF' + [header.map(csvCell).join(';'), ...rows].join('\r\n');
}

export async function exportReviewGradebookCsvFile(
  entries: GradebookEntry[]
): Promise<string | null> {
  const csv = buildReviewGradebookCsv(entries);
  const bytes = new TextEncoder().encode(csv);
  return saveFileBytes(bytes, {
    defaultName: 'vedomost_locus.csv',
    filters: [{ name: 'Ведомость CSV (Excel)', extensions: ['csv'] }],
  });
}
