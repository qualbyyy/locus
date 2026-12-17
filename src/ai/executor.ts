import type { AIConfig } from '../core/types';
import {
  DEFAULT_RUNTIME_POLICY,
  isAiDisabled,
  useRuntimePolicyStore,
} from '../core/runtimePolicy';
import { useSettingsStore } from '../core/settings';
import { pauseHistory, resumeHistory, useEditorStore } from '../core/store';
import { buildSceneContext, sceneContextToText } from './context';
import { createSendChat, getAiProviderIssue } from './providers';
import { TOOL_ARGS_PARSE_ERROR_KEY } from './providers/http';
import type { ToolExecutionResult } from './registry';
import type {
  AiConversationMessage,
  AiImageAttachment,
  AiRunEvent,
  AiSendChat,
  AiToolCall,
} from './types';

export const MAX_TOOL_STEPS = 10;
export const MAX_PLANNED_STEPS = 16;

export const SYSTEM_PROMPT = [
  'Ты — ИИ-ассистент векторного редактора Locus и работаешь как оператор его инструментов.',
  'Изменяй сцену ТОЛЬКО через вызовы инструментов (tool calls). Не придумывай id слоёв:',
  'используй только id из контекста сцены или из результатов инструментов.',
  '',
  'Система координат: (0, 0) — левый верхний угол артборда, +X вправо, +Y вниз, единицы — px.',
  'Для фигур x и y задают центр, для текста — верхнюю якорную точку с учётом align.',
  'Цвета — hex вида #rrggbb. Поворот — градусы по часовой стрелке.',
  '',
  'Правила:',
  '- Если для задачи нужны существующие слои, найди их в контексте по id, имени и типу.',
  '- Для сложной композиции допустимо несколько инструментов подряд в одном ответе.',
  '- Не вызывай инструменты с несуществующими id и не повторяй уже выполненное.',
  '- Если пользователь задаёт вопрос, не требующий изменений сцены, ответь текстом без инструментов.',
  '- В финальном ответе по-русски кратко перечисли, что сделано. Не показывай JSON и служебные детали.',
  '- Если творческая задача поставлена кратко, прими смелое и аккуратное решение сам, без лишних вопросов.',
  '- Первым действием вызови report_plan: steps — сколько всего ответов с инструментами понадобится',
  '  (2–10, без запаса прочности), summary — план одной строкой. Это план, а не действие над сценой.',
  `- Не более ${MAX_PLANNED_STEPS} шагов: планируй действия заранее.`,
  '',
  'Как строить сложные композиции (постер, обложка, афиша, иллюстрация):',
  '- Думай цельным образом, а не набором случайных фигур: фон или большая подложка, 1–2 опорные формы,',
  '  2–4 акцентные детали, заголовок и подпись/подзаголовок.',
  '- Соблюдай иерархию: заголовок в 2–3 раза крупнее подзаголовка; отступы от краёв артборда 6–10%.',
  '- Координаты считай от размеров артборда; элементы должны осознанно перекрываться, а не стоять в ряд.',
  '- Используй 2–4 цвета одной палитры и разные уровни прозрачности (0.15–0.35 для подложек).',
  '- Выравнивай через align_layers (artboard_center, left, distribute_*), комбинируй формы через boolean_op,',
  '  применяй set_clip_mask для необычных краёв, randomize_anchors — для живых органических силуэтов.',
  '- Для постера или обложки делай минимум 5–8 осмысленных элементов, а не 2–3 фигуры.',
  '- Порядок работы: крупные формы и фон → акценты и декор → текст → выравнивание и финальная правка.',
  '',
  'Детали и контраст (частая ошибка — невидимые детали):',
  '- Не рисуй детали цветом фона или цветом объекта под ними. На чёрной голове глаза делай светлыми,',
  '  нос — акцентным, усы — контрастной обводкой.',
  '- Тонкие линии (усы, брови, рот, прожилки, контуры) рисуй через create_line: это обводка,',
  '  а не залитая фигура.',
  '- Не включай в boolean_op детали, которые должны читаться отдельно. Объединяй только крупные',
  '  формы (например, голова + уши), а глаза, нос и усы оставляй отдельными слоями сверху.',
  '- Соблюдай масштаб: глаза — 8–15% ширины головы, нос — 5–10%, усы выходят за край морды.',
  '  Не делай детали крошечными в центре.',
  '- Симметричные элементы строй один раз и копируй через mirror_duplicate (axis=horizontal):',
  '  не пересчитывай координаты второй половины вручную.',
  '- Работа с референсом: если прикреплено изображение, точно повторяй его реальный силуэт,',
  '  пропорции, позу и особенности (например, висячие уши рисуй опущенными, а не треугольниками),',
  '  палитру и настроение — не подменяй референс шаблонными примитивами.',
  '- Избегай грубых чёрных обводок вокруг глаз и мелких деталей, если референс не в стиле line-art:',
  '  используй многослойные плавные формы (create_line с closed=true и smooth=true, create_blob),',
  '  мягкие градиенты (set_gradient) и деликатные тени/блики (set_effects).',
  '',
  'Инструменты для сложных идей (используй их, а не набор однотипных фигур):',
  '- create_frame + set_auto_layout — карточки, бейджи, секции и интерфейсы с отступами, скруглением и обрезкой (clipContent).',
  '- set_gradient — линейные/радиальные градиенты (fill или stroke) для глубины и объёма вместо плоских плашек.',
  '- set_effects — мягкие тени (dropShadow: opacity 0.14–0.28, blur 18–36, offsetY 8–16 — без грубых чёрных пятен), свечение (outerGlow/innerGlow), blur, feather, grain, posterize, duotone, warp, distort (zigzag/roughen/roundCorners/puckerBloat/tweak/scribble), liveTransform, liveOffset, 3D и цветокоррекция.',
  '- group_layers / ungroup_layers — объединяй смысловые блоки в чистые группы.',
  '- tidy_up_layers — выравнивание 3+ объектов в ровный ряд, колонку или 2D-сетку с единым зазором.',
  '- extract_image_palette — вытянуть палитру из ImageLayer в свотчи (удобно перед recolor_palette).',
  '- manage_snapshots / set_view_mode — сохранить/восстановить снимок версии перед правкой или включить Trim View.',
  '- offset_path — подложки, стикер-обводки, утолщение силуэта (copyBehind=true оставляет исходник).',
  '- repeat_layer — ряды, сетки, кольца, точки, зубцы, чешуя, рамки.',
  '- place_in_bounds — точная посадка объекта в прямоугольник без ручного пересчёта scale.',
  '- round_corners / smooth_path / simplify_path / expand_appearance — мягкие углы, сглаживание и запекание warp/distort в кривые.',
  '- boolean_op (unite, subtract, intersect, exclude, divide) — сложные формы и нарезка пересечений.',
  '- text_on_path / split_text — текст по дуге/контуру или разбивка на строки/буквы для динамичной типографики.',
  '- get_layer_geometry — прочитай anchors существующей фигуры, прежде чем дорабатывать её.',
  '- combine_compound / split_compound / outline_stroke — собери контур с дырками, разбей слово, преврати обводку в заливку перед булевыми операциями.',
  '- trace_image — векторизуй растровый слой (ImageLayer) в контуры.',
  '- set_artboard / manage_artboards / manage_guides / manage_swatches — размер/фон холста, серии слайдов/артбордов, модульные сетки и свотчи палитры документа.',
  '- recolor_palette — перекраска макета в гармоничную палитру с сохранением контраста текста.',
  '- preflight_check — проверка контраста текста (WCAG >= 4.5:1), кегля (для 300 dpi) и границ артборда. Вызывай в финале сложной вёрстки.',
  '- Не меняй метаданные файла (название проекта/документа); менять имя документа запрещено.',
].join('\n');

