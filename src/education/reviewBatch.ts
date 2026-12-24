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

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function buildReviewGradebookHtml(
  entries: GradebookEntry[],
  title = 'Ведомость проверки работ — Locus'
): string {
  const total = entries.length;
  const accepted = entries.filter((e) => e.submission.reviewStatus === 'approved').length;
  const revision = entries.filter((e) => e.submission.reviewStatus === 'rework').length;
  const pending = total - accepted - revision;
  const dateStr = new Date().toLocaleDateString('ru-RU');

  const rowsHtml = entries
    .map((entry, idx) => {
      const { submission } = entry;
      const stats = submission.techStats;
      const statusKey =
        submission.reviewStatus === 'approved' || submission.reviewStatus === 'rework'
          ? submission.reviewStatus
          : 'pending';
      const status = REVIEW_STATUS_LABELS[statusKey];
      const statusColor =
        statusKey === 'approved'
          ? '#047857'
          : statusKey === 'rework'
            ? '#b45309'
            : '#475569';
      const formatStr =
        stats && Number.isFinite(stats.widthMm) && Number.isFinite(stats.heightMm)
          ? `${stats.widthMm}×${stats.heightMm}`
          : '—';
      const colorStr =
        stats?.colorMode === 'cmyk'
          ? 'CMYK'
          : stats?.colorMode === 'rgb'
            ? 'RGB'
            : '—';
      const criteriaStr =
        entry.criteriaPassed !== null && entry.criteriaTotal !== null
          ? `${entry.criteriaPassed} / ${entry.criteriaTotal}`
          : '—';
      return `<tr>
        <td>${idx + 1}</td>
        <td><strong>${escapeHtml(submission.studentName || 'Без имени')}</strong></td>
        <td>${escapeHtml(submission.studentGroup || '—')}</td>
        <td>${escapeHtml(submission.workTitle || '—')}</td>
        <td style="color:${statusColor};font-weight:600">${escapeHtml(status)}</td>
        <td>${escapeHtml(formatStr)}</td>
        <td>${escapeHtml(colorStr)}</td>
        <td>${entry.preflightErrors} / ${entry.preflightWarnings}</td>
        <td>${escapeHtml(criteriaStr)}</td>
        <td>${submission.reviewNotes?.length ?? 0}</td>
      </tr>`;
    })
    .join('\n');

  return `<!doctype html>
<html lang="ru">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(title)}</title>
  <style>
    @page { size: A4 landscape; margin: 14mm; }
    body { font-family: system-ui, -apple-system, "Segoe UI", sans-serif; color: #111827; margin: 0; padding: 20px; }
    h1 { font-size: 18px; margin: 0 0 4px; }
    .meta { font-size: 12px; color: #4b5563; margin-bottom: 14px; }
    .stats { display: flex; gap: 12px; margin-bottom: 14px; font-size: 12px; }
    .stat { border: 1px solid #d1d5db; border-radius: 6px; padding: 6px 10px; }
    table { width: 100%; border-collapse: collapse; font-size: 11px; }
    th, td { border: 1px solid #d1d5db; padding: 6px 8px; text-align: left; overflow-wrap: anywhere; }
    tr, .sign { break-inside: avoid; }
    th { background: #f3f4f6; font-weight: 600; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    .sign { margin-top: 28px; display: flex; justify-content: space-between; font-size: 12px; color: #374151; }
    @media print { .no-print { display: none; } body { padding: 0; } }
  </style>
</head>
<body>
  <div class="no-print" style="margin-bottom:12px;">
    <button onclick="window.print()" style="padding:6px 12px;cursor:pointer;">Печать / Сохранить в PDF</button>
  </div>
  <h1>${escapeHtml(title)}</h1>
  <div class="meta">Дата формирования: ${escapeHtml(dateStr)}</div>
  <div class="stats">
    <div class="stat">Всего работ: <strong>${total}</strong></div>
    <div class="stat">Принято: <strong>${accepted}</strong></div>
    <div class="stat">На доработке: <strong>${revision}</strong></div>
    <div class="stat">На проверке: <strong>${pending}</strong></div>
  </div>
  <table>
    <thead>
      <tr>
        <th>№</th>
        <th>ФИО</th>
        <th>Группа</th>
        <th>Работа</th>
        <th>Статус</th>
        <th>Формат (мм)</th>
        <th>Цвет</th>
        <th>Ошибки / пред.</th>
        <th>Критерии</th>
        <th>Заметки</th>
      </tr>
    </thead>
    <tbody>${rowsHtml}</tbody>
  </table>
  <div class="sign">
    <div>Преподаватель: ___________________________</div>
    <div>Подпись: ___________________________</div>
  </div>
</body>
</html>`;
}

export async function exportReviewGradebookHtmlFile(
  entries: GradebookEntry[],
  title?: string
): Promise<string | null> {
  const html = buildReviewGradebookHtml(entries, title);
  const bytes = new TextEncoder().encode(html);
  return saveFileBytes(bytes, {
    defaultName: 'vedomost_locus.html',
    filters: [{ name: 'Печатная ведомость (HTML / PDF)', extensions: ['html'] }],
  });
}
