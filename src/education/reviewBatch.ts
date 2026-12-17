import JSZip from 'jszip';
import { documentFileBaseName } from '../core/documentFile';
import { runPreflightCheck, type AssetDimensionsMap } from '../core/preflight';
import { useEditorStore } from '../core/store';
import type { Scene } from '../core/types';
import {
  buildLocusArchive,
  openLocusFromBytes,
  parseLocusArchive,
} from '../export/projectFile';
import { isTauri, saveFileBytes } from '../platform/io';
import { useReviewStore, type ReviewBatchItem } from './reviewStore';
import { evaluateTask } from './taskEvaluator';
import type { ReviewStatus, SubmissionMetadata } from './taskTypes';

export const REVIEW_STATUS_LABELS: Record<ReviewStatus, string> = {
  pending: 'На проверке',
  approved: 'Принято',
  rework: 'На доработку',
};

export const REVIEW_PIN_PRESETS = [
  'Вылеты 3 мм',
  'Охранная зона',
  'Контраст текста',
  'Шрифт в кривые',
  'Низкий DPI',
  'Выравнивание',
] as const;

export function appendPinPresetText(current: string, preset: string): string {
  const cleanPreset = preset.trim();
  if (!cleanPreset) return current;
  const trimmed = current.trim();
  if (!trimmed) return cleanPreset;
  if (trimmed.toLowerCase().includes(cleanPreset.toLowerCase())) {
    return current;
  }
  const separator = /[.!?·;:,]$/.test(trimmed) ? ' ' : ' · ';
  return `${trimmed}${separator}${cleanPreset}`;
}

export interface GradebookEntry {
  submission: SubmissionMetadata;
  preflightErrors: number;
  preflightWarnings: number;
  criteriaPassed: number | null;
  criteriaTotal: number | null;
}

function readImageDimensions(
  bytes: Uint8Array
): { width: number; height: number } | null {
  // PNG
  if (
    bytes.length >= 24 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  ) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const width = view.getUint32(16, false);
    const height = view.getUint32(20, false);
    if (width > 0 && height > 0) return { width, height };
  }
  // JPEG (SOF0..SOF2)
  if (bytes.length >= 4 && bytes[0] === 0xff && bytes[1] === 0xd8) {
    let offset = 2;
    while (offset + 8 < bytes.length) {
      if (bytes[offset] !== 0xff) break;
      const marker = bytes[offset + 1];
      const segLen = (bytes[offset + 2] << 8) | bytes[offset + 3];
      if (marker >= 0xc0 && marker <= 0xc3 && offset + 8 < bytes.length) {
        const height = (bytes[offset + 5] << 8) | bytes[offset + 6];
        const width = (bytes[offset + 7] << 8) | bytes[offset + 8];
        if (width > 0 && height > 0) return { width, height };
      }
      if (segLen < 2) break;
      offset += 2 + segLen;
    }
  }
  // WebP (RIFF....WEBP)
  if (
    bytes.length >= 30 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    const chunk = String.fromCharCode(bytes[12], bytes[13], bytes[14], bytes[15]);
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    if (chunk === 'VP8X' && bytes.length >= 30) {
      const width = 1 + (bytes[24] | (bytes[25] << 8) | (bytes[26] << 16));
      const height = 1 + (bytes[27] | (bytes[28] << 8) | (bytes[29] << 16));
      if (width > 0 && height > 0) return { width, height };
    } else if (chunk === 'VP8 ' && bytes.length >= 30) {
      const width = view.getUint16(26, true) & 0x3fff;
      const height = view.getUint16(28, true) & 0x3fff;
      if (width > 0 && height > 0) return { width, height };
    } else if (chunk === 'VP8L' && bytes.length >= 25) {
      const b0 = bytes[21];
      const b1 = bytes[22];
      const b2 = bytes[23];
      const b3 = bytes[24];
      const width = 1 + (b0 | ((b1 & 0x3f) << 8));
      const height = 1 + (((b1 >> 6) | (b2 << 2) | ((b3 & 0x0f) << 10)));
      if (width > 0 && height > 0) return { width, height };
    }
  }
  return null;
}

