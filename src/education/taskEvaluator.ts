import JSZip from 'jszip';
import { getActiveArtboard } from '../core/artboards';
import { normalizeHexColor } from '../core/colorCmyk';
import { flattenLayers } from '../core/layerTree';
import { isGradientPaint } from '../core/paint';
import { runPreflightCheck, type PreflightReport } from '../core/preflight';
import type { Paint, Scene } from '../core/types';
import { pxToMm } from '../core/units';
import { buildLocusArchive, isValidScene } from '../export/projectFile';
import { rasterizeSceneToBytes } from '../export/rasterize';
import { sceneToAiBytes } from '../export/toAi';
import type {
  CriterionEvalResult,
  LocusTask,
  SubmissionStudentInfo,
  TaskCriterion,
  TaskCriterionKind,
  TaskEvalSummary,
} from './taskTypes';

export const LOCUS_TASK_ENTRY = 'task.json';
const MAX_TASK_ZIP_ENTRIES = 100;
const MAX_TASK_JSON_BYTES = 4 * 1024 * 1024;

const VALID_CRITERION_KINDS = new Set<TaskCriterionKind>([
  'artboard_size_mm',
  'min_dpi',
  'bleed_required',
  'preflight_no_errors',
  'min_layers',
  'text_outlined',
  'swatches_limit',
  'custom_checklist',
]);

function collectPaintHexes(paint: Paint | null | undefined, out: Set<string>): void {
  if (!paint) return;
  if (typeof paint === 'string') {
    const hex = normalizeHexColor(paint);
    if (hex) out.add(hex);
    return;
  }
  if (isGradientPaint(paint)) {
    for (const stop of paint.stops) {
      const hex = normalizeHexColor(stop.color);
      if (hex) out.add(hex);
    }
  }
}

export function countDistinctSceneColors(scene: Scene): number {
  const colors = new Set<string>();
  for (const layer of flattenLayers(scene.layers)) {
    if (!layer.visible) continue;
    if (layer.type === 'path' || layer.type === 'text') {
      collectPaintHexes(layer.fill, colors);
      if (layer.stroke) {
        collectPaintHexes(layer.stroke.color, colors);
      }
    }
  }
  return colors.size;
}

export function evaluateCriterion(
  criterion: TaskCriterion,
  scene: Scene,
  manualCheckedIds: ReadonlySet<string> = new Set(),
  preflight?: PreflightReport
): CriterionEvalResult {
  const params = criterion.params ?? {};

  switch (criterion.kind) {
    case 'artboard_size_mm': {
      const ab = getActiveArtboard(scene);
      const actualW = pxToMm(ab.width, scene.dpi);
      const actualH = pxToMm(ab.height, scene.dpi);
      const targetW = params.widthMm ?? 90;
      const targetH = params.heightMm ?? 50;
      const tolerance = params.toleranceMm ?? 1;
      const passed =
        Math.abs(actualW - targetW) <= tolerance &&
        Math.abs(actualH - targetH) <= tolerance;
      return {
        criterion,
        passed,
        detail: `Размер: ${actualW.toFixed(1)}×${actualH.toFixed(1)} мм (нужно ${targetW}×${targetH} мм ±${tolerance} мм)`,
      };
    }

    case 'min_dpi': {
      const minDpi = params.minDpi ?? 300;
      const passed = scene.dpi >= minDpi;
      return {
        criterion,
        passed,
        detail: `Разрешение: ${scene.dpi} DPI (нужно от ${minDpi} DPI)`,
      };
    }

    case 'bleed_required': {
      const minBleedMm = params.minBleedMm ?? 2;
      const bleedMm = scene.print?.bleedMm ?? 0;
      const passed = bleedMm >= minBleedMm;
      return {
        criterion,
        passed,
        detail: `Вылеты под обрез: ${bleedMm} мм (нужно от ${minBleedMm} мм)`,
      };
    }

    case 'preflight_no_errors': {
      const report = preflight ?? runPreflightCheck(scene);
      const errors = report.issues.filter((issue) => issue.severity === 'error');
      const passed = errors.length === 0;
      return {
        criterion,
        passed,
        detail: passed
          ? 'Проверка к печати: ошибок нет'
          : `Ошибок проверки к печати: ${errors.length}`,
      };
    }

    case 'min_layers': {
      const minCount = params.count ?? 1;
      const layerCount = flattenLayers(scene.layers).filter(
        (layer) => layer.type !== 'group'
      ).length;
      const passed = layerCount >= minCount;
      return {
        criterion,
        passed,
        detail: `Слоёв на макете: ${layerCount} (нужно от ${minCount})`,
      };
    }

    case 'text_outlined': {
      const textCount = flattenLayers(scene.layers).filter(
        (layer) => layer.type === 'text'
      ).length;
      const passed = textCount === 0;
      return {
        criterion,
        passed,
        detail: passed
          ? 'Весь текст переведён в кривые'
          : `Осталось текстовых слоёв: ${textCount}`,
      };
    }

    case 'swatches_limit': {
      const maxColors = params.maxColors ?? 3;
      const colorCount = countDistinctSceneColors(scene);
      const passed = colorCount <= maxColors;
      return {
        criterion,
        passed,
        detail: `Использовано цветов: ${colorCount} (лимит до ${maxColors})`,
      };
    }

    case 'custom_checklist': {
      const passed = manualCheckedIds.has(criterion.id);
      return {
        criterion,
        passed,
        detail: passed ? 'Отмечено студентом' : 'Отметьте вручную после проверки',
      };
    }
  }
}