export interface AiToolLogEntry {
  name: string;
  args: Record<string, unknown>;
  ok: boolean;
  summary: string;
  error?: string;
}

export interface AiRunResult {
  text: string;
  steps: number;
  toolCalls: AiToolLogEntry[];
}

export interface AiRunOptions {
  prompt: string;
  ai: AIConfig;
  attachments?: AiImageAttachment[];
  signal?: AbortSignal;
  sendChat?: AiSendChat;
  onEvent?: (event: AiRunEvent) => void;
  maxSteps?: number;
}

function abortError(): Error {
  const error = new Error('Запрос отменён');
  error.name = 'AbortError';
  return error;
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw abortError();
  }
}

function toolContent(
  execution: ToolExecutionResult,
  call: AiToolCall
): string {
  if (execution.ok) {
    return JSON.stringify({ tool: call.name, ...execution.result });
  }
  return JSON.stringify({ tool: call.name, error: execution.error });
}

export async function runAiCommand(options: AiRunOptions): Promise<AiRunResult> {
  const { prompt, ai, attachments, signal, onEvent } = options;
  let maxSteps = options.maxSteps ?? MAX_TOOL_STEPS;
  const trimmedPrompt = prompt.trim();
  if (!trimmedPrompt) {
    throw new Error('Введите задачу для ИИ');
  }
  const settings = useSettingsStore.getState().settings;
  const policyState = useRuntimePolicyStore.getState();
  const policy = policyState.loaded ? policyState.policy : DEFAULT_RUNTIME_POLICY;
  if (isAiDisabled(policy, settings.hideAi, settings.aiLockHash)) {
    throw new Error('ИИ отключён в этом режиме (политика или блокировка настроек)');
  }

  const send = options.sendChat ?? createSendChat(ai);
  if (!options.sendChat) {
    const issue = getAiProviderIssue(ai);
    if (issue) throw new Error(issue);
  }

  const paletteHints = (attachments ?? [])
    .filter((att) => att.extractedPalette && att.extractedPalette.length > 0)
    .map(
      (att) =>
        `Палитра референса (${att.name}): ${att.extractedPalette!.join(', ')}`
    );
  const userText =
    paletteHints.length > 0
      ? `${trimmedPrompt}\n\n${paletteHints.join('\n')}`
      : trimmedPrompt;

  const messages: AiConversationMessage[] = [
    {
      role: 'user',
      text: userText,
      ...(attachments && attachments.length > 0 ? { images: attachments } : {}),
    },
  ];

  const toolLog: AiToolLogEntry[] = [];
  let finalText = '';
  let steps = 0;

  const startState = useEditorStore.getState();
  const initialScene = startState.scene;
  const startSessionId = startState.documentSessionId;
  const wasIdle = pauseHistory();

  try {
    const { TOOL_DEFINITIONS, TOOL_LABELS, executeTool } = await import('./registry');
    while (steps < maxSteps) {
      throwIfAborted(signal);
      if (useEditorStore.getState().documentSessionId !== startSessionId) {
        throw new Error('Документ изменился во время выполнения ИИ');
      }
      steps += 1;
      onEvent?.({ type: 'step', step: steps, maxSteps });

      const current = useEditorStore.getState();
      const context = buildSceneContext(current.scene, current.selectedIds);
      const reply = await send({
        system: `${SYSTEM_PROMPT}\n\n${sceneContextToText(context)}`,
        messages,
        tools: TOOL_DEFINITIONS,
        signal,
        onToken: (delta) => onEvent?.({ type: 'assistant-delta', text: delta }),
      });
      throwIfAborted(signal);
      if (useEditorStore.getState().documentSessionId !== startSessionId) {
        throw new Error('Документ изменился во время выполнения ИИ');
      }

      if (reply.text.trim()) {
        finalText = reply.text.trim();
        onEvent?.({ type: 'assistant', text: reply.text });
      }

      if (reply.toolCalls.length === 0) {
        break;
      }

      messages.push({
        role: 'assistant',
        text: reply.text,
        toolCalls: reply.toolCalls,
        ...(reply.rawModelParts ? { rawModelParts: reply.rawModelParts } : {}),
      });

      for (const call of reply.toolCalls) {
        throwIfAborted(signal);
        const argsParseError = call.args[TOOL_ARGS_PARSE_ERROR_KEY];
        const execution: ToolExecutionResult =
          typeof argsParseError === 'string'
            ? { ok: false, error: argsParseError }
            : executeTool(call.name, call.args);
        if (execution.ok && call.name === 'report_plan') {
          const planned = Number(execution.result.plannedSteps);
          if (Number.isFinite(planned)) {
            maxSteps = Math.min(
              MAX_PLANNED_STEPS,
              Math.max(2, steps + 1, Math.round(planned) + 1)
            );
            onEvent?.({ type: 'step', step: steps, maxSteps });
          }
        }
        const summary = execution.ok
          ? String(
              execution.result.summary ??
                TOOL_LABELS[call.name] ??
                `Инструмент ${call.name}`
            )
          : execution.error;
        const entry: AiToolLogEntry = {
          name: call.name,
          args: call.args,
          ok: execution.ok,
          summary,
          ...(execution.ok ? {} : { error: execution.error }),
        };
        toolLog.push(entry);
        onEvent?.({
          type: 'tool',
          name: call.name,
          args: call.args,
          ok: execution.ok,
          summary,
          ...(execution.ok ? {} : { error: execution.error }),
        });
        messages.push({
          role: 'tool',
          toolCallId: call.id,
          name: call.name,
          content: toolContent(execution, call),
        });
      }
    }
  } finally {
    const curState = useEditorStore.getState();
    const finalScene = curState.scene;
    if (curState.documentSessionId === startSessionId && wasIdle && finalScene !== initialScene) {
      useEditorStore.setState({ scene: initialScene });
      resumeHistory();
      useEditorStore.setState({ scene: finalScene, isDirty: true });
    } else {
      resumeHistory();
    }
  }

  if (!finalText) {
    finalText =
      toolLog.length > 0
        ? `Готово. Выполнено действий: ${toolLog.length}.`
        : 'Модель не вернула ответ. Попробуйте переформулировать задачу.';
  }

  return { text: finalText, steps, toolCalls: toolLog };
}

export function isAbortError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'name' in error &&
    (error as { name?: unknown }).name === 'AbortError'
  );
}
