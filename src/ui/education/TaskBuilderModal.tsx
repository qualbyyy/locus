import { useEffect, useRef, useState } from 'react';
import { ClipboardPlus, ImagePlus, Play, Plus, Save, Trash2, X } from 'lucide-react';
import { bytesToDataUrl, inferImageMimeType } from '../../core/assets';
import { getActiveArtboard } from '../../core/artboards';
import { documentFileBaseName } from '../../core/documentFile';
import type { Scene } from '../../core/types';
import { pxToMm } from '../../core/units';
import { serializeLocusTask } from '../../education/taskEvaluator';
import { useTaskStore } from '../../education/taskStore';
import type {
  LocusTask,
  TaskCriterion,
  TaskReferenceImage,
} from '../../education/taskTypes';
import { pickOpenFile, saveFileBytes } from '../../platform/io';
import { Checkbox } from '../controls';

interface TaskBuilderModalProps {
  isOpen: boolean;
  currentScene: Scene;
  editingTask?: LocusTask | null;
  onClose: () => void;
  onSaveToLibrary?: (task: LocusTask) => void;
  onSaved: (target: string) => void;
  onError: (message: string) => void;
}

function createId(prefix: string): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 8)}`;
}

export function TaskBuilderModal({
  isOpen,
  currentScene,
  editingTask = null,
  onClose,
  onSaveToLibrary,
  onSaved,
  onError,
}: TaskBuilderModalProps) {
  const activeAb = getActiveArtboard(currentScene);
  const currentW = Math.round(pxToMm(activeAb.width, currentScene.dpi));
  const currentH = Math.round(pxToMm(activeAb.height, currentScene.dpi));

  const [title, setTitle] = useState('Новое практическое задание');
  const [course, setCourse] = useState('Допечатная подготовка');
  const [author, setAuthor] = useState('Преподаватель');
  const [brief, setBrief] = useState(
    'Подготовьте макет по заданным техническим требованиям, проверьте вылеты под обрез и отсутствие ошибок в «Проверке к печати».'
  );

  const [useSize, setUseSize] = useState(true);
  const [widthMm, setWidthMm] = useState(currentW || 90);
  const [heightMm, setHeightMm] = useState(currentH || 50);

  const [useDpi, setUseDpi] = useState(true);
  const [minDpi, setMinDpi] = useState(300);

  const [useBleed, setUseBleed] = useState(true);
  const [minBleedMm, setMinBleedMm] = useState(2);

  const [useSafeMargin, setUseSafeMargin] = useState(false);
  const [minSafeMarginMm, setMinSafeMarginMm] = useState(3);

  const [usePreflight, setUsePreflight] = useState(true);

  const [useMinLayers, setUseMinLayers] = useState(true);
  const [minLayersCount, setMinLayersCount] = useState(3);

  const [useTextOutlined, setUseTextOutlined] = useState(false);

  const [useMinTextSize, setUseMinTextSize] = useState(false);
  const [minFontPt, setMinFontPt] = useState(8);

  const [useColorLimit, setUseColorLimit] = useState(false);
  const [maxColors, setMaxColors] = useState(3);

  const [useCmykMode, setUseCmykMode] = useState(false);
  const [usePureBlackText, setUsePureBlackText] = useState(false);
  const [useMinImageDpi, setUseMinImageDpi] = useState(false);
  const [minImageDpi, setMinImageDpi] = useState(300);

  const [customItems, setCustomItems] = useState<string[]>([]);
  const [newCustomText, setNewCustomText] = useState('');
  const [starterMode, setStarterMode] = useState<'keep' | 'current' | 'none'>('current');
  const [referenceImage, setReferenceImage] = useState<TaskReferenceImage | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const currentSizeRef = useRef({ w: currentW, h: currentH });
  currentSizeRef.current = { w: currentW, h: currentH };

  useEffect(() => {
    if (!isOpen) return;
    const { w: initW, h: initH } = currentSizeRef.current;
    if (editingTask) {
      setTitle(editingTask.title);
      setCourse(editingTask.course ?? '');
      setAuthor(editingTask.author ?? '');
      setBrief(editingTask.brief);
      setStarterMode(editingTask.starterScene ? 'keep' : 'none');

      const sizeCrit = editingTask.criteria.find((c) => c.kind === 'artboard_size_mm');
      setUseSize(Boolean(sizeCrit));
      setWidthMm(sizeCrit?.params?.widthMm ?? (initW || 90));
      setHeightMm(sizeCrit?.params?.heightMm ?? (initH || 50));

      const dpiCrit = editingTask.criteria.find((c) => c.kind === 'min_dpi');
      setUseDpi(Boolean(dpiCrit));
      setMinDpi(dpiCrit?.params?.minDpi ?? 300);

      const bleedCrit = editingTask.criteria.find((c) => c.kind === 'bleed_required');
      setUseBleed(Boolean(bleedCrit));
      setMinBleedMm(bleedCrit?.params?.minBleedMm ?? 2);

      const safeCrit = editingTask.criteria.find((c) => c.kind === 'safe_margin');
      setUseSafeMargin(Boolean(safeCrit));
      setMinSafeMarginMm(safeCrit?.params?.minSafeMarginMm ?? 3);

      setUsePreflight(editingTask.criteria.some((c) => c.kind === 'preflight_no_errors'));

      const layersCrit = editingTask.criteria.find((c) => c.kind === 'min_layers');
      setUseMinLayers(Boolean(layersCrit));
      setMinLayersCount(layersCrit?.params?.count ?? 3);

      setUseTextOutlined(editingTask.criteria.some((c) => c.kind === 'text_outlined'));

      const minTextCrit = editingTask.criteria.find((c) => c.kind === 'min_text_size');
      setUseMinTextSize(Boolean(minTextCrit));
      setMinFontPt(minTextCrit?.params?.minFontPt ?? 8);

      const colorCrit = editingTask.criteria.find((c) => c.kind === 'swatches_limit');
      setUseColorLimit(Boolean(colorCrit));
      setMaxColors(colorCrit?.params?.maxColors ?? 3);

      setUseCmykMode(editingTask.criteria.some((c) => c.kind === 'cmyk_mode'));
      setUsePureBlackText(editingTask.criteria.some((c) => c.kind === 'pure_black_text'));

      const imgDpiCrit = editingTask.criteria.find((c) => c.kind === 'min_image_dpi');
      setUseMinImageDpi(Boolean(imgDpiCrit));
      setMinImageDpi(imgDpiCrit?.params?.minImageDpi ?? 300);

      setCustomItems(
        editingTask.criteria
          .filter((c) => c.kind === 'custom_checklist')
          .map((c) => c.title)
      );
      setNewCustomText('');
      setReferenceImage(editingTask.referenceImage ? { ...editingTask.referenceImage } : null);
    } else {
      setTitle('Новое практическое задание');
      setCourse('Допечатная подготовка');
      setAuthor('Преподаватель');
      setBrief(
        'Подготовьте макет по заданным техническим требованиям, проверьте вылеты под обрез и отсутствие ошибок в «Проверке к печати».'
      );
      setStarterMode('current');
      setUseSize(true);
      setWidthMm(initW || 90);
      setHeightMm(initH || 50);
      setUseDpi(true);
      setMinDpi(300);
      setUseBleed(true);
      setMinBleedMm(2);
      setUseSafeMargin(false);
      setMinSafeMarginMm(3);
      setUsePreflight(true);
      setUseMinLayers(true);
      setMinLayersCount(3);
      setUseTextOutlined(false);
      setUseMinTextSize(false);
      setMinFontPt(8);
      setUseColorLimit(false);
      setMaxColors(3);
      setUseCmykMode(false);
      setUsePureBlackText(false);
      setUseMinImageDpi(false);
      setMinImageDpi(300);
      setCustomItems([]);
      setNewCustomText('');
      setReferenceImage(null);
    }
  }, [isOpen, editingTask]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onCloseRef.current();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen]);

  if (!isOpen) return null;

  const buildTask = (): LocusTask => {
    const existingByKind = (kind: TaskCriterion['kind']) =>
      editingTask?.criteria.find((c) => c.kind === kind);
    const keepMeta = (
      existing: TaskCriterion | undefined
    ): Partial<Pick<TaskCriterion, 'hint' | 'actionTarget'>> => ({
      ...(existing?.hint ? { hint: existing.hint } : {}),
      ...(existing?.actionTarget ? { actionTarget: existing.actionTarget } : {}),
    });

    const criteria: TaskCriterion[] = [];
    if (useSize) {
      const prev = existingByKind('artboard_size_mm');
      const safeW = Math.max(10, widthMm || 0);
      const safeH = Math.max(10, heightMm || 0);
      criteria.push({
        id: prev?.id ?? 'crit_size',
        title: `Формат макета ${safeW}×${safeH} мм`,
        kind: 'artboard_size_mm',
        params: {
          widthMm: safeW,
          heightMm: safeH,
          toleranceMm: prev?.params?.toleranceMm ?? 1,
        },
        ...keepMeta(prev),
      });
    }
    if (useDpi) {
      const prev = existingByKind('min_dpi');
      const safeDpi = Math.max(72, minDpi || 0);
      criteria.push({
        id: prev?.id ?? 'crit_dpi',
        title: `Разрешение от ${safeDpi} DPI`,
        kind: 'min_dpi',
        params: { minDpi: safeDpi },
        ...keepMeta(prev),
      });
    }
    if (useBleed) {
      const prev = existingByKind('bleed_required');
      const safeBleed = Math.max(0.5, minBleedMm || 0);
      criteria.push({
        id: prev?.id ?? 'crit_bleed',
        title: `Вылеты под обрез от ${safeBleed} мм`,
        kind: 'bleed_required',
        params: { minBleedMm: safeBleed },
        ...keepMeta(prev),
      });
    }
    if (useSafeMargin) {
      const prev = existingByKind('safe_margin');
      const safeMargin = Math.max(1, minSafeMarginMm || 0);
      criteria.push({
        id: prev?.id ?? 'crit_safe_margin',
        title: `Охранная зона от ${safeMargin} мм`,
        kind: 'safe_margin',
        params: { minSafeMarginMm: safeMargin },
        ...keepMeta(prev),
      });
    }
    if (useMinLayers) {
      const prev = existingByKind('min_layers');
      const safeCount = Math.max(1, minLayersCount || 0);
      criteria.push({
        id: prev?.id ?? 'crit_layers',
        title: `Минимум слоёв: ${safeCount}`,
        kind: 'min_layers',
        params: { count: safeCount },
        ...keepMeta(prev),
      });
    }
    if (useColorLimit) {
      const prev = existingByKind('swatches_limit');
      const safeColors = Math.max(1, maxColors || 0);
      criteria.push({
        id: prev?.id ?? 'crit_colors',
        title: `Не более ${safeColors} цветов в макете`,
        kind: 'swatches_limit',
        params: { maxColors: safeColors },
        ...keepMeta(prev),
      });
    }
    if (useMinTextSize) {
      const prev = existingByKind('min_text_size');
      const safeFontPt = Math.max(4, minFontPt || 0);
      criteria.push({
        id: prev?.id ?? 'crit_min_text',
        title: `Читаемый кегль текста (от ${safeFontPt} pt)`,
        kind: 'min_text_size',
        params: { minFontPt: safeFontPt },
        ...keepMeta(prev),
      });
    }
    if (useTextOutlined) {
      const prev = existingByKind('text_outlined');
      criteria.push({
        id: prev?.id ?? 'crit_outlined',
        title: 'Весь текст переведён в кривые',
        kind: 'text_outlined',
        ...keepMeta(prev),
      });
    }
    if (useCmykMode) {
      const prev = existingByKind('cmyk_mode');
      criteria.push({
        id: prev?.id ?? 'crit_cmyk',
        title: 'Цветовой режим CMYK',
        kind: 'cmyk_mode',
        ...keepMeta(prev),
      });
    }
    if (usePureBlackText) {
      const prev = existingByKind('pure_black_text');
      criteria.push({
        id: prev?.id ?? 'crit_pure_black',
        title: 'Чёрный текст строго 100% Black (K=100%)',
        kind: 'pure_black_text',
        ...keepMeta(prev),
      });
    }
    if (useMinImageDpi) {
      const prev = existingByKind('min_image_dpi');
      const safeImgDpi = Math.max(72, minImageDpi || 0);
      criteria.push({
        id: prev?.id ?? 'crit_img_dpi',
        title: `Качество растровых фото от ${safeImgDpi} DPI`,
        kind: 'min_image_dpi',
        params: { minImageDpi: safeImgDpi },
        ...keepMeta(prev),
      });
    }
    if (usePreflight) {
      const prev = existingByKind('preflight_no_errors');
      criteria.push({
        id: prev?.id ?? 'crit_preflight',
        title: 'Проверка к печати без ошибок',
        kind: 'preflight_no_errors',
        ...keepMeta(prev),
      });
    }
    const prevCustom =
      editingTask?.criteria.filter((c) => c.kind === 'custom_checklist') ?? [];
    customItems.forEach((label, idx) => {
      const trimmed = label.trim();
      if (!trimmed) return;
      const prev = prevCustom[idx];
      criteria.push({
        id: prev?.id ?? `crit_custom_${idx + 1}`,
        title: trimmed,
        kind: 'custom_checklist',
        ...keepMeta(prev),
      });
    });

    const starterScene =
      starterMode === 'keep' && editingTask?.starterScene
        ? structuredClone(editingTask.starterScene)
        : starterMode === 'current'
          ? structuredClone(currentScene)
          : undefined;

    return {
      version: 1,
      id: editingTask?.id ?? createId('task'),
      title: title.trim() || 'Практическое задание',
      course: course.trim() || undefined,
      author: author.trim() || undefined,
      brief: brief.trim() || 'Выполните макет согласно критериям.',
      ...(starterScene ? { starterScene } : {}),
      ...(referenceImage ? { referenceImage } : {}),
      criteria,
    };
  };

  const handleSaveToLibrary = () => {
    const task = buildTask();
    if (task.criteria.length === 0) {
      onError('Добавьте хотя бы один критерий проверки');
      return;
    }
    onSaveToLibrary?.(task);
    onClose();
  };

  const handleSaveTaskFile = async () => {
    const task = buildTask();
    if (task.criteria.length === 0) {
      onError('Добавьте хотя бы один критерий проверки');
      return;
    }
    setIsSaving(true);
    try {
      const bytes = await serializeLocusTask(task);
      const target = await saveFileBytes(bytes, {
        defaultName: `${documentFileBaseName(task.title)}.locus-task`,
        filters: [{ name: 'Задание Locus', extensions: ['locus-task'] }],
      });
      if (target !== null) {
        onSaved(target);
        onClose();
      }
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Не удалось сохранить .locus-task');
    } finally {
      setIsSaving(false);
    }
  };

  const handleTestNow = () => {
    const task = buildTask();
    if (task.criteria.length === 0) {
      onError('Добавьте хотя бы один критерий проверки');
      return;
    }
    useTaskStore.getState().openTask(task);
    onClose();
  };

  const addCustomItem = () => {
    const trimmed = newCustomText.trim();
    if (!trimmed) return;
    setCustomItems((prev) => [...prev, trimmed]);
    setNewCustomText('');
  };

  return (
    <div
      className="animate-fade-in fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Конструктор задания (.locus-task)"
        className="animate-modal-in flex h-[min(600px,88vh)] w-full max-w-[600px] flex-col overflow-hidden rounded-2xl border border-ui-border-soft bg-paper-panel text-paper-ink ui-surface-shadow"
      >
        <div className="flex items-center justify-between border-b border-ui-border-soft px-4 py-3">
          <div className="flex items-center gap-2">
            <ClipboardPlus className="h-4 w-4 text-paper-accent" strokeWidth={1.75} />
            <h2 className="text-[14px] font-semibold">
              {editingTask ? 'Редактировать задание' : 'Создать учебное задание (.locus-task)'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-7 w-7 items-center justify-center rounded-lg text-paper-muted hover:bg-paper-hover hover:text-paper-ink"
          >
            <X className="h-4 w-4" strokeWidth={1.75} />
          </button>
        </div>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-3.5 text-[12px]">
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <label className="space-y-1 sm:col-span-2">
              <span className="text-[11px] font-medium text-paper-muted">Название задания</span>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="h-8 w-full rounded-lg border border-paper-border bg-paper-bg px-2.5 text-[12px] outline-none focus:border-paper-accent"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[11px] font-medium text-paper-muted">Предмет / курс</span>
              <input
                type="text"
                value={course}
                onChange={(e) => setCourse(e.target.value)}
                className="h-8 w-full rounded-lg border border-paper-border bg-paper-bg px-2.5 text-[12px] outline-none focus:border-paper-accent"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[11px] font-medium text-paper-muted">Автор</span>
              <input
                type="text"
                value={author}
                onChange={(e) => setAuthor(e.target.value)}
                className="h-8 w-full rounded-lg border border-paper-border bg-paper-bg px-2.5 text-[12px] outline-none focus:border-paper-accent"
              />
            </label>
            <label className="space-y-1 sm:col-span-2">
              <span className="text-[11px] font-medium text-paper-muted">Описание / бриф для студента</span>
              <textarea
                rows={3}
                value={brief}
                onChange={(e) => setBrief(e.target.value)}
                className="w-full rounded-lg border border-paper-border bg-paper-bg px-2.5 py-2 text-[12px] outline-none focus:border-paper-accent"
              />
            </label>
          </div>

          <div className="rounded-lg border border-paper-border bg-paper-bg p-2.5">
            {editingTask?.starterScene ? (
              <div className="space-y-1.5">
                <div className="text-[11px] font-medium text-paper-muted">
                  Стартовая заготовка для студента
                </div>
                <div className="ui-seg-track grid grid-cols-3 gap-1 rounded-lg p-0.5">
                  {(
                    [
                      { id: 'keep', label: 'Оставить' },
                      { id: 'current', label: 'С холста' },
                      { id: 'none', label: 'Убрать' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setStarterMode(opt.id)}
                      className={`flex min-h-6 items-center justify-center rounded-md px-1.5 text-[11px] font-medium transition-colors ${
                        starterMode === opt.id
                          ? 'ui-seg-active'
                          : 'text-paper-muted hover:text-paper-ink'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <Checkbox
                checked={starterMode === 'current'}
                onChange={(checked) => setStarterMode(checked ? 'current' : 'none')}
                label="Вложить текущий открытый макет как стартовую заготовку для студента"
              />
            )}
          </div>

          <div className="space-y-2">
            <div className="text-[11px] font-medium text-paper-muted">
              Автоматические критерии проверки
            </div>

            <div className="space-y-2 rounded-lg border border-paper-border bg-paper-bg p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Checkbox
                  checked={useSize}
                  onChange={setUseSize}
                  label="Точный формат листа (мм)"
                />
                {useSize && (
                  <div className="flex items-center gap-1.5">
                    <input
                      type="number"
                      min={10}
                      max={2000}
                      value={widthMm}
                      onChange={(e) => setWidthMm(Number(e.target.value))}
                      className="h-7 w-16 rounded-lg border border-paper-border bg-paper-panel px-2 text-[12px] outline-none focus:border-paper-accent"
                    />
                    <span className="text-paper-muted">×</span>
                    <input
                      type="number"
                      min={10}
                      max={2000}
                      value={heightMm}
                      onChange={(e) => setHeightMm(Number(e.target.value))}
                      className="h-7 w-16 rounded-lg border border-paper-border bg-paper-panel px-2 text-[12px] outline-none focus:border-paper-accent"
                    />
                    <span className="text-[11px] text-paper-muted">мм</span>
                  </div>
                )}
              </div>

              <div className="flex items-center justify-between gap-2">
                <Checkbox
                  checked={useDpi}
                  onChange={setUseDpi}
                  label="Минимальное разрешение (DPI)"
                />
                {useDpi && (
                  <input
                    type="number"
                    min={72}
                    max={600}
                    value={minDpi}
                    onChange={(e) => setMinDpi(Number(e.target.value))}
                    className="h-7 w-20 rounded-lg border border-paper-border bg-paper-panel px-2 text-[12px] outline-none focus:border-paper-accent"
                  />
                )}
              </div>

              <div className="flex items-center justify-between gap-2">
                <Checkbox
                  checked={useBleed}
                  onChange={setUseBleed}
                  label="Вылеты под обрез (мм, от)"
                />
                {useBleed && (
                  <input
                    type="number"
                    min={0.5}
                    max={20}
                    step={0.5}
                    value={minBleedMm}
                    onChange={(e) => setMinBleedMm(Number(e.target.value))}
                    className="h-7 w-20 rounded-lg border border-paper-border bg-paper-panel px-2 text-[12px] outline-none focus:border-paper-accent"
                  />
                )}
              </div>

              <div className="flex items-center justify-between gap-2">
                <Checkbox
                  checked={useSafeMargin}
                  onChange={setUseSafeMargin}
                  label="Охранная зона (мм, от)"
                />
                {useSafeMargin && (
                  <input
                    type="number"
                    min={1}
                    max={30}
                    step={0.5}
                    value={minSafeMarginMm}
                    onChange={(e) => setMinSafeMarginMm(Number(e.target.value))}
                    className="h-7 w-20 rounded-lg border border-paper-border bg-paper-panel px-2 text-[12px] outline-none focus:border-paper-accent"
                  />
                )}
              </div>

              <div className="flex items-center justify-between gap-2">
                <Checkbox
                  checked={useMinTextSize}
                  onChange={setUseMinTextSize}
                  label="Минимальный размер текста (pt)"
                />
                {useMinTextSize && (
                  <input
                    type="number"
                    min={4}
                    max={72}
                    step={1}
                    value={minFontPt}
                    onChange={(e) => setMinFontPt(Number(e.target.value))}
                    className="h-7 w-20 rounded-lg border border-paper-border bg-paper-panel px-2 text-[12px] outline-none focus:border-paper-accent"
                  />
                )}
              </div>

              <div className="flex items-center justify-between gap-2">
                <Checkbox
                  checked={useMinLayers}
                  onChange={setUseMinLayers}
                  label="Минимум слоёв в макете"
                />
                {useMinLayers && (
                  <input
                    type="number"
                    min={1}
                    max={50}
                    value={minLayersCount}
                    onChange={(e) => setMinLayersCount(Number(e.target.value))}
                    className="h-7 w-20 rounded-lg border border-paper-border bg-paper-panel px-2 text-[12px] outline-none focus:border-paper-accent"
                  />
                )}
              </div>

              <div className="flex items-center justify-between gap-2">
                <Checkbox
                  checked={useColorLimit}
                  onChange={setUseColorLimit}
                  label="Ограничение на количество цветов"
                />
                {useColorLimit && (
                  <input
                    type="number"
                    min={1}
                    max={24}
                    value={maxColors}
                    onChange={(e) => setMaxColors(Number(e.target.value))}
                    className="h-7 w-20 rounded-lg border border-paper-border bg-paper-panel px-2 text-[12px] outline-none focus:border-paper-accent"
                  />
                )}
              </div>

              <Checkbox
                checked={useTextOutlined}
                onChange={setUseTextOutlined}
                label="Весь текст переведён в кривые"
              />

              <Checkbox
                checked={useCmykMode}
                onChange={setUseCmykMode}
                label="Цветовой режим документа CMYK"
              />

              <Checkbox
                checked={usePureBlackText}
                onChange={setUsePureBlackText}
                label="Чёрный текст без примесей (K=100%)"
              />

              <div className="flex items-center justify-between gap-2">
                <Checkbox
                  checked={useMinImageDpi}
                  onChange={setUseMinImageDpi}
                  label="Минимальный DPI растровых фото"
                />
                {useMinImageDpi && (
                  <input
                    type="number"
                    min={72}
                    max={600}
                    value={minImageDpi}
                    onChange={(e) => setMinImageDpi(Number(e.target.value))}
                    className="h-7 w-20 rounded-lg border border-paper-border bg-paper-panel px-2 text-[12px] outline-none focus:border-paper-accent"
                  />
                )}
              </div>

              <Checkbox
                checked={usePreflight}
                onChange={setUsePreflight}
                label="Нет ошибок в «Проверке к печати» (Preflight)"
              />
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-paper-border bg-paper-bg px-2.5 py-2">
              <div className="min-w-0">
                <div className="text-[11px] font-medium text-paper-ink">
                  Эталон-калька (необязательно)
                </div>
                <div className="truncate text-[10.5px] text-paper-muted">
                  {referenceImage
                    ? referenceImage.name || 'Эталон прикреплён'
                    : 'Автоматически откроется в Практикуме студента'}
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                {referenceImage && (
                  <button
                    type="button"
                    onClick={() => setReferenceImage(null)}
                    className="flex h-7 items-center gap-1 rounded-lg border border-paper-border bg-paper-panel px-2 text-[11px] text-paper-muted hover:text-paper-ink"
                  >
                    <Trash2 className="h-3 w-3" strokeWidth={1.75} />
                    Убрать
                  </button>
                )}
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      const picked = await pickOpenFile({
                        title: 'Выберите эталон-кальку',
                        filters: [{ name: 'Изображения', extensions: ['png', 'jpg', 'jpeg', 'webp'] }],
                      });
                      if (!picked) return;
                      if (picked.bytes.byteLength > 2 * 1024 * 1024) {
                        onError('Файл эталона слишком большой (максимум 2 МБ)');
                        return;
                      }
                      const mime = inferImageMimeType(picked.name, picked.bytes);
                      setReferenceImage({
                        dataUrl: bytesToDataUrl(picked.bytes, mime),
                        name: picked.name,
                        opacity: 0.35,
                        placement: 'under',
                      });
                    } catch (err) {
                      onError(err instanceof Error ? err.message : 'Не удалось загрузить эталон');
                    }
                  }}
                  className="flex h-7 items-center gap-1 rounded-lg border border-paper-border bg-paper-panel px-2.5 text-[11px] font-medium text-paper-ink hover:border-paper-accent"
                >
                  <ImagePlus className="h-3.5 w-3.5 text-paper-muted" strokeWidth={1.75} />
                  {referenceImage ? 'Заменить' : 'Прикрепить'}
                </button>
              </div>
            </div>

            <div className="text-[11px] font-medium text-paper-muted">
              Дополнительные пункты самопроверки (галочка вручную)
            </div>
            <div className="flex gap-1.5">
              <input
                type="text"
                value={newCustomText}
                onChange={(e) => setNewCustomText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    addCustomItem();
                  }
                }}
                placeholder="Например: Проверена иерархия заголовков"
                className="h-7 flex-1 rounded-lg border border-paper-border bg-paper-bg px-2 text-[12px] outline-none focus:border-paper-accent"
              />
              <button
                type="button"
                onClick={addCustomItem}
                className="flex h-7 items-center gap-1 rounded-lg border border-paper-border bg-paper-bg px-2.5 text-[12px] hover:border-paper-accent"
              >
                <Plus className="h-3.5 w-3.5" strokeWidth={1.75} />
                Добавить
              </button>
            </div>
            {customItems.length > 0 && (
              <ul className="space-y-1">
                {customItems.map((item, idx) => (
                  <li
                    key={`${idx}_${item}`}
                    className="flex items-center justify-between rounded-lg border border-paper-border bg-paper-bg px-2.5 py-1"
                  >
                    <span className="truncate">{item}</span>
                    <button
                      type="button"
                      onClick={() =>
                        setCustomItems((prev) => prev.filter((_, i) => i !== idx))
                      }
                      className="text-paper-muted hover:text-red-500"
                    >
                      <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-ui-border-soft px-4 py-3">
          <button
            type="button"
            onClick={handleTestNow}
            className="flex h-8 items-center gap-1.5 rounded-lg border border-ui-border-soft bg-ui-control px-3 text-[12px] font-medium hover:border-paper-accent"
          >
            <Play className="h-3.5 w-3.5 text-paper-accent" strokeWidth={1.75} />
            Открыть в панели
          </button>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="h-8 rounded-lg border border-ui-border-soft bg-ui-control px-3 text-[12px] hover:bg-paper-hover"
            >
              Отмена
            </button>
            {onSaveToLibrary && (
              <button
                type="button"
                onClick={handleSaveToLibrary}
                className="flex h-8 items-center gap-1.5 rounded-lg border border-paper-accent/50 bg-paper-accent/15 px-3 text-[12px] font-medium text-paper-ink hover:bg-paper-accent/25"
              >
                <Save className="h-3.5 w-3.5 text-paper-accent" strokeWidth={1.75} />
                В библиотеку
              </button>
            )}
            <button
              type="button"
              disabled={isSaving}
              onClick={() => void handleSaveTaskFile()}
              className="flex h-8 items-center gap-1.5 rounded-lg ui-cta px-3.5 text-[12px] font-medium  hover:opacity-90 disabled:opacity-50"
            >
              <Save className="h-3.5 w-3.5" strokeWidth={1.75} />
              {isSaving ? 'Сохранение…' : 'Сохранить .locus-task'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