export function evaluateTask(
  task: LocusTask,
  scene: Scene,
  manualCheckedIds: ReadonlySet<string> = new Set(),
  preflightOverride?: PreflightReport
): TaskEvalSummary {
  const needsPreflight = task.criteria.some(
    (c) => c.kind === 'preflight_no_errors'
  );
  const preflight = needsPreflight
    ? (preflightOverride ?? runPreflightCheck(scene))
    : undefined;
  const results = task.criteria.map((criterion) =>
    evaluateCriterion(criterion, scene, manualCheckedIds, preflight)
  );
  const passedCount = results.filter((item) => item.passed).length;
  const totalCount = results.length;
  return {
    results,
    passedCount,
    totalCount,
    allPassed: totalCount > 0 && passedCount === totalCount,
  };
}

function validateLocusTaskObject(raw: unknown): LocusTask {
  if (!raw || typeof raw !== 'object') {
    throw new Error('Некорректный формат задания .locus-task');
  }
  const obj = raw as Partial<LocusTask>;
  if (
    obj.version !== 1 ||
    typeof obj.id !== 'string' ||
    !obj.id.trim() ||
    typeof obj.title !== 'string' ||
    !obj.title.trim() ||
    typeof obj.brief !== 'string' ||
    !Array.isArray(obj.criteria)
  ) {
    throw new Error('В файле .locus-task отсутствуют обязательные поля задания');
  }

  for (const criterion of obj.criteria) {
    if (
      !criterion ||
      typeof criterion !== 'object' ||
      typeof criterion.id !== 'string' ||
      !criterion.id.trim() ||
      typeof criterion.title !== 'string' ||
      !criterion.title.trim() ||
      !VALID_CRITERION_KINDS.has(criterion.kind)
    ) {
      throw new Error('В задании обнаружен некорректный критерий проверки');
    }
  }

  if (obj.starterScene !== undefined && !isValidScene(obj.starterScene)) {
    throw new Error('Стартовая сцена внутри .locus-task повреждена');
  }

  return obj as LocusTask;
}

export async function serializeLocusTask(task: LocusTask): Promise<Uint8Array> {
  const valid = validateLocusTaskObject(task);
  const zip = new JSZip();
  zip.file(LOCUS_TASK_ENTRY, JSON.stringify(valid, null, 2));
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}