export function computeSubmissionAuditCounts(
  scene: Scene,
  submission: SubmissionMetadata,
  assetDims?: AssetDimensionsMap
): {
  preflightErrors: number;
  preflightWarnings: number;
  criteriaPassed: number | null;
  criteriaTotal: number | null;
} {
  const preflight = runPreflightCheck(scene, undefined, assetDims);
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
    preflight,
    assetDims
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
      const assetDims = new Map<string, { width: number; height: number }>();
      for (const entry of parsed.assets) {
        const dims = readImageDimensions(entry.bytes);
        if (dims) assetDims.set(entry.id, dims);
      }
      const counts = computeSubmissionAuditCounts(
        parsed.scene,
        parsed.submission,
        assetDims
      );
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
  useEditorStore.getState().setCurrentFilePath(validItems[0].filePath ?? null);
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
  useEditorStore.getState().setCurrentFilePath(target.filePath ?? null);
  const liveScene = useEditorStore.getState().scene;
  const liveCounts = computeSubmissionAuditCounts(liveScene, target.submission);
  useReviewStore.getState().activateBatchIndex(nextIndex, liveCounts);
  return true;
}

export async function saveReviewedSubmissionLocus(
  scene: Scene,
  submission: SubmissionMetadata,
  options?: { saveAs?: boolean }
): Promise<string | null> {
  const bytes = await buildLocusArchive(scene, submission);
  const work = documentFileBaseName(submission.workTitle || 'work');
  const who = documentFileBaseName(submission.studentName || 'student');
  const reviewState = useReviewStore.getState();
  const activeBatchItem =
    reviewState.activeBatchIndex >= 0
      ? reviewState.batchItems[reviewState.activeBatchIndex]
      : undefined;
  const existingPath = options?.saveAs
    ? undefined
    : (activeBatchItem?.filePath ??
      useEditorStore.getState().currentFilePath ??
      undefined);

  const target = await saveFileBytes(bytes, {
    defaultName: `${work}_${who}_checked.locus`,
    filters: [{ name: 'Проверенная работа Locus', extensions: ['locus'] }],
    currentPath: existingPath,
  });
  if (target !== null) {
    const directSavedPath = !options?.saveAs && isTauri() ? target : undefined;
    useReviewStore.getState().markReviewSaved(bytes, directSavedPath);
    useEditorStore.getState().setDirty(false);
    if (directSavedPath) {
      useEditorStore.getState().setCurrentFilePath(directSavedPath);
    }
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
      `${stats.widthMm ?? 0}×${stats.heightMm ?? 0}`,
      stats.dpi ?? 72,
      String(stats.colorMode ?? 'rgb').toUpperCase(),
      stats.bleedMm ?? 0,
      stats.safeMarginMm ?? 0,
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

export async function exportReviewBatchZip(
  items: ReviewBatchItem[],
  activeIndex: number,
  activeScene: Scene,
  activeSubmission: SubmissionMetadata
): Promise<string | null> {
  if (items.length === 0) return null;
  const zip = new JSZip();
  const usedNames = new Set<string>();

  for (let i = 0; i < items.length; i += 1) {
    const item = items[i];
    const sub = i === activeIndex ? activeSubmission : item.submission;
    const bytes =
      i === activeIndex ? await buildLocusArchive(activeScene, sub) : item.bytes;
    const work = documentFileBaseName(sub.workTitle || 'work');
    const who = documentFileBaseName(sub.studentName || `student_${i + 1}`);
    let fileName = `${work}_${who}_checked.locus`;
    let suffix = 2;
    while (usedNames.has(fileName)) {
      fileName = `${work}_${who}_checked_${suffix}.locus`;
      suffix += 1;
    }
    usedNames.add(fileName);
    zip.file(fileName, bytes);
  }

  const archiveBytes = await zip.generateAsync({ type: 'uint8array' });
  const target = await saveFileBytes(archiveBytes, {
    defaultName: 'checked_works_locus.zip',
    filters: [{ name: 'ZIP Archive', extensions: ['zip'] }],
  });
  if (target !== null) {
    const state = useReviewStore.getState();
    const nextItems = state.batchItems.map((it) => ({ ...it, hasUnsavedChanges: false }));
    useReviewStore.setState({ isReviewDirty: false, batchItems: nextItems });
  }
  return target;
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
