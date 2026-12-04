import { useEffect, useState } from 'react';
import { ClipboardPlus, Play, Plus, Save, Trash2, X } from 'lucide-react';
import { getActiveArtboard } from '../../core/artboards';
import { documentFileBaseName } from '../../core/documentFile';
import type { Scene } from '../../core/types';
import { pxToMm } from '../../core/units';
import { serializeLocusTask } from '../../education/taskEvaluator';
import { useTaskStore } from '../../education/taskStore';
import type { LocusTask, TaskCriterion } from '../../education/taskTypes';
import { saveFileBytes } from '../../platform/io';
import { Checkbox } from '../controls';

interface TaskBuilderModalProps {
  isOpen: boolean;
  currentScene: Scene;
  onClose: () => void;
  onSaved: (target: string) => void;
  onError: (message: string) => void;
}

function createId(prefix: string): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 8)}`;
}

export function TaskBuilderModal({
  isOpen,
  currentScene,
  onClose,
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
  const [includeStarterScene, setIncludeStarterScene] = useState(true);

  const [useSize, setUseSize] = useState(true);
  const [widthMm, setWidthMm] = useState(currentW || 90);
  const [heightMm, setHeightMm] = useState(currentH || 50);

  const [useDpi, setUseDpi] = useState(true);
  const [minDpi, setMinDpi] = useState(300);

  const [useBleed, setUseBleed] = useState(true);
  const [minBleedMm, setMinBleedMm] = useState(2);

  const [usePreflight, setUsePreflight] = useState(true);

  const [useMinLayers, setUseMinLayers] = useState(true);
  const [minLayersCount, setMinLayersCount] = useState(3);

  const [useTextOutlined, setUseTextOutlined] = useState(false);

  const [useColorLimit, setUseColorLimit] = useState(false);
  const [maxColors, setMaxColors] = useState(3);

  const [customItems, setCustomItems] = useState<string[]>([]);
  const [newCustomText, setNewCustomText] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const buildTask = (): LocusTask => {
    const criteria: TaskCriterion[] = [];
    if (useSize) {
      criteria.push({
        id: 'crit_size',
        title: `Формат макета ${widthMm}×${heightMm} мм`,
        kind: 'artboard_size_mm',
        params: { widthMm: Math.max(10, widthMm), heightMm: Math.max(10, heightMm), toleranceMm: 1 },
      });
    }
    if (useDpi) {
      criteria.push({
        id: 'crit_dpi',
        title: `Разрешение от ${minDpi} DPI`,
        kind: 'min_dpi',
        params: { minDpi: Math.max(72, minDpi) },
      });
    }
    if (useBleed) {
      criteria.push({
        id: 'crit_bleed',
        title: `Вылеты под обрез от ${minBleedMm} мм`,
        kind: 'bleed_required',
        params: { minBleedMm: Math.max(0.5, minBleedMm) },
      });
    }
    if (useMinLayers) {
      criteria.push({
        id: 'crit_layers',
        title: `Минимум слоёв: ${minLayersCount}`,
        kind: 'min_layers',
        params: { count: Math.max(1, minLayersCount) },
      });
    }
    if (useColorLimit) {
      criteria.push({
        id: 'crit_colors',
        title: `Не более ${maxColors} цветов в макете`,
        kind: 'swatches_limit',
        params: { maxColors: Math.max(1, maxColors) },
      });
    }
    if (useTextOutlined) {
      criteria.push({
        id: 'crit_outlined',
        title: 'Весь текст переведён в кривые',
        kind: 'text_outlined',
      });
    }
    if (usePreflight) {
      criteria.push({
        id: 'crit_preflight',
        title: 'Проверка к печати без ошибок',
        kind: 'preflight_no_errors',
      });
    }
    customItems.forEach((label, idx) => {
      const trimmed = label.trim();
      if (!trimmed) return;
      criteria.push({
        id: `crit_custom_${idx + 1}`,
        title: trimmed,
        kind: 'custom_checklist',
      });
    });

    return {
      version: 1,
      id: createId('task'),
      title: title.trim() || 'Практическое задание',
      course: course.trim() || undefined,
      author: author.trim() || undefined,
      brief: brief.trim() || 'Выполните макет согласно критериям.',
      ...(includeStarterScene ? { starterScene: structuredClone(currentScene) } : {}),
      criteria,
    };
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
      className="animate-fade-in fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Конструктор задания (.locus-task)"
        className="animate-rise flex max-h-[88vh] w-full max-w-[580px] flex-col rounded-lg border border-paper-border bg-paper-panel text-paper-ink"
      >
        <div className="flex items-center justify-between border-b border-paper-border px-4 py-3">
          <div className="flex items-center gap-2">
            <ClipboardPlus className="h-4 w-4 text-paper-accent" strokeWidth={1.75} />
            <h2 className="text-[14px] font-semibold">Создать учебное задание (.locus-task)</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-7 w-7 items-center justify-center rounded text-paper-muted hover:bg-paper-hover hover:text-paper-ink"
          >
            <X className="h-4 w-4" strokeWidth={1.75} />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto px-4 py-3.5 text-[12px]">
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <label className="space-y-1 sm:col-span-2">
              <span className="text-[11px] font-medium text-paper-muted">Название задания</span>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="h-8 w-full rounded border border-paper-border bg-paper-bg px-2.5 text-[12px] outline-none focus:border-paper-accent"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[11px] font-medium text-paper-muted">Предмет / курс</span>
              <input
                type="text"
                value={course}
                onChange={(e) => setCourse(e.target.value)}
                className="h-8 w-full rounded border border-paper-border bg-paper-bg px-2.5 text-[12px] outline-none focus:border-paper-accent"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[11px] font-medium text-paper-muted">Автор</span>
              <input
                type="text"
                value={author}
                onChange={(e) => setAuthor(e.target.value)}
                className="h-8 w-full rounded border border-paper-border bg-paper-bg px-2.5 text-[12px] outline-none focus:border-paper-accent"
              />
            </label>
            <label className="space-y-1 sm:col-span-2">
              <span className="text-[11px] font-medium text-paper-muted">Описание / бриф для студента</span>
              <textarea
                rows={3}
                value={brief}
                onChange={(e) => setBrief(e.target.value)}
                className="w-full rounded border border-paper-border bg-paper-bg px-2.5 py-2 text-[12px] outline-none focus:border-paper-accent"
              />
            </label>
          </div>

          <div className="rounded border border-paper-border bg-paper-bg p-2.5">
            <Checkbox
              checked={includeStarterScene}
              onChange={setIncludeStarterScene}
              label="Вложить текущий открытый макет как стартовую заготовку для студента"
            />
          </div>

          <div className="space-y-2">
            <div className="text-[11px] font-medium text-paper-muted">
              Автоматические критерии проверки
            </div>

            <div className="space-y-2 rounded border border-paper-border bg-paper-bg p-3">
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
                      className="h-7 w-16 rounded border border-paper-border bg-paper-panel px-2 text-[12px] outline-none focus:border-paper-accent"
                    />
                    <span className="text-paper-muted">×</span>
                    <input
                      type="number"
                      min={10}
                      max={2000}
                      value={heightMm}
                      onChange={(e) => setHeightMm(Number(e.target.value))}
                      className="h-7 w-16 rounded border border-paper-border bg-paper-panel px-2 text-[12px] outline-none focus:border-paper-accent"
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
                    className="h-7 w-20 rounded border border-paper-border bg-paper-panel px-2 text-[12px] outline-none focus:border-paper-accent"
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
                    className="h-7 w-20 rounded border border-paper-border bg-paper-panel px-2 text-[12px] outline-none focus:border-paper-accent"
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
                    className="h-7 w-20 rounded border border-paper-border bg-paper-panel px-2 text-[12px] outline-none focus:border-paper-accent"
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
                    className="h-7 w-20 rounded border border-paper-border bg-paper-panel px-2 text-[12px] outline-none focus:border-paper-accent"
                  />
                )}
              </div>

              <Checkbox
                checked={useTextOutlined}
                onChange={setUseTextOutlined}
                label="Весь текст переведён в кривые"
              />

              <Checkbox
                checked={usePreflight}
                onChange={setUsePreflight}
                label="Нет ошибок в «Проверке к печати» (Preflight)"
              />
            </div>
          </div>

          <div className="space-y-2">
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
                className="h-7 flex-1 rounded border border-paper-border bg-paper-bg px-2 text-[12px] outline-none focus:border-paper-accent"
              />
              <button
                type="button"
                onClick={addCustomItem}
                className="flex h-7 items-center gap-1 rounded border border-paper-border bg-paper-bg px-2.5 text-[12px] hover:border-paper-accent"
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
                    className="flex items-center justify-between rounded border border-paper-border bg-paper-bg px-2.5 py-1"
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

        <div className="flex items-center justify-between gap-2 border-t border-paper-border px-4 py-3">
          <button
            type="button"
            onClick={handleTestNow}
            className="flex h-8 items-center gap-1.5 rounded border border-paper-border bg-paper-bg px-3 text-[12px] font-medium hover:border-paper-accent"
          >
            <Play className="h-3.5 w-3.5 text-paper-accent" strokeWidth={1.75} />
            Открыть в панели
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="h-8 rounded border border-paper-border bg-paper-bg px-3 text-[12px] hover:bg-paper-hover"
            >
              Отмена
            </button>
            <button
              type="button"
              disabled={isSaving}
              onClick={() => void handleSaveTaskFile()}
              className="flex h-8 items-center gap-1.5 rounded bg-paper-accent px-3.5 text-[12px] font-medium text-white hover:opacity-95 disabled:opacity-50"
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