export async function parseLocusTaskBytes(bytes: Uint8Array): Promise<LocusTask> {
  const looksLikeZip = bytes.length >= 2 && bytes[0] === 0x50 && bytes[1] === 0x4b;
  if (!looksLikeZip) {
    if (bytes.byteLength > MAX_TASK_JSON_BYTES) {
      throw new Error('Файл задания .locus-task слишком большой');
    }
    const text = new TextDecoder('utf-8').decode(bytes).trim();
    if (text.startsWith('{')) {
      try {
        return validateLocusTaskObject(JSON.parse(text));
      } catch (err) {
        if (err instanceof Error && err.message.includes('.locus-task')) {
          throw err;
        }
        throw new Error('Не удалось прочитать JSON-файл задания .locus-task');
      }
    }
  }

  const zip = await JSZip.loadAsync(bytes);
  if (Object.keys(zip.files).length > MAX_TASK_ZIP_ENTRIES) {
    throw new Error('Архив .locus-task содержит слишком много файлов');
  }
  const entry = zip.file(LOCUS_TASK_ENTRY);
  if (!entry) {
    throw new Error('В архиве .locus-task не найден файл task.json');
  }
  const data = await entry.async('uint8array');
  if (data.byteLength > MAX_TASK_JSON_BYTES) {
    throw new Error('Файл task.json в задании слишком большой');
  }
  const text = new TextDecoder('utf-8').decode(data);
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error('Файл task.json в задании повреждён');
  }
  return validateLocusTaskObject(parsed);
}

function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function buildSubmissionReportHtml(
  task: LocusTask,
  scene: Scene,
  student: SubmissionStudentInfo,
  summary: TaskEvalSummary,
  preflight: PreflightReport,
  generatedAtIso: string
): string {
  const ab = getActiveArtboard(scene);
  const widthMm = pxToMm(ab.width, scene.dpi).toFixed(1);
  const heightMm = pxToMm(ab.height, scene.dpi).toFixed(1);
  const bleedMm = scene.print?.bleedMm ?? 0;
  const safeMm = scene.print?.safeMarginMm ?? 0;
  const colorMode = (scene.print?.colorMode ?? 'rgb').toUpperCase();
  const layerCount = flattenLayers(scene.layers).filter((l) => l.type !== 'group').length;

  const criteriaRows = summary.results
    .map(
      (item) => `
        <tr>
          <td>${escapeHtml(item.criterion.title)}</td>
          <td><span class="badge ${item.passed ? 'ok' : 'fail'}">${
            item.passed ? 'Выполнено' : 'Не выполнено'
          }</span></td>
          <td>${escapeHtml(item.detail)}</td>
        </tr>`
    )
    .join('\n');

  const preflightList =
    preflight.issues.length === 0
      ? '<p class="ok-note">Замечаний по допечатной проверке нет.</p>'
      : `<ul class="issues">${preflight.issues
          .map(
            (issue) =>
              `<li class="${issue.severity}"><strong>${
                issue.severity === 'error' ? 'Ошибка' : 'Предупреждение'
              }:</strong> ${escapeHtml(issue.message)}</li>`
          )
          .join('')}</ul>`;

  return `<!DOCTYPE html>
<html lang="ru">
<head>
  <meta charset="utf-8" />
  <title>Отчёт по заданию: ${escapeHtml(task.title)}</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; margin: 32px auto; max-width: 820px; padding: 0 20px; color: #18181b; line-height: 1.5; }
    h1 { font-size: 22px; margin: 0 0 6px; }
    .meta { color: #52525b; font-size: 14px; margin-bottom: 24px; }
    .cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(160px, 1fr)); gap: 10px; margin-bottom: 24px; }
    .card { border: 1px solid #e4e4e7; border-radius: 8px; padding: 10px 12px; background: #fafafa; }
    .card .k { font-size: 11px; color: #71717a; text-transform: uppercase; letter-spacing: 0.04em; }
    .card .v { font-size: 16px; font-weight: 600; margin-top: 2px; }
    table { width: 100%; border-collapse: collapse; margin-bottom: 24px; font-size: 14px; }
    th, td { border-bottom: 1px solid #e4e4e7; text-align: left; padding: 10px 8px; vertical-align: top; }
    th { font-size: 12px; color: #52525b; background: #f4f4f5; }
    .badge { display: inline-block; padding: 2px 8px; border-radius: 999px; font-size: 12px; font-weight: 600; }
    .badge.ok { background: #dcfce7; color: #166534; }
    .badge.fail { background: #fee2e2; color: #991b1b; }
    .issues { padding-left: 20px; font-size: 14px; }
    .issues li.error { color: #991b1b; }
    .issues li.warning { color: #92400e; }
    .ok-note { color: #166534; font-size: 14px; }
  </style>
</head>
<body>
  <h1>Отчёт по заданию: ${escapeHtml(task.title)}</h1>
  <div class="meta">
    Студент: <strong>${escapeHtml(student.name || 'Не указан')}</strong> ·
    Группа: <strong>${escapeHtml(student.group || 'Не указана')}</strong> ·
    Курс: ${escapeHtml(task.course || 'Дизайн и полиграфия')} ·
    Дата сдачи: ${escapeHtml(generatedAtIso)}
  </div>

  <div class="cards">
    <div class="card"><div class="k">Критерии</div><div class="v">${summary.passedCount} из ${summary.totalCount}</div></div>
    <div class="card"><div class="k">Формат</div><div class="v">${widthMm}×${heightMm} мм</div></div>
    <div class="card"><div class="k">DPI / Цвет</div><div class="v">${scene.dpi} DPI · ${colorMode}</div></div>
    <div class="card"><div class="k">Вылеты / Поле</div><div class="v">${bleedMm} / ${safeMm} мм · Слоёв: ${layerCount}</div></div>
  </div>

  <h2>Чек-лист задания</h2>
  <table>
    <thead>
      <tr><th>Критерий</th><th>Статус</th><th>Результат проверки</th></tr>
    </thead>
    <tbody>
      ${criteriaRows}
    </tbody>
  </table>

  <h2>Проверка к печати (Preflight)</h2>
  ${preflightList}
</body>
</html>`;
}

