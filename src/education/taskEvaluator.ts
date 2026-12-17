import JSZip from 'jszip';
import { getActiveArtboard, getSceneArtboards } from '../core/artboards';
import { normalizeHexColor, hexToCmyk, isRichBlack } from '../core/colorCmyk';
import { flattenLayers, getLayerWorldMatrix } from '../core/layerTree';
import { decomposeMatrix } from '../core/math';
import { isGradientPaint } from '../core/paint';
import {
  computeImageEffectiveDpi,
  runPreflightCheck,
  type AssetDimensionsMap,
  type PreflightReport,
} from '../core/preflight';
import { getEffectiveWorkTelemetry } from '../core/store';
import type { Paint, Scene } from '../core/types';
import { pxToMm } from '../core/units';
import {
  buildLocusArchive,
  isValidScene,
  packSceneResourcesToZip,
  restoreZipResources,
} from '../export/projectFile';
import type {
  CriterionEvalResult,
  CriterionGuidance,
  LocusTask,
  SubmissionMetadata,
  SubmissionStudentInfo,
  SubmissionTechStats,
  TaskCriterion,
  TaskCriterionActionTarget,
  TaskCriterionKind,
  TaskEvalSummary,
} from './taskTypes';

export const LOCUS_TASK_ENTRY = 'task.json';
const MAX_TASK_ZIP_ENTRIES = 100;
const MAX_TASK_JSON_BYTES = 4 * 1024 * 1024;
const MAX_TASK_REF_DATA_URL_CHARS = 3 * 1024 * 1024;

export const ALL_CRITERION_KINDS: TaskCriterionKind[] = [
  'artboard_size_mm',
  'min_dpi',
  'bleed_required',
  'safe_margin',
  'preflight_no_errors',
  'min_layers',
  'text_outlined',
  'min_text_size',
  'swatches_limit',
  'cmyk_mode',
  'pure_black_text',
  'min_image_dpi',
  'custom_checklist',
];

const VALID_CRITERION_KINDS = new Set<TaskCriterionKind>(ALL_CRITERION_KINDS);

const DEFAULT_CRITERION_HINTS: Record<TaskCriterionKind, string> = {
  artboard_size_mm:
    'Снимите выделение со всех слоёв и задайте ширину и высоту листа в миллиметрах в блоке «Артборд».',
  min_dpi:
    'В параметрах листа выберите нужное разрешение (например, 300 DPI для печати).',
  bleed_required:
    'Включите секцию «Полиграфия (CMYK)» в параметрах листа и укажите вылеты под обрез (обычно 2–3 мм).',
  safe_margin:
    'Задайте охранную зону в секции «Полиграфия (CMYK)» и сдвиньте важный текст внутрь от краёв обрезки.',
  preflight_no_errors:
    'Откройте «Проверку к печати», посмотрите список ошибок и исправьте контраст, DPI или выход за поля.',
  min_layers:
    'Добавьте недостающие элементы дизайна (фон, текст, графику) на холст и проверьте список слоёв.',
  text_outlined:
    'Выделите каждый текстовый слой и нажмите «Перевести текст в фигуры» в Инспекторе.',
  min_text_size:
    'Выделите мелкий текст и увеличьте размер шрифта в Инспекторе (для печати рекомендуется от 8 pt).',
  swatches_limit:
    'Сократите палитру макета: объедините близкие оттенки заливки и обводки в один цвет.',
  cmyk_mode:
    'Снимите выделение со всех слоёв и включите цветовой режим CMYK в секции «Полиграфия (CMYK)» Инспектора.',
  pure_black_text:
    'Откройте «Проверку к печати» (Preflight) и переведите чёрный текст в чистый чёрный 100% Black (0/0/0/100).',
  min_image_dpi:
    'Уменьшите размер растровых картинок на листе или замените исходник на файл с более высоким разрешением.',
  custom_checklist:
    'Проверьте макет визуально и отметьте этот пункт вручную, когда будете уверены в результате.',
};

const DEFAULT_CRITERION_TARGETS: Record<TaskCriterionKind, TaskCriterionActionTarget> = {
  artboard_size_mm: 'doc_setup',
  min_dpi: 'doc_setup',
  bleed_required: 'doc_setup',
  safe_margin: 'doc_setup',
  preflight_no_errors: 'preflight',
  min_layers: 'layers',
  text_outlined: 'inspector',
  min_text_size: 'inspector',
  swatches_limit: 'inspector',
  cmyk_mode: 'doc_setup',
  pure_black_text: 'preflight',
  min_image_dpi: 'preflight',
  custom_checklist: 'layers',
};