export async function buildTaskSubmissionZip(
  task: LocusTask,
  scene: Scene,
  student: SubmissionStudentInfo,
  manualCheckedIds: ReadonlySet<string> = new Set()
): Promise<Uint8Array> {
  const zip = new JSZip();
  const projectBytes = await buildLocusArchive(scene);
  zip.file('project.locus', projectBytes);

  const preflight = runPreflightCheck(scene);
  const summary = evaluateTask(task, scene, manualCheckedIds, preflight);
  const generatedAt = new Date().toLocaleString('ru-RU');

  try {
    const bleedMm = scene.print?.bleedMm ?? 0;
    const pdfBytes = await sceneToAiBytes(scene, {
      colorSpace: scene.print?.colorMode ?? 'rgb',
      includeBleed: bleedMm > 0,
      cropMarks: bleedMm > 0,
    });
    zip.file('print.pdf', pdfBytes);
  } catch {
    // Если шрифт или PDF-движок недоступны в окружении, архив всё равно содержит проект и отчёт
  }

  try {
    const preview = await rasterizeSceneToBytes(scene, {
      format: 'png',
      scale: 1,
      quality: 0.92,
      transparent: false,
      backgroundColor: scene.background || '#ffffff',
      scope: 'artboard',
    });
    zip.file('preview.png', preview.bytes);
  } catch {
    // В headless/Node без Canvas 2D предпросмотр может отсутствовать
  }

  const reportHtml = buildSubmissionReportHtml(
    task,
    scene,
    student,
    summary,
    preflight,
    generatedAt
  );
  zip.file('report.html', reportHtml);

  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}