const ACTION_TARGET_LABELS: Record<TaskCriterionActionTarget, string> = {
  doc_setup: 'Открыть параметры листа',
  preflight: 'Открыть проверку к печати',
  inspector: 'Открыть инспектор',
  layers: 'Открыть слои',
};

export function getCriterionGuidance(criterion: TaskCriterion): CriterionGuidance {
  const actionTarget = criterion.actionTarget ?? DEFAULT_CRITERION_TARGETS[criterion.kind];
  return {
    hint: criterion.hint?.trim() || DEFAULT_CRITERION_HINTS[criterion.kind],
    actionTarget,
    actionLabel: ACTION_TARGET_LABELS[actionTarget],
  };
}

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

function collectVisibleEvaluatorLayers(layers: Scene['layers'], out: Scene['layers'] = []): Scene['layers'] {
  for (const layer of layers) {
    if (!layer.visible) continue;
    out.push(layer);
    if (layer.type === 'group' || layer.type === 'frame' || layer.type === 'instance') {
      collectVisibleEvaluatorLayers(layer.children, out);
    }
  }
  return out;
}

export function countDistinctSceneColors(scene: Scene): number {
  const colors = new Set<string>();
  for (const layer of collectVisibleEvaluatorLayers(scene.layers)) {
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
  preflight?: PreflightReport,
  assetDims?: AssetDimensionsMap
): CriterionEvalResult {
  const params = criterion.params ?? {};

  switch (criterion.kind) {
    case 'artboard_size_mm': {
      const targetW = params.widthMm ?? 90;
      const targetH = params.heightMm ?? 50;
      const tolerance = params.toleranceMm ?? 1;
      const artboards = getSceneArtboards(scene);
      const failing = artboards.find((ab) => {
        const w = pxToMm(ab.width, scene.dpi);
        const h = pxToMm(ab.height, scene.dpi);
        return Math.abs(w - targetW) > tolerance || Math.abs(h - targetH) > tolerance;
      });
      const refAb = failing ?? artboards[0];
      const actualW = pxToMm(refAb.width, scene.dpi);
      const actualH = pxToMm(refAb.height, scene.dpi);
      const passed = !failing;
      return {
        criterion,
        passed,
        detail: passed
          ? `Размер: ${actualW.toFixed(1)}×${actualH.toFixed(1)} мм (нужно ${targetW}×${targetH} мм ±${tolerance} мм)`
          : `${artboards.length > 1 ? `${refAb.name}: ` : ''}Размер ${actualW.toFixed(1)}×${actualH.toFixed(1)} мм (нужно ${targetW}×${targetH} мм ±${tolerance} мм)`,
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

    case 'safe_margin': {
      const minSafeMarginMm = params.minSafeMarginMm ?? 3;
      const safeMarginMm = scene.print?.safeMarginMm ?? 0;
      if (safeMarginMm < minSafeMarginMm) {
        return {
          criterion,
          passed: false,
          detail: `Охранная зона: ${safeMarginMm} мм (нужно от ${minSafeMarginMm} мм)`,
        };
      }
      const report = preflight ?? runPreflightCheck(scene);
      const safeIssues = report.issues.filter((i) => i.category === 'safe_margin');
      if (safeIssues.length > 0) {
        return {
          criterion,
          passed: false,
          detail: `Слоёв ближе ${safeMarginMm} мм к краю: ${safeIssues.length}`,
        };
      }
      return {
        criterion,
        passed: true,
        detail: `Охранная зона ${safeMarginMm} мм соблюдена`,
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
      const layerCount = collectVisibleEvaluatorLayers(scene.layers).filter(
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
      const textCount = collectVisibleEvaluatorLayers(scene.layers).filter(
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

    case 'min_text_size': {
      const minFontPt = params.minFontPt ?? 8;
      const textLayers = collectVisibleEvaluatorLayers(scene.layers).filter(
        (layer) => layer.type === 'text'
      );
      if (textLayers.length === 0) {
        return {
          criterion,
          passed: true,
          detail: `Текстовых слоёв нет (минимум ${minFontPt} pt)`,
        };
      }
      let minFoundPt = Infinity;
      let tooSmallCount = 0;
      for (const layer of textLayers) {
        if (layer.type !== 'text') continue;
        const worldDecomp = decomposeMatrix(getLayerWorldMatrix(scene.layers, layer.id));
        const effectivePx = layer.fontSize * Math.max(0.05, Math.abs(worldDecomp.scaleY));
        const pt = (effectivePx * 72) / scene.dpi;
        if (pt < minFoundPt) minFoundPt = pt;
        if (pt < minFontPt - 0.05) tooSmallCount += 1;
      }
      const passed = tooSmallCount === 0;
      return {
        criterion,
        passed,
        detail: passed
          ? `Минимальный кегль: ${minFoundPt.toFixed(1)} pt (нужно от ${minFontPt} pt)`
          : `Мелкий текст (${tooSmallCount}): минимум ${minFoundPt.toFixed(1)} pt (нужно от ${minFontPt} pt)`,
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

    case 'cmyk_mode': {
      const colorMode = scene.print?.colorMode ?? 'rgb';
      const passed = colorMode === 'cmyk';
      return {
        criterion,
        passed,
        detail: passed
          ? 'Цветовой режим: CMYK'
          : 'Сейчас RGB — переключите документ в CMYK',
      };
    }

    case 'pure_black_text': {
      const textLayers = collectVisibleEvaluatorLayers(scene.layers).filter(
        (layer) => layer.type === 'text'
      );
      if (textLayers.length === 0) {
        return {
          criterion,
          passed: true,
          detail: 'Текстовых слоёв нет (K=100% соблюдён)',
        };
      }
      const richBlackNames: string[] = [];
      for (const layer of textLayers) {
        if (layer.type !== 'text' || typeof layer.fill !== 'string') continue;
        const cmyk = hexToCmyk(layer.fill);
        if (isRichBlack(cmyk)) {
          richBlackNames.push(layer.name);
        }
      }
      const passed = richBlackNames.length === 0;
      return {
        criterion,
        passed,
        detail: passed
          ? 'Чёрный текст задан в чистом K=100%'
          : `Составной чёрный вместо K=100%: ${richBlackNames.slice(0, 2).join(', ')}${richBlackNames.length > 2 ? ` (+${richBlackNames.length - 2})` : ''}`,
      };
    }

    case 'min_image_dpi': {
      const targetDpi = params.minImageDpi ?? 250;
      const imageLayers = collectVisibleEvaluatorLayers(scene.layers).filter(
        (layer) => layer.type === 'image'
      );
      let minFound = Infinity;
      let lowCount = 0;
      for (const layer of imageLayers) {
        if (layer.type !== 'image') continue;
        const effDpi = computeImageEffectiveDpi(layer, scene, assetDims);
        if (effDpi === null) continue;
        if (effDpi < minFound) minFound = effDpi;
        if (effDpi < targetDpi - 0.5) lowCount += 1;
      }
      if (minFound === Infinity) {
        return {
          criterion,
          passed: true,
          detail: `Растровых изображений ниже ${targetDpi} DPI нет`,
        };
      }
      const passed = lowCount === 0;
      return {
        criterion,
        passed,
        detail: passed
          ? `Все фото от ${Math.round(minFound)} DPI (нужно от ${targetDpi} DPI)`
          : `Низкий DPI у фото (${lowCount}): минимум ${Math.round(minFound)} DPI (нужно от ${targetDpi} DPI)`,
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
  preflightOverride?: PreflightReport,
  assetDims?: AssetDimensionsMap
): TaskEvalSummary {
  const needsPreflight = task.criteria.some(
    (c) => c.kind === 'preflight_no_errors' || c.kind === 'safe_margin'
  );
  const preflight = needsPreflight
    ? (preflightOverride ?? runPreflightCheck(scene, undefined, assetDims))
    : undefined;
  const results = task.criteria.map((criterion) =>
    evaluateCriterion(criterion, scene, manualCheckedIds, preflight, assetDims)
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

  if (obj.referenceImage !== undefined) {
    const ref = obj.referenceImage as Partial<{
      dataUrl: unknown;
      name: unknown;
      opacity: unknown;
      placement: unknown;
    }>;
    if (
      !ref ||
      typeof ref !== 'object' ||
      typeof ref.dataUrl !== 'string' ||
      !ref.dataUrl.startsWith('data:image/') ||
      ref.dataUrl.length > MAX_TASK_REF_DATA_URL_CHARS
    ) {
      throw new Error('Эталон-референс внутри .locus-task повреждён или слишком большой');
    }
    if (
      ref.opacity !== undefined &&
      (typeof ref.opacity !== 'number' ||
        !Number.isFinite(ref.opacity) ||
        ref.opacity <= 0 ||
        ref.opacity > 1)
    ) {
      throw new Error('Некорректная прозрачность эталона внутри .locus-task');
    }
    if (ref.placement !== undefined && ref.placement !== 'under' && ref.placement !== 'over') {
      throw new Error('Некорректное положение эталона внутри .locus-task');
    }
  }

  return obj as LocusTask;
}

export async function serializeLocusTask(task: LocusTask): Promise<Uint8Array> {
  const valid = validateLocusTaskObject(task);
  const zip = new JSZip();
  zip.file(LOCUS_TASK_ENTRY, JSON.stringify(valid, null, 2));
  if (valid.starterScene) {
    await packSceneResourcesToZip(zip, valid.starterScene);
  }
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
  const declaredTaskSize = (entry as { _data?: { uncompressedSize?: number } })._data
    ?.uncompressedSize;
  if (
    typeof declaredTaskSize === 'number' &&
    declaredTaskSize > MAX_TASK_JSON_BYTES
  ) {
    throw new Error('Файл task.json в задании слишком большой');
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
  const validated = validateLocusTaskObject(parsed);
  await restoreZipResources(zip);
  return validated;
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

export function collectSubmissionTechStats(scene: Scene): SubmissionTechStats {
  const activeAb = getActiveArtboard(scene);
  const artboards = getSceneArtboards(scene);
  const flat = flattenLayers(scene.layers);
  const textLayers = flat.filter((l) => l.type === 'text');
  const imageLayers = flat.filter((l) => l.type === 'image');
  const fonts = Array.from(
    new Set(
      textLayers
        .map((l) => (l.type === 'text' ? l.fontFamily.trim() : ''))
        .filter(Boolean)
    )
  );
  return {
    widthPx: activeAb.width,
    heightPx: activeAb.height,
    widthMm: Number(pxToMm(activeAb.width, scene.dpi).toFixed(1)),
    heightMm: Number(pxToMm(activeAb.height, scene.dpi).toFixed(1)),
    dpi: scene.dpi,
    colorMode: scene.print?.colorMode ?? 'rgb',
    bleedMm: scene.print?.bleedMm ?? 0,
    safeMarginMm: scene.print?.safeMarginMm ?? 0,
    layerCount: flat.length,
    textLayerCount: textLayers.length,
    imageLayerCount: imageLayers.length,
    fonts,
    artboardCount: artboards.length,
  };
}

export async function buildTaskSubmissionLocus(
  task: LocusTask,
  scene: Scene,
  student: SubmissionStudentInfo,
  manualCheckedIds: ReadonlySet<string> = new Set()
): Promise<Uint8Array> {
  const telemetry = getEffectiveWorkTelemetry(scene);
  const submission: SubmissionMetadata = {
    version: 1,
    studentName: student.name.trim(),
    studentGroup: student.group.trim() || 'Без группы',
    workTitle: task.title,
    submittedAt: new Date().toISOString(),
    task,
    manualCheckedIds: Array.from(manualCheckedIds),
    techStats: collectSubmissionTechStats(scene),
    telemetry,
  };
  return buildLocusArchive({ ...scene, telemetry }, submission);
}

export async function buildStandaloneSubmissionLocus(
  scene: Scene,
  student: SubmissionStudentInfo,
  workTitle?: string
): Promise<Uint8Array> {
  const telemetry = getEffectiveWorkTelemetry(scene);
  const submission: SubmissionMetadata = {
    version: 1,
    studentName: student.name.trim(),
    studentGroup: student.group.trim() || 'Без группы',
    workTitle: workTitle?.trim() || scene.name || 'Работа',
    submittedAt: new Date().toISOString(),
    techStats: collectSubmissionTechStats(scene),
    telemetry,
  };
  return buildLocusArchive({ ...scene, telemetry }, submission);
}
